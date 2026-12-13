import * as T from 'three';
import { makeToonMaterial } from '../render/toon';
import type { BossId } from '../data/types';

const ink = 0x302245,
  gold = 0xffbf33,
  light = 0xfff5bb,
  coral = 0xf05a51,
  teal = 0x24cad9;
const ease = T.MathUtils.smoothstep;
const arc = (p: number) => 4 * p * (1 - p);
type Point = [number, number];

/** Small stage props. Everything runs off the story clock, including the stills for calm motion. */
export class BossStoryProps {
  readonly root = new T.Group();
  private readonly moves: ((time: number) => void)[] = [];
  private readonly paints = new Map<number, T.Material>();
  private readonly shapes = new Set<T.BufferGeometry>();

  constructor(
    id: BossId,
    payoff: number,
    private guest?: T.Group,
  ) {
    this[id]();
    for (let i = 0; i < 16; i++) {
      const star = this.star(this.root, i % 2 ? gold : light, 0.04 + 0.02 * (i % 3));
      const angle = 0.18 + (i % 8) * 0.39;
      this.moves.push(t => {
        const p = (t - payoff - 0.06 * (i % 4)) / 1.35;
        star.visible = p > 0 && p < 1;
        if (!star.visible) return;
        const r = (i < 8 ? 1.14 : 1.9) * (1 - (1 - p) ** 3);
        star.position.set(r * Math.cos(angle), 0.87 + r * Math.sin(angle) - 0.8 * p * p, 0.55);
        star.rotation.z = 4 * p;
        star.scale.setScalar(arc(p));
      });
    }
  }

