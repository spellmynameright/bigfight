import * as THREE from 'three';
import type { ConceptRig } from '../types';

export type Point = [number, number, number];
export type Line = [number, number][];
type Parent = THREE.Object3D;
export const sides = [-1, 1] as const;
export const ink = 0x162041,
  cream = 0xfff3d5,
  gold = 0xffb32c,
  ice = 0x8af6ff;

export function mirror(line: Line, sign: number): Line {
  return line.map(([x, y]) => [sign * x, y]);
}

/** Model parts live on the original bones. Each instance owns its new surfaces. */
export class Sculpt {
  private readonly paints = new Map<number, THREE.MeshStandardMaterial>();
  private readonly shapes = new Set<THREE.BufferGeometry>();

  private readonly proportions = new Map<Parent, THREE.Vector3>();

  eye(head: Parent, side: number, at: Point) {
    const node = new THREE.Group();
    node.name = side < 0 ? 'eye-left' : 'eye-right';
    node.position.set(...at);
    head.add(node);
    return node;
  }

  resize(node: Parent, x: number, y = x, z = x) {
    this.proportions.set(node, node.scale.clone().multiply(new THREE.Vector3(x, y, z)));
  }

  private readonly offsets: Array<() => void> = [];

  // The source rig restores its bind pose on every frame, before these adjustments.
  fit(adjust: () => void) {
    this.offsets.push(adjust);
  }

  private readonly ready: Array<(time: number) => void> = [];

  readyPose(pose: (time: number) => void) {
    this.ready.push(pose);
  }

  constructor(readonly base: ConceptRig) {}

  joint(name: string): Parent {
    const node = this.base.root.getObjectByName(name);
    if (!node) throw new Error(`Missing ${name} on ${this.base.root.name}`);
    return node;
  }

  private add(on: Parent, color: number, geometry: THREE.BufferGeometry, at: Point, detail: boolean) {
    let paint = this.paints.get(color);
    if (!paint) {
      const brass = color === gold;
      paint = new THREE.MeshStandardMaterial({
        color,
        roughness: brass ? 0.31 : color === ice ? 0.29 : 0.64,
        metalness: brass ? 0.42 : 0.04,
        emissive: color === ice ? 0x236d96 : 0,
      });
      this.paints.set(color, paint);
    }
    geometry.userData.castSculpture = true;
    this.shapes.add(geometry);
    const mesh = new THREE.Mesh(geometry, paint);
    mesh.position.set(...at);
    mesh.userData.noOutline = detail;
    mesh.castShadow = !detail;
    mesh.receiveShadow = true;
    on.add(mesh);
    return mesh;
  }

  oval(on: Parent, color: number, at: Point, radii: Point, detail = false) {
    return this.add(on, color, new THREE.SphereGeometry(1, 20, 14).scale(...radii), at, detail);
  }

  // Separate normals at every crease keep the facets crisp as the model turns.
  facets(on: Parent, color: number, points: Point[]) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
    geometry.computeVertexNormals();
    return this.add(on, color, geometry, [0, 0, 0], true);
  }

  plate(on: Parent, color: number, at: Point, line: Line, depth: number, bevel = 0.012, detail = false) {
    const shape = new THREE.Shape(line.map(([x, y]) => new THREE.Vector2(x, y)));
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
    }).translate(0, 0, -depth / 2);
    return this.add(on, color, geometry, at, detail);
  }

  /** Closed sections through a curved horn, lock of fur, feather or fabric fold.
   * The artist specifies both radii at each station in the joint's coordinates. */
  sweep(on: Parent, color: number, sections: [number, number, number, number, number][], detail = false, steps = 12) {
    const points: number[] = [],
      indices: number[] = [];
    const along = new THREE.Vector3(),
      across = new THREE.Vector3(),
      normal = new THREE.Vector3();
    const path = sections.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    sections.forEach(([x, y, z, w, d], i) => {
      along.subVectors(path[Math.min(i + 1, path.length - 1)]!, path[Math.max(0, i - 1)]!).normalize();
      if (!i) {
        across.set(1, 0, 0);
        if (Math.abs(along.x) > 0.9) across.set(0, 1, 0);
      }
      normal.crossVectors(along, across).normalize();
      across.crossVectors(normal, along).normalize();
      for (let j = 0; j < steps; j++) {
        const t = (j * Math.PI * 2) / steps;
        const a = Math.cos(t) * w,
          b = Math.sin(t) * d;
        points.push(x + across.x * a + normal.x * b, y + across.y * a + normal.y * b, z + across.z * a + normal.z * b);
        const p = i * steps + j,
          q = i * steps + ((j + 1) % steps);
        if (i) indices.push(p - steps, q - steps, p, q - steps, q, p);
        if (j >= 2 && !i) indices.push(0, p, p - 1);
        if (j >= 2 && i === path.length - 1) indices.push(i * steps, p - 1, p);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return this.add(on, color, g, [0, 0, 0], detail);
  }

  /** A rolled edge sharing the same oval sections and curl as the felt beneath it. */
  brim(on: Parent, color: number, profile: [radius: number, lift: number][]) {
    const points: number[] = [],
      indices: number[] = [];
    const steps = 64;
    for (const [i, [r, lift]] of profile.entries()) {
      for (let j = 0; j < steps; j++) {
        const a = (j * 2 * Math.PI) / steps,
          x = r * Math.cos(a),
          z = r * Math.sin(a);
        points.push(x * 0.621, lift + 0.213 * x ** 4 - 0.025 * z ** 2, z * 0.491);
        const q = i * steps + j,
          next = i * steps + ((j + 1) % steps);
        if (i) indices.push(q - steps, q, next - steps, next - steps, q, next);
      }
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    mesh.setIndex(indices);
    mesh.computeVertexNormals();
    return this.add(on, color, mesh, [0, 0, 0], false);
  }

  piping(on: Parent, color: number, points: Point[], radius: number, detail = true) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return this.add(on, color, new THREE.TubeGeometry(curve, points.length * 4, radius, 8), [0, 0, 0], detail);
  }

  rim(on: Parent, color: number, at: Point, radius: number, width: number) {
    return this.add(on, color, new THREE.TorusGeometry(radius, width, 8, 32), at, true);
  }

  star(on: Parent, color: number, at: Point, radius: number, tips = 4) {
    const line: Line = [];
    for (let i = 0; i < tips * 2; i++) {
      const t = (Math.PI * i) / tips,
        r = i % 2 ? radius * 0.43 : radius;
      line.push([Math.sin(t) * r, Math.cos(t) * r]);
    }
    return this.plate(on, color, at, line, radius * 0.16, radius * 0.04, true);
  }

  finish(): ConceptRig {
    const { root, animate, dispose } = this.base;
    return {
      root,
      animate: (time, motion) => {
        animate(time, motion);
        for (const adjust of this.offsets) adjust();
        if (motion === 'ready') for (const pose of this.ready) pose(time);
        for (const [node, scale] of this.proportions) node.scale.copy(scale);
      },
      dispose: () => {
        for (const shape of this.shapes) shape.dispose();
        for (const paint of this.paints.values()) paint.dispose();
        dispose();
      },
    };
  }
}
