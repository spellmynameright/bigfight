import * as THREE from 'three';
import type { Player } from '../entities/Player';
import { braced, canRide, flowerCycle, flowerIn, inLane, sideOn, type Arena, type Side } from '../physics/starfall';
import { MeshBucket, mix, rgb, type V2 } from '../stages/meshKit';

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

  oval(x: number, y: number, w: number, h: number, color: number, angle = 0, shade = color): void {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const top = rgb(color);
    const bottom = rgb(shade);
    const radius = Math.hypot(s * w, c * h);
    this.polygonXY(Array.from({ length: 32 }, (_, i) => {
      const dx = w * Math.cos(i * TAU / 32);
      const dy = h * Math.sin(i * TAU / 32);
      return [x + dx * c - dy * s, y + dx * s + dy * c];
    }), 0, (_, py) => mix(bottom, top, 0.5 + (py - y) / (2 * radius)));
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
    for (const thickness of [0.049, 0.027]) {
      for (const side of SIDES) {
        const arc: V2[] = [];
        for (const d of [-thickness, thickness]) {
          for (let i = 0; i <= 32; i++) {
            const a = Math.PI * (d < 0 ? i : 32 - i) / 32;
            arc.push([(w + d) * Math.cos(a), y + side * (h + d) * Math.sin(a)]);
          }
        }
        this.shape(arc, thickness > 0.04 ? 0x443980 : color);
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

// Keep the field matched to its physics box, with a softer centre behind the
// fighters. Two banks of curling air travel at different speeds. The outer
// stream runs along the actual boundary so the player can judge a jump.
function currentField(material: THREE.MeshBasicMaterial, arena: Arena): (frame: number) => void {
  const time = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.flowTime = time;
    shader.uniforms.laneSize = { value: new THREE.Vector2(arena.halfWidth, arena.height) };
    shader.uniforms.isWind = { value: arena.kind === 'wind' };
    shader.vertexShader = 'varying vec2 lanePoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nlanePoint = position.xy;');
    shader.fragmentShader = `
      varying vec2 lanePoint;
      uniform vec2 laneSize;
      uniform float flowTime;
      uniform bool isWind;
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = lanePoint / laneSize;
      float edge = abs(p.x);
      float height = smoothstep(0., .09, p.y) * (1. - smoothstep(.83, 1., p.y));
      float phase = (isWind ? p.y : -p.y) * 1.65 - flowTime + .21 * p.x;
      float flicker = .5 + .5 * cos(6.283185 * phase);
      float curtain = smoothstep(.55, 1., edge);
      float rim = smoothstep(.976, .994, edge);
      float curl = .64 + .19 * sin(6.283185 * (p.y - .36 * flowTime + .13 * p.x));
      float ribbon = 1. - smoothstep(.004, .033, abs(edge - curl));
      float wake = 1. - smoothstep(.01, .084, abs(edge - curl + .09));
      float light = rim * .72 + (ribbon + .26 * wake) * flicker * flicker;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.88, 1., 1.), min(1., light * 1.55));
      diffuseColor.a = (.055 + curtain * (.15 + flicker * .13) + light * .66) * height
        + .37 * (1. - smoothstep(0., .16, p.y));
    `);
  };
  return frame => { time.value = frame / (arena.kind === 'wind' ? 105 : 285); };
}

