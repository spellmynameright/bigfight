/**
 * Scripted moves for reviewing and testing fight animation: each move is a run
 * of frames as the fight would draw them (the same poses, the same smoothing),
 * with the height the body would have. The Character Lab plays these old
 * beside new, and the rig tests walk them frame by frame, so what the family
 * signs off is what the tests check. View only: nothing here touches a fight.
 */
import { GRAVITY } from '../config';
import type { AttackDef, CharacterDef } from '../data/types';
import {
  poseAttack, poseFall, poseGoodSport, poseHit, poseIdle, poseJump, poseKO, poseLanding, poseRun,
  poseTumble, withBody, type Pose,
} from './poses';

export const FRAME = 1 / 60;
/** The fight's own pose smoothing (Fighter.updateVisuals): locomotion, and twice as fast for swings. */
export const BLEND = 1 - Math.exp(-24 * FRAME);
export const SWING_BLEND = 1 - Math.exp(-24 * 2.2 * FRAME);
/** The hit freeze draws half the struck pose each frame (Fighter's HIT_FOLD_BLEND). */
export const HIT_FOLD_BLEND = 0.5;

/** One stretch of frames: `pose(t)` each frame for `seconds`. */
export interface Stretch {
  name: string;
  seconds: number;
  pose: (t: number) => Pose;
  /** How much of the pose each frame draws (default: the locomotion blend). */
  blend?: (frame: number) => number;
  /** Height of the feet above the floor (default: on the floor). */
  y?: (t: number) => number;
}

export type MoveId =
  | 'idle' | 'run' | 'skid' | 'turn' | 'jump' | 'doubleJump' | 'land'
  | 'attack1' | 'attack2' | 'attack3' | 'hit' | 'hitBehind' | 'launched' | 'ko' | 'win' | 'goodSport';

export const MOVES: readonly { id: MoveId; label: string }[] = [
  { id: 'idle', label: 'Stand' }, { id: 'run', label: 'Run' }, { id: 'skid', label: 'Stop' },
  { id: 'turn', label: 'Turn' }, { id: 'jump', label: 'Jump' }, { id: 'doubleJump', label: 'Double jump' },
  { id: 'land', label: 'Land' }, { id: 'attack1', label: 'Hit 1' }, { id: 'attack2', label: 'Hit 2' },
  { id: 'attack3', label: 'Hit 3' }, { id: 'hit', label: 'Get hit' }, { id: 'hitBehind', label: 'Hit from behind' },
  { id: 'launched', label: 'Knocked flying' }, { id: 'ko', label: 'Knocked out' }, { id: 'win', label: 'Win' },
  { id: 'goodSport', label: 'Good sport' },
];

const idle = (seconds: number): Stretch => ({ name: 'idle', seconds, pose: t => withBody(poseIdle(t), 0, 0) });

/** A jump's flight with the fight's gravity: rising, then falling to the floor. */
function flight(def: Pick<CharacterDef, 'jumpVel'>, vx: number, airJumpAt = -1): Stretch[] {
  const g = -GRAVITY;
  const v = def.jumpVel;
  const rise = v / g;
  const top = v * v / (2 * g);
  if (airJumpAt < 0) {
    return [
      { name: 'jump', seconds: rise, pose: t => withBody(poseJump(t), vx, v - g * t), y: t => v * t - g * t * t / 2 },
      { name: 'fall', seconds: Math.sqrt(2 * top / g), pose: t => withBody(poseFall(t), vx, -g * t), y: t => top - g * t * t / 2 },
    ];
  }
  // The second jump starts from where the first one is at `airJumpAt` seconds.
  const h = v * airJumpAt - g * airJumpAt * airJumpAt / 2;
  const top2 = h + top;
  return [
    { name: 'jump', seconds: airJumpAt, pose: t => withBody(poseJump(t), vx, v - g * t), y: t => v * t - g * t * t / 2 },
    { name: 'air jump', seconds: rise, pose: t => withBody(poseJump(t), vx, v - g * t, true), y: t => h + v * t - g * t * t / 2 },
    { name: 'fall', seconds: Math.sqrt(2 * top2 / g), pose: t => withBody(poseFall(t), vx, -g * t), y: t => top2 - g * t * t / 2 },
  ];
}