  private mesh(parent: T.Object3D, shape: T.BufferGeometry, color: number, x = 0, y = 0, z = 0) {
    if (!this.paints.has(color)) {
      const paint =
        color === light || color === ink
          ? new T.MeshBasicMaterial({ color, toneMapped: false })
          : makeToonMaterial(color);
      paint.side = T.DoubleSide;
      this.paints.set(color, paint);
    }
    this.shapes.add(shape);
    const mesh = new T.Mesh(shape, this.paints.get(color)!);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  private ball(parent: T.Object3D, color: number, r: number, x = 0, y = 0, z = 0) {
    return this.mesh(parent, new T.SphereGeometry(r, 16, 10), color, x, y, z);
  }

  private path(parent: T.Object3D, color: number, r: number, points: Point[], z = 0) {
    const curve = new T.CatmullRomCurve3(points.map(([x, y]) => new T.Vector3(x, y, z)));
    return this.mesh(parent, new T.TubeGeometry(curve, 24, r, 7, false), color);
  }

  private star(parent: T.Object3D, color: number, r: number) {
    const shape = new T.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * i) / 5,
        d = i % 2 ? r * 0.49 : r;
      if (!i) shape.moveTo(0, r);
      else shape.lineTo(Math.sin(a) * d, Math.cos(a) * d);
    }
    shape.closePath();
    return this.mesh(parent, new T.ShapeGeometry(shape), color);
  }

  private notes(start: number, x: number, y: number) {
    for (let i = 0; i < 7; i++) {
      const note = new T.Group();
      this.root.add(note);
      const color = [gold, teal, coral][i % 3]!;
      this.ball(note, ink, 0.114).scale.y = 0.78;
      this.ball(note, color, 0.085, 0, 0, 0.05).scale.y = 0.78;
      this.path(note, ink, 0.027, [
        [0.08, 0.01],
        [0.08, 0.32],
        [0.22, 0.23],
      ]);
      this.moves.push(t => {
        const p = (t - start - i * 0.59) / 1.7;
        note.visible = p >= 0 && p < 1;
        if (!note.visible) return;
        note.position.set(x + Math.sin(i * 2.7) * p + 0.12 * Math.sin(7 * p), y + 1.32 * p, 0.62);
        note.rotation.z = 0.3 * Math.sin(5 * p + i);
        note.scale.setScalar(Math.min(1, arc(p) * 1.6));
      });
    }
  }

  private skeletonKing() {
    const drum = new T.Group();
    this.root.add(drum);
    drum.position.set(0, 0, 0.52);
    this.mesh(drum, new T.CylinderGeometry(0.34, 0.32, 0.35, 28), coral, 0, 0.23);
    for (const y of [0.075, 0.39]) {
      this.mesh(drum, new T.CylinderGeometry(0.37, 0.37, 0.09, 28), ink, 0, y);
      this.mesh(drum, new T.CylinderGeometry(0.38, 0.38, 0.047, 28), gold, 0, y);
    }
    this.mesh(drum, new T.CylinderGeometry(0.32, 0.32, 0.02, 28), light, 0, 0.44);
    for (let i = -1; i <= 1; i++) this.star(drum, light, 0.078).position.set(i * 0.19, 0.23, i ? 0.29 : 0.345);
    for (const side of [-1, 1]) {
      const wrist = this.guest?.getObjectByName(side < 0 ? 'wristL' : 'wristR');
      if (!wrist) continue;
      const stick = new T.Group();
      this.root.add(stick);
      const length = 0.33;
      this.path(stick, ink, 0.019, [
        [0, -0.06],
        [0, length],
      ]);
      this.ball(stick, gold, 0.051, 0, length);
      const up = new T.Vector3(0, 1, 0),
        aim = new T.Vector3();
      this.moves.push(t => {
        const strike = ease(t, 9, 9.55) * Math.max(0, Math.cos((t - 9.6) * 10.65) * side);
        stick.position.set(-side * 0.05, -0.09, 0.12);
        wrist.localToWorld(stick.position);
        const hit = Math.asin(T.MathUtils.clamp((0.501 - stick.position.y) / length, -1, 1));
        const angle = 0.32 + strike * (hit - 0.32);
        aim.set(-side * 0.5 * Math.cos(angle), Math.sin(angle), 0.866 * Math.cos(angle));
        stick.quaternion.setFromUnitVectors(up, aim.normalize());
      });
    }
    this.notes(9.6, 0, 0.95);
  }

  private giantGhost() {
    const lamp = new T.Group();
    this.root.add(lamp);
    this.path(lamp, ink, 0.022, [
      [-0.14, 0.24],
      [0, 0.46],
      [0.14, 0.24],
    ]);
    this.mesh(lamp, new T.CylinderGeometry(0.2, 0.2, 0.45, 12), gold);
    for (const side of [-1, 1]) {
      this.mesh(lamp, new T.CylinderGeometry(0.25, 0.26, 0.1, 16), ink, 0, side * 0.24);
      this.path(
        lamp,
        ink,
        0.025,
        [
          [side * 0.17, -0.22],
          [side * 0.17, 0.22],
        ],
        0.14,
      );
    }
    const glow = this.ball(lamp, light, 0.15, 0, 0, 0.15);
    const rays = this.star(lamp, light, 0.68);
    rays.position.z = -0.27;
    this.moves.push(t => {
      const lit = ease(t, 6.8, 7.25);
      lamp.position.set(-0.78 + 0.84 * ease(t, 7.4, 9.3), 0.3 + lit * (1.34 + 0.08 * Math.sin(t * 4)), 0.37);
      lamp.rotation.z = 0.16 * Math.sin(4 * t) * lit;
      glow.scale.setScalar(lit);
      rays.scale.setScalar(lit * (0.88 + 0.1 * Math.sin(4 * t)));
      rays.rotation.z = t * 0.6;
    });
  }

  private giantEagle() {
    // Each glint hangs for a moment where Pico flew, then fades as the loop closes.
    for (let i = 0; i < 22; i++) {
      const when = 9.35 + i * 0.135;
      const { x, y, z } = firstFlight(when);
      const glint = this.star(this.root, i % 2 ? gold : light, 0.092);
      glint.position.set(x, y + 0.3, z - 0.14);
      this.moves.push(t => {
        const age = t - when;
        glint.visible = age > 0 && age < 1.32;
        if (!glint.visible) return;
        glint.scale.setScalar(arc(age / 1.32));
        glint.rotation.z = age * 2.4;
      });
    }
  }

  private lavaGolem() {
    const pot = new T.Group();
    this.root.add(pot);
    pot.position.set(-0.33, 0, 0.4);
    this.mesh(pot, new T.CylinderGeometry(0.47, 0.28, 0.42, 32), coral, 0, 0.21);
    this.mesh(pot, new T.TorusGeometry(0.47, 0.04, 10, 32), ink, 0, 0.42).rotation.x = Math.PI / 2;
    this.star(pot, light, 0.14).position.set(0, 0.24, 0.405);
    const corn = this.ball(pot, gold, 0.155, 0, 0.47);
    for (let i = 0; i < 5; i++) {
      const spark = this.ball(pot, i % 2 ? gold : coral, 0.05);
      this.moves.push(t => {
        const p = (t - 7.48 - 0.24 * i) / 0.93;
        spark.visible = p >= 0 && p < 1;
        if (spark.visible) spark.position.set(0.95 * (1 - p), 0.46 + 0.34 * arc(p), 0.05);
      });
    }
    const puff = new T.Group();
    pot.add(puff);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      this.ball(
        puff,
        i % 3 ? 0xffeac3 : 0xffcb6a,
        0.26 + 0.06 * (i % 2),
        0.29 * Math.sin(a),
        0.26 * Math.cos(a),
        0.18 * Math.sin(i),
      );
    }
    this.moves.push(t => {
      corn.visible = t < 9.7;
      corn.position.y = 0.47 + 0.043 * ease(t, 7.4, 9.7) * Math.sin(t * 35);
      puff.visible = !corn.visible;
      const launch = ease(t, 9.7, 11.2);
      puff.position.y = 0.53 + 1.45 * arc(launch) + 0.41 * launch + 0.16 * arc(ease(t, 11.2, 11.66));
      puff.rotation.z = launch * 6.28;
      puff.scale.setScalar(ease(t, 9.7, 9.86));
    });
  }

  private galeCrab() {
    const kite = new T.Group();
    this.root.add(kite);
    const corners: Point[] = [
      [0, 0.51],
      [0.42, 0.08],
      [0, -0.56],
      [-0.42, 0.08],
    ];
    corners.forEach(([x, y], i) => {
      const [a, b] = corners[(i + 1) % 4]!;
      const shape = new T.Shape();
      shape.moveTo(x, y);
      shape.lineTo(a, b);
      shape.lineTo(0, 0);
      this.mesh(kite, new T.ShapeGeometry(shape), [gold, coral, teal, light][i]!);
      this.path(kite, ink, 0.024, [
        [x, y],
        [a, b],
      ]);
    });
    this.path(kite, ink, 0.018, [
      [0, -0.53],
      [0.18, -0.81],
      [0, -1.09],
    ]);
    this.mesh(kite, new T.BoxGeometry(0.45, 0.29, 0.06), ink, 0, -1.14);
    this.mesh(kite, new T.BoxGeometry(0.41, 0.25, 0.06), light, 0, -1.14, 0.01);
    this.path(
      kite,
      coral,
      0.018,
      [
        [-0.19, -1.04],
        [0, -1.18],
        [0.19, -1.04],
      ],
      0.05,
    );
    this.star(kite, coral, 0.08).position.set(0, -1.16, 0.08);
    this.moves.push(t => {
      const rise = ease(t, 10.05, 11.65),
        away = ease(t, 11.5, 16);
      kite.position.set(
        -0.45 + 0.49 * rise + 1.95 * away,
        1.24 + 0.83 * rise + 1.67 * away + 0.055 * Math.sin(5 * t),
        0.28 - 2 * away,
      );
      kite.rotation.z = 0.32 * (1 - rise) + 0.18 * Math.sin(t * 4);
      kite.scale.setScalar(1 - 0.66 * away);
      kite.scale.x *= 0.36 + 0.64 * ease(t, 9.4, 10.4);
    });
  }

  private bellBloom() {
    for (const side of [-1, 1]) {
      const bell = new T.Group();
      this.root.add(bell);
      bell.position.set(side * 0.39, 1.93, 0);
      this.ball(bell, ink, 0.085);
      this.ball(bell, gold, 0.225, 0, -0.25);
      this.mesh(bell, new T.CylinderGeometry(0.22, 0.29, 0.29, 24), gold, 0, -0.41);
      this.mesh(bell, new T.CylinderGeometry(0.31, 0.31, 0.065, 24), ink, 0, -0.56);
      this.ball(bell, coral, 0.09, 0, -0.64);
      this.moves.push(t => {
        const first = side < 0 ? 3.9 : 5;
        const swing = (s: number) => (s < 0 ? 0 : Math.sin(12 * s) * Math.exp(-1.74 * s));
        bell.rotation.z = side * (0.54 * swing(t - first) + 0.75 * swing(t - 10.4));
      });
    }
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 0.33,
        y = 0.29 + 0.18 * (i % 3);
      this.path(this.root, 0x298869, 0.03, [
        [x, 0],
        [x, y - 0.015],
      ]);
      const flower = new T.Group();
      this.root.add(flower);
      flower.position.set(x, y, 0.09);
      for (let j = 0; j < 6; j++)
        this.ball(flower, i % 2 ? 0xfe82ba : light, 0.102, 0.125 * Math.sin(j * 1.047), 0.125 * Math.cos(j * 1.047));
      this.ball(flower, gold, 0.099, 0, 0, 0.08);
      this.moves.push(t => flower.scale.setScalar(0.28 + 0.72 * ease(t, 10.4 + i * 0.29, 10.9 + i * 0.29)));
    }
    this.notes(10.4, 0, 1.25);
  }

  private orbitOwl() {
    const points: Point[] = [
      [0, 1.6],
      [-0.78, 2.15],
      [-0.94, 1.52],
      [0, 0.69],
      [0.94, 1.52],
      [0.78, 2.15],
      [0, 1.6],
    ];
    points.slice(0, -1).forEach(([x, y], i) => {
      const star = this.star(this.root, gold, 0.19);
      this.star(star, light, 0.12).position.z = 0.01;
      const [a, b] = points[i + 1]!;
      const thread = this.path(this.root, light, 0.018, [
        [0, 0],
        [a - x, b - y],
      ]);
      thread.position.set(x, y, -0.12);
      this.moves.push(t => {
        const p = ease(t, 10 + i * 0.16, 11.3 + i * 0.16),
          theta = t * 1.4 + (i * Math.PI) / 3;
        star.position.set(
          x * p + 0.37 * (1 - p) * Math.cos(theta),
          y * p + (0.66 + 0.32 * Math.sin(theta)) * (1 - p),
          0.26,
        );
        star.rotation.z = theta * (1 - p);
        thread.scale.setScalar(ease(t, 12.1 + i * 0.26, 12.4 + i * 0.26));
      });
    });
  }

  draw(t: number) {
    for (const move of this.moves) move(t);
  }

  dispose() {
    for (const shape of this.shapes) shape.dispose();
    for (const paint of this.paints.values()) paint.dispose();
    this.root.removeFromParent();
  }
}

export function firstFlight(time: number) {
  const loop = ease(time, 9.02, 12.16) * Math.PI * 2;
  const lift = ease(time, 8.66, 9.43) - ease(time, 11.94, 12.56);
  return {
    x: 0.79 * Math.sin(loop),
    y: (1 - Math.cos(loop)) * 0.66 + 0.53 * lift + 0.038 * Math.sin(19 * time) * lift,
    z: -0.45 * Math.sin(loop),
    roll: loop,
    lift,
  };
}
