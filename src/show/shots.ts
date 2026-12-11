/**
 * The show's camera shots, layered over the fight camera after it has placed
 * itself each frame. A shot is a target position and a weight from 0 to 1;
 * the camera is moved that share of the way to it and nothing is remembered,
 * so the next frame starts again from where the fight camera puts it. A shot
 * whose cause is gone has weight 0 and the fight camera's view comes back on
 * that same frame.
 */
import { degToRad } from '../core/math';
import { CAM_FAR, CAM_NEAR, frameTarget, type CameraStage, type FrameBox, type FrameTarget } from '../render/CameraRig';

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

const winnerBox: FrameBox = { minX: 0, maxX: 0, feetY: 0, topY: 0, floorY: null };

/**
 * A close framing of the winners (one fighter, or a team): the nearest dolly
 * that fits them, inside the stage's blast lines.
 */
export function winnerShot(
  out: CamPos,
  winners: readonly ShotSubject[],
  stage: CameraStage,
  fovDeg: number,
  aspect: number,
  touch: boolean,
): boolean {
  const box = winnerBox;
  box.minX = Number.POSITIVE_INFINITY;
  box.maxX = Number.NEGATIVE_INFINITY;
  box.feetY = Number.POSITIVE_INFINITY;
  box.topY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < winners.length; i += 1) {
    const s = winners[i]!;
    if (!s.alive) continue;
    const b = s.body;
    box.minX = Math.min(box.minX, b.pos.x - b.halfW - 1.2);
    box.maxX = Math.max(box.maxX, b.pos.x + b.halfW + 1.2);
    box.feetY = Math.min(box.feetY, b.pos.y);
    box.topY = Math.max(box.topY, b.pos.y + b.height + 0.6);
  }
  if (!Number.isFinite(box.minX)) return false;
  box.floorY = null;
  const t: FrameTarget = frameTarget(box, fovDeg, aspect, touch, stage.blast, CAM_NEAR, CAM_FAR);
  out.x = t.x;
  out.y = t.y;
  out.z = t.dist;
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
