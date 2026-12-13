import { clamp, lerp, smoothstep } from '../core/math';
import { COMBO_KEYS, HIP_PITCH } from './comboStyles';
import { WEAPON_KEYS } from './weaponStyles';
import type { AttackDef } from '../data/types';

// Profile rig faces +X; z = sagittal swing (visible from camera), x = lateral/roll (depth), y = yaw. Author all new poses in this convention.
export type JointName =
  | 'hips'
  | 'torso'
  | 'head'
  | 'armL'
  | 'armR'
  | 'foreArmL'
  | 'foreArmR'
  | 'legL'
  | 'legR'
  | 'shinL'
  | 'shinR'
  | 'root';

export type JointRotation = { x?: number; y?: number; z?: number };
export interface PoseMotion {
  kind: 'ready' | 'run' | 'attack' | 'windup' | 'recover' | 'jump' | 'fall' | 'landing' | 'hit' | 'tumble' | 'ko' | 'victory' | 'goodSport';
  time?: number;
  phase?: number;
  speed?: number;
  poseId?: string;
  /** Authored fighter move, separate from the gameplay action. */
  comboId?: string;
  weaponMove?: string;
  vertical?: AttackDef['vertical'];
  /** Body velocity in units per second: forward along the facing, and up. */
  vx?: number;
  vy?: number;
  /** The jump was made in the air. */
  airJump?: boolean;
  /** A fighter standing still has a reason to stay side-on: its shot is still flying, or another fighter stands beside it. */
  sideOn?: boolean;
}
export type Pose = Partial<Record<JointName, JointRotation>> & { motion?: PoseMotion; dance?: boolean };

type Axis = keyof JointRotation;
type FullPose = Record<JointName, Required<JointRotation>>;
type AttackKeyframe = { at: number; pose: Pose };

const JOINTS: readonly JointName[] = [
  'hips',
  'torso',
  'head',
  'armL',
  'armR',
  'foreArmL',
  'foreArmR',
  'legL',
  'legR',
  'shinL',
  'shinR',
  'root',
];

const scratch: FullPose & { motion?: PoseMotion } = {
  hips: { x: 0, y: 0, z: 0 },
  torso: { x: 0, y: 0, z: 0 },
  head: { x: 0, y: 0, z: 0 },
  armL: { x: 0, y: 0, z: 0 },
  armR: { x: 0, y: 0, z: 0 },
  foreArmL: { x: 0, y: 0, z: 0 },
  foreArmR: { x: 0, y: 0, z: 0 },
  legL: { x: 0, y: 0, z: 0 },
  legR: { x: 0, y: 0, z: 0 },
  shinL: { x: 0, y: 0, z: 0 },
  shinR: { x: 0, y: 0, z: 0 },
  root: { x: 0, y: 0, z: 0 },
};

/**
 * Pose functions return one shared module-scratch object. Use the returned pose
 * immediately, before calling another pose function.
 */
export function poseIdle(t: number): Pose {
  reset();
  scratch.motion = { kind: 'ready', time: t };
  const breathe = Math.sin(t * 2.4);
  scratch.hips.z = -breathe * 0.035;
  scratch.torso.z = 0.08 - breathe * 0.045;
  scratch.head.z = -scratch.torso.z * 0.45;
  scratch.armL.x = 0.12 + Math.sin(t * 2.1) * 0.08;
  scratch.armR.x = -0.12 - Math.sin(t * 2.1 + 0.6) * 0.08;
  scratch.foreArmL.z = 0.18 - breathe * 0.05;
  scratch.foreArmR.z = 0.18 + breathe * 0.05;
  return scratch;
}

/**
 * Front-facing FIGHT STANCE (character select): guard up, fists by the face,
 * slight crouch, boxer bounce. The regular idle curls forearms low/forward,
 * which reads as hands-over-crotch when viewed from the front.
 */
