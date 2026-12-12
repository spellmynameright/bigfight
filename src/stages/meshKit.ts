import * as THREE from 'three';

export type V3 = readonly [number, number, number];
export type V2 = readonly [number, number];

const scratch = new THREE.Color();

/** Linear RGB of an sRGB hex colour, scaled. */
export function rgb(hex: number, scale = 1): V3 {
  scratch.setHex(hex);
  return [scratch.r * scale, scratch.g * scale, scratch.b * scale];
}

/** Mix two linear colours. */
export function mix(a: V3, b: V3, t: number): V3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Deterministic hash in [0, 1), so stages look the same on every load. */
export function hash(a: number, b = 0): number {
  let h = Math.imul((a * 73856093) ^ (b * 19349663), 0x27d4eb2d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * Collects triangles for one material. Stage art is merged per material so a
 * whole stage draws in a handful of calls.
 */
export class MeshBucket {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];
  private readonly decks: [number, number][] = [];

  /** Mark the vertices just added for a drop-through platform. */
  markDeck(first: number): void {
    if (first < this.vertexCount) this.decks.push([first, this.vertexCount]);
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  get triangleCount(): number {
    return this.indices.length / 3;
  }

  private vertex(p: V3, n: V3, uv: V2, c: V3): number {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.uvs.push(uv[0], uv[1]);
    this.colors.push(c[0], c[1], c[2]);
    return this.vertexCount - 1;
  }

  /** Four corners counter-clockwise as seen from the front. */
  quad(p: readonly [V3, V3, V3, V3], n: V3, uv: readonly [V2, V2, V2, V2], c: readonly [V3, V3, V3, V3]): void {
    const a = this.vertex(p[0], n, uv[0], c[0]);
    const b = this.vertex(p[1], n, uv[1], c[1]);
    const d = this.vertex(p[2], n, uv[2], c[2]);
    const e = this.vertex(p[3], n, uv[3], c[3]);
    this.indices.push(a, b, d, a, d, e);
  }

  /** Like quad, but the corners may come in either order: the face is turned to `outward`. */
  facing(p: readonly [V3, V3, V3, V3], outward: V3, uv: readonly [V2, V2, V2, V2], c: readonly [V3, V3, V3, V3]): void {
    const n = faceNormal(p[0], p[1], p[2]);
    if (n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] >= 0) {
      this.quad(p, n, uv, c);
    } else {
      this.quad([p[0], p[3], p[2], p[1]], [-n[0], -n[1], -n[2]], [uv[0], uv[3], uv[2], uv[1]], [c[0], c[3], c[2], c[1]]);
    }
  }

  /** A simple polygon in the XY plane at depth z, facing +z. */
  polygonXY(points: readonly V2[], z: number, color: (x: number, y: number) => V3, uvScale = 0.5): void {
    const contour = points.map(([x, y]) => new THREE.Vector2(x, y));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const base = this.vertexCount;
    for (const [x, y] of points) this.vertex([x, y, z], [0, 0, 1], [x * uvScale, y * uvScale], color(x, y));
    for (const face of faces) {
      // triangulateShape keeps the contour's winding; make every face point at +z.
      const a = face[0]!;
      const b = face[1]!;
      const c = face[2]!;
      const pa = points[a]!;
      const pb = points[b]!;
      const pc = points[c]!;
      const cross = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
      if (cross >= 0) this.indices.push(base + a, base + b, base + c);
      else this.indices.push(base + a, base + c, base + b);
    }
  }

  /**
   * Walls joining a polygon's front (z0) and back (z1) outlines, for the
   * edges whose outward side faces the camera or down. Points run in any order.
   */
  polygonWalls(points: readonly V2[], z0: number, z1: number, color: (x: number, y: number) => V3, uvScale = 0.5): void {
    let area = 0;
    for (let i = 0; i < points.length; i += 1) {
      const [x0, y0] = points[i]!;
      const [x1, y1] = points[(i + 1) % points.length]!;
      area += x0 * y1 - x1 * y0;
    }
    const ccw = area > 0;
    for (let i = 0; i < points.length; i += 1) {
      const [x0, y0] = points[i]!;
      const [x1, y1] = points[(i + 1) % points.length]!;
      const ex = x1 - x0;
      const ey = y1 - y0;
      const len = Math.hypot(ex, ey);
      if (len < 1e-5) continue;
      // Outward normal of the edge in XY.
      const nx = (ccw ? ey : -ey) / len;
      const ny = (ccw ? -ex : ex) / len;
      if (ny > 0.6) continue; // upward faces sit under the platform and are never seen
      const c0 = color(x0, y0);
      const c1 = color(x1, y1);
      this.facing(
        [[x0, y0, z0], [x0, y0, z1], [x1, y1, z1], [x1, y1, z0]], [nx, ny, 0],
        [[0, z0 * uvScale], [0, z1 * uvScale], [len * uvScale, z1 * uvScale], [len * uvScale, z0 * uvScale]],
        [c0, c0, c1, c1],
      );
    }
  }

  /** A downward cone: base ring at `top`, apex `length` below. Only the camera side is built. */
  spike(x: number, y: number, z: number, radius: number, length: number, segments: number, color: V3, tip: V3): void {
    for (let i = 0; i < segments; i += 1) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const p0: V3 = [x + Math.cos(a0) * radius, y, z + Math.sin(a0) * radius];
      const p1: V3 = [x + Math.cos(a1) * radius, y, z + Math.sin(a1) * radius];
      if (Math.sin(a0) + Math.sin(a1) < -0.2) continue; // back half faces away from the camera
      const apex: V3 = [x, y - length, z];
      const n = faceNormal(p0, p1, apex);
      const a = this.vertex(p0, n, [0, 1], color);
      const b = this.vertex(p1, n, [1, 1], color);
      const c = this.vertex(apex, n, [0.5, 0], tip);
      this.indices.push(a, b, c);
    }
  }

  /** A square rod from `from` to `to` (chains, struts, roots). Front, sides and bottom only. */
  rod(from: V3, to: V3, width: number, color: V3, colorEnd: V3 = color): void {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular in XY, then the four long edges of the rod.
    const px = (-dy / len) * width * 0.5;
    const py = (dx / len) * width * 0.5;
    const hz = width * 0.5;
    const corner = (p: V3, sx: number, sz: number): V3 => [p[0] + px * sx, p[1] + py * sx, p[2] + hz * sz];
    const side: V3 = [px, py, 0];
    const faces: [number, number, number, number, V3][] = [
      [-1, 1, 1, 1, [0, 0, 1]],
      [1, 1, 1, -1, side],
      [-1, -1, -1, 1, [-px, -py, 0]],
    ];
    for (const [s0, z0, s1, z1, outward] of faces) {
      this.facing(
        [corner(from, s0, z0), corner(from, s1, z1), corner(to, s1, z1), corner(to, s0, z0)], outward,
        [[0, 0], [1, 0], [1, len], [0, len]], [color, color, colorEnd, colorEnd],
      );
    }
  }

  toGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.decks.length) {
      const deck = new Uint8Array(this.vertexCount);
      for (const [start, end] of this.decks) deck.fill(1, start, end);
      geometry.setAttribute('deck', new THREE.BufferAttribute(deck, 1));
    }
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

function faceNormal(a: V3, b: V3, c: V3): V3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}
