/**
 * Scripted moves for reviewing and testing fight animation: each move is a run
 * of frames as the fight would draw them (the same poses, the same smoothing),
 * with the height the body would have. The Character Lab plays these old
 * beside new, and the rig tests walk them frame by frame, so what the family
 * signs off is what the tests check. View only: nothing here touches a fight.
 */
import { GRAVITY } from '../config';
import type { AttackDef, CharacterDef, EnemyDef } from '../data/types';
import {
  attackBlend, fromCoil, poseAttack, poseFall, poseGoodSport, poseHit, poseIdle, poseJump, poseKO, poseLanding, poseRecover,
  poseRun, poseTumble, poseWindup, withBody, type Pose, type PoseMotion,
} from './poses';
import { computeOverlay, defeatSeconds, emptyInput, emptyOverlay, personaFor } from './motionLayer';

export const FRAME = 1 / 60;
/** The fight's own pose smoothing (Fighter.updateVisuals): locomotion, and twice as fast for swings. */
export const BLEND = 1 - Math.exp(-24 * FRAME);
export const SWING_BLEND = 1 - Math.exp(-24 * 2.2 * FRAME);
/** The hit freeze draws half the struck pose each frame (Fighter's HIT_FOLD_BLEND). */
export const HIT_FOLD_BLEND = 0.5;

/** Frames a boss's new pose takes to join before a swing it names is drawn exactly. */
export const BOSS_JOIN_FRAMES = 4;

/**
 * How much of a boss's pose each frame draws. A swing the boss names by
 * phase is drawn exactly once it is under way (the phase is the boss's own
 * clock, so the strike is where the hitbox is); a new pose, a new swing or a
 * swing that jumps phase joins over a few frames, as a fighter's poses do.
 */
export class BossPoseJoin {
  private kind: PoseMotion['kind'] | null = null;
  private poseId = '';
  private phase = 0;
  private frames = 0;

  /** The share of `pose` to draw this frame; `requested` is what the pattern asked (1 = exactly). */
  blend(pose: Pose, requested: number): number {
    const motion = pose.motion;
    const kind = motion?.kind ?? null;
    const phase = motion?.phase ?? 0;
    const poseId = motion?.poseId ?? '';
    const same = kind === this.kind && (kind !== 'attack' || (poseId === this.poseId && Math.abs(phase - this.phase) < 0.08));
    this.frames = same ? this.frames + 1 : 0;
    this.kind = kind;
    this.poseId = poseId;
    this.phase = phase;
    if (kind === 'attack' && this.frames >= BOSS_JOIN_FRAMES) return requested;
    return Math.min(requested, kind === 'attack' ? SWING_BLEND : BLEND);
  }
}

/** One stretch of frames: `pose(t)` each frame for `seconds`. */
export interface Stretch {
  name: string;
  seconds: number;
  pose: (t: number) => Pose;
  /** How much of the pose each frame draws (default: the locomotion blend); `pose` is this frame's. */
  blend?: (frame: number, pose: Pose) => number;
  /** Height of the feet above the floor (default: on the floor). */
  y?: (t: number) => number;
  /** Which way the body faces through the stretch (default: right). */
  facing?: 1 | -1;
}

export type MoveId =
  | 'idle' | 'run' | 'skid' | 'turn' | 'turnAround' | 'jump' | 'doubleJump' | 'land'
  | 'attack1' | 'attack2' | 'attack3' | 'low' | 'air' | 'rise' | 'sky' | 'dive' | 'hit' | 'hitBehind' | 'launched' | 'ko' | 'win' | 'goodSport' | 'faces';