export function poseFightStance(t: number): Pose {
  reset();
  scratch.motion = { kind: 'ready', time: t };
  const bounce = Math.sin(t * 4.6);
  scratch.torso.z = 0.14 - bounce * 0.03;
  scratch.head.z = -0.08;
  scratch.hips.z = -0.05;
  // Boxer guard: elbows angled out, fists curled up at chest height beside
  // the body (lateral X-curl — a sagittal Z-curl would aim at the camera).
  scratch.armL.x = -0.3 - bounce * 0.03;
  scratch.armR.x = 0.3 + bounce * 0.03;
  scratch.armL.z = 0.3;
  scratch.armR.z = 0.3;
  scratch.foreArmL.x = -0.55;
  scratch.foreArmR.x = 0.55;
  scratch.foreArmL.z = 0.95;
  scratch.foreArmR.z = 0.95;
  // Ready crouch, feet planted wide (lateral splay on X, same convention as
  // the arm flare: positive X = outward for the -Z limb).
  scratch.legL.x = 0.12;
  scratch.legR.x = -0.12;
  scratch.legL.z = 0.22;
  scratch.legR.z = 0.18;
  scratch.shinL.z = -0.3;
  scratch.shinR.z = -0.26;
  scratch.shinL.x = -0.04;
  scratch.shinR.x = 0.04;
  return scratch;
}

export function poseRun(t: number, speedNorm: number): Pose {
  reset();
  scratch.motion = { kind: 'run', time: t, speed: speedNorm };
  const speed = clamp(speedNorm, 0.15, 1.35);
  const stride = Math.sin(t * 10 * speed);
  const counter = Math.cos(t * 10 * speed);
  scratch.root.z = -0.06 * stride;
  scratch.hips.z = -0.08 * counter;
  scratch.torso.z = 0.28;
  scratch.head.z = -0.12;
  scratch.legL.z = -0.78 * stride;
  scratch.legR.z = 0.78 * stride;
  scratch.shinL.z = 0.1 - Math.max(0, -stride) * 0.75;
  scratch.shinR.z = 0.1 - Math.max(0, stride) * 0.75;
  scratch.armL.z = 0.85 * stride;
  scratch.armR.z = -0.85 * stride;
  scratch.foreArmL.z = 0.38 - Math.max(0, stride) * 0.35;
  scratch.foreArmR.z = 0.38 - Math.max(0, -stride) * 0.35;
  return scratch;
}

export function poseJump(t?: number): Pose {
  reset();
  scratch.motion = { kind: 'jump', time: t };
  scratch.torso.z = 0.18;
  scratch.armL.z = 1.25;
  scratch.armR.z = 1.35;
  scratch.armL.x = 0.22;
  scratch.armR.x = -0.22;
  scratch.foreArmL.z = 0.4;
  scratch.foreArmR.z = 0.4;
  scratch.legL.z = 0.45;
  scratch.legR.z = 0.25;
  scratch.shinL.z = -0.65;
  scratch.shinR.z = -0.45;
  return scratch;
}

export function poseFall(t?: number): Pose {
  reset();
  scratch.motion = { kind: 'fall', time: t };
  scratch.torso.z = -0.18;
  scratch.armL.z = 1.05;
  scratch.armR.z = 0.95;
  scratch.armL.x = 0.35;
  scratch.armR.x = -0.35;
  scratch.foreArmL.z = 0.2;
  scratch.foreArmR.z = 0.2;
  scratch.legL.z = -0.32;
  scratch.legR.z = -0.22;
  scratch.shinL.z = 0.2;
  scratch.shinR.z = 0.28;
  return scratch;
}

export function poseLanding(t?: number): Pose {
  reset();
  scratch.motion = { kind: 'landing', time: t };
  scratch.hips.z = -0.32;
  scratch.torso.z = -0.48;
  scratch.head.z = 0.26;
  scratch.armL.z = -0.62;
  scratch.armR.z = -0.62;
  scratch.armL.x = 0.34;
  scratch.armR.x = -0.34;
  scratch.legL.z = 0.75;
  scratch.legR.z = 0.75;
  scratch.shinL.z = -1.05;
  scratch.shinR.z = -1.05;
  return scratch;
}

/** `t` is the fighter's time in hitstun, counting up from below zero to 0. */
export function poseHit(t?: number): Pose {
  reset();
  scratch.motion = { kind: 'hit', time: t };
  scratch.root.z = -0.22;
  scratch.torso.z = -0.42;
  scratch.head.z = -0.25;
  scratch.armL.z = -0.7;
  scratch.armR.z = -0.45;
  scratch.armL.x = 0.52;
  scratch.armR.x = -0.52;
  scratch.foreArmL.z = 0.75;
  scratch.foreArmR.z = 0.75;
  scratch.legL.z = -0.25;
  scratch.legR.z = 0.15;
  return scratch;
}

