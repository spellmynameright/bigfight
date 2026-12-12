import { TIMESTEP } from '../../config';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { AttackDef, Facing, ProjectileDef, Vec2 } from '../../data/types';
import type { StateIO } from '../../net/snapshots';
import type { Body } from '../../physics/Body';
import type { StageColliders } from '../../physics/collision';
import { FIGHTER_HALF_W, safeGaps, type WarningList } from '../../render/warningMarks';

/** All timing is in fixed simulation steps. A beat locks its aim once, even across hitstop or a KO. */
export interface Aim {
  x: number;
  y: number;
  halfW: number;
  targetX: number;
  targetY: number;
  left: number;
  right: number;
  floor: number;
  round: number;
  tier: number;
}

export interface Strike extends Vec2 {
  w: number;
  h: number;
  /** A sweep moves on one axis only, so its swept rectangle is exact. */
  toX?: number;
  toY?: number;
  /** A landing burst can start after the descent. */
  delay?: number;
}

export interface Shot extends Vec2 {
  def: ProjectileDef;
  dir: Facing;
}

export interface Beat {
  attack: AttackDef;
  dir: Facing;
  warn: number;
  live: number;
  rest: number;
  hits: Strike[];
  shots?: Shot[];
  /** Where the body winds up, then where the hit carries it. */
  launch?: Vec2;
  finish?: Vec2;
  diveSteps?: number;
  arcHeight?: number;
  safePads?: boolean;
}

export type Move = ((aim: Aim) => Beat) & { direct?: boolean };

/** Rotate the direct hits independently so a repeated four-beat phrase cannot single out one slot. */
export function direct(move: Move): Move {
  return Object.assign(move, { direct: true });
}

export type Score = (tier: number, round: number) => readonly Move[];
export type Target = { alive: boolean; body: { pos: Vec2 } };

export function attack(id: string, poseId: string, damage: number, baseKb: number, angleDeg: number): AttackDef {
  // The score controls timing and supplies world rectangles directly to the resolver.
  return {
    id, poseId, damage, baseKb, kbGrowth: 0.075, angleDeg, sfx: 'hitHeavy',
    windup: 0, active: TIMESTEP, recover: 0, hitbox: { x: 0, y: 0, w: 0, h: 0 },
  };
}

/** Exactly n projectile steps. The projectile ages before it moves and expires at lifetime. */
function flight(shot: Shot): number {
  return Math.round(shot.def.lifetime / TIMESTEP - 0.5);
}

function deck(colliders: StageColliders) {
  let floor = colliders.solids[0]!;
  for (const s of colliders.solids) if (s.maxX - s.minX > floor.maxX - floor.minX) floor = s;
  return floor;
}

export class Encounter {
  private readonly aim: Aim = {
    x: 0, y: 0, halfW: 0, targetX: 0, targetY: 0, left: 0, right: 0, floor: 0, round: 0, tier: 0,
  };
  private nextPlayer = 0;
  private nextDirect = 0;
  private index = 0;
  private arrival = 90;
  private frame = 0;
  beat: Beat | null = null;

  constructor(private readonly score: Score) {}

  get phase(): 'arrival' | 'warn' | 'strike' | 'recover' {
    const b = this.beat;
    return !b ? 'arrival' : this.frame < b.warn ? 'warn' : this.frame < b.warn + b.live ? 'strike' : 'recover';
  }

  get age(): number {
    const b = this.beat;
    if (!b || this.frame < b.warn) return this.frame;
    const live = this.frame - b.warn;
    return live < b.live ? live : live - b.live;
  }

  get duration(): number {
    const b = this.beat;
    if (!b) return this.arrival;
    return this.phase === 'warn' ? b.warn : this.phase === 'strike' ? b.live : b.rest;
  }

  get progress(): number {
    return this.age / Math.max(1, this.duration - 1);
  }

  get tier(): number { return this.aim.tier; }

  /** The flight back down after a ring-out cannot finish an old swing. */
  reset(): void {
    this.beat = null;
    this.index = 0;
    this.arrival = 76;
    this.frame = 0;
  }

  step(body: Body, colliders: StageColliders, players: readonly Target[], hp: number): void {
    const b = this.beat;
    if (!b) {
      // Always land on the main deck. A middle platform must not strand the crab above its lane.
      body.noclip = false;
      body.dropThroughTimer = 2 * TIMESTEP;
      this.arrival = Math.max(0, this.arrival - 1);
      if (this.arrival || !body.grounded) return;
    } else if (++this.frame < b.warn + b.live + b.rest) {
      this.move(body, b);
      return;
    }

    const a = this.aim;
    // A threshold never changes the move in progress. Start the new sequence on its next downbeat.
    const tier = hp <= 0.25 ? 2 : hp <= 0.55 ? 1 : 0;
    if (b && (tier !== a.tier || ++this.index >= this.score(a.tier, a.round).length)) {
      a.round += 1;
      this.index = 0;
    }
    // Rotate by stable slot, not a changing count of survivors. No re-aim during a warning.
    const move = this.score(tier, a.round)[this.index]!;
    const cursor = move.direct ? this.nextDirect : this.nextPlayer;
    let target: Vec2 | undefined;
    for (let i = 0; i < players.length; i += 1) {
      const slot = (cursor + i) % players.length;
      const player = players[slot]!;
      if (!player.alive) continue;
      target = player.body.pos;
      this.nextPlayer = (slot + 1) % players.length;
      if (move.direct) this.nextDirect = this.nextPlayer;
      break;
    }
    if (!target) {
      this.reset();
      body.noclip = false;
      body.vel.x = 0;
      return;
    }
    a.tier = tier;
    const ground = deck(colliders);
    a.x = body.pos.x;
    a.y = body.pos.y;
    a.halfW = body.halfW;
    a.left = ground.minX;
    a.right = ground.maxX;
    a.floor = ground.maxY;
    a.targetX = clamp(target.x, a.left, a.right);
    a.targetY = Math.max(a.floor, target.y);
    this.frame = 0;
    this.beat = move(a);
    this.move(body, this.beat);
  }

