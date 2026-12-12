import * as THREE from 'three';
import { characterById } from '../data/characters';
import { paletteFor } from '../data/skins';
import { ARENA_PRESENTATION } from '../render/presentation';
import { weaponById } from '../data/weapons';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig, type ApprovedRig } from '../rigs/ApprovedRig';
import { podium } from './podium';
import { addPresentationEnvironment, addPresentationLights, configurePresentationRenderer } from '../render/presentation';
import { buildCharacterRig } from '../rigs/characterBuilders';
import type { DanceId } from '../../shared/dances';
import { danceFor } from '../rigs/dances';
import type { Rig } from '../rigs/FighterRig';
import { poseAttack, poseFightStance, poseIdle, type Pose } from '../rigs/poses';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { RAISE_TIME, showBow, showRaise, showVictory } from '../show/poses';
import { MOTION } from './motion';
import { PoseFollow, springNumber } from './poseFollow';

/**
 * Live fighters inside a menu's layout. One see-through WebGL canvas is
 * shared by every menu: a screen mounts it into a box of its own, adds
 * fighters standing on plinths, and the painted backdrop shows through
 * around them. It draws only while mounted, so nothing of it runs during
 * a fight.
 */

/**
 * A winner dances, or holds the opening pose with calm motion.
 * The victory action loops the fight's own
 * victory move (made for each fighter with their weapon in hand, so nothing
 * passes through the body), still under calm; `goodSport` gives the fight's
 * good-sport bow, still. Both match how the fight itself ends.
 */
export type StagePose = 'stance' | 'idle' | 'dance' | 'win' | 'victory' | 'goodSport';

export interface StageFighterOptions {
  /** Feet position in stage units. The camera frames x -1..1 around 0. */
  x?: number;
  /** Size relative to the default framing (1 fills about 80% of the height). */
  scale?: number;
  /** Turn from facing the camera, radians. Positive turns toward screen left. */
  turn?: number;
  pose?: StagePose;
  /** Lead-in choreography for a solo entrance, sampled before its combo. */
  entrance?: { seconds: number; sample: (fraction: number) => { pose: Pose; yaw: number } };
  danceId?: DanceId;
  weaponId?: string | null;
  skin?: string;
  /** Fighter colour of the plinth's glow ring. */
  ring?: boolean;
  /** Size of the plinth against the fighter (1 is the full plinth). */
  plinth?: number;
  /** Height of the plinth's drum against the full drum (1, the default, is full height). */
  plinthHeight?: number;
  /** Time offset so several fighters do not move in step. */
  phase?: number;
  /** Now and then a short flourish (a fist or weapon raised) between idles. */
  fidget?: boolean;
  /** Seconds before this fighter pops in, so a line of fighters arrives one by one. */
  delay?: number;
  /**
   * Stands in place and in pose from the first frame, as the fight left
   * them: no pop-in, and the first frame is the pose itself, not a blend
   * from standing.
   */
  already?: boolean;
}

/**
 * A one-off move a fighter plays, then goes back to how they stand.
 * `hit` is their three-hit string. `victory` is the fight's own winning
 * moment (arm or weapon up, facing us), so a results screen can carry on
 * from the fight's last beat. `hop` is a few happy hops on the spot, in
 * whatever pose they hold.
 */
export type StageAct = 'dance' | 'cheer' | 'hit' | 'victory' | 'hop';

/** The joint of an approved rig that holds the weapon (rigs/ApprovedRig.ts). */
const HAND_JOINT = 'approved-wrist-right';
/** Hops a cheer adds when the fighter is already celebrating, and the seconds they take. */
const CHEER_HOPS = 2;
const CHEER_HOP_SECONDS = 0.6;

/** Seconds one hop takes, about; a hop act is a whole number of hops. */
const HOP_SECONDS = 0.3;
/** How high a hop goes, in the fighter's own units: clear of the plinth, and low enough that a raised weapon stays on screen. */
const HOP_HEIGHT = 0.14;

/** Seconds between idle flourishes, and how long one lasts. */
const FIDGET_EVERY = [5.5, 8.5] as const;
const CHEER_SECONDS = 1.5;

/** While every fighter only breathes, the stage draws at most this often (seconds): 30 a second. */
const QUIET_STEP = 1 / 30;

const FOV = 26;
/** Fighters are framed as if they were this tall, so every fighter looks the same size. */
const FRAME_HEIGHT = 2.35;
/** One loop of the fight's victory move (the rig's victory study). */
const VICTORY_LOOP_SECONDS = 2.8;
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

/** One moment of a move, for measuring where the fighter goes: its pose, how high it is lifted, and how far it is turned. */
interface ReachSample {
  // The animation functions reuse their pose objects. Read each one just before applying it.
  pose: () => Pose;
  lift: number;
  sway?: number;
  turn: number;
  /** Further lifts and turns of the whole body to measure the same pose at (each 0 if none given). */
  lifts?: number[];
  turns?: number[];
}

/** Where each fighter goes through its moves, by fighter, weapon and pose (see `movesReach`): a new look does not move it. */
const MOVES_REACH = new Map<string, THREE.Vector3[]>();

