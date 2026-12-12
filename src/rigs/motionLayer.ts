/**
 * The motion layer: who each fighter is when they move, and what their body
 * does on top of the approved motion studies (`mockup/styles/motion.ts`).
 *
 * Everything here is a pure function of the state a pose is given (time in
 * the state, attack phase, velocity, seconds since a hit or a landing), so a
 * rolled back fight draws the same thing. Values are in semantic units:
 * `lean` and every `pitch` are + forward / down, `yaw` is + toward the camera,
 * an arm `swing` is + forward and up, `bend` is + more bent, `follow` is +
 * when a cape, scarf, tail or ear trails behind. `ApprovedRig` measures, per
 * rig, which way each joint has to turn to make those signs true.
 */
import { COIL, type PoseMotion } from './poses';

export type WinStyle = 'pump' | 'twirl' | 'roar' | 'cocky' | 'hop' | 'float' | 'flex' | 'rocket';
export type SportStyle = 'wave' | 'bow' | 'clap' | 'nod';
export type Fidget = 'twitch' | 'stretch' | 'roll' | 'hat' | 'paw' | 'twirl' | 'float' | 'stomp' | 'none';
/**
 * What keeps a body alive while it stands: a fighter's ready bob, and each
 * boss and enemy its own (the golem heaves and drips, a ghost drifts and
 * billows, the eagle shifts and ruffles, the king rattles and postures, a
 * slime wobbles, magma bubbles, a small eagle flaps, the captain swaggers).
 */
export type Life = 'none' | 'pulse' | 'heave' | 'drift' | 'ruffle' | 'rattle' | 'wobble' | 'bubble' | 'flutter' | 'swagger';
/** How it goes down when beaten on the stage. */
export type Defeat = 'sit' | 'crumble' | 'topple' | 'fade' | 'flop' | 'splat' | 'collapse';

export interface Persona {
  /** 0 light and quick, 1 big and heavy. */
  heavy: number;
  /** Idle breaths per second. */
  breath: number;
  /** Hop on the toes while standing (units), and hops per second. */
  bounce: number;
  bounceRate: number;
  /** Floats this high above the ground while standing (units); 0 for walkers. */
  hover: number;
  /** How far the stance leans forward (rad); below 0 leans back. */
  stance: number;
  fidget: Fidget;
  /** Seconds between fidgets. */
  every: number;
  run: { lean: number; bob: number; drive: number; twist: number };
  /** How much bigger than the study a swing is drawn (1 = as the study). */
  attack: number;
  /** A second jump turns a full forward flip. */
  flips: boolean;
  win: WinStyle;
  sport: SportStyle;
  /** Seconds between blinks. */
  blink: number;
  /** 0 to 1: keeps two fighters of the same kind from breathing in step. */
  seed: number;
  life: Life;
  /** How big the standing life is drawn (1 = as designed). */
  liveliness: number;
  /** How much bigger a windup is drawn than the study's (1 = as the study): bosses tell a hit from across the stage. */
  tell: number;
  /** A hit's power is drawn this many times larger (bosses take a short stun, so their hardest hits read as hard). */
  stagger: number;
  defeat: Defeat;
  /** The hand the good-sport gesture is made with: 0 the free hand, 1 the weapon hand. */
  sportHand: 0 | 1;
  /** A cast is a charge held to the end of its warning (the ghost's beam), not a throw. */
  charge: boolean;
}

const base = (heavy: number, seed: number): Persona => ({
  heavy, breath: 0.42 - heavy * 0.12, bounce: 0, bounceRate: 2, hover: 0, stance: 0.04, fidget: 'none',
  every: 4, run: { lean: 0.2, bob: 1, drive: 1, twist: 0.1 }, attack: 1.2, flips: heavy < 0.5,
  win: 'pump', sport: 'nod', blink: 3.6, seed, life: 'none', liveliness: 1, tell: 1, stagger: 1, defeat: 'sit', sportHand: 1,
  charge: false,
});
/** Enemies tell their swing more than a fighter, bosses most. */
const enemy = (heavy: number, seed: number): Persona => ({ ...base(heavy, seed), tell: 1.6, stagger: 1.2 });
const boss = (heavy: number, seed: number): Persona => ({ ...base(heavy, seed), tell: 2.2, stagger: 1.7 });

/** The eleven fighters, then enemies and bosses. */
export const PERSONAS: Readonly<Record<string, Persona>> = {
  // Fully charged: springs on the balls of the feet, twitches with static.
  volt: { ...base(0.35, 0.11), breath: 0.48, bounce: 0.035, bounceRate: 2.3, stance: 0.06, fidget: 'twitch', every: 3.4,
    run: { lean: 0.22, bob: 1, drive: 1.25, twist: 0.12 }, attack: 1.25, win: 'pump', sport: 'wave', blink: 3.1 },
  // Wind ninja: low and still, a long lean into the run.
  kaze: { ...base(0.1, 0.37), breath: 0.36, stance: 0.16, fidget: 'stretch', every: 4.2,
    run: { lean: 0.4, bob: 0.55, drive: 0.75, twist: 0.06 }, attack: 1.3, win: 'twirl', sport: 'bow', blink: 3.8, life: 'pulse', liveliness: 0.9 },
  // Big horns: slow heavy breaths, rolls his shoulders.
  grim: { ...base(0.85, 0.53), breath: 0.28, stance: 0.09, fidget: 'roll', every: 3.8,
    run: { lean: 0.16, bob: 1.5, drive: 1.1, twist: 0.16 }, attack: 1.35, win: 'roar', sport: 'nod', blink: 4.3, sportHand: 0 },
  // Neon gunslinger: leans back, tips the hat.
  ace: { ...base(0.25, 0.71), breath: 0.38, stance: -0.06, fidget: 'hat', every: 4.6,
    run: { lean: 0.2, bob: 0.8, drive: 1, twist: 0.1 }, attack: 1.2, win: 'cocky', sport: 'wave', blink: 3.5, life: 'pulse' },
  // Claws out: restless, bouncing, pawing.
  blaze: { ...base(0.4, 0.23), breath: 0.6, bounce: 0.045, bounceRate: 2.8, stance: 0.12, fidget: 'paw', every: 3,
    run: { lean: 0.3, bob: 1.3, drive: 1.3, twist: 0.1 }, attack: 1.3, win: 'hop', sport: 'clap', blink: 2.8 },
  // Star jumper: light on her feet, spins her hand with the star.
  nova: { ...base(0.2, 0.89), breath: 0.35, hover: 0.05, stance: 0, fidget: 'twirl', every: 4,
    run: { lean: 0.22, bob: 0.7, drive: 0.9, twist: 0.08 }, attack: 1.2, win: 'float', sport: 'wave', blink: 3.4, life: 'pulse' },
  // Now you see me: floats, drifts, glides into the run.
  shade: { ...base(0.12, 0.45), breath: 0.3, hover: 0.12, stance: 0.1, fidget: 'float', every: 5,
    run: { lean: 0.42, bob: 0.3, drive: 0.5, twist: 0.05 }, attack: 1.25, win: 'float', sport: 'bow', blink: 5, life: 'pulse' },
  // One piston punch: planted, heavy, a slow chest rise.
  titan: { ...base(0.95, 0.62), breath: 0.25, stance: 0.04, fidget: 'roll', every: 4.4,
    run: { lean: 0.12, bob: 1.6, drive: 1, twist: 0.14 }, attack: 1.4, win: 'flex', sport: 'nod', blink: 4.8, life: 'pulse', sportHand: 0 },
  // Blast off: bounces like a spring, never still.
  comet: { ...base(0.08, 0.17), breath: 0.55, bounce: 0.05, bounceRate: 3, stance: 0.06, fidget: 'twitch', every: 3,
    run: { lean: 0.34, bob: 0.9, drive: 1.2, twist: 0.1 }, attack: 1.2, win: 'rocket', sport: 'wave', blink: 2.9, life: 'pulse', sportHand: 0 },
  // Chomp first: a hunter's crouch, head forward.
  rex: { ...base(0.6, 0.31), breath: 0.5, bounce: 0.02, bounceRate: 1.6, stance: 0.18, fidget: 'paw', every: 3.6,
    run: { lean: 0.3, bob: 1.4, drive: 1.1, twist: 0.12 }, attack: 1.35, win: 'roar', sport: 'clap', blink: 3.3 },
  // Snow-bro: a big easy sway from foot to foot.
  frost: { ...base(0.7, 0.79), breath: 0.3, stance: 0.03, fidget: 'stomp', every: 4,
    run: { lean: 0.14, bob: 1.5, drive: 1, twist: 0.15 }, attack: 1.3, win: 'hop', sport: 'clap', blink: 4, life: 'pulse' },
  // Enemies and bosses: their size sets the weight; ghosts float.
  skeleton: { ...enemy(0.2, 0.14), fidget: 'twitch', every: 3.2, stance: 0.1, win: 'pump', life: 'rattle', liveliness: 0.7, defeat: 'collapse' },
  captain: { ...enemy(0.45, 0.66), fidget: 'hat', every: 4.4, stance: -0.04, win: 'cocky', life: 'swagger', defeat: 'sit' },
  slime: { ...enemy(0.25, 0.28), bounce: 0.05, bounceRate: 1.8, life: 'wobble', defeat: 'splat' },
  slimeSmall: { ...enemy(0.08, 0.74), bounce: 0.06, bounceRate: 2.6, life: 'wobble', defeat: 'splat' },
  magmaSlime: { ...enemy(0.6, 0.5), bounce: 0.04, bounceRate: 1.4, life: 'bubble', defeat: 'splat' },
  magmaSlimeSmall: { ...enemy(0.18, 0.93), bounce: 0.05, bounceRate: 2.4, life: 'bubble', defeat: 'splat' },
  ghost: { ...enemy(0.15, 0.39), hover: 0.12, fidget: 'float', every: 4.8, life: 'drift', liveliness: 0.7, defeat: 'fade' },
  frostGhost: { ...enemy(0.25, 0.58), hover: 0.1, fidget: 'float', every: 5.2, life: 'drift', liveliness: 0.7, defeat: 'fade' },
  miniEagle: { ...enemy(0.1, 0.07), hover: 0.08, life: 'flutter', defeat: 'flop' },
  zapDrone: { ...base(0.18, 0.84), hover: 0.08 },
  miniDragon: { ...base(0.3, 0.26), hover: 0.06, fidget: 'paw', every: 3.4 },
  ghostBuddy: { ...base(0.1, 0.48), hover: 0.1 },
  skeletonKing: { ...boss(0.85, 0.35), breath: 0.26, stance: 0.06, fidget: 'roll', every: 3.6, attack: 1.3, win: 'roar', life: 'rattle', defeat: 'topple' },
  giantGhost: { ...boss(0.8, 0.82), breath: 0.22, hover: 0.18, fidget: 'float', every: 4.5, attack: 1.25, life: 'drift', defeat: 'fade', charge: true },
  giantEagle: { ...boss(0.75, 0.19), breath: 0.3, stance: 0.08, fidget: 'none', every: 3.2, attack: 1.25, life: 'ruffle', defeat: 'flop' },
  lavaGolem: { ...boss(1, 0.57), breath: 0.2, stance: 0.05, fidget: 'none', every: 4.2, attack: 1.3, win: 'roar', life: 'heave', defeat: 'crumble' },
  // The director uses these defeat timings to land the name card.
  galeCrab: { ...boss(0.8, 0.42), defeat: 'sit' },
  bellBloom: { ...boss(0.7, 0.17), defeat: 'collapse' },
  orbitOwl: { ...boss(0.9, 0.76), defeat: 'flop' },
};

