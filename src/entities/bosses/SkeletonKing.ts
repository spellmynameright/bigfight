import { AIR_CONTROL } from '../../config';
import { simPhase } from '../../net/simPhase';
import type { AttackDef, ProjectileDef } from '../../data/types';
import { airState, bodyLanding, groundUnder, markCharge, markWindUp, shotStopsAtOnce, slidePath, stepsLeft, type LandingStage, type WarningList } from '../../render/warningMarks';
import type { WorldCtx } from '../Entity';
import { Boss, type BossDefeatedCallback, type BossDropCallback, type BossRequestMinionCallback } from '../Boss';

type SkeletonPhase =
  | 'stalk'
  | 'slamTelegraph'
  | 'slamActive'
  | 'sweepTelegraph'
  | 'sweepActive'
  | 'jumpTelegraph'
  | 'jumpAir'
  | 'jumpLand'
  | 'recover';

const SLAM_ATTACK: AttackDef = {
  id: 'skeletonKingOverheadSlam',
  damage: 18,
  baseKb: 11,
  kbGrowth: 0.08,
  angleDeg: 55,
  windup: 0,
  active: 0.2,
  recover: 0,
  hitbox: { x: 0, y: 0, w: 0, h: 0 },
  sfx: 'hitHeavy',
  poseId: 'slam',
};

const SWEEP_ATTACK: AttackDef = {
  id: 'skeletonKingSweep',
  damage: 8,
  baseKb: 6,
  kbGrowth: 0.06,
  angleDeg: 25,
  windup: 0,
  active: 0.18,
  recover: 0,
  hitbox: { x: 0, y: 0, w: 0, h: 0 },
  sfx: 'slash',
  poseId: 'slash',
};

const LANDING_ATTACK: AttackDef = {
  id: 'skeletonKingJumpLanding',
  damage: 12,
  baseKb: 8,
  kbGrowth: 0.05,
  angleDeg: 75,
  windup: 0,
  active: 0.18,
  recover: 0,
  hitbox: { x: 0, y: 0, w: 0, h: 0 },
  sfx: 'hitHeavy',
  poseId: 'slam',
};

const SHOCKWAVE_ATTACK: AttackDef = {
  id: 'skeletonKingShockwave',
  damage: 10,
  baseKb: 7,
  kbGrowth: 0.05,
  angleDeg: 70,
  windup: 0,
  active: 0.08,
  recover: 0,
  hitbox: { x: 0, y: 0, w: 0, h: 0 },
  sfx: 'hitHeavy',
  poseId: 'slam',
};

const SHOCKWAVE: ProjectileDef = {
  id: 'skeletonKingShockwaveProjectile',
  speed: 9,
  angleDeg: 0,
  gravityScale: 0,
  lifetime: 1.6,
  radius: 0.42,
  visual: 'shockwave',
  color: 0xfff6df,
};

const PHASE_IDS: Record<SkeletonPhase, number> = {
  stalk: 0,
  slamTelegraph: 1,
  slamActive: 2,
  sweepTelegraph: 3,
  sweepActive: 4,
  jumpTelegraph: 5,
  jumpAir: 6,
  jumpLand: 7,
  recover: 8,
};

/** Where each hit lands, from the king's feet: shared by the hit and the warning drawn for it. */
const SLAM_BOX = { reach: 1.25, lift: 0.36, w: 3.3, h: 2.65 } as const;
const SWEEP_BOX = { reach: 1.2, lift: 0.34, w: 4.4, h: 1.45 } as const;
const LANDING_BOX = { lift: 0.22, w: 3.4, h: 1.8 } as const;
const JUMP_UP = 14.5;
const JUMP_PULL = 1.35;
const JUMP_MAX_X = 9;

const SHOCKWAVE_LIFT = 0.32;

