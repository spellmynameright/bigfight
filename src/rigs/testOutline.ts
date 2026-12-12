import * as THREE from 'three';

/** A body this many pixels tall, about its size in the fight on a phone held sideways. */
const PX = 110;
/** A windup or a strike must change at least this share of the standing outline. */
export const LEAST_CHANGE = 0.25;

/** The body's outline on a small grid as the fight camera sees it (no shadow, outline shell or effect). */
export function outline(rig: { root: THREE.Group }, height: number): Uint8Array {
  rig.root.updateMatrixWorld(true);
  const W = PX * 3, H = PX * 2, cells = new Uint8Array(W * H);
  const scale = PX / height, ox = W / 2, oy = H - PX * 0.4;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  rig.root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node.name === 'approved-ground-shadow' || node.userData.outlineHull || node.userData.outlineEdge) return;
    for (let at: THREE.Object3D | null = node; at; at = at.parent) if (!at.visible) return;
    const index = node.geometry.getIndex();
    const count = (index ? index.count : node.geometry.getAttribute('position').count) / 3;
    const vertex = (i: number) => index ? index.getX(i) : i;
    for (let t = 0; t < count; t += 1) {
      node.getVertexPosition(vertex(t * 3), a).applyMatrix4(node.matrixWorld);
      node.getVertexPosition(vertex(t * 3 + 1), b).applyMatrix4(node.matrixWorld);
      node.getVertexPosition(vertex(t * 3 + 2), c).applyMatrix4(node.matrixWorld);
      const x0 = ox + a.x * scale, y0 = oy - a.y * scale, x1 = ox + b.x * scale, y1 = oy - b.y * scale, x2 = ox + c.x * scale, y2 = oy - c.y * scale;
      const d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(d) < 1e-9) continue;
      const left = Math.max(0, Math.floor(Math.min(x0, x1, x2))), right = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
      const top = Math.max(0, Math.floor(Math.min(y0, y1, y2))), bottom = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let y = top; y <= bottom; y += 1) {
        for (let x = left; x <= right; x += 1) {
          const px = x + 0.5, py = y + 0.5;
          const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / d;
          const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / d;
          if (w0 >= 0 && w1 >= 0 && 1 - w0 - w1 >= 0) cells[y * W + x] = 1;
        }
      }
    }
  });
  return cells;
}

/** The cells that differ, as a share of the standing outline's own cells. */
export function change(standing: Uint8Array, other: Uint8Array): number {
  let differ = 0, filled = 0;
  for (let i = 0; i < standing.length; i += 1) {
    if (standing[i] !== other[i]) differ += 1;
    if (standing[i]) filled += 1;
  }
  return differ / filled;
}
