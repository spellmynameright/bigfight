import { TIMESTEP } from '../config';
import { cos, sin } from '../core/simmath';
import type { IslandEvent } from '../data/islandRoutes';
import type { PlatformDef } from '../data/types';
import type { Fighter } from '../entities/Fighter';
import type { StateIO } from '../net/snapshots';
import type { Body } from './Body';
import type { OneWayPlat, StageColliders } from './collision';
import { braced, canRide } from './starfall';

const PI = Math.PI;
export const GATE_X = 10.8;
export const BOB_LENGTH = 9.6;
export const BOB_PIVOT = 10.9;
export const FERRY_WIDTH = 3.6;
export const FERRY_HEIGHT = 3.25;
export const PULL_RADIUS = 8;
const bolts = [-5.5, 0, 5.5, -2, 8.5, -8.5, 2];
const stars = [0, -8.5, 7.5, -4, 10, 3.5, -10];
const springs = [2.5, -5.1, 5.1, -1.5];

/** Reconstruct all scenery and hit regions from the match clock. No local time or random draws. */
export class IslandEvents {
  readonly ferry?: PlatformDef;
  private readonly deck?: OneWayPlat;
  private readonly ready = new Int32Array(4);
  private collected = -1;

  frame = 0;
  x = 0;
  y = 0;
  target = 0;
  direction = 1;
  angle = 0;
  /** Warning and release envelopes, both 0..1. */
  warning = 0;
  power = 0;
  cycle = 0;
  age = 0;

  constructor(readonly kind: IslandEvent, colliders: StageColliders, platforms: PlatformDef[]) {
    if (kind === 'ferry') {
      // Append after painting the fixed decks. The pilot and the landing
      // surface travel together and bots see the same span as collision.
      this.ferry = { x: 0, y: FERRY_HEIGHT, w: FERRY_WIDTH, oneWay: true };
      this.deck = { minX: 0, maxX: 0, y: FERRY_HEIGHT };
      platforms.push(this.ferry);
      colliders.oneWays.push(this.deck);
    }
    this.seek(0);
  }

  get hasHeart(): boolean {
    return this.kind === 'honey' && this.age >= 90 && this.age < 392 && this.collected !== this.cycle;
  }

  get heartY(): number {
    return Math.max(1.05, 3.62 - (this.age - 90) * 0.073);
  }

  private beat(period: number, lead: number, active: number): void {
    this.cycle = Math.floor(this.frame / period);
    this.age = this.frame % period;
    this.direction = this.cycle % 2 ? -1 : 1;
    this.warning = this.age < lead ? this.age / lead : 0;
    this.power = this.age >= lead && this.age < lead + active ? 1 : 0;
  }

  seek(frame: number): void {
    this.frame = frame;
    switch (this.kind) {
      case 'ferry':
        this.x = -4.05 * cos(PI * frame / 158);
        this.y = FERRY_HEIGHT;
        this.direction = frame % 316 < 158 ? 1 : -1;
        this.ferry!.x = this.x;
        this.deck!.minX = this.x - FERRY_WIDTH / 2;
        this.deck!.maxX = this.x + FERRY_WIDTH / 2;
        break;
      case 'breaker':
        this.beat(366, 96, 174);
        this.x = this.direction * (-15 + (this.age - 96) * 30 / 174);
        this.y = 1.12;
        break;
      case 'thunder':
        this.beat(226, 108, 19);
        this.target = bolts[this.cycle % bolts.length]!;
        this.x = this.target;
        this.y = 4.72;
        break;
      case 'pendulum':
        this.angle = -0.89 * cos(PI * frame / 146);
        this.x = BOB_LENGTH * sin(this.angle);
        this.y = BOB_PIVOT - BOB_LENGTH * cos(this.angle);
        this.direction = frame % 292 < 146 ? 1 : -1;
        break;
      case 'fountain':
        this.beat(192, 77, 60);
        this.x = springs[this.cycle % springs.length]!;
        this.y = 0;
        if (this.power) this.power = Math.min(1, (this.age - 76) / 12, (137 - this.age) / 12);
        break;
      case 'honey':
        this.beat(540, 90, 302);
        this.target = -5.55 * this.direction;
        this.x = this.target + this.direction * Math.max(0, 90 - this.age) * 0.082;
        this.y = 4.75 + 0.21 * sin(frame / 29);
        if (this.age > 145) this.x -= this.direction * (this.age - 145) * 0.085;
        break;
      case 'gates':
        this.x = GATE_X;
        this.y = 1.25;
        break;
      case 'comets':
        this.beat(132, 65, 46);
        this.target = stars[this.cycle % stars.length]!;
        this.y = Math.max(0.65, 8.5 - (this.age - 65) * 0.2);
        this.x = this.target - this.direction * (this.y - 0.65) * 0.52;
        break;
      case 'eclipse':
        this.beat(414, 120, 177);
        this.x = -3.4 * this.direction;
        this.y = 4.27;
        if (this.power) this.power = Math.min(1, (this.age - 119) / 40, (297 - this.age) / 18);
        break;
    }
  }

