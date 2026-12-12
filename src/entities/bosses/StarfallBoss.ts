import { hitstopSeconds } from '../../combat/HitResolver';
import type { HitResult } from '../../combat/types';
import { TIMESTEP } from '../../config';
import { events } from '../../core/events';
import type { BossId } from '../../data/types';
import { simPhase } from '../../net/simPhase';
import type { SimRegistry, StateIO } from '../../net/snapshots';
import type { WarningList } from '../../render/warningMarks';
import { Boss, type BossDefeatedCallback, type BossDropCallback, type BossRequestMinionCallback } from '../Boss';
import type { WorldCtx } from '../Entity';
import { Encounter, type Score } from './Encounter';

export type BossCallbacks = [drops: BossDropCallback, minions: BossRequestMinionCallback, defeated: BossDefeatedCallback];

// One step held in stun takes three free steps to shake off. Counting time lost
// lets a blade and its wave on the same step both get their full first hit.
const STUN_COST = 3;
const STUN_LIMIT = 24 * STUN_COST;

export abstract class StarfallBoss extends Boss {
  private readonly encounter: Encounter;
  private readonly center = { x: 0, y: 0 };
  private stunLoad = 0;

  protected constructor(id: BossId, score: Score, ...callbacks: BossCallbacks) {
    super(id, ...callbacks);
    this.encounter = new Encounter(score);
    // The renderer reads the locked beat, including after a restore. Toll and Peal share a pose.
    this.bossRig.trackEncounter?.(this.encounter);
  }

  override update(ctx: WorldCtx, dt: number): void {
    if (this.alive && this.hitstopTimer <= 0) {
      this.stunLoad = this.state === 'hitstun' && this.stateTime < 0
        ? Math.min(STUN_LIMIT, this.stunLoad + STUN_COST)
        : Math.max(0, this.stunLoad - 1);
    }
    super.update(ctx, dt);
  }

  // Only shorten incoming holds under sustained pressure. Never cut a freeze
  // already in progress or advance the score while the boss is unable to act.
  private staggerDuration(seconds: number): number {
    if (this.stunLoad < STUN_LIMIT / 2) return seconds;
    const steps = Math.max(1, Math.floor((STUN_LIMIT - this.stunLoad) / STUN_COST));
    // Same countdown as hitstop. A whole-step multiple can round up a frame.
    return Math.min(seconds, hitstopSeconds(steps));
  }

  override onHit(result: HitResult): void {
    super.onHit({ ...result, hitstun: this.staggerDuration(result.hitstun) });
  }

  override applyFreeze(seconds: number): void {
    super.applyFreeze(this.staggerDuration(seconds));
  }

  protected override pattern(ctx: WorldCtx): void {
    const e = this.encounter;
    e.step(this.body, ctx.stage.colliders, ctx.players, this.hpFrac);
    if (this.body.noclip) this.preserveVelocity();
    if (!simPhase.resimulating) this.setAngry(e.tier > 0);
    const b = e.beat;
    const phase = e.phase;
    if (!b || phase === 'arrival') return;
    this.facing = b.dir;
    if (e.age === 0) {
      if (phase === 'recover') this.stunLoad = 0;
      const seconds = e.duration * TIMESTEP;
      if (phase === 'warn') this.telegraphFlash(this.bossDef.palette.accent, seconds);
      if (phase === 'strike') this.beginBossHit();
      events.emit('bossMove', {
        bossId: this.bossId, attackId: b.attack.id, phase, seconds, pos: { ...this.body.pos },
      });
    }
    if (phase === 'recover') {
      this.requestPose('hit');
      return;
    }
    this.requestAttackPose(b.attack.poseId, phase === 'warn' ? e.progress * 0.3 : 0.35 + e.progress * 0.42);
    if (phase !== 'strike') return;
    if (e.age === 0 && b.shots) {
      for (const { def, x, y, dir } of b.shots) {
        ctx.fireProjectile(def, b.attack, x, y, dir, 'enemy', this.teamId, this.power);
      }
    }
    for (const hit of b.hits) {
      if (e.age < (hit.delay ?? 0)) continue;
      e.strikePosition(hit, this.center);
      this.submitBossHitbox(ctx, b.attack, this.center.x, this.center.y, hit.w, hit.h);
      if (e.age === (hit.delay ?? 0) && !simPhase.resimulating) {
        ctx.particles.burst(this.center.x, this.center.y - hit.h / 2 + 0.2, this.bossDef.palette.accent, 14, 5);
      }
    }
    if (e.age === (b.diveSteps ?? 1) - 1 && b.hits.length) this.shake(b.diveSteps ? 1 : 0.45);
  }

  override ringOutPenalty(x: number, y: number): void {
    super.ringOutPenalty(x, y);
    this.stunLoad = 0;
    this.encounter.reset();
    this.body.noclip = false;
    this.body.grounded = false;
  }

  protected override collectWarnings(list: WarningList): void {
    this.encounter.warnings(list);
  }

  override reconcileView(): void {
    super.reconcileView();
    this.setAngry(this.encounter.tier > 0);
  }

  override syncState(io: StateIO, registry: SimRegistry): void {
    super.syncState(io, registry);
    this.stunLoad = io.i32(this.stunLoad);
    this.encounter.syncState(io);
  }

  override digestInto(out: number[]): void {
    super.digestInto(out);
    out.push(this.stunLoad);
    this.encounter.digestInto(out);
  }
}