export const MOVES: readonly { id: MoveId; label: string }[] = [
  { id: 'idle', label: 'Stand' }, { id: 'run', label: 'Run' }, { id: 'skid', label: 'Stop' },
  { id: 'turn', label: 'Turn' }, { id: 'turnAround', label: 'Turn around' }, { id: 'jump', label: 'Jump' }, { id: 'doubleJump', label: 'Double jump' },
  { id: 'land', label: 'Land' }, { id: 'attack1', label: 'Hit 1' }, { id: 'attack2', label: 'Hit 2' },
  { id: 'attack3', label: 'Hit 3' }, { id: 'low', label: 'Down + attack' },
  { id: 'rise', label: 'Up + attack' }, { id: 'air', label: 'Air attack' },
  { id: 'sky', label: 'Up in air' }, { id: 'dive', label: 'Down in air' }, { id: 'hit', label: 'Get hit' }, { id: 'hitBehind', label: 'Hit from behind' },
  { id: 'launched', label: 'Knocked flying' }, { id: 'ko', label: 'Beaten' }, { id: 'win', label: 'Win' },
  { id: 'goodSport', label: 'Good sport' }, { id: 'faces', label: 'Faces' },
];

/**
 * The faces in the order `faceStretches` shows them: the stretch each is in and
 * how far into it the face is at its fullest (seconds, or the first blink, or
 * the stretch's last frame).
 */
export const FACES: readonly { stretch: string; label: string; at: number | 'blink' | 'end' }[] = [
  { stretch: 'blink', label: 'Blink', at: 'blink' }, { stretch: 'glare', label: 'Glare', at: 0.7 },
  { stretch: 'wince', label: 'Wince', at: 3 * FRAME }, { stretch: 'wide', label: 'Wide eyes', at: 0.5 },
  { stretch: 'happy', label: 'Happy', at: 1.3 }, { stretch: 'beaten', label: 'Beaten', at: 'end' },
];

/** The frame of `faceStretches(id)` at which `face` is at its fullest. */
export function facePeak(id: string, script: readonly Stretch[], face: (typeof FACES)[number]): number {
  let start = 0;
  for (const stretch of script) {
    const n = Math.max(1, Math.round(stretch.seconds / FRAME));
    if (stretch.name === face.stretch) {
      if (face.at === 'end') return start + n - 1;
      if (face.at !== 'blink') return start + Math.min(n - 1, Math.round(face.at / FRAME));
      // The middle of the first blink: the persona blinks on its own clock.
      const o = emptyOverlay();
      const input = emptyInput();
      const persona = personaFor(id);
      let best = 0;
      let shut = Infinity;
      for (let i = 0; i < n; i += 1) {
        input.time = i * FRAME;
        const eye = computeOverlay(o, persona, input).eye;
        if (eye < shut - 1e-6) { shut = eye; best = i; }
      }
      return start + best;
    }
    start += n;
  }
  throw new Error(`no ${face.stretch} in the faces of ${id}`);
}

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
    name: attack.poseId, seconds: total, blend: (_, pose) => attackBlend(pose, SWING_BLEND),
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
function launched(): Stretch[] {
  const v = 10;
  const g = -GRAVITY;
  const air = 2 * v / g;
  return [
    { name: 'tumble', seconds: air, blend: frame => (frame < 4 ? HIT_FOLD_BLEND : BLEND),
      pose: t => withBody(poseTumble(t - air), -9, v - g * t), y: t => v * t - g * t * t / 2 },
    // The fight's landing lag (LANDING_LAG) is the get-up.
    { name: 'landing', seconds: 0.15, pose: t => withBody(poseLanding(t), 0, 0) },
  ];
}

/** Beaten on the stage: the defeat plays out and holds. */
function beaten(id: string): Stretch {
  return { name: 'ko', seconds: defeatSeconds(id) + 0.8, blend: frame => (frame < 4 ? HIT_FOLD_BLEND : BLEND),
    pose: t => withBody(poseKO(t), 0, 0) };
}

/**
 * Each face in turn, held long enough to read: standing through a blink, the
 * glare of a windup, the wince of a hit, wide eyes flying, the win's happy
 * squint, and struck down and beaten.
 */
