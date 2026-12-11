/**
 * Camera shake: a jolt of the view along the fight plane. The sim says how
 * big each one is (`screenShake`: a launching hit, a KO, a boss slam), in
 * world units; the strongest live jolt wins and dies away at `SHAKE_DECAY`
 * per second. Each frame the view moves by the jolt's size in a fresh
 * direction drawn from seeded noise, so the same seed always shakes the same
 * way. The shake setting scales the move, so 0 means no movement at all.
 */
import { damp } from '../../core/math';

/** How fast a jolt dies away (per second). */
export const SHAKE_DECAY = 6;
/** A jolt smaller than this (world units) no longer moves the view. */
const SHAKE_FLOOR = 0.001;

export interface ShakeOffset {
  x: number;
  y: number;
}

export class Jolt {
  /** The live jolt's size, in world units. */
  amount = 0;
  private step = 0;
  private readonly seed: number;

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  /** A jolt of `amount` world units; a weaker one never cuts a stronger one short. */
  add(amount: number): void {
    if (amount > this.amount) this.amount = amount;
  }

  reset(): void {
    this.amount = 0;
    this.step = 0;
  }

  /** Advance by dt and write this frame's move for `strength` (the 0 to 1 shake setting). */
  update(dt: number, strength: number, out: ShakeOffset): ShakeOffset {
    this.amount = damp(this.amount, 0, SHAKE_DECAY, dt);
    const setting = strength > 0 ? Math.min(1, strength) : 0;
    if (this.amount > SHAKE_FLOOR && setting > 0) {
      const a = Math.PI * lattice(this.step, this.seed);
      this.step += 1;
      out.x = Math.cos(a) * this.amount * setting;
      out.y = Math.sin(a) * this.amount * setting;
    } else {
      out.x = 0;
      out.y = 0;
    }
    return out;
  }
}

/** Hash of an integer to -1..1, mixed with the seed. */
function lattice(i: number, seed: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}
