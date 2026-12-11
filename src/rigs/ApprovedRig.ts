import * as THREE from 'three';
import { clamp, damp } from '../core/math';
import { dressCharacter } from '../render/dress';
import { excludeFromLuminanceBloom } from '../render/presentation';
import { buildVanguard } from '../mockup/styles/vanguard';
import { buildWildform } from '../mockup/styles/wildform';
import { buildRelic } from '../mockup/styles/relic';
import { motionDuration, motionPhase, motionProfile, sampleMotion } from '../mockup/styles/motion';
import type { ConceptMotion, ConceptRig, ConceptStyle, ConceptSubject } from '../mockup/styles/types';
import type { Rig } from './FighterRig';
import type { JointName, JointRotation, Pose } from './poses';
import { approvedStyleFor } from './approvedStyles';
import { FlashGate } from '../render/fx/flashGate';
import {
  clamp01, computeOverlay, defeatOnFloor, ease, emptyInput, emptyOverlay, personaFor, studyDrive,
  type MotionInput, type Overlay, type Persona, type StudyDrive,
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
  /** 1 for a full flash, less for the soft tint shown when flashes are off. */
  private flashStrength = 1;
  private readonly flashGate = new FlashGate();
  private ghostAlpha = 1;
  private shadowAirborne = 0;
  private facingTarget: 1 | -1 = 1;
  private facingAngle = 0;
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
  private wrist: THREE.Object3D | null = null;
  /** Every node the layer turns or scales, with its ready values: put back before each frame's study. */
  private readonly layered: { node: THREE.Object3D; quaternion: THREE.Quaternion; scaleY: number }[] = [];
  /** The parts that stand on the floor at rest (feet, a slime's base), as corners of their boxes. */
  private readonly grounders: { mesh: THREE.Object3D; corners: THREE.Vector3[] }[] = [];
  private readonly scratchPoint = new THREE.Vector3();
  /** This frame's pose stands on the floor. */
  private grounded = false;
  private readonly scratchInverse = new THREE.Matrix4();
  private calibration: Calibration | null = null;
  private readonly scratchAngles = { x: 0, y: 0, z: 0 };
  private readonly scratchDelta = new THREE.Quaternion();
  /** What the layer remembers between frames: only to know when a state began. */
  private lifeKind: Motion['kind'] | null = null;
  private lifeTime = 0;
  private hitStart = 0;
  private hitPower = 0;
  private hitBehind = false;
  private landedFromAir = false;
  private roseFromGetUp = false;
  /** How the body rests on the floor this frame: by its feet, or by whatever part is lowest (a beaten body). */
  private plantMode: 'none' | 'feet' | 'body' = 'none';
  private bodyCorners: { mesh: THREE.Object3D; corners: THREE.Vector3[] }[] | null = null;

  constructor(private readonly subject: ConceptSubject, private readonly height: number, options: ApprovedRigOptions = {}) {
    this.legacy = options.legacy === true;
    if (!(height > 0) || !Number.isFinite(height)) throw new Error(`Invalid approved rig height: ${height}`);
    this.style = approvedStyleFor(subject.id);
    this.persona = personaFor(subject.id, motionProfile(subject).weight);
    this.concept = BUILDERS[this.style](subject);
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
    this.root.name = `approved-${subject.id}`;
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
    this.root.add(this.poseRoot);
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
      for (const entry of this.poseNodes) {
        entry.node.position.lerp(entry.position, 1 - amount);
        entry.node.quaternion.slerp(entry.quaternion, 1 - amount);
        entry.node.scale.lerp(entry.scale, 1 - amount);
      }
    }
    // On the body as drawn, after the smoothing: halfway between two poses can dip too.
    if (motion && !this.legacy) {
      if (this.plantMode !== 'none') this.plant(this.plantMode === 'body');
      else if (this.grounded) this.keepFeetDown();
    }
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
    input.vy = motion.vy ?? 0;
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
    this.concept.animate(studyTime, study);
    if (study === 'jump') this.groundJumpStudy(studyTime);
    if (kind === 'attack') this.applyAttackVariant(motion.poseId, pose, phase!);
    this.applyOverlay(computeOverlay(this.overlay, this.persona, input));
    // A swing on the ground (no climb or fall) keeps its feet down too.
    this.grounded = GROUND_KINDS.has(kind) || (kind === 'attack' && input.vy === 0);
    this.plantMode = kind === 'ko' ? (defeatOnFloor(this.persona) ? 'body' : 'none')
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
    turn(j.torso, cal.torso[0] * o.torso.pitch, cal.torso[1] * yaw * o.torso.yaw, cal.torso[2] * o.torso.roll);
    turn(j.head, cal.head[0] * o.head.pitch, cal.head[1] * yaw * o.head.yaw, cal.head[2] * o.head.roll);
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
    const eye = Math.max(0.05, o.eye);
    for (const node of this.eyes) node.scale.y *= eye;
    this.hipsControl.rotation.y = o.twirl;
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
      for (const [pattern, gain] of FOLLOWERS) if (pattern.test(node.name)) this.followers.push({ node, gain, sign: 1 });
    });
    if (hand && hand.name !== 'approved-wrist-right') this.wrist = hand;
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
  }

  /**
   * Leans, squashes and the studies' own landing bends can push a foot through
   * the floor: lift the body by exactly the depth of the lowest standing part.
   */
  private keepFeetDown(): void {
    if (this.grounders.length === 0) return;
    this.root.updateWorldMatrix(true, false);
    const toRoot = this.scratchInverse.copy(this.root.matrixWorld).invert();
    let low = Infinity;
    for (const { mesh, corners } of this.grounders) {
      mesh.updateWorldMatrix(true, false);
      for (const corner of corners) {
        const y = this.scratchPoint.copy(corner).applyMatrix4(mesh.matrixWorld).applyMatrix4(toRoot).y;
        if (y < low) low = y;
      }
    }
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
    this.root.updateWorldMatrix(true, false);
    const toRoot = this.scratchInverse.copy(this.root.matrixWorld).invert();
    let low = Infinity;
    for (const { mesh, corners } of parts) {
      if (!mesh.visible) continue;
      mesh.updateWorldMatrix(true, false);
      for (const corner of corners) {
        const y = this.scratchPoint.copy(corner).applyMatrix4(mesh.matrixWorld).applyMatrix4(toRoot).y;
        if (y < low) low = y;
      }
    }
    if (Number.isFinite(low)) this.poseRoot.position.y -= low;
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
  }

  private applyAttackVariant(poseId: string | undefined, pose: Pose, phase: number): void {
    if (!poseId) return;
    if (this.subject.family === 'boss') {
      this.applyBossAttack(poseId, phase);
      return;
    }
    if (this.subject.family !== 'fighter') return;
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
    if (poseId === 'spin') this.hipsControl.rotation.x = -(pose.hips?.z ?? phase * Math.PI * 2);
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

  setShadow(groundLocalY: number | null, airborneT: number): void {
    this.shadow.visible = groundLocalY !== null;
    if (groundLocalY === null) return;
    this.shadowAirborne = clamp(airborneT, 0, 1);
    this.shadow.position.y = groundLocalY + 0.025;
    const size = this.height * 0.23 * (1 - this.shadowAirborne * 0.45);
    this.shadow.scale.set(size, size * 0.68, 1);
    this.shadow.material.opacity = 0.28 * (1 - this.shadowAirborne * 0.6) * this.ghostAlpha;
  }

  flashColor(color: number, seconds: number): void {
    const strength = this.flashGate.admit();
    if (strength <= 0) return;
    this.flash.setHex(color, THREE.SRGBColorSpace);
    this.flashStrength = strength;
    this.flashTimer = Math.max(0, seconds);
    this.flashDuration = Math.max(0.0001, seconds);
    this.refreshColors();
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
    this.facingAngle = damp(this.facingAngle, this.facingTarget === 1 ? 0 : Math.PI, 28, step);
    this.root.rotation.y = this.facingAngle;
    this.flashTimer = Math.max(0, this.flashTimer - step);
    this.refreshColors();
    this.refreshEquipment();
  }

  private refreshEquipment(): void {
    const equipped = this.weaponSocket.children.length > 0;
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

export function buildApprovedRig(subject: ConceptSubject, height: number, options: ApprovedRigOptions = {}): ApprovedRig {
  const rig = new ApprovedRig(subject, height, options);
  dressCharacter(rig.root);
  return rig;
}