export function poseTumble(t: number): Pose {
  reset();
  scratch.motion = { kind: 'tumble', time: t };
  scratch.root.z = t * 10;
  scratch.torso.z = -0.28;
  scratch.armL.z = -0.85;
  scratch.armR.z = 0.75;
  scratch.armL.x = 0.7;
  scratch.armR.x = -0.7;
  scratch.legL.z = 0.55;
  scratch.legR.z = -0.45;
  scratch.shinL.z = -0.7;
  scratch.shinR.z = 0.45;
  return scratch;
}

/**
 * Beaten on the stage (a ring-out still flies off as a tumble): the approved
 * rig plays out its own defeat (a fighter is knocked back and sits down
 * dazed, each boss falls its own way) and holds the last pose dead still from
 * `defeatSeconds(id)` on (`motionLayer.ts`). `t` is seconds since the defeat.
 * The joint values are the old knocked-out pose, for rigs drawn from joints.
 */
export function poseKO(t?: number): Pose {
  reset();
  scratch.motion = { kind: 'ko', time: t };
  scratch.root.z = 1.25;
  scratch.torso.z = -0.65;
  scratch.head.x = -0.35;
  scratch.armL.z = -1.25;
  scratch.armR.z = 1.25;
  scratch.armL.x = 0.9;
  scratch.armR.x = -0.9;
  scratch.foreArmL.z = -0.7;
  scratch.foreArmR.z = -0.7;
  scratch.legL.z = 0.85;
  scratch.legR.z = -0.85;
  scratch.shinL.z = -0.45;
  scratch.shinR.z = 0.45;
  return scratch;
}

/** The attack phase an enemy's telegraph holds: most of the way into its swing's windup. */
export const COIL = 0.24;

/** An enemy's swing starts from its telegraph's coil instead of from the stand (view only). */
export function fromCoil(pose: Pose): Pose {
  const motion = pose.motion;
  if (motion?.kind === 'attack' && motion.phase !== undefined && motion.phase < 0.3) {
    motion.phase = COIL + (0.3 - COIL) * motion.phase / 0.3;
  }
  return pose;
}

/**
 * An enemy's telegraph before its attack: it coils into the swing it is about
 * to make (`poseId`) and trembles with it, timed from the frame the telegraph
 * began. The joint values are the stand at `standT`, for rigs drawn from joints.
 */
export function poseWindup(poseId: string, standT: number): Pose {
  poseIdle(standT);
  scratch.motion = { kind: 'windup', poseId };
  return scratch;
}

/**
 * A boss getting its breath back after a big swing: slumped and heaving,
 * straightening as it goes. `t` is seconds into the recovery (undefined: the
 * rig counts from the frame it began). The joint values are the old hit fold.
 */
export function poseRecover(t?: number): Pose {
  poseHit(t);
  scratch.motion = { kind: 'recover', time: t };
  return scratch;
}

/**
 * A good sport after a lost fight: a bow, a wave, a clap or a nod, chosen by
 * the approved rig for each fighter. The joint values are the plain bow for
 * rigs that draw from joints alone. `t` eases it in over a third of a second.
 */
export function poseGoodSport(t: number): Pose {
  reset();
  const k = smoothstep(clamp(t / 0.35, 0, 1));
  scratch.head.z = -0.45 * k;
  scratch.torso.z = -0.25 * k;
  scratch.motion = { kind: 'goodSport', time: t };
  return scratch;
}

/** Hands the rig the body's velocity (facing-relative) with the pose. */
export function withBody(pose: Pose, vx: number, vy: number, airJump = false): Pose {
  const motion = pose.motion;
  if (motion) {
    motion.vx = vx;
    motion.vy = vy;
    motion.airJump = airJump;
  }
  return pose;
}

/** Join from the last drawn pose, including a cancelled recovery. Catch
 * up by impact so hitstop never holds a half-extended punch. */
export function attackBlend(pose: Pose, smooth: number): number {
  if (!pose.motion?.comboId && !pose.motion?.weaponMove) return smooth;
  const phase = pose.motion.phase ?? 0;
  const join = smooth * (.56 + .44 * smoothstep(phase / .1));
  const snap = smoothstep((phase - .14) / .16) * (1 - smoothstep((phase - .31) / .23));
  return lerp(join, 1, .84 * snap);
}

