import * as THREE from 'three';
import { characterById } from '../data/characters';
import { paletteFor } from '../data/skins';
import { ARENA_PRESENTATION } from '../render/presentation';
import { weaponById } from '../data/weapons';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig, type ApprovedRig } from '../rigs/ApprovedRig';
import { makeToonMaterial } from '../render/toon';
import { addPresentationEnvironment, addPresentationLights, configurePresentationRenderer } from '../render/presentation';
import { buildCharacterRig } from '../rigs/characterBuilders';
import { danceFor } from '../rigs/dances';
import type { Rig } from '../rigs/FighterRig';
import { poseAttack, poseFightStance, poseIdle, type Pose } from '../rigs/poses';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { RAISE_TIME, showBow, showRaise, showVictory } from '../show/poses';
import { MOTION } from './motion';

/**
 * Live fighters inside a menu's layout. One see-through WebGL canvas is
 * shared by every menu: a screen mounts it into a box of its own, adds
 * fighters standing on plinths, and the painted backdrop shows through
 * around them. It draws only while mounted, so nothing of it runs during
 * a fight.
 */

/**
 * How a fighter stands. `win` dances, and with calm motion holds the fight's
 * own victory pose still, arm or weapon up; `goodSport` gives the fight's
 * good-sport bow, still. Both match how the fight itself ends.
 */
export type StagePose = 'stance' | 'idle' | 'dance' | 'win' | 'goodSport';

export interface StageFighterOptions {
  /** Feet position in stage units. The camera frames x -1..1 around 0. */
  x?: number;
  /** Size relative to the default framing (1 fills about 80% of the height). */
  scale?: number;
  /** Turn from facing the camera, radians. Positive turns toward screen left. */
  turn?: number;
  pose?: StagePose;
  weaponId?: string | null;
  skin?: string;
  /** Fighter colour of the plinth's glow ring. */
  ring?: boolean;
  /** Time offset so several fighters do not move in step. */
  phase?: number;
  /** Now and then a short flourish (a fist or weapon raised) between idles. */
  fidget?: boolean;
  /** Seconds before this fighter pops in, so a line of fighters arrives one by one. */
  delay?: number;
}

/** A one-off move a fighter plays, then goes back to how they stand. `hit` is their three-hit string. */
export type StageAct = 'dance' | 'cheer' | 'hit';

/** Seconds between idle flourishes, and how long one lasts. */
const FIDGET_EVERY = [5.5, 8.5] as const;
const CHEER_SECONDS = 1.5;

const FOV = 26;
/** Fighters are framed as if they were this tall, so every fighter looks the same size. */
const FRAME_HEIGHT = 2.35;
const DPR_CAP = 2;

let shared: THREE.WebGLRenderer | null = null;

function sharedRenderer(): THREE.WebGLRenderer {
  if (!shared) {
    shared = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    shared.setClearColor(0x000000, 0);
    configurePresentationRenderer(shared);
    shared.domElement.className = 'bf-stage-canvas';
    shared.domElement.setAttribute('aria-hidden', 'true');
  }
  return shared;
}

class StageFighter {
  readonly holder = new THREE.Group();
  readonly rig: Rig;
  private weapon: THREE.Group | null = null;
  private readonly plinth: THREE.Group | null;
  private readonly materials: THREE.Material[] = [];
  private t: number;
  private readonly base: number;
  private readonly facing: number;
  /** 0 to 1 while the fighter pops in. */
  private appear = 0;
  /** Seconds left before popping in. */
  private wait = 0;
  /** A one-off move playing, with the seconds since it began and how long it lasts. */
  private act: { kind: StageAct; age: number; seconds: number } | null = null;
  private readonly fidget: boolean;
  private fidgetIn: number;
  pose: StagePose;
  readonly skin: string | undefined;

  constructor(readonly characterId: string, opts: StageFighterOptions, calm: boolean) {
    const def = characterById(characterId);
    this.t = opts.phase ?? 0;
    this.pose = opts.pose ?? 'stance';
    this.skin = opts.skin;
    const palette = opts.skin ? paletteFor(characterId, opts.skin) : def.palette;
    this.rig = opts.skin && ARENA_PRESENTATION
      ? buildApprovedRig({ ...subjectById(characterId), palette }, def.proportions.height)
      : buildCharacterRig({ ...def, palette });
    this.rig.setShadow(null, 0);
    // Every fighter fills the same share of the frame, big or small.
    const height = Math.max(1.2, def.proportions.height);
    const fit = (FRAME_HEIGHT * 0.72) / height;
    this.rig.root.scale.setScalar(fit);
    this.facing = -Math.PI / 2 + (opts.turn ?? 0);
    this.rig.root.rotation.y = this.facing;
    this.holder.add(this.rig.root);
    this.holder.position.x = opts.x ?? 0;
    this.base = opts.scale ?? 1;
    this.holder.scale.setScalar(this.base);
    this.plinth = opts.ring === false ? null : this.buildPlinth(palette.core);
    if (this.plinth) this.holder.add(this.plinth);
    this.setWeapon(opts.weaponId ?? null);
    this.appear = calm ? 1 : 0;
    this.wait = calm ? 0 : Math.max(0, opts.delay ?? 0);
    if (this.wait > 0) this.holder.scale.setScalar(0.0001);
    this.fidget = opts.fidget ?? false;
    this.fidgetIn = FIDGET_EVERY[0] + (this.t % 1) * (FIDGET_EVERY[1] - FIDGET_EVERY[0]);
  }

