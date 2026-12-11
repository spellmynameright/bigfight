/**
 * Camera shake as trauma: hits add trauma (0 to 1), it drains linearly, and the
 * camera moves by trauma squared, so light hits barely register while a
 * ring-out is unmistakable. Movement is mostly a small rotation driven by
 * smooth seeded noise (the same seed always gives the same shake), plus a short
 * kick along the hit direction. Everything scales by the shake setting, so 0
 * means no movement at all.
 */

/** Trauma drained per second. */
export const TRAUMA_DECAY = 1.8;
/** Largest roll, pitch and yaw at full trauma and full setting (radians). */
const MAX_ROLL = 0.04;
const MAX_PITCH = 0.016;
const MAX_YAW = 0.016;
/** Noise samples per second: fast enough to read as a shake, smooth enough not to flicker. */
const NOISE_RATE = 15;
/** Seconds a directional kick lasts, and its size at strength 1 (world units). */
const KICK_TIME = 0.13;
const KICK_SIZE = 0.3;

export interface ShakeOffsets {
  roll: number;
  pitch: number;
  yaw: number;
  x: number;
  y: number;
}

export class TraumaShake {
  trauma = 0;
  private time = 0;
  private kickX = 0;
  private kickY = 0;
  private kickStrength = 0;
  private kickAge = KICK_TIME;
  private readonly seed: number;

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  /** Add trauma; the total never passes 1. */
  add(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  /** A short shove of the view along (dirX, dirY); a stronger kick replaces a weaker one. */
  kick(dirX: number, dirY: number, strength: number): void {
    const live = this.kickAge < KICK_TIME ? this.kickStrength * kickEnvelope(this.kickAge) : 0;
    if (strength < live) return;
    const len = Math.sqrt(dirX * dirX + dirY * dirY);
    this.kickX = len > 1e-6 ? dirX / len : 0;
    this.kickY = len > 1e-6 ? dirY / len : 0;
    this.kickStrength = strength;
    this.kickAge = 0;
  }

  reset(): void {
    this.trauma = 0;
    this.time = 0;
    this.kickStrength = 0;
    this.kickAge = KICK_TIME;
  }

  /** Advance by dt and write the offsets for `amount` (the 0 to 1 shake setting). */
  update(dt: number, amount: number, out: ShakeOffsets): ShakeOffsets {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - TRAUMA_DECAY * dt);
    this.kickAge = Math.min(KICK_TIME, this.kickAge + dt);
    const setting = amount > 0 ? Math.min(1, amount) : 0;
    const a = this.trauma * this.trauma * setting;
    const t = this.time * NOISE_RATE;
    out.roll = a > 0 ? MAX_ROLL * a * noise1(t, this.seed) : 0;
    out.pitch = a > 0 ? MAX_PITCH * a * noise1(t + 31.7, this.seed ^ 0x9e3779b9) : 0;
    out.yaw = a > 0 ? MAX_YAW * a * noise1(t + 71.3, this.seed ^ 0x85ebca6b) : 0;
    const k = this.kickAge < KICK_TIME ? KICK_SIZE * this.kickStrength * kickEnvelope(this.kickAge) * setting : 0;
    out.x = this.kickX * k;
    out.y = this.kickY * k;
    return out;
  }
}

/** Snaps out at once and settles back over KICK_TIME. */
function kickEnvelope(age: number): number {
  const f = 1 - age / KICK_TIME;
  return f > 0 ? f * f : 0;
}

/** Hash of an integer lattice point to -1..1, mixed with the seed. */
function lattice(i: number, seed: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/** Smooth 1D gradient noise, roughly -1..1, continuous in value and slope. */
export function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const g0 = lattice(i, seed);
  const g1 = lattice(i + 1, seed);
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  return 2 * (g0 * f + (g1 * (f - 1) - g0 * f) * u);
}