export function faceStretches(id: string): Stretch[] {
  const [tumble, landing] = launched();
  return [
    { ...idle(personaFor(id).blink + 0.4), name: 'blink' },
    { name: 'glare', seconds: 0.9, pose: t => withBody(poseWindup('slam', t), 0, 0) },
    idle(0.3),
    { ...struck(0.35, -3), name: 'wince' },
    idle(0.3),
    { ...tumble!, name: 'wide' },
    landing!,
    idle(0.3),
    { name: 'happy', seconds: 1.6, blend: () => 1, pose: t => ({ motion: { kind: 'victory', time: t } }) },
    idle(0.4),
    struck(0.35, -3),
    { ...beaten(id), name: 'beaten' },
  ];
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
    // Standing, the body turns to face left and back: the way round a turn goes.
    case 'turnAround': return [idle(0.4), { ...idle(0.9), facing: -1 }, idle(0.9)];
    case 'jump': return [idle(0.3), ...flight(def, 2), { name: 'land', seconds: 0.6, pose: t => withBody(poseIdle(t), 0, 0) }];
    case 'doubleJump': return [idle(0.3), ...flight(def, 0, 0.25), { name: 'land', seconds: 0.6, pose: t => withBody(poseIdle(t), 0, 0) }];
    case 'land': return [...flight(def, 0).slice(1), { name: 'land', seconds: 0.8, pose: t => withBody(poseIdle(t), 0, 0) }];
    case 'attack1': case 'attack2': case 'attack3': case 'low': case 'air': case 'rise': case 'sky': case 'dive': {
      const attack = move === 'low' || move === 'air' || move === 'rise' || move === 'sky' || move === 'dive' ? def.routes![move] : def.combo[Number(move.slice(-1)) - 1]!;
      const clip = swing(attack);
      const airborne = move === 'sky' || move === 'dive' || move === 'air';
      const hop = airborne ? def.jumpVel : attack.hop ?? 0;
      const lead = airborne ? move === 'dive' ? .29 : .13 : 0;
      const height = (t: number) => {
        const dive = attack.dive && t >= attack.windup ? attack.dive : 0;
        const start = (dive ? attack.windup : t) + lead;
        const elapsed = t + lead - start;
        return Math.max(0, hop * start + GRAVITY * start * start / 2 - dive * elapsed + GRAVITY * elapsed * elapsed / 2);
      };
      const parts: Stretch[] = [idle(.3)];
      if (lead) parts.push({ ...flight(def, 0)[0]!, seconds: lead });
      parts.push({ ...clip, y: height,
        pose: t => withBody(clip.pose(t), airborne ? 0 : attack.stride ?? 0, (height(t + FRAME) - height(t)) / FRAME),
      });
      if (height(clip.seconds) > 0) {
        const vy = attack.dive
          ? -attack.dive + GRAVITY * (clip.seconds - attack.windup)
          : hop + GRAVITY * (lead + clip.seconds);
        const fallTime = (-vy - Math.sqrt(vy * vy - 2 * GRAVITY * height(clip.seconds))) / GRAVITY;
        parts.push({ name: 'fall', seconds: fallTime, y: t => height(t + clip.seconds),
          pose: t => withBody(poseFall(t), 0, vy + GRAVITY * t) });
      }
      return [...parts, idle(.5)];
    }
    case 'hit': return [idle(0.3), struck(0.35, -3), idle(0.6)];
    case 'hitBehind': return [idle(0.3), struck(0.35, 3), idle(0.6)];
    case 'launched': return [idle(0.3), ...launched(), idle(0.8)];
    case 'ko': return [idle(0.3), struck(0.35, -3), beaten(def.id)];
    case 'win': return [{ name: 'win', seconds: 5.6, blend: () => 1, pose: t => ({ motion: { kind: 'victory', time: t } }) }];
    case 'goodSport': return [{ name: 'good sport', seconds: 3, blend: () => 1, pose: t => poseGoodSport(t) }];
    case 'faces': return faceStretches(def.id);
  }
}