export function poseAttack(poseId: string, phase: number, timing?: Pick<AttackDef, 'windup' | 'active' | 'recover' | 'vertical' | 'duck'> & { id?: string }): Pose {
  const frames = attackFrames[poseId] ?? attackFrames.finisher!;
  let visualPhase = clamp(phase, 0, 1);
  if (timing && visualPhase < 1) {
    const elapsed = visualPhase * (timing.windup + timing.active + timing.recover);
    visualPhase = elapsed < timing.windup
      ? 0.3 * elapsed / Math.max(0.0001, timing.windup)
      : elapsed < timing.windup + timing.active
        ? 0.3 + 0.35 * (elapsed - timing.windup) / Math.max(0.0001, timing.active)
        : 0.65 + 0.35 * (elapsed - timing.windup - timing.active) / Math.max(0.0001, timing.recover);
  }
  const id = timing?.id;
  if (id && Object.prototype.hasOwnProperty.call(WEAPON_KEYS, id)) {
    const pose = flowFrames(WEAPON_KEYS[id]!, visualPhase);
    pose.motion = { kind: 'attack', phase: visualPhase, poseId, weaponMove: id };
    return pose;
  }
  if (id && Object.prototype.hasOwnProperty.call(COMBO_KEYS, id)) {
    const keys = COMBO_KEYS[id]!;
    const pose = timing?.vertical || timing?.duck ? flowFrames(keys, visualPhase) : blendFrames(keys, visualPhase);
    const v = visualPhase;
    const [load, hit, through, recoil] = HIP_PITCH[id]!;
    const pitch = v < .12 ? load * smoothstep(v / .12)
      : v < .3 ? lerp(load, hit, smoothstep((v - .12) / .18))
      : v < .56 ? lerp(hit, through, smoothstep((v - .3) / .26))
      : v < .79 ? lerp(through, recoil, smoothstep((v - .56) / .23))
      : recoil * (1 - smoothstep((v - .79) / .21));
    pose.hips!.z = -pitch * Math.PI / 180;
    // Turn Rex's *tail* into the hit. Hold it across the active frames
    // before the feet complete the turn. The two ninjas roll in profile.
    if (id === 'rexFinisher') {
      pose.hips!.y = Math.PI * (smoothstep(v / .30) + smoothstep((v - .55) / .42));
    } else if (poseId === 'spin') {
      const arc = smoothstep((v - .27) / .60) * 2 * Math.PI;
      pose.hips!.z += id === 'shadeFinisher' ? -arc : arc;
    }
    pose.motion = { kind: 'attack', phase: visualPhase, poseId, comboId: id, vertical: timing?.vertical };
    return pose;
  }
  let jointPhase = phase;
  if (timing) {
    // Weapon and kick overrides share the hitbox clock with the full-body study.
    const contactStart = poseId === 'spin' ? 0.12 : frames[1]!.at;
    const contactEnd = poseId === 'spin' ? 0.88
      : frames.length > 3 ? frames[frames.length - 2]!.at : contactStart;
    jointPhase = visualPhase < 0.3 ? visualPhase / 0.3 * contactStart
      : visualPhase < 0.65 ? lerp(contactStart, contactEnd, (visualPhase - 0.3) / 0.35)
        : lerp(contactEnd, 1, (visualPhase - 0.65) / 0.35);
    // A pistol leaves the hip at once and slows onto the aim, so the arm is already rising on
    // the second frame (the keys' ease would hold it at the hip for the first few).
    if (poseId === 'shoot' && visualPhase < 0.3) {
      const left = 1 - visualPhase / 0.3;
      jointPhase = contactStart * throughEase(1 - left * left);
    }
  }
  const pose = blendFrames(frames, jointPhase);
  pose.motion = { kind: 'attack', phase: clamp(visualPhase, 0, 1), poseId };
  return pose;
}

