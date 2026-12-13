import * as THREE from 'three';
import { clamp, damp } from '../core/math';
import { dressCharacter } from '../render/dress';
import { setInkScale } from '../render/outline';
import { excludeFromLuminanceBloom } from '../render/presentation';
import { buildVanguard } from '../mockup/styles/vanguard';
import { buildWildform } from '../mockup/styles/wildform';
import { buildRelic } from '../mockup/styles/relic';
import { motionDuration, motionPhase, motionProfile, sampleMotion } from '../mockup/styles/motion';
import type { ConceptMotion, ConceptRig, ConceptStyle, ConceptSubject, LabLook } from '../mockup/styles/types';
import type { Rig } from './FighterRig';
import type { JointName, JointRotation, Pose } from './poses';
import { approvedStyleFor } from './approvedStyles';
import { stanceTurn } from './stance';
import { FlashGate, warningStrength, warningTint } from '../render/fx/flashGate';
import {
  clamp01, computeOverlay, defeatOnFloor, ease, emptyInput, emptyOverlay, personaFor, studyDrive,
  type Face, type MotionInput, type Overlay, type Persona, type StudyDrive,
} from './motionLayer';

type Motion = NonNullable<Pose['motion']>;
type Transform = { node: THREE.Object3D; position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 };
type Surface = { material: THREE.MeshStandardMaterial; color: THREE.Color; opacity: number; transparent: boolean; depthWrite: boolean };
const JOINTS: readonly JointName[] = ['hips', 'torso', 'head', 'armL', 'armR', 'foreArmL', 'foreArmR', 'legL', 'legR', 'shinL', 'shinR', 'root'];
const HALF_PI = Math.PI / 2;
const END_PHASE = 1 - 1e-7;
/**
 * Arm angle where a slam stops on a rig whose own heavy is something else:
 * the hammer head on the ground in front (measured on every fighter).
 */
const SLAM_FLOOR = 1.3;
const NATIVE_YAW = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), HALF_PI);
const INVERSE_YAW = NATIVE_YAW.clone().invert();
const ANGRY = new THREE.Color(0xff3048);
const BUILDERS = { vanguard: buildVanguard, wildform: buildWildform, relic: buildRelic };
/** Parts that hang or wag and trail behind the body, and how strongly each follows. */
const FOLLOWERS: readonly [RegExp, number][] = [
  [/^(scarf-follow|cloak-follow|royal-cloak)$/, 1],
  [/^coat-(left|right)$/, 0.8],
  [/^robe-tendril-\d+$/, 0.7],
  [/^(tail|tail-\d+|relic\.tail\.\d+)$/, 0.75],
  [/^(antenna-(left|right)|ear-\d+)$/, 0.55],
];
const EYE = /^eye-(left|right|\d+)$/;
const BROW = /^brow[LR](-\d+)?$/;
const MOUTH = /^mouth(-\d+)?$/;
/** Joints drawn bigger than the study when the layer asks for more (`Overlay.boost`). */
const BOOSTED: readonly JointName[] = ['torso', 'head', 'armL', 'armR', 'foreArmL', 'foreArmR'];
const HIT_KINDS: ReadonlySet<Motion['kind']> = new Set(['hit', 'tumble', 'ko']);
const AIR_KINDS: ReadonlySet<Motion['kind'] | null> = new Set(['jump', 'fall']);
/** States drawn standing on the floor: the feet are kept on it. */
const GROUND_KINDS: ReadonlySet<Motion['kind']> = new Set(['ready', 'run', 'landing', 'windup', 'recover', 'victory', 'goodSport']);
/** States whose knees bend: the body comes down onto its feet too, not only up out of the floor. */
const KNEEL_KINDS: ReadonlySet<Motion['kind']> = new Set(['landing', 'recover']);
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export interface ApprovedRigOptions {
  /** Draw only the approved studies, as before the motion layer (the Character Lab's old column). */
  legacy?: boolean;
  /**
   * How far the body turns toward the camera, in radians. By default 0: side-on, as
   * menus and portraits pose it; the fight switches on its kind's turn (`useFightStance`).
   */
  stance?: number;
  /** A look awaiting sign-off, built in place of the approved one (`LabLook`). Character Lab and opt-in playtests. */
  look?: LabLook;
}

/** How fast the body turns between its stance and side-on, per second. */
const TURN_RATE = 12;
/**
 * How much a sole counts toward where a body stands, by how far it is over the
 * lowest sole (`lift`, for a body `height` tall): whole while it rocks on the floor
 * (up to 1% of the height), nothing once it is lifted clear (5%), smooth between.
 */
