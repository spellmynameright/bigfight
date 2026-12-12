import * as THREE from 'three';
import type { ActiveHitbox, HitResult, Rect } from '../combat/types';
import { events } from '../core/events';
import { clamp } from '../core/math';
import { hypot } from '../core/simmath';
import { simPhase } from '../net/simPhase';
import { netIdOf, restoreIdSet, type SimRegistry, type StateIO } from '../net/snapshots';
import { bossById } from '../data/enemies';
import type { AttackDef, BossDef, BossId, CharacterDef, Vec2 } from '../data/types';
import { keepOutlineWhenFaded } from '../render/outline';
import { WarningLayer, WarningList, type LandingStage } from '../render/warningMarks';
import { buildBossRig, type BossRig } from '../rigs/bossBuilders';
import { BossPoseJoin } from '../rigs/motionScript';
import { poseAttack, poseFall, poseHit, poseJump, poseLanding, poseRecover, withBody, type Pose } from '../rigs/poses';
import type { WorldCtx } from './Entity';
import { Fighter } from './Fighter';

export type BossMinionRef = { readonly alive: boolean };
export type BossDropCallback = (def: BossDef, x: number, y: number) => void;
export type BossRequestMinionCallback = (enemyId: string, pos: Vec2) => BossMinionRef | null;
export type BossDefeatedCallback = (boss: Boss) => void;

type MutableRigCarrier = { rig: unknown; group: THREE.Group };
type PoseMode = 'attack' | 'hit' | 'jump' | 'fall' | 'landing';
type MinionSlot = { enemyId: string; ref: BossMinionRef };

/**
 * The most of a wind-up's colour a boss's body takes (a share in linear colour, which moves the dark
 * parts most on screen: white over the Bone King's darkest blue moves it 0.18 of the screen's range).
 */
export const TELEGRAPH_TINT = 0.05;
const DUMMY_HITBOX = { x: 0, y: 0, w: 0, h: 0 };
const DUMMY_ATTACK: AttackDef = {
  id: 'bossDummy',
  damage: 0,
  baseKb: 0,
  kbGrowth: 0,
  angleDeg: 0,
  windup: 0,
  active: 0,
  recover: 0,
  hitbox: DUMMY_HITBOX,
  sfx: 'hitHeavy',
  poseId: 'slam',
};

export abstract class Boss extends Fighter {
  readonly bossId: BossId;
  readonly bossDef: BossDef;

  protected readonly bossRig: BossRig;

  private readonly bossHitAlready = new Set<object>();
  // The resolver reads all submitted rectangles after physics. Simultaneous strikes need
  // separate boxes, but share the victims of this swing so a chord can only hit once.
  private readonly strikes = [this.makeStrike()];
  private strikeCount = 0;
  private readonly minions: MinionSlot[] = [];
  private readonly minionSpawnPos: Vec2 = { x: 0, y: 0 };

  private requestedPoseMode: PoseMode | null = null;
  private requestedPoseId = 'slam';
  private requestedPosePhase = 0;
  private requestedPoseBlend = 1;
  /** View only: joins one pose the pattern asks for to the next. */
  private readonly poseJoin = new BossPoseJoin();
  private intangible = false;
  private desiredOpacity = 1;
  private defeated = false;
  private currentCtx: WorldCtx | null = null;
  private pendingDefeat = false;
  private lastHpFrac = 1;
  private preserveVelocityFrame = false;
  private preservedVelX = 0;
  private preservedVelY = 0;
  /** Multi-player fairness: round-robin cursor for rotation-targeting bosses. */
  private targetRotation = 0;