/**
 * A fight's worth of states in the order a real fight joins them: stand, run,
 * skid, turn, jump, fall, land, double jump, each combo hit, get hit, get
 * launched, land, win and good sport.
 */
export function fightScript(def: CharacterDef): Stretch[] {
  const order: MoveId[] = ['idle', 'run', 'skid', 'turn', 'jump', 'doubleJump', 'attack1', 'attack2', 'attack3', 'low', 'rise', 'air', 'sky', 'dive',
    'hit', 'hitBehind', 'launched', 'win', 'goodSport', 'ko'];
  return order.flatMap(move => moveStretches(def, move));
}

// Bosses and enemies, drawn as their entities draw them. The timings are the
// bosses' own (src/entities/bosses/*.ts, before any enrage) and each enemy's
// AttackDef and telegraph (src/data/enemies.ts); a boss's pose joins come from
// `BossPoseJoin`, an enemy's telegraph and swing from Mob's own pose choice.

export interface BossMove { id: string; label: string }

const stand = (seconds: number): Stretch => idle(seconds);

/** A run of boss frames: `pose(t, p)` with `p` the share of the stretch gone, joined as Boss draws it. */
function bossStretch(join: BossPoseJoin, name: string, seconds: number, pose: (t: number, p: number) => Pose,
  y?: (t: number) => number): Stretch {
  return { name, seconds, pose: t => pose(t, Math.min(1, (t + FRAME) / seconds)), blend: (_frame, drawn) => join.blend(drawn, 1), y };
}

/** A fighter-drawn stretch inside a boss script still tells the join what was drawn. */
function bossOwn(join: BossPoseJoin, stretch: Stretch): Stretch {
  const smooth = stretch.blend;
  return { ...stretch, blend: (frame, drawn) => { join.blend(drawn, 1); return smooth?.(frame, drawn) ?? BLEND; } };
}

const swingPose = (id: string, phase: number, vx = 0): Pose => withBody(poseAttack(id, phase), vx, 0);
const recoverStretch = (join: BossPoseJoin, seconds: number) => bossStretch(join, 'recover', seconds, t => withBody(poseRecover(t), 0, 0));

export const BOSS_MOVES: Readonly<Record<string, readonly BossMove[]>> = {
  lavaGolem: [{ id: 'idle', label: 'Stand' }, { id: 'punch', label: 'Punch' }, { id: 'volley', label: 'Lava volley' },
    { id: 'erupt', label: 'Erupt' }, { id: 'rampage', label: 'Rampage' }, { id: 'hitLight', label: 'Light hit' },
    { id: 'hitHeavy', label: 'Heavy hit' }, { id: 'ko', label: 'Beaten' }, { id: 'faces', label: 'Faces' }],
  skeletonKing: [{ id: 'idle', label: 'Stand' }, { id: 'combo', label: 'Slam, sweep, leap' }, { id: 'hitLight', label: 'Light hit' },
    { id: 'hitHeavy', label: 'Heavy hit' }, { id: 'ko', label: 'Beaten' }, { id: 'faces', label: 'Faces' }],
  giantGhost: [{ id: 'idle', label: 'Hover' }, { id: 'beam', label: 'Beam' }, { id: 'descend', label: 'Sink and rest' },
    { id: 'hitLight', label: 'Light hit' }, { id: 'hitHeavy', label: 'Heavy hit' }, { id: 'ko', label: 'Beaten' }, { id: 'faces', label: 'Faces' }],
  giantEagle: [{ id: 'idle', label: 'Perch' }, { id: 'fan', label: 'Feather fan' }, { id: 'swoop', label: 'Screech and swoop' },
    { id: 'hitLight', label: 'Light hit' }, { id: 'hitHeavy', label: 'Heavy hit' }, { id: 'ko', label: 'Beaten' }, { id: 'faces', label: 'Faces' }],
};

