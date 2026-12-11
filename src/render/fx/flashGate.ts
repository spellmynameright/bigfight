import { fxTime } from './fxClock';
import { fxSettings } from './viewSettings';

/** Strength of a flash when the player has turned bright flashes off: a soft tint. */
export const SOFT_TINT = 0.3;
/** No more than this many flashes start in any one second. */
export const MAX_FLASHES_PER_SECOND = 3;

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