  protected constructor(
    bossId: BossId,
    private readonly dropCallback: BossDropCallback,
    private readonly minionCallback: BossRequestMinionCallback,
    private readonly defeatedCallback: BossDefeatedCallback,
  ) {
    const def = bossById(bossId);
    super(toCharacterDef(def), 'enemy');
    this.bossId = bossId;
    this.bossDef = def;

    const rig = buildBossRig(bossId, def) as BossRig;
    this.rig.dispose();
    (this as unknown as MutableRigCarrier).rig = rig;
    (this as unknown as MutableRigCarrier).group = rig.root;
    this.bossRig = rig;
    // A boss is see-through only while it cannot be hit (a ghost hovering): it keeps its edge so it still reads.
    keepOutlineWhenFaded(rig.root);
  }

  private healthScale = 1;
  /** View only: the marks of the coming hit, made the first time they are drawn. */
  private readonly warningList = new WarningList();
  private warningLayer: WarningLayer | null = null;

  setHealthScale(scale: number): void {
    this.healthScale = scale;
  }

  get defeatThreshold(): number {
    return this.bossDef.defeatThreshold * this.healthScale;
  }

  get hpFrac(): number {
    return clamp(1 - this.damage / this.defeatThreshold, 0, 1);
  }

  override update(ctx: WorldCtx, dt: number): void {
    if (!this.alive) return;
    this.currentCtx = ctx;
    this.strikeCount = 0;
    this.requestedPoseMode = null;
    this.intangible = false;
    this.desiredOpacity = 1;
    this.preserveVelocityFrame = false;
    this.clearIntents();

    if (this.pendingDefeat || this.damage >= this.defeatThreshold) {
      this.defeat(ctx);
      return;
    }

    if (!this.isPausedByHitstopOrHitstun()) this.pattern(ctx, dt);
    super.update(ctx, dt);
    if (this.preserveVelocityFrame) {
      this.body.vel.x = this.preservedVelX;
      this.body.vel.y = this.preservedVelY;
    }

    if (this.state === 'launched') {
      this.state = 'hitstun';
      this.stateTime = Math.min(this.stateTime, 0);
    }
    this.hurtbox.enabled = this.alive && !this.isInvulnerable && !this.intangible;
    if (!simPhase.resimulating) this.bossRig.setGhostOpacity(this.desiredOpacity);
  }

  /**
   * Ring-out rule (Ryder's design): knocking the boss off the stage costs it
   * 8% of its health, then it falls back in from the sky.
   */
  ringOutPenalty(x: number, y: number): void {
    if (this.defeated || !this.alive) return;
    this.damage += this.defeatThreshold * 0.08;
    this.notifyHpChanged();
    this.body.pos.x = x;
    this.body.pos.y = y;
    this.body.vel.x = 0;
    this.body.vel.y = 0;
    this.state = 'fall';
    this.stateTime = 0;
    this.invulnTimer = 1.2; // brief mercy window during the fall-in
    if (!simPhase.resimulating) this.bossRig.flashColor(0xffffff, 0.3);
    if (this.damage >= this.defeatThreshold) this.pendingDefeat = true;
  }

  override onHit(result: HitResult): void {
    if (this.defeated) return;
    const hitstun = Math.min(result.hitstun, 0.35);
    super.onHit({
      damage: result.damage,
      kb: Math.min(result.kb, 10),
      angleRad: result.angleRad,
      hitstun,
      launched: false,
    });
    this.clampKnockback();
    this.state = 'hitstun';
    this.stateTime = -hitstun;
    this.notifyHpChanged();
    if (this.damage >= this.defeatThreshold) {
      const ctx = this.currentCtx;
      if (ctx) this.defeat(ctx);
      else this.pendingDefeat = true;
    }
  }

  override beginKo(): void {
    super.beginKo();
    this.defeated = true;
  }

  protected abstract pattern(ctx: WorldCtx, dt: number): void;

  /**
   * View only: the shapes of the hit this boss is about to make, read from its
   * state (never written), so a rolled back fight draws what it now holds.
   */
  protected collectWarnings(_list: WarningList, _stage: LandingStage): void {}