class StageFighter {
  readonly holder = new THREE.Group();
  readonly rig: Rig;
  private weapon: THREE.Group | null = null;
  private reachOfWeapon = 0;
  /** Where the weapon goes over a loop of the victory, measured once (see `victoryReach`). */
  private reachOfVictory: THREE.Vector3[] | null = null;
  private readonly plinth: THREE.Group | null;
  private readonly materials: THREE.Material[] = [];
  private t: number;
  readonly base: number;
  /** The plinth's size against the full plinth. */
  readonly plinthSize: number;
  /** The drum's height against the full drum. */
  readonly plinthHeight: number;
  private readonly facing: number;
  /** 0 to 1 while the fighter pops in. */
  private appear = 0;
  /** The next frame takes its pose whole, without following on from the last. */
  private snap = false;
  /** The body as drawn, following the pose it is given (see PoseFollow). */
  private readonly body = new PoseFollow();
  /** The lift and turn a dance or a hop gives the whole body, as drawn, and their speeds: they follow like the joints. */
  private drawnBob = 0;
  private bobSpeed = 0;
  private drawnSpin = 0;
  private spinSpeed = 0;
  /** Seconds left before popping in. */
  private wait = 0;
  /** A one-off move playing, with the seconds since it began and how long it lasts. */
  private act: { kind: StageAct; age: number; seconds: number } | null = null;
  private readonly entrance: StageFighterOptions['entrance'];
  private readonly fidget: boolean;
  private fidgetIn: number;
  pose: StagePose;
  danceId: DanceId;
  readonly skin: string | undefined;
  /** Builds this fighter's body as it is drawn: the stage's own, and a twin to measure moves on (see `reachOver`). */
  private readonly buildRig: () => Rig;
  private weaponId: string | null = null;

  constructor(readonly characterId: string, opts: StageFighterOptions, calm: boolean) {
    const def = characterById(characterId);
    this.t = opts.phase ?? 0;
    this.entrance = opts.entrance;
    this.danceId = opts.danceId ?? 'signature';
    this.pose = opts.pose ?? 'stance';
    this.skin = opts.skin;
    const palette = opts.skin ? paletteFor(characterId, opts.skin) : def.palette;
    // Every fighter fills the same share of the frame, big or small.
    const height = Math.max(1.2, def.proportions.height);
    const fit = (FRAME_HEIGHT * 0.72) / height;
    this.buildRig = () => {
      const rig = opts.skin && ARENA_PRESENTATION
        ? buildApprovedRig({ ...subjectById(characterId), palette }, def.proportions.height)
        : buildCharacterRig({ ...def, palette });
      rig.setShadow(null, 0);
      rig.root.scale.setScalar(fit);
      return rig;
    };
    this.rig = this.buildRig();
    this.facing = -Math.PI / 2 + (opts.turn ?? 0);
    this.rig.root.rotation.y = this.facing;
    this.holder.add(this.rig.root);
    this.holder.position.x = opts.x ?? 0;
    this.base = opts.scale ?? 1;
    this.holder.scale.setScalar(this.base);
    this.plinth = opts.ring === false ? null : this.buildPlinth(palette.core);
    this.plinthSize = opts.plinth ?? 1;
    this.plinthHeight = opts.plinthHeight ?? 1;
    if (this.plinth) {
      this.plinth.scale.set(this.plinthSize, this.plinthHeight, this.plinthSize);
      this.holder.add(this.plinth);
    }
    this.setWeapon(opts.weaponId ?? null);
    this.appear = calm || opts.already ? 1 : 0;
    this.wait = calm || opts.already ? 0 : Math.max(0, opts.delay ?? 0);
    if (this.wait > 0) this.holder.scale.setScalar(0.0001);
    this.snap = opts.already ?? false;
    this.fidget = opts.fidget ?? false;
    this.fidgetIn = FIDGET_EVERY[0] + (this.t % 1) * (FIDGET_EVERY[1] - FIDGET_EVERY[0]);
    // Already standing: the very first frame drawn shows the pose, never the rig at rest.
    if (opts.already) this.update(0, calm);
  }

  /**
   * Carries on from the same fighter in another look: the same moment of the
   * same move, drawn whole from the first frame, so a change of look never
   * jumps the body.
   */
  carryOn(from: StageFighter, calm: boolean): void {
    this.t = from.t;
    this.act = from.act ? { ...from.act } : null;
    this.fidgetIn = from.fidgetIn;
    this.appear = 1;
    this.wait = 0;
    this.drawnBob = from.drawnBob;
    this.bobSpeed = from.bobSpeed;
    this.drawnSpin = from.drawnSpin;
    this.spinSpeed = from.spinSpeed;
    // The same body in other clothes: every joint takes the place and speed
    // it has in the old look this frame, and goes on from there.
    this.body.carryFrom(
      from.body,
      PoseFollow.jointsOf(this.rig.root, this.rig.weaponSocket),
      PoseFollow.jointsOf(from.rig.root, from.rig.weaponSocket),
      this.rig.root,
      from.rig.root,
    );
    this.update(0, calm);
  }

  restartEntrance(offset = 0): void {
    this.t = offset;
    this.act = null;
    this.snap = true;
  }

  /** Plays a one-off move: a dance for `seconds`, or a short cheer. Calm holds a still victory pose instead. */
  play(kind: StageAct, seconds = kind === 'cheer' ? CHEER_SECONDS : kind === 'hit' ? comboSeconds(this.characterId) : 3): void {
    this.act = { kind, age: 0, seconds };
  }

  dance(id: DanceId, loop: boolean): void {
    this.danceId = id;
    if (loop) {
      this.pose = 'win';
      this.t = 0;
      this.act = null;
    } else this.play('dance', danceFor(this.characterId, id).seconds ?? 4.2);
  }