  /** Before the physics step, carry passengers who didn't jump or drop away. */
  carry(bodies: readonly Body[]): void {
    if (!this.ferry || this.frame <= 0) return;
    const prior = -4.05 * cos(PI * (this.frame - 1) / 158);
    for (const b of bodies) {
      if (b.grounded && !b.noclip && b.dropThroughTimer <= 0 && b.pos.y === FERRY_HEIGHT
        && Math.abs(b.pos.x - prior) < FERRY_WIDTH / 2 + b.halfW) b.pos.x += this.x - prior;
    }
  }

  /** Stage forces never cancel hitstun, override a KO or redirect a boss telegraph. */
  affect(f: Fighter): void {
    if (!this.frame || f.body.pos.y < 0 || !canRide(f) || this.kind === 'ferry') return;
    const b = f.body;
    const slot = f.slotIndex;
    const dx = this.x - b.pos.x;
    const dy = this.y - (b.pos.y + b.height * 0.5);
    const close = (r: number) => Math.abs(dx) <= r + b.halfW && Math.abs(dy) <= r + b.height * 0.5;
    const locked = slot >= 0 && this.ready[slot]! > this.frame;
    switch (this.kind) {
      case 'breaker':
        if (this.power && !locked && b.pos.y < 2.04 && Math.abs(dx) < 1.37 + b.halfW
          && !braced(f) && (slot >= 0 || b.grounded)) {
          // One impulse per crest. Continuous acceleration strands the fighter
          // on the wave, carrying them right through their recovery input.
          if (slot >= 0) this.ready[slot] = this.frame + 174;
          b.vel.x += this.direction * 6.8;
          b.vel.x = Math.max(-13, Math.min(13, b.vel.x));
          if (b.grounded) lift(f, 8);
        }
        break;
      case 'thunder':
        if (this.age === 108 && Math.abs(dx) < 1.22 + b.halfW && b.pos.y < this.y) lift(f, 17.7);
        break;
      case 'pendulum':
        if (close(0.83) && Math.abs(this.angle) < 0.85 && !locked && !braced(f)
          && (slot >= 0 || Math.abs(dx) < 0.28 && b.grounded)) {
          b.vel.x = this.direction * 12.5;
          lift(f, 10.8);
          if (slot >= 0) this.ready[slot] = this.frame + 68;
        }
        break;
      case 'fountain':
        if (this.power > 0.3 && Math.abs(dx) <= 1.12 + b.halfW && b.pos.y < 4.7 * this.power
          && b.vel.y <= 0 && !braced(f) && b.dropThroughTimer <= 0 && !b.fastFalling && !locked) {
          lift(f, 20.8);
          if (slot >= 0) this.ready[slot] = this.frame + 60;
        }
        break;
      case 'honey':
        if (slot >= 0 && f.damage > 0 && this.hasHeart && Math.abs(this.target - b.pos.x) <= 0.55 + b.halfW
          && this.heartY >= b.minY - 0.5 && this.heartY <= b.maxY + 0.5) {
          f.damage = Math.max(0, f.damage - 8);
          this.collected = this.cycle;
        }
        break;
      case 'gates':
        if (slot >= 0 && braced(f) && b.pos.y === 0 && !locked && Math.abs(Math.abs(b.pos.x) - GATE_X) < 1.2) {
          // Emerge clear of the opposite trigger, even while Down stays held.
          const side = Math.sign(b.pos.x);
          b.pos.x = -side * (GATE_X - 1.65);
          b.vel.x = side * 7.8;
          this.ready[slot] = this.frame + 45;
        }
        break;
      case 'comets':
        if (this.power && close(0.6) && !locked && (slot >= 0 || b.grounded)) {
          b.vel.x = this.direction * 9;
          lift(f, 14);
          if (slot >= 0) this.ready[slot] = this.frame + 50;
        }
        break;
      case 'eclipse': {
        if (!this.power || braced(f)) break;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance >= PULL_RADIUS) break;
        const strength = this.power * (1 - distance / PULL_RADIUS);
        // A full run can fight the pull. Airborne fighters arc inward more.
        const force = b.grounded ? 72 : 52;
        b.vel.x += Math.sign(dx) * Math.min(1, Math.abs(dx)) * force * strength * TIMESTEP;
        b.vel.x = Math.max(-15, Math.min(15, b.vel.x));
        if (!b.grounded && !b.fastFalling) b.vel.y += Math.max(-23, Math.min(31, dy * 12)) * strength * TIMESTEP;
        break;
      }
    }
  }

  sync(io: StateIO, frame: number): void {
    for (let i = 0; i < this.ready.length; i++) this.ready[i] = io.i32(this.ready[i]!);
    this.collected = io.i32(this.collected);
    if (io.reading) this.seek(frame);
  }

  digest(out: number[]): void {
    out.push(...this.ready, this.collected);
  }
}

function lift(fighter: Fighter, speed: number): void {
  const b = fighter.body;
  b.grounded = false;
  b.fastFalling = false;
  b.vel.y = Math.max(speed, b.vel.y);
  if (fighter.state === 'idle' || fighter.state === 'run' || fighter.state === 'fall') {
    fighter.state = 'jump';
    fighter.stateTime = 0;
  }
}
