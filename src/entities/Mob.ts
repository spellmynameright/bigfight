import * as THREE from 'three';
import { MobBrain } from '../ai/MobBrain';
import { SPAWN_TELEGRAPH, TIMESTEP } from '../config';
import type { HitResult } from '../combat/types';
import type { CharacterDef, EnemyDef, Vec2 } from '../data/types';
import { MODE_TUNING } from '../data/modes';
import { endlessProfile, waveTier } from '../match/waves';
import { simPhase } from '../net/simPhase';
import { batchWaveMobSurfaces, cacheWaveMobMatrices } from '../render/WaveMobSurfaces';
import { WaveTierMark } from '../render/WaveTierMark';
import { addWearyMark } from '../render/WaveWearyMark';
import { buildEnemyRig, simplifyEndlessEnemySurfaces } from '../rigs/enemyBuilders';
import { fromCoil, poseIdle, poseWindup, withBody, type Pose } from '../rigs/poses';
import type { WorldCtx } from './Entity';
import { Fighter } from './Fighter';

type MutableRigCarrier = { rig: unknown; group: THREE.Group };

export class Mob extends Fighter {
  readonly enemyDef: EnemyDef;
  readonly brain: MobBrain;
  lastPlayerHit = -1;
  recoveryScale = 1;
  private endlessWave = 0;
  private waveLaunchBonus = 0;
  private waveRosterThreat = 0;
  private waveWeightScale = 1;
  private disposeWaveGeometry: (() => void) | null = null;
  private mark: WaveTierMark | null = null;
  private disposeWaveSurfaces: (() => void) | null = null;
  private disposeWearyMark: (() => void) | null = null;
  private waveContact = false;
  private returnFrames = 0;
  private readonly returnPosition: Vec2 = { x: 0, y: 0 };

  constructor(def: EnemyDef) {
    super(enemyCharacter(def), 'enemy');
    this.enemyDef = def;

    const mobRig = buildEnemyRig(def);
    this.rig.dispose();
    (this as unknown as MutableRigCarrier).rig = mobRig;
    (this as unknown as MutableRigCarrier).group = mobRig.root;

    this.brain = new MobBrain(this);
    this.applyMobBodyFlags();
  }

  get brainState(): string {
    return this.brain.state;
  }

  get isBlocking(): boolean {
    return this.brain.isBlocking;
  }

  setTarget(target: Fighter): void {
    this.brain.setTarget(target);
  }

  prepareWaveMark(): void {
    this.disposeWaveGeometry = simplifyEndlessEnemySurfaces(this.group, MODE_TUNING.endless.tiers[2].scale);
    this.disposeWaveSurfaces = batchWaveMobSurfaces(this.group, true);
    this.mark = new WaveTierMark(this.group, this.body.height);
    cacheWaveMobMatrices(this.group);
    this.disposeWearyMark = addWearyMark(this.group, this.body.height,
      () => this.alive && this.waveWeary ? this.stateTime : null);
    const setPose = this.rig.setPose.bind(this.rig);
    this.rig.setPose = (pose, blend) => setPose(this.waveWeary && pose.motion?.kind === 'ready'
      ? withBody(poseIdle((pose.motion.time ?? 0) * 0.55), pose.motion.vx ?? 0, pose.motion.vy ?? 0) : pose, blend);
  }

  get isEndlessEnemy(): boolean {
    return this.endlessWave > 0;
  }

  private get waveWeary(): boolean {
    return this.waveWeightScale < 1;
  }

  setEndlessWave(wave: number, stageLaunchBonus = 0, rosterThreat = 0): void {
    this.endlessWave = wave;
    this.waveLaunchBonus = stageLaunchBonus;
    this.waveRosterThreat = rosterThreat;
    this.waveWeightScale = 1;
    const profile = wave > 0 ? endlessProfile(wave, stageLaunchBonus, rosterThreat) : undefined;
    this.attackMult = profile?.damage ?? 1;
    // Damage grows faster than the force of a fresh hit. Accumulated damage
    // still increases launch speed through the regular knockback calculation.
    this.def.power = profile ? profile.launch / profile.damage : 1;
    this.def.speed = this.enemyDef.brain.moveSpeed * (profile?.speed ?? 1);
    this.def.weight = this.enemyDef.weight * (profile?.weight ?? 1);
    this.recoveryScale = profile?.recovery ?? 1;
    if (!simPhase.resimulating) this.applyWaveMark();
  }

  /** A long wave makes its enemies easier to launch without changing their attacks. */
  tireFromLongWave(weightScale: number = MODE_TUNING.endless.longWave.weightScale): void {
    if (this.waveWeary) return;
    this.waveWeightScale = weightScale;
    this.def.weight *= weightScale;
  }

  get isReturningToWave(): boolean {
    return this.returnFrames > 0;
  }

  recoverInAir(): void {
    this.state = 'fall';
    this.stateTime = 0;
    if (!simPhase.resimulating) this.endLaunchTrail();
  }

  takeWaveContact(): boolean {
    const contact = this.waveContact;
    this.waveContact = false;
    return contact;
  }