export function personaFor(id: string, weight = 0.4): Persona {
  return PERSONAS[id] ?? base(weight, (id.length * 0.137) % 1);
}

/** The approved studies a pose can be drawn from. */
export type StudyName = 'ready' | 'run' | 'attack' | 'jump' | 'hit' | 'victory';

export interface MotionInput {
  kind: PoseMotion['kind'];
  /** Seconds in the state (a hit counts up from below zero). */
  time: number;
  /** Attack: 0 to 1 with the swing landing at 0.3 and recovery from 0.65. */
  phase: number;
  /** Run speed against top speed. */
  speed: number;
  /** Forward (along the facing) and upward velocity, units per second. */
  vx: number;
  vy: number;
  /** Seconds since the hit landed (hit, tumble, KO). */
  age: number;
  /** 0 to 1: how hard the last hit was. */
  power: number;
  /** The last hit pushed the fighter forward (it came from behind). */
  fromBehind: boolean;
  /** Seconds since the feet came down from a jump or fall; below zero if not. */
  landed: number;
  /** Seconds since the body stood up from a get-up; below zero if not. */
  rose: number;
  /** A jump made in the air. */
  airJump: boolean;
  /** Attack move id (poses.ts names). */
  poseId: string;
  /** The run study's phase this frame (0 to 1, footfalls at 0 and 0.5). */
  stride: number;
  /** A study phase the caller named (the Character Lab, a boss pattern): drawn as given. */
  fixed: number | null;
}

export function emptyInput(): MotionInput {
  return { kind: 'ready', time: 0, phase: 0, speed: 0, vx: 0, vy: 0, age: 0, power: 0, fromBehind: false,
    landed: -1, rose: -1, airJump: false, poseId: '', stride: 0, fixed: null };
}

export interface Arm { swing: number; bend: number }
/**
 * What the face shows, each 0 to 1. The rig draws it with the parts the model
 * already has (brows, mouth, the slant of the eyes), or with the head where it
 * has none of them.
 */
export interface Face {
  /** Brows down and in, eyes slanted: the windup. */
  glare: number;
  /** Brows up and in, mouth open: struck. */
  wince: number;
  /** Brows high, mouth round: flying. */
  wide: number;
  /** Brows up, mouth wide: the win. */
  happy: number;
  /** Brows low, mouth small: beaten. */
  shut: number;
}
/** `lift` + brings the thigh forward and up, `bend` + folds the knee. */
export interface Leg { lift: number; bend: number }
export interface Overlay {
  /** Whole-body lean about the feet (+ forward). */
  lean: number;
  /** Whole-body rise above the ground (units, never below 0). */
  lift: number;
  /** Height scale (< 1 squash, > 1 stretch) and length scale along the facing; volume is kept. */
  sy: number;
  sx: number;
  /** Whole-body turn about the middle of the body (+ forward roll), and about the vertical. */
  spin: number;
  twirl: number;
  torso: { pitch: number; yaw: number; roll: number };
  head: { pitch: number; yaw: number; roll: number };
  arms: [Arm, Arm];
  legs: [Leg, Leg];
  /** Draws the study's own arm, chest and head angles this much bigger (1 = as authored). */
  boost: number;
  follow: number;
  /** Eye height (1 open, 0 shut, above 1 wide): the layer draws the eyes, the study does not. */
  eye: number;
  face: Face;
  /** The weapon hand cocks back (+) and snaps through (-). */
  wrist: number;
}

export function emptyOverlay(): Overlay {
  return { lean: 0, lift: 0, sy: 1, sx: 1, spin: 0, twirl: 0, torso: { pitch: 0, yaw: 0, roll: 0 },
    head: { pitch: 0, yaw: 0, roll: 0 }, arms: [{ swing: 0, bend: 0 }, { swing: 0, bend: 0 }],
    legs: [{ lift: 0, bend: 0 }, { lift: 0, bend: 0 }], boost: 1, follow: 0, eye: 1, wrist: 0,
    face: { glare: 0, wince: 0, wide: 0, happy: 0, shut: 0 } };
}

