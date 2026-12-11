/**
 * The last pass of a frame: lines that must stay crisp and exactly coloured
 * (the warnings and the rings on shots) are drawn over the finished picture,
 * after the glow and the colour grade, and never over a body: the bodies are
 * drawn first into a mask (`bodyMask.ts`) that every line skips. In the scene pass a boss's
 * glow spread over a thin ink line and the grade dulled its red; here neither
 * touches them.
 *
 * A root registers once; its meshes that belong to this pass are on
 * `OVERLAY_LAYER` only, so the scene pass skips them, and its other meshes
 * (a warning's fill) draw in the scene as usual. Roots draw in their order,
 * lowest first, and only while they hang in the scene being drawn.
 */
import type * as THREE from 'three';
import { clearBodyMask, drawBodyMask } from './bodyMask';

/** The camera layer the last pass draws. */
export const OVERLAY_LAYER = 5;

interface Entry {
  root: THREE.Object3D;
  order: number;
}

const entries: Entry[] = [];

/** Draws `root` in the last pass, after every root of a lower order. */
export function addOverlay(root: THREE.Object3D, order: number): void {
  removeOverlay(root);
  let at = entries.length;
  while (at > 0 && entries[at - 1]!.order > order) at -= 1;
  entries.splice(at, 0, { root, order });
}

export function removeOverlay(root: THREE.Object3D): void {
  const at = entries.findIndex((e) => e.root === root);
  if (at >= 0) entries.splice(at, 1);
}

/** The roots in the order they draw (for tests). */
export function overlayRoots(): readonly THREE.Object3D[] {
  return entries.map((e) => e.root);
}

function shownIn(root: THREE.Object3D, scene: THREE.Object3D): boolean {
  let o: THREE.Object3D | null = root;
  while (o) {
    if (!o.visible) return false;
    if (o === scene) return true;
    o = o.parent;
  }
  return false;
}

function anyShown(root: THREE.Object3D): boolean {
  for (const child of root.children) if (child.visible) return true;
  return false;
}

/** The last pass over whatever is drawn now (the canvas), for the roots that hang in `scene`. */
export function drawOverlay(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera): void {
  if (entries.length === 0) return;
  let mask = -1;
  let autoClear = true;
  for (const e of entries) {
    if (!shownIn(e.root, scene) || !anyShown(e.root)) continue;
    if (mask === -1) {
      // The bodies first: no line in this pass is drawn over one.
      drawBodyMask(renderer, scene as THREE.Scene, camera);
      mask = camera.layers.mask;
      autoClear = renderer.autoClear;
      camera.layers.set(OVERLAY_LAYER);
      renderer.autoClear = false;
    }
    renderer.render(e.root, camera);
  }
  if (mask === -1) clearBodyMask();
  if (mask !== -1) {
    camera.layers.mask = mask;
    renderer.autoClear = autoClear;
  }
}