  private buildPlinth(color: number): THREE.Group {
    const group = new THREE.Group();
    const disc = podium(color);
    this.materials.push(disc.material);
    group.add(disc);
    return group;
  }

  /** The weapon in the fighter's hand, if any. */
  held(): THREE.Object3D | null {
    return this.rig.weaponSocket.visible ? this.weapon : null;
  }

  /**
   * Where the weapon goes over one whole loop of the victory, in the
   * fighter's own units (feet at the origin, before the stage's scale and
   * place): posed at each tenth of a second, the corners of the weapon's box
   * read back at each, then the body put back exactly as it was drawn. A
   * weapon held out at the side reaches far past the body, and only the rig
   * knows how far. Empty without a weapon.
   */
  victoryReach(): THREE.Vector3[] {
    if (!this.weapon) return [];
    if (!this.reachOfVictory) {
      const samples: ReachSample[] = [];
      for (let t = 0; t <= VICTORY_LOOP_SECONDS; t += 0.02) samples.push({ pose: () => showVictory(RAISE_TIME + t), lift: 0, turn: 0 });
      this.reachOfVictory = this.reachOver(samples, true);
    }
    return this.reachOfVictory;
  }

  /**
   * Where the whole fighter, weapon and all, goes over every move it can
   * make standing in its pose, in its own units (feet at the origin, before
   * the stage's scale and place): a loop of its pose (the victory or the
   * good sport's bow), each of them with a hop's lift on top, a cheer's
   * raise, and a loop of its dance with the dance's own lift and turn; the
   * pose and the raise also turned as far as the dance turns, as the body
   * turns back from a dance while the next move begins. The corners of the
   * boxes round the weapon and round the body, every fiftieth of a second
   * through its pose and every twentieth through the rest; measured once
   * for each fighter, weapon and pose.
   */
  movesReach(): THREE.Vector3[] {
    const pose = this.pose === 'win' ? 'victory' : this.pose;
    const key = `${this.characterId}|${this.weaponId ?? ''}|${pose}|${this.facing}|${this.danceId}`;
    const known = MOVES_REACH.get(key);
    if (known) return known;
    const samples: ReachSample[] = [];
    const held = (t: number): Pose => (this.pose === 'victory' || this.pose === 'win' ? showVictory(RAISE_TIME + t) : this.pose === 'goodSport' ? showBow(t) : poseFightStance(t));
    const dance = danceFor(this.characterId, this.danceId);
    for (let t = 0; t <= (dance.seconds ?? 4.2); t += 0.05) samples.push({
      pose: () => dance.pose(t), lift: (dance.bob?.(t) ?? 0) * 0.6,
      turn: dance.spin?.(t) ?? 0, sway: dance.sway?.(t) ?? 0,
    });
    // A move after a dance starts while the body still turns back from the dance's turn: anywhere between its two ends.
    const turns = [...new Set([0, Math.min(...samples.map((sample) => sample.turn)), Math.max(...samples.map((sample) => sample.turn))])];
    // Finely: a twirl turns the body whole in under a second.
    for (let t = 0; t <= VICTORY_LOOP_SECONDS; t += 0.02) samples.push({ pose: () => held(t), lift: 0, turn: 0, lifts: [0, HOP_HEIGHT], turns });
    for (let t = 0; t <= CHEER_SECONDS; t += 0.05) samples.push({ pose: () => showRaise(t), lift: 0, turn: 0, turns });
    const corners = this.reachOver(samples, false);
    // Each move set has thousands of corners. Reuse recent matchups without
    // retaining every fighter and loadout for the lifetime of the tab.
    if (MOVES_REACH.size >= 4) MOVES_REACH.delete(MOVES_REACH.keys().next().value!);
    MOVES_REACH.set(key, corners);
    return corners;
  }