  stepWaveReturn(ctx: WorldCtx, telegraph: (position: Vec2) => void, allQuiet: boolean): void {
    if (this.returnFrames > 0) {
      this.returnFrames -= 1;
      if (this.returnFrames > 0) return;
      const damage = this.damage;
      const credit = this.lastPlayerHit;
      this.koReset(this.returnPosition);
      this.damage = damage;
      this.lastPlayerHit = credit;
      this.body.grounded = false;
      return;
    }

    if (!allQuiet) return;
    const target = ctx.nearestAlivePlayer(this.body.pos.x, this.body.pos.y);
    if (!target) return;
    const p = target.body.pos;
    const offset = Math.max(0.7, 0.6 * this.enemyDef.brain.attackRange);
    const desiredX = p.x + (this.body.pos.x < p.x ? -offset : offset);
    const margin = this.body.halfW;
    const landing = this.returnPosition;
    let best = Infinity;
    for (const platform of ctx.stage.colliders.oneWays) consider(platform.minX, platform.maxX, platform.y);
    for (const platform of ctx.stage.colliders.solids) consider(platform.minX, platform.maxX, platform.maxY);
    if (best === Infinity) return;
    this.returnFrames = Math.round(SPAWN_TELEGRAPH / TIMESTEP);
    telegraph(this.returnPosition);

    function consider(min: number, max: number, y: number): void {
      // Wall tops are narrower than this landing strip.
      if (max - min < 2 || y > p.y + 0.75) return;
      const x = Math.max(min + margin, Math.min(max - margin, desiredX));
      const dx = x - desiredX;
      const dy = y - p.y;
      const distance = dx * dx + dy * dy;
      if (distance >= best) return;
      best = distance;
      landing.x = x;
      landing.y = y + 0.65;
    }
  }

  override reconcileView(): void {
    super.reconcileView();
    this.applyWaveMark();
  }

  override dispose(): void {
    this.disposeWaveSurfaces?.();
    this.disposeWaveGeometry?.();
    this.disposeWearyMark?.();
    this.mark?.dispose();
    super.dispose();
  }

  private applyWaveMark(): void {
    if (!this.mark) return;
    const tier = waveTier(this.endlessWave || 1);
    this.mark.show(tier);
    this.group.scale.setScalar(MODE_TUNING.endless.tiers[tier - 1]!.scale);
  }

  /**
   * View only: the brain's telegraph is drawn as the swing coiling up (the
   * fighter state is still standing, or for a flyer hovering, then), and the
   * swing itself starts from that coil instead of from the stand.
   */
  protected override selectPose(t: number): Pose {
    const pose = super.selectPose(t);
    const motion = pose.motion;
    if (!motion) return pose;
    if (this.brain.state === 'windup' && (motion.kind === 'ready' || motion.kind === 'run' || motion.kind === 'jump' || motion.kind === 'fall')) {
      return withBody(poseWindup(this.enemyDef.attack.poseId, t), motion.vx ?? 0, motion.vy ?? 0);
    }
    return fromCoil(pose);
  }

  override update(ctx: WorldCtx, dt: number): void {
    this.brain.update(ctx, dt);
    super.update(ctx, dt);
    this.brain.afterFighterUpdate(dt);
  }

  override koReset(pos: Vec2): void {
    super.koReset(pos);
    this.lastPlayerHit = -1;
    this.waveContact = false;
    this.returnFrames = 0;
    this.damage = 0;
    this.damageScale = 1;
    this.kbImmune = false;
    this.brain.reset();
    this.applyMobBodyFlags();
  }

  override onDealtHit(result: HitResult): void {
    this.waveContact = true;
    this.returnFrames = 0;
    super.onDealtHit(result);
  }

  override onHit(result: HitResult): void {
    this.waveContact = true;
    this.returnFrames = 0;
    this.brain.releaseAttackToken();
    this.damageScale = 1;
    this.kbImmune = false;
    super.onHit(result);
  }

  override beginKo(): void {
    this.brain.releaseAttackToken();
    this.damageScale = 1;
    this.kbImmune = false;
    super.beginKo();
  }

  override digestInto(out: number[]): void {
    super.digestInto(out);
    this.brain.digestInto(out);
    out.push(this.lastPlayerHit, this.endlessWave, this.waveLaunchBonus, this.waveRosterThreat,
      this.waveWeightScale, this.waveContact ? 1 : 0, this.returnFrames,
      this.returnPosition.x, this.returnPosition.y);
  }

  override syncState(io: Parameters<Fighter['syncState']>[0], registry: Parameters<Fighter['syncState']>[1]): void {
    super.syncState(io, registry);
    this.brain.syncState(io, registry);
    this.lastPlayerHit = io.i32(this.lastPlayerHit);
    const wave = io.i32(this.endlessWave);
    const stageLaunchBonus = io.f64(this.waveLaunchBonus);
    const rosterThreat = io.f64(this.waveRosterThreat);
    const weightScale = io.f64(this.waveWeightScale);
    this.waveContact = io.bool(this.waveContact);
    this.returnFrames = io.i32(this.returnFrames);
    this.returnPosition.x = io.f64(this.returnPosition.x);
    this.returnPosition.y = io.f64(this.returnPosition.y);
    if (io.reading) {
      const attackMult = this.attackMult;
      this.setEndlessWave(wave, stageLaunchBonus, rosterThreat);
      if (weightScale < 1) this.tireFromLongWave(weightScale);
      this.attackMult = attackMult;
    }
  }

  private applyMobBodyFlags(): void {
    const canFly = this.enemyDef.brain.canFly === true;
    this.body.gravityScale = canFly ? 0 : this.enemyDef.gravityScale;
    this.body.noclip = this.enemyDef.builder === 'ghost';
  }
}

export function enemyCharacter(def: EnemyDef): CharacterDef {
  return {
    id: def.id,
    name: def.name,
    tagline: 'Enemy',
    archetype: 'monster',
    speed: def.brain.moveSpeed,
    power: 1,
    weight: def.weight,
    jumpVel: 12,
    jumps: 1,
    combo: [def.attack, def.attack, def.attack],
    palette: def.palette,
    proportions: def.proportions,
    unlock: { type: 'starter' },
  };
}
