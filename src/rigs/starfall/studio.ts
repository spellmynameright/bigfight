import * as THREE from 'three';
import type { Beat } from '../../entities/bosses/Encounter';
import { ARENA_PRESENTATION } from '../../render/presentation';
import { makeToonMaterial } from '../../render/toon';

export const ink = 0x141532, pearl = 0xfff6da, gold = 0xffdf70, jade = 0x32e5c0, rose = 0xef477e;
export const sides = [-1, 1] as const;
type Point = [number, number, number];
type Paint = THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
export type Part = THREE.Object3D;

export interface Frame {
  time: number;
  beat?: Beat;
  poseId?: string;
  age: number;
  entrance: number;
  wind: number;
  strike: number;
  progress: number;
  bodyX: number;
  bodyY: number;
  hit: number;
  tired: number;
  down: number;
  bounce: number;
  air: number;
  anger: number;
  reduced: boolean;
}

export function joint(parent: Part, name: string, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

/** One palette and one set of geometry per rig. Details share the silhouette of their host. */
export class Studio {
  readonly paints = new Map<number, { paint: Paint; base: THREE.Color }>();
  readonly shapes = new Set<THREE.BufferGeometry>();
  private readonly sphere = new THREE.SphereGeometry(1, 20, 14);
  private readonly bead = new THREE.SphereGeometry(1, 12, 8);

  mesh(on: Part, color: number, geo: THREE.BufferGeometry, at: Point, detail = false) {
    let entry = this.paints.get(color);
    if (!entry) {
      const brass = color === gold;
      const paint = ARENA_PRESENTATION
        ? new THREE.MeshStandardMaterial({ color, roughness: brass ? 0.32 : 0.6, metalness: brass ? 0.42 : 0.04 })
        : makeToonMaterial(color);
      entry = { paint, base: paint.color.clone() };
      this.paints.set(color, entry);
    }
    this.shapes.add(geo);
    const mesh = new THREE.Mesh(geo, entry.paint);
    mesh.position.set(...at);
    mesh.userData.noOutline = detail;
    on.add(mesh);
    return mesh;
  }

  oval(on: Part, color: number, at: Point, radii: Point, detail = false) {
    const mesh = this.mesh(on, color, Math.max(...radii) < 0.19 ? this.bead : this.sphere, at, detail);
    mesh.scale.set(...radii);
    return mesh;
  }

  plate(on: Part, color: number, at: Point, line: [number, number][], depth: number, bevel = 0.035, detail = false) {
    const shape = new THREE.Shape(line.map(([x, y]) => new THREE.Vector2(x, y)));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
    return this.mesh(on, color, geo, [at[0], at[1], at[2] - depth / 2], detail);
  }

  cord(on: Part, color: number, points: Point[], radius: number, detail = false) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    return this.mesh(on, color, new THREE.TubeGeometry(curve, points.length * 3, radius, 8), [0, 0, 0], detail);
  }

  ring(on: Part, color: number, at: Point, radius: number, wire: number) {
    return this.mesh(on, color, new THREE.TorusGeometry(radius, wire, 8, 36), at, true);
  }

  star(on: Part, color: number, at: Point, r: number) {
    const d = r * 0.28;
    return this.plate(on, color, at, [[0, r], [d, d], [r, 0], [d, -d], [0, -r], [-d, -d], [-r, 0], [-d, d]],
      r * 0.2, r * 0.06, true);
  }

  /** The two irises, catchlights and whites blink as a unit under independent brows. */
  eye(on: Part, side: number, at: Point, size: number, iris: number) {
    const socket = joint(on, side < 0 ? 'socket-left' : 'socket-right', ...at);
    socket.scale.setScalar(size);
    const lid = joint(socket, side < 0 ? 'eye-left' : 'eye-right');
    this.oval(lid, ink, [0, 0, 0], [0.96, 1.06, 0.42], true);
    this.oval(lid, pearl, [0, -0.02, 0.09], [0.83, 0.9, 0.4], true);
    const pupil = joint(lid, 'gaze', -0.09 * side, -0.04, 0.41);
    this.oval(pupil, iris, [0, 0, 0], [0.6, 0.71, 0.19], true);
    this.oval(pupil, ink, [0, 0.06, 0.09], [0.43, 0.58, 0.18], true);
    this.oval(pupil, 0xffffff, [-0.16, 0.34, 0.25], [0.18, 0.2, 0.07], true);
    const brow = this.oval(socket, ink, [0, 0.82, 0.36], [1.05, 0.2, 0.19], true);
    return (f: Frame) => {
      const blink = Math.max(0, 1 - Math.abs(f.time % 3.65 - 3.45) * 12);
      const glare = Math.max(f.wind, f.strike, f.anger * 0.6);
      lid.scale.y = 1 - 0.94 * Math.max(blink, f.down, f.hit, f.tired * 0.42);
      brow.rotation.z = side * (0.12 + glare * 0.41 - 0.55 * Math.max(f.hit, f.down, f.tired));
      brow.position.y = 0.91 - 0.29 * glare - f.down * 0.6 + f.hit * 0.2;
      pupil.position.x = -0.09 * side + 0.18 * glare + 0.09 * Math.sin(f.time * 2.1);
      pupil.scale.setScalar(1 - 0.18 * glare);
    };
  }
}
