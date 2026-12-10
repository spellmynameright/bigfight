import { AIR_CONTROL, GRAVITY, MAX_FALL, TIMESTEP, TUMBLE_AIR_CONTROL } from '../config';
import type { BlastZone } from '../data/types';
import type { CombatBody } from './types';

/** Never look further ahead than the longest hitstun. */
const MAX_STEPS = 72;

/**
 * True when a fresh launch is expected to carry the body past a side or top
 * blast line before hitstun ends, even if the victim steers back the whole way.
 *
 * DI is already folded into `body.vel` at the hit, so the only thing the victim
 * can still do during the tumble is drift. Platforms and walls are not traced:
 * a launch into a wall can read as lethal and then survive. The bottom line is
 * left out because the floor usually catches a downward launch.
 */
export function predictsRingOut(
  body: CombatBody,
  hitstun: number,
  blast: BlastZone,
  gravityScale: number,
): boolean {
  let x = body.pos.x;
  let y = body.pos.y;
  let vx = body.vel.x;
  let vy = body.vel.y;
  const half = body.height * 0.5;
  const steer = AIR_CONTROL * TUMBLE_AIR_CONTROL * TIMESTEP;
  const steps = Math.min(MAX_STEPS, Math.ceil(hitstun / TIMESTEP));

  for (let i = 0; i < steps; i += 1) {
    if (vx > 0) vx = Math.max(0, vx - steer);
    else if (vx < 0) vx = Math.min(0, vx + steer);
    vy += GRAVITY * gravityScale * TIMESTEP;
    if (vy < MAX_FALL) vy = MAX_FALL;
    x += vx * TIMESTEP;
    y += vy * TIMESTEP;
    if (x < blast.left || x > blast.right || y + half > blast.top) return true;
  }
  return false;
}
