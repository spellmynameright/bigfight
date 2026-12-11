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

// ---------------------------------------------------------------------------
// A boss arriving
// ---------------------------------------------------------------------------

/**
 * Ways a boss can arrive, each built from the rig's own measured motion
 * studies (the jump's fall, landing and load, the victory's build, the
 * attack's windup), so no joint is turned by guesswork:
 * - `drop`: falls in, lands deep in a squash and stands up out of it;
 * - `rise`: lands in a low crouch, holds it, then rises tall;
 * - `roar`: lands and throws its arms up (the victory study's build);
 * - `stomp`: lands and winds up a big swing, held, without letting it go.
 */
export type ArrivalStyle = 'drop' | 'rise' | 'roar' | 'stomp';
export const ARRIVAL_STYLES: readonly ArrivalStyle[] = ['drop', 'rise', 'roar', 'stomp'];

/** Seconds from a boss's arrival until it is back to its own moves (inside the camera's look). */
export const BOSS_ARRIVAL_SECONDS = 1.0;
/**
 * Each boss's arrival, picked from a contact sheet of every style on every boss rig: the king's
 * landing squash, the ghost throwing its arm out, the eagle sweeping its wings, the golem's fist
 * raised over its head.
 */
export const BOSS_ARRIVALS: Readonly<Record<string, ArrivalStyle>> = {
  skeletonKing: 'drop',
  giantGhost: 'roar',
  giantEagle: 'roar',
  lavaGolem: 'stomp',
};

/** Bosses that never stand on the ground: their arrival counts from the moment they appear. */
export const BOSS_FLIES: ReadonlySet<string> = new Set(['giantGhost', 'giantEagle']);

/** Seconds over which the arrival hands the boss back to its own pose. */
const HAND_BACK = 0.2;

const arrivalMotion: NonNullable<Pose['motion']> = { kind: 'fall' };
const arrivalPose: Pose = { motion: arrivalMotion };

/**
 * The arrival pose `landed` seconds after the boss first stood on the ground
 * (-1 while it is still in the air; a boss that flies counts from its arrival).
 */
export function bossArrival(style: ArrivalStyle, landed: number): Pose {
  const m = arrivalMotion;
  m.time = undefined;
  m.phase = undefined;
  if (landed < 0) {
    m.kind = 'fall';
    return arrivalPose;
  }
  switch (style) {
    case 'drop':
      // The jump study's landing: into the squash (0.73) and up out of it (0.94).
      m.kind = 'jump';
      m.phase = 0.69 + 0.25 * smooth(clamp01(landed / 0.55));
      break;
    case 'rise':
      // The jump study's load crouch (0.15), held, then rising back to the start (0.01).
      m.kind = 'jump';
      m.phase = 0.15 - 0.14 * smooth(clamp01((landed - 0.25) / 0.5));
      break;
    case 'roar':
      m.kind = 'victory';
      m.time = landed;
      break;
    case 'stomp':
      // The attack study's windup (to 0.21), held: the swing never comes.
      m.kind = 'attack';
      m.phase = 0.21 * smooth(clamp01(landed / 0.45));
      break;
  }
  return arrivalPose;
}

/** How strongly the arrival pose is put on the boss `t` seconds after it arrived. */
export function arrivalWeight(t: number): number {
  if (t < 0 || t >= BOSS_ARRIVAL_SECONDS) return 0;
  return 1 - smooth((t - (BOSS_ARRIVAL_SECONDS - HAND_BACK)) / HAND_BACK);
}
