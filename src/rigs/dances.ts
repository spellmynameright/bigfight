import type { DanceId } from '../../shared/dances';
import type { JointName, Pose } from './poses';

/** A looping lobby dance plus optional motion for the rig's root wrapper. */
export interface Dance {
  readonly seconds?: number;
  pose(t: number): Pose;
  bob?(t: number): number;
  sway?(t: number): number;
  spin?(t: number): number;
}

const JOINTS: readonly JointName[] = [
  'hips', 'torso', 'head', 'armL', 'armR', 'foreArmL', 'foreArmR',
  'legL', 'legR', 'shinL', 'shinR', 'root',
];

const scratch = { dance: true } as { dance: true } & Record<JointName, { x: number; y: number; z: number }>;
for (const joint of JOINTS) scratch[joint] = { x: 0, y: 0, z: 0 };

function reset(): typeof scratch {
  for (const joint of JOINTS) scratch[joint]!.x = scratch[joint]!.y = scratch[joint]!.z = 0;
  return scratch;
}

const up = (value: number): number => Math.max(0, value);

const robot: Dance = {
  pose(t) {
    const pose = reset();
    const step = Math.floor(t * 5);
    const beat = ((step % 4) + 4) % 4;
    pose.armL.x = -0.35; pose.armR.x = 0.35;
    pose.foreArmL.z = 1.5; pose.foreArmR.z = 1.5;
    if (beat === 0) { pose.armR.z = 1.5; pose.foreArmR.z = 0.1; pose.armL.z = 0.15; }
    else if (beat === 1) { pose.armL.x = -1.35; pose.armR.x = 1.35; }
    else if (beat === 2) { pose.armL.z = 1.5; pose.foreArmL.z = 0.1; pose.armR.z = 0.15; }
    else { pose.armL.z = 1.7; pose.armR.z = 1.7; pose.armL.x = 0.2; pose.armR.x = -0.2; }
    pose.head.y = (step % 2 ? 1 : -1) * 0.45;
    pose.torso.x = (beat < 2 ? 1 : -1) * 0.07;
    return pose;
  },
  bob: (t) => -Math.abs(Math.sin(Math.floor(t * 5) * 1.7)) * 0.05,
};

const ninja: Dance = {
  pose(t) {
    const pose = reset();
    const chop = Math.sin(t * 9);
    pose.armR.x = -0.25; pose.armL.x = 0.25;
    pose.armR.z = 1 + chop * 0.8; pose.armL.z = 1 - chop * 0.8;
    pose.foreArmR.z = pose.foreArmL.z = 0.25;
    const bounce = Math.abs(Math.sin(t * 6));
    pose.legL.z = pose.legR.z = 0.32 + bounce * 0.12;
    pose.shinL.z = pose.shinR.z = -0.55 - bounce * 0.2;
    pose.torso.z = 0.14; pose.head.y = chop * 0.2;
    return pose;
  },
  spin: (t) => Math.sin(t * 3.4) * 0.8,
  bob: (t) => -Math.abs(Math.sin(t * 6)) * 0.08,
};

const stomp: Dance = {
  pose(t) {
    const pose = reset();
    pose.head.z = 0.35 + Math.sin(t * 8) * 0.4;
    pose.torso.z = 0.22 + Math.sin(t * 8) * 0.12;
    const left = up(Math.sin(t * 4));
    const right = up(-Math.sin(t * 4));
    pose.legL.z = left * 0.85; pose.shinL.z = -left * 1.25;
    pose.legR.z = right * 0.85; pose.shinR.z = -right * 1.25;
    pose.armL.z = pose.armR.z = 1.9;
    pose.foreArmL.z = pose.foreArmR.z = 0.25 + Math.abs(Math.sin(t * 8)) * 0.45;
    return pose;
  },
  bob: (t) => -Math.abs(Math.sin(t * 4)) * 0.16,
  sway: (t) => Math.sin(t * 2) * 0.1,
};

const hoedown: Dance = {
  pose(t) {
    const pose = reset();
    const groove = Math.sin(t * 3);
    pose.hips.x = groove * 0.2; pose.torso.x = -groove * 0.1; pose.head.x = groove * 0.12;
    pose.armR.x = -0.45; pose.armR.z = 0.55 + up(groove); pose.foreArmR.z = 0.15;
    pose.armL.x = 0.45; pose.armL.z = 0.55 + up(-groove); pose.foreArmL.z = 0.15;
    pose.legR.z = up(groove) * 0.5; pose.shinR.z = -up(groove) * 0.75;
    pose.legL.z = up(-groove) * 0.5; pose.shinL.z = -up(-groove) * 0.75;
    return pose;
  },
  sway: (t) => Math.sin(t * 3) * 0.22,
  bob: (t) => -Math.abs(Math.sin(t * 6)) * 0.05,
};