  /** View only, once a frame after reconcileView: draws where the coming hit lands and when. */
  drawWarnings(stage: LandingStage, dt: number, motion: boolean): void {
    const parent = this.group.parent;
    if (!this.alive || this.defeated || !parent) {
      this.warningLayer?.hide();
      return;
    }
    this.warningLayer ??= new WarningLayer(`${this.bossId}-warnings`);
    if (this.warningLayer.group.parent !== parent) parent.add(this.warningLayer.group);
    this.warningList.reset();
    this.collectWarnings(this.warningList, stage);
    this.warningLayer.draw(this.warningList, dt, motion);
    events.emit('warningMarks', { shapes: this.warningList.items, count: this.warningList.count });
  }

  hideWarnings(): void {
    this.warningLayer?.hide();
  }

  override dispose(): void {
    this.warningLayer?.dispose();
    this.warningLayer = null;
    super.dispose();
  }

  // --- multi-player target policies (all collapse to the lone player solo) ---

  /** Nearest-per-decision targeting (grounded chasers: SkeletonKing). */
  protected nearestPlayerPos(ctx: WorldCtx): Vec2 {
    return ctx.nearestAlivePlayer(this.body.pos.x, this.body.pos.y)?.body.pos ?? this.body.pos;
  }

  /** Advance the round-robin cursor — call once per attack CYCLE, not per frame. */
  protected advanceTargetRotation(): void {
    this.targetRotation += 1;
  }