function airLane(parent: THREE.Group, arena: Arena, side: Side): Draw {
  const r = arena.halfWidth;
  const h = arena.height;
  const wind = arena.kind === 'wind';
  const color = wind ? JADE : SKY;
  const veil = new Art();
  veil.shape([[-r, 0], [-r, h], [r, h], [r, 0]], wind ? 0x068eae : 0x6455d4);
  const fill = veil.mesh(parent, 'air-column', -9);
  const advance = currentField(fill.material, arena);
  const ends = new Art();
  const rails = new Art();
  const warning = new Art();
  for (const d of SIDES) {
    ends.star(d * r, 0.2, 0.21, GOLD);
    ends.star(d * r, h - 0.2, 0.15, PEARL);
    // The gold line grows from the center on the next side for the last second.
    warning.shape([[0, .06], [d * r, .06], [d * r, .18], [0, .18]], INK);
    warning.shape([[0, .08], [d * r, .08], [d * r, .16], [0, .16]], GOLD);
    if (wind) {
      const x = d * (r - .48);
      rails.shape([[x, .08], [x - .17, .39], [x, .72], [x + .17, .39]], 0x145770);
      rails.shape([[x, .16], [x - .115, .39], [x, .63], [x + .115, .39]], JADE);
    }
  }
  const markers = ends.mesh(parent, 'lane-ends', -6);
  const incoming = warning.mesh(parent, 'incoming', -7);
  if (wind) {
    rails.chevron(0, 0.38, 0.47, PEARL);
    rails.chevron(0, 0.78, 0.35, JADE);
  } else {
    rails.hoop(.32, r - .08, .24, PEARL);
    rails.oval(0, .37, .34, .34, INK);
    rails.oval(0, .37, .27, .27, GOLD);
    rails.oval(.105, .455, .22, .22, INK);
    rails.star(.14, .51, .093, PEARL);
  }
  const bounds = rails.mesh(parent, 'active-rails', -7);
  const current = new Art();
  if (wind) {
    current.chevron(0, 0, .37, color);
    current.chevron(0, .33, .29, PEARL);
    current.star(-.72, .56, .112, PEARL);
    current.star(.66, -.13, .09, GOLD);
  } else {
    current.hoop(0, r - .16, .28, color);
    current.star(-1.04, .26, .16, GOLD);
    current.star(1.62, -.21, .13, PEARL);
  }
  const streams = [current.mesh(parent, 'current', -8), current.mesh(parent, 'current', -8)];
  return (frame, motion) => {
    const on = sideOn(arena, side, frame);
    const left = arena.period - frame % arena.period;
    fill.visible = bounds.visible = on;
    advance(motion ? frame : 0);
    incoming.visible = !on && left <= 60;
    incoming.scale.x = motion ? Math.max(.04, 1 - left / 60) : 1;
    markers.material.opacity = on || incoming.visible ? 1 : 0.22;
    for (let i = 0; i < streams.length; i++) {
      const stream = streams[i]!;
      stream.visible = on;
      if (!on) continue;
      const t = motion ? (frame / (wind ? 94 : 240) + i / 2) % 1 : 0.25 + i / 2;
      stream.position.y = 0.87 + (h - 1.65) * (wind ? t : 1 - t);
      stream.rotation.z = wind ? 0 : .084 * Math.sin(TAU * t);
      stream.material.opacity = (wind ? .73 : .48) * Math.min(1, t * 6, (1 - t) * 6);
    }
  };
}

/** A clock in the apron, with the launch line directly under the fighter's feet. */
function gardenLane(parent: THREE.Group, arena: Arena, side: Side): Draw {
  const r = arena.halfWidth;
  const dial = new Art();
  const center = -1.08;
  // Inset the countdown dial into the stone lip. The sweep meets the
  // gold mark at twelve on the launch tick, including after rollback.
  dial.shape([[-r, -0.03], [r, -0.03], [r, -0.26], [0, -0.38], [-r, -0.26]], 0x39304f);
  for (const d of SIDES) {
    dial.oval(d * 0.98, -0.61, 0.64, 0.19, 0xffdc83, d * 0.41, 0x85412f);
    dial.oval(d * 0.97, -0.61, 0.56, 0.13, 0x75f4bc, d * 0.41, 0x12696f);
  }
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12;
    const x = 0.76 * Math.cos(a);
    const y = center + 0.76 * Math.sin(a);
    dial.oval(x, y, 0.3, 0.23, 0xffb574, a, 0x6d274d);
    dial.oval(x, y, 0.25, 0.18, 0xffb2ba, a, 0xbd234f);
  }
  dial.oval(0, center, 0.79, 0.79, 0xfff0a6, 0, 0x9c4f31);
  dial.oval(0, center, 0.68, 0.68, 0x6d373b, 0, 0xffd258);
  dial.oval(0, center, 0.59, 0.59, 0x175873, 0, 0x171433);
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12;
    dial.oval(0.49 * Math.cos(a), center + 0.49 * Math.sin(a), i % 3 ? 0.045 : 0.09, 0.033, GOLD, a);
  }
  dial.mesh(parent, 'flower-clock', -9, true);
  const hand = new Art();
  hand.shape([[-0.08, -0.14], [0, 0.56], [0.08, -0.14]], PEARL);
  hand.oval(0, 0, 0.12, 0.12, GOLD);
  const needle = hand.mesh(parent, 'clock-hand', -8, true);
  needle.position.y = center;
  const meter = new Art();
  meter.shape([[-r, -0.07], [r, -0.07], [r, -0.22], [-r, -0.22]], 0xffffff);
  const bar = meter.mesh(parent, 'spring-charge', -7, true);
  const petals = new Art();
  for (const d of SIDES) {
    petals.oval(d * (r - 0.22), 0.28, 0.16, 0.37, 0xfff59b, -d * 0.34, 0xbc5631);
    petals.oval(d * (r - 0.22), 0.28, 0.11, 0.29, 0x94ffcf, -d * 0.34, 0x128769);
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