export function swing(attack: Pick<AttackDef, 'poseId' | 'windup' | 'active' | 'recover'>): Stretch {
  const total = attack.windup + attack.active + attack.recover;
  return {
    name: attack.poseId, seconds: total, blend: () => SWING_BLEND,
    pose: t => withBody(poseAttack(attack.poseId, Math.min(1, t / total), attack), 0, 0),
  };
}

/** A struck fighter: the hit freeze (half the fold a frame), then the stun, pushed back or forward. */
function struck(seconds: number, push: number): Stretch {
  return {
    name: 'hit', seconds, blend: frame => (frame < 4 ? HIT_FOLD_BLEND : BLEND),
    pose: t => withBody(poseHit(t - seconds), push * Math.max(0, 1 - t * 3), 0),
  };
}

/** Thrown up and away, tumbling, then down on the floor and back up. */
function launched(ko: boolean): Stretch[] {
  const v = 10;
  const g = -GRAVITY;
  const air = 2 * v / g;
  const tumble: Stretch = {
    name: ko ? 'ko' : 'tumble', seconds: air, blend: frame => (frame < 4 ? HIT_FOLD_BLEND : BLEND),
    pose: t => withBody(ko ? poseKO(t) : poseTumble(t - air), -9, v - g * t), y: t => v * t - g * t * t / 2,
  };
  if (ko) return [tumble];
  return [tumble, { name: 'landing', seconds: 0.25, pose: t => withBody(poseLanding(t), 0, 0) }];
}

/** The frames of one move, with a little standing before and after so its joins show too. */
export function moveStretches(def: CharacterDef, move: MoveId): Stretch[] {
  const speed = def.speed;
  switch (move) {
    case 'idle': return [idle(3)];
    case 'run': return [idle(0.3), { name: 'run', seconds: 1.6, pose: t => withBody(poseRun(t, Math.min(1, t / 0.15)), speed * Math.min(1, t / 0.15), 0) }];
    case 'skid': return [
      { name: 'run', seconds: 0.6, pose: t => withBody(poseRun(t, 1), speed, 0) },
      { name: 'stop', seconds: 0.5, pose: t => withBody(poseIdle(t), Math.max(0, speed - 30 * t), 0) }, idle(0.6),
    ];
    case 'turn': return [
      { name: 'run', seconds: 0.5, pose: t => withBody(poseRun(t, 1), speed, 0) },
      { name: 'turn', seconds: 0.4, pose: t => withBody(poseRun(t, 1), Math.min(speed, -speed + 45 * t), 0) },
      { name: 'run', seconds: 0.4, pose: t => withBody(poseRun(t, 1), speed, 0) },
    ];
    case 'jump': return [idle(0.3), ...flight(def, 2), { name: 'land', seconds: 0.6, pose: t => withBody(poseIdle(t), 0, 0) }];
    case 'doubleJump': return [idle(0.3), ...flight(def, 0, 0.25), { name: 'land', seconds: 0.6, pose: t => withBody(poseIdle(t), 0, 0) }];
    case 'land': return [...flight(def, 0).slice(1), { name: 'land', seconds: 0.8, pose: t => withBody(poseIdle(t), 0, 0) }];
    case 'attack1': case 'attack2': case 'attack3':
      return [idle(0.3), swing(def.combo[Number(move.slice(-1)) - 1]!), idle(0.5)];
    case 'hit': return [idle(0.3), struck(0.35, -3), idle(0.6)];
    case 'hitBehind': return [idle(0.3), struck(0.35, 3), idle(0.6)];
    case 'launched': return [idle(0.3), ...launched(false), idle(0.6)];
    case 'ko': return [idle(0.3), ...launched(true)];
    case 'win': return [{ name: 'win', seconds: 5.6, blend: () => 1, pose: t => ({ motion: { kind: 'victory', time: t } }) }];
    case 'goodSport': return [{ name: 'good sport', seconds: 3, blend: () => 1, pose: t => poseGoodSport(t) }];
  }
}

/**
 * A fight's worth of states in the order a real fight joins them: stand, run,
 * skid, turn, jump, fall, land, double jump, each combo hit, get hit, get
 * launched, land, win and good sport.
 */
export function fightScript(def: CharacterDef): Stretch[] {
  const order: MoveId[] = ['idle', 'run', 'skid', 'turn', 'jump', 'doubleJump', 'attack1', 'attack2', 'attack3',
    'hit', 'hitBehind', 'launched', 'win', 'goodSport'];
  return order.flatMap(move => moveStretches(def, move));
}
