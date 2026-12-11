import * as THREE from 'three';
import { fxTime } from './fxClock';
import { fxSettings } from './viewSettings';

/** Strength of a flash when the player has turned bright flashes off: a soft tint. */
export const SOFT_TINT = 0.3;
/** No more than this many flashes start in any one second. */
export const MAX_FLASHES_PER_SECOND = 3;
/**
 * A warning (an enemy winding up) takes its colour this far toward white (in linear light). The fight's
 * shading lifts paint and holds it under white, so a paler tint than this washes back to the enemy's own
 * colour, and the whole colour shades a deep maroon; at this the skeleton's body keeps 0.67 of its green
 * and blue and gains a little red, the light pink the live game showed (0.69 and 1.08 there).
 */
export const WARN_LIGHT = 0.06;

/** A warning's tint into `out`: the sRGB colour `color` taken `WARN_LIGHT` of the way to white. */
export function warningTint(out: THREE.Color, color: number): THREE.Color {
  return out.setHex(color, THREE.SRGBColorSpace).lerp(WHITE, WARN_LIGHT);
}

/**
 * How strong a warning is: full, or the soft tint when the player has turned bright flashes off. A
 * warning never asks the flash cap, so a hit flash just before it never weakens it, and it does not
 * use up one of the cap's flashes either.
 */
export function warningStrength(flashes = fxSettings().flashes): number {
  return flashes ? 1 : SOFT_TINT;
}

const WHITE = new THREE.Color(1, 1, 1);

/**
 * Keeps any one thing from flashing more than three times a second, however
 * fast the hits come, and dims every flash to a soft tint when flashes are off.
 */
export class FlashGate {
  private readonly starts = new Float64Array(MAX_FLASHES_PER_SECOND).fill(Number.NEGATIVE_INFINITY);
  private next = 0;

  /** How strong a flash asked for at `now` may be: 0 (skip it), the soft tint, or 1. */
  admit(now = fxTime(), flashes = fxSettings().flashes): number {
    if (now - this.starts[this.next]! < 1) return 0;
    this.starts[this.next] = now;
    this.next = (this.next + 1) % MAX_FLASHES_PER_SECOND;
    return flashes ? 1 : SOFT_TINT;
  }

  reset(): void {
    this.starts.fill(Number.NEGATIVE_INFINITY);
  }
}
