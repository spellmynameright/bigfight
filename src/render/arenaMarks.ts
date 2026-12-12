import * as THREE from 'three';
import type { Player } from '../entities/Player';
import { braced, canRide, flowerCycle, flowerIn, inLane, sideOn, type Arena, type Side } from '../physics/starfall';
import { MeshBucket, rgb, type V2 } from '../stages/meshKit';

const INK = 0x171843;
const PEARL = 0xf2fffd;
const JADE = 0x32e5c0;
const SKY = 0x64cfff;
const GOLD = 0xffdf70;
const TAU = Math.PI * 2;
const SIDES = [-1, 1] as const;
const FLOWER_WARNING = 90;
const FLOWER_RELEASE = 18;

/** Draw each piece once. Layer the cutouts in index order, all on the fighter plane. */
class Art extends MeshBucket {
  shape(points: V2[], color: number): void {
    const tint = rgb(color);
    this.polygonXY(points, 0, () => tint);
  }

  oval(x: number, y: number, w: number, h: number, color: number, angle = 0): void {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    this.shape(Array.from({ length: 32 }, (_, i) => {
      const dx = w * Math.cos(i * TAU / 32);
      const dy = h * Math.sin(i * TAU / 32);
      return [x + dx * c - dy * s, y + dx * s + dy * c];
    }), color);
  }

  star(x: number, y: number, size: number, color: number): void {
    for (const k of [1, 0.7]) {
      const r = size * k;
      const t = r * 0.3;
      this.shape([[x, y + r], [x + t, y + t], [x + r * 0.8, y], [x + t, y - t],
        [x, y - r], [x - t, y - t], [x - r * 0.8, y], [x - t, y + t]], k === 1 ? INK : color);
    }
  }

  chevron(x: number, y: number, size: number, color: number): void {
    for (const k of [1, 0.72]) {
      const r = size * k;
      this.shape([[x, y + r * 0.58], [x + r, y - r * 0.15], [x + r * 0.85, y - r * 0.46],
        [x, y - r * 0.15], [x - r * 0.85, y - r * 0.46], [x - r, y - r * 0.15]], k === 1 ? INK : color);
    }
  }

  hoop(y: number, w: number, h: number, color: number): void {
    for (const thickness of [0.085, 0.039]) {
      for (const side of SIDES) {
        const arc: V2[] = [];
        for (const d of [-thickness, thickness]) {
          for (let i = 0; i <= 32; i++) {
            const a = Math.PI * (d < 0 ? i : 32 - i) / 32;
            arc.push([(w + d) * Math.cos(a), y + side * (h + d) * Math.sin(a)]);
          }
        }
        this.shape(arc, thickness > 0.05 ? INK : color);
      }
    }
  }

  mesh(parent: THREE.Object3D, name: string, order: number, belowDeck = false) {
    const mesh = new THREE.Mesh(this.toGeometry(), new THREE.MeshBasicMaterial({
      vertexColors: true, depthWrite: false, depthTest: !belowDeck, transparent: true, toneMapped: false, fog: false,
    }));
    mesh.name = name;
    mesh.userData.stagePart = true;
    mesh.renderOrder = order;
    // Only the flower dial is painted on the solid apron. Air marks sit
    // behind the fighters, under foot rings and every boss warning.
    mesh.position.z = belowDeck ? 0 : -0.12;
    parent.add(mesh);
    return mesh;
  }
}

type Draw = (frame: number, motion: boolean) => void;