const hype: Dance = {
  pose(t) {
    const pose = reset();
    const push = up(Math.sin(t * 4));
    pose.armL.z = pose.armR.z = 1.55 + push * 0.7;
    pose.armL.x = 0.35; pose.armR.x = -0.35;
    pose.foreArmL.z = pose.foreArmR.z = 0.45 - push * 0.35;
    pose.torso.z = 0.12 - push * 0.12; pose.head.z = 0.08 + push * 0.14;
    return pose;
  },
  bob: (t) => Math.abs(Math.sin(t * 4)) * 0.14 - 0.06,
};

const disco: Dance = {
  pose(t) {
    const pose = reset();
    const groove = Math.sin(t * 2.4);
    pose.armR.z = 1.35 + groove * 0.9; pose.armR.x = -0.55; pose.foreArmR.z = 0.1;
    pose.armL.z = 0.25 - up(groove) * 0.4; pose.armL.x = 0.35; pose.foreArmL.z = 0.45;
    pose.hips.x = -groove * 0.16; pose.torso.x = groove * 0.09; pose.head.x = groove * 0.15;
    return pose;
  },
  bob: (t) => Math.sin(t * 2.4) * 0.1,
  sway: (t) => Math.sin(t * 1.2) * 0.14,
};

const wave: Dance = {
  pose(t) {
    const pose = reset();
    const phase = t * 2.2;
    pose.armL.x = 0.55 + Math.sin(phase) * 0.3; pose.armL.z = 0.8;
    pose.armR.x = -0.55 - Math.sin(phase + 0.7) * 0.3; pose.armR.z = 0.8;
    pose.foreArmL.z = 0.55 + Math.sin(phase + 1.2) * 0.5;
    pose.foreArmR.z = 0.55 + Math.sin(phase + 1.9) * 0.5;
    pose.hips.x = Math.sin(phase) * 0.17; pose.torso.x = -Math.sin(phase - 0.4) * 0.12;
    pose.head.x = Math.sin(phase - 0.9) * 0.15;
    pose.legL.z = pose.legR.z = 0.28; pose.shinL.z = pose.shinR.z = -0.5;
    return pose;
  },
  sway: (t) => Math.sin(t * 2.2) * 0.16,
  bob: (t) => -Math.abs(Math.sin(t * 2.2)) * 0.06,
};

const sprinkler: Dance = {
  pose(t) {
    const pose = reset();
    pose.armR.x = -1.35; pose.armR.z = 0.9; pose.foreArmR.z = 0.05;
    pose.armL.x = 0.45; pose.armL.z = 1.45; pose.foreArmL.z = 1.7;
    const beat = Math.sin(t * 2);
    pose.legL.z = 0.16 + up(beat) * 0.2; pose.shinL.z = -0.35 - up(beat) * 0.2;
    pose.legR.z = -0.16 - up(-beat) * 0.2; pose.shinR.z = -0.35 - up(-beat) * 0.2;
    return pose;
  },
  spin: (t) => Math.sin(t * 1.6) * 0.55,
  bob: (t) => -Math.abs(Math.sin(t * 2)) * 0.12,
  sway: (t) => Math.cos(t * 1.6) * 0.12,
};

const DANCES: Readonly<Record<string, Dance>> = {
  volt: robot, comet: robot, kaze: ninja, grim: stomp, ace: hoedown,
  blaze: hype, nova: disco, shade: wave, titan: sprinkler,
  rex: hype, frost: stomp,
};

/** Returns the fighter's approved dance at the shared, kid-friendly tempo. */
export function danceFor(characterId: string, id: DanceId = 'signature'): Dance {
  if (id !== 'signature') return routines[id];
  const dance = DANCES[characterId] ?? robot;
  const speed = 0.7;
  const scaled: Dance = { pose: (t) => dance.pose(t * speed) };
  if (dance.bob) scaled.bob = (t) => dance.bob!(t * speed);
  if (dance.sway) scaled.sway = (t) => dance.sway!(t * speed);
  if (dance.spin) scaled.spin = (t) => dance.spin!(t * speed);
  return scaled;
}

