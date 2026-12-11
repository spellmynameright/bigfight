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
import type { PoseMotion } from './poses';

export type WinStyle = 'pump' | 'twirl' | 'roar' | 'cocky' | 'hop' | 'float' | 'flex' | 'rocket';
export type SportStyle = 'wave' | 'bow' | 'clap' | 'nod';
export type Fidget = 'twitch' | 'stretch' | 'roll' | 'hat' | 'paw' | 'twirl' | 'float' | 'stomp' | 'none';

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
}

const base = (heavy: number, seed: number): Persona => ({
  heavy, breath: 0.42 - heavy * 0.12, bounce: 0, bounceRate: 2, hover: 0, stance: 0.04, fidget: 'none',
  every: 4, run: { lean: 0.2, bob: 1, drive: 1, twist: 0.1 }, attack: 1.2, flips: heavy < 0.5,
  win: 'pump', sport: 'nod', blink: 3.6, seed,
});

/** The eleven fighters, then enemies and bosses. */
export const PERSONAS: Readonly<Record<string, Persona>> = {
  // Fully charged: springs on the balls of the feet, twitches with static.
  volt: { ...base(0.35, 0.11), breath: 0.48, bounce: 0.035, bounceRate: 2.3, stance: 0.06, fidget: 'twitch', every: 3.4,
    run: { lean: 0.22, bob: 1, drive: 1.25, twist: 0.12 }, attack: 1.25, win: 'pump', sport: 'wave', blink: 3.1 },
  // Wind ninja: low and still, a long lean into the run.
  kaze: { ...base(0.1, 0.37), breath: 0.36, stance: 0.16, fidget: 'stretch', every: 4.2,
    run: { lean: 0.4, bob: 0.55, drive: 0.75, twist: 0.06 }, attack: 1.3, win: 'twirl', sport: 'bow', blink: 3.8 },
  // Big horns: slow heavy breaths, rolls his shoulders.
  grim: { ...base(0.85, 0.53), breath: 0.28, stance: 0.09, fidget: 'roll', every: 3.8,
    run: { lean: 0.16, bob: 1.5, drive: 1.1, twist: 0.16 }, attack: 1.35, win: 'roar', sport: 'nod', blink: 4.3 },
  // Neon gunslinger: leans back, tips the hat.
  ace: { ...base(0.25, 0.71), breath: 0.38, stance: -0.06, fidget: 'hat', every: 4.6,
    run: { lean: 0.2, bob: 0.8, drive: 1, twist: 0.1 }, attack: 1.2, win: 'cocky', sport: 'wave', blink: 3.5 },
  // Claws out: restless, bouncing, pawing.
  blaze: { ...base(0.4, 0.23), breath: 0.6, bounce: 0.045, bounceRate: 2.8, stance: 0.12, fidget: 'paw', every: 3,
    run: { lean: 0.3, bob: 1.3, drive: 1.3, twist: 0.1 }, attack: 1.3, win: 'hop', sport: 'clap', blink: 2.8 },
  // Star jumper: light on her feet, spins her hand with the star.
  nova: { ...base(0.2, 0.89), breath: 0.35, hover: 0.05, stance: 0, fidget: 'twirl', every: 4,
    run: { lean: 0.22, bob: 0.7, drive: 0.9, twist: 0.08 }, attack: 1.2, win: 'float', sport: 'wave', blink: 3.4 },
  // Now you see me: floats, drifts, glides into the run.
  shade: { ...base(0.12, 0.45), breath: 0.3, hover: 0.12, stance: 0.1, fidget: 'float', every: 5,
    run: { lean: 0.42, bob: 0.3, drive: 0.5, twist: 0.05 }, attack: 1.25, win: 'float', sport: 'bow', blink: 5 },
  // One piston punch: planted, heavy, a slow chest rise.
  titan: { ...base(0.95, 0.62), breath: 0.25, stance: 0.04, fidget: 'roll', every: 4.4,
    run: { lean: 0.12, bob: 1.6, drive: 1, twist: 0.14 }, attack: 1.4, win: 'flex', sport: 'nod', blink: 4.8 },
  // Blast off: bounces like a spring, never still.
  comet: { ...base(0.08, 0.17), breath: 0.55, bounce: 0.05, bounceRate: 3, stance: 0.06, fidget: 'twitch', every: 3,
    run: { lean: 0.34, bob: 0.9, drive: 1.2, twist: 0.1 }, attack: 1.2, win: 'rocket', sport: 'wave', blink: 2.9 },
  // Chomp first: a hunter's crouch, head forward.
  rex: { ...base(0.6, 0.31), breath: 0.5, bounce: 0.02, bounceRate: 1.6, stance: 0.18, fidget: 'paw', every: 3.6,
    run: { lean: 0.3, bob: 1.4, drive: 1.1, twist: 0.12 }, attack: 1.35, win: 'roar', sport: 'clap', blink: 3.3 },
  // Snow-bro: a big easy sway from foot to foot.
  frost: { ...base(0.7, 0.79), breath: 0.3, stance: 0.03, fidget: 'stomp', every: 4,
    run: { lean: 0.14, bob: 1.5, drive: 1, twist: 0.15 }, attack: 1.3, win: 'hop', sport: 'clap', blink: 4 },
  // Enemies and bosses: their size sets the weight; ghosts float.
  skeleton: { ...base(0.2, 0.14), fidget: 'twitch', every: 3.2, stance: 0.1, win: 'pump' },
  captain: { ...base(0.45, 0.66), fidget: 'hat', every: 4.4, stance: -0.04, win: 'cocky' },
  slime: { ...base(0.25, 0.28), bounce: 0.05, bounceRate: 1.8 },
  slimeSmall: { ...base(0.08, 0.74), bounce: 0.06, bounceRate: 2.6 },
  magmaSlime: { ...base(0.6, 0.5), bounce: 0.04, bounceRate: 1.4 },
  magmaSlimeSmall: { ...base(0.18, 0.93), bounce: 0.05, bounceRate: 2.4 },
  ghost: { ...base(0.15, 0.39), hover: 0.12, fidget: 'float', every: 4.8 },
  frostGhost: { ...base(0.25, 0.58), hover: 0.1, fidget: 'float', every: 5.2 },
  miniEagle: { ...base(0.1, 0.07), hover: 0.08 },
  zapDrone: { ...base(0.18, 0.84), hover: 0.08 },
  miniDragon: { ...base(0.3, 0.26), hover: 0.06, fidget: 'paw', every: 3.4 },
  ghostBuddy: { ...base(0.1, 0.48), hover: 0.1 },
  skeletonKing: { ...base(0.85, 0.35), breath: 0.26, stance: 0.06, fidget: 'roll', every: 3.6, attack: 1.3, win: 'roar' },
  giantGhost: { ...base(0.8, 0.82), breath: 0.22, hover: 0.18, fidget: 'float', every: 4.5, attack: 1.25 },
  giantEagle: { ...base(0.75, 0.19), breath: 0.3, stance: 0.08, fidget: 'paw', every: 3.2, attack: 1.25 },
  lavaGolem: { ...base(1, 0.57), breath: 0.2, stance: 0.05, fidget: 'stomp', every: 4.2, attack: 1.3, win: 'roar' },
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
    landed: -1, airJump: false, poseId: '', stride: 0, fixed: null };
}

