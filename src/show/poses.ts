/**
 * Poses the show puts on fighters, in the profile convention of
 * `rigs/poses.ts` (z is the swing seen from the camera). The signs were
 * measured on a contact sheet of the approved rigs: a negative head and torso
 * z bows the fighter forward, a positive one leans it back.
 */
import type { Pose } from '../rigs/poses';
import { clamp01, smooth } from './timeline';

const readyPose: Pose = { motion: { kind: 'ready', time: 0 } };
const victoryPose: Pose = { motion: { kind: 'victory', time: 0 } };
const raisePose: Pose = { motion: { kind: 'victory', time: 0 } };
const bowPose: Pose = { head: { x: 0, y: 0, z: 0 }, torso: { x: 0, y: 0, z: 0 } };

/** The rig's own fight stance, breathing with time. */
export function showReady(time: number): Pose {
  readyPose.motion!.time = time;
  return readyPose;
}

/** Seconds of the victory study at which every fighter's arm or weapon is up. */
export const RAISE_TIME = 0.9;

/**
 * The opening's short ready move: the weapon or fist comes up over 0.9 s,
 * then the fighter settles back into the stance (the caller blends).
 */
export function showRaise(t: number): Pose {
  raisePose.motion!.time = Math.min(t, RAISE_TIME);
  return raisePose;
}

/** The rig's victory study (build, celebrate, settle), looping. */
export function showVictory(time: number): Pose {
  victoryPose.motion!.time = time;
  return victoryPose;
}

/**
 * A good sport's bow: head and body dip forward, arms at rest. Not a hurt
 * pose; `t` eases it in over a third of a second.
 */
export function showBow(t: number): Pose {
  const k = smooth(clamp01(t / 0.35));
  bowPose.head!.z = -0.45 * k;
  bowPose.torso!.z = -0.25 * k;
  return bowPose;
}