const TAU = Math.PI * 2;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const ease = (v: number): number => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const frac = (v: number): number => v - Math.floor(v);
/** A smooth hump: 0 outside [a, b], 1 in the middle. */
export function bump(x: number, a: number, b: number): number {
  if (x <= a || x >= b) return 0;
  const s = Math.sin(Math.PI * (x - a) / (b - a));
  return s * s;
}
/** A struck spring: 1 at the start, swings a little past 0 and settles. */
export function settle(age: number, freq: number, damping: number): number {
  if (age <= 0) return 1;
  // Settled: exactly still, so a held pose holds bit for bit.
  if (damping * age > 16) return 0;
  return Math.exp(-damping * age) * (Math.cos(freq * age) + (damping / freq) * Math.sin(freq * age));
}
/** Dies away from 1 at `rate` per second; exactly 0 once gone. */
export function fade(age: number, rate: number): number {
  if (age <= 0) return 1;
  return rate * age > 16 ? 0 : Math.exp(-rate * age);
}
/** A kick: 0 at the start, peaks at 1, swings back a little and settles. */
export function kick(age: number, freq: number, damping: number): number {
  if (age <= 0 || damping * age > 16) return 0;
  const peak = Math.atan(freq / damping) / freq;
  const norm = Math.exp(-damping * peak) * Math.sin(freq * peak);
  return Math.exp(-damping * age) * Math.sin(freq * age) / norm;
}

/** 0 until `a`, eases to 1 by `b`, then exactly 1: a step a held pose can stop on. */
function by(t: number, a: number, b: number): number {
  return t <= a ? 0 : t >= b ? 1 : ease((t - a) / (b - a));
}

/** Seconds a blink takes; the eye is shut in its middle. */
const BLINK = 0.14;
function blinkAt(t: number, p: Persona): number {
  const cycle = t / p.blink + p.seed * 3.1;
  const local = frac(cycle) * p.blink;
  // Every third blink is a double blink.
  const double = Math.floor(cycle) % 3 === 2;
  return Math.max(bump(local, 0, BLINK), double ? bump(local, BLINK + 0.06, BLINK * 2 + 0.06) : 0);
}

/**
 * Which approved study draws this frame, at what phase (0 to 1) or study time.
 * `null` phase means drive by `time` seconds of the study.
 */
export interface StudyDrive { study: StudyName; phase: number | null; time: number }

export function studyDrive(out: StudyDrive, input: MotionInput): StudyDrive {
  const { kind, time } = input;
  out.phase = null;
  out.time = Math.max(0, time);
  switch (kind) {
    case 'ready':
      out.study = 'ready';
      if (input.landed >= 0 && input.landed < LAND_SETTLE) {
        // The jump study's landing: down into the bend and back up.
        out.study = 'jump';
        out.phase = 0.74 + 0.2 * ease(input.landed / LAND_SETTLE);
      }
      break;
    case 'goodSport':
      // The ready study keeps breathing under the gesture.
      out.study = 'ready';
      break;
    case 'run':
      out.study = 'run';
      out.time = Math.max(0, time) * Math.max(0, input.speed);
      break;
    case 'jump':
      out.study = 'jump';
      if (input.airJump) out.phase = 0.445;
      else if (time < TAKEOFF) out.phase = 0.12 + 0.1 * clamp01(time / TAKEOFF);
      else out.phase = 0.22 + 0.225 * clamp01(1 - input.vy / 15);
      break;
    case 'fall':
      out.study = 'jump';
      out.phase = 0.45 + 0.19 * clamp01(-input.vy / 16);
      break;
    case 'landing':
      out.study = 'jump';
      out.phase = 0.71 + 0.23 * ease(time / 0.15);
      break;
    case 'hit': {
      out.study = 'hit';
      const a = input.age;
      out.phase = a < 0.05 ? 0.09 : a < 0.15 ? 0.09 + 0.1 * (a - 0.05) / 0.1 : 0.19 + 0.3 * clamp01((a - 0.15) / 0.4);
      break;
    }
    case 'tumble':
      out.study = 'hit';
      out.phase = 0.07 + 0.08 * (0.5 + 0.5 * Math.sin(input.age * 17));
      break;
    case 'ko':
      // The stand, frozen: the defeat is drawn on top and holds dead still.
      out.study = 'ready';
      out.time = 0;
      break;
    case 'recover':
      out.study = 'ready';
      break;
    case 'attack':
      out.study = 'attack';
      out.phase = input.phase;
      break;
    case 'windup':
      out.study = 'attack';
      out.phase = coilPhase(input.time);
      break;
    case 'victory':
      out.study = 'victory';
      break;
  }
  if (input.fixed !== null && kind !== 'attack') out.phase = input.fixed;
  return out;
}

/** Seconds a telegraph takes to coil. */
const COIL_IN = 0.22;
export function coilPhase(time: number): number {
  return COIL * ease(time / COIL_IN);
}

const DEFEAT_SECONDS: Readonly<Record<Defeat, number>> = {
  sit: 1.6, crumble: 1.7, topple: 1.9, fade: 1.6, flop: 1.4, splat: 0.8, collapse: 1.1,
};
/** Seconds a defeat (`poseKO`) takes; from then on it holds dead still. */
export function defeatSeconds(id: string): number {
  return DEFEAT_SECONDS[personaFor(id).defeat];
}
/** A beaten body that lies on the floor rather than hangs in the air. */
export function defeatOnFloor(p: Persona): boolean {
  return p.defeat !== 'fade';
}

/** Seconds of the jump study's take-off crouch, drawn on the first frames of a jump. */
export const TAKEOFF = 4 / 60;
/** Seconds a landing bend lasts once the feet are down. */
export const LAND_SETTLE = 0.2;

/**
 * The layer on top of the study for this frame. Writes into `o` (reset first)
 * and returns it. Pure: the same input always draws the same body.
 */
export function computeOverlay(o: Overlay, p: Persona, input: MotionInput): Overlay {
  reset(o);
  const t = input.time;
  switch (input.kind) {
    case 'ready': idle(o, p, t, input); break;
    case 'run': run(o, p, input); break;
    case 'jump': jump(o, p, input); break;
    case 'fall': fall(o, p, input); break;
    case 'landing': getUp(o, p, t); break;
    case 'hit': hit(o, p, input); break;
    case 'tumble': tumble(o, p, input); break;
    case 'ko': defeat(o, p, input.age); break;
    case 'attack': attack(o, p, input.phase, t, input.poseId); break;
    case 'windup': attack(o, p, coilPhase(t), t, input.poseId); break;
    case 'recover': recover(o, p, t); break;
    case 'victory': victory(o, p, t); break;
    case 'goodSport': goodSport(o, p, t); break;
  }
  // A good sport's eyes are its own; a beaten body's stay as they fell.
  if (input.kind !== 'goodSport' && input.kind !== 'ko') o.eye *= 1 - blinkAt(t + p.seed * 7, p) * 0.95;
  if (o.lift < 0) o.lift = 0;
  return o;
}

function reset(o: Overlay): void {
  o.lean = 0; o.lift = 0; o.sy = 1; o.sx = 1; o.spin = 0; o.twirl = 0;
  o.torso.pitch = 0; o.torso.yaw = 0; o.torso.roll = 0;
  o.head.pitch = 0; o.head.yaw = 0; o.head.roll = 0;
  for (const arm of o.arms) { arm.swing = 0; arm.bend = 0; }
  for (const leg of o.legs) { leg.lift = 0; leg.bend = 0; }
  o.boost = 1; o.follow = 0; o.eye = 1; o.wrist = 0;
  const f = o.face;
  f.glare = 0; f.wince = 0; f.wide = 0; f.happy = 0; f.shut = 0;
}