  /**
   * Round-robin targeting (pressure spreads across players: GiantGhost
   * volleys/descents, GiantEagle swoop lanes) — no camping one kid.
   */
  protected rotationPlayerPos(ctx: WorldCtx): Vec2 {
    const players = ctx.players;
    let alive = 0;
    for (let i = 0; i < players.length; i += 1) if (players[i]!.alive) alive += 1;
    if (alive === 0) return this.body.pos;
    let pick = this.targetRotation % alive;
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i]!;
      if (!player.alive) continue;
      if (pick === 0) return player.body.pos;
      pick -= 1;
    }
    return this.body.pos;
  }

  override digestInto(out: number[]): void {
    super.digestInto(out);
    out.push(this.healthScale);
    out.push(
      this.intangible ? 1 : 0,
      this.defeated ? 1 : 0,
      this.pendingDefeat ? 1 : 0,
      this.lastHpFrac,
      this.preserveVelocityFrame ? 1 : 0,
      this.preservedVelX,
      this.preservedVelY,
      this.minions.length,
      this.targetRotation,
      this.bossHitAlready.size,
    );
    for (const victim of this.bossHitAlready) out.push(netIdOf(victim));
  }

  override syncState(io: StateIO, registry: SimRegistry): void {
    super.syncState(io, registry);
    this.healthScale = io.f64(this.healthScale);
    this.intangible = io.bool(this.intangible);
    this.defeated = io.bool(this.defeated);
    this.pendingDefeat = io.bool(this.pendingDefeat);
    this.lastHpFrac = io.f64(this.lastHpFrac);
    this.preserveVelocityFrame = io.bool(this.preserveVelocityFrame);
    this.preservedVelX = io.f64(this.preservedVelX);
    this.preservedVelY = io.f64(this.preservedVelY);
    this.targetRotation = io.i32(this.targetRotation);
    const hitIds = io.idList(() => {
      const ids: number[] = [];
      for (const obj of this.bossHitAlready) {
        const id = netIdOf(obj);
        if (id >= 0) ids.push(id);
      }
      return ids;
    });
    if (io.reading) restoreIdSet(this.bossHitAlready, hitIds, registry);
    // Minions: (mobId) pairs — refs re-resolve through the registry.
    if (io.reading) {
      const count = io.i32(0);
      this.minions.length = 0;
      for (let i = 0; i < count; i += 1) {
        const mobId = io.i32(0);
        const mob = registry.resolve(mobId) as (BossMinionRef & { enemyDef?: { id: string } }) | null;
        if (mob) this.minions.push({ enemyId: mob.enemyDef?.id ?? '', ref: mob });
      }
    } else {
      io.i32(this.minions.length);
      for (let i = 0; i < this.minions.length; i += 1) {
        io.i32(netIdOf(this.minions[i]!.ref as object));
      }
    }
  }

  /**
   * A light wash of the wind-up's colour over the boss (view only): never so much that the body
   * turns into a flat cut-out. The warning itself is the danger rim and the marks.
   */
  protected telegraphFlash(color: number, seconds: number): void {
    if (!simPhase.resimulating) this.bossRig.flashColor(color, seconds, TELEGRAPH_TINT);
  }

  protected setIntangible(on: boolean, opacity = 0.56): void {
    this.intangible = on;
    this.desiredOpacity = on ? opacity : 1;
  }

  protected setAngry(on: boolean): void {
    this.bossRig.setAngry?.(on);
  }

  protected requestAttackPose(poseId: string, phase: number, blend = 1): void {
    this.requestedPoseMode = 'attack';
    this.requestedPoseId = poseId;
    this.requestedPosePhase = clamp(phase, 0, 1);
    this.requestedPoseBlend = blend;
  }

  protected requestPose(mode: Exclude<PoseMode, 'attack'>, blend = 1): void {
    this.requestedPoseMode = mode;
    this.requestedPoseBlend = blend;
  }

  private makeStrike(): { rect: Rect; box: ActiveHitbox } {
    const rect = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    return {
      rect,
      box: {
        attacker: this, def: DUMMY_ATTACK, faction: 'enemy', teamId: this.teamId,
        alreadyHit: this.bossHitAlready, worldRect: () => rect,
      },
    };
  }

  protected beginBossHit(): void {
    this.bossHitAlready.clear();
  }

  protected submitBossHitbox(
    ctx: WorldCtx,
    attack: AttackDef,
    centerX: number,
    centerY: number,
    width: number,
    height: number,
  ): void {
    const index = this.strikeCount++;
    const { rect, box } = this.strikes[index] ??= this.makeStrike();
    rect.minX = centerX - width * 0.5;
    rect.maxX = centerX + width * 0.5;
    rect.minY = centerY - height * 0.5;
    rect.maxY = centerY + height * 0.5;
    box.def = attack;
    ctx.requestHitbox(box);
  }

  protected requestMinion(enemyId: string, cap: number, x: number, y: number): boolean {
    let live = 0;
    let reusable = -1;
    for (let i = 0; i < this.minions.length; i += 1) {
      const slot = this.minions[i]!;
      if (slot.enemyId !== enemyId) continue;
      if (slot.ref.alive) {
        live += 1;
      } else if (reusable < 0) {
        reusable = i;
      }
    }
    if (live >= cap) return false;

    this.minionSpawnPos.x = x;
    this.minionSpawnPos.y = y;
    const ref = this.minionCallback(enemyId, this.minionSpawnPos);
    if (!ref) return false;

    if (reusable >= 0) {
      this.minions[reusable] = { enemyId, ref };
    } else {
      this.minions.push({ enemyId, ref });
    }
    return true;
  }

  protected isBelowHp(frac: number): boolean {
    return this.hpFrac <= frac;
  }

  protected shake(amount: number): void {
    events.emit('screenShake', { amount });
  }

  protected preserveVelocity(): void {
    this.preserveVelocityFrame = true;
    this.preservedVelX = this.body.vel.x;
    this.preservedVelY = this.body.vel.y;
  }

  protected clearIntents(): void {
    this.intents.moveX = 0;
    this.intents.moveY = 0;
    this.intents.jumpPressed = false;
    this.intents.attackPressed = false;
    this.intents.weaponPressed = false;
  }

  private isPausedByHitstopOrHitstun(): boolean {
    return this.hitstopTimer > 0 || (this.state === 'hitstun' && this.stateTime < 0);
  }

  /** The pattern's pose this step, drawn in the fighter's own pass so a frame is drawn once. */
  protected override selectPose(t: number): Pose {
    return this.requestedPoseMode ? this.requestedPose() : super.selectPose(t);
  }

  protected override poseBlend(pose: Pose, smooth: number): number {
    const join = this.poseJoin.blend(pose, this.requestedPoseBlend);
    return this.requestedPoseMode ? join : smooth;
  }

  private requestedPose(): Pose {
    // View only: the body's speed shapes the pose (lean, skid, stretch); state is only read.
    const vx = this.body.vel.x * this.facing;
    const vy = this.body.vel.y;
    switch (this.requestedPoseMode) {
      case 'attack':
        return withBody(poseAttack(this.requestedPoseId, this.requestedPosePhase), vx, vy);
      case 'hit':
        // Outside hitstun a pattern asks for this while it gets its breath back after a swing.
        return withBody(this.state === 'hitstun' ? poseHit(this.stateTime) : poseRecover(), vx, vy);
      case 'jump':
        return withBody(poseJump(), vx, vy);
      case 'fall':
        return withBody(poseFall(), vx, vy);
      default:
        return withBody(poseLanding(), vx, vy);
    }
  }

  private clampKnockback(): void {
    const max = 4.8;
    const speed = hypot(this.body.vel.x, this.body.vel.y);
    if (speed <= max || speed <= 0.0001) return;
    const s = max / speed;
    this.body.vel.x *= s;
    this.body.vel.y *= s;
  }

  private notifyHpChanged(): void {
    const frac = this.hpFrac;
    if (Math.abs(frac - this.lastHpFrac) < 0.0001) return;
    this.lastHpFrac = frac;
    events.emit('bossHp', { frac });
  }

  private defeat(ctx: WorldCtx): void {
    if (this.defeated) return;
    this.defeated = true;
    this.pendingDefeat = false;
    const x = this.body.pos.x;
    const y = this.body.pos.y + this.body.height * 0.5;
    events.emit('bossHp', { frac: 0 });
    events.emit('bossDefeated', { name: this.bossDef.name });
    events.emit('screenShake', { amount: 1.6 });
    if (!simPhase.resimulating) {
      ctx.particles.koExplosion(x, y, this.bossDef.palette.accent);
      ctx.particles.burst(x, y, 0xffffff, 42, 10);
    }
    this.dropCallback(this.bossDef, x, y);
    super.beginKo();
    this.defeatedCallback(this);
  }
}