const STALK_MIN = 0.85;
const STALK_MAX = 2.2;
const SLAM_TELEGRAPH = 0.7;
const SLAM_ACTIVE = 0.28;
/** Share of his sideways speed each wind-up step keeps (the `vel.x *=` in `pattern`): for the warnings. */
const SLAM_KEEP = 0.82;
const SWEEP_KEEP = 0.86;
const SWEEP_TELEGRAPH = 0.24;
const SWEEP_ACTIVE = 0.32;
const JUMP_TELEGRAPH = 0.58;
const JUMP_LAND_ACTIVE = 0.24;
/** jumpAir counts a landing only once the jump is this old. */
const JUMP_LAND_AGE = 0.2;

/** View only: steps of jumpAir from `age` until the jump is old enough to land, counted as jumpAir counts them. */
function stepsPast(age: number): number {
  let n = 0;
  while (!(age > JUMP_LAND_AGE) && n < 60) {
    age += 1 / 60;
    n += 1;
  }
  return n;
}
const RECOVER = 1.5;
const SUMMON_INTERVAL = 15;

export class SkeletonKing extends Boss {
  private phase: SkeletonPhase = 'stalk';
  private phaseTimer = STALK_MAX;
  private phaseDuration = STALK_MAX;
  private summonTimer = SUMMON_INTERVAL;
  private jumpTargetX = 0;
  private jumpAge = 0;
  private shockwavesFired = false;

  constructor(
    drops: BossDropCallback,
    requestMinion: BossRequestMinionCallback,
    defeated: BossDefeatedCallback,
  ) {
    super('skeletonKing', drops, requestMinion, defeated);
    this.body.gravityScale = 1;
  }

  protected override pattern(ctx: WorldCtx, dt: number): void {
    this.updateSummons(dt);
    this.phaseTimer = Math.max(0, this.phaseTimer - dt);
    const targetPos = this.nearestPlayerPos(ctx);
    const dx = targetPos.x - this.body.pos.x;
    if (Math.abs(dx) > 0.08) this.facing = dx >= 0 ? 1 : -1;

    switch (this.phase) {
      case 'stalk':
        this.updateStalk(dx);
        break;
      case 'slamTelegraph':
        this.body.vel.x *= 0.82;
        this.requestAttackPose('slam', this.phaseProgress() * 0.32);
        if (this.phaseTimer === 0) this.enterSlamActive(ctx);
        break;
      case 'slamActive':
        this.requestAttackPose('slam', 0.35 + this.phaseProgress() * 0.36);
        this.submitBossHitbox(
          ctx,
          SLAM_ATTACK,
          this.body.pos.x + this.facing * (this.body.halfW + SLAM_BOX.reach),
          this.body.pos.y + this.body.height * SLAM_BOX.lift,
          SLAM_BOX.w,
          SLAM_BOX.h,
        );
        if (this.phaseTimer === 0) this.enterSweepTelegraph();
        break;
      case 'sweepTelegraph':
        this.body.vel.x *= 0.86;
        this.requestAttackPose('slash', this.phaseProgress() * 0.28);
        if (this.phaseTimer === 0) this.enterSweepActive(ctx);
        break;
      case 'sweepActive':
        this.requestAttackPose('slash', 0.3 + this.phaseProgress() * 0.46);
        this.submitBossHitbox(
          ctx,
          SWEEP_ATTACK,
          this.body.pos.x + this.facing * (this.body.halfW + SWEEP_BOX.reach),
          this.body.pos.y + this.body.height * SWEEP_BOX.lift,
          SWEEP_BOX.w,
          SWEEP_BOX.h,
        );
        if (this.phaseTimer === 0) {
          if (this.isBelowHp(0.5)) this.enterJumpTelegraph(this.nearestPlayerPos(ctx).x);
          else this.enterRecover();
        }
        break;
      case 'jumpTelegraph':
        this.body.vel.x *= 0.78;
        this.requestAttackPose('slam', this.phaseProgress() * 0.25);
        if (this.phaseTimer === 0) this.enterJumpAir();
        break;
      case 'jumpAir':
        this.jumpAge += dt;
        this.requestPose(this.body.vel.y >= 0 ? 'jump' : 'fall');
        this.preserveVelocity();
        if (this.jumpAge > 0.2 && this.body.grounded) this.enterJumpLand(ctx);
        break;
      case 'jumpLand':
        this.requestAttackPose('slam', 0.45 + this.phaseProgress() * 0.42);
        this.submitBossHitbox(
          ctx,
          LANDING_ATTACK,
          this.body.pos.x,
          this.body.pos.y + this.body.height * LANDING_BOX.lift,
          LANDING_BOX.w,
          LANDING_BOX.h,
        );
        if (this.phaseTimer === 0) this.enterRecover();
        break;
      case 'recover':
        this.body.vel.x *= 0.86;
        this.requestPose('hit');
        if (this.phaseTimer === 0) this.enterStalk();
        break;
    }
  }