function idle(o: Overlay, p: Persona, time: number, input: MotionInput): void {
  const t = time + p.seed * 13;
  const breath = Math.sin(TAU * p.breath * t);
  o.torso.pitch -= breath * 0.035 * (0.6 + p.heavy);
  o.sy *= 1 + breath * 0.012;
  o.lean += p.stance + Math.sin(TAU * 0.23 * t) * 0.025;
  // Never still: a small quick loop under the breath (down and forward, up and back),
  // pivoting on the feet. In any quarter second it goes more than a third of the way round,
  // so the head always travels and the slow sways above cannot flatten it into a pause. A
  // fighter with a ready bob gets the loop on that bob's own beat and phase: two loops at
  // nearby beats would cancel each other now and then, and the body would stop.
  const pulse = p.life === 'pulse';
  const loopAngle = pulse ? TAU * pulseRate(p) * (time + p.seed * 11) : TAU * 2 * t;
  const loop = (pulse ? 0.006 : 0.022) + 0.012 * p.heavy;
  o.lean += loop * Math.sin(loopAngle + (pulse ? PULSE_LEAD : Math.PI / 2));
  o.torso.pitch += 2.2 * loop * Math.sin(loopAngle);
  // A floating body has no feet to rock on: it bobs in the same loop instead.
  if (p.hover > 0) o.lift += 0.25 * p.hover * Math.sin(loopAngle);
  if (p.bounce > 0) {
    const hop = Math.abs(Math.sin(Math.PI * p.bounceRate * t));
    o.lift += p.bounce * hop;
    o.sy *= 1 + (hop - 0.5) * 0.05;
  }
  if (p.hover > 0) o.lift += p.hover * (1 + 0.35 * Math.sin(TAU * 0.55 * t));
  const cycle = frac(t / p.every);
  const f = bump(cycle, 0.55, 0.85);
  const local = clamp01((cycle - 0.55) / 0.3);
  switch (p.fidget) {
    case 'twitch': {
      // A little zap: shoulders jump, head shakes.
      const jolt = f * Math.sin(local * TAU * 3);
      o.arms[0].bend += 0.35 * f; o.arms[1].bend += 0.35 * f;
      o.head.yaw += 0.18 * jolt; o.torso.roll += 0.05 * jolt;
      o.lift += 0.03 * f;
      break;
    }
    case 'stretch':
      o.head.roll += 0.32 * Math.sin(local * TAU) * f;
      o.torso.yaw += 0.12 * f;
      break;
    case 'roll':
      o.torso.roll += 0.12 * Math.sin(local * TAU) * f;
      o.torso.pitch += 0.08 * f;
      o.arms[0].swing -= 0.25 * Math.sin(local * TAU) * f;
      o.arms[1].swing += 0.25 * Math.sin(local * TAU) * f;
      o.sy *= 1 - 0.025 * f;
      break;
    case 'hat':
      o.arms[1].swing += 2.2 * f; o.arms[1].bend += 1.5 * f;
      o.head.pitch += 0.16 * f;
      break;
    case 'paw':
      o.head.pitch += 0.12 * f;
      o.arms[1].swing += 0.9 * f * (0.6 + 0.4 * Math.sin(local * TAU * 2));
      o.arms[1].bend += 0.6 * f;
      o.lean += 0.06 * f;
      break;
    case 'twirl':
      o.arms[1].swing += (1 + 0.35 * Math.sin(local * TAU * 2)) * f;
      o.arms[1].bend += 0.5 * f;
      o.head.yaw += 0.2 * f;
      break;
    case 'float':
      o.lift += 0.06 * f;
      o.torso.yaw += 0.3 * Math.sin(local * TAU) * f;
      o.head.yaw += 0.35 * Math.sin(local * TAU) * f;
      break;
    case 'stomp': {
      const side = Math.sin(local * TAU);
      o.torso.roll += 0.1 * side * f;
      o.sy *= 1 - 0.04 * Math.abs(side) * f;
      break;
    }
    case 'none': break;
  }
  // A look at the crowd now and then.
  const glance = bump(frac(t / (p.every * 1.7) + 0.3), 0.1, 0.38);
  o.head.yaw += 0.42 * glance;
  o.head.pitch -= 0.06 * glance;
  o.head.pitch -= o.lean * 0.5;
  life(o, p, time, 1);
  // Up from a get-up: rises past straight and shakes it off.
  if (input.rose >= 0 && input.rose < 0.7) {
    const r = input.rose;
    o.sy *= 1 + 0.05 * kick(r, 14, 7) * (1 - p.heavy * 0.4);
    o.head.yaw += 0.24 * Math.sin(TAU * 3.2 * r) * bump(r, 0.06, 0.6);
    o.head.pitch -= 0.08 * bump(r, 0, 0.3);
  }
  // Sliding to a stop: lean back against the slide, arms out front.
  skid(o, input.vx, 0.6);
  landing(o, p, input.landed);
}

/** A ready bob's beat (per second): heavy bodies bob slower. */
function pulseRate(p: Persona): number {
  return 1.5 - 0.35 * p.heavy;
}

/** How far a ready bob's rock leads its rise and fall (radians), which makes the bob a small loop. */
const PULSE_LEAD = 1.1;