  /** Plays a one-off move: a dance for `seconds`, or a short cheer. Calm holds a still victory pose instead. */
  play(kind: StageAct, seconds = kind === 'cheer' ? CHEER_SECONDS : kind === 'hit' ? comboSeconds(this.characterId) : 3): void {
    this.act = { kind, age: 0, seconds };
  }

  private buildPlinth(color: number): THREE.Group {
    const group = new THREE.Group();
    const stone = makeToonMaterial(0x3b3264);
    const top = makeToonMaterial(0x6a5bb0);
    this.materials.push(stone, top);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.34, 48), stone);
    base.position.y = -0.19;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 0.07, 48), top);
    cap.position.y = -0.01;
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color().setHex(color, THREE.SRGBColorSpace), toneMapped: false });
    this.materials.push(glow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.035, 8, 64), glow);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.025;
    group.add(base, cap, ring);
    return group;
  }

  setWeapon(weaponId: string | null): void {
    if (this.weapon) {
      this.weapon.removeFromParent();
      disposeWeapon(this.weapon);
      this.weapon = null;
    }
    if (!weaponId) return;
    this.weapon = buildWeaponModel(weaponById(weaponId));
    this.rig.weaponSocket.add(this.weapon);
  }

  update(dt: number, calm: boolean): void {
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    this.t += dt;
    this.appear = Math.min(1, this.appear + dt / 0.38);
    const blend = 1 - Math.exp(-14 * dt);
    let bob = 0;
    let spin = 0;
    if (this.fidget && !calm && !this.act && this.appear >= 1) {
      this.fidgetIn -= dt;
      if (this.fidgetIn <= 0) {
        this.fidgetIn = FIDGET_EVERY[0] + Math.random() * (FIDGET_EVERY[1] - FIDGET_EVERY[0]);
        this.play('cheer');
      }
    }
    const act = this.act;
    if (act) {
      act.age += dt;
      if (act.age >= act.seconds) this.act = null;
    }
    if (act && act.kind === 'cheer' && !calm) {
      // Up over the raise, a beat held, then the idle blends back in.
      this.rig.setPose(showRaise(act.age), act.age > act.seconds - 0.3 ? blend * 0.5 : blend);
    } else if (act && act.kind === 'hit' && !calm) {
      this.rig.setPose(comboPose(this.characterId, act.age), blend);
    } else if (act && act.kind === 'dance' && !calm) {
      const dance = danceFor(this.characterId);
      this.rig.setPose(dance.pose(act.age), blend);
      bob = dance.bob?.(act.age) ?? 0;
      spin = dance.spin?.(act.age) ?? 0;
    } else if (act && calm) {
      // Calm holds one still frame: the last hit landing, or the victory pose.
      this.rig.setPose(act.kind === 'hit' ? comboPose(this.characterId, comboSeconds(this.characterId) - 0.2) : showVictory(RAISE_TIME), 1);
    } else if (this.pose === 'win' && calm) {
      this.rig.setPose(showVictory(RAISE_TIME), 1);
    } else if (this.pose === 'goodSport') {
      this.rig.setPose(showBow(calm ? 1 : this.t), blend);
    } else if ((this.pose === 'dance' || this.pose === 'win') && !calm) {
      const dance = danceFor(this.characterId);
      this.rig.setPose(dance.pose(this.t), blend);
      bob = dance.bob?.(this.t) ?? 0;
      spin = dance.spin?.(this.t) ?? 0;
    } else if (this.pose === 'idle') {
      this.rig.setPose(poseIdle(calm ? 0 : this.t), blend);
    } else {
      this.rig.setPose(poseFightStance(calm ? 0.4 : this.t), blend);
    }
    this.rig.update(dt);
    // Pop in with a small overshoot, then stand still on the plinth.
    const e = this.appear;
    const pop = e >= 1 ? 1 : 1 + Math.sin(e * Math.PI) * 0.08 - (1 - e) * (1 - e) * 0.25;
    this.rig.root.position.y = bob * 0.6;
    this.rig.root.rotation.y = this.facing + spin * 0.5;
    this.holder.scale.setScalar(this.base * pop);
  }

  dispose(): void {
    this.setWeapon(null);
    this.holder.removeFromParent();
    this.rig.dispose();
    for (const material of this.materials) material.dispose();
    this.plinth?.traverse((node) => {
      if (node instanceof THREE.Mesh) node.geometry.dispose();
    });
  }
}