function airLane(parent: THREE.Group, arena: Arena, side: Side): Draw {
  const r = arena.halfWidth;
  const h = arena.height;
  const wind = arena.kind === 'wind';
  const color = wind ? JADE : SKY;
  const veil = new Art();
  veil.shape([[-r, 0], [-r, h], [r, h], [r, 0]], wind ? 0x068eae : 0x6455d4);
  const fill = veil.mesh(parent, 'air-column', -9);
  fill.material.opacity = 0.13;
  const ends = new Art();
  const rails = new Art();
  for (const d of SIDES) {
    const x = d * r;
    for (const y of [0.32, h - 0.32]) ends.star(x, y, 0.28, GOLD);
    for (let y = 0.83; y < h - 0.6; y += 0.65) {
      rails.oval(x, y, 0.074, 0.24, INK);
      rails.oval(x, y, 0.036, 0.2, PEARL);
    }
  }
  const markers = ends.mesh(parent, 'lane-ends', -6);
  if (wind) {
    // Split tails of a kite point into the two rising streams.
    for (const d of SIDES) {
      const x = d * 0.81;
      rails.shape([[x, 0.1], [x - 0.19, 0.79], [x, 1.13], [x + 0.19, 0.79]], INK);
      rails.shape([[x, 0.31], [x - 0.12, 0.78], [x, 1], [x + 0.12, 0.78]], JADE);
    }
    rails.chevron(0, 0.6, 0.66, PEARL);
    rails.chevron(0, h - 0.5, 0.66, PEARL);
  } else {
    for (const y of [0.45, h - 0.45]) rails.hoop(y, r - 0.08, 0.36, PEARL);
    // Crescent in a dark bezel on the upper orbit.
    rails.oval(0, h - 0.54, 0.53, 0.53, INK);
    rails.oval(0, h - 0.54, 0.4, 0.4, GOLD);
    rails.oval(0.16, h - 0.41, 0.33, 0.33, INK);
    rails.star(0.26, h - 0.31, 0.17, PEARL);
  }
  const bounds = rails.mesh(parent, 'active-rails', -7);
  const current = new Art();
  if (wind) {
    for (const d of SIDES) {
      current.chevron(d * 1.13, 0, 0.46, color);
      current.chevron(d * 1.13, 0.48, 0.35, PEARL);
    }
  } else {
    current.hoop(0, r - 0.11, 0.31, color);
    current.star(-1.04, 0.3, 0.24, GOLD);
    current.star(1.62, -0.24, 0.17, PEARL);
  }
  const streams = [current.mesh(parent, 'current', -8), current.mesh(parent, 'current', -8)];
  return (frame, motion) => {
    const on = sideOn(arena, side, frame);
    const left = arena.period - frame % arena.period;
    fill.visible = on;
    bounds.visible = on;
    // Light the next set of corner stars one second early. Only a lane
    // that is actually working gets rails, a coloured field and a current.
    markers.material.opacity = on || left <= 60 ? 1 : 0.28;
    for (let i = 0; i < streams.length; i++) {
      const stream = streams[i]!;
      stream.visible = on;
      if (!stream.visible) continue;
      const t = motion ? ((frame / (wind ? 112 : 240)) + i / 2) % 1 : 0.25 + i / 2;
      stream.position.y = 0.72 + (h - 1.65) * (wind ? t : 1 - t);
      stream.material.opacity = 0.82 * Math.min(1, t * 6, (1 - t) * 6);
    }
  };
}