/** The standing life drawn `weight` strong (1 standing; less under a swing or a stagger). */
function life(o: Overlay, p: Persona, time: number, weight: number): void {
  if (p.life === 'none' || weight <= 0) return;
  const k = p.liveliness * weight;
  const t = time + p.seed * 11;
  switch (p.life) {
    case 'pulse': {
      // A fighter's ready bob: weight rocks on the feet, the guard hands bob, cloth sways.
      const rate = pulseRate(p);
      const b = Math.sin(TAU * rate * t);
      const c = Math.sin(TAU * rate * t + PULSE_LEAD);
      o.sy *= 1 + 0.02 * b * k;
      o.lean += 0.03 * c * k;
      o.torso.pitch += 0.05 * c * k;
      o.head.pitch -= 0.04 * b * k;
      o.arms[0].swing += 0.12 * c * k;
      o.arms[1].swing += 0.12 * Math.sin(TAU * rate * t + 2.2) * k;
      o.arms[0].bend += 0.1 * b * k;
      o.arms[1].bend -= 0.1 * b * k;
      o.follow += 0.22 * c * k;
      break;
    }
    case 'heave': {
      // Slow deep breaths that lift the shoulders, weight rolling foot to foot, and a molten drip now and then.
      const breath = Math.sin(TAU * 0.45 * t);
      const sway = Math.sin(TAU * 0.2 * t);
      const dripAge = frac(t / 1.45) * 1.45;
      const dip = kick(dripAge, 18, 8);
      o.torso.pitch -= 0.13 * breath * k;
      o.sy *= 1 + (0.045 * breath - 0.035 * dip) * k;
      o.arms[0].swing += 0.24 * breath * k;
      o.arms[1].swing += 0.2 * breath * k;
      o.arms[0].bend += 0.18 * sway * k;
      o.arms[1].bend -= 0.18 * sway * k;
      o.torso.roll += 0.09 * sway * k;
      o.head.roll -= 0.06 * sway * k;
      o.lean += 0.04 * breath * k;
      o.head.pitch += (0.14 * dip - 0.08 * breath) * k;
      break;
    }
    case 'drift': {
      // Drifts up and down and side to side; arms and tail billow like cloth in water.
      const bob = Math.sin(TAU * 0.42 * t);
      const sway = Math.sin(TAU * 0.27 * t + 0.6);
      o.lift += p.hover * 0.7 * (1 + bob) * k;
      o.lean += 0.08 * sway * k;
      o.torso.roll += 0.07 * sway * k;
      o.torso.yaw += 0.1 * Math.sin(TAU * 0.19 * t) * k;
      o.arms[0].swing += 0.32 * Math.sin(TAU * 0.7 * t) * k;
      o.arms[1].swing += 0.32 * Math.sin(TAU * 0.7 * t + 1.4) * k;
      o.arms[0].bend += 0.22 * Math.sin(TAU * 0.7 * t + 0.8) * k;
      o.arms[1].bend += 0.22 * Math.sin(TAU * 0.7 * t + 2.2) * k;
      o.follow += 0.5 * Math.sin(TAU * 0.55 * t + 0.3) * k;
      o.head.roll += 0.08 * sway * k;
      break;
    }
    case 'ruffle': {
      // A big bird: shifts its weight, snaps its head round from look to look, and now and then shakes out its feathers.
      const shift = Math.sin(TAU * 0.33 * t);
      o.lean += 0.04 * shift * k;
      o.torso.roll += 0.05 * shift * k;
      const look = t / 0.85;
      const n = Math.floor(look);
      const from = LOOKS[((n - 1) % LOOKS.length + LOOKS.length) % LOOKS.length]!;
      const to = LOOKS[(n % LOOKS.length + LOOKS.length) % LOOKS.length]!;
      o.head.yaw += (from + (to - from) * ease((look - n) / 0.1)) * k;
      o.head.pitch += 0.06 * Math.sin(TAU * 0.5 * t) * k;
      const r = frac(t / 3.4) * 3.4;
      const shake = bump(r, 0, 0.6);
      const flutter = Math.sin(TAU * 7 * r);
      o.arms[0].swing += 0.5 * shake * k;
      o.arms[1].swing += 0.5 * shake * k;
      o.arms[0].bend += 0.25 * flutter * shake * k;
      o.arms[1].bend -= 0.25 * flutter * shake * k;
      o.torso.roll += 0.07 * flutter * shake * k;
      o.sy *= 1 + 0.04 * shake * k;
      o.follow += 0.35 * flutter * shake * k;
      // Seen from the side: the chest rises and falls with the weight shift, the folded wings with it.
      const heave = Math.sin(TAU * 0.33 * t + 1.2);
      o.torso.pitch += 0.07 * heave * k;
      o.head.pitch -= 0.05 * heave * k;
      o.sy *= 1 + 0.018 * heave * k;
      o.arms[0].swing += 0.12 * heave * k;
      o.arms[1].swing += 0.12 * heave * k;
      break;
    }
    case 'rattle': {
      // Bones: chest out and chin up, a slow proud sway, and a rattling shiver every so often.
      o.torso.pitch -= 0.06 * k;
      o.head.pitch -= 0.07 * k;
      const sway = Math.sin(TAU * 0.25 * t);
      o.torso.roll += 0.045 * sway * k;
      o.head.roll += 0.06 * Math.sin(TAU * 0.25 * t + 1) * k;
      const r = frac(t / 2.7) * 2.7;
      const shiver = bump(r, 0, 0.45);
      const buzz = Math.sin(TAU * 10 * r);
      o.torso.roll += 0.04 * buzz * shiver * k;
      o.head.roll += 0.07 * Math.sin(TAU * 10 * r + 1.3) * shiver * k;
      o.arms[0].bend += 0.14 * buzz * shiver * k;
      o.arms[1].bend -= 0.14 * buzz * shiver * k;
      o.sy *= 1 + 0.012 * Math.abs(buzz) * shiver * k;
      // Seen from the side: a slow proud bob, the jaw nodding against it and the arms swinging loose.
      const bob = Math.sin(TAU * 0.5 * t);
      o.torso.pitch += (0.05 * bob + 0.03 * buzz * shiver) * k;
      o.head.pitch -= (0.07 * Math.sin(TAU * 0.5 * t + 0.8) - 0.05 * Math.sin(TAU * 10 * r + 0.4) * shiver) * k;
      o.arms[0].swing += 0.16 * Math.sin(TAU * 0.5 * t + 0.4) * k;
      o.arms[1].swing -= 0.16 * Math.sin(TAU * 0.5 * t + 0.4) * k;
      o.sy *= 1 + 0.015 * bob * k;
      break;
    }
    case 'wobble': {
      // Jelly: squashes and stretches as it breathes, leaning this way and that.
      o.sy *= 1 + 0.06 * Math.sin(TAU * 1.3 * t) * k;
      o.sx *= 1 + 0.035 * Math.sin(TAU * 1.3 * t + 1.2) * k;
      o.lean += 0.05 * Math.sin(TAU * 0.65 * t) * k;
      break;
    }
    case 'bubble': {
      // Thick molten jelly: a slow wobble and a bubble rising through it now and then.
      o.sy *= 1 + 0.035 * Math.sin(TAU * 0.9 * t) * k;
      const r = frac(t / 1.7) * 1.7;
      o.sy *= 1 + 0.06 * kick(r, 20, 9) * k;
      o.lean += 0.03 * Math.sin(TAU * 0.45 * t) * k;
      o.head.pitch -= 0.05 * kick(r, 20, 9) * k;
      break;
    }
    case 'flutter': {
      // A small bird holding its place in the air: quick wingbeats, the body bobbing on each.
      const beat = Math.sin(TAU * 3 * t);
      o.arms[0].swing += 0.55 * beat * k;
      o.arms[1].swing += 0.55 * beat * k;
      o.lift += p.hover * 0.45 * Math.sin(TAU * 3 * t - 1) * k;
      o.head.pitch += 0.05 * beat * k;
      o.follow += 0.2 * beat * k;
      break;
    }
    case 'swagger': {
      // Leans back easy, rocks his shoulders, taps the sword hand.
      const sway = Math.sin(TAU * 0.5 * t);
      o.lean -= 0.03 * k;
      o.torso.roll += 0.05 * sway * k;
      o.torso.yaw += 0.08 * sway * k;
      o.head.roll -= 0.06 * sway * k;
      const tap = Math.max(0, Math.sin(TAU * t));
      o.arms[1].swing += 0.14 * tap * k;
      o.arms[1].bend += 0.16 * tap * k;
      break;
    }
  }
}

/** Where a big bird's head points between its quick looks (rad of turn). */
const LOOKS = [0, 0.36, -0.14, 0.24, -0.3, 0.1, 0.42];

function skid(o: Overlay, vx: number, from: number): void {
  if (Math.abs(vx) <= from) return;
  const s = clamp01((Math.abs(vx) - from) / 6) * Math.sign(vx);
  o.lean -= 0.32 * s;
  o.sy *= 1 - 0.05 * Math.abs(s);
  o.arms[0].swing += 0.55 * Math.abs(s);
  o.arms[1].swing += 0.55 * Math.abs(s);
  o.follow -= 0.35 * s;
  o.head.pitch += 0.12 * s;
}

function landing(o: Overlay, p: Persona, landed: number): void {
  if (landed < 0 || landed > 0.5) return;
  const squash = settle(landed, 24, 12) * (0.09 + 0.06 * p.heavy);
  o.sy *= 1 - squash;
  o.lean += 0.12 * fade(landed, 10);
  o.head.pitch += 0.16 * kick(landed - 0.03, 16, 9);
  o.follow -= 0.3 * kick(landed, 14, 7);
}

function run(o: Overlay, p: Persona, input: MotionInput): void {
  const sp = clamp01(input.speed / 1.1);
  const stride = input.stride;
  const contact = Math.cos(stride * TAU * 2);
  o.sy *= 1 - contact * 0.035 * p.run.bob * sp;
  o.lift += Math.max(0, -contact) * 0.025 * p.run.bob * sp;
  o.lean += p.run.lean * sp + 0.12 * (1 - ease(input.time / 0.2));
  o.torso.yaw += p.run.twist * Math.sin(stride * TAU) * sp;
  o.boost = 1 + (p.run.drive - 1) * sp;
  o.follow += 0.35 * sp + 0.06 * Math.sin(stride * TAU * 2);
  // Running one way while still sliding the other: skid, lean back, brace.
  if (input.vx < -0.5) {
    const s = clamp01((-input.vx - 0.5) / 6);
    o.lean -= (p.run.lean * sp + 0.38) * s;
    o.sy *= 1 - 0.06 * s;
    o.arms[0].swing += 0.6 * s;
    o.arms[1].swing += 0.6 * s;
    o.follow -= 0.75 * s;
    o.boost = 1 + (o.boost - 1) * (1 - s);
  }
  o.head.pitch -= o.lean * 0.55;
  o.head.yaw -= o.torso.yaw * 0.6;
  landing(o, p, input.landed);
}