  private updateStalk(dx: number): void {
    const absDx = Math.abs(dx);
    this.intents.moveX = absDx > 1.9 ? Math.sign(dx) : 0;
    if (this.body.grounded && absDx > 0.1) this.facing = dx >= 0 ? 1 : -1;
    if (this.phaseTimer <= STALK_MAX - STALK_MIN && (absDx < 2.7 || this.phaseTimer === 0)) {
      this.enterSlamTelegraph();
    }
  }

  private updateSummons(dt: number): void {
    this.summonTimer = Math.max(0, this.summonTimer - dt);
    if (this.summonTimer > 0) return;
    this.summonTimer = SUMMON_INTERVAL;
    for (let i = 0; i < 2; i += 1) {
      const side = i === 0 ? -1 : 1;
      this.requestMinion(
        'skeleton',
        3,
        this.body.pos.x + side * (1.6 + i * 0.35),
        this.body.pos.y + 0.35,
      );
    }
  }

  private enterStalk(): void {
    this.phase = 'stalk';
    this.phaseDuration = STALK_MAX;
    this.phaseTimer = STALK_MAX;
  }

  private enterSlamTelegraph(): void {
    const duration = this.telegraphDuration(SLAM_TELEGRAPH);
    this.phase = 'slamTelegraph';
    this.phaseDuration = duration;
    this.phaseTimer = duration;
    this.telegraphFlash(0xffffff, duration);
  }

  private enterSlamActive(ctx: WorldCtx): void {
    this.phase = 'slamActive';
    this.phaseDuration = SLAM_ACTIVE;
    this.phaseTimer = SLAM_ACTIVE;
    this.beginBossHit();
    this.shake(0.65);
    if (!simPhase.resimulating) ctx.particles.directional(
      this.body.pos.x + this.facing * 1.4,
      this.body.pos.y + 0.25,
      this.facing,
      0.45,
      0xffffff,
      24,
      7,
    );
  }

  private enterSweepTelegraph(): void {
    const duration = this.telegraphDuration(SWEEP_TELEGRAPH);
    this.phase = 'sweepTelegraph';
    this.phaseDuration = duration;
    this.phaseTimer = duration;
    this.telegraphFlash(0xffd23e, duration);
  }

  private enterSweepActive(ctx: WorldCtx): void {
    this.phase = 'sweepActive';
    this.phaseDuration = SWEEP_ACTIVE;
    this.phaseTimer = SWEEP_ACTIVE;
    this.beginBossHit();
    if (!simPhase.resimulating) ctx.particles.directional(
      this.body.pos.x + this.facing * 1.2,
      this.body.pos.y + this.body.height * 0.38,
      this.facing,
      0.1,
      0xffd23e,
      18,
      6,
    );
  }

  private enterJumpTelegraph(targetX: number): void {
    const duration = this.telegraphDuration(JUMP_TELEGRAPH);
    this.phase = 'jumpTelegraph';
    this.phaseDuration = duration;
    this.phaseTimer = duration;
    this.jumpTargetX = targetX;
    this.telegraphFlash(0xfff6df, duration);
  }

  private enterJumpAir(): void {
    this.phase = 'jumpAir';
    this.phaseDuration = 1.4;
    this.phaseTimer = 1.4;
    this.jumpAge = 0;
    const dx = this.jumpTargetX - this.body.pos.x;
    this.body.vel.x = clampNumber(dx * JUMP_PULL, -JUMP_MAX_X, JUMP_MAX_X);
    this.body.vel.y = JUMP_UP;
    this.body.grounded = false;
    this.state = 'jump';
    this.preserveVelocity();
  }