export function soleWeight(lift: number, height: number): number {
  const t = Math.min(1, Math.max(0, (lift / height - 0.01) / 0.04));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * A fighter standing still this long (seconds) turns toward the camera, counted from when it last had a reason
 * to stay side-on (its shot still flying, another fighter beside it); any action turns it side-on at once.
 */
export const STILL_TURN_AFTER = 0.25;

/** Visual phase a swing starts turning side-on: the first half of a windup glares at the camera. */
const TURN_IN = 0.15;

/**
 * The share of the stance turn a swing may keep at visual phase `v`: it
 * gathers still turned toward the camera, turns side-on through the second
 * half of the windup (fully by the first active frame), stays side-on while
 * it strikes and turns back out through the recovery. A swing whose windup
 * twists the chest toward the camera on its own (a sweep) turns side-on from
 * its first frame (`from` 0): turned as well, its coil would face the camera
 * flat and the sword drawn back would hide behind the body.
 */
export function swingTurnShare(v: number, from = TURN_IN): number {
  if (v < 0.3) return 1 - smooth((v - from) / (0.3 - from));
  if (v < 0.65) return 0;
  return smooth((v - 0.65) / 0.35);
}

function smooth(v: number): number {
  const x = clamp(v, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Which way each joint turns for the layer's + direction, measured on the
 * rig itself at its ready pose (never assumed): 1 or -1 per channel.
 */
interface Calibration {
  torso: [number, number, number];
  head: [number, number, number];
  swing: [number, number];
  bend: [number, number];
  lift: [number, number];
  knee: [number, number];
  wrist: number;
}

/** The study's travel finishes when the gameplay hitbox becomes active. */
export function approvedAttackPhase(phase: number): number {
  const value = clamp(phase, 0, 1);
  if (value < 0.3) return value / 0.3 * 0.32;
  if (value < 0.65) return 0.32 + (value - 0.3) / 0.35 * 0.08;
  return Math.min(END_PHASE, 0.4 + (value - 0.65) / 0.35 * 0.6);
}

/** Profile-space poses are conjugated into the sculptures' +Z-forward axes. */
function nativeRotation(rotation: JointRotation | undefined, target: THREE.Quaternion, euler: THREE.Euler): THREE.Quaternion {
  euler.set(rotation?.x ?? 0, rotation?.y ?? 0, rotation?.z ?? 0);
  return target.setFromEuler(euler).premultiply(INVERSE_YAW).multiply(NATIVE_YAW);
}

function transform(node: THREE.Object3D): Transform {
  return { node, position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone() };
}

/** Production bridge for the exact procedural cast approved in the studio. */
export class ApprovedRig implements Rig {
  readonly root = new THREE.Group();
  readonly weaponSocket = new THREE.Group();
  readonly joints: Record<JointName, THREE.Object3D>;
  private readonly concept: ConceptRig;
  private readonly style: ConceptStyle;
  /** Turns the drawn body toward the camera; the root keeps only the facing. */
  private readonly stanceNode = new THREE.Group();
  /** A footless body's rigid parts, whose middle it turns about. */
  private massParts: MassPart[] = [];
  /** The spot the body turns about this frame, in the unturned body's frame. */
  private readonly stanceCentre = new THREE.Vector3();
  private readonly stanceInverse = new THREE.Matrix4();
  private readonly legged: boolean;
  private readonly poseRoot = new THREE.Group();
  private readonly nativeMount = new THREE.Group();
  private readonly hipsControl = new THREE.Group();
  private readonly body: THREE.Object3D;
  private readonly bodyScaleY: number;
  private readonly poseNodes: Transform[] = [];
  private readonly jointRest = new Map<THREE.Object3D, THREE.Quaternion>();
  private readonly surfaces: Surface[] = [];
  private readonly intrinsicEquipment: THREE.Object3D[] = [];
  private readonly shadow: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly scratchQuaternion = new THREE.Quaternion();
  private readonly scratchEuler = new THREE.Euler();
  private readonly scratchColor = new THREE.Color();
  private readonly flash = new THREE.Color();
  private flashTimer = 0;
  private flashDuration = 1;
  /** Seconds the flash stays at full before it starts to fade. */
  private flashHold = 0;
  /** The rig's clock when the fighter last had a reason to stay side-on. */
  private sideOnAt = Number.NEGATIVE_INFINITY;
  /** 1 for a full flash, less for the soft tint shown when flashes are off. */
  private flashStrength = 1;
  private readonly flashGate = new FlashGate();
  private ghostAlpha = 1;
  private shadowAirborne = 0;
  private facingTarget: 1 | -1 = 1;
  private facingAngle = 0;
  /** How far the body turns toward the camera (radians), and the share of it drawn now. */
  private stance: number;
  private fightStance = false;
  private turnShare = 1;
  /** The share the current pose asks for, and the most it allows this frame (a swing's side-on frames). */
  private turnGoal = 1;
  private turnCap = 1;
  private drawnYaw = 0;
  private angry = false;
  private clock = 0;
  private lastMotionKind: Motion['kind'] | null = null;
  private disposed = false;
  readonly legacy: boolean;
  private readonly persona: Persona;
  private readonly input: MotionInput = emptyInput();
  private readonly overlay: Overlay = emptyOverlay();
  private readonly drive: StudyDrive = { study: 'ready', phase: null, time: 0 };
  private readonly followers: { node: THREE.Object3D; gain: number; sign: number }[] = [];
  private readonly eyes: THREE.Object3D[] = [];
  /** Which side of the face each eye is on (-1 or 1; 0 for an eye that is one shape, which never slants). */
  private readonly eyeSides: number[] = [];
  /** Each eye's height at rest. */
  private readonly eyeRest: number[] = [];
  /** Brows and mouths, with their side of the face, their size and their ready values. */
  private readonly faceParts: FacePart[] = [];
  /** No eyes, brows or mouth to move: the head carries the face. */
  private faceless = false;
  /** The eyes, brows and mouths as this frame draws them, kept out of the pose smoothing. */
  private readonly faceFrame: { node: THREE.Object3D; position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }[] = [];
  private wrist: THREE.Object3D | null = null;
  /** Every node the layer turns or scales, with its ready values: put back before each frame's study. */
  private readonly layered: { node: THREE.Object3D; quaternion: THREE.Quaternion; scaleY: number }[] = [];
  /** The parts that stand on the floor at rest (feet, a slime's base), as corners of their boxes. */
  private readonly grounders: { mesh: THREE.Object3D; corners: THREE.Vector3[] }[] = [];
  private feet: readonly { mesh: THREE.Object3D; corners: THREE.Vector3[] }[] = [];
  /**
   * Each node's place in the stance node's frame (the floor, unturned) as posed,
   * kept for the nodes from the pose root down to the standing parts and to the
   * parts that place a footless body's middle: worked out once a pose, parents
   * first, instead of along each part's whole line of parents in turn.
   */
  private readonly inStance = new Map<THREE.Object3D, THREE.Matrix4>();
  private groundChain: THREE.Object3D[] = [];
  /** The nodes down to a footless body's parts that are not on the way to its standing parts. */
  private massChain: THREE.Object3D[] = [];
  /** For each of `massParts`, the frame it is placed from: its own, or its parent's (`own`: then its own place, turn and size go on top). */
  private massFrames: { frame: THREE.Matrix4; own: boolean }[] = [];
  /** Whether the standing parts' places in the stance frame are this pose's. */
  private groundFresh = false;
  /** Legs that hang straight from the chest joint, with where they hang at rest. */
  private legsOnTorso: { node: THREE.Object3D; position: THREE.Vector3 }[] = [];
  /** Where those legs meet the chest (the chest's own frame): the chest bends about it. */
  private readonly waist = new THREE.Vector3();
  private readonly scratchTwist = new THREE.Quaternion();
  private readonly scratchWaist = new THREE.Vector3();
  private readonly scratchPoint = new THREE.Vector3();
  private readonly scratchCorners: number[] = [];
  /** This frame's pose stands on the floor. */
  private grounded = false;
  private readonly scratchInverse = new THREE.Matrix4();
  private calibration: Calibration | null = null;
  private readonly scratchAngles = { x: 0, y: 0, z: 0 };
  private readonly scratchBox = new THREE.Box3();
  private readonly scratchDelta = new THREE.Quaternion();
  /** What the layer remembers between frames: only to know when a state began. */
  private lifeKind: Motion['kind'] | null = null;
  private lifeTime = 0;
  private hitStart = 0;
  private hitPower = 0;
  private hitLift = 0;
  private hitBehind = false;
  private landedFromAir = false;
  private roseFromGetUp = false;
  /** How the body rests on the floor this frame: by its feet, or by whatever part is lowest (a beaten body). */
  private plantMode: 'none' | 'feet' | 'body' = 'none';
  private bodyCorners: { mesh: THREE.Object3D; corners: THREE.Vector3[] }[] | null = null;

  constructor(private readonly subject: ConceptSubject, private readonly height: number, options: ApprovedRigOptions = {}) {
    this.legacy = options.legacy === true;
    this.stance = Math.max(0, options.stance ?? 0);
    if (!(height > 0) || !Number.isFinite(height)) throw new Error(`Invalid approved rig height: ${height}`);
    this.style = approvedStyleFor(subject.id);
    this.persona = personaFor(subject.id, motionProfile(subject).weight);
    this.concept = options.look ? options.look.build(subject) : BUILDERS[this.style](subject);
    this.concept.animate(0, 'ready');
    this.concept.root.updateMatrixWorld(true);
    this.concept.root.traverse(node => { if (node instanceof THREE.SkinnedMesh) node.computeBoundingBox(); });
    const bounds = new THREE.Box3().setFromObject(this.concept.root);
    const nativeHeight = bounds.max.y - bounds.min.y;
    if (!Number.isFinite(nativeHeight) || nativeHeight <= 0) {
      this.concept.dispose();
      throw new Error(`Empty approved rig: ${subject.id}`);
    }
    const normalization = height / nativeHeight;
    this.root.name = options.look ? `approved-${subject.id}.${options.look.key}` : `approved-${subject.id}`;
    this.root.userData.approvedStyle = this.style;
    this.root.userData.subject = subject.id;
    this.poseRoot.name = 'approved-pose';
    this.nativeMount.name = 'approved-native-frame';
    this.nativeMount.rotation.y = HALF_PI;
    this.nativeMount.scale.setScalar(normalization);
    const floor = new THREE.Group();
    floor.name = 'approved-floor';
    floor.position.y = -bounds.min.y;
    this.hipsControl.name = 'approved-hips-control';
    this.hipsControl.position.y = nativeHeight * 0.46;
    const hipOrigin = new THREE.Group();
    hipOrigin.name = 'approved-hip-origin';
    hipOrigin.position.y = -this.hipsControl.position.y;
    this.stanceNode.name = 'approved-stance';
    this.root.add(this.stanceNode);
    this.stanceNode.add(this.poseRoot);
    this.poseRoot.add(this.nativeMount);
    this.nativeMount.add(floor);
    floor.add(this.hipsControl);
    this.hipsControl.add(hipOrigin);
    hipOrigin.add(this.concept.root);

    const find = (...names: string[]): THREE.Object3D | undefined => {
      for (const name of names) {
        const node = this.concept.root.getObjectByName(name);
        if (node) return node;
      }
      return undefined;
    };
    this.body = find('hips', 'body', 'relic.body.0', 'gel-body', 'spectral-body', 'raptor-body', 'companion-body') ?? this.concept.root;
    this.bodyScaleY = this.body.scale.y;
    const bindings: Record<Exclude<JointName, 'hips' | 'root'>, string[]> = {
      torso: ['spine', 'relic.spine.0', 'raptor-breast', 'companion-spine'],
      head: ['head', 'head-0', 'relic.head.0', 'raptor-head', 'dragon-head', 'face'],
      armL: ['shoulder-left', 'armL-0', 'relic.shoulder.L.0', 'spectral-arm-left', 'wing-left'],
      armR: ['shoulder-right', 'armR-0', 'relic.shoulder.R.0', 'spectral-arm-right', 'wing-right'],
      foreArmL: ['elbow-left', 'elbowL', 'relic.elbow.L.0', 'wingElbowL'],
      foreArmR: ['elbow-right', 'elbowR', 'relic.elbow.R.0', 'wingElbowR'],
      legL: ['hip-left', 'legL-0', 'relic.hip.L.0', 'talon-hip-left'],
      legR: ['hip-right', 'legR-0', 'relic.hip.R.0', 'talon-hip-right'],
      shinL: ['knee-left', 'kneeL', 'relic.knee.L.0', 'talon-left'],
      shinR: ['knee-right', 'kneeR', 'relic.knee.R.0', 'talon-right'],
    };
    const resolve = (name: keyof typeof bindings): THREE.Object3D => {
      const node = find(...bindings[name]) ?? (name === 'torso' ? this.body : undefined);
      if (node) return node;
      const placeholder = new THREE.Group();
      placeholder.name = `approved-unused-${name}`;
      this.body.add(placeholder);
      return placeholder;
    };
    const joints: Record<JointName, THREE.Object3D> = {
      root: this.poseRoot, hips: this.hipsControl,
      torso: resolve('torso'), head: resolve('head'),
      armL: resolve('armL'), armR: resolve('armR'),
      foreArmL: resolve('foreArmL'), foreArmR: resolve('foreArmR'),
      legL: resolve('legL'), legR: resolve('legR'),
      shinL: resolve('shinL'), shinR: resolve('shinR'),
    };
    this.joints = joints;
    for (const name of JOINTS) this.jointRest.set(joints[name], joints[name].quaternion.clone());

    let hand = find('wrist-right', 'wristR');
    if (!hand && this.style === 'relic' && subject.family === 'fighter') {
      // Sculpture.arms authors the fist at 98% of the selected arm's length.
      const length = ({ volt: 1.05, kaze: 1.03, titan: 1.4 } as Record<string, number>)[subject.id];
      const forearm = find('relic.forearmAttachments.R');
      if (!length || !forearm) throw new Error(`Missing approved weapon hand: ${subject.id}`);
      const anchor = new THREE.Group();
      anchor.name = 'approved-wrist-right';
      anchor.position.set(0, -length * 0.98, 0.03);
      forearm.add(anchor);
      hand = anchor;
    }
    // Creatures do not equip weapons. Their socket remains useful for effects.
    (hand ?? joints.foreArmR).add(this.weaponSocket);
    this.weaponSocket.name = 'approved-weapon-socket';
    this.weaponSocket.rotation.y = -HALF_PI;
    this.root.updateMatrixWorld(true);
    const socketScale = this.weaponSocket.getWorldScale(new THREE.Vector3());
    this.weaponSocket.scale.set(1 / socketScale.x, 1 / socketScale.y, 1 / socketScale.z);
    // A body on legs keeps its feet in place as it turns; one without turns about its middle.
    this.legged = !joints.shinL.name.startsWith('approved-unused') && !joints.shinR.name.startsWith('approved-unused');
    // Built at the origin unturned, so world space is the root's frame here.
    if (!this.legged) this.massParts = surfaceParts(this.concept.root, `${this.style}:${subject.id}`);

    const materials = new Set<THREE.MeshStandardMaterial>();
    this.concept.root.traverse(node => {
      if (node.userData.studioWeapon) this.intrinsicEquipment.push(node);
      if (node instanceof THREE.Mesh) {
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          if (material instanceof THREE.MeshStandardMaterial) materials.add(material);
        }
      }
      if (!(node instanceof THREE.Mesh) && node !== this.weaponSocket && node.name !== 'approved-wrist-right') this.poseNodes.push(transform(node));
    });
    this.poseNodes.push(transform(this.hipsControl), transform(this.poseRoot));
    for (const material of materials) {
      excludeFromLuminanceBloom(material);
      this.surfaces.push({ material, color: material.color.clone(), opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite });
    }

    if (!this.legacy) this.prepareLayer(hand);
    // A blink or a grin never moves where the body turns.
    if (this.massParts.length > 0 && this.faceFrame.length > 0) {
      const face = new Set<THREE.Object3D>();
      for (const { node } of this.faceFrame) node.traverse(child => face.add(child));
      this.massParts = this.massParts.filter(part => !face.has(part.mesh));
    }
    // The nodes down to the standing parts are worked out for the feet already: only the
    // rest are left. A part with nothing under it is placed from its parent's frame and its
    // own place, turn and size, without a frame of its own.
    const ground = new Set(this.groundChain);
    const chain = this.chainTo(this.massParts.map(part => part.mesh)).filter(node => !ground.has(node));
    const parents = new Set(chain.map(node => node.parent));
    const framed = new Set([...ground, ...chain.filter(node => parents.has(node) || !node.matrixAutoUpdate)]);
    this.massChain = chain.filter(node => framed.has(node) || !this.massParts.some(part => part.mesh === node));
    this.massFrames = this.massParts.map(({ mesh }) => framed.has(mesh)
      ? { frame: this.inStance.get(mesh)!, own: false }
      : { frame: this.inStance.get(mesh.parent!)!, own: true });

    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0x172338, transparent: true, opacity: 0.28, depthWrite: false }));
    this.shadow.name = 'approved-ground-shadow';
    this.shadow.rotation.x = -HALF_PI;
    this.shadow.renderOrder = -1;
    this.root.add(this.shadow);
    this.setShadow(0, 0);
  }

  /** The motion layer drawn on the last frame (the rig tests read it). */
  get drawnOverlay(): Readonly<Overlay> {
    return this.overlay;
  }

  setPose(pose: Pose, blend: number): void {
    if (this.disposed) return;
    this.groundFresh = false;
    const amount = clamp(blend, 0, 1);
    for (const entry of this.poseNodes) {
      entry.position.copy(entry.node.position);
      entry.quaternion.copy(entry.node.quaternion);
      entry.scale.copy(entry.node.scale);
    }
    this.poseRoot.rotation.set(0, 0, 0);
    this.hipsControl.rotation.set(0, 0, 0);
    if (!this.legacy) {
      this.poseRoot.position.set(0, 0, 0);
      this.poseRoot.scale.set(1, 1, 1);
    }
    // The countdown and results can pose a fighter directly while the
    // simulation is paused on its last hit. Never carry that prop forward.
    if (this.weaponSocket.children.length && this.sideOnFighter() && pose.motion?.kind !== 'attack') this.weaponSocket.visible = false;
    this.aimTurn(pose.motion);
    // The old studies have no good-sport move: a legacy rig bows from the joint values.
    const motion = this.legacy && pose.motion?.kind === 'goodSport' ? undefined : pose.motion;
    if (motion) {
      if (motion.kind !== this.lastMotionKind) this.clock = 0;
      this.lastMotionKind = motion.kind;
      if (this.legacy) this.applyMotion(motion, pose);
      else this.applyLife(motion, pose);
    } else {
      this.lastMotionKind = null;
      if (!this.legacy) this.restoreLayered();
      this.concept.animate(0, 'ready');
      for (const name of JOINTS) {
        const joint = this.joints[name];
        if (name === 'root') {
          joint.rotation.set(pose.root?.x ?? 0, pose.root?.y ?? 0, pose.root?.z ?? 0);
        } else {
          nativeRotation(pose[name], this.scratchQuaternion, this.scratchEuler);
          joint.quaternion.copy(this.jointRest.get(joint)!).multiply(this.scratchQuaternion);
        }
      }
    }
    if (amount < 1) {
      // A face is its own smooth curve (a blink lasts eight frames): smoothing would blunt it.
      const face = motion && !this.legacy ? this.faceFrame : [];
      for (const entry of face) {
        entry.position.copy(entry.node.position);
        entry.quaternion.copy(entry.node.quaternion);
        entry.scale.copy(entry.node.scale);
      }
      for (const entry of this.poseNodes) {
        entry.node.position.lerp(entry.position, 1 - amount);
        entry.node.quaternion.slerp(entry.quaternion, 1 - amount);
        entry.node.scale.lerp(entry.scale, 1 - amount);
      }
      for (const entry of face) {
        entry.node.position.copy(entry.position);
        entry.node.quaternion.copy(entry.quaternion);
        entry.node.scale.copy(entry.scale);
      }
    }
    // On the body as drawn, after the smoothing: halfway between two poses can dip too.
    // Dances supply their own lift above the supporting foot.
    if (pose.dance && !this.legacy && this.persona.hover === 0) this.plant(false);
    if (motion && !this.legacy) {
      if (this.plantMode !== 'none') this.plant(this.plantMode === 'body');
      else if (this.grounded) this.keepFeetDown();
    }
    if (this.stance > 0) this.aimStanceSpot();
    this.refreshColors();
    this.refreshEquipment();
  }

  private applyMotion(motion: Motion, pose: Pose): void {
    const elapsed = Math.max(0, motion.time ?? this.clock);
    let study: ConceptMotion;
    let phase: number | undefined;
    switch (motion.kind) {
      case 'ready': study = 'ready'; break;
      case 'run': study = 'run'; break;
      case 'victory': study = 'victory'; break;
      case 'attack': study = 'attack'; phase = approvedAttackPhase(motion.phase ?? elapsed / motionDuration('attack', this.subject)); break;
      case 'jump': study = 'jump'; phase = motion.phase ?? 0.24 + clamp(elapsed / 0.2, 0, 1) * 0.2; break;
      case 'fall': study = 'jump'; phase = 0.58; break;
      case 'landing': study = 'jump'; phase = 0.73 + clamp(motion.phase ?? elapsed / 0.2, 0, 1) * 0.21; break;
      case 'hit': case 'recover': study = 'hit'; phase = 0.14; break;
      case 'windup': study = 'ready'; break;
      case 'tumble': study = 'hit'; phase = 0.14; this.poseRoot.rotation.z = pose.root?.z ?? elapsed * 10; break;
      case 'ko': study = 'hit'; phase = 0.14; this.poseRoot.rotation.z = pose.root?.z ?? 1.25; break;
      case 'goodSport': study = 'ready'; break;
    }
    if (phase === undefined && motion.phase !== undefined) phase = motion.phase;
    const time = phase === undefined ? elapsed * Math.max(0, motion.speed ?? 1) : clamp(phase, 0, END_PHASE) * motionDuration(study, this.subject);
    this.concept.animate(time, study);
    if (study === 'jump') {
      const sample = sampleMotion(time, study, this.subject);
      // Physics supplies world height; retain the authored tuck, load and landing.
      if (this.style === 'vanguard') this.concept.root.position.y = 0;
      else if (this.style === 'wildform') this.body.position.y -= sample.airborne * (1.18 + (0.64 - 1.18) * sample.weight);
      else {
        const locomotion = this.concept.root.userData.motionProfile.locomotion as string;
        const lift = locomotion === 'crust-bound' ? 0.68 : locomotion === 'magnetic-glide' ? 0.78 : 1.04 - sample.weight * 0.23;
        this.body.position.y -= sample.airborne * lift * this.bodyScaleY;
      }
    }
    if (motion.kind === 'attack') this.applyAttackVariant(motion.poseId, pose, phase!);
  }

  /**
   * The motion layer's frame: the study the state calls for, at the phase the
   * state gives, then the layer on top (`motionLayer.ts`).
   */
  private applyLife(motion: Motion, pose: Pose): void {
    const kind = motion.kind;
    const time = motion.time ?? this.clock;
    const vx = motion.vx ?? 0;
    // A new hit restarts hitstun lower than the time already drawn.
    const rehit = kind === this.lifeKind && HIT_KINDS.has(kind) && time < this.lifeTime - 1e-6;
    if (kind !== this.lifeKind || rehit) {
      this.landedFromAir = (kind === 'ready' || kind === 'run') && (AIR_KINDS.has(this.lifeKind) || this.landedFromAir && this.lifeKind !== kind && time < 0.02);
      this.roseFromGetUp = kind === 'ready' && this.lifeKind === 'landing';
      if (kind === 'hit' || kind === 'tumble') {
        this.hitStart = time;
        this.hitPower = clamp01((Math.max(0, -time) - 0.08) / 0.45);
        this.hitBehind = vx > 0.5;
        this.hitLift = motion.vy ?? 0;
      } else if (kind === 'ko') {
        this.hitStart = time;
      }
      this.lifeKind = kind;
    }
    this.lifeTime = time;

    const input = this.input;
    input.kind = kind;
    input.time = time;
    input.phase = motion.phase ?? 0;
    input.speed = motion.speed ?? 1;
    input.vx = vx;
    input.vy = kind === 'hit' || kind === 'tumble' ? this.hitLift : motion.vy ?? 0;
    input.age = HIT_KINDS.has(kind) ? Math.max(0, time - this.hitStart) : Math.max(0, time);
    input.power = this.hitPower;
    input.fromBehind = this.hitBehind;
    input.landed = this.landedFromAir ? Math.max(0, time) : -1;
    input.rose = this.roseFromGetUp ? Math.max(0, time) : -1;
    input.airJump = motion.airJump === true;
    input.poseId = motion.poseId ?? '';
    input.fixed = kind !== 'attack' && motion.phase !== undefined ? motion.phase : null;

    this.restoreLayered();
    const drive = studyDrive(this.drive, input);
    const study = drive.study;
    let phase = drive.phase;
    if (study === 'attack') phase = approvedAttackPhase(phase ?? 0);
    const studyTime = phase === null ? drive.time : clamp(phase, 0, END_PHASE) * motionDuration(study, this.subject);
    input.stride = study === 'run' ? motionPhase(studyTime, motionDuration('run', this.subject)) : 0;
    // A combo owns its entire body arc. Starting from the attack study here
    // would add its lunge and shoulder twist a second time.
    const authored = !!(motion.comboId || motion.weaponMove);
    if (authored) this.concept.animate(0, 'ready');
    else this.concept.animate(studyTime, study);
    if (study === 'jump') this.groundJumpStudy(studyTime);
    if (kind === 'attack') this.applyAttackVariant(motion.poseId, pose, phase!);
    const overlay = computeOverlay(this.overlay, this.persona, input);
    if (authored) {
      overlay.boost = 1;
      overlay.lean *= .35;
      overlay.torso.yaw *= .3;
      for (const arm of overlay.arms) arm.swing = arm.bend = 0;
      for (const leg of overlay.legs) leg.lift = leg.bend = 0;
    }
    this.applyOverlay(overlay);
    if (motion.comboId) {
      // Shift the centre of mass from the back foot to the supporting side.
      // The small figures have shorter limbs for the same arena distances.
      const v = input.phase;
      const load = smooth(v / .12) * (1 - smooth((v - .12) / .16));
      const push = smooth((v - .12) / .18) * (1 - smooth((v - .55) / .36));
      const step = this.subject.id === 'titan' ? .035 : this.subject.id === 'shade' ? .07
        : motion.poseId === 'kick' || motion.poseId === 'spin' ? .20 : .14;
      this.poseRoot.position.x += step * push - .07 * load;
      // Pull the knees up with the blow. Without this the two high kicks
      // fold the fighter around the pelvis and the boot stops at chest height.
      if (motion.vertical === 'sky') {
        const lift = this.subject.id === 'ace' ? .42 : motion.poseId === 'kick' ? .34
          : this.subject.id === 'blaze' ? .28 : this.subject.id === 'comet' ? .23 : .16;
        this.poseRoot.position.y += lift * push - .06 * load;
      } else if (motion.vertical === 'dive' && motion.poseId === 'kick') {
        // Move the hips over the leading boot as the knees straighten.
        this.poseRoot.position.x += (this.subject.id === 'titan' ? .19 : .11) * push;
      }
    }
    // A swing on the ground (no climb or fall) keeps its feet down too.
    this.grounded = GROUND_KINDS.has(kind) || (kind === 'attack' && input.vy === 0);
    this.plantMode = authored && this.grounded && this.persona.hover === 0 ? 'feet'
      : kind === 'ko' ? (defeatOnFloor(this.persona) ? 'body' : 'none')
      : KNEEL_KINDS.has(kind) && this.persona.hover === 0 ? 'feet' : 'none';
  }

  /** Physics supplies the height of a jump: keep the study's tuck, load and landing, not its rise. */
  private groundJumpStudy(time: number): void {
    const sample = sampleMotion(time, 'jump', this.subject);
    if (this.style === 'vanguard') this.concept.root.position.y = 0;
    else if (this.style === 'wildform') this.body.position.y -= sample.airborne * (1.18 + (0.64 - 1.18) * sample.weight);
    else {
      const locomotion = this.concept.root.userData.motionProfile.locomotion as string;
      const lift = locomotion === 'crust-bound' ? 0.68 : locomotion === 'magnetic-glide' ? 0.78 : 1.04 - sample.weight * 0.23;
      this.body.position.y -= sample.airborne * lift * this.bodyScaleY;
    }
  }

  private applyOverlay(o: Overlay): void {
    const cal = this.calibration!;
    const j = this.joints;
    if (o.boost !== 1) for (const name of BOOSTED) this.exaggerate(j[name], o.boost);
    const yaw = this.facingTarget;
    const chest = { x: cal.torso[0] * o.torso.pitch, y: cal.torso[1] * yaw * o.torso.yaw, z: cal.torso[2] * o.torso.roll };
    if (this.legsOnTorso.length > 0 && (chest.x || chest.y || chest.z)) this.bendAtWaist(chest.x, chest.y, chest.z);
    else turn(j.torso, chest.x, chest.y, chest.z);
    let pitch = o.head.pitch;
    let roll = o.head.roll;
    if (this.faceless) {
      // Chin down to glare, back and tilted to wince, up to gape, tilted happy, down and beaten.
      const f = o.face;
      pitch += 0.22 * f.glare - 0.12 * f.wince - 0.16 * f.wide - 0.1 * f.happy + 0.28 * f.shut;
      roll += 0.2 * f.wince + 0.14 * f.happy;
    }
    turn(j.head, cal.head[0] * pitch, cal.head[1] * yaw * o.head.yaw, cal.head[2] * roll);
    for (let i = 0; i < 2; i += 1) {
      const arm = o.arms[i]!;
      if (arm.swing) (i === 0 ? j.armL : j.armR).rotateX(cal.swing[i]! * arm.swing);
      if (arm.bend) (i === 0 ? j.foreArmL : j.foreArmR).rotateX(cal.bend[i]! * arm.bend);
      const leg = o.legs[i]!;
      if (leg.lift) (i === 0 ? j.legL : j.legR).rotateX(cal.lift[i]! * leg.lift);
      if (leg.bend) (i === 0 ? j.shinL : j.shinR).rotateX(cal.knee[i]! * leg.bend);
    }
    if (o.wrist && this.wrist) this.wrist.rotateX(cal.wrist * o.wrist);
    if (o.follow) for (const f of this.followers) f.node.rotateX(f.sign * f.gain * clampAngle(o.follow));
    // The layer draws the face whole: a study's own blink or squint would come on top of it.
    const eye = Math.max(0.05, o.eye);
    for (let i = 0; i < this.eyes.length; i += 1) this.eyes[i]!.scale.y = this.eyeRest[i]! * eye;
    if (!this.faceless) this.drawFace(o.face);
    this.hipsControl.rotation.y += o.twirl;
    // Lean pivots on the feet, a spin on the middle of the body (forward = the top goes forward).
    const lean = -o.lean;
    const spin = -o.spin;
    const middle = this.height * 0.5;
    const ox = middle * Math.sin(spin);
    const oy = middle * (1 - Math.cos(spin));
    const c = Math.cos(lean), s = Math.sin(lean);
    this.poseRoot.position.set(c * ox - s * oy, s * ox + c * oy + Math.max(0, o.lift), 0);
    this.poseRoot.rotation.z = lean + spin;
    // Squash and stretch about the feet, volume kept: x along the facing, y up, z depth.
    const sy = Math.max(0.5, o.sy);
    const sx = Math.max(0.5, o.sx);
    const root = Math.sqrt(sy);
    this.poseRoot.scale.set(sx / root, sy, 1 / (sx * root));
  }

  /**
   * Some builds hang the legs from a chest that turns about the floor: turned
   * there, a bow would tip the feet onto their toes and a twist would swivel them
   * on the floor. These bend the chest about the waist instead, as every other
   * body does, and the legs stay where they stand.
   */
  private bendAtWaist(x: number, y: number, z: number): void {
    const torso = this.joints.torso;
    const bend = this.scratchTwist.setFromEuler(this.scratchEuler.set(x, y, z, 'XYZ'));
    // The chest turns by `bend` about the waist: shift it by what the turn moves the waist.
    const moved = this.scratchWaist.copy(this.waist).applyQuaternion(bend).sub(this.waist).applyQuaternion(torso.quaternion);
    torso.position.sub(moved);
    torso.quaternion.multiply(bend);
    // The legs turn back by as much about the same point.
    const back = bend.invert();
    for (const { node } of this.legsOnTorso) {
      node.quaternion.premultiply(back);
      node.position.sub(this.waist).applyQuaternion(back).add(this.waist);
    }
  }

  /**
   * The face with the parts it has: the eyes slant (inner corners down to
   * glare, up to wince), the brows rise, fall and tilt the same way, and the
   * mouth opens or widens, each from its ready pose (a study's own brow and
   * mouth moves give way to these). Sizes are the brow's own height over its eye.
   */
  private drawFace(f: Face): void {
    const slant = 0.3 * f.glare - 0.25 * f.wince;
    if (slant !== 0) {
      for (let i = 0; i < this.eyes.length; i += 1) {
        const side = this.eyeSides[i]!;
        if (side !== 0) this.eyes[i]!.rotateZ(side * slant);
      }
    }
    const raise = 0.3 * f.wide + 0.25 * f.wince + 0.2 * f.happy - 0.25 * f.glare - 0.12 * f.shut;
    const tilt = 0.35 * f.glare - 0.3 * f.wince;
    const tall = 1 + 0.9 * f.wide + 0.6 * f.wince + 0.5 * f.happy - 0.3 * f.shut - 0.15 * f.glare;
    const wide = 1 + 0.25 * f.happy - 0.15 * f.wince - 0.1 * f.wide + 0.1 * f.glare;
    for (const part of this.faceParts) {
      part.node.position.copy(part.position);
      part.node.quaternion.copy(part.quaternion);
      part.node.scale.copy(part.scale);
      if (part.kind === 'brow') {
        part.node.position.y += part.size * raise;
        if (tilt !== 0) part.node.rotateZ(part.side * tilt);
      } else {
        part.node.scale.y *= tall;
        part.node.scale.x *= wide;
      }
    }
  }

  /** Draws a joint's turn away from its ready pose `k` times as large. */
  private exaggerate(joint: THREE.Object3D, k: number): void {
    const rest = this.jointRest.get(joint);
    if (!rest) return;
    const d = this.scratchDelta.copy(rest).invert().multiply(joint.quaternion);
    if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    const sine = Math.sqrt(Math.max(0, 1 - d.w * d.w));
    if (sine < 1e-6) return;
    const half = Math.acos(Math.min(1, d.w)) * k;
    const scale = Math.sin(half) / sine;
    d.set(d.x * scale, d.y * scale, d.z * scale, Math.cos(half));
    joint.quaternion.copy(rest).multiply(d);
  }

  /**
   * Finds the parts the layer moves (trailing cloth, tails, ears, eyes, the
   * weapon wrist) and measures, at the ready pose, which way each joint turns
   * for the layer's + direction.
   */
  private prepareLayer(hand: THREE.Object3D | undefined): void {
    this.concept.root.traverse(node => {
      if (node instanceof THREE.Mesh) {
        if (node.userData.eye) this.eyes.push(node);
        return;
      }
      if (EYE.test(node.name)) this.eyes.push(node);
      const brow = BROW.test(node.name);
      if (brow || MOUTH.test(node.name)) {
        this.faceParts.push({ node, kind: brow ? 'brow' : 'mouth', side: Math.sign(node.position.x), size: 0,
          position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone() });
      }
      for (const [pattern, gain] of FOLLOWERS) if (pattern.test(node.name)) this.followers.push({ node, gain, sign: 1 });
    });
    if (hand && hand.name !== 'approved-wrist-right') this.wrist = hand;
    // An eye slants only when it is a group of shapes on one side of the face.
    for (const eye of this.eyes) {
      this.eyeSides.push(eye instanceof THREE.Mesh ? 0 : Math.sign(eye.position.x));
      this.eyeRest.push(eye.scale.y);
    }
    for (const part of this.faceParts) {
      if (part.kind !== 'brow') continue;
      // The brow's height over the eye on its side (a fifth of the head's width when it has none).
      const eye = this.eyes.find((e, i) => e.parent === part.node.parent && this.eyeSides[i] === part.side);
      part.size = eye ? Math.abs(part.node.position.y - eye.position.y) : 0.2;
    }
    this.faceless = this.eyes.length === 0 && this.faceParts.length === 0;
    for (const node of [...this.eyes, ...this.faceParts.map(part => part.node)]) {
      this.faceFrame.push({ node, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() });
    }
    this.root.updateMatrixWorld(true);
    const j = this.joints;
    const h = this.height;
    const head = j.head.getWorldPosition(new THREE.Vector3());
    const chest = j.torso.getWorldPosition(new THREE.Vector3());
    const front = head.clone().addScaledVector(X, 0.3 * h);
    const top = head.clone().addScaledVector(Y, 0.3 * h);
    const chestFront = chest.clone().addScaledVector(X, 0.3 * h);
    const lift = new THREE.Vector3(1, 1, 0).normalize();
    const back = new THREE.Vector3(-1, 0, 0);
    const down = new THREE.Vector3(0, -1, 0);
    this.calibration = {
      torso: [turnSign(j.torso, X, head, X), turnSign(j.torso, Y, chestFront, Z), turnSign(j.torso, Z, top, Z)],
      head: [turnSign(j.head, X, front, down), turnSign(j.head, Y, front, Z), turnSign(j.head, Z, top, Z)],
      swing: [turnSign(j.armL, X, centroid(j.armL), X), turnSign(j.armR, X, centroid(j.armR), X)],
      bend: [turnSign(j.foreArmL, X, centroid(j.foreArmL), lift), turnSign(j.foreArmR, X, centroid(j.foreArmR), lift)],
      lift: [turnSign(j.legL, X, centroid(j.legL), X), turnSign(j.legR, X, centroid(j.legR), X)],
      knee: [turnSign(j.shinL, X, centroid(j.shinL), back), turnSign(j.shinR, X, centroid(j.shinR), back)],
      wrist: this.wrist ? turnSign(this.wrist, X, this.wrist.getWorldPosition(new THREE.Vector3()).addScaledVector(down, 0.3 * h), back) : 1,
    };
    for (const f of this.followers) f.sign = turnSign(f.node, X, centroid(f.node), back);
    // A study leaves alone what it does not animate (a placeholder head, a tail
    // tip, an eye), so the layer's turns would pile up frame on frame.
    const nodes = new Set<THREE.Object3D>();
    for (const name of JOINTS) if (name !== 'root' && name !== 'hips') nodes.add(j[name]);
    for (const f of this.followers) nodes.add(f.node);
    for (const eye of this.eyes) nodes.add(eye);
    if (this.wrist) nodes.add(this.wrist);
    for (const node of nodes) this.layered.push({ node, quaternion: node.quaternion.clone(), scaleY: node.scale.y });
    // What stands on the floor at rest: rigid parts whose box reaches the bottom eighth.
    const skip = new Set<THREE.Object3D>();
    this.weaponSocket.traverse(node => skip.add(node));
    for (const node of this.intrinsicEquipment) node.traverse(child => skip.add(child));
    this.concept.root.traverse(node => {
      if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh || skip.has(node) || !node.visible) return;
      node.geometry.computeBoundingBox();
      const box = node.geometry.boundingBox!;
      if (box.clone().applyMatrix4(node.matrixWorld).min.y > h * 0.12) return;
      const corners: THREE.Vector3[] = [];
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
      this.grounders.push({ mesh: node, corners });
    });
    // What the stance turns about: the standing parts that hang from the legs (not a wing tip or a tail on the floor).
    const legs = [j.legL, j.legR, j.shinL, j.shinR];
    if (this.legged) {
      this.legsOnTorso = [j.legL, j.legR]
        .filter(leg => leg.parent === j.torso)
        .map(node => ({ node, position: node.position.clone() }));
      for (const leg of this.legsOnTorso) this.waist.addScaledVector(leg.position, 1 / this.legsOnTorso.length);
    }
    const onLegs = (node: THREE.Object3D) => {
      for (let at: THREE.Object3D | null = node; at; at = at.parent) if (legs.includes(at)) return true;
      return false;
    };
    const feet = this.grounders.filter(part => onLegs(part.mesh));
    // The stance turns about the soles: each foot's four lowest corners at rest. A
    // lean rocks the body about the floor, so the soles stay put while the tops of
    // the feet swing with it; counting the tops would move the turn's middle with
    // every breath, and at a steady turn that move is a slide of the whole body.
    this.feet = (feet.length > 0 ? feet : this.grounders).map(({ mesh, corners }) => ({
      mesh,
      corners: corners
        .map(corner => ({ corner, y: corner.clone().applyMatrix4(mesh.matrixWorld).y }))
        .sort((a, b) => a.y - b.y)
        .slice(0, 4)
        .map(({ corner }) => corner),
    }));
    this.groundChain = this.chainTo(this.grounders.map(part => part.mesh));
  }

  /**
   * Leans, squashes and the studies' own landing bends can push a foot through
   * the floor: lift the body by exactly the depth of the lowest standing part.
   */
  private keepFeetDown(): void {
    if (this.grounders.length === 0) return;
    const low = this.groundLow();
    if (low < 0) this.poseRoot.position.y -= low;
  }

  /**
   * Rests the body on the floor both ways: lowest standing part (or, for a
   * beaten body, lowest part of all) exactly on it, so bent knees and a body
   * lying down sit on the floor instead of floating over it.
   */
  private plant(wholeBody: boolean): void {
    const parts = wholeBody ? this.bodyParts() : this.grounders;
    if (parts.length === 0) return;
    const low = wholeBody ? this.lowestPoint(parts) : this.groundLow();
    if (Number.isFinite(low)) this.poseRoot.position.y -= low;
  }

  /** The nodes from the pose root down to `parts`, parents first, each once. */
  private chainTo(parts: readonly THREE.Object3D[]): THREE.Object3D[] {
    const order: THREE.Object3D[] = [];
    const seen = new Set<THREE.Object3D>();
    for (const part of parts) {
      const path: THREE.Object3D[] = [];
      let at: THREE.Object3D | null = part;
      for (; at && !seen.has(at); at = at.parent) {
        path.push(at);
        if (at === this.poseRoot) break;
      }
      // A part not under the pose root is never posed: leave it out.
      if (!at) continue;
      for (let i = path.length - 1; i >= 0; i -= 1) {
        const node = path[i]!;
        seen.add(node);
        order.push(node);
        if (!this.inStance.has(node)) this.inStance.set(node, new THREE.Matrix4());
      }
    }
    return order;
  }

  /** Works out each node of `chain` in the stance node's frame, as posed now. */
  private frameChain(chain: readonly THREE.Object3D[]): void {
    for (const node of chain) {
      if (node.matrixAutoUpdate) node.updateMatrix();
      const frame = this.inStance.get(node)!;
      if (node === this.poseRoot) frame.copy(node.matrix);
      else frame.multiplyMatrices(this.inStance.get(node.parent!)!, node.matrix);
    }
  }

  /** The standing parts in the stance frame, worked out once a pose (a lift of the whole body after it changes only heights, all alike). */
  private frameGround(): void {
    if (this.groundFresh) return;
    this.frameChain(this.groundChain);
    this.groundFresh = true;
  }

  /** The height of the lowest corner of the standing parts over the floor. */
  private groundLow(): number {
    this.frameGround();
    let low = Infinity;
    for (const { mesh, corners } of this.grounders) {
      if (!mesh.visible) continue;
      const e = this.inStance.get(mesh)!.elements;
      for (const c of corners) {
        const y = e[1]! * c.x + e[5]! * c.y + e[9]! * c.z + e[13]!;
        if (y < low) low = y;
      }
    }
    return low;
  }

  /** The height of the lowest corner of `parts` over the floor. */
  private lowestPoint(parts: readonly { mesh: THREE.Object3D; corners: THREE.Vector3[] }[]): number {
    // The stance node only turns about the vertical, so heights in its frame are heights over the floor.
    this.stanceNode.updateWorldMatrix(true, false);
    const toStance = this.scratchInverse.copy(this.stanceNode.matrixWorld).invert();
    let low = Infinity;
    for (const { mesh, corners } of parts) {
      if (!mesh.visible) continue;
      mesh.updateWorldMatrix(true, false);
      for (const corner of corners) {
        const y = this.scratchPoint.copy(corner).applyMatrix4(mesh.matrixWorld).applyMatrix4(toStance).y;
        if (y < low) low = y;
      }
    }
    return low;
  }

  /**
   * Where the body turns about this frame, as posed: the footprint of a body
   * on legs (in the air too, so it lands with its feet where it turns), the
   * middle of a body without. Both move smoothly with the pose: the body never jumps.
   */
  private aimStanceSpot(): void {
    if (this.legged && this.feet.length > 0) this.findFootprint();
    else if (this.legged) {
      // The old studies (the Lab's before column) have no layer to know their feet by: they turn about the hips.
      this.stanceNode.updateWorldMatrix(true, false);
      const toStance = this.stanceInverse.copy(this.stanceNode.matrixWorld).invert();
      this.hipsControl.updateWorldMatrix(true, false);
      this.stanceCentre.setFromMatrixPosition(this.hipsControl.matrixWorld).applyMatrix4(toStance);
    } else this.findMiddle();
  }

  /** The middle of a footless body as posed, in the unturned body's frame: its parts' middles, weighted by their surface. */
  private findMiddle(): void {
    // The standing parts' frames may be from before this pose's lift: a lift moves
    // everything up alike, and only the middle's place across the floor is used.
    this.frameGround();
    this.frameChain(this.massChain);
    let x = 0, z = 0, total = 0;
    const point = this.scratchPoint;
    for (let i = 0; i < this.massParts.length; i += 1) {
      const { mesh, centre, area } = this.massParts[i]!;
      if (!mesh.visible) continue;
      const { frame, own } = this.massFrames[i]!;
      if (own) point.copy(centre).multiply(mesh.scale).applyQuaternion(mesh.quaternion).add(mesh.position);
      else point.copy(centre);
      const e = frame.elements;
      x += area * (e[0]! * point.x + e[4]! * point.y + e[8]! * point.z + e[12]!);
      z += area * (e[2]! * point.x + e[6]! * point.y + e[10]! * point.z + e[14]!);
      total += area;
    }
    if (total > 0) this.stanceCentre.set(x / total, 0, z / total);
  }

  /**
   * Where the feet stand, in the unturned body's frame: the middle of each sole,
   * each counted by how near the floor that sole is, so a foot lifted in a step or
   * a windup lets go of the spot bit by bit and the body comes to turn over the foot
   * it stands on. A sole counts whole whichever end of it touches, so a body rocking
   * on its toes or heels, or from foot to foot, does not move the spot: at a steady
   * turn any move of it is a slide of the whole body (the turn of it times the move).
   */
  private findFootprint(): void {
    this.frameGround();
    const soles = this.scratchCorners;
    let count = 0;
    let low = Infinity;
    for (const { mesh, corners } of this.feet) {
      if (!mesh.visible) continue;
      const e = this.inStance.get(mesh)!.elements;
      let x = 0, z = 0, bottom = Infinity;
      for (const c of corners) {
        x += e[0]! * c.x + e[4]! * c.y + e[8]! * c.z + e[12]!;
        z += e[2]! * c.x + e[6]! * c.y + e[10]! * c.z + e[14]!;
        bottom = Math.min(bottom, e[1]! * c.x + e[5]! * c.y + e[9]! * c.z + e[13]!);
      }
      if (soles.length < (count + 1) * 3) soles.push(0, 0, 0);
      soles[count * 3] = x / corners.length; soles[count * 3 + 1] = bottom; soles[count * 3 + 2] = z / corners.length;
      low = Math.min(low, bottom);
      count += 1;
    }
    let x = 0, z = 0, total = 0;
    for (let i = 0; i < count; i += 1) {
      const weight = soleWeight(soles[i * 3 + 1]! - low, this.height);
      x += soles[i * 3]! * weight; z += soles[i * 3 + 2]! * weight; total += weight;
    }
    if (total > 0) this.stanceCentre.set(x / total, 0, z / total);
  }

  /** The box corners of every rigid part of the body (made once, when a defeat is first drawn). */
  private bodyParts(): { mesh: THREE.Object3D; corners: THREE.Vector3[] }[] {
    if (this.bodyCorners) return this.bodyCorners;
    const parts: { mesh: THREE.Object3D; corners: THREE.Vector3[] }[] = [];
    this.concept.root.traverse(node => {
      if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh) return;
      if (node.userData.outlineHull || node.userData.outlineEdge) return;
      node.geometry.computeBoundingBox();
      const box = node.geometry.boundingBox!;
      const corners: THREE.Vector3[] = [];
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
      parts.push({ mesh: node, corners });
    });
    this.bodyCorners = parts;
    return parts;
  }

  private restoreLayered(): void {
    for (const entry of this.layered) {
      entry.node.quaternion.copy(entry.quaternion);
      entry.node.scale.y = entry.scaleY;
    }
    for (const leg of this.legsOnTorso) leg.node.position.copy(leg.position);
    for (const part of this.faceParts) {
      part.node.position.copy(part.position);
      part.node.quaternion.copy(part.quaternion);
      part.node.scale.copy(part.scale);
    }
  }

  private applyAttackVariant(poseId: string | undefined, pose: Pose, phase: number): void {
    if (!poseId) return;
    if (this.subject.family === 'boss') {
      this.applyBossAttack(poseId, phase);
      return;
    }
    if (this.subject.family !== 'fighter') return;
    if (pose.motion?.comboId || pose.motion?.weaponMove) {
      // Preserve each sculpture's face and secondary animation. The authored
      // limbs and waist replace the study's repeated attack, before the overlay.
      for (const name of ['armL','armR','foreArmL','foreArmR','legL','legR','shinL','shinR','head'] as const) {
        const joint = this.joints[name];
        nativeRotation(pose[name], this.scratchQuaternion, this.scratchEuler);
        joint.quaternion.copy(this.jointRest.get(joint)!).multiply(this.scratchQuaternion);
      }
      // Bring the striking shoulder around the ribcage. Carry the smaller
      // figures' gloves past the silhouette of their oversized heads.
      const v = pose.motion.phase ?? 0;
      const drive = ease((v - .10) / .18) * (1 - ease((v - .58) / .26));
      const lead = poseId === 'jab1' ? -1 : poseId === 'jab2' ? 1 : 0;
      if (pose.motion.comboId && !this.legacy && poseId !== 'kick' && poseId !== 'spin') {
        const reach = drive * (this.subject.id === 'titan' ? .10 : this.style === 'wildform' ? .37 : .29);
        if (lead <= 0) this.joints.armR.scale.y *= 1 + reach;
        if (lead >= 0) this.joints.armL.scale.y *= 1 + reach;
      }
      const pitch = -(pose.torso?.z ?? 0);
      const yaw = (pose.torso?.y ?? 0) + lead * .33 * drive;
      this.joints.head.rotateY(-lead * .27 * drive);
      if (this.legsOnTorso.length) this.bendAtWaist(pitch, yaw, 0);
      else turn(this.joints.torso, pitch, yaw, 0);
      this.hipsControl.rotation.x = -(pose.hips?.z ?? 0);
      this.hipsControl.rotation.y = pose.hips?.y ?? 0;
      return;
    }
    // Keep the approved full-body study and distinguish gameplay's attack chains.
    const profile = motionProfile(this.subject);
    const sample = sampleMotion(phase * motionDuration('attack', this.subject), 'attack', this.subject);
    if (poseId === 'jab2') {
      const left = this.joints.armL, right = this.joints.armR;
      this.scratchEuler.copy(left.rotation);
      left.rotation.set(right.rotation.x, -right.rotation.y, -right.rotation.z);
      right.rotation.set(this.scratchEuler.x, -this.scratchEuler.y, -this.scratchEuler.z);
      const elbow = this.joints.foreArmL.rotation.x;
      this.joints.foreArmL.rotation.x = this.joints.foreArmR.rotation.x;
      this.joints.foreArmR.rotation.x = elbow;
      return;
    }
    if (poseId === 'spin') {
      const turn = pose.hips?.z ?? phase * Math.PI * 2;
      this.hipsControl.rotation.x = -turn;
      // Fold the carrying arm in on the way over, then open it out on landing.
      if (this.weaponSocket.visible && this.weaponSocket.children.length) {
        const tuck = (1 - Math.cos(turn)) * 0.5;
        this.joints.armR.rotateX(0.56 * tuck);
        this.joints.foreArmR.rotateX(0.32 * tuck);
      }
    }
    if (poseId === 'uppercut') {
      this.joints.armR.rotation.x -= sample.strike * 0.85;
      this.joints.foreArmR.rotation.x -= sample.strike * 0.45;
    }
    const weaponPose = ['shoot', 'slash', 'cast', 'throw', 'poke', 'lunge'].includes(poseId);
    const alternateHeavy = poseId === 'slam' && profile.attack !== 'slam';
    if (weaponPose || alternateHeavy) {
      for (const name of ['armL', 'armR', 'foreArmL', 'foreArmR'] as const) {
        const value = pose[name];
        if (!value) continue;
        const joint = this.joints[name];
        let angles = value;
        if (alternateHeavy && !this.legacy && (name === 'armL' || name === 'armR') && (value.z ?? 0) < SLAM_FLOOR) {
          // On these rigs the slam's keys carry the arms on past the ground and
          // round behind the back for the whole hit. Stop the chop on the ground in front.
          this.scratchAngles.x = value.x ?? 0;
          this.scratchAngles.y = value.y ?? 0;
          // Held through the hit, let go over the recovery so the arms end where the keys do.
          const visual = pose.motion?.phase ?? 0;
          const hold = visual < 0.65 ? 1 : 1 - ease((visual - 0.65) / 0.35);
          const z = value.z ?? 0;
          this.scratchAngles.z = z + (SLAM_FLOOR + (z - SLAM_FLOOR) * 0.12 - z) * hold;
          angles = this.scratchAngles;
        }
        nativeRotation(angles, this.scratchQuaternion, this.scratchEuler);
        joint.quaternion.copy(this.jointRest.get(joint)!).multiply(this.scratchQuaternion);
      }
    }
    if (poseId === 'kick' || poseId === 'spin') {
      for (const name of ['legL', 'legR', 'shinL', 'shinR'] as const) {
        if (!pose[name]) continue;
        const joint = this.joints[name];
        nativeRotation(pose[name], this.scratchQuaternion, this.scratchEuler);
        joint.quaternion.copy(this.jointRest.get(joint)!).multiply(this.scratchQuaternion);
      }
    }
  }

  private nativeJoint(name: JointName, x = 0, y = 0, z = 0): void {
    const joint = this.joints[name];
    this.scratchEuler.setFromQuaternion(this.jointRest.get(joint)!, joint.rotation.order);
    this.scratchEuler.x += x;
    this.scratchEuler.y += y;
    this.scratchEuler.z += z;
    joint.rotation.copy(this.scratchEuler);
  }

  private applyBossAttack(poseId: string, phase: number): void {
    const { windup: load, strike: hit, recover } = sampleMotion(phase * motionDuration('attack', this.subject), 'attack', this.subject);
    if (this.subject.id === 'giantEagle') {
      // Raptor wings extend along native X. Z opens the fan; Y sweeps it back.
      for (const [arm, leg, ankle, side] of [['armL', 'legL', 'shinL', -1], ['armR', 'legR', 'shinR', 1]] as const) {
        if (poseId === 'cast') this.nativeJoint(arm, -0.18 * load - 0.05 * hit, -side * hit * 0.25, side * (load * 0.55 + hit * 1.05));
        else if (poseId === 'shoot') this.nativeJoint(arm, hit * 0.12, -side * hit * 0.18, side * (load * 0.42 - hit * 0.35));
        else if (poseId === 'swoop') {
          this.nativeJoint(arm, -hit * 0.12, side * (load * 0.18 + hit * 0.25), -side * (load * 0.12 + hit * 0.28));
          this.nativeJoint(leg, load * 0.3 + hit * 0.8);
          this.nativeJoint(ankle, hit * 0.45);
        }
      }
      if (poseId === 'cast') {
        this.nativeJoint('torso', -load * 0.08 - hit * 0.12);
        this.nativeJoint('head', -load * 0.18 - hit * 0.12);
      } else if (poseId === 'shoot') {
        this.nativeJoint('torso', -load * 0.05 + hit * 0.12);
        this.nativeJoint('head', -load * 0.1 + hit * 0.15);
      } else if (poseId === 'swoop') {
        this.nativeJoint('torso', load * 0.2 + hit * 0.83);
        this.nativeJoint('head', -load * 0.05 - hit * 0.22);
      }
      return;
    }
    if (poseId === 'slash' && this.subject.id === 'skeletonKing') {
      this.nativeJoint('armR', -load * 1.75 - hit * 1.1 - recover * 0.16, load * 0.65 - hit * 0.75, load * 0.15 + hit * 0.2);
      this.nativeJoint('foreArmR', -load * 0.6 - hit * 0.12);
      this.nativeJoint('armL', -load * 0.35 - hit * 0.55, hit * 0.2, -hit * 0.13);
      this.nativeJoint('foreArmL', -load * 0.6 - hit * 0.42);
      this.nativeJoint('torso', load * 0.04 + hit * 0.12, -load * 0.45 + hit * 0.6);
    } else if (poseId === 'cast' && this.subject.id === 'lavaGolem') {
      for (const [arm, elbow, side] of [['armL', 'foreArmL', -1], ['armR', 'foreArmR', 1]] as const) {
        this.nativeJoint(arm, -load * 0.82 - hit * 1.15, side * hit * 0.12, side * (load * 0.28 + hit * 0.64));
        this.nativeJoint(elbow, -load * 0.85 - hit * 0.2);
      }
      this.nativeJoint('torso', -load * 0.08 + hit * 0.05);
      this.nativeJoint('head', -hit * 0.12);
    } else if (poseId === 'lunge' && this.subject.id === 'lavaGolem') {
      for (const [arm, elbow, side] of [['armL', 'foreArmL', -1], ['armR', 'foreArmR', 1]] as const) {
        this.nativeJoint(arm, -load * 0.35 - hit * 1.2, -side * hit * 0.13, side * (load * 0.18 + hit * 0.24));
        this.nativeJoint(elbow, -load * 0.6 - hit * 0.12);
      }
      this.nativeJoint('torso', load * 0.22 + hit * 0.65);
      this.nativeJoint('head', -load * 0.1 - hit * 0.3);
    } else if (poseId === 'shoot' && this.subject.id === 'giantGhost') {
      this.nativeJoint('armR', -load * 0.65 - hit * 1.05, -load * 0.15 + hit * 0.22, hit * 0.12);
      this.nativeJoint('foreArmR', -load * 0.7 - hit * 0.12);
      this.nativeJoint('armL', -load * 0.2 - hit * 0.35, -hit * 0.12, -load * 0.16 - hit * 0.3);
      this.nativeJoint('foreArmL', -load * 0.45 - hit * 0.55);
      this.nativeJoint('torso', -load * 0.1 + hit * 0.08, load * 0.18 - hit * 0.25);
      this.nativeJoint('head', -hit * 0.1, hit * 0.15);
    }
  }

  setFacing(facing: 1 | -1): void { this.facingTarget = facing; }

  /** Turns the body toward the camera as the fight draws it: its kind's `STANCE_TURN`. */
  useFightStance(): void {
    if (this.fightStance) return;
    this.fightStance = true;
    this.setStance(stanceTurn(this.subject.family, this.subject.id));
  }

  /** How far the body turns toward the camera (radians; 0 draws it side-on). The Character Lab switches it. */
  get stanceAngle(): number { return this.stance; }

  /** How far the body turns toward the camera (radians; 0 draws it side-on). */
  setStance(radians: number): void {
    const next = Math.max(0, radians);
    // A body facing left sits at -pi when turned and at +pi side-on: the same way round, so no spin.
    if ((next > 0) !== (this.stance > 0) && Math.abs(this.facingAngle) > HALF_PI) this.facingAngle = -this.facingAngle;
    this.stance = next;
  }

  /**
   * How far the drawn body is turned from side-on toward the camera this
   * frame, in radians (0 side-on, up to the stance's turn; a turn-around
   * passes through facing the camera, about pi / 2).
   */
  get drawnTurn(): number {
    const side = this.facingAngle > -HALF_PI && this.facingAngle < HALF_PI ? 0 : this.facingAngle < 0 ? -Math.PI : Math.PI;
    return Math.abs(this.drawnYaw - side);
  }

  /**
   * Where the face is in the world as drawn now, for a camera to look at: the
   * middle of the eyes, brows and mouth the layer moves, or of the head for a body
   * with none, or a little over the middle of the body for one with no head either.
   */
  facePoint(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    const box = this.scratchBox.makeEmpty();
    const face = this.faceFrame.length > 0 ? this.faceFrame.map(entry => entry.node) : [this.joints.head];
    for (const node of face) box.expandByObject(node);
    if (!box.isEmpty() && box.getSize(out).y > this.height * 0.02) return box.getCenter(out);
    box.makeEmpty().expandByObject(this.poseRoot);
    box.getCenter(out);
    out.y = box.min.y + (box.max.y - box.min.y) * 0.68;
    return out;
  }

  /**
   * Turns the drawn body by `turn` about the middle of what it stands on (the
   * footprint of a body on legs, the middle of one without), so that spot
   * stays exactly where it is side-on: the feet do not slide. The ground
   * shadow, a child of the root, never turns.
   */
  private turnStance(turn: number): void {
    // Exactly 0 side-on (never -0), so a side-on body is drawn bit for bit as before the turn.
    this.stanceNode.rotation.y = turn || 0;
    if (turn === 0) {
      this.stanceNode.position.set(0, 0, 0);
      return;
    }
    // Rotation about +Y takes (x, z) to (c x + s z, -s x + c z): move the spot back onto itself.
    const c = Math.cos(turn), s = Math.sin(turn);
    const { x, z } = this.stanceCentre;
    this.stanceNode.position.set(x - (c * x + s * z), 0, z - (-s * x + c * z));
  }

  /** What share of the stance turn this pose asks for (a swing turns side-on to strike). */
  private aimTurn(motion: Pose['motion']): void {
    const kind = motion?.kind;
    if (this.sideOnFighter() && kind !== 'victory' && kind !== 'goodSport') {
      // A fighter fights side-on: it turns toward the camera only standing still on the
      // ground, easing in after a moment, and is side-on again on the frame it acts.
      if (motion?.sideOn) this.sideOnAt = this.clock;
      this.turnCap = kind === 'ready' ? 1 : 0;
      this.turnGoal = kind === 'ready' && (motion!.time ?? 0) >= STILL_TURN_AFTER && this.clock - this.sideOnAt >= STILL_TURN_AFTER ? 1 : 0;
      // Acting drops the turn outright, so standing still again eases in from side-on.
      if (this.turnCap === 0) this.turnShare = 0;
      return;
    }
    if (kind === 'attack') {
      this.turnCap = swingTurnShare(motion!.phase ?? 0, motion!.poseId === 'slash' ? 0 : TURN_IN);
      this.turnGoal = this.turnCap;
    } else if (kind === 'windup') {
      // A telegraph squares halfway up to its target: the glare still shows, and the swing
      // that follows from the coil finishes the turn without a jump.
      this.turnCap = 1;
      this.turnGoal = 0.5;
    } else {
      this.turnCap = 1;
      this.turnGoal = 1;
    }
  }

  /** A fighter in a fight: side-on but when it stands still, and it turns around at once. */
  private sideOnFighter(): boolean {
    return this.fightStance && this.subject.family === 'fighter';
  }

  setShadow(groundLocalY: number | null, airborneT: number): void {
    this.shadow.visible = groundLocalY !== null;
    if (groundLocalY === null) return;
    this.shadowAirborne = clamp(airborneT, 0, 1);
    this.shadow.position.y = groundLocalY + 0.025;
    const size = this.height * 0.23 * (1 - this.shadowAirborne * 0.45);
    this.shadow.scale.set(size, size * 0.68, 1);
    this.shadow.material.opacity = 0.28 * (1 - this.shadowAirborne * 0.6) * this.ghostAlpha;
  }

  /** `most`: the most of the colour the body ever takes (a boss's wind-up is a light wash, never a cut-out). */
  flashColor(color: number, seconds: number, most = 1): void {
    const strength = this.flashGate.admit();
    if (strength <= 0) return;
    this.flash.setHex(color, THREE.SRGBColorSpace);
    this.flashStrength = strength * Math.min(1, Math.max(0, most));
    this.flashTimer = Math.max(0, seconds);
    this.flashDuration = Math.max(0.0001, seconds);
    this.flashHold = 0;
    this.refreshColors();
  }

  /**
   * A warning (an enemy winding up): a light tint of `color` at full strength whatever flashed just before
   * it, fading over `seconds`. It never asks the flash cap, which still holds every hit flash.
   */
  warnColor(color: number, seconds: number): void {
    warningTint(this.flash, color);
    this.flashStrength = warningStrength();
    this.flashTimer = Math.max(0, seconds);
    this.flashDuration = Math.max(0.0001, seconds);
    this.flashHold = 0;
    this.refreshColors();
  }

  holdFlash(seconds: number): void {
    // Only a flash still at full: one the flash cap turned away leaves nothing to hold.
    if (this.flashTimer > 0 && this.flashTimer >= this.flashDuration) this.flashHold = Math.max(0, seconds);
  }

  setGhostOpacity(alpha: number): void {
    this.ghostAlpha = clamp(alpha, 0, 1);
    for (const entry of this.surfaces) {
      const transparent = entry.transparent || this.ghostAlpha < 1;
      if (transparent !== entry.material.transparent) {
        entry.material.transparent = transparent;
        entry.material.needsUpdate = true;
      }
      entry.material.opacity = entry.opacity * this.ghostAlpha;
      entry.material.depthWrite = entry.depthWrite && this.ghostAlpha >= 0.95;
    }
    this.shadow.material.opacity = 0.28 * (1 - this.shadowAirborne * 0.6) * this.ghostAlpha;
  }

  setAngry(on: boolean): void {
    this.angry = on;
    this.root.userData.angry = on;
    this.refreshColors();
  }

  update(dt: number): void {
    if (this.disposed) return;
    const step = Math.max(0, dt);
    this.clock += step;
    // Turned, a turn-around goes round through the camera's side (0 to -pi); side-on, it keeps the old way round.
    // A fighter in a fight turns around on the frame it is told to, as in the live game.
    const facing = this.facingTarget === 1 ? 0 : this.stance > 0 ? -Math.PI : Math.PI;
    this.facingAngle = this.sideOnFighter() ? facing : damp(this.facingAngle, facing, 28, step);
    this.turnShare = damp(this.turnShare, this.turnGoal, TURN_RATE, step);
    const share = Math.min(this.turnShare, this.turnCap);
    // Toward the camera (+z) from either side: -turn facing right, +turn facing left, none mid turn-around.
    this.drawnYaw = this.facingAngle - this.stance * share * Math.cos(this.facingAngle);
    this.root.rotation.y = this.facingAngle;
    this.turnStance(this.drawnYaw - this.facingAngle);
    // The hold spends the step first; what is left of it starts the fade.
    const held = Math.min(this.flashHold, step);
    this.flashHold -= held;
    this.flashTimer = Math.max(0, this.flashTimer - (step - held));
    this.refreshColors();
    this.refreshEquipment();
  }

  private refreshEquipment(): void {
    const equipped = this.sideOnFighter() || this.weaponSocket.children.length > 0;
    for (const prop of this.intrinsicEquipment) prop.visible = !equipped;
  }

  private refreshColors(): void {
    for (const entry of this.surfaces) {
      this.scratchColor.copy(entry.color);
      if (this.angry) this.scratchColor.lerp(ANGRY, 0.26);
      entry.material.color.copy(this.scratchColor);
      if (this.flashTimer > 0) entry.material.color.lerp(this.flash, (this.flashTimer / this.flashDuration) * this.flashStrength);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // Equipment and temporary overrides are owned and disposed by their callers.
    this.weaponSocket.clear();
    this.weaponSocket.removeFromParent();
    this.concept.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.root.removeFromParent();
    this.root.clear();
  }
}