// Angles in degrees. These are silhouettes, not additive offsets from guard.
// Each phrase ends on the opposite foot. The answer reverses the lead, with
// shoulders leading wrists and the head catching up after each weight shift.
type Arm = readonly [spread: number, forward: number, curl: number, elbow: number];
type Step = readonly [spread: number, lift: number, knee: number];
type Key = readonly [
  beat: number, left: Arm, right: Arm, footL: Step, footR: Step,
  lean: number, twist: number, turn: number, slide: number, rise?: number,
];
const low: Arm = [19, -18, 28, 0], swing: Arm = [34, 29, 55, 8];
const upHigh: Arm = [143, 12, 9, 6], reach: Arm = [92, 3, 7, 0];
const hook: Arm = [77, 8, 20, 78], tuck: Arm = [11, 54, 66, -25];
const point: Arm = [116, 8, 4, 0], sweep: Arm = [57, -17, 17, -8];
const drop: Arm = [79, 7, 12, -72], push: Arm = [27, 81, 6, 0];
const stand: Step = [7, 6, 10], soft: Step = [11, 18, 34], squat: Step = [19, 37, 70];
const knee: Step = [18, 73, 92], flick: Step = [17, 1, 69], heel: Step = [21, 46, 8];
const skate: Step = [32, -13, 13], cross: Step = [-12, 32, 43];
const rad = Math.PI / 180;

function phrase(bpm: number, keys: readonly Key[], snap = 0): Dance {
  const seconds = 960 / bpm;
  // Full turns are unwrapped so interpolation follows the direction of travel.
  const turn = Math.round(keys[keys.length - 1]![7] / 360) * 360;
  const at = (t: number, offset: number, out: (a: Key, b: Key, f: number, sign: number) => number) => {
    const count = ((t % seconds) / seconds * 16 + 16 - offset) % 16;
    const beat = count % 8;
    let i = 1;
    while (keys[i]![0] < beat) i++;
    const a = keys[i - 1]!, b = keys[i]!;
    const u = Math.min(1, (beat - a[0]) / (b[0] - a[0]) / (1 - snap));
    return out(a, b, u * u * (3 - 2 * u), count >= 8 ? -1 : 1);
  };
  const mix = (x: number, y: number, f: number) => x + (y - x) * f;
  const body = (a: Key, b: Key, f: number, side: number) => {
    const p = scratch;
    const lean = mix(a[5], b[5], f) * rad * side;
    const twist = mix(a[6], b[6], f) * rad * side;
    p.hips.x = -lean * 0.38;
    p.hips.y = -twist * 0.24;
    p.torso.x = lean;
    p.torso.y = twist;
    p.torso.z = (mix(a[3][2] + a[4][2], b[3][2] + b[4][2], f) - 40) * 0.002;
    for (const lead of [true, false]) {
      const left = lead === (side > 0);
      const dir = left ? -1 : 1;
      const arm = left ? p.armL : p.armR, leg = left ? p.legL : p.legR;
      const shin = left ? p.shinL : p.shinR;
      const j = lead ? 1 : 2, k = lead ? 3 : 4;
      arm.x = dir * mix(a[j][0], b[j][0], f) * rad;
      arm.z = mix(a[j][1], b[j][1], f) * rad;
      leg.x = dir * mix(a[k][0], b[k][0], f) * rad;
      leg.z = mix(a[k][1], b[k][1], f) * rad;
      shin.z = -mix(a[k][2], b[k][2], f) * rad;
      shin.x = -leg.x * 0.32;
    }
    return 0;
  };
  const follow = (a: Key, b: Key, f: number, side: number) => {
    const p = scratch;
    p.head.x = -mix(a[5], b[5], f) * side * rad * 0.54;
    p.head.y = -mix(a[6], b[6], f) * side * rad * 0.58;
    p.head.z = 0.08 - p.torso.z * 0.5;
    const l = side > 0 ? 1 : 2, r = side > 0 ? 2 : 1;
    p.foreArmL.z = mix(a[l][2], b[l][2], f) * rad;
    p.foreArmR.z = mix(a[r][2], b[r][2], f) * rad;
    p.foreArmL.x = -mix(a[l][3], b[l][3], f) * rad;
    p.foreArmR.x = mix(a[r][3], b[r][3], f) * rad;
    return 0;
  };
  return {
    seconds,
    pose(t) {
      reset();
      at(t, 0, body);
      at(t, 0.085, follow);
      return scratch;
    },
    spin: t => at(t, 0, (a, b, f, s) => (s * mix(a[7], b[7], f) + (s < 0 ? turn : 0)) * rad),
    sway: t => at(t, 0, (a, b, f, s) => s * mix(a[8], b[8], f)),
    bob: t => at(t, 0, (a, b, f) => mix(a[9] ?? 0, b[9] ?? 0, f)),
  };
}

