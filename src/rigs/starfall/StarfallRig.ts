import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import type { BossDef } from '../../data/types';
import { dressCharacter } from '../../render/dress';
import { FlashGate } from '../../render/fx/flashGate';
import { fxSettings, motionReduced } from '../../render/fx/viewSettings';
import { DEFEAT_LANDS } from '../../show/timeline';
import type { BossRig, RigEncounter } from '../bossBuilders';
import { personaFor } from '../motionLayer';
import type { Pose } from '../poses';
import { bellBloom } from './bellBloom';
import { galeCrab } from './galeCrab';
import { orbitOwl } from './orbitOwl';
import { joint, Studio, type Frame } from './studio';

const builders = { galeCrab, bellBloom, orbitOwl };
type Id = keyof typeof builders;
const hot = new THREE.Color(0xff344a);

/** Directly animated cast. Nothing is registered in the Character Lab's signed-off selections. */
export class StarfallRig implements BossRig {
  readonly root = new THREE.Group();
  private readonly mount = joint(this.root, 'starfall-body');
  private readonly art = new Studio();
  private readonly shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 32),
    new THREE.MeshBasicMaterial({ color: 0x172338, transparent: true, opacity: 0.28, depthWrite: false }));
  private readonly flash = new THREE.Color();
  private readonly gate = new FlashGate();
  private readonly lands: number;
  private readonly animate: (frame: Frame) => void;
  private enterFight?: () => void;
  private readonly moving: { node: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[] = [];
  readonly joints: { root: THREE.Group; head: THREE.Group };
  private encounter?: RigEncounter;
  private clock = 0;
  private strength = 0;
  private fading = 0;
  private duration = 1;
  private hold = 0;
  private alpha = 1;
  private shadowOpacity = 0.28;
  private angry = false;
  private lastKind?: string;
  private since = 0;

  constructor(private readonly id: Id, def: BossDef) {
    this.lands = DEFEAT_LANDS[personaFor(id).defeat]!;
    this.root.name = 'starfall-' + id;
    // Portrait cameras expect a model looking down +X. Fights show both eyes.
    this.mount.rotation.y = Math.PI / 2;
    const { head, animate, enterFight }: {
      head: THREE.Group; animate(frame: Frame): void; enterFight?(): void;
    } = builders[id](this.art, this.mount, def.palette);
    this.joints = { root: this.mount, head };
    this.animate = animate;
    this.enterFight = enterFight;
    // A locked lane has to snap to the strike even on the first frame after hitstun.
    this.mount.traverse(node => {
      if (node !== this.mount && node instanceof THREE.Group && !node.userData.lockedLane) {
        this.moving.push({ node, p: node.position.clone(), q: node.quaternion.clone(), s: node.scale.clone() });
      }
    });
    this.shadow.name = 'approved-ground-shadow';
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = -1;
    this.root.add(this.shadow);
    this.setShadow(0, 0);
    this.setPose({}, 1);
    dressCharacter(this.root, 'boss');
  }

  get portraitHead(): THREE.Group { return this.joints.head; }

  trackEncounter(encounter: RigEncounter): void { this.encounter = encounter; }

  setFacing(facing: 1 | -1): void {
    this.root.scale.x = facing;
    this.mount.rotation.y = 0.17;
    // Establish the fight stance before the first pose blend, even on a hit.
    if (this.enterFight) {
      this.enterFight();
      this.enterFight = undefined;
    }
  }

  setPose(pose: Pose, blend: number): void {
    const motion = pose.motion;
    const kind = motion?.kind ?? 'ready';
    if (kind !== this.lastKind) {
      this.since = this.clock;
      this.lastKind = kind;
    }
    const age = motion?.time ?? this.clock - this.since;
    const e = this.encounter;
    const beat = kind === 'attack' ? e?.beat ?? undefined : undefined;
    const phase = motion?.phase ?? 0;
    const strike = kind === 'attack' && phase >= 0.35 ? 1 : 0;
    const reduced = motionReduced(fxSettings());
    const ko = kind === 'ko';
    const landing = ko ? age / this.lands : 0;
    const amount = clamp(blend, 0, 1);
    if (amount < 1) for (const { node, p, q, s } of this.moving) {
      p.copy(node.position);
      q.copy(node.quaternion);
      s.copy(node.scale);
    }
    this.animate({
      time: reduced || ko ? 0 : this.clock,
      beat, poseId: motion?.poseId, age: e?.age ?? 0,
      entrance: kind === 'victory' ? smoothstep(age / 0.55)
        : kind === 'jump' && motion?.phase !== undefined ? smoothstep(phase / 0.15) : 0,
      wind: kind === 'attack' && !strike ? smoothstep(phase / 0.24) : 0,
      strike, progress: clamp((phase - 0.35) / 0.42, 0, 1),
      bodyX: this.root.position.x, bodyY: this.root.position.y,
      hit: kind === 'hit' || kind === 'tumble' ? 1 : 0,
      tired: kind === 'recover' ? 1 - smoothstep(e?.phase === 'recover' ? e.progress : age / 0.7) : 0,
      down: smoothstep(landing),
      bounce: reduced || landing <= 1 ? 0 : Math.sin(Math.PI * smoothstep((landing - 1) * 2.5)),
      air: kind === 'jump' || kind === 'fall' ? 1 : 0,
      anger: this.angry && !ko ? (e?.tier === 2 ? 1 : 0.65) : 0,
      reduced,
    });
    if (amount < 1) for (const { node, p, q, s } of this.moving) {
      node.position.lerp(p, 1 - amount);
      node.quaternion.slerp(q, 1 - amount);
      node.scale.lerp(s, 1 - amount);
    }
  }

  setShadow(y: number | null, airborne: number): void {
    this.shadow.visible = y !== null;
    if (y === null) return;
    const air = clamp(airborne, 0, 1);
    this.shadow.position.y = y + 0.025;
    const size = (this.id === 'galeCrab' ? 1.8 : 1.3) * (1 - air * 0.45);
    this.shadow.scale.set(size, size * 0.64, 1);
    this.shadowOpacity = 0.28 * (1 - air * 0.6);
    this.shadow.material.opacity = this.shadowOpacity * this.alpha;
  }

  setGhostOpacity(alpha: number): void {
    if (alpha === this.alpha) return;
    this.alpha = clamp(alpha, 0, 1);
    this.shadow.material.opacity = this.shadowOpacity * this.alpha;
    for (const { paint } of this.art.paints.values()) {
      if (paint.transparent !== (this.alpha < 1)) paint.needsUpdate = true;
      paint.transparent = this.alpha < 1;
      paint.depthWrite = this.alpha >= 0.95;
      paint.opacity = this.alpha;
    }
  }

  setAngry(on: boolean): void {
    if (on === this.angry) return;
    this.angry = on;
    this.root.userData.angry = on;
    this.tint();
  }

  flashColor(color: number, seconds: number, most = 1): void {
    const strength = this.gate.admit();
    if (!strength) return;
    this.flash.setHex(color);
    this.strength = strength * clamp(most, 0, 1);
    this.fading = this.duration = Math.max(0.0001, seconds);
    this.hold = 0;
    this.tint();
  }

  holdFlash(seconds: number): void {
    if (this.fading === this.duration) this.hold = Math.max(0, seconds);
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.fading <= 0) return;
    const held = Math.min(dt, this.hold);
    this.hold -= held;
    this.fading = Math.max(0, this.fading - (dt - held));
    this.tint();
  }

  private tint(): void {
    for (const { paint, base } of this.art.paints.values()) {
      paint.color.copy(base);
      if (this.angry && base.r > base.b) paint.color.lerp(hot, 0.24);
      paint.color.lerp(this.flash, this.strength * this.fading / this.duration);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const shape of this.art.shapes) shape.dispose();
    for (const { paint } of this.art.paints.values()) paint.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.root.clear();
  }
}