export interface Arm { swing: number; bend: number }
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
  /** Draws the study's own arm, chest and head angles this much bigger (1 = as authored). */
  boost: number;
  follow: number;
  /** Eye height (1 open, 0 shut, above 1 wide). */
  eye: number;
  /** The weapon hand cocks back (+) and snaps through (-). */
  wrist: number;
}

export function emptyOverlay(): Overlay {
  return { lean: 0, lift: 0, sy: 1, sx: 1, spin: 0, twirl: 0, torso: { pitch: 0, yaw: 0, roll: 0 },
    head: { pitch: 0, yaw: 0, roll: 0 }, arms: [{ swing: 0, bend: 0 }, { swing: 0, bend: 0 }], boost: 1, follow: 0, eye: 1, wrist: 0 };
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
    case 'ko':
      out.study = 'hit';
      out.phase = 0.07 + 0.08 * (0.5 + 0.5 * Math.sin(input.age * 17));
      break;
    case 'attack':
      out.study = 'attack';
      out.phase = input.phase;
      break;
    case 'victory':
      out.study = 'victory';
      break;
  }
  if (input.fixed !== null && kind !== 'attack') out.phase = input.fixed;
  return out;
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
    case 'tumble': tumble(o, p, input, false); break;
    case 'ko': tumble(o, p, input, true); break;
    case 'attack': attack(o, p, input); break;
    case 'victory': victory(o, p, t); break;
    case 'goodSport': goodSport(o, p, t); break;
  }
  if (input.kind !== 'goodSport') o.eye *= 1 - blinkAt(t + p.seed * 7, p) * 0.95;
  if (o.lift < 0) o.lift = 0;
  return o;
}

