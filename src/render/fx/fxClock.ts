/**
 * The clock fight effects and fighter flashes are timed on. During a fight it
 * advances with the fight's own frames (so stepped captures are repeatable);
 * elsewhere, such as menus and the Character Lab, it follows the wall clock.
 */
let driven = false;
let time = 0;

export function fxTime(): number {
  return driven ? time : performance.now() / 1000;
}

/** A fight takes over the clock; `null` hands it back to the wall clock. */
export function driveFxClock(start: number | null): void {
  driven = start !== null;
  time = start ?? 0;
}

export function advanceFxClock(dt: number): void {
  if (driven) time += dt;
}