  /**
   * Poses a twin of the fighter (the same body, look and weapon, never drawn)
   * at each sample, settled, and reads back the corners of the box round the
   * weapon, and (unless `weaponOnly`) of the box round the rest of the body,
   * at each of the sample's further lifts and turns. A rig keeps what it was
   * last given (its clock, its last move, what it holds and how), so the
   * fighter on the stage is never posed to measure it.
   */
  private reachOver(samples: ReachSample[], weaponOnly: boolean): THREE.Vector3[] {
    const rig = this.buildRig();
    const twin = new THREE.Group();
    twin.add(rig.root);
    const weapon = this.weaponId ? buildWeaponModel(weaponById(this.weaponId)) : null;
    if (weapon) rig.weaponSocket.add(weapon);
    // The body's parts, and the weapon on its own: a weapon held up and out reaches far past the body.
    const body: THREE.Mesh[] = [];
    if (!weaponOnly) {
      const walk = (node: THREE.Object3D) => {
        if (node === weapon) return;
        if (node instanceof THREE.Mesh && node.visible) body.push(node);
        for (const child of node.children) walk(child);
      };
      walk(rig.root);
    }
    const corners: THREE.Vector3[] = [];
    const boxes = [new THREE.Box3(), new THREE.Box3()];
    const part = new THREE.Box3();
    for (const sample of samples) {
      rig.root.position.set(sample.sway ?? 0, sample.lift, 0);
      rig.setPose(sample.pose(), 1);
      // Each turn is the body turned and measured again (a box turned after measuring would reach past the body);
      // each lift raises the boxes as measured.
      for (const turn of sample.turns ?? [0]) {
        rig.root.rotation.y = this.facing + sample.turn + turn;
        twin.updateMatrixWorld(true);
        boxes[0]!.makeEmpty();
        boxes[1]!.makeEmpty();
        if (weapon && sample.sway === undefined) boxes[0]!.setFromObject(weapon);
        for (const mesh of body) {
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          boxes[1]!.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
        }
        for (const box of boxes) {
          if (box.isEmpty()) continue;
          for (const lift of sample.lifts ?? [0]) {
            for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y + lift, z));
          }
        }
      }
    }
    if (weapon) {
      weapon.removeFromParent();
      disposeWeapon(weapon);
    }
    rig.dispose();
    return corners;
  }

  /** The longest side of the weapon in hand, in the fighter's own units (0 with none). */
  weaponLength(): number {
    return this.reachOfWeapon;
  }

  setWeapon(weaponId: string | null): void {
    if (this.weapon) {
      this.weapon.removeFromParent();
      disposeWeapon(this.weapon);
      this.weapon = null;
    }
    this.reachOfWeapon = 0;
    this.reachOfVictory = null;
    this.weaponId = weaponId;
    if (!weaponId) return;
    this.weapon = buildWeaponModel(weaponById(weaponId));
    this.rig.weaponSocket.add(this.weapon);
    // Measured in the holder's space, before the fighter's own size is applied.
    this.holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.weapon);
    const size = box.getSize(new THREE.Vector3());
    const scale = this.holder.getWorldScale(new THREE.Vector3()).x || 1;
    this.reachOfWeapon = box.isEmpty() ? 0 : Math.max(size.x, size.y, size.z) / scale;
  }

  update(dt: number, calm: boolean): void {
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    this.t += dt;
    this.appear = Math.min(1, this.appear + dt / 0.38);
    const snapped = this.snap;
    this.snap = false;
    // The pose to follow; `hard` puts the body on it at once: calm motion holds still poses, and changes them in place.
    let target: Pose | null = null;
    const hard = snapped || calm;
    const aim = (pose: Pose) => {
      target = pose;
    };
    let bob = 0;
    let spin = 0;
    let sway = 0;
    if (this.fidget && this.pose === 'stance' && !calm && !this.act && this.appear >= 1) {
      this.fidgetIn -= dt;
      if (this.fidgetIn <= 0) {
        this.fidgetIn = FIDGET_EVERY[0] + Math.random() * (FIDGET_EVERY[1] - FIDGET_EVERY[0]);
        this.play('cheer');
      }
    }
    const act = this.act;
    // Already celebrating, a cheer is a couple of hops while the celebration carries on as it was: starting it
    // over would drop the arm, and a turn it makes (a twirl, a pistol spun in the hand) would jump.
    const peak = act !== null && (act.kind === 'cheer' || act.kind === 'victory') && this.pose === 'victory';
    if (act) {
      act.age += dt;
      if (act.age >= act.seconds) this.act = null;
    }
    let hops = 0;
    let hopSeconds = 0;
    if (act?.kind === 'hop' && !calm) [hops, hopSeconds] = [Math.max(1, Math.round(act.seconds / HOP_SECONDS)), act.seconds];
    else if (act?.kind === 'cheer' && peak && !calm) [hops, hopSeconds] = [CHEER_HOPS, Math.min(act.seconds, CHEER_HOP_SECONDS)];
    if (act && hops > 0 && act.age < hopSeconds) {
      // Each hop leaves and lands at rest (a sine squared), so it never jolts.
      const x = (act.age / hopSeconds) * hops;
      bob = HOP_HEIGHT * Math.sin(Math.PI * (x % 1)) ** 2 / 0.6;
    }
    // Under a hop, or a cheer while celebrating, the pose the fighter holds carries on.
    const move = act?.kind === 'hop' || peak ? null : act;
    const dancing = move ? move.kind === 'dance' : this.pose === 'dance' || this.pose === 'win';
    const stowed = move?.kind === 'hit' && this.weaponId && weaponById(this.weaponId).ability.projectile;
    this.rig.weaponSocket.visible = !dancing && this.pose !== 'goodSport' && !stowed;
    const entrance = !calm && !move && this.entrance && this.t < this.entrance.seconds
      ? this.entrance.sample(this.t / this.entrance.seconds) : null;
    if (this.entrance) this.holder.rotation.y = entrance?.yaw ?? 0;
    if (entrance) {
      aim(entrance.pose);
    } else if (dancing) {
      const dance = danceFor(this.characterId, this.danceId);
      const time = calm ? 0 : move?.age ?? this.t;
      aim(dance.pose(time));
      bob = dance.bob?.(time) ?? 0;
      spin = dance.spin?.(time) ?? 0;
      sway = dance.sway?.(time) ?? 0;
    } else if (move && move.kind === 'cheer' && !calm) {
      // Up over the raise, a beat held, then the stance eases back in.
      aim(showRaise(move.age));
    } else if (move && move.kind === 'hit' && !calm) {
      aim(comboPose(this.characterId, move.age));
    } else if (move && move.kind === 'victory' && !calm) {
      // Picks up where the fight's own ending left the fighter: arm or weapon already up, facing us.
      aim(showVictory(RAISE_TIME + move.age));
    } else if (move && calm) {
      // Calm holds one still frame: the last hit landing, or the victory pose.
      aim(move.kind === 'hit' ? comboPose(this.characterId, comboSeconds(this.characterId) - 0.2) : showVictory(RAISE_TIME));
    } else if ((this.pose === 'win' || this.pose === 'victory') && calm) {
      aim(showVictory(RAISE_TIME));
    } else if (this.pose === 'victory') {
      aim(showVictory(RAISE_TIME + this.t));
    } else if (this.pose === 'goodSport') {
      aim(showBow(calm ? 1 : this.t));
    } else if (this.pose === 'idle') {
      aim(poseIdle(calm ? 0 : this.t));
    } else {
      aim(poseFightStance(calm ? 0.4 : this.t));
    }
    // The new dances already ease between authored beats. Following as
    // slowly as an idle would smooth away the quick locks and heel drops.
    // Acted story gestures use the same joint keys. Slow following would
    // erase a whole step during Shade's sprint.
    const keyed = entrance?.pose.dance || (dancing && this.danceId !== 'signature');
    const followDt = keyed ? dt * 2.35 : dt;
    if (target) {
      this.rig.setPose(target, 1);
      this.body.follow(PoseFollow.jointsOf(this.rig.root, this.rig.weaponSocket), followDt, hard);
      // The rig then keeps the feet down and the face crisp on the body as drawn. It sets the
      // hand that holds the weapon straight to its pose; it follows like the other joints.
      this.rig.setPose(target, 0);
      const hand = this.rig.root.getObjectByName(HAND_JOINT);
      if (hand) this.body.redraw(hand);
    }
    this.rig.update(dt);
    // Pop in with a small overshoot, then stand still on the plinth.
    const e = this.appear;
    const pop = e >= 1 ? 1 : 1 + Math.sin(e * Math.PI) * 0.08 - (1 - e) * (1 - e) * 0.25;
    // A hop is its own smooth curve; a dance's lift and turn are followed like its pose,
    // so a dance that ends mid-turn turns back instead of snapping round.
    // When a short reward cuts off a spin, take the nearest way back to front.
    this.drawnSpin += Math.round((spin - this.drawnSpin) / (2 * Math.PI)) * (2 * Math.PI);
    if (snapped) {
      [this.drawnBob, this.bobSpeed, this.drawnSpin, this.spinSpeed] = [bob, 0, spin, 0];
    } else {
      if (hops > 0) {
        this.bobSpeed = dt > 0 ? (bob - this.drawnBob) / dt : this.bobSpeed;
        this.drawnBob = bob;
      } else [this.drawnBob, this.bobSpeed] = springNumber(this.drawnBob, this.bobSpeed, bob, followDt);
      [this.drawnSpin, this.spinSpeed] = springNumber(this.drawnSpin, this.spinSpeed, spin, followDt);
    }
    this.rig.root.position.x += (sway - this.rig.root.position.x) * (snapped ? 1 : 1 - Math.exp(-18 * dt));
    this.rig.root.position.y = this.drawnBob * 0.6;
    this.rig.root.rotation.y = this.facing + this.drawnSpin;
    this.holder.scale.setScalar(this.base * pop);
  }

  /**
   * True while the fighter only breathes: standing or idling, with nothing
   * to pop in and no move playing. Calm motion is always quiet. A good sport
   * waves, claps or bows, so is drawn every frame.
   */
  quiet(calm: boolean): boolean {
    if (calm) return true;
    if (this.wait > 0 || this.appear < 1 || this.act || (this.entrance && this.t < this.entrance.seconds)) return false;
    return this.pose === 'stance' || this.pose === 'idle';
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
  /**
   * How far, in CSS px, the drawing reaches past each side of the box: the
   * canvas is that much bigger than the box, so a plinth or a raised weapon
   * that reaches past the box is drawn whole, never cut by the canvas edge.
   */
  private bleed = { l: 0, t: 0, r: 0, b: 0 };
  /** Seconds the fighters have not been moved for, while they only breathe. */
  private owed = 0;
  /** True when the fighters moved since the last frame drawn. */
  private moved = true;

  /** True when the camera fits every fighter and their whole plinth inside the box, as large as they go. */
  private readonly fitStand: boolean;
  /**
   * True when the canvas may reach past its box (see `bleed`). A screen asks
   * for it when the space around the box is free to draw on; without it the
   * canvas is exactly its box, as it always was.
   */
  private readonly drawsPast: boolean;
  /** How high over the plinth the fit keeps in frame, as a share of the frame height (room for a raised weapon). */
  private readonly headRoom: number;
  /**
   * True when the fit keeps every weapon inside the window through the whole
   * victory, measured from the rig (see `victoryReach`), moving the team over
   * before making it smaller: a row of fighters reaching the screen's sides.
   */
  private readonly weaponsInside: boolean;
  /**
   * True when the fit keeps the whole fighter inside the window through every
   * move it can make (see `movesReach`): its plinth stays on the box's floor,
   * and the fighter is made smaller only as far as a hop or a raised weapon
   * needs. The box's own top and sides may be passed; the window's may not.
   */
  private readonly movesInside: boolean;

  constructor(private readonly host: HTMLElement, opts: { calm: boolean; span?: number; fov?: number; aimedOutside?: boolean; fitStand?: boolean; drawsPast?: boolean; headRoom?: number; weaponsInside?: boolean; movesInside?: boolean }) {
    this.calm = opts.calm;
    this.weaponsInside = opts.weaponsInside ?? false;
    this.movesInside = opts.movesInside ?? false;
    this.headRoom = opts.headRoom ?? 0.88;
    this.fitStand = opts.fitStand ?? false;
    this.drawsPast = opts.drawsPast ?? false;
    this.span = opts.span ?? 2.2;
    this.aimedOutside = opts.aimedOutside ?? false;
    if (opts.fov) this.camera.fov = opts.fov;
    const renderer = sharedRenderer();
    addPresentationLights(this.scene);
    addPresentationEnvironment(this.scene, renderer);
    this.mount();
  }

  /** Reclaim the shared canvas after a full-screen presentation borrowed it. */
  mount(): void {
    this.host.appendChild(sharedRenderer().domElement);
    this.width = 0;
    this.moved = true;
  }

  /** Puts a fighter on the stage, replacing one already standing at the same spot. */
  fighter(characterId: string, opts: StageFighterOptions = {}): Rig {
    const x = opts.x ?? 0;
    const at = this.fighters.findIndex((f) => Math.abs(f.holder.position.x - x) < 0.01);
    if (at >= 0) {
      const old = this.fighters[at]!;
      if (old.characterId === characterId && old.skin === opts.skin) {
        old.setWeapon(opts.weaponId ?? null);
        if (opts.pose) old.pose = opts.pose;
        return old.rig;
      }
      // The same fighter in another look carries on from where they were.
      const fighter = new StageFighter(characterId, opts, this.calm);
      if (old.characterId === characterId) fighter.carryOn(old, this.calm);
      old.dispose();
      this.fighters.splice(at, 1, fighter);
      this.scene.add(fighter.holder);
      this.width = 0;
      this.moved = true;
      return fighter.rig;
    }
    const fighter = new StageFighter(characterId, opts, this.calm);
    this.scene.add(fighter.holder);
    this.fighters.push(fighter);
    // A new fighter may reach further: frame again on the next draw.
    this.width = 0;
    this.moved = true;
    return fighter.rig;
  }

  setWeapon(weaponId: string | null): void {
    for (const fighter of this.fighters) fighter.setWeapon(weaponId);
    // A longer weapon needs more room around the fighter: frame again on the next draw.
    this.width = 0;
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

  dance(id: DanceId, loop = false): void {
    this.fighters[0]?.dance(id, loop);
  }

  setPose(pose: StagePose): void {
    for (const fighter of this.fighters) fighter.pose = pose;
  }

  /**
   * Where a point of the stage shows inside the stage's box, in CSS px, or
   * null before the first frame. Lets a screen stand words under a fighter.
   */
  project(x: number, y = 0, z = 0): { x: number; y: number } | null {
    if (this.width <= 1) return null;
    const point = new THREE.Vector3(x, y, z).project(this.camera);
    const { l, t, r, b } = this.bleed;
    return { x: ((point.x + 1) / 2) * (this.width + l + r) - l, y: ((1 - point.y) / 2) * (this.height + t + b) - t };
  }

  /** The middle of the first fighter's plinth's front, in CSS px from the stage's box, or null before the first frame. */
  plinthFront(): { x: number; y: number } | null {
    const fighter = this.fighters[0];
    if (!fighter) return null;
    const s = fighter.base;
    return this.project(fighter.holder.position.x, -0.2 * s * fighter.plinthHeight, 1.08 * s * fighter.plinthSize);
  }

  /** The lowest point of the fighters' plinths, in CSS px from the top of the stage's box, or null before the first frame. */
  standBottom(): number | null {
    let low: number | null = null;
    for (const fighter of this.fighters) {
      const s = fighter.base;
      const point = this.project(fighter.holder.position.x, -0.36 * s, 1.08 * s * fighter.plinthSize);
      if (point && (low === null || point.y > low)) low = point.y;
    }
    return low;
  }

  /**
   * Where each fighter's weapon is drawn right now: its corners, projected
   * to window pixels (the checks use them to prove a weapon is never cut or
   * drawn behind a card).
   */
  weaponPoints(): { x: number; y: number }[] {
    if (this.width <= 1) return [];
    const host = this.host.getBoundingClientRect();
    const points: { x: number; y: number }[] = [];
    const corner = new THREE.Vector3();
    this.scene.updateMatrixWorld(true);
    for (const fighter of this.fighters) {
      fighter.held()?.traverse((node) => {
        // The weapon's solid parts. Its outline hull is skinned to the hand (its raw points are
        // not where it is drawn) and only rings the solid parts by a pixel or two.
        if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh || !node.visible) return;
        const position = node.geometry.getAttribute('position');
        if (!position) return;
        const step = Math.max(1, Math.floor(position.count / 120));
        for (let index = 0; index < position.count; index += step) {
          corner.fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld);
          const point = this.project(corner.x, corner.y, corner.z);
          if (point) points.push({ x: host.left + point.x, y: host.top + point.y });
        }
      });
    }
    return points;
  }

  restartEntrance(offset = 0): void {
    this.owed = 0;
    this.fighters[0]?.restartEntrance(offset);
  }

  /** The fighter standing at `x` plays a one-off move. */
  play(kind: StageAct, x = 0, seconds?: number): void {
    this.fighters.find((f) => Math.abs(f.holder.position.x - x) < 0.01)?.play(kind, seconds);
  }

  /**
   * Moves the fighters. While every one of them only breathes, they move
   * (and the stage draws) 30 times a second instead of every frame, with
   * the time they missed added in; any move, dance or pop-in is drawn every
   * frame.
   */
  update(dt: number): void {
    this.owed += dt;
    const quiet = this.fighters.every((fighter) => fighter.quiet(this.calm));
    if (quiet && this.owed < QUIET_STEP - 1e-4) return;
    const step = Math.min(this.owed, 0.1);
    this.owed = 0;
    for (const fighter of this.fighters) fighter.update(step, this.calm);
    this.buddy?.update(step, this.calm);
    this.moved = true;
  }

  setFightersVisible(visible: boolean): void {
    for (const f of this.fighters) f.holder.visible = visible;
    this.moved = true;
  }

  render(force = false): void {
    const renderer = shared;
    if (!renderer || !renderer.domElement.isConnected || !this.host.isConnected) return;
    if (renderer.domElement.parentElement !== this.host) return;
    if (renderer.getContext().isContextLost()) return;
    this.measure();
    // A lobby owns its camera and pedestals. They can animate on every
    // frame without changing one of this stage's own fighters.
    if (!force && !this.moved && !this.aimedOutside) return;
    this.moved = false;
    renderer.render(this.scene, this.camera);
  }

  /**
   * Sizes the stage to its box and aims the camera, as the first frame
   * would. Lets a screen use `project` before anything is drawn, to stand a
   * picture where a fighter will be. True when the size changed.
   */
  measure(): boolean {
    const renderer = shared;
    if (!renderer || renderer.domElement.parentElement !== this.host) return false;
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    if (w === this.width && h === this.height) return false;
    this.width = w;
    this.height = h;
    this.frame();
    const { l, t, r, b } = this.bleed;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
    renderer.setSize(w + l + r, h + t + b, false);
    // A screen that measures before the first frame still gets that frame drawn.
    this.moved = true;
    return true;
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
      this.bleed = { l: 0, t: 0, r: 0, b: 0 };
      this.camera.updateProjectionMatrix();
      return;
    }
    const tanHalf = Math.tan((this.camera.fov * Math.PI) / 360);
    // Height in stage units the view must show, and width for the span.
    const needH = FRAME_HEIGHT * 1.05;
    const needW = this.span * 1.1;
    const distance = Math.max(needH / (2 * tanHalf), needW / (2 * tanHalf * aspect));
    const viewH = 2 * tanHalf * distance;
    // Plinth top a little above the bottom edge.
    const centerY = -0.42 + viewH / 2;
    this.aim(0, centerY, distance);
    if (this.fitStand && this.fighters.length > 0) this.fitAll(centerY, distance);
    if (this.drawsPast) this.reach();
    else this.bleed = { l: 0, t: 0, r: 0, b: 0 };
  }

  private aim(x: number, centerY: number, distance: number): void {
    this.camera.position.set(x, centerY + 0.35, distance);
    this.camera.lookAt(x, centerY, 0);
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /**
   * Moves the camera in or out and up or down until every plinth, front
   * edge included, and the room over every fighter's head for a raised
   * weapon fill the box with a small margin: the fighters as large as the
   * box allows, nothing of them cut.
   */
  private fitAll(centerY: number, distance: number): void {
    const points: THREE.Vector3[] = [];
    // Only how far to each side: a weapon raised over the head may still reach up past the
    // box (the head room above is for that, and the canvas draws past the box).
    const sides: THREE.Vector3[] = [];
    // Everywhere the fighters go through their moves (see `movesInside`).
    const moves: THREE.Vector3[] = [];
    let middle = 0;
    for (const fighter of this.fighters) {
      const s = fighter.base;
      const p = s * fighter.plinthSize;
      const x = fighter.holder.position.x;
      const h = fighter.plinthHeight;
      // With the body measured in motion, only the actual podium must fit the column.
      const half = this.movesInside ? 1.1 * p : Math.max(1.1 * p, 0.9 * s);
      middle += x / this.fighters.length;
      points.push(
        new THREE.Vector3(x - half, -0.2 * s * h, 0), new THREE.Vector3(x + half, -0.2 * s * h, 0),
        new THREE.Vector3(x - 0.7 * p, -0.37 * s * h, 1.08 * p), new THREE.Vector3(x + 0.7 * p, -0.37 * s * h, 1.08 * p),
        new THREE.Vector3(x, -0.37 * s * h, 1.1 * p), new THREE.Vector3(x, FRAME_HEIGHT * this.headRoom * s, 0),
      );
      // A weapon held out to the side through the victory stays inside too.
      if (this.weaponsInside && fighter.pose === 'victory') for (const corner of fighter.victoryReach()) sides.push(new THREE.Vector3(x + corner.x * s, corner.y * s, corner.z * s));
      if (this.movesInside) for (const corner of fighter.movesReach()) moves.push(new THREE.Vector3(x + corner.x * s, corner.y * s, corner.z * s));
    }
    // The window's edges in the box's own terms (-1 to 1 across the box), less a few pixels.
    const box = this.host.getBoundingClientRect();
    const spare = 2;
    const edges = {
      left: -1 - (2 * (box.left - spare)) / this.width,
      right: 1 + (2 * (innerWidth - box.right - spare)) / this.width,
      top: 1 + (2 * (box.top - spare)) / this.height,
    };
    const ndc = new THREE.Vector3();
    // A stage that keeps its weapons or its moves inside measures them exactly, so it needs less to spare.
    const margin = this.weaponsInside || this.movesInside ? 0.012 : 0.03;
    for (let pass = 0; pass < 6; pass += 1) {
      this.aim(middle, centerY, distance);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const point of points) {
        ndc.copy(point).project(this.camera);
        minX = Math.min(minX, ndc.x);
        maxX = Math.max(maxX, ndc.x);
        minY = Math.min(minY, ndc.y);
        maxY = Math.max(maxY, ndc.y);
      }
      for (const point of sides) {
        ndc.copy(point).project(this.camera);
        minX = Math.min(minX, ndc.x);
        maxX = Math.max(maxX, ndc.x);
      }
      const viewH = 2 * Math.tan((this.camera.fov * Math.PI) / 360) * distance;
      if (moves.length) {
        // The plinth stays on the floor of the box; the moves need room up to the window's top and out to its sides.
        let reachTop = -Infinity;
        let reachLeft = Infinity;
        let reachRight = -Infinity;
        for (const point of moves) {
          ndc.copy(point).project(this.camera);
          reachTop = Math.max(reachTop, ndc.y);
          reachLeft = Math.min(reachLeft, ndc.x);
          reachRight = Math.max(reachRight, ndc.x);
        }
        const inner = 1 - margin;
        const floor = -1 + margin;
        // Made smaller by `grow` and moved over by `pan` (both as the view is now), the plinth stays inside the box and
        // the moves inside the window: the smallest `grow` that allows some `pan`, and then the `pan` nearest none.
        const grow = Math.max(
          (maxY - minY) / (2 * inner),
          (reachTop - minY) / (edges.top - floor),
          (maxX - minX) / (2 * inner),
          (maxX - reachLeft) / (inner - edges.left),
          (reachRight - minX) / (edges.right + inner),
          (reachRight - reachLeft) / (edges.right - edges.left),
        );
        const panLow = Math.max(maxX - grow * inner, reachRight - grow * edges.right);
        const panHigh = Math.min(minX + grow * inner, reachLeft - grow * edges.left);
        const pan = Math.min(Math.max(0, panLow), panHigh);
        middle += (pan * viewH * this.camera.aspect) / 2;
        // Shrinking about the middle of the view, then moving the plinth back down to the floor.
        distance *= grow;
        centerY += ((minY / grow - floor) * viewH * grow) / 2;
        continue;
      }
      centerY += ((minY + maxY) / 2) * (viewH / 2);
      // Sideways too: a weapon held out on one side moves the team over, rather than shrinking it.
      if (this.weaponsInside) middle += ((minX + maxX) / 2) * ((viewH * this.camera.aspect) / 2);
      const grow = Math.max((maxX - minX) / (2 - margin * 2), (maxY - minY) / (2 - margin * 2));
      distance *= grow;
    }
    this.aim(middle, centerY, distance);
  }

  /**
   * Measures how far past the box the fighters can reach (each plinth whole,
   * and room over and beside each fighter for a raised or swung weapon), and
   * widens the camera's view by the same amount on each side, so the box
   * still frames the fighters exactly as before while the canvas around it
   * draws whatever reaches out.
   */
  private reach(): void {
    const w = this.width;
    const h = this.height;
    let l = 0;
    let t = 0;
    let r = 0;
    let b = 0;
    const corner = new THREE.Vector3();
    const spread = (x: number, y0: number, y1: number, half: number, depth: number) => {
      for (const sx of [-1, 1]) for (const y of [y0, y1]) for (const sz of [-1, 1]) {
        corner.set(x + sx * half, y, sz * depth).project(this.camera);
        const px = ((corner.x + 1) / 2) * w;
        const py = ((1 - corner.y) / 2) * h;
        l = Math.max(l, -px);
        r = Math.max(r, px - w);
        t = Math.max(t, -py);
        b = Math.max(b, py - h);
      }
    };
    for (const fighter of this.fighters) {
      const s = fighter.base;
      const p = s * fighter.plinthSize;
      const x = fighter.holder.position.x;
      spread(x, -0.38 * s, 0.05 * s, 1.1 * p, 1.1 * p);
      // A weapon swung in a cheer or a dance reaches its own length past the hand.
      const weapon = fighter.weaponLength() * s;
      spread(x, 0, Math.max(FRAME_HEIGHT * 1.08 * s, FRAME_HEIGHT * 0.95 * s + weapon), Math.max(1.0 * s, 0.55 * s + weapon), Math.max(0.6 * s, 0.4 * s + weapon));
    }
    const pad = (over: number, size: number, most: number) => (over > 0 ? Math.min(Math.ceil(over) + 6, Math.round(size * most)) : 0);
    this.bleed = { l: pad(l, w, 0.6), t: pad(t, h, 0.5), r: pad(r, w, 0.6), b: pad(b, h, 0.5) };
    const { l: bl, t: bt, r: br, b: bb } = this.bleed;
    this.host.style.setProperty('--bleed-l', `${bl}px`);
    this.host.style.setProperty('--bleed-t', `${bt}px`);
    this.host.style.setProperty('--bleed-r', `${br}px`);
    this.host.style.setProperty('--bleed-b', `${bb}px`);
    if (bl + bt + br + bb > 0) {
      this.camera.setViewOffset(w, h, -bl, -bt, w + bl + br, h + bt + bb);
      this.camera.updateProjectionMatrix();
    }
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
export function disposeWeapon(model: THREE.Group): void {
  const materials = model.userData.weaponMaterials as THREE.Material[] | undefined;
  for (const material of materials ?? []) material.dispose();
  model.traverse((child) => {
    if (child instanceof THREE.Sprite && !materials?.includes(child.material)) child.material.dispose();
  });
}