function turn(joint: THREE.Object3D, x: number, y: number, z: number): void {
  if (x) joint.rotateX(x);
  if (y) joint.rotateY(y);
  if (z) joint.rotateZ(z);
}

/** Follow angles stay within a quarter turn either way, so cloth never folds through the body. */
function clampAngle(value: number): number {
  return Math.max(-HALF_PI * 0.5, Math.min(HALF_PI * 0.5, value));
}

/** The middle of the meshes under `node`, in world space. */
function centroid(node: THREE.Object3D): THREE.Vector3 {
  const sum = new THREE.Vector3();
  const p = new THREE.Vector3();
  let count = 0;
  node.traverse(child => {
    if (child === node || !(child instanceof THREE.Mesh)) return;
    sum.add(child.getWorldPosition(p));
    count += 1;
  });
  if (count === 0) {
    // A bare joint: one step down its own -Y (limbs hang from their joints).
    return node.localToWorld(new THREE.Vector3(0, -0.3, 0));
  }
  return sum.divideScalar(count);
}

/**
 * 1 if turning `joint` a little about its own `axis` moves `probe` along
 * `want` (all in world space at the rig's ready pose), else -1.
 */
function turnSign(joint: THREE.Object3D, axis: THREE.Vector3, probe: THREE.Vector3, want: THREE.Vector3): number {
  const q = joint.getWorldQuaternion(new THREE.Quaternion());
  const worldAxis = axis.clone().applyQuaternion(q);
  const arm = probe.clone().sub(joint.getWorldPosition(new THREE.Vector3()));
  const moved = worldAxis.cross(arm).dot(want);
  return moved < 0 ? -1 : 1;
}