const routines: Record<Exclude<DanceId, 'signature'>, Dance> = {
  // Two quick heel drops, a knee drive, a suspended star and a low catch.
  bounce: phrase(126, [
    [0, point, low, heel, soft, -15, 19, 15, -0.09],
    [0.45, tuck, swing, soft, squat, 6, -7, -4, 0],
    [0.82, hook, reach, flick, stand, 13, -22, -19, 0.09, 0.09],
    [1.15, swing, tuck, soft, soft, 0, 0, 0, 0.05],
    [1.6, sweep, upHigh, knee, stand, -17, 26, 21, -0.06],
    [2, low, low, squat, squat, -4, 4, 8, 0],
    [2.53, upHigh, point, flick, heel, 12, -20, -16, 0.06, 0.32],
    [3, swing, swing, squat, squat, 6, -10, -13, 0.1],
    [3.42, push, hook, stand, knee, 18, -30, -34, 0.13],
    [4, low, point, soft, heel, 15, -19, -15, 0.09],
    [4.4, reach, hook, cross, stand, -8, 13, -28, 0.05],
    [4.75, hook, reach, flick, knee, -17, 5, 5, -0.04, 0.22],
    [5, swing, low, soft, squat, 0, 0, 13, -0.09],
    [5.35, hook, hook, heel, flick, 18, -13, 34, -0.06, 0.27],
    [5.82, low, low, soft, squat, 0, 4, 15, 0],
    [6.2, upHigh, upHigh, stand, stand, 0, 0, 0, 0, 0.12],
    [6.8, tuck, push, cross, soft, -12, 30, -48, -0.11],
    [7.22, reach, reach, skate, soft, 17, -8, -26, 0.04],
    [7.58, low, point, soft, heel, 15, -19, -15, 0.09],
    [8, low, point, soft, heel, 15, -19, -15, 0.09],
  ]),
  // The trailing heel folds under on the glide, then steps across to brake.
  slide: phrase(112, [
    [0, reach, tuck, skate, soft, -21, 12, -19, -0.21],
    [0.64, sweep, swing, flick, stand, -12, 26, -40, -0.12],
    [1, low, push, cross, soft, 11, 12, -23, 0],
    [1.48, tuck, sweep, soft, skate, 24, -20, 18, 0.22],
    [2, hook, low, stand, flick, 14, -30, 37, 0.17],
    [2.5, push, swing, heel, soft, -8, 22, 46, 0],
    [2.8, tuck, tuck, soft, cross, 4, 6, 13, -0.04],
    [3.25, low, point, soft, knee, 19, -28, -12, 0.07],
    [4, tuck, reach, soft, skate, 21, -12, 19, 0.21],
    [4.52, low, sweep, cross, stand, 14, -12, 58, 0.2],
    [5, reach, low, soft, heel, -16, -19, 83, 0.08],
    [5.6, swing, push, flick, soft, -21, -18, 77, -0.11],
    [6, low, sweep, heel, soft, -12, -10, 70, -0.24],
    [6.54, sweep, hook, soft, cross, 2, 22, 30, -0.14],
    [7, hook, point, stand, knee, 25, -20, -22, 0.09],
    [7.47, push, drop, squat, skate, 13, -6, 3, 0.21],
    [8, tuck, reach, soft, skate, 21, -12, 19, 0.21],
  ]),
  lock: phrase(119, [
    [0, hook, drop, soft, stand, 13, -9, -8, 0.05],
    [0.5, hook, reach, squat, soft, 0, 16, 0, 0.02],
    [1, drop, hook, stand, knee, -16, 22, 28, -0.08],
    [1.5, drop, drop, soft, soft, 0, 0, 0, 0],
    [1.83, push, drop, stand, soft, 12, -18, -21, 0.05],
    [2.16, push, push, soft, stand, -12, 18, 21, -0.05],
    [2.5, hook, hook, stand, heel, -7, 0, 0, 0, 0.07],
    [3, tuck, tuck, squat, squat, 0, 0, 0, 0],
    [3.5, reach, hook, cross, soft, -12, 13, 28, -0.09],
    [4, drop, hook, stand, soft, -13, 9, 8, -0.05],
    [4.54, reach, reach, soft, soft, 0, 0, 0, 0],
    [4.87, hook, hook, soft, soft, 0, 0, 0, 0],
    [5.2, hook, hook, heel, stand, -17, 12, 34, -0.09],
    [5.5, drop, drop, heel, stand, -17, 12, 34, -0.09],
    [6, low, low, squat, squat, 0, 0, 0, 0],
    [6.32, push, tuck, knee, stand, 15, -20, -45, 0.07],
    [6.67, tuck, push, stand, knee, -15, 20, 45, -0.07],
    [7, upHigh, upHigh, stand, stand, 0, 0, 0, 0, 0.09],
    [7.5, drop, reach, soft, soft, -9, 7, 8, -0.05],
    [8, drop, hook, stand, soft, -13, 9, 8, -0.05],
  ], 0.33),
  wave: phrase(106, [
    [0, upHigh, sweep, stand, skate, -22, 12, 8, -0.18],
    [0.48, hook, low, soft, flick, -15, 28, 25, -0.11],
    [0.93, drop, hook, squat, soft, 5, 0, 0, 0],
    [1.38, low, upHigh, knee, stand, 23, -26, -24, 0.14],
    [1.93, reach, point, heel, soft, 17, -9, -5, 0.19],
    [2.42, point, reach, soft, cross, -16, 17, 15, -0.03],
    [2.9, sweep, low, squat, soft, -25, 31, 46, -0.16],
    [3.36, swing, push, stand, flick, 7, -8, 25, 0],
    [4, sweep, upHigh, skate, stand, 22, -12, -8, 0.18],
    [4.6, hook, point, soft, cross, 13, 20, -25, 0.05],
    [5.1, point, hook, stand, flick, -21, 25, 14, -0.17],
    [5.6, reach, drop, soft, skate, -14, 4, 33, -0.18],
    [6.12, drop, sweep, squat, squat, 0, -10, 0, -0.03],
    [6.67, swing, swing, soft, soft, 11, -18, -35, 0.06],
    [7.15, point, point, flick, stand, 18, -22, -21, 0.17, 0.22],
    [7.64, reach, upHigh, skate, soft, 24, -14, -11, 0.19],
    [8, sweep, upHigh, skate, stand, 22, -12, -8, 0.18],
  ]),
  // A wind-up against the spin, tuck through the turn, then open on the downbeat.
  orbit: phrase(123, [
    [0, point, sweep, stand, skate, -14, 15, 4, -0.1],
    [0.57, sweep, push, squat, soft, -19, 31, 48, -0.13],
    [1, reach, reach, stand, knee, 6, -23, -16, 0, 0.06],
    [1.4, tuck, tuck, cross, flick, 0, -6, -118, 0.03, 0.2],
    [1.79, hook, tuck, soft, flick, 2, 8, -244, 0.04, 0.18],
    [2.2, upHigh, reach, soft, heel, 18, -14, -354, 0.07],
    [2.65, low, low, squat, squat, 0, 0, -360, 0],
    [3.22, point, upHigh, heel, flick, -14, 21, -339, 0, 0.38],
    [3.71, tuck, hook, soft, soft, 12, -14, -359, 0.09],
    [4, sweep, point, skate, stand, 14, -15, -364, 0.1],
    [4.5, drop, hook, stand, flick, 26, -30, -401, 0.17],
    [5, push, low, knee, soft, 12, -12, -427, 0.07],
    [5.4, sweep, reach, soft, heel, -17, 15, -373, -0.08],
    [5.8, upHigh, tuck, flick, stand, -25, 33, -308, -0.16],
    [6.28, hook, sweep, knee, soft, -5, 20, -286, -0.11],
    [6.74, low, low, squat, squat, 0, 0, -330, 0],
    [7.19, reach, point, skate, skate, 11, -5, -353, 0, 0.39],
    [7.6, sweep, hook, squat, soft, 14, -21, -379, 0.1],
    [8, sweep, point, skate, stand, 14, -15, -364, 0.1],
  ]),
};