  private enterJumpLand(ctx: WorldCtx): void {
    this.phase = 'jumpLand';
    this.phaseDuration = JUMP_LAND_ACTIVE;
    this.phaseTimer = JUMP_LAND_ACTIVE;
    this.body.vel.x = 0;
    this.beginBossHit();
    this.fireShockwaves(ctx);
    this.shake(1.0);
  }

  private fireShockwaves(ctx: WorldCtx): void {
    if (this.shockwavesFired) return;
    this.shockwavesFired = true;
    const y = this.body.pos.y + SHOCKWAVE_LIFT;
    ctx.fireProjectile(SHOCKWAVE, SHOCKWAVE_ATTACK, this.body.pos.x - 0.55, y, -1, 'enemy', this.teamId, this.power);
    ctx.fireProjectile(SHOCKWAVE, SHOCKWAVE_ATTACK, this.body.pos.x + 0.55, y, 1, 'enemy', this.teamId, this.power);
  }

  private enterRecover(): void {
    this.phase = 'recover';
    this.phaseDuration = RECOVER;
    this.phaseTimer = RECOVER;
    this.shockwavesFired = false;
  }

  private phaseProgress(): number {
    return 1 - this.phaseTimer / Math.max(0.0001, this.phaseDuration);
  }

  /**
   * The slam and the sweep show the box they will hit, filling up until the
   * hit (the sweep already shows while the slam lands, since it always comes
   * next). The jump shows where the king will come down, and the two ground
   * waves that run out from there.
   */
  protected override collectWarnings(list: WarningList, stage: LandingStage): void {
    const b = this.body;
    const box = (spec: { reach: number; lift: number; w: number; h: number }, progress: number) => list.add(
      'zone', b.pos.x + this.facing * (b.halfW + spec.reach), b.pos.y + b.height * spec.lift, spec.w, spec.h, this.facing, progress,
    );
    // A slam or sweep: his body carried through the rest of the wind-up and the hit by the fight's own physics.
    const hit = (spec: { reach: number; lift: number; w: number; h: number }, keep: number, wait: number, active: number, progress: number) =>
      markWindUp(list, stage.colliders, b.pos.x, b.pos.y, b.vel.x, b.vel.y, airState(this.state), keep, b.gravityScale, b.halfW, b.height,
        wait, active, this.facing, spec.reach, spec.lift, spec.w, spec.h, progress);
    switch (this.phase) {
      case 'slamTelegraph':
        hit(SLAM_BOX, SLAM_KEEP, stepsLeft(this.phaseTimer), stepsLeft(SLAM_ACTIVE), this.phaseProgress());
        break;
      case 'slamActive':
        hit(SLAM_BOX, 1, 0, stepsLeft(this.phaseTimer), 1);
        box(SWEEP_BOX, 0);
        break;
      case 'sweepTelegraph':
        hit(SWEEP_BOX, SWEEP_KEEP, stepsLeft(this.phaseTimer), stepsLeft(SWEEP_ACTIVE), this.phaseProgress());
        break;
      case 'sweepActive':
        hit(SWEEP_BOX, 1, 0, stepsLeft(this.phaseTimer), 1);
        break;
      case 'jumpTelegraph': {
        const vx = clampNumber((this.jumpTargetX - b.pos.x) * JUMP_PULL, -JUMP_MAX_X, JUMP_MAX_X);
        this.landingWarnings(list, stage, b.pos.x, b.pos.y, vx, JUMP_UP, this.phaseProgress() * 0.5);
        break;
      }
      case 'jumpAir':
        this.landingWarnings(list, stage, b.pos.x, b.pos.y, b.vel.x, b.vel.y, 0.5 + Math.min(0.5, this.jumpAge));
        break;
      case 'jumpLand':
        this.markLanding(list, stage, b.pos.x, b.pos.y, b.vel.x, b.vel.y, false, this.phaseTimer, 1);
        break;
    }
  }