// Set once before the first portrait or fighter is built. Other entry points
// (especially the Lab's original column) never install an override.
let reviewLook: ((id: string) => LabLook) | undefined;
export function setPlaytestLook(resolve: ((id: string) => LabLook) | undefined): void {
  reviewLook = resolve;
}

export function buildApprovedRig(subject: ConceptSubject, height: number, options: ApprovedRigOptions = {}): ApprovedRig {
  if (reviewLook && !options.look) options = { ...options, look: reviewLook(subject.id) };
  const rig = new ApprovedRig(subject, height, options);
  dressCharacter(rig.root, subject.family);
  if (options.look?.inkScale !== undefined) setInkScale(rig.root, options.look.inkScale);
  return rig;
}

interface FacePart {
  node: THREE.Object3D;
  kind: 'brow' | 'mouth';
  /** -1 or 1 across the face; 0 in its middle. */
  side: number;
  /** How far the brow moves for a whole expression. */
  size: number;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
}

interface MassPart { mesh: THREE.Mesh; centre: THREE.Vector3; area: number }

/**
 * The rigid parts of a model, each with the middle of its surface (its own
 * frame) and its area: together they place the middle of the body's surface
 * exactly as it moves, for one point a part each frame.
 */
function surfaceParts(model: THREE.Object3D, key: string): MassPart[] {
  const meshes: THREE.Mesh[] = [];
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh || !node.visible) return;
    if (node.userData.outlineHull || node.userData.outlineEdge || !node.geometry.getAttribute('position')) return;
    meshes.push(node);
  });
  // Every copy of a body is built the same: measure its surface once, not at every spawn.
  let measured = SURFACES.get(key);
  if (!measured || measured.length !== meshes.length) {
    measured = meshes.map(surfaceOf);
    SURFACES.set(key, measured);
  }
  const parts: MassPart[] = [];
  meshes.forEach((mesh, i) => {
    const { centre, area } = measured![i]!;
    // Weighted by the surface as built (scale included), so a big shell outweighs a small eye.
    const scale = mesh.getWorldScale(new THREE.Vector3());
    if (area > 0) parts.push({ mesh, centre, area: area * Math.abs(scale.x * scale.y + scale.y * scale.z + scale.z * scale.x) / 3 });
  });
  return parts;
}

/** The middle of a mesh's surface in its own frame, each triangle weighted by its area, and that area. */
function surfaceOf(node: THREE.Mesh): { centre: THREE.Vector3; area: number } {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  const position = node.geometry.getAttribute('position');
  const index = node.geometry.getIndex();
  const centre = new THREE.Vector3();
  let area = 0;
  const triangles = (index ? index.count : position.count) / 3;
  for (let t = 0; t < triangles; t += 1) {
    a.fromBufferAttribute(position, index ? index.getX(t * 3) : t * 3);
    b.fromBufferAttribute(position, index ? index.getX(t * 3 + 1) : t * 3 + 1);
    c.fromBufferAttribute(position, index ? index.getX(t * 3 + 2) : t * 3 + 2);
    const piece = ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
    centre.x += piece * (a.x + b.x + c.x) / 3;
    centre.y += piece * (a.y + b.y + c.y) / 3;
    centre.z += piece * (a.z + b.z + c.z) / 3;
    area += piece;
  }
  return { centre: area > 0 ? centre.multiplyScalar(1 / area) : centre, area };
}

/** Each footless body's measured surface, part by part, by style and subject. */
const SURFACES = new Map<string, { centre: THREE.Vector3; area: number }[]>();