/** A boss's hitstun is cut to 0.35 s at most (Boss.onHit); a light tap is 0.1 s. */
function bossHit(seconds: number, push: number): Stretch {
  return { ...struck(seconds, push), name: seconds > 0.2 ? 'heavy hit' : 'light hit' };
}

/** The frames of one boss move, with standing before and after. */
export function bossStretches(id: string, move: string): Stretch[] {
  const join = new BossPoseJoin();
  const own = (stretch: Stretch) => bossOwn(join, stretch);
  const ghostHover = (seconds: number, from = 0) => bossStretch(join, 'hover', seconds,
    t => swingPose('cast', 0.18 + Math.sin((t + from) * 2.2) * 0.04));
  const hitMoves = (): Stretch[] | null => {
    if (move === 'hitLight') return [own(stand(0.3)), own(bossHit(0.1, -1.5)), own(stand(0.6))];
    if (move === 'hitHeavy') return [own(stand(0.3)), own(bossHit(0.35, -4.8)), own(stand(0.6))];
    if (move === 'ko') return [own(stand(0.3)), own(bossHit(0.35, -4.8)), own(beaten(id))];
    return null;
  };
  if (move === 'faces') return faceStretches(id).map(own);
  const shared = hitMoves();
  if (shared) return id === 'giantGhost' ? [ghostHover(0.3), ...shared.slice(1)] : shared;
  switch (id) {
    case 'lavaGolem':
      switch (move) {
        case 'punch': return [own(stand(0.3)), bossStretch(join, 'punch windup', 0.55, (_t, p) => swingPose('slam', p * 0.32)),
          bossStretch(join, 'punch', 0.26, (_t, p) => swingPose('slam', 0.35 + p * 0.4)), recoverStretch(join, 1.1), own(stand(0.5))];
        case 'volley': return [own(stand(0.3)), bossStretch(join, 'volley windup', 0.6, (_t, p) => swingPose('cast', p * 0.3)),
          bossStretch(join, 'volley', 0.5, (_t, p) => swingPose('cast', 0.32 + p * 0.5)), recoverStretch(join, 1.1), own(stand(0.5))];
        case 'erupt': return [own(stand(0.3)), bossStretch(join, 'erupt windup', 0.85, (_t, p) => swingPose('slam', p * 0.3)),
          bossStretch(join, 'erupt', 0.4, (_t, p) => swingPose('slam', 0.4 + p * 0.45)), recoverStretch(join, 1.1), own(stand(0.5))];
        case 'rampage': return [own(stand(0.3)), bossStretch(join, 'rampage windup', 0.7, (_t, p) => swingPose('lunge', p * 0.3)),
          bossStretch(join, 'rampage', 1.25, (_t, p) => swingPose('lunge', 0.4 + p * 0.4, 10.5)), recoverStretch(join, 1.1), own(stand(0.5))];
        default: return [own(stand(4))];
      }
    case 'skeletonKing': {
      if (move !== 'combo') return [own(stand(4))];
      const g = -GRAVITY;
      const v = 14.5;
      const air = 2 * v / g;
      return [own(stand(0.3)),
        bossStretch(join, 'slam windup', 0.7, (_t, p) => swingPose('slam', p * 0.32)),
        bossStretch(join, 'slam', 0.28, (_t, p) => swingPose('slam', 0.35 + p * 0.36)),
        bossStretch(join, 'sweep windup', 0.24, (_t, p) => swingPose('slash', p * 0.28)),
        bossStretch(join, 'sweep', 0.32, (_t, p) => swingPose('slash', 0.3 + p * 0.46)),
        bossStretch(join, 'leap windup', 0.58, (_t, p) => swingPose('slam', p * 0.25)),
        bossStretch(join, 'leap', air, t => withBody(v - g * t >= 0 ? poseJump() : poseFall(), 0, v - g * t), t => v * t - g * t * t / 2),
        bossStretch(join, 'landing', 0.24, (_t, p) => swingPose('slam', 0.45 + p * 0.42)),
        recoverStretch(join, 1.5), own(stand(0.5))];
    }
    case 'giantGhost':
      switch (move) {
        case 'beam': return [ghostHover(0.6), bossStretch(join, 'beam warning', 0.8, (_t, p) => swingPose('cast', p)),
          bossStretch(join, 'beam', 0.16, (_t, p) => swingPose('shoot', 0.5 + p * 0.3)), ghostHover(0.8)];
        case 'descend': return [ghostHover(0.4), bossStretch(join, 'sink', 0.72, () => withBody(poseFall(), 0, -2)),
          bossStretch(join, 'resting', 4, () => withBody(poseLanding(), 0, 0)), ghostHover(0.72)];
        default: return [ghostHover(4)];
      }
    case 'giantEagle':
      switch (move) {
        case 'fan': return [own(stand(0.3)), bossStretch(join, 'fan', 0.55, () => swingPose('shoot', 0.3)),
          bossStretch(join, 'fan', 0.65, () => swingPose('shoot', 0.44)), own(stand(0.5))];
        case 'swoop': return [own(stand(0.3)), bossStretch(join, 'screech', 0.55, (_t, p) => swingPose('cast', 0.45 + p * 0.18)),
          bossStretch(join, 'swoop warning', 0.7, (_t, p) => swingPose('swoop', p * 0.28)),
          bossStretch(join, 'swoop', 0.65, t => swingPose('swoop', 0.28 + (t / 1.35) * 0.58, 22)),
          bossStretch(join, 'rest', 3, () => withBody(poseLanding(), 0, 0)), own(stand(0.5))];
        default: return [own(stand(4))];
      }
  }
  return [own(stand(4))];
}