function reset(o: Overlay): void {
  o.lean = 0; o.lift = 0; o.sy = 1; o.sx = 1; o.spin = 0; o.twirl = 0;
  o.torso.pitch = 0; o.torso.yaw = 0; o.torso.roll = 0;
  o.head.pitch = 0; o.head.yaw = 0; o.head.roll = 0;
  for (const arm of o.arms) { arm.swing = 0; arm.bend = 0; }
  o.boost = 1; o.follow = 0; o.eye = 1; o.wrist = 0;
}

function idle(o: Overlay, p: Persona, time: number, input: MotionInput): void {
  const t = time + p.seed * 13;
  const breath = Math.sin(TAU * p.breath * t);
  o.torso.pitch -= breath * 0.035 * (0.6 + p.heavy);
  o.sy *= 1 + breath * 0.012;
  o.lean += p.stance + Math.sin(TAU * 0.23 * t) * 0.025;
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
  // Sliding to a stop: lean back against the slide, arms out front.
  skid(o, input.vx, 0.6);
  landing(o, p, input.landed);
}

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
  } else if (input.time < TAKEOFF) {
    o.sy *= 1 - 0.06 * (1 - input.time / TAKEOFF);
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
}

function getUp(o: Overlay, p: Persona, t: number): void {
  o.sy *= 1 - settle(t, 18, 10) * (0.13 + 0.05 * p.heavy);
  o.lean += 0.2 * fade(t, 8);
  o.head.pitch += 0.2 * kick(t - 0.03, 14, 8);
}

function hit(o: Overlay, p: Persona, input: MotionInput): void {
  const a = input.age;
  const power = input.power;
  // Folds away from where the hit came from: back for a hit from the front.
  const dir = input.fromBehind ? 1 : -1;
  const env = settle(a, 14, 6);
  o.lean += dir * (0.12 + 0.3 * power) * env * (1 - p.heavy * 0.35);
  if (input.fromBehind) o.torso.pitch += 0.45 * Math.max(0, env);
  else o.torso.pitch -= 0.15 * power * env;
  o.sy *= 1 - 0.1 * (0.4 + power) * Math.max(0, env);
  o.head.pitch += dir * 0.32 * (0.4 + power) * kick(a - 0.02, 16, 7);
  o.boost = 1 + 0.5 * power * Math.max(0, env);
  o.eye = 0.25 + 0.75 * ease(a / 0.3);
  o.follow -= dir * 0.5 * (0.4 + power) * env;
  skid(o, input.vx, 2.5);
}

