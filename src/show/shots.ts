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

/**
 * The lowest a standing fighter's feet may sit in a show shot, as the fight camera keeps them: `low` of
 * the view's height up from its bottom (clear of the fighter cards, or on a phone the thumbs), for every
 * subject at or over `floor`, the top of the stage's lowest platform.
 */
export interface FeetLine {
  readonly floor: number;
  readonly low: number;
}

/** A subject this little under the floor line still stands on it. */
const ON_FLOOR = 0.05;

/** True when a body with its feet at `feetY` counts as standing for `line`. */
export function standsOver(line: FeetLine, feetY: number): boolean {
  return feetY >= line.floor - ON_FLOOR;
}

/** True when every living subject fits inside the view from (x, y) at distance z (and, given `feet`, stands no lower than its line). */
export function subjectsFit(
  subjects: readonly (ShotSubject | null)[],
  x: number,
  y: number,
  z: number,
  fovDeg: number,
  aspect: number,
  feet: FeetLine | null = null,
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
    if (feet && standsOver(feet, b.pos.y) && b.pos.y < y - h + 2 * h * feet.low) return false;
  }
  return true;
}

/**
 * A look toward a point: lean the view centre `lean` of the way to it and come
 * `zoom` times closer, backed off until every living subject still fits (the
lean kept without coming closer where only that fits). Given
 * `feet`, a look that would sink a standing subject's feet under the line is
 * held lower, so they stay over it. Writes the
 * result into `out` and returns how much of the look survived (0 to 1). The
 * share comes in eighths, so it can jump from one frame to the next: the show
 * eases the view it draws (`stepToward`).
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
  feet: FeetLine | null = null,
): number {
  // The lowest standing feet: a look that would sink them under their line is held at its height instead.
  let low = Number.POSITIVE_INFINITY;
  if (feet) {
    for (let i = 0; i < subjects.length; i += 1) {
      const s = subjects[i];
      if (s && s.alive && standsOver(feet, s.body.pos.y)) low = Math.min(low, s.body.pos.y);
    }
  }
  const k = Math.tan(degToRad(fovDeg) / 2) * 2;
  for (let f = 1; f > 0.001; f -= 0.125) {
    // Closer if there is room, else the lean alone.
    for (let near = f; near >= 0; near -= f) {
      const z = base.z / (1 + (zoom - 1) * near);
      const x = base.x + (px - base.x) * lean * f;
      let y = base.y + (py - base.y) * lean * f;
      if (feet && Number.isFinite(low)) y = Math.min(y, Math.max(low + z * k * (0.5 - feet.low), Math.min(y, base.y)));
      if (subjectsFit(subjects, x, y, z, fovDeg, aspect, feet)) {
        out.x = x;
        out.y = y;
        out.z = z;
        return f;
      }
    }
  }
  out.x = base.x;
  out.y = base.y;
  out.z = base.z;
  return 0;
}

/** In the close shot the fighters' bodies stand this tall, as a share of the view's height. */
export const CLOSE_FILL = 0.52;
/** Their feet sit this far up from the bottom of the view when nothing else is measured; the words have the top. */
export const CLOSE_FEET = 0.08;
/**
 * The part of the view the fighters stand in, as shares of its height from the top: nothing they
 * hold up (a raised hand) higher than `top` (the words are above it), their feet at `bottom`.
 */
export interface CloseBand {
  top: number;
  bottom: number;
}
/** With nothing measured: room for a line across the top, feet `CLOSE_FEET` up from the bottom. */
export const CLOSE_BAND: Readonly<CloseBand> = { top: 0.2, bottom: 1 - CLOSE_FEET };
/** The close shot never comes nearer than this (world units from the fight plane): a small fighter still fills its share. */
export const CLOSE_NEAR = 3.2;
/** Room left and right of the outermost fighters, world units. */
const CLOSE_SIDE = 0.7;

/**
 * The end beat's close shot: the fighters given (the winners, or the player
 * after a lost fight, or a beaten boss) standing large in the world, their
 * bodies `fill` of the view tall, centred, their feet on `band.bottom` and
 * what they hold up no higher than `band.top` (the words are above it).
 * `tops`, one per subject, is how high each reaches (a raised hand); the
 * shot only widens past `fill` when a reach would cross the band's top or
 * the fighters stand too wide for the view. `depth`: how far in front of the
 * fight's plane they stand (a lost fight's player stood back on the stage),
 * so their feet are not lost under the bottom of the view.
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
  fill = CLOSE_FILL,
): boolean {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let feet = Number.POSITIVE_INFINITY;
  let head = Number.NEGATIVE_INFINITY;
  let top = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < subjects.length; i += 1) {
    const s = subjects[i]!;
    if (!s.alive) continue;
    const b = s.body;
    minX = Math.min(minX, b.pos.x - b.halfW - CLOSE_SIDE);
    maxX = Math.max(maxX, b.pos.x + b.halfW + CLOSE_SIDE);
    feet = Math.min(feet, b.pos.y);
    head = Math.max(head, b.pos.y + b.height);
    top = Math.max(top, b.pos.y + b.height, tops?.[i] ?? Number.NEGATIVE_INFINITY);
  }
  if (!Number.isFinite(minX)) return false;
  const k = 2 * Math.tan(degToRad(fovDeg) / 2);
  const span = Math.max(0.05, band.bottom - band.top);
  const h = Math.max((head - feet) / fill, (top - feet) / span, (maxX - minX) / (0.8 * aspect), CLOSE_NEAR * k);
  // Distance from the plane they stand in; the camera never goes past its far limit.
  const dist = Math.min(CAM_FAR - depth, h / k);
  const view = dist * k;
  out.x = (minX + maxX) / 2;
  out.y = feet - (1 - band.bottom) * view + view / 2;
  out.z = depth + dist;
  return true;
}

/**
 * The most a show shot moves the drawn view in a sixtieth of a second, outside the shake: this share of
 * the view's height across or up, and of its distance in or out. The fight camera's own limit
 * (`MAX_VIEW_STEP` in `render/CameraRig.ts`), so the two moving together never move further.
 */
export const SHOT_MAX_STEP = 0.025;

/** A fight camera move past this many times its own limit is a cut (a snap to a new framing), not a move. */
const CUT = 1.5;

/**
 * One axis of a show shot's offset from the fight camera, stepped toward `want` from `prev` so the drawn
 * view (the camera's move this frame, `camStep`, plus the offset's) moves no more than `most`. `camMost`
 * is the fight camera's own limit, measured on its own view: a move well past it is the camera's cut, and
 * the offset then keeps to `most` itself.
 */
export function stepToward(want: number, prev: number, camStep: number, most: number, camMost: number): number {
  const cut = Math.abs(camStep) > camMost * CUT;
  const lo = cut ? prev - most : prev - most - camStep;
  const hi = cut ? prev + most : prev + most - camStep;
  return want < lo ? lo : want > hi ? hi : want;
}

/** Move `pos` the share `w` of the way to `target`. */
export function blendToward(pos: CamPos, target: CamPos, w: number): void {
  if (w <= 0) return;
  const k = w >= 1 ? 1 : w;
  pos.x += (target.x - pos.x) * k;
  pos.y += (target.y - pos.y) * k;
  pos.z += (target.z - pos.z) * k;
}
