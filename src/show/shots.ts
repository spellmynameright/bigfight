/**
 * The show's camera shots, layered over the fight camera after it has placed
 * itself each frame. A shot is a target position and a weight from 0 to 1;
 * the camera is moved that share of the way to it and nothing is remembered,
 * so the next frame starts again from where the fight camera puts it. A shot
 * whose cause is gone has weight 0 and the fight camera's view comes back on
 * that same frame.
 */
import { degToRad } from '../core/math';
import { CAM_FAR } from '../render/CameraRig';

export interface ShotSubject {
  readonly alive: boolean;
  readonly body: { readonly pos: { readonly x: number; readonly y: number }; readonly height: number; readonly halfW: number };
}

export interface CamPos {
  x: number;
  y: number;
  z: number;
}

/** Margin every living fighter keeps from the edge during a show shot (share of the view). */
const SHOT_MARGIN = 0.05;

/** True when every living subject fits inside the view from (x, y) at distance z. */
export function subjectsFit(
  subjects: readonly (ShotSubject | null)[],
  x: number,
  y: number,
  z: number,
  fovDeg: number,
  aspect: number,
): boolean {
  const h = Math.tan(degToRad(fovDeg) / 2) * z;
  const w = h * aspect;
  const mx = 2 * w * SHOT_MARGIN;
  const my = 2 * h * SHOT_MARGIN;
  for (let i = 0; i < subjects.length; i += 1) {
    const s = subjects[i];
    if (!s || !s.alive) continue;
    const b = s.body;
    if (b.pos.x - b.halfW < x - w + mx || b.pos.x + b.halfW > x + w - mx) return false;
    if (b.pos.y < y - h + my || b.pos.y + b.height > y + h - my) return false;
  }
  return true;
}

/**
 * A look toward a point: lean the view centre `lean` of the way to it and come
 * `zoom` times closer, backed off until every living subject still fits. Writes
 * the result into `out` and returns how much of the look survived (0 to 1).
 */
export function lookToward(
  out: CamPos,
  base: CamPos,
  px: number,
  py: number,
  lean: number,
  zoom: number,
  subjects: readonly (ShotSubject | null)[],
  fovDeg: number,
  aspect: number,
): number {
  for (let f = 1; f > 0.001; f -= 0.125) {
    const z = base.z / (1 + (zoom - 1) * f);
    const x = base.x + (px - base.x) * lean * f;
    const y = base.y + (py - base.y) * lean * f;
    if (subjectsFit(subjects, x, y, z, fovDeg, aspect)) {
      out.x = x;
      out.y = y;
      out.z = z;
      return f;
    }
  }
  out.x = base.x;
  out.y = base.y;
  out.z = base.z;
  return 0;
}

/** In the close shot the fighters stand this tall, as a share of the view's height. */
export const CLOSE_FILL = 0.5;
/** Their feet sit this far up from the bottom of the view, clear of the HUD cards along the bottom; the words have the top. */
export const CLOSE_FEET = 0.24;
/**
 * The part of the view the fighters stand in, as shares of its height from the top: their heads
 * no higher than `top` (the words are above it), their feet at `bottom` (clear of the HUD below).
 */
export interface CloseBand {
  top: number;
  bottom: number;
}
/** With nothing measured: heads at the top of the fill, feet `CLOSE_FEET` up from the bottom. */
export const CLOSE_BAND: Readonly<CloseBand> = { top: 1 - CLOSE_FEET - CLOSE_FILL, bottom: 1 - CLOSE_FEET };
/** However little room the words and HUD leave, the fighters stand at least this tall in the close shot. */
const CLOSE_FILL_MIN = 0.3;
/** The close shot never comes nearer than this (world units from the fight plane). */
export const CLOSE_NEAR = 4.5;
/** Room left and right of the outermost fighters, world units. */
const CLOSE_SIDE = 0.7;

/**
 * The end beat's close shot: the fighters given (the winners, or the player
 * after a lost fight) standing large in the world, up to half the view tall,
 * centred, inside `band`: the words above it, the HUD below. `tops`, one per
 * subject, is how high each reaches above its body (a raised hand or weapon).
 * `depth`: how far in front of the fight's plane they stand (a lost fight's
 * player stood back on the stage), so the band holds them there and their
 * feet are not lost under the bottom of the view.
 * False when none of them is in the fight.
 */
export function closeShot(
  out: CamPos,
  subjects: readonly ShotSubject[],
  fovDeg: number,
  aspect: number,
  band: Readonly<CloseBand> = CLOSE_BAND,
  tops?: readonly number[],
  depth = 0,
): boolean {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let feet = Number.POSITIVE_INFINITY;
  let top = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < subjects.length; i += 1) {
    const s = subjects[i]!;
    if (!s.alive) continue;
    const b = s.body;
    minX = Math.min(minX, b.pos.x - b.halfW - CLOSE_SIDE);
    maxX = Math.max(maxX, b.pos.x + b.halfW + CLOSE_SIDE);
    feet = Math.min(feet, b.pos.y);
    top = Math.max(top, b.pos.y + b.height, tops?.[i] ?? Number.NEGATIVE_INFINITY);
  }
  if (!Number.isFinite(minX)) return false;
  const k = 2 * Math.tan(degToRad(fovDeg) / 2);
  // As tall as the band allows (CLOSE_FILL at most, a little head room kept), and wide enough for all of them with 10% each side.
  const fill = Math.min(CLOSE_FILL, Math.max(CLOSE_FILL_MIN, (band.bottom - band.top) * 0.94));
  const h = Math.max((top - feet) / fill, (maxX - minX) / (0.8 * aspect), CLOSE_NEAR * k);
  // Distance from the plane they stand in; the camera never goes past its far limit.
  const dist = Math.min(CAM_FAR - depth, h / k);
  const view = dist * k;
  out.x = (minX + maxX) / 2;
  out.y = feet - (1 - band.bottom) * view + view / 2;
  out.z = depth + dist;
  return true;
}

/** Move `pos` the share `w` of the way to `target`. */
export function blendToward(pos: CamPos, target: CamPos, w: number): void {
  if (w <= 0) return;
  const k = w >= 1 ? 1 : w;
  pos.x += (target.x - pos.x) * k;
  pos.y += (target.y - pos.y) * k;
  pos.z += (target.z - pos.z) * k;
}
