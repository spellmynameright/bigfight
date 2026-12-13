import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Rig } from '../rigs/FighterRig';
import { makeToonMaterial } from '../render/toon';
import { harvestPops, stompPops } from './bossStories';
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
    private hero: Rig,
    private boss: T.Group,
    private guest?: T.Group,
  ) {
    this[id]();
  }

  // A ground plane under the entire cast, including the rear feet and the landing spot.
  floor(accent: string) {
    const surface = new T.PlaneGeometry(48, 12, 1, 12);
    const top = new T.Color(accent).lerp(new T.Color(0x292451), 0.72);
    const bottom = new T.Color(0x191632);
    const colors: number[] = [];
    for (let row = 0; row <= 12; row++) {
      const color = top.clone().lerp(bottom, Math.min(1, row / 3.4));
      colors.push(...color.toArray(), ...color.toArray());
    }
    surface.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    this.paints.set(-1, new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    const floor = this.mesh(this.root, surface, -1, 0, -0.035, 4.55);
    floor.rotation.x = -Math.PI / 2;
    this.paints.set(-2, new T.MeshBasicMaterial({ color: accent, toneMapped: false }));
    this.mesh(this.root, new T.BoxGeometry(48, 0.03, 0.04), -2, 0, -0.026, -1.45);
    this.paints.set(
      -3,
      new T.MeshBasicMaterial({ color: 0x211938, transparent: true, opacity: 0.25, depthWrite: false }),
    );
    for (let i = -8; i <= 8; i++) {
      const seam = this.mesh(this.root, new T.PlaneGeometry(0.012, 8), -3, i, -0.031, 2.55);
      seam.rotation.x = -Math.PI / 2;
    }
  }

  private group(parent: T.Object3D = this.root) {
    const group = new T.Group();
    parent.add(group);
    return group;
  }

  private wind(start: number, x: number, y: number, drift = -1, rise = 1) {
    for (let i = 0; i < 6; i++) {
      const curl = this.path(
        this.root,
        i % 2 ? light : teal,
        0.017,
        [
          [0, 0],
          [-0.32, -0.05],
          [-0.62, 0.04],
          [-0.72, 0.2],
          [-0.64, 0.26],
          [-0.57, 0.21],
        ],
        0.38,
      );
      this.moves.push(t => {
        const p = (t - start - i * 0.19) / 1.08;
        curl.visible = p > 0 && p < 1;
        if (!curl.visible) return;
        curl.position.x = x + p * drift;
        curl.position.y = y + p * p * rise + (i % 3) * 0.12;
        curl.scale.setScalar(arc(p));
        curl.scale.x *= -Math.sign(drift);
        curl.rotation.z = -0.9 * p;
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
    const hole = this.group(drum);
    const print = this.ball(hole, ink, 0.165, 0, 0.45, 0);
    print.scale.set(0.74, 0.16, 1.12);
    this.ball(hole, ink, 0.087, 0, 0.45, -0.226).scale.y = 0.28;
    const patch = this.group();
    this.mesh(patch, new T.CylinderGeometry(0.34, 0.34, 0.035, 24), 0xc43362);
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI) / 7;
      this.ball(patch, gold, 0.022, 0.31 * Math.cos(a), 0.018, 0.31 * Math.sin(a));
    }
    this.moves.push(t => {
      const tilt = ease(t, 6.9, 7.9) - ease(t, 10.2, 11.1);
      drum.rotation.x = tilt * 1.02;
      drum.position.y = 0.32 * tilt;
      drum.position.x = -0.52 * tilt;
      const mend = ease(t, 31.4, 32.85);
      patch.visible = mend > 0;
      patch.position.set(1.52 * (1 - mend), 0.47 + 0.67 * (1 - mend) + 0.62 * arc(mend), 0.52);
      patch.rotation.z = 1.15 * (1 - mend);
      patch.scale.x = 0.25 + 0.75 * mend;
      hole.visible = mend < 1;
    });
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
        const strike =
          (t >= 45.4 ? ease(t, 45.4, 45.65) - ease(t, 46.95, 47.2) : ease(t, 32.8, 33) - ease(t, 38.6, 38.8)) *
          Math.max(0, Math.cos(((t - (t >= 45.4 ? 45.7 : 33)) * Math.PI) / 0.375) * side);
        stick.position.set(-side * 0.05, -0.09, 0.12);
        wrist.localToWorld(stick.position);
        const hit = Math.asin(T.MathUtils.clamp((0.501 - stick.position.y) / length, -1, 1));
        const angle = 0.32 + strike * (hit - 0.32);
        aim.set(-side * 0.5 * Math.cos(angle), Math.sin(angle), 0.866 * Math.cos(angle));
        stick.quaternion.setFromUnitVectors(up, aim.normalize());
      });
    }
    this.notes(33, 0, 0.95);
    this.notes(45.7, 0, 0.95);
  }

  private giantGhost() {
    const mist = new T.MeshBasicMaterial({ color: 0xb0d9e6, transparent: true, opacity: 0.24, depthWrite: false });
    this.paints.set(0xb0d9e6, mist);
    for (let i = 0; i < 18; i++) {
      const cloud = this.ball(this.root, 0xb0d9e6, 1);
      this.moves.push(t => {
        const suck = ease(t, 31 + i * 0.06, 33 + i * 0.07);
        cloud.visible = suck < 1;
        cloud.position.set(
          (1 - suck) * (3.4 * Math.sin(i * 8 + 0.4 * t)) + 1.45 * suck,
          (1 - suck) * (0.14 + (i % 5) * 0.18) + 1.4 * suck,
          i % 3 ? -0.7 : 0.85,
        );
        cloud.scale.set(1.3 * (1 - suck), 0.13 * (1 - suck), 0.18);
      });
    }
    for (let i = 0; i < 5; i++) {
      const lamp = this.group();
      this.mesh(lamp, new T.CylinderGeometry(0.115, 0.115, 0.26, 12), gold);
      for (const sign of [-1, 1]) this.mesh(lamp, new T.CylinderGeometry(0.14, 0.14, 0.05, 12), ink, 0, sign * 0.13);
      this.star(lamp, light, 0.26).position.z = -0.13;
      this.moves.push(t => {
        const p = ease(t, 34.2 + 0.3 * i, 35.2 + 0.3 * i);
        lamp.scale.setScalar(p);
        const arch = 0.36 * Math.sin(i * Math.PI / 4);
        lamp.position.set(1 - i * 0.55, 1.86 + (0.35 + arch) * p + 0.05 * Math.cos(i + 3 * t), -0.64);
      });
    }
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
      const lit = ease(t, 27.3, 28.1);
      const guide = ease(t, 33.7, 35.4);
      lamp.position.set(
        -0.78 + 0.84 * ease(t, 27.4, 29.3) - 0.59 * guide,
        0.3 + lit * (1.34 + 0.08 * Math.sin(t * 4)) - 0.22 * guide,
        0.37,
      );
      const since = t - (t >= 24.7 ? 24.7 : 22.7);
      const wobble = since < 0 ? 0 : 0.39 * Math.sin(13 * since) * Math.exp(-4 * since);
      lamp.rotation.z = 0.16 * Math.sin(4 * t) * lit + wobble;
      glow.scale.setScalar(lit);
      rays.scale.setScalar(lit * (0.88 + 0.1 * Math.sin(4 * t)));
      rays.rotation.z = t * 0.6;
    });
  }

  private giantEagle() {
    const pile = this.group();
    pile.position.x = -0.22;
    this.paints.set(-4, new T.MeshBasicMaterial({ color: ink, transparent: true, opacity: 0.42, depthWrite: false }));
    const shadow = this.mesh(pile, new T.CircleGeometry(0.54, 32), -4, -0.72, -0.01, -0.08);
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.y = 0.64;
    for (let i = 0; i < 5; i++) {
      const quilt = this.group(pile);
      const color = i % 2 ? teal : coral;
      this.mesh(quilt, new RoundedBoxGeometry(0.78, 0.145, 0.49, 3, 0.07), color);
      this.path(
        quilt,
        light,
        0.012,
        [
          [-0.32, 0.023],
          [-0.11, 0.008],
          [0.12, 0.024],
          [0.32, 0.014],
        ],
        0.241,
      );
      for (let j = -2; j <= 2; j++) this.star(quilt, light, 0.033).position.set(0.13 * j, -0.02, 0.246);
      quilt.position.set(-0.72 + 0.048 * Math.cos(i * 3), 0.067 + i * 0.125, -0.18);
      quilt.rotation.z = 0.046 * Math.sin(5 * i);
      quilt.rotation.y = 0.1 * Math.sin(i * 6);
    }
    for (const side of [-1, 1]) {
      const mitt = this.group(pile);
      mitt.position.set(-0.94 + side * 0.078, 0.66, 0.034);
      mitt.rotation.z = side * 0.24;
      mitt.rotation.x = -1.05;
      this.ball(mitt, teal, 0.078).scale.y = 1.38;
      this.ball(mitt, teal, 0.04, 0.074 * side, -0.03);
      this.mesh(mitt, new RoundedBoxGeometry(0.13, 0.055, 0.103, 2, 0.02), light, 0, -0.1);
    }
    const crest = this.boss.getObjectByName('raptor-head') ?? this.boss;
    const perch = new T.Vector3();
    const sock = this.group();
    this.mesh(sock, new T.CylinderGeometry(0.095, 0.09, 0.3, 12), coral, 0, 0.12);
    this.mesh(sock, new T.CylinderGeometry(0.111, 0.111, 0.085, 12), light, 0, 0.255);
    this.ball(sock, coral, 0.105, -0.067, 0).scale.x = 1.64;
    this.ball(sock, light, 0.091, -0.163, 0);
    this.moves.push(t => {
      pile.visible = t < 39.3;
      const gust = ease(t, 36.8, 39.1);
      crest.localToWorld(perch.set(0.02, 0.63, 0.115));
      sock.position.set(pile.position.x - 0.56, 0.735, -0.04).lerp(perch, gust);
      sock.position.y += 0.87 * arc(gust);
      sock.position.z += 0.35 * arc(gust);
      sock.rotation.z = -0.5 + gust * (2 * Math.PI + 0.82) + 0.19 * Math.sin(7 * t) * gust;
    });
    this.wind(30.45, 1.26, 0.43);
    // Pico's first gust catches the sock. The air curls back above the quilts.
    this.wind(36.13, 0.18, 0.37);
    this.wind(37.1, -0.91, 1.03, 1.88, 1.44);
    // Each glint hangs for a moment where Pico flew, then fades as the loop closes.
    for (let i = 0; i < 22; i++) {
      const when = 9.35 + i * 0.135;
      const { x, y, z } = firstFlight(when);
      const glint = this.star(this.root, i % 2 ? gold : light, 0.092);
      glint.position.set(x, y + 0.3, z - 0.14);
      this.moves.push(t => {
        const age = t - 22.2 - when;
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
    const earth = this.ball(pot, 0x63354e, 0.42, 0, 0.4);
    earth.scale.y = 0.15;
    const plant = this.group(pot);
    plant.position.y = 0.44;
    this.path(plant, 0x298869, 0.038, [
      [0, 0],
      [-0.09, 0.46],
      [0.04, 0.96],
      [-0.03, 1.36],
    ]);
    for (let i = 0; i < 5; i++) {
      const sign = i % 2 ? -1 : 1;
      const leaf = this.ball(plant, i % 2 ? 0x42ce73 : 0x87e446, 0.17, 0.2 * sign, 0.37 + i * 0.21);
      leaf.scale.set(1.7, 0.55, 0.67);
      leaf.rotation.z = 0.64 * sign;
    }
    const flame = this.group();
    this.ball(flame, coral, 0.128).scale.y = 1.28;
    this.ball(flame, gold, 0.085, 0, -0.022, 0.068).scale.y = 1.25;
    this.mesh(flame, new T.ConeGeometry(0.109, 0.24, 12), coral, 0, 0.148);
    this.moves.push(t => {
      // Carry the flame over Ember, then warm the soil beside the seed.
      const drift = ease(t, 31.6, 32.78);
      const warmth = ease(t, 31.4, 31.88) - ease(t, 33.1, 33.56);
      flame.position.set(0.96 - 1.05 * drift, 1.03 + 0.49 * arc(drift) - 0.37 * drift, 0.48);
      flame.scale.setScalar(warmth * (0.76 + 0.1 * Math.sin(t * 16)));
      flame.rotation.z = 0.14 * Math.sin(19 * t);
    });
    for (let i = 0; i < 9; i++) {
      const spark = this.star(this.root, i % 2 ? gold : coral, 0.06);
      this.moves.push(t => {
        const p = (t - 31.6 - i * 0.09) / 1.28;
        spark.visible = p > 0 && p < 1;
        if (spark.visible) spark.position.set(0.96 - 1.29 * p, 1.03 - 0.57 * p + 0.59 * arc(p), 0.51);
      });
    }
    const spilled = this.group(pot);
    this.moves.push(t => { spilled.visible = t < 3; });
    stompPops.forEach((pop, i) => {
      this.popKernel(spilled, 1.87 + i * 0.31, 0.075, 0.15, pop, i);
    });
    this.harvest(pot);
    this.moves.push(t => {
      const sow = ease(t, 29.6, 32.24);
      corn.visible = sow < 1;
      corn.position.set(0.98 * (1 - sow), 0.7 + 0.65 * arc(sow) - 0.33 * sow, 0.04);
      corn.scale.setScalar(1 - 0.75 * sow);
      const grow = ease(t, 33, 35.8);
      plant.scale.setScalar(grow);
      plant.rotation.z = 0.1 * Math.sin(t * 4) * (1 - ease(t, 38, 42));
      // After the watering scene, Golem uses the same small flame to cook for everyone.
      if (t >= 42) {
        const first = harvestPops[0]!.at;
        const last = harvestPops[harvestPops.length - 1]!.at;
        const cook = ease(t, first - 1.1, first);
        const row = ease(t, first, last);
        flame.position.set(1.19 - 1.55 * cook, 1.02 + 0.81 * cook + 0.38 * arc(cook) - 0.43 * row, 0.79);
        flame.scale.setScalar((cook - ease(t, last, last + 0.22)) * (0.7 + 0.1 * Math.sin(t * 19)));
      }
    });
  }

  private harvest(pot: T.Group) {
    const crop = this.group(pot);
    crop.name = 'picnic-corn';
    const cob = this.group(crop);
    cob.position.set(-0.03, 1.57, 0.1);
    this.ball(cob, 0xd58023, 0.16).scale.y = 1.84;
    for (const side of [-1, 1]) {
      const husk = this.ball(cob, 0x55bb47, 0.1, side * 0.15, -0.21);
      husk.scale.set(0.76, 2.1, 0.75);
      husk.rotation.z = -side * 0.59;
    }
    this.moves.push(t => {
      crop.visible = t + 1e-8 >= 42; // Same cut tolerance as panelAt.
    });
    harvestPops.forEach((pop, i) => {
      const y = (2 - i) * 0.107;
      for (const side of [-1, 1]) this.ball(cob, gold, 0.064, side * 0.103, y, 0.08);
      this.popKernel(crop, cob.position.x, cob.position.y + y, cob.position.z + 0.155, pop, i);
    });
  }

  private popKernel(
    batch: T.Group, x: number, y: number, z: number,
    { at, land, flight }: (typeof harvestPops)[number], index: number,
  ) {
    const kernel = this.ball(batch, 0xffdd44, 0.067, x, y, z);
    const puff = this.group(batch);
    puff.name = 'popcorn';
    this.ball(puff, 0xffbc47, 0.095);
    for (let j = 0; j < 5; j++) {
      const a = j * Math.PI * 0.4;
      this.ball(puff, j % 2 ? light : 0xfff6dc, 0.091, 0.08 * Math.sin(a), 0.08 * Math.cos(a), 0.052 * Math.sin(j * 4));
    }
    const shadow = this.ball(batch, ink, 0.15);
    this.moves.push(t => {
      const age = t - at;
      kernel.visible = age < 0;
      kernel.scale.setScalar(1 + 0.45 * ease(age, -0.13, 0));
      puff.visible = shadow.visible = age >= 0;
      if (!puff.visible || !batch.visible) return;
      const p = Math.min(1, age / flight);
      const bounce = arc(T.MathUtils.clamp((age - flight) / 0.27, 0, 1));
      const height = T.MathUtils.lerp(y, 0.162, p) + 3.2 * flight * flight * p * (1 - p) + 0.135 * bounce;
      puff.position.set(T.MathUtils.lerp(x, land, p), height, z + (0.44 + (index % 2) * 0.17) * p);
      puff.rotation.z = Math.sign(land - x) * (2 * Math.PI * p + 0.34 * bounce);
      puff.scale.setScalar(0.52 + 0.48 * ease(age, 0, 0.07) + 0.32 * arc(ease(age, 0, 0.16)));
      shadow.position.set(puff.position.x, 0.004, puff.position.z);
      shadow.scale.set(1, 0.025, 0.62).multiplyScalar(1 - 0.28 * height);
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
    const face = this.group(kite);
    face.position.set(0, 0.04, 0.06);
    this.ball(face, coral, 0.166).scale.set(1.3, 0.78, 0.42);
    for (const side of [-1, 1]) {
      this.ball(face, ink, 0.068, 0.086 * side, 0.08, 0.056);
      this.ball(face, light, 0.044, 0.086 * side, 0.08, 0.088);
      this.ball(face, ink, 0.024, 0.086 * side, 0.08, 0.119);
      this.ball(face, coral, 0.08, 0.24 * side, 0.024, 0.03);
    }
    this.path(
      face,
      ink,
      0.014,
      [
        [-0.05, -0.026],
        [0, -0.059],
        [0.06, -0.026],
      ],
      0.077,
    );
    const loop = this.mesh(this.root, new T.TorusGeometry(0.21, 0.024, 8, 32), gold);
    const cord = this.mesh(this.root, new T.CylinderGeometry(0.015, 0.015, 1, 8), ink);
    const palm = this.boss.getObjectByName('back-claw')!.getObjectByName('palm')!;
    const silk = this.boss.getObjectByName('kite-streamer')!;
    const hand = this.hero.joints.foreArmR;
    const anchor = new T.Vector3(),
      tip = new T.Vector3(),
      direction = new T.Vector3();
    const up = new T.Vector3(0, 1, 0);
    this.wind(35.45, 1.19, 0.64);
    this.wind(37.15, 1.19, 0.68);
    for (let i = 0; i < 3; i++) {
      const ribbon = this.path(
        this.root,
        i % 2 ? teal : coral,
        0.04,
        [
          [0, 0],
          [0.18, 0.07],
          [0.29, -0.06],
          [0.4, 0],
        ],
        0.22,
      );
      this.moves.push(t => {
        const p = ease(t, 31.5 + i * 0.32, 33.6 + i * 0.32);
        ribbon.visible = p > 0 && p < 1;
        ribbon.position.set(1.28 - 1.9 * p, 1.72 - 1.52 * p + 0.22 * Math.sin(9 * p), 0.33);
        ribbon.rotation.z = t * 3;
      });
    }
    this.moves.push(t => {
      const inspect = ease(t, 17.4, 20.75);
      const rise = ease(t, 35.2, 38.6);
      kite.position.set(
        -0.49 + 0.39 * inspect + 0.33 * rise + 0.1 * Math.sin(t * 3) * rise,
        0.56 + 0.51 * inspect + 1.01 * rise + 0.06 * Math.sin(5 * t),
        0.22,
      );
      kite.rotation.z = 0.69 * (1 - inspect) + 0.14 * Math.sin(t * 4);
      kite.scale.setScalar(1 - 0.26 * rise);
      kite.scale.x *= 0.42 + 0.58 * inspect;
      silk.visible = t < 32;
      const grip = ease(t, 34.4, 36.9);
      hand.getWorldPosition(anchor);
      palm.getWorldPosition(tip);
      anchor.lerp(tip, grip);
      loop.visible = cord.visible = t >= 33.35;
      loop.position.copy(anchor);
      loop.position.z += 0.2;
      loop.rotation.x = 0.52;
      loop.scale.setScalar(0.75 + 0.24 * grip);
      kite.localToWorld(tip.set(0, -0.56, 0));
      direction.subVectors(tip, loop.position);
      cord.scale.y = direction.length();
      cord.position.lerpVectors(tip, loop.position, 0.5);
      cord.quaternion.setFromUnitVectors(up, direction.normalize());
    });
  }

  private bellBloom() {
    const bell = this.group();
    this.ball(bell, ink, 0.054);
    this.ball(bell, gold, 0.165, 0, -0.18);
    this.mesh(bell, new T.CylinderGeometry(0.16, 0.22, 0.19, 24), gold, 0, -0.3);
    this.mesh(bell, new T.CylinderGeometry(0.24, 0.24, 0.052, 24), ink, 0, -0.4);
    this.ball(bell, coral, 0.064, 0, -0.47);
    this.path(
      bell,
      ink,
      0.015,
      [
        [-0.06, -0.4],
        [0.02, -0.32],
        [-0.045, -0.26],
        [0.02, -0.18],
      ],
      0.21,
    );
    const stand = this.group();
    this.path(stand, ink, 0.034, [
      [-0.64, 0],
      [-0.64, 1.09],
      [-0.32, 1.39],
      [0, 1.24],
      [0, 1.13],
    ]);
    this.mesh(stand, new T.CylinderGeometry(0.12, 0.19, 0.075, 24), gold, -0.64, 0.04);
    this.moves.push(t => {
      const hit = t - 33.24;
      bell.position.set(0, 1.13, 0);
      bell.rotation.z = hit < 0 ? 0.035 * Math.sin(t * 3) : Math.sin(hit * 14) * Math.exp(-1.65 * hit);
      const voice = t < 2 ? Math.sin(20 * t) * 0.43 : t < 30.5 && t > 28 ? Math.sin(6 * t) * 0.26 : 0;
      for (const name of ['echo-vine', 'lead-vine']) {
        const cup = this.boss.getObjectByName(name)?.getObjectByName('conducting-bell');
        if (cup) cup.rotation.z = voice;
      }
    });
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 0.33,
        y = 0.29 + 0.18 * (i % 3);
      const stem = this.path(this.root, 0x298869, 0.03, [
        [x, 0],
        [x, y - 0.015],
      ]);
      const flower = new T.Group();
      this.root.add(flower);
      flower.position.set(x, y, 0.09);
      for (let j = 0; j < 6; j++)
        this.ball(flower, i % 2 ? 0xfe82ba : light, 0.102, 0.125 * Math.sin(j * 1.047), 0.125 * Math.cos(j * 1.047));
      this.ball(flower, gold, 0.099, 0, 0, 0.08);
      this.moves.push(t => {
        const jump = i === 3 ? arc(ease(t, 32.74, 33.74)) : 0;
        flower.position.y = y + 0.28 * jump;
        stem.scale.y = flower.position.y / y;
        flower.scale.setScalar(0.32 + 0.68 * ease(t, i === 3 ? 33.24 : 44.8, i === 3 ? 33.8 : 45.6));
      });
    }
    this.notes(33.24, 0, 0.73);
  }

  private orbitOwl() {
    // The little light from Owl’s sleeve becomes the point of the compass.
    const points: Point[] = [
      [-0.42, 1.5],
      [-1.17, 1.96],
      [-0.68, 0.92],
      [0, 0.53],
      [0.68, 0.92],
      [1.17, 1.96],
      [0, 2.45],
    ];
    const colors = [0xffda61, 0x78f5ee, 0xffe185, 0xff8764, 0x70f2ed, 0xffaed9, 0xf4d7ff];
    const stars = points.map(([x, y], i) => {
      const star = this.star(this.root, colors[i]!, i === 6 ? 0.219 : 0.153);
      this.star(star, light, 0.087).position.z = 0.014;
      this.moves.push(t => {
        const little = i === 6;
        const appear = little
          ? ease(t, 11.6, 12.1)
          : i === 0
            ? ease(t, 33.2, 33.9)
            : ease(t, 39.7 + i * 0.26, 40.3 + i * 0.26);
        const rise = ease(t, 39.65 + i * 0.34, 40.9 + i * 0.44);
        const catchIt = ease(t, 22, 24.6);
        const link = ease(t, 33.2, 35.3);
        const sx = little ? 1.27 - 1.26 * catchIt : i === 0 ? -0.77 : 1.7;
        const sy = little ? 1.06 - 0.24 * catchIt + 0.86 * link : i === 0 ? 1.6 : 1.14;
        star.position.set(
          sx + (x - sx) * rise - 0.52 * arc(rise),
          sy + (y - sy) * rise + 0.37 * arc(rise) + 0.055 * Math.sin(4 * t + i),
          0.42,
        );
        star.scale.setScalar(appear * (little ? 1 - 0.58 * catchIt + 0.67 * link : 1));
        star.rotation.z = 0.13 * Math.sin(3 * t + i) + rise * Math.PI * 2;
      });
      return star;
    });
    for (const [i, j] of [
      [0, 6],
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [3, 6],
    ] as const) {
      const thread = this.mesh(this.root, new T.CylinderGeometry(0.012, 0.012, 1, 8), light);
      const dir = new T.Vector3(),
        up = new T.Vector3(0, 1, 0);
      this.moves.push(t => {
        const a = stars[i]!.position,
          b = stars[j]!.position;
        const start = i === 0 && j === 6 ? 34.4 : 41.3 + 0.4 * Math.min(i, 5);
        const p = ease(t, start, start + 0.4);
        thread.visible = p > 0;
        dir.subVectors(b, a);
        thread.scale.y = dir.length() * p;
        thread.position.lerpVectors(a, b, 0.5 * p);
        thread.position.z -= 0.02;
        thread.quaternion.setFromUnitVectors(up, dir.normalize());
      });
    }
    for (let i = 0; i < 36; i++) {
      const spark = this.star(this.root, i % 2 ? gold : light, 0.028 + 0.018 * (i % 3));
      this.moves.push(t => {
        spark.position.set(3.8 * Math.sin(23 * i), 1.15 + 1.7 * Math.abs(Math.cos(8 * i)), -0.82);
        spark.scale.setScalar(ease(t, 41 + i * 0.08, 42 + i * 0.08) * (0.78 + 0.46 * Math.sin(3 * t + i)));
      });
    }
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
    x: 0.79 * Math.sin(loop) + 0.31 * ease(time, 10.7, 12.54),
    y: (1 - Math.cos(loop)) * 0.66 + 0.53 * lift + 0.038 * Math.sin(19 * time) * lift,
    z: 0.48 * lift - 0.45 * Math.sin(loop),
    roll: loop,
    lift,
  };
}