/** Every boss move in a row, for the rig tests (the faces on their own: a beaten body never stands again). */
export function bossScript(id: string): Stretch[] {
  return (BOSS_MOVES[id] ?? []).filter(move => move.id !== 'faces').flatMap(move => bossStretches(id, move.id));
}

export const ENEMY_MOVES: readonly BossMove[] = [
  { id: 'idle', label: 'Stand' }, { id: 'attack', label: 'Telegraph and attack' }, { id: 'hit', label: 'Get hit' },
  { id: 'launched', label: 'Knocked flying' }, { id: 'ko', label: 'Beaten' }, { id: 'faces', label: 'Faces' },
];

/** An enemy's frames as Mob draws them: its telegraph coils, the swing starts from the coil. */
export function enemyStretches(def: EnemyDef, move: string): Stretch[] {
  const attack = def.attack;
  switch (move) {
    case 'attack': {
      const total = attack.windup + attack.active + attack.recover;
      return [stand(0.3),
        { name: 'telegraph', seconds: def.brain.telegraphTime, pose: t => withBody(poseWindup(attack.poseId, t), 0, 0) },
        { name: attack.poseId, seconds: total, blend: (_, pose) => attackBlend(pose, SWING_BLEND),
          pose: t => fromCoil(withBody(poseAttack(attack.poseId, Math.min(1, t / total), attack), 0, 0)) },
        stand(0.6)];
    }
    case 'hit': return [stand(0.3), struck(0.3, -3), stand(0.6)];
    case 'launched': return [stand(0.3), ...launched(), stand(0.8)];
    case 'ko': return [stand(0.3), struck(0.3, -3), beaten(def.id)];
    case 'faces': return faceStretches(def.id);
    default: return [stand(4)];
  }
}

export function enemyScript(def: EnemyDef): Stretch[] {
  return ENEMY_MOVES.filter(move => move.id !== 'faces').flatMap(move => enemyStretches(def, move.id));
}