const attackFrames: Record<string, readonly AttackKeyframe[]> = {
  // Punch anatomy (learned the hard way): windup FOLDS the elbow tight and
  // coils the torso BACK (+z); the strike SNAPS the forearm straight (~0) and
  // drives the torso/hips FORWARD (-z); a hold keyframe keeps the extension
  // readable; recover returns toward guard. Off arm stays in a folded guard.
  jab1: [
    { at: 0, pose: { torso: { z: 0.3 }, hips: { z: 0.1 }, armR: { z: -0.7 }, foreArmR: { z: 1.85 }, armL: { z: 0.5 }, foreArmL: { z: 1.35 } } },
    { at: 0.35, pose: { torso: { z: -0.24 }, hips: { z: -0.12 }, head: { z: 0.08 }, armR: { z: 1.55 }, foreArmR: { z: 0.03 }, armL: { z: 0.35 }, foreArmL: { z: 1.5 }, legL: { z: 0.22 }, legR: { z: -0.3 } } },
    { at: 0.6, pose: { torso: { z: -0.22 }, hips: { z: -0.1 }, armR: { z: 1.5 }, foreArmR: { z: 0.06 }, armL: { z: 0.35 }, foreArmL: { z: 1.5 }, legL: { z: 0.2 }, legR: { z: -0.26 } } },
    { at: 1, pose: { torso: { z: 0.05 }, armR: { z: 0.45 }, foreArmR: { z: 1.25 }, armL: { z: 0.3 }, foreArmL: { z: 1.3 } } },
  ],
  jab2: [
    { at: 0, pose: { torso: { z: 0.32 }, hips: { z: 0.14 }, armL: { z: -0.75 }, foreArmL: { z: 1.9 }, armR: { z: 0.7 }, foreArmR: { z: 1.15 } } },
    { at: 0.35, pose: { torso: { z: -0.3 }, hips: { z: -0.18 }, head: { z: 0.08 }, armL: { z: 1.62 }, foreArmL: { z: 0.03 }, armR: { z: 0.3 }, foreArmR: { z: 1.5 }, legR: { z: 0.24 }, legL: { z: -0.28 } } },
    { at: 0.6, pose: { torso: { z: -0.28 }, hips: { z: -0.16 }, armL: { z: 1.56 }, foreArmL: { z: 0.06 }, armR: { z: 0.3 }, foreArmR: { z: 1.5 }, legR: { z: 0.22 }, legL: { z: -0.24 } } },
    { at: 1, pose: { torso: { z: 0.05 }, armL: { z: 0.4 }, foreArmL: { z: 1.25 }, armR: { z: 0.35 }, foreArmR: { z: 1.3 } } },
  ],
  finisher: [
    { at: 0, pose: { root: { z: -0.1 }, torso: { z: 0.45 }, hips: { z: 0.22 }, armR: { z: -1.0, x: -0.5 }, foreArmR: { z: 1.6 }, armL: { z: 0.5 }, foreArmL: { z: 1.4 }, legR: { z: 0.3 } } },
    { at: 0.45, pose: { root: { z: 0.12 }, torso: { z: -0.4 }, hips: { z: -0.22 }, armR: { z: 1.35, x: -0.45 }, foreArmR: { z: 0.4 }, armL: { z: 0.3 }, foreArmL: { z: 1.5 }, legL: { z: 0.3 }, legR: { z: -0.42 } } },
    { at: 0.68, pose: { root: { z: 0.1 }, torso: { z: -0.45 }, hips: { z: -0.24 }, armR: { z: 1.05, x: -0.5 }, foreArmR: { z: 0.55 }, armL: { z: 0.3 }, foreArmL: { z: 1.5 }, legL: { z: 0.28 }, legR: { z: -0.4 } } },
    { at: 1, pose: { torso: { z: 0 }, armR: { z: 0.4, x: -0.2 }, foreArmR: { z: 1.2 }, armL: { z: 0.35 }, foreArmL: { z: 1.35 } } },
  ],
  uppercut: [
    { at: 0, pose: { hips: { z: 0.25 }, torso: { z: 0.42 }, armR: { z: -0.6 }, foreArmR: { z: 1.9 }, armL: { z: 0.45 }, foreArmL: { z: 1.4 }, legL: { z: 0.6 }, legR: { z: 0.6 }, shinL: { z: -1.0 }, shinR: { z: -1.0 } } },
    { at: 0.45, pose: { root: { z: -0.06 }, torso: { z: 0.18 }, head: { z: 0.12 }, armR: { z: 2.5 }, foreArmR: { z: 0.2 }, armL: { z: 0.3 }, foreArmL: { z: 1.5 }, legR: { z: -0.3 } } },
    { at: 0.65, pose: { torso: { z: 0.15 }, armR: { z: 2.35 }, foreArmR: { z: 0.25 }, armL: { z: 0.3 }, foreArmL: { z: 1.5 } } },
    { at: 1, pose: { torso: { z: 0.05 }, armR: { z: 0.9 }, foreArmR: { z: 1.0 }, armL: { z: 0.3 }, foreArmL: { z: 1.3 } } },
  ],
  slam: [
    { at: 0, pose: { torso: { z: 0.6 }, hips: { z: 0.15 }, armL: { z: 2.35, x: 0.18 }, armR: { z: 2.35, x: -0.18 }, foreArmL: { z: 0.7 }, foreArmR: { z: 0.7 }, legL: { z: 0.35 }, legR: { z: 0.35 }, shinL: { z: -0.5 }, shinR: { z: -0.5 } } },
    { at: 0.5, pose: { torso: { z: -0.72 }, hips: { z: -0.25 }, armL: { z: -1.28, x: 0.24 }, armR: { z: -1.28, x: -0.24 }, foreArmL: { z: -0.35 }, foreArmR: { z: -0.35 } } },
    { at: 0.72, pose: { torso: { z: -0.68 }, hips: { z: -0.22 }, armL: { z: -1.15, x: 0.24 }, armR: { z: -1.15, x: -0.24 }, foreArmL: { z: -0.3 }, foreArmR: { z: -0.3 } } },
    { at: 1, pose: { torso: { z: -0.1 }, armL: { z: 0.35, x: 0.2 }, armR: { z: 0.35, x: -0.2 }, foreArmL: { z: 1.2 }, foreArmR: { z: 1.2 } } },
  ],
  spin: [
    // Spin around the HIPS (not the feet) with legs tucked, so the body never
    // sweeps below the floor; the Fighter adds a physical hop during active.
    { at: 0, pose: { hips: { z: 0 }, torso: { z: 0.25 }, armL: { z: 0.9, x: 0.4 }, armR: { z: 0.9, x: -0.4 }, legL: { z: 0.85 }, legR: { z: 0.85 }, shinL: { z: -1.3 }, shinR: { z: -1.3 } } },
    { at: 0.5, pose: { hips: { z: Math.PI }, torso: { z: 0.1 }, armL: { z: 1.2, x: -0.5 }, armR: { z: 1.2, x: 0.5 }, legL: { z: 0.85 }, legR: { z: 0.85 }, shinL: { z: -1.3 }, shinR: { z: -1.3 } } },
    { at: 1, pose: { hips: { z: Math.PI * 2 }, armL: { z: 0.25, x: 0.3 }, armR: { z: 0.25, x: -0.3 } } },
  ],
  kick: [
    // Snap kick: chamber the knee, SNAP the leg out straight, retract.
    { at: 0, pose: { torso: { z: 0.2 }, hips: { z: 0.08 }, legR: { z: 0.95 }, shinR: { z: -1.5 }, legL: { z: -0.15 }, armL: { z: 0.5 }, foreArmL: { z: 1.4 }, armR: { z: 0.3 }, foreArmR: { z: 1.2 } } },
    { at: 0.38, pose: { torso: { z: 0.32 }, hips: { z: -0.05 }, head: { z: -0.1 }, legR: { z: 1.6 }, shinR: { z: -0.04 }, legL: { z: -0.3 }, shinL: { z: 0.2 }, armL: { z: 0.6 }, foreArmL: { z: 1.3 }, armR: { z: -0.4 }, foreArmR: { z: 0.8 } } },
    { at: 0.6, pose: { torso: { z: 0.3 }, hips: { z: -0.04 }, legR: { z: 1.5 }, shinR: { z: -0.08 }, legL: { z: -0.28 }, shinL: { z: 0.2 }, armL: { z: 0.6 }, foreArmL: { z: 1.3 }, armR: { z: -0.35 }, foreArmR: { z: 0.85 } } },
    { at: 1, pose: { torso: { z: 0.1 }, legR: { z: 0.4 }, shinR: { z: -0.6 }, armL: { z: 0.4 }, foreArmL: { z: 1.3 }, armR: { z: 0.3 }, foreArmR: { z: 1.2 } } },
  ],
  poke: [
    { at: 0, pose: { torso: { z: 0.15 }, armR: { z: -0.45, x: -0.15 }, foreArmR: { z: 0.9 }, armL: { z: -0.2 } } },
    { at: 0.42, pose: { torso: { z: 0.32 }, armR: { z: 1.62, x: -0.02 }, foreArmR: { z: 0.02 }, legR: { z: -0.32 }, legL: { z: 0.2 } } },
    { at: 1, pose: { torso: { z: -0.08 }, armR: { z: 0.25, x: -0.08 }, foreArmR: { z: 0.35 } } },
  ],
  lunge: [
    { at: 0, pose: { torso: { z: 0.28 }, armL: { z: 0.15, x: 0.3 }, armR: { z: 0.15, x: -0.3 }, foreArmL: { z: 0.6 }, foreArmR: { z: 0.6 } } },
    { at: 0.5, pose: { root: { z: -0.08 }, torso: { z: 0.78 }, armL: { z: 1.05, x: 0.4 }, armR: { z: 1.05, x: -0.4 }, foreArmL: { z: 0.25 }, foreArmR: { z: 0.25 }, legR: { z: -0.65 }, legL: { z: 0.65 } } },
    { at: 1, pose: { torso: { z: -0.12 }, armL: { z: -0.15, x: 0.2 }, armR: { z: -0.15, x: -0.2 } } },
  ],
  swoop: [
    { at: 0, pose: { root: { z: 0.12 }, torso: { z: 0.45 }, armL: { z: 0.85, x: 0.5 }, armR: { z: 0.85, x: -0.5 }, legL: { z: -0.4 }, legR: { z: -0.25 } } },
    { at: 0.5, pose: { root: { z: -0.28 }, torso: { z: 1.05 }, armL: { z: 1.65, x: 0.25 }, armR: { z: 1.65, x: -0.25 }, legL: { z: -0.82 }, legR: { z: -0.7 } } },
    { at: 1, pose: { torso: { z: -0.1 }, armL: { z: 0.2, x: 0.2 }, armR: { z: 0.2, x: -0.2 } } },
  ],
  shoot: [
    { at: 0, pose: { torso: { z: 0.12, x: 0.18 }, armR: { z: -0.1, x: -0.22 }, foreArmR: { z: 0.85 }, armL: { z: -0.45, x: 0.32 } } },
    { at: 0.35, pose: { torso: { z: 0.18, x: -0.08 }, armR: { z: 1.48, x: -0.02 }, foreArmR: { z: 0.05 }, armL: { z: 0.75, x: 0.18 }, foreArmL: { z: 0.5 } } },
    { at: 1, pose: { torso: { z: -0.08 }, armR: { z: 0.8, x: -0.02 }, foreArmR: { z: 0.15 }, armL: { z: -0.05 } } },
  ],
  slash: [
    { at: 0, pose: { root: { z: -0.12 }, torso: { z: 0.2, x: 0.28 }, armR: { z: 0.66, x: -0.12 }, foreArmR: { z: 0.36 }, armL: { z: -0.22, x: 0.24 } } },
    { at: 0.35, pose: { root: { z: 0.12 }, torso: { z: 0.08, x: -0.22 }, armR: { z: 1.12, x: -0.22 }, foreArmR: { z: 0.03 }, armL: { z: -0.42, x: -0.12 } } },
    { at: 0.5, pose: { root: { z: 0.21 }, torso: { z: 0.1, x: -0.36 }, armR: { z: 1.17, x: -0.08 }, foreArmR: { z: 0.04 }, armL: { z: -0.65, x: -0.25 } } },
    { at: 0.65, pose: { root: { z: 0.24 }, torso: { z: 0.14, x: -0.42 }, armR: { z: 0.88, x: 0.12 }, foreArmR: { z: 0.08 }, armL: { z: -0.74, x: -0.26 } } },
    { at: 1, pose: { torso: { z: -0.06, x: -0.12 }, armR: { z: 0.48, x: 0.08 }, foreArmR: { z: 0.55 } } },
  ],
  throw: [
    { at: 0, pose: { torso: { z: 0.42 }, armR: { z: 2.0, x: -0.18 }, foreArmR: { z: 0.65 }, armL: { z: -0.3, x: 0.35 }, legR: { z: 0.25 } } },
    { at: 0.52, pose: { torso: { z: 0.1 }, armR: { z: 0.78, x: -0.08 }, foreArmR: { z: -0.75 }, armL: { z: -0.75, x: 0.25 }, legL: { z: -0.3 } } },
    { at: 1, pose: { torso: { z: -0.18 }, armR: { z: -0.25, x: -0.1 }, foreArmR: { z: 0.25 } } },
  ],
  cast: [
    { at: 0, pose: { torso: { z: 0.12 }, armL: { z: -0.35, x: 0.45 }, armR: { z: -0.35, x: -0.45 }, foreArmL: { z: 0.85 }, foreArmR: { z: 0.85 } } },
    { at: 0.45, pose: { torso: { z: 0.35 }, armL: { z: 1.35, x: 0.18 }, armR: { z: 1.35, x: -0.18 }, foreArmL: { z: 0.05 }, foreArmR: { z: 0.05 }, head: { z: 0.14 } } },
    { at: 1, pose: { torso: { z: -0.08 }, armL: { z: 0.55, x: 0.2 }, armR: { z: 0.55, x: -0.2 }, foreArmL: { z: 0.25 }, foreArmR: { z: 0.25 } } },
  ],
};