function jump(o: Overlay, p: Persona, input: MotionInput): void {
  const up = clamp01(input.vy / 15);
  const apex = 1 - clamp01(Math.abs(input.vy) / 4);
  o.sy *= (1 + 0.12 * up * (1 - p.heavy * 0.5)) * (1 - 0.04 * apex);
  o.head.pitch -= 0.1 * up;
  // Brows up in the air.
  o.face.wide = 0.3;
  if (input.airJump) {
    if (p.flips) {
      // A full forward flip, tucked, over the second jump's rise.
      const turn = ease(input.time / 0.42);
      o.spin += TAU * turn;
      o.sy *= 1 - 0.07 * bump(turn, 0, 1);
    } else {
      // Big ones kick their legs and throw their arms up instead.
      o.arms[0].swing += 1.1 * bump(input.time, 0, 0.35);
      o.arms[1].swing += 1.1 * bump(input.time, 0, 0.35);
      o.sy *= 1 + 0.06 * bump(input.time, 0, 0.3);
    }
  } else {
    // Take-off: down into the spring, then shot out long with the arms thrown up.
    const t = input.time;
    const light = 1 - p.heavy * 0.5;
    const crouch = t < TAKEOFF ? 1 - t / TAKEOFF : 0;
    const spring = kick(t - TAKEOFF * 0.5, 15, 7);
    o.sy *= (1 - 0.13 * crouch * light) * (1 + 0.1 * spring * light);
    o.lean += 0.1 * crouch;
    o.head.pitch += 0.12 * crouch - 0.1 * spring;
    o.arms[0].swing += 0.9 * spring * light - 0.35 * crouch;
    o.arms[1].swing += 0.9 * spring * light - 0.35 * crouch;
    o.legs[0].bend += 0.45 * crouch;
    o.legs[1].bend += 0.45 * crouch;
    o.follow -= 0.4 * spring;
  }
}

function fall(o: Overlay, p: Persona, input: MotionInput): void {
  const down = clamp01(-input.vy / 16);
  o.sy *= 1 + 0.06 * clamp01(-input.vy / 20) * (1 - p.heavy * 0.4);
  o.boost = 1 + 0.12 * down;
  o.follow += 0.45 * down;
  o.head.pitch += 0.12 * down;
  o.arms[0].swing += 0.25 * down;
  o.arms[1].swing += 0.25 * down;
  o.face.wide = 0.3 + 0.2 * down;
}

/**
 * Up from a hard landing: down on one knee with a hand on it, then pushed up
 * (the stand that follows rises past straight and shakes it off, `idle`).
 */
function getUp(o: Overlay, p: Persona, t: number): void {
  const down = 1 - by(t, 0.02, 0.16);
  o.sy *= 1 - settle(t, 18, 10) * (0.1 + 0.05 * p.heavy);
  o.lean += 0.22 * down;
  o.torso.pitch += 0.28 * down;
  o.head.pitch += 0.12 * down + 0.15 * kick(t - 0.03, 14, 8);
  o.arms[0].swing += 0.55 * down;
  o.arms[0].bend += 0.7 * down;
  o.arms[1].swing -= 0.3 * down;
  o.legs[0].lift += 0.6 * down;
  o.legs[0].bend += 0.9 * down;
  o.legs[1].bend += 0.6 * down;
}

/**
 * A boss getting its breath back after a big swing: slumps in fast, heaves
 * for breath, and straightens slowly (still bowed when the next move starts).
 */
function recover(o: Overlay, p: Persona, t: number): void {
  const slump = by(t, 0, 0.14) * (0.45 + 0.55 * fade(t - 0.3, 1.3));
  const pant = Math.sin(TAU * 2.2 * t) * (0.5 + 0.5 * slump);
  o.torso.pitch += 0.34 * slump + 0.05 * pant;
  o.head.pitch += 0.24 * slump - 0.05 * pant;
  o.lean += 0.08 * slump;
  o.sy *= 1 - 0.05 * slump + 0.014 * pant;
  for (let i = 0; i < 2; i += 1) {
    o.arms[i]!.swing -= 0.22 * slump;
    o.arms[i]!.bend += 0.08 * pant;
    o.legs[i]!.lift += 0.18 * slump;
    o.legs[i]!.bend += 0.3 * slump;
  }
  o.eye = 1 - 0.35 * slump;
  o.face.shut = 0.35 * slump;
  life(o, p, t, 0.4);
}

function hit(o: Overlay, p: Persona, input: MotionInput): void {
  const a = input.age;
  const power = Math.min(1, input.power * p.stagger);
  // Folds away from where the hit came from: back for a hit from the front.
  const dir = input.fromBehind ? 1 : -1;
  const env = settle(a, 14, 6);
  // A rising blow opens the chest and leaves the feet behind. A downward
  // blow buckles the knees. Keep the initial direction through the recoil.
  const rise = Math.max(-1, Math.min(1, input.vy / 5)) * Math.max(0, env);
  o.torso.pitch -= rise * .25;
  o.head.pitch -= rise * .19;
  o.arms[0].swing -= .53 * rise;
  o.arms[1].swing += .32 * rise;
  o.legs[0].lift += .46 * Math.abs(rise);
  o.legs[1].bend += .73 * Math.max(0, -rise);
  o.sy *= 1 + .1 * rise;
  o.lean += dir * (0.12 + 0.3 * power) * env * (1 - p.heavy * 0.35);
  if (input.fromBehind) o.torso.pitch += 0.45 * Math.max(0, env);
  else o.torso.pitch -= 0.15 * power * env;
  o.sy *= 1 - 0.1 * (0.4 + power) * Math.max(0, env);
  o.head.pitch += dir * 0.32 * (0.4 + power) * kick(a - 0.02, 16, 7);
  o.boost = 1 + 0.5 * power * Math.max(0, env);
  o.eye = 0.25 + 0.75 * ease(a / 0.3);
  o.face.wince = 1 - ease((a - 0.12) / 0.4);
  o.follow -= dir * 0.5 * (0.4 + power) * env;
  skid(o, input.vx, 2.5);
}

function tumble(o: Overlay, p: Persona, input: MotionInput): void {
  const a = input.age;
  const power = Math.min(1, input.power * p.stagger);
  // Pushed back: a backward roll. From behind: forward. Spins faster the harder it was.
  const dir = input.fromBehind ? 1 : -1;
  const rate = 7 + 6 * power - p.heavy * 2;
  // Let the legs trail on a steep launch. Ease into the roll once the
  // fighter has cleared the follow-up, keeping side impacts immediate.
  const lift = ease((input.vy - 12) / 4);
  const roll = Math.max(0, a - 0.06 - lift * 0.21);
  const ramp = Math.min(roll, 0.09);
  o.spin += dir * rate * (roll - lift * ramp * (1 - ramp / 0.18));
  o.lean += dir * 0.3 * bump(a, 0, 0.12);
  for (let i = 0; i < 2; i += 1) {
    const side = i === 0 ? 1 : -1;
    o.arms[i]!.swing += 0.7 * Math.sin(a * 15 + side * 1.6);
    o.arms[i]!.bend += 0.35 + 0.3 * Math.sin(a * 11 + side);
  }
  o.head.pitch += 0.25 * Math.sin(a * 9);
  o.sy *= 1.05;
  o.boost = 1.35;
  o.eye = 1.3;
  o.face.wince = 1 - ease(a / 0.15);
  o.face.wide = ease(a / 0.15);
  o.follow += 0.5 * Math.sin(a * 22);
}

/**
 * Beaten on the stage, each its own way, ending in a pose that holds dead
 * still from `DEFEAT_SECONDS` on: every term below stops changing by then.
 */