  private landingWarnings(list: WarningList, stage: LandingStage, x: number, y: number, vx: number, vy: number, progress: number): void {
    // His own body thrown as the jump throws it: where it first stands again once the jump has had a moment.
    const b = this.body;
    const land = bodyLanding(x, y, vx, vy, b.gravityScale, b.halfW, b.height, stage.colliders,
      this.phase === 'jumpAir' ? Math.max(1, stepsPast(this.jumpAge) - 1) : stepsPast(0), 120, this.landingAt);
    const at = land ?? { x: this.jumpTargetX, y: groundUnder(this.jumpTargetX, y, stage) ?? y };
    this.markLanding(list, stage, at.x, at.y, vx, 0, true, JUMP_LAND_ACTIVE, progress);
    // The ground waves: as tall as they are, as far as they run, each the way it goes. Fired low
    // over a solid floor a wave bursts on its first step and runs nowhere, so it is not marked.
    const reach = SHOCKWAVE.speed * SHOCKWAVE.lifetime;
    const mid = at.y + SHOCKWAVE_LIFT;
    for (const dir of [-1, 1]) {
      if (shotStopsAtOnce(at.x + dir * 0.55, mid, dir * SHOCKWAVE.speed, 0, SHOCKWAVE.radius, stage)) continue;
      // From where it starts to where it ends, and its own size past both ends.
      list.add('zone', at.x + dir * (0.55 + reach / 2), mid, reach + SHOCKWAVE.radius * 2, SHOCKWAVE.radius * 2, dir, progress * 0.6);
    }
  }

  /**
   * The landing's hit: he comes down still moving and slides a little while it is live (the jump's
   * speed, easing off as a fall does, and off a platform's edge if it is near), so the mark holds
   * the box from its first frame to its last. `landing` is true from where he will touch down;
   * false from where he is, already sliding.
   */
  private markLanding(list: WarningList, stage: LandingStage, x: number, y: number, vx: number, vy: number, landing: boolean, timeLeft: number, progress: number): void {
    // Hits while the landing is live: one a frame until its time runs out (counted as the phase counts it).
    let hits = 0;
    for (let t = timeLeft; t > 0; hits += 1) t = Math.max(0, t - 1 / 60);
    const b = this.body;
    slidePath(x, y, vx, vy, landing, AIR_CONTROL, b.gravityScale, b.halfW, b.height, hits, stage.colliders, this.landingPath);
    markCharge(list, this.landingPath, 0, 0, b.height * LANDING_BOX.lift, LANDING_BOX.w, LANDING_BOX.h, progress);
  }

  /** View only: the landing's slide, for its warning. */
  private readonly landingPath: number[] = [];

  /** View only: where the jump comes down, for its warning. */
  private readonly landingAt = { x: 0, y: 0 };

  private telegraphDuration(base: number): number {
    return this.isBelowHp(0.5) ? base * 0.75 : base;
  }

  override digestInto(out: number[]): void {
    super.digestInto(out);
    out.push(
      PHASE_IDS[this.phase],
      this.phaseTimer,
      this.phaseDuration,
      this.summonTimer,
      this.jumpTargetX,
      this.jumpAge,
      this.shockwavesFired ? 1 : 0,
    );
  }

  override syncState(io: Parameters<Boss['syncState']>[0], registry: Parameters<Boss['syncState']>[1]): void {
    super.syncState(io, registry);
    this.phase = PHASE_NAMES[io.i32(PHASE_IDS[this.phase])] ?? 'stalk';
    this.phaseTimer = io.f64(this.phaseTimer);
    this.phaseDuration = io.f64(this.phaseDuration);
    this.summonTimer = io.f64(this.summonTimer);
    this.jumpTargetX = io.f64(this.jumpTargetX);
    this.jumpAge = io.f64(this.jumpAge);
    this.shockwavesFired = io.bool(this.shockwavesFired);
  }
}

const PHASE_NAMES: readonly SkeletonPhase[] = [
  'stalk',
  'slamTelegraph',
  'slamActive',
  'sweepTelegraph',
  'sweepActive',
  'jumpTelegraph',
  'jumpAir',
  'jumpLand',
  'recover',
];

function clampNumber(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