function tumble(o: Overlay, p: Persona, input: MotionInput, ko: boolean): void {
  const a = input.age;
  const power = input.power;
  // Pushed back: a backward roll. From behind: forward. Spins faster the harder it was.
  const dir = input.fromBehind ? 1 : -1;
  const rate = (ko ? 12 : 7) + 6 * power - p.heavy * 2;
  const start = 0.06;
  o.spin += dir * rate * Math.max(0, a - start);
  o.lean += dir * 0.3 * bump(a, 0, start * 2);
  for (let i = 0; i < 2; i += 1) {
    const side = i === 0 ? 1 : -1;
    o.arms[i]!.swing += 0.7 * Math.sin(a * 15 + side * 1.6);
    o.arms[i]!.bend += 0.35 + 0.3 * Math.sin(a * 11 + side);
  }
  o.head.pitch += 0.25 * Math.sin(a * 9);
  o.sy *= 1.05;
  o.boost = 1.35;
  o.eye = ko ? 0.2 : 1.3;
  o.follow += 0.5 * Math.sin(a * 22);
}

function attack(o: Overlay, p: Persona, input: MotionInput): void {
  const v = clamp01(input.phase);
  const spin = input.poseId === 'spin';
  const w = clamp01(v / 0.3);
  const s = clamp01((v - 0.3) / 0.35);
  const r = clamp01((v - 0.65) / 0.35);
  // Anticipation builds through the windup and lets go the moment the swing starts.
  const wind = v < 0.3 ? ease(w) : 1 - ease(s * 5);
  // The strike snaps in on the first active frames, holds, and eases off into recovery.
  const strike = v < 0.3 ? 0 : v < 0.65 ? ease(s * 4) : 1 - ease(r * 1.6);
  const after = r > 0 ? kick(r * 0.6, 14, 6) : 0;
  const extra = p.attack - 1;
  o.boost = 1 + extra * (0.8 * wind + strike);
  o.sy *= (1 - 0.05 * wind) * (1 - 0.03 * strike);
  o.lean += -0.06 * wind + 0.1 * strike - 0.04 * after;
  if (!spin) {
    o.sx *= 1 + 0.1 * strike * (1 - r);
    o.torso.yaw += -0.18 * wind + 0.22 * strike - 0.08 * after;
  }
  o.head.yaw -= o.torso.yaw * 0.6;
  o.head.pitch -= o.lean * 0.5;
  o.wrist += 0.55 * wind - 0.4 * strike + 0.18 * after;
  o.follow += 0.3 * strike - 0.25 * after;
  o.eye = 1 - 0.3 * Math.max(wind, strike);
}

function victory(o: Overlay, p: Persona, t: number): void {
  const cycle = frac(t / 2.8);
  // The study's own celebrate envelope (build, hold, settle) over its 2.8 s loop.
  const on = cycle < 0.32 ? ease((cycle - 0.04) / 0.28) : cycle < 0.68 ? 1 : 1 - ease((cycle - 0.68) / 0.28);
  o.eye = 1 - 0.2 * on;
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
  switch (p.sport) {
    case 'wave': {
      o.arms[1].swing += 2.5 * on;
      o.arms[1].bend += (0.45 + 0.35 * Math.sin(TAU * 1.6 * t)) * on;
      o.torso.pitch += 0.1 * on;
      o.head.pitch += 0.06 * on + 0.05 * Math.sin(TAU * 0.8 * t) * on;
      o.head.yaw += 0.3 * on;
      break;
    }
    case 'bow': {
      const dip = on * (0.75 + 0.25 * Math.cos(TAU * 0.35 * t));
      o.torso.pitch += 0.5 * dip;
      o.head.pitch += 0.3 * dip;
      o.arms[1].swing += 0.7 * on;
      o.arms[1].bend += 1.6 * on;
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
      o.arms[1].swing += 0.9 * on;
      o.arms[1].bend += 1.9 * on;
      break;
  }
  o.eye = 1 - 0.25 * on;
}