function defeat(o: Overlay, p: Persona, age: number): void {
  // Past its length the defeat is drawn as at its last frame: held exactly, springs and all.
  const t = Math.min(age, DEFEAT_SECONDS[p.defeat]);
  const [legA, legB] = o.legs;
  const [armA, armB] = o.arms;
  switch (p.defeat) {
    case 'sit': {
      // Knocked back a step, down onto the seat, propped on the hands, head swimming.
      const back = bump(t, 0, 0.45);
      const sit = by(t, 0.15, 0.6);
      o.lean -= 0.28 * back + 0.14 * sit;
      legA.lift += 1.35 * sit; legB.lift += 1.2 * sit;
      legA.bend += 0.35 * sit; legB.bend += 0.55 * sit;
      armA.swing -= 0.75 * sit; armB.swing -= 0.75 * sit;
      armA.bend += 0.2 * sit; armB.bend += 0.2 * sit;
      o.sy *= 1 - 0.06 * settle(t - 0.55, 20, 9) * sit;
      const daze = bump(t, 0.55, 1.6);
      o.head.pitch += 0.22 * sit + 0.1 * Math.cos(TAU * 1.7 * t) * daze;
      o.head.roll += 0.2 * Math.sin(TAU * 1.7 * t) * daze;
      o.torso.roll += 0.06 * Math.sin(TAU * 1.7 * t - 0.6) * daze;
      o.eye = 1 - 0.7 * by(t, 0.1, 0.5);
      break;
    }
    case 'crumble': {
      // Staggers back, the knees give, and it slumps forward kneeling, knuckles down, its glow going out.
      const back = bump(t, 0, 0.5);
      const kneel = by(t, 0.3, 1.0);
      const slump = by(t, 0.6, 1.5);
      o.lean -= 0.14 * back;
      o.head.pitch -= 0.25 * back;
      armA.swing += 0.45 * back; armB.swing += 0.4 * back;
      legA.lift += 0.55 * kneel; legB.lift += 0.45 * kneel;
      legA.bend += 1.55 * kneel; legB.bend += 1.6 * kneel;
      o.lean += 0.42 * slump;
      o.torso.pitch += 0.6 * slump;
      o.head.pitch += 0.45 * slump;
      armA.swing += 0.95 * slump; armB.swing += 0.8 * slump;
      armA.bend += 0.25 * slump; armB.bend += 0.3 * slump;
      o.sy *= (1 - 0.04 * slump) * (1 - 0.05 * kick(t - 1.0, 18, 7));
      o.eye = 1 - 0.9 * by(t, 0.8, 1.6);
      break;
    }
    case 'topple': {
      // Staggers, drops to one knee, then topples face down, arms flung out ahead.
      const back = bump(t, 0, 0.55);
      const kneel = by(t, 0.35, 0.9) * (1 - by(t, 0.95, 1.6));
      const fall = by(t, 0.9, 1.55);
      o.lean -= 0.16 * back;
      o.head.roll += 0.25 * Math.sin(TAU * 2 * t) * back;
      armA.swing += 0.6 * back; armB.swing += 0.5 * back;
      legA.lift += 1.3 * kneel + 0.1 * fall; legA.bend += 1.4 * kneel + 0.2 * fall;
      legB.lift -= 0.2 * kneel; legB.bend += 1.5 * kneel + 0.2 * fall;
      o.torso.pitch += 0.3 * kneel + 0.15 * fall;
      o.head.pitch += 0.3 * kneel - 0.2 * fall;
      o.lean += 1.42 * fall;
      armA.swing += 1.3 * fall; armB.swing += 1.1 * fall;
      o.sy *= 1 - 0.05 * kick(t - 1.5, 20, 8);
      o.eye = 1 - 0.95 * by(t, 0.9, 1.4);
      break;
    }
    case 'fade': {
      // Spins once, rises, and hangs limp in the air, head lolling.
      const spin = by(t, 0, 0.75);
      const rise = by(t, 0.25, 1.3);
      o.twirl += TAU * spin;
      o.lift += 0.9 * rise;
      armA.swing += 2.1 * bump(t, 0, 0.8) - 0.35 * rise; armB.swing += 1.9 * bump(t, 0, 0.8) - 0.35 * rise;
      armA.bend += 0.15 * rise; armB.bend += 0.15 * rise;
      o.torso.pitch += 0.4 * rise;
      o.head.pitch += 0.5 * rise;
      o.head.roll += 0.35 * rise;
      o.sy *= 1 + 0.07 * rise;
      o.follow += 0.3 * rise;
      o.eye = 1 - 0.95 * by(t, 0.3, 0.9);
      break;
    }
    case 'flop': {
      // Flails, tumbles over onto its back, wings out and feet in the air.
      const flail = bump(t, 0, 0.7);
      const over = by(t, 0.2, 0.85);
      const flap = Math.sin(TAU * 4 * t) * flail;
      armA.swing += 0.9 * flap + 1.3 * by(t, 0.5, 1.05); armB.swing -= 0.9 * flap - 1.3 * by(t, 0.5, 1.05);
      o.head.roll += 0.3 * flap;
      o.spin -= (Math.PI / 2 + 0.05) * over;
      legA.lift += 0.9 * by(t, 0.4, 1.0); legB.lift += 0.75 * by(t, 0.4, 1.0);
      legA.bend += 0.6 * by(t, 0.4, 1.0); legB.bend += 0.5 * by(t, 0.4, 1.0);
      o.head.pitch -= 0.3 * over;
      o.sy *= 1 - 0.06 * kick(t - 0.85, 20, 8);
      o.eye = 1 - 0.95 * by(t, 0.6, 1.2);
      break;
    }
    case 'splat': {
      // Flattens into a puddle with a last wobble.
      const flat = by(t, 0, 0.25);
      o.sy *= 1 - 0.42 * flat + 0.06 * Math.sin(TAU * 3 * t) * bump(t, 0.2, 0.8);
      o.sx *= 1 + 0.25 * flat;
      o.eye = 1 - 0.9 * flat;
      break;
    }
    case 'collapse': {
      // The bones give: knees fold, it slumps, the skull lolls to one side.
      const fold = by(t, 0, 0.55);
      const slump = by(t, 0.3, 1.0);
      legA.lift += 0.5 * fold; legB.lift += 0.45 * fold;
      legA.bend += 1.5 * fold; legB.bend += 1.55 * fold;
      o.torso.pitch += 0.6 * slump;
      o.head.roll += 0.45 * slump;
      o.head.pitch += 0.3 * slump;
      armA.swing -= 0.3 * slump; armB.swing -= 0.2 * slump;
      o.eye = 1 - 0.95 * by(t, 0.2, 0.7);
      break;
    }
  }
  // The face goes as the eyes close.
  o.face.shut = clamp01((1 - o.eye) / 0.9);
}

/**
 * A swing on top of the attack study: the windup gathers fast and holds
 * (bosses and enemies rear back further and tremble so it reads across the
 * stage), the strike snaps in on the first active frames, the follow-through
 * eases off. `v` is the visual phase: the windup to 0.3, the strike to 0.65.
 */
function attack(o: Overlay, p: Persona, v0: number, time: number, poseId: string): void {
  const v = clamp01(v0);
  const spin = poseId === 'spin';
  const w = clamp01(v / 0.3);
  const s = clamp01((v - 0.3) / 0.35);
  const r = clamp01((v - 0.65) / 0.35);
  // Anticipation gathers on the very first frames, holds, and lets go the moment the swing starts.
  const wind = v < 0.3 ? 1 - (1 - w) * (1 - w) : 1 - ease(s * 5);
  // The strike snaps in on the first active frames, holds, and eases off into recovery.
  const strike = v < 0.3 ? 0 : v < 0.65 ? ease(s * 4) : 1 - ease(r * 1.6);
  const after = r > 0 ? kick(r * 0.6, 14, 6) : 0;
  const extra = p.attack - 1;
  const tell = (p.tell - 1) * wind;
  // The tell never boosts the study: an arm already raised overhead would turn on past it and hide the warning.
  o.boost = 1 + extra * (0.8 * wind + strike);
  o.sy *= (1 - 0.05 * wind - 0.035 * tell) * (1 - 0.03 * strike);
  o.lean += -0.06 * wind - 0.07 * tell + 0.1 * strike - 0.04 * after;
  o.torso.pitch -= 0.1 * tell;
  if (!spin) {
    o.sx *= 1 + 0.1 * strike * (1 - r);
    o.torso.yaw += -0.18 * wind + 0.22 * strike - 0.08 * after;
  }
  // Held at the top of the windup, a tremble builds until the swing lets go.
  const hold = ease((w - 0.7) / 0.25) * wind;
  const tremble = 0.03 * (p.tell - 1) * hold;
  o.torso.roll += tremble * Math.sin(TAU * 9 * time);
  o.head.roll += 0.7 * tremble * Math.sin(TAU * 9 * time + 1.3);
  o.head.yaw -= o.torso.yaw * 0.6;
  o.head.pitch -= o.lean * 0.5 + 0.06 * tell;
  o.wrist += 0.55 * wind - 0.4 * strike + 0.18 * after;
  o.follow += 0.3 * strike - 0.25 * after;
  // The rest of the body lets go of its windup over the last fifth of it, so the strike starts clean.
  const pre = v < 0.3 ? wind * (1 - ease((w - 0.8) / 0.2)) : 0;
  wholeBody(o, p, v, pre, strike, r, poseId, time);
  o.eye = p.tell > 1 ? 1 + 0.25 * Math.min(1, tell) - 0.2 * strike : 1 - 0.3 * Math.max(wind, strike);
  o.face.glare = Math.max(wind, 0.5 * strike);
  // A floating body keeps drifting through its swings; a walker's life quietens under them.
  life(o, p, time, (p.hover > 0 ? 1 : 0.5) * (1 - strike));
}