/** A sidekick floating at shoulder height beside the fighters, bobbing gently. */
class StageSidekick {
  readonly holder = new THREE.Group();
  private readonly rig: ApprovedRig;
  private t = 0;
  private appear = 0;

  constructor(readonly sidekickId: string, private readonly y: number, calm: boolean) {
    this.rig = buildApprovedRig(subjectById(sidekickId), 0.95);
    this.rig.setShadow(null, 0);
    this.holder.add(this.rig.root);
    this.holder.rotation.y = -0.5;
    this.holder.position.y = y;
    this.appear = calm ? 1 : 0;
  }

  update(dt: number, calm: boolean): void {
    this.t += dt;
    this.appear = Math.min(1, this.appear + dt / 0.38);
    this.rig.update(dt);
    this.holder.position.y = this.y + (calm ? 0 : Math.sin(this.t * 2.1) * 0.06);
    const e = this.appear;
    this.holder.scale.setScalar(e >= 1 ? 1 : 1 + Math.sin(e * Math.PI) * 0.08 - (1 - e) * (1 - e) * 0.25);
  }

  dispose(): void {
    this.holder.removeFromParent();
    this.rig.dispose();
  }
}

export class MenuStage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  private readonly fighters: StageFighter[] = [];
  private buddy: StageSidekick | null = null;
  private readonly calm: boolean;
  private width = 0;
  private height = 0;
  /** Horizontal room in stage units the camera keeps in frame. */
  private span = 2.2;
  /** True when the screen moves the camera itself; the stage then only keeps its shape. */
  private readonly aimedOutside: boolean;

  constructor(private readonly host: HTMLElement, opts: { calm: boolean; span?: number; fov?: number; aimedOutside?: boolean }) {
    this.calm = opts.calm;
    this.span = opts.span ?? 2.2;
    this.aimedOutside = opts.aimedOutside ?? false;
    if (opts.fov) this.camera.fov = opts.fov;
    const renderer = sharedRenderer();
    addPresentationLights(this.scene);
    addPresentationEnvironment(this.scene, renderer);
    host.appendChild(renderer.domElement);
  }

  /** Puts a fighter on the stage, replacing one already standing at the same spot. */
  fighter(characterId: string, opts: StageFighterOptions = {}): void {
    const x = opts.x ?? 0;
    const at = this.fighters.findIndex((f) => Math.abs(f.holder.position.x - x) < 0.01);
    if (at >= 0) {
      const old = this.fighters[at]!;
      if (old.characterId === characterId && old.skin === opts.skin) {
        old.setWeapon(opts.weaponId ?? null);
        if (opts.pose) old.pose = opts.pose;
        return;
      }
      old.dispose();
      this.fighters.splice(at, 1);
    }
    const fighter = new StageFighter(characterId, opts, this.calm);
    this.scene.add(fighter.holder);
    this.fighters.push(fighter);
  }

  setWeapon(weaponId: string | null): void {
    for (const fighter of this.fighters) fighter.setWeapon(weaponId);
  }

  /** Takes every fighter off the stage except the one standing at `x`. */
  onlyAt(x: number): void {
    for (let i = this.fighters.length - 1; i >= 0; i -= 1) {
      const fighter = this.fighters[i]!;
      if (Math.abs(fighter.holder.position.x - x) < 0.01) continue;
      fighter.dispose();
      this.fighters.splice(i, 1);
    }
  }

  /** A sidekick floating beside the fighters, or none. */
  sidekick(sidekickId: string | null, opts: { x?: number; y?: number } = {}): void {
    if (this.buddy?.sidekickId === sidekickId) return;
    this.buddy?.dispose();
    this.buddy = null;
    if (!sidekickId) return;
    this.buddy = new StageSidekick(sidekickId, opts.y ?? 1.25, this.calm);
    this.buddy.holder.position.x = opts.x ?? 0.75;
    this.scene.add(this.buddy.holder);
  }

  setPose(pose: StagePose): void {
    for (const fighter of this.fighters) fighter.pose = pose;
  }

  /**
   * Where a point of the stage shows inside the stage's box, in CSS px, or
   * null before the first frame. Lets a screen stand words under a fighter.
   */
  project(x: number, y = 0): { x: number; y: number } | null {
    if (this.width <= 1) return null;
    const point = new THREE.Vector3(x, y, 0).project(this.camera);
    return { x: ((point.x + 1) / 2) * this.width, y: ((1 - point.y) / 2) * this.height };
  }

  /** The fighter standing at `x` plays a one-off move. */
  play(kind: StageAct, x = 0, seconds?: number): void {
    this.fighters.find((f) => Math.abs(f.holder.position.x - x) < 0.01)?.play(kind, seconds);
  }

  update(dt: number): void {
    for (const fighter of this.fighters) fighter.update(dt, this.calm);
    this.buddy?.update(dt, this.calm);
  }

  render(): void {
    const renderer = shared;
    if (!renderer || !renderer.domElement.isConnected || !this.host.isConnected) return;
    if (renderer.domElement.parentElement !== this.host) return;
    if (renderer.getContext().isContextLost()) return;
    this.measure();
    renderer.render(this.scene, this.camera);
  }

  /**
   * Sizes the stage to its box and aims the camera, as the first frame
   * would. Lets a screen use `project` before anything is drawn, to stand a
   * picture where a fighter will be.
   */
  measure(): void {
    const renderer = shared;
    if (!renderer || renderer.domElement.parentElement !== this.host) return;
    const rect = this.host.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
      renderer.setSize(w, h, false);
      this.frame();
    }
  }

  /**
   * The stage's last frame, left in its place as a still picture for as long
   * as a screen takes to leave: the shared canvas goes on to the next screen,
   * so without it the fighters would vanish on the leaving screen's first
   * frame instead of fading out with the rest of it. Calm motion has no
   * leaving screen, so it keeps no still.
   */
  private leaveStill(renderer: THREE.WebGLRenderer): void {
    if (this.calm || this.width <= 1 || this.height <= 1 || renderer.getContext().isContextLost()) return;
    // Drawn and copied in one go: the drawing buffer is only readable until the frame is shown.
    renderer.render(this.scene, this.camera);
    const source = renderer.domElement;
    const still = document.createElement('canvas');
    still.width = source.width;
    still.height = source.height;
    still.className = 'bf-stage-still';
    still.setAttribute('aria-hidden', 'true');
    still.getContext('2d')?.drawImage(source, 0, 0);
    this.host.appendChild(still);
    window.setTimeout(() => still.remove(), MOTION.leave + 60);
  }

  /** Aims the camera so the plinth sits near the bottom and the span fits across. */
  private frame(): void {
    const aspect = this.width / this.height;
    this.camera.aspect = aspect;
    if (this.aimedOutside) {
      this.camera.updateProjectionMatrix();
      return;
    }
    const tanHalf = Math.tan((FOV * Math.PI) / 360);
    // Height in stage units the view must show, and width for the span.
    const needH = FRAME_HEIGHT * 1.05;
    const needW = this.span * 1.1;
    const distance = Math.max(needH / (2 * tanHalf), needW / (2 * tanHalf * aspect));
    const viewH = 2 * tanHalf * distance;
    // Plinth top a little above the bottom edge.
    const centerY = -0.42 + viewH / 2;
    this.camera.position.set(0, centerY + 0.35, distance);
    this.camera.lookAt(0, centerY, 0);
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    const renderer = shared;
    const ours = renderer !== null && renderer.domElement.parentElement === this.host;
    if (ours) this.leaveStill(renderer);
    for (const fighter of this.fighters) fighter.dispose();
    this.fighters.length = 0;
    this.buddy?.dispose();
    this.buddy = null;
    if (ours) {
      renderer.domElement.remove();
      // Free the drawing buffer while no menu shows fighters.
      renderer.setSize(1, 1, false);
    }
  }
}

/** Seconds the fighter's three-hit string takes, one hit straight after another. */
function comboSeconds(characterId: string): number {
  return characterById(characterId).combo.reduce((sum, hit) => sum + hit.windup + hit.active + hit.recover, 0);
}

/** The fighter's three-hit string, the pose `age` seconds in, with the fight's own timing for each hit. */
function comboPose(characterId: string, age: number): Pose {
  const combo = characterById(characterId).combo;
  let start = 0;
  for (const hit of combo) {
    const length = hit.windup + hit.active + hit.recover;
    if (age < start + length || hit === combo[combo.length - 1]) return poseAttack(hit.poseId, Math.min(1, Math.max(0, (age - start) / length)), hit);
    start += length;
  }
  return poseAttack('finisher', 1);
}

/** Weapon models share their geometry; only their own materials are freed. */
function disposeWeapon(model: THREE.Group): void {
  const materials = model.userData.weaponMaterials as THREE.Material[] | undefined;
  for (const material of materials ?? []) material.dispose();
  model.traverse((child) => {
    if (child instanceof THREE.Sprite && !materials?.includes(child.material)) child.material.dispose();
  });
}