  private plan(): Beat {
    const a = this.aim;
    return this.score(a.tier, a.round)[this.index]!(a);
  }

  /** Diving accelerates through the marked column and stays down for the impact. */
  get travel(): number {
    const steps = this.beat?.diveSteps;
    if (!steps) return this.progress;
    const t = Math.min(1, this.age / (steps - 1));
    return t * t;
  }

  private move(body: Body, b: Beat): void {
    const start = b.launch;
    body.noclip = !!start && this.phase !== 'recover';
    body.vel.x = 0;
    if (!start || !body.noclip) {
      body.dropThroughTimer = 2 * TIMESTEP;
      return;
    }
    const winding = this.phase === 'warn';
    const from = winding ? this.aim : start;
    const to = winding ? start : b.finish ?? start;
    const t = winding ? smoothstep(this.progress) : this.travel;
    const lift = winding ? 4 * this.progress * (1 - this.progress) * (b.arcHeight ?? 0) : 0;
    // A hit can knock a flying boss off its course. Ease back to the locked path instead of
    // snapping the whole knockback distance in one frame. Neither aim nor hit area can drift.
    body.vel.x = clamp(lerp(from.x, to.x, t) - body.pos.x, -1.1, 1.1) / TIMESTEP;
    body.vel.y = clamp(lerp(from.y, to.y, t) + lift - body.pos.y, -1, 1) / TIMESTEP;
  }

  /** Shared by combat and the warning. Only the unswept part remains red behind a moving hit. */
  strikePosition(hit: Strike, out: Vec2): void {
    const t = this.phase === 'strike' ? this.travel : 0;
    out.x = lerp(hit.x, hit.toX ?? hit.x, t);
    out.y = lerp(hit.y, hit.toY ?? hit.y, t);
  }

  private readonly point = { x: 0, y: 0 };
  warnings(list: WarningList): void {
    const b = this.beat;
    if (!b || this.phase === 'recover') return;
    const live = this.phase === 'strike';
    const p = live ? 1 : this.progress;
    for (const hit of b.hits) {
      this.strikePosition(hit, this.point);
      const dx = (hit.toX ?? hit.x) - this.point.x;
      const dy = (hit.toY ?? hit.y) - this.point.y;
      const delay = hit.delay ?? 0;
      const fill = delay ? Math.min(1, this.frame / (b.warn + delay - 1)) : p;
      list.add('zone', this.point.x + dx / 2, this.point.y + dy / 2,
        hit.w + Math.abs(dx), hit.h + Math.abs(dy), Math.sign(dx), fill);
    }
    // Once released, the game's own rings follow the actual shots, including early destruction.
    if (b.shots && !live) for (const shot of b.shots) {
      const step = shot.dir * shot.def.speed * TIMESTEP;
      const first = shot.x + step;
      const last = shot.x + flight(shot) * step;
      const diameter = 2 * shot.def.radius;
      list.add('zone', (first + last) / 2, shot.y, Math.abs(last - first) + diameter, diameter, shot.dir, p);
      list.add('charge', shot.x, shot.y, diameter * 2, diameter * 2, 0, p);
    }
    if (b.safePads) this.markGaps(list, b, p);
  }

  private markGaps(list: WarningList, b: Beat, progress: number): void {
    const a = this.aim;
    const spans: [number, number][] = b.hits.map(h => [h.x - h.w / 2 - FIGHTER_HALF_W, h.x + h.w / 2 + FIGHTER_HALF_W]);
    const clearance = a.halfW + FIGHTER_HALF_W;
    const bossX = b.launch?.x ?? a.x;
    spans.push([bossX - clearance, bossX + clearance]);
    for (const [l, r] of safeGaps(spans, a.left + FIGHTER_HALF_W, a.right - FIGHTER_HALF_W, 1.25)) {
      list.add('safe', (l + r) / 2, a.floor, Math.min(2.2, r - l), 1.3, 0, progress);
    }
  }

  // Plans are pure functions of this small lock. Rebuild on read, never retain a later timeline's boxes.
  syncState(io: StateIO): void {
    const a = this.aim;
    this.nextPlayer = io.i32(this.nextPlayer);
    this.nextDirect = io.i32(this.nextDirect);
    this.index = io.i32(this.index);
    this.arrival = io.i32(this.arrival);
    this.frame = io.i32(this.frame);
    a.round = io.i32(a.round);
    a.tier = io.i32(a.tier);
    a.x = io.f64(a.x);
    a.y = io.f64(a.y);
    a.halfW = io.f64(a.halfW);
    a.targetX = io.f64(a.targetX);
    a.targetY = io.f64(a.targetY);
    a.left = io.f64(a.left);
    a.right = io.f64(a.right);
    a.floor = io.f64(a.floor);
    const playing = io.bool(!!this.beat);
    if (io.reading) this.beat = playing ? this.plan() : null;
  }

  digestInto(out: number[]): void {
    const a = this.aim;
    out.push(this.nextPlayer, this.nextDirect, this.index, this.arrival, this.frame, a.round, a.tier, a.x, a.y, a.halfW,
      a.targetX, a.targetY, a.left, a.right, a.floor, this.beat ? 1 : 0);
  }
}