function reset(): void {
  scratch.motion = undefined;
  for (let i = 0; i < JOINTS.length; i += 1) {
    const joint = scratch[JOINTS[i]!];
    joint.x = 0;
    joint.y = 0;
    joint.z = 0;
  }
}

/** How far through a smoothstep between two keys draws `share` of the move between them. */
function throughEase(share: number): number {
  const y = clamp(share, 0, 1);
  return 0.5 - Math.sin(Math.asin(1 - 2 * y) / 3);
}

// Keep velocity through passing poses. At a reversal the tangent goes to
// zero, so a knee or elbow cannot swing beyond the authored joint limits.
function tangent(incoming: number, outgoing: number): number {
  return incoming * outgoing > 0 ? 2 * incoming * outgoing / (incoming + outgoing) : 0;
}

function curve(before: AttackKeyframe | undefined, a: AttackKeyframe, b: AttackKeyframe,
  after: AttackKeyframe | undefined, joint: JointName, axis: Axis, t: number): number {
  const start = read(a.pose, joint, axis);
  const end = read(b.pose, joint, axis);
  if (start === end) return start;
  const span = b.at - a.at;
  const slope = (end - start) / span;
  const left = before ? tangent((start - read(before.pose, joint, axis)) / (a.at - before.at), slope) : 0;
  const right = after ? tangent(slope, (read(after.pose, joint, axis) - end) / (after.at - b.at)) : 0;
  return lerp(start, end, smoothstep(t)) + span * t * (1 - t) * ((1 - t) * left - t * right);
}