function toCharacterDef(def: BossDef): CharacterDef {
  return {
    id: def.id,
    name: def.name,
    tagline: def.title,
    archetype: 'monster',
    speed: speedFor(def.id),
    power: 1,
    weight: def.weight,
    jumpVel: 13,
    jumps: 1,
    combo: [DUMMY_ATTACK, DUMMY_ATTACK, DUMMY_ATTACK],
    palette: def.palette,
    proportions: {
      height: 1.8 * def.scale,
      bulk: bulkFor(def.id),
      headSize: 1.25,
    },
    unlock: { type: 'starter' },
  };
}

function speedFor(id: BossId): number {
  switch (id) {
    case 'skeletonKing':
      return 2.2;
    case 'giantGhost':
      return 3.4;
    case 'giantEagle':
      return 6.2;
    case 'lavaGolem':
      return 2.8;
    case 'galeCrab':
      return 4.8;
    case 'bellBloom':
      return 3;
    case 'orbitOwl':
      return 7;
  }
}

function bulkFor(id: BossId): number {
  switch (id) {
    case 'skeletonKing':
      return 2.5;
    case 'giantGhost':
      return 2.9;
    case 'giantEagle':
      return 3.1;
    case 'lavaGolem':
      return 3.3;
    case 'galeCrab':
      return 3.5;
    case 'bellBloom':
      return 2.7;
    case 'orbitOwl':
      return 3.2;
  }
}