/**
 * The rest of the body joins a swing in one line. A walker sinks onto loaded
 * knees in the windup (heavier bodies squash and sit back more) and drives off
 * them into the strike, front knee bent and back leg long, leaning into the
 * hit; the free arm swings against the striking one. The bosses' slowest
 * warnings each get their own shape: the eagle sinks low and leans at its
 * target, the king coils its shoulders away from the sweep, and a held charge keeps
 * its arms out and shakes harder to the last frame.
 */
function wholeBody(o: Overlay, p: Persona, v: number, pre: number, strike: number, r: number, poseId: string, time: number): void {
  const spin = poseId === 'spin';
  const drive = strike * (1 - ease(r * 1.4));
  if (p.hover === 0) {
    const load = (0.2 + 0.18 * p.heavy) * pre * (spin ? 0.5 : 1);
    const [front, back] = o.legs;
    front.lift += load + 0.3 * drive;
    front.bend += 2 * load + 0.3 * drive;
    back.lift += load - 0.3 * drive;
    back.bend += 2 * load + 0.05 * drive;
    o.sy *= 1 - 0.06 * p.heavy * pre;
    o.lean += -0.06 * p.heavy * pre + 0.08 * (0.5 + p.heavy) * drive;
  }
  // Two-handed and spinning swings have no free arm.
  if (!spin && poseId !== 'slam' && poseId !== 'cast') {
    o.arms[0].swing += 0.3 * pre - 0.35 * drive;
    o.arms[0].bend += 0.3 * pre + 0.2 * drive;
  }
  if (p.tell <= 1) return;
  const tell = Math.min(1, p.tell - 1) * pre;
  switch (poseId) {
    case 'swoop': {
      // Sinks low on its legs, head down and leaning at its target, before the dive;
      // then stretches out long and head first into the dive itself.
      const dive = Math.min(1, p.tell - 1) * drive;
      o.sy *= (1 - 0.1 * tell) * (1 + 0.06 * dive);
      o.lean += 0.1 * tell + 0.16 * dive;
      o.head.pitch += 0.2 * tell + 0.12 * dive;
      break;
    }
    case 'slash':
      // Shoulders wound away from the sweep, the sword arm drawn back low.
      o.torso.yaw -= 0.3 * tell;
      o.arms[1].swing -= 0.5 * tell;
      o.lean -= 0.05 * tell;
      break;
    case 'cast':
      if (p.charge) {
        // The warning runs the whole cast past where the hover holds it (0.22): from there the
        // arms stay out and the shake grows to the last frame instead of throwing and recovering.
        const held = ease((v - 0.22) / 0.12);
        const grow = ease((v - 0.22) / 0.78);
        o.arms[0].swing += 0.4 * held; o.arms[1].swing += 0.4 * held;
        o.torso.roll += 0.07 * grow * Math.sin(TAU * 11 * time);
        o.head.roll += 0.05 * grow * Math.sin(TAU * 11 * time + 1.3);
        o.sy *= 1 + 0.06 * grow;
        o.lean -= 0.1 * held;
      }
      break;
  }
}

function victory(o: Overlay, p: Persona, t: number): void {
  const cycle = frac(t / 2.8);
  // The study's own celebrate envelope (build, hold, settle) over its 2.8 s loop.
  const on = cycle < 0.32 ? ease((cycle - 0.04) / 0.28) : cycle < 0.68 ? 1 : 1 - ease((cycle - 0.68) / 0.28);
  o.eye = 1 - 0.2 * on;
  o.face.happy = on;
  switch (p.win) {
    case 'pump':
      o.arms[1].swing += 0.45 * Math.sin(TAU * 2 * t) ** 2 * on;
      o.lift += 0.08 * Math.abs(Math.sin(TAU * t)) * on;
      o.torso.roll += 0.03 * Math.sin(t * 40) * on;
      o.head.pitch -= 0.1 * on;
      break;
    case 'twirl':
      o.twirl += TAU * ease(cycle / 0.3);
      o.lean += 0.08 * on;
      break;
    case 'roar':
      o.head.pitch -= 0.38 * on;
      o.torso.pitch -= 0.16 * on;
      o.boost = 1 + 0.3 * on;
      o.sy *= 1 + 0.04 * on - 0.03 * Math.abs(Math.sin(TAU * 2 * t)) * on;
      break;
    case 'cocky':
      o.lean -= 0.12 * on;
      o.head.roll += 0.15 * on;
      // Spins the pistol twice while the pose holds (whole turns, so it ends where it began).
      o.wrist += TAU * 2 * ease((cycle - 0.32) / 0.36);
      break;
    case 'hop': {
      const hop = Math.abs(Math.sin(TAU * t));
      o.lift += 0.34 * hop * on;
      o.sy *= 1 + (hop - 0.4) * 0.12 * on;
      break;
    }
    case 'float':
      o.lift += 0.28 * ease(cycle / 0.3) * (1 - ease((cycle - 0.75) / 0.25)) + 0.04 * Math.sin(TAU * t);
      o.twirl += TAU * ease((cycle - 0.1) / 0.5);
      break;
    case 'flex':
      o.sy *= 1 + 0.05 * on;
      o.boost = 1 + 0.25 * on;
      o.torso.roll += 0.1 * Math.sin(TAU * 0.7 * t) * on;
      o.torso.pitch -= 0.08 * on;
      break;
    case 'rocket': {
      const blast = bump(cycle, 0.05, 0.6);
      o.lift += 0.6 * blast;
      o.lean -= 0.1 * blast;
      o.follow += 0.6 * blast;
      o.sy *= 1 + 0.08 * blast;
      break;
    }
  }
}

function goodSport(o: Overlay, p: Persona, t: number): void {
  const on = ease(t / 0.35);
  // The gesture hand; a fighter who gestures with the free hand lets the weapon hang at the side.
  const hand = o.arms[p.sportHand];
  if (p.sportHand === 0) {
    o.arms[1].swing -= 0.35 * on;
    o.arms[1].bend += 0.15 * on;
  }
  switch (p.sport) {
    case 'wave': {
      hand.swing += 2.5 * on;
      hand.bend += (0.45 + 0.35 * Math.sin(TAU * 1.6 * t)) * on;
      o.torso.pitch += 0.1 * on;
      o.head.pitch += 0.06 * on + 0.05 * Math.sin(TAU * 0.8 * t) * on;
      o.head.yaw += 0.3 * on;
      break;
    }
    case 'bow': {
      const dip = on * (0.75 + 0.25 * Math.cos(TAU * 0.35 * t));
      o.torso.pitch += 0.5 * dip;
      o.head.pitch += 0.3 * dip;
      hand.swing += 0.7 * on;
      hand.bend += 1.6 * on;
      break;
    }
    case 'clap': {
      const clap = Math.abs(Math.sin(TAU * 1.4 * t));
      o.arms[0].swing += (1 + 0.2 * clap) * on;
      o.arms[1].swing += (1 + 0.2 * clap) * on;
      o.arms[0].bend += (0.8 + 0.5 * clap) * on;
      o.arms[1].bend += (0.8 + 0.5 * clap) * on;
      o.head.yaw += 0.3 * on;
      o.lift += 0.03 * clap * on * (1 - p.heavy);
      break;
    }
    case 'nod':
      o.torso.pitch += 0.22 * on;
      o.head.pitch += (0.2 + 0.15 * Math.sin(TAU * 0.9 * t)) * on;
      hand.swing += 0.9 * on;
      hand.bend += 1.9 * on;
      break;
  }
  o.eye = 1 - 0.25 * on;
  o.face.happy = 0.7 * on;
}
