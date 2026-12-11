/**
 * The rings round enemy shots this frame, shared by everything drawn under a ring that could hide
 * its ink: a warning box's red fill, and a shot's own trail (a red punch trail under a red-inked
 * ring is dark on dark). Each leaves a window of sky round every ring, edged in its own ink.
 * Set once a frame by the threat marks; read by the shaders as shared uniforms.
 */
import * as THREE from 'three';

/** Where a shot's ring is drawn, as a share of its radius. */
export const SHOT_RING_AT = 0.82;
/** The window round a shot's ring: the ring's band and ink, and a few pixels of sky past them. */
export const WINDOW_PX = 12;
/** Shots whose rings get a window at once. */
export const MAX_WINDOWS = 12;

/** One ring this frame: its centre and the radius its ring is drawn at. */
export interface ShotRing {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  /** The ring's full width (world units). */
  readonly w: number;
}

/** Shared by every material that leaves the windows: the rings drawn this frame. */
export const SHOT_WINDOWS = { value: Array.from({ length: MAX_WINDOWS }, () => new THREE.Vector3()) };
export const SHOT_WINDOW_COUNT = { value: 0 };

/** Rings past `MAX_WINDOWS` get no window and sit on whatever is under them, as before. */
export function setShotWindows(list: { readonly count: number; readonly items: readonly ShotRing[] }): void {
  let n = 0;
  for (let i = 0; i < list.count && n < MAX_WINDOWS; i += 1) {
    const shape = list.items[i]!;
    if (shape.kind !== 'ring') continue;
    SHOT_WINDOWS.value[n]!.set(shape.x, shape.y, 0.5 * shape.w * SHOT_RING_AT);
    n += 1;
  }
  SHOT_WINDOW_COUNT.value = n;
}

/** Clears the windows (no shots in flight). */
export function clearShotWindows(): void {
  SHOT_WINDOW_COUNT.value = 0;
}

/** GLSL: the uniforms, for a shader's declarations. */
export const SHOT_WINDOW_UNIFORMS = /* glsl */ `
uniform vec3 uWindows[${MAX_WINDOWS}];
uniform float uWindowCount;
`;

/**
 * GLSL: `float shotPane(vec2 world, float worldPx, float scale)`, the distance in world units from
 * a point to the nearest window's edge: negative inside a window.
 */
export const SHOT_PANE = /* glsl */ `
float shotPane(vec2 world, float worldPx, float scale) {
  float pane = 1e9;
  for (int i = 0; i < ${MAX_WINDOWS}; i += 1) {
    if (float(i) >= uWindowCount) break;
    vec3 w = uWindows[i];
    pane = min(pane, length(world - w.xy) - w.z - ${WINDOW_PX.toFixed(1)} * scale * worldPx);
  }
  return pane;
}
`;