function flowFrames(frames: readonly AttackKeyframe[], phase: number): Pose {
  reset();
  // Shoulders and gaze lead, hands and heels trail. All clocks meet
  // exactly at contact, including the fast upward kick after a launcher.
  const u = phase < .3 ? phase / .3 : (phase - .3) / .7;
  const lag = u * (1 - u) * (phase < .3 ? .046 : .12);
  for (const joint of JOINTS) {
    const p = joint === 'head' || joint === 'torso' ? phase + lag
      : joint === 'shinL' || joint === 'shinR' || joint === 'foreArmL' || joint === 'foreArmR'
        ? phase - lag : phase;
    let i = 0;
    while (i < frames.length - 2 && p > frames[i + 1]!.at) i++;
    const a = frames[i]!;
    const b = frames[i + 1]!;
    const t = (p - a.at) / (b.at - a.at);
    const out = scratch[joint];
    out.x = curve(frames[i - 1], a, b, frames[i + 2], joint, 'x', t);
    out.y = curve(frames[i - 1], a, b, frames[i + 2], joint, 'y', t);
    out.z = curve(frames[i - 1], a, b, frames[i + 2], joint, 'z', t);
  }
  return scratch;
}

function blendFrames(frames: readonly AttackKeyframe[], phase: number): Pose {
  const p = clamp(phase, 0, 1);
  let a = frames[0]!;
  let b = frames[frames.length - 1]!;
  for (let i = 0; i < frames.length - 1; i += 1) {
    const next = frames[i + 1]!;
    if (p <= next.at) {
      a = frames[i]!;
      b = next;
      break;
    }
  }

  const local = smoothstep((p - a.at) / Math.max(0.0001, b.at - a.at));
  reset();
  for (let i = 0; i < JOINTS.length; i += 1) {
    const joint = JOINTS[i]!;
    scratch[joint].x = lerp(read(a.pose, joint, 'x'), read(b.pose, joint, 'x'), local);
    scratch[joint].y = lerp(read(a.pose, joint, 'y'), read(b.pose, joint, 'y'), local);
    scratch[joint].z = lerp(read(a.pose, joint, 'z'), read(b.pose, joint, 'z'), local);
  }
  return scratch;
}

function read(pose: Pose, joint: JointName, axis: Axis): number {
  return pose[joint]?.[axis] ?? 0;
}
