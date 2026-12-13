/**
 * Effects read from how things move rather than from an event: a fighter that
 * turns hard on the ground kicks up dust, and a shot draws a trail behind it
 * and leaves a mark where it ends. Both are read once per displayed frame from
 * the fight's state (never during a rollback replay), so nothing here touches
 * the simulation.
 *
 * Shots are followed from frame to frame by where each one should be now
 * (last place plus its velocity), since the fight hands over plain points, not
 * the shots themselves. A shot with no match this frame has ended.
 */
import type { ProjectileThreat } from '../../entities/Projectile';

/** A turn this fast or faster (units/s, before the turn) skids. */
export const HARD_TURN_SPEED = 4.5;
/** One fighter never skids twice within this (seconds). */
export const TURN_DUST_GAP = 0.3;
/** Shots slower than this (units/s) are fields, mines or stuck: no trail and no end mark. */
export const SHOT_TRAIL_SPEED = 6;
/** At most this many shots get a trail in one frame. */
export const SHOT_TRAIL_MAX = 16;

export interface TurnSample {
  alive: boolean;
  grounded: boolean;
  facing: number;
  vx: number;
}

/** A skid: on the ground both frames, the fighter now faces the other way, and it was running fast. */
export function isHardTurn(prev: TurnSample, now: TurnSample): boolean {
  return prev.alive && now.alive && prev.grounded && now.grounded
    && prev.facing !== now.facing && Math.abs(prev.vx) >= HARD_TURN_SPEED;
}

export interface ShotPoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  teamId: number;
  radius: number;
}

/**
 * For each shot of the last frame, the index of the same shot this frame, or -1
 * when it has ended. Each shot this frame is matched at most once, to the
 * nearest shot of its team that should be where it is.
 */
export function matchShots(
  prev: readonly ShotPoint[],
  prevCount: number,
  now: readonly ShotPoint[],
  nowCount: number,
  dt: number,
  out: number[],
  taken: boolean[],
): void {
  out.length = prevCount;
  taken.length = nowCount;
  taken.fill(false);
  for (let i = 0; i < prevCount; i += 1) {
    const p = prev[i]!;
    const px = p.x + p.vx * dt;
    const py = p.y + p.vy * dt;
    const tol = Math.max(0.6, Math.hypot(p.vx, p.vy) * dt * 0.75 + p.radius);
    let best = -1;
    let bestD = tol * tol;
    for (let j = 0; j < nowCount; j += 1) {
      if (taken[j]) continue;
      const n = now[j]!;
      if (n.teamId !== p.teamId) continue;
      const d = (n.x - px) ** 2 + (n.y - py) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = j;
      }
    }
    out[i] = best;
    if (best >= 0) taken[best] = true;
  }
}

/** What motion effects are drawn with (the effects director). */
export interface MotionFxSink {
  turnDust(x: number, y: number, dir: number): void;
  shotTrail(x0: number, y0: number, x1: number, y1: number, teamId: number, width: number): void;
  shotEnd(x: number, y: number, teamId: number, size: number): void;
}

/** The parts of a fighter this reads. */
export interface MovingFighter {
  alive: boolean;
  facing: number;
  body: { pos: { x: number; y: number }; vel: { x: number }; grounded: boolean };
}

export class MotionFx {
  private readonly turns: (TurnSample & { quiet: number })[] = [];
  private readonly sample: TurnSample = { alive: false, grounded: false, facing: 1, vx: 0 };
  /** Two reused lists of shot points (last frame's and this frame's) and how many each holds. */
  private prevShots: ShotPoint[] = [];
  private nowShots: ShotPoint[] = [];
  private prevCount = 0;
  private readonly match: number[] = [];
  private readonly taken: boolean[] = [];

  constructor(private readonly sink: MotionFxSink) {}

  update(fighters: readonly MovingFighter[], shots: readonly ProjectileThreat[], dt: number): void {
    this.updateTurns(fighters, dt);
    this.updateShots(shots, dt);
  }

  private updateTurns(fighters: readonly MovingFighter[], dt: number): void {
    for (let i = 0; i < fighters.length; i += 1) {
      const f = fighters[i]!;
      const prev = this.turns[i];
      const now = this.sample;
      now.alive = f.alive;
      now.grounded = f.body.grounded;
      now.facing = f.facing;
      now.vx = f.body.vel.x;
      if (!prev) {
        this.turns[i] = { ...now, quiet: 0 };
        continue;
      }
      prev.quiet = Math.max(0, prev.quiet - dt);
      if (prev.quiet === 0 && isHardTurn(prev, now)) {
        // The dust flies the way the fighter was running.
        this.sink.turnDust(f.body.pos.x, f.body.pos.y, Math.sign(prev.vx));
        prev.quiet = TURN_DUST_GAP;
      }
      prev.alive = now.alive;
      prev.grounded = now.grounded;
      prev.facing = now.facing;
      prev.vx = now.vx;
    }
  }

  private updateShots(shots: readonly ProjectileThreat[], dt: number): void {
    const now = this.nowShots;
    let count = 0;
    for (const s of shots) {
      // Crescents and lava balls draw their own trails and impact effects.
      if (s.visual === 'slash' || s.visual === 'magma' || Math.hypot(s.vx, s.vy) < SHOT_TRAIL_SPEED) continue;
      const p = now[count] ?? (now[count] = { x: 0, y: 0, vx: 0, vy: 0, teamId: 0, radius: 0 });
      p.x = s.x;
      p.y = s.y;
      p.vx = s.vx;
      p.vy = s.vy;
      p.teamId = s.teamId;
      p.radius = s.flightRadius ?? s.radius;
      count += 1;
    }
    const prev = this.prevShots;
    const prevCount = this.prevCount;
    matchShots(prev, prevCount, now, count, dt, this.match, this.taken);
    let drawn = 0;
    for (let i = 0; i < prevCount; i += 1) {
      const p = prev[i]!;
      const j = this.match[i]!;
      if (j < 0) {
        // Ended: a mark a little past its last place, where it hit or ran out.
        this.sink.shotEnd(p.x + p.vx * dt * 0.5, p.y + p.vy * dt * 0.5, p.teamId, p.radius);
        continue;
      }
      if (drawn >= SHOT_TRAIL_MAX) continue;
      const n = now[j]!;
      this.sink.shotTrail(p.x, p.y, n.x, n.y, n.teamId, Math.min(0.32, Math.max(0.14, n.radius * 0.82)));
      drawn += 1;
    }
    this.prevShots = now;
    this.nowShots = prev;
    this.prevCount = count;
  }
}