/** A clock in the apron, with the launch line directly under the fighter's feet. */
function gardenLane(parent: THREE.Group, arena: Arena, side: Side): Draw {
  const r = arena.halfWidth;
  const dial = new Art();
  dial.shape([[-r, 0], [r, 0], [r, -0.45], [0, -1.37], [-r, -0.45]], INK);
  for (const d of SIDES) {
    dial.oval(d * 0.93, -0.54, 0.64, 0.21, JADE, d * 0.37);
    dial.oval(d * 0.99, -0.58, 0.49, 0.09, 0x16768d, d * 0.37);
  }
  for (let i = 0; i < 10; i++) {
    const a = i * TAU / 10;
    const x = 0.73 * Math.cos(a);
    const y = -1.02 + 0.73 * Math.sin(a);
    dial.oval(x, y, 0.4, 0.27, INK, a);
    dial.oval(x, y, 0.33, 0.21, 0xef477e, a);
    dial.oval(x, y, 0.24, 0.07, GOLD, a);
  }
  dial.oval(0, -1.02, 0.73, 0.73, INK);
  dial.oval(0, -1.02, 0.66, 0.66, GOLD);
  dial.oval(0, -1.02, 0.56, 0.56, INK);
  dial.mesh(parent, 'flower-clock', -9, true);
  const hand = new Art();
  hand.shape([[-0.08, -0.14], [0, 0.56], [0.08, -0.14]], PEARL);
  hand.oval(0, 0, 0.12, 0.12, GOLD);
  const needle = hand.mesh(parent, 'clock-hand', -8, true);
  needle.position.y = -1.02;
  const meter = new Art();
  meter.shape([[-r, -0.07], [r, -0.07], [r, -0.22], [-r, -0.22]], 0xffffff);
  const bar = meter.mesh(parent, 'spring-charge', -7, true);
  const petals = new Art();
  for (const d of SIDES) {
    petals.oval(d * (r - 0.22), 0.28, 0.19, 0.4, INK, -d * 0.34);
    petals.oval(d * (r - 0.22), 0.28, 0.12, 0.31, JADE, -d * 0.34);
  }
  petals.mesh(parent, 'spring-ends', -6);
  const arrows = new Art();
  for (const d of SIDES) {
    arrows.chevron(d * (r - 0.46), 0.9, 0.45, GOLD);
    arrows.chevron(d * (r - 0.46), 1.36, 0.38, PEARL);
  }
  const lift = arrows.mesh(parent, 'flower-warning', -5);
  const cycle = flowerCycle(arena);
  const first = flowerIn(arena, side, 0);
  return (frame, motion) => {
    const left = flowerIn(arena, side, frame);
    const age = (cycle - left) % cycle;
    const springing = frame >= first && age < FLOWER_RELEASE;
    const progress = 1 - left / cycle;
    needle.rotation.z = -TAU * (motion ? progress : Math.floor(progress * 12) / 12);
    bar.scale.x = springing ? 1 : progress;
    bar.material.color.setHex(springing ? PEARL : left <= FLOWER_WARNING ? GOLD : SKY);
    lift.visible = left <= FLOWER_WARNING || springing;
    lift.position.y = motion && springing ? 2.7 * age / FLOWER_RELEASE : 0;
    lift.material.opacity = springing ? 1 - age / FLOWER_RELEASE : 1 - 0.45 * Math.min(1, left / FLOWER_WARNING);
  };
}

/** View only. Rebuild the exact cue from the same fight tick even after a rollback. */
export class ArenaMarks {
  readonly group = new THREE.Group();
  private readonly lanes: Draw[] = [];
  private readonly feedback: THREE.Mesh[] = [];

  constructor(scene: THREE.Object3D, private readonly arena: Arena, slots: number) {
    this.group.name = 'starfall-arena';
    this.group.visible = false;
    for (const side of SIDES) {
      const lane = new THREE.Group();
      lane.position.x = side * arena.x;
      this.group.add(lane);
      this.lanes.push(arena.kind === 'spring' ? gardenLane(lane, arena, side) : airLane(lane, arena, side));
    }
    const response = new Art();
    if (arena.kind === 'spring') {
      response.chevron(0, 0, -0.43, JADE);
    } else {
      response.hoop(0, 0.7, 0.17, arena.kind === 'moon' ? SKY : JADE);
      response.star(-0.65, 0.12, 0.18, PEARL);
      response.star(0.65, -0.05, 0.16, GOLD);
    }
    for (let i = 0; i < slots; i++) this.feedback.push(response.mesh(this.group, 'rider', -4));
    scene.add(this.group);
  }

  draw(frame: number, players: readonly Player[], spent: number, motion: boolean): void {
    this.group.visible = frame > 0;
    if (!this.group.visible) return;
    for (const draw of this.lanes) draw(frame, motion);
    for (let slot = 0; slot < this.feedback.length; slot++) {
      const mesh = this.feedback[slot]!;
      const p = players[slot];
      mesh.visible = false;
      if (!p || !canRide(p) || !inLane(this.arena, p)) continue;
      const { pos, vel, grounded, fastFalling, dropThroughTimer } = p.body;
      if (this.arena.kind === 'spring') {
        mesh.visible = braced(p);
        mesh.position.set(pos.x, pos.y + p.body.height + 0.36, -0.12);
      } else {
        mesh.visible = !grounded && !fastFalling && dropThroughTimer <= 0 && p.intents.moveY >= -0.5
          && (this.arena.kind === 'wind' ? (spent & (1 << slot)) !== 0 && vel.y > 0
            : vel.y < 0 && sideOn(this.arena, pos.x < 0 ? -1 : 1, frame));
        mesh.position.set(pos.x, pos.y - 0.13, -0.12);
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
  }
}
