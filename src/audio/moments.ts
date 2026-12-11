import type { ShowCueId } from '../core/events';
import type { StageTheme } from '../data/types';
import { air, note, sung, tone, type Cue, type Noise, type Tone } from './recipe';

/**
 * The fight's moments that were drawn but not heard: the show's beats, each
 * boss's arrival, the tells under a boss's warnings, how fighters move, and a
 * voice for every enemy kind. All baked from tones and noise, no words.
 */

/** Short bursts of narrow noise at the given times: rattles, grit, crunches. */
const clicks = (times: readonly number[], hz: number, length: number, gain: number, q = 4): Noise[] =>
  times.map(at => air(hz, hz * 0.8, length, gain, q, at, 0.001));

/** A struck metal plate: a few inharmonic partials that ring and fade. */
const ching = (hz: number, length: number, gain: number, at = 0): Tone[] => [
  tone(hz, hz, length, gain, at), tone(hz * 1.59, hz * 1.59, length * 0.7, gain * 0.55, at),
  tone(hz * 2.41, hz * 2.41, length * 0.45, gain * 0.35, at),
];

const C6 = note(15);
const E6 = note(19);
const G6 = note(22);
const C7 = note(27);

/** The show's moments. Sizes follow the moment: the slam is heavy and short, the winner rides the victory sting (C major). */
export const SHOW_CUES = {
  showSplash: {
    peak: 0.42,
    noise: [air(380, 3200, 0.46, 0.55, 1.1, 0, 0.36), air(6200, 8200, 0.7, 0.12, 0.7, 0.4, 0.004)],
    tones: [...ching(1850, 0.55, 0.16, 0.42), tone(96, 52, 0.36, 0.34, 0.42)],
  },
  showSlam: {
    peak: 0.55,
    noise: [air(3200, 900, 0.035, 0.42, 1.2, 0, 0.0008), air(1400, 420, 0.2, 0.55, 1, 0.004), air(950, 160, 0.21, 0.2, 0.8, 0.004)],
    tones: [tone(124, 41, 0.3, 0.12, 0.002), tone(440, 220, 0.16, 0.45, 0.001, 'triangle')],
  },
  showWord: {
    peak: 0.3,
    noise: [air(2400, 1300, 0.04, 0.32, 1.6, 0, 0.001)],
    tones: [tone(330, 640, 0.07, 0.42, 0, 'sine', 0.002), tone(660, 990, 0.06, 0.12, 0.012)],
  },
  showWinner: {
    peak: 0.34,
    noise: [air(5800, 9200, 0.62, 0.16, 0.6, 0, 0.42)],
    tones: [C6, E6, G6, C7].flatMap((hz, i) => [
      tone(hz, hz, 0.62 - i * 0.05, 0.13, 0.07 * i), tone(hz * 2.76, hz * 2.76, 0.22, 0.03, 0.07 * i),
    ]),
  },
  showLoss: {
    peak: 0.22,
    // A soft D chord swells in under the defeat sting, then two gentle notes climb: next time.
    tones: [
      tone(note(-7), note(-7), 0.95, 0.09, 0, 'sine', 0.28), tone(note(-3), note(-3), 0.95, 0.07, 0, 'sine', 0.28),
      tone(note(0), note(0), 0.95, 0.07, 0, 'sine', 0.28),
      tone(note(5), note(5), 0.32, 0.1, 0.42), tone(note(12), note(12), 0.42, 0.1, 0.56),
    ],
  },
  showDropIn: {
    peak: 0.26,
    noise: [air(3200, 760, 0.28, 0.38, 1.4, 0, 0.05), air(760, 300, 0.12, 0.34, 0.9, 0.27, 0.004)],
    tones: [tone(1650, 520, 0.28, 0.12, 0, 'sine', 0.04)],
  },
} satisfies Record<string, Cue>;

export const SHOW_SOUND: Record<ShowCueId, keyof typeof SHOW_CUES | null> = {
  splash: 'showSplash', slam: 'showSlam', word: 'showWord', winner: 'showWinner', loss: 'showLoss', dropIn: 'showDropIn',
  // Each boss has its own arrival (BOSS_ARRIVAL), chosen by the boss that came in.
  bossArrive: null,
  // Places for the sound lane: the ring-out mark at the edge of the view, a beaten boss's fall landing.
  ringOut: null, bossDown: null,
};

/** Each boss's arrival, played over the shared boss swell, with that boss's weight. */
export const BOSS_CUES = {
  arriveGolem: {
    peak: 0.46,
    noise: [
      air(1800, 300, 0.26, 0.5, 0.9, 0, 0.001), air(220, 80, 1.4, 0.35, 0.7, 0, 0.1), air(1500, 500, 0.5, 0.4, 1, 0.02, 0.01),
      air(3600, 2600, 0.9, 0.1, 0.8, 0.15, 0.3), ...clicks([0.21, 0.32, 0.46, 0.63, 0.8], 1300, 0.05, 0.3, 2),
    ],
    tones: [tone(70, 37, 1.3, 0.3, 0, 'sine', 0.02), tone(330, 120, 0.5, 0.3, 0.001, 'triangle')],
  },
  arriveKing: {
    peak: 0.44,
    noise: clicks([0, 0.04, 0.075, 0.11, 0.16, 0.2, 0.26, 0.33], 3500, 0.02, 0.24, 5),
    tones: [
      { ...sung(98, 96, 0.7, 0.4, [620, 400, 2], 0.01), attack: 0.01 }, { ...sung(147, 144, 0.7, 0.32, [620, 400, 2], 0.01), attack: 0.01 },
      tone(196, 196, 1.6, 0.16, 0.05), tone(392, 392, 1.2, 0.14, 0.05), tone(541, 541, 1.1, 0.1, 0.05), tone(1058, 1058, 0.6, 0.05, 0.05),
      tone(82, 44, 0.42, 0.15, 0, 'sine', 0.002),
    ],
  },
  arriveGhost: {
    peak: 0.4,
    noise: [air(600, 2400, 1.2, 0.3, 0.8, 0, 0.7)],
    tones: [
      { ...tone(300, 520, 1.3, 0.3, 0, 'sine', 0.5), wobble: [5.5, 40] },
      { ...tone(450, 780, 1.25, 0.2, 0.05, 'sine', 0.5), wobble: [6.2, 35] },
      tone(110, 82, 1.4, 0.2, 0, 'sine', 0.3),
    ],
  },
  arriveEagle: {
    peak: 0.44,
    noise: [air(300, 1400, 0.36, 0.5, 0.9, 0, 0.12), air(320, 1500, 0.36, 0.45, 0.9, 0.38, 0.12)],
    tones: [
      sung(1450, 1150, 0.55, 0.3, [2600, 2200, 4], 0.56, [18, 25]),
      tone(2900, 2300, 0.5, 0.08, 0.56, 'sine', 0.02),
      tone(92, 50, 0.4, 0.4, 0, 'sine', 0.004),
    ],
  },
} satisfies Record<string, Cue>;

export type BossSound = 'golem' | 'king' | 'ghost' | 'eagle';

/** Boss by its id (enemy data) or its shown name. */
export function bossSound(idOrName: string): BossSound | null {
  const key = idOrName.toLowerCase().replace(/[^a-z]/g, '');
  if (key.includes('golem')) return 'golem';
  if (key.includes('king')) return 'king';
  if (key === 'giantghost') return 'ghost';
  if (key === 'gianteagle') return 'eagle';
  return null;
}

/** Each boss's id in the enemy data. */
export const BOSS_ID: Record<BossSound, string> = { golem: 'lavaGolem', king: 'skeletonKing', ghost: 'giantGhost', eagle: 'giantEagle' };

export const BOSS_ARRIVAL: Record<BossSound, keyof typeof BOSS_CUES> = {
  golem: 'arriveGolem', king: 'arriveKing', ghost: 'arriveGhost', eagle: 'arriveEagle',
};

/** A boss's angry phase starts at this share of its health (the bosses' own rules). */
export const BOSS_ANGRY_AT: Record<BossSound, number> = { golem: 0.5, king: 0.5, ghost: 0.5, eagle: 0.4 };

/**
 * A tell's length: each rises over this and ends as the hit lands. Quiet,
 * with no attack transient, so it is never heard as a hit.
 */
export const TELL_SECONDS = 0.6;
const tellEnd = TELL_SECONDS;
const swell = tellEnd - 0.05;
const volley = [0, 0.17, 0.3, 0.39, 0.46, 0.51, 0.55, 0.58];

export const TELL_CUES = {
  tellBurst: {
    peak: 0.15,
    noise: [air(300, 1600, tellEnd, 0.5, 1.2, 0, swell)],
    tones: [tone(140, 420, tellEnd, 0.3, 0, 'triangle', swell)],
  },
  tellSwoop: {
    peak: 0.15,
    noise: [air(700, 4200, tellEnd, 0.6, 2.2, 0, swell)],
    tones: [tone(500, 1400, tellEnd, 0.1, 0, 'sine', swell)],
  },
  tellVolley: {
    peak: 0.14,
    tones: volley.map((at, i) => tone(900 * 2 ** (i / 9), 900 * 2 ** (i / 9), Math.min(0.035, tellEnd - at), 0.12 + i * 0.03, at)),
  },
  tellPunch: {
    peak: 0.15,
    noise: [air(400, 1600, tellEnd, 0.2, 3, 0, swell)],
    tones: [{ ...tone(160, 520, tellEnd, 0.35, 0, 'triangle', swell), wobble: [12, 30] }],
  },
  tellSafe: {
    peak: 0.13,
    tones: [
      tone(note(10), note(15), tellEnd, 0.25, 0, 'sine', 0.5),
      tone(note(15), note(15), tellEnd - 0.45, 0.12, 0.45), tone(note(19), note(19), tellEnd - 0.48, 0.1, 0.48),
    ],
  },
} satisfies Record<string, Cue>;

/** How the ground sounds underfoot on each stage. */
export type Ground = 'hard' | 'wet' | 'dirt' | 'wood' | 'snow' | 'stage' | 'rock' | 'ice';

export const GROUND: Record<StageTheme, Ground> = {
  rooftop: 'hard', cavern: 'wet', graveyard: 'dirt', ghostship: 'wood', peak: 'snow', finale: 'stage', volcano: 'rock',
  ice: 'ice',
};

const steps: Record<Ground, Cue> = {
  hard: { peak: 0.2, noise: [air(2400, 1300, 0.035, 0.5, 1.8, 0, 0.002)], tones: [tone(420, 300, 0.04, 0.22, 0, 'triangle')] },
  wet: { peak: 0.2, noise: [air(900, 500, 0.06, 0.4, 2, 0, 0.004)], tones: [tone(420, 240, 0.05, 0.3, 0.004)] },
  dirt: { peak: 0.2, noise: [air(1800, 700, 0.07, 0.5, 0.9, 0, 0.003), ...clicks([0.01, 0.03], 4200, 0.015, 0.2, 3)] },
  wood: { peak: 0.2, noise: [air(1500, 900, 0.03, 0.3, 2.5, 0, 0.001)], tones: [tone(360, 290, 0.07, 0.45, 0, 'triangle', 0.002)] },
  snow: { peak: 0.18, noise: [air(2800, 1600, 0.09, 0.5, 0.8, 0, 0.015), ...clicks([0.02, 0.045], 5000, 0.012, 0.2, 3)] },
  stage: {
    peak: 0.2,
    noise: [air(3000, 1800, 0.03, 0.4, 2, 0, 0.001)],
    tones: [tone(820, 820, 0.09, 0.06), tone(260, 190, 0.04, 0.2, 0, 'triangle')],
  },
  rock: { peak: 0.2, noise: [air(1600, 600, 0.05, 0.5, 1.2, 0, 0.002), ...clicks([0.01], 3500, 0.02, 0.25, 2)] },
  ice: { peak: 0.18, noise: [air(5200, 3600, 0.03, 0.4, 3, 0, 0.001)], tones: [tone(2300, 2100, 0.05, 0.08)] },
};

export type StepId = `step-${Ground}`;
export const STEP_CUES = Object.fromEntries(Object.entries(steps).map(([ground, cue]) => [`step-${ground}`, cue])) as Record<StepId, Cue>;

export const MOTION_CUES = {
  skid: { peak: 0.15, noise: [air(2600, 900, 0.22, 0.5, 1.6, 0, 0.01), air(600, 300, 0.18, 0.25, 0.8, 0.01)] },
  getUp: {
    peak: 0.12,
    noise: [air(1200, 700, 0.12, 0.35, 1.2, 0, 0.01), air(900, 500, 0.1, 0.25, 1.2, 0.08, 0.01)],
    tones: [tone(260, 330, 0.1, 0.15, 0.02, 'triangle', 0.02)],
  },
  softLand: { peak: 0.65, noise: [air(1400, 600, 0.075, 0.45, 1.4, 0, 0.002)], tones: [tone(380, 240, 0.08, 0.25, 0, 'triangle')] },
  tumbleThud: {
    peak: 0.3,
    noise: [air(1400, 500, 0.16, 0.45, 0.9, 0, 0.002), air(3000, 1800, 0.14, 0.15, 1.5, 0.05, 0.01)],
    tones: [tone(440, 250, 0.2, 0.45, 0, 'triangle', 0.002), tone(120, 50, 0.22, 0.1, 0, 'sine', 0.002),
      tone(360, 230, 0.1, 0.25, 0.14, 'triangle', 0.002)],
  },
} satisfies Record<string, Cue>;

/** Voices: a short sound when hurt and a longer one when beaten, for every enemy kind and boss. */
const rattle = (count: number, span: number, gain: number, at = 0): Noise[] =>
  clicks(Array.from({ length: count }, (_, i) => at + span * (i / count) ** 1.3), 3200, 0.018, gain, 5);
const hiss = (length: number, gain: number, at = 0): Noise => air(3600, 2600, length, gain, 0.9, at, length * 0.3);

export const VOICE_CUES = {
  skeletonHurt: { peak: 0.2, noise: rattle(5, 0.12, 0.3), tones: [sung(220, 180, 0.14, 0.3, [700, 550, 4])] },
  skeletonBeaten: {
    peak: 0.26,
    noise: rattle(12, 0.5, 0.26),
    tones: [sung(210, 120, 0.35, 0.3, [650, 400, 4]), tone(300, 120, 0.15, 0.25, 0.45, 'triangle')],
  },
  slimeHurt: {
    peak: 0.2,
    noise: [air(900, 400, 0.05, 0.2, 3, 0, 0.002)],
    tones: [{ ...tone(380, 210, 0.1, 0.5, 0, 'sine', 0.004), wobble: [28, 80] }],
  },
  slimeBeaten: {
    peak: 0.24,
    noise: [air(1200, 500, 0.04, 0.25, 2.5, 0.38, 0.001)],
    tones: [{ ...tone(520, 180, 0.32, 0.45, 0, 'sine', 0.006), wobble: [22, 90] }, tone(420, 200, 0.25, 0.3, 0.18)],
  },
  magmaHurt: {
    peak: 0.21,
    noise: [air(800, 350, 0.06, 0.2, 3, 0, 0.002), hiss(0.18, 0.12)],
    tones: [{ ...tone(420, 240, 0.11, 0.5, 0, 'sine', 0.004), wobble: [24, 80] }],
  },
  magmaBeaten: {
    peak: 0.25,
    noise: [air(1000, 420, 0.05, 0.25, 2.5, 0.38, 0.001), hiss(0.45, 0.16, 0.05)],
    tones: [{ ...tone(560, 240, 0.34, 0.45, 0, 'sine', 0.006), wobble: [20, 90] }, tone(330, 150, 0.26, 0.3, 0.18)],
  },
  ghostHurt: {
    peak: 0.18,
    noise: [air(900, 700, 0.16, 0.2, 0.8, 0, 0.03)],
    tones: [{ ...tone(620, 480, 0.18, 0.4, 0, 'sine', 0.02), wobble: [7, 45] }],
  },
  ghostBeaten: {
    peak: 0.22,
    noise: [air(1500, 500, 0.6, 0.2, 0.8, 0, 0.1)],
    tones: [{ ...tone(700, 260, 0.6, 0.4, 0, 'sine', 0.04), wobble: [6, 60] }, { ...tone(1050, 390, 0.6, 0.25, 0, 'sine', 0.04), wobble: [6, 60] }],
  },
  frostGhostHurt: {
    peak: 0.18,
    noise: [air(900, 700, 0.16, 0.2, 0.8, 0, 0.03)],
    tones: [{ ...tone(620, 480, 0.18, 0.4, 0, 'sine', 0.02), wobble: [7, 45] }, tone(2600, 2600, 0.12, 0.06, 0.02), tone(3300, 3300, 0.1, 0.05, 0.05)],
  },
  frostGhostBeaten: {
    peak: 0.22,
    noise: [air(1500, 500, 0.6, 0.2, 0.8, 0, 0.1)],
    tones: [{ ...tone(700, 260, 0.6, 0.4, 0, 'sine', 0.04), wobble: [6, 60] }, tone(2600, 2400, 0.3, 0.06, 0.1), tone(3300, 3000, 0.3, 0.05, 0.2)],
  },
  eagleHurt: {
    peak: 0.19,
    tones: [sung(1350, 1250, 0.07, 0.4, [2400, 2300, 5], 0, undefined, 'sawtooth', 0.006),
      sung(1380, 1260, 0.07, 0.35, [2400, 2300, 5], 0.085, undefined, 'sawtooth', 0.006)],
  },
  eagleBeaten: { peak: 0.23, tones: [sung(1500, 900, 0.42, 0.4, [2700, 1800, 4], 0, [20, 30])] },
  captainHurt: {
    peak: 0.21,
    tones: [sung(140, 118, 0.15, 0.4, [520, 480, 3]), sung(140, 118, 0.15, 0.25, [1500, 1400, 5])],
  },
  captainBeaten: {
    peak: 0.25,
    tones: [sung(170, 105, 0.45, 0.4, [650, 420, 3], 0, [5, 25]), sung(170, 105, 0.45, 0.22, [1700, 1200, 5], 0, [5, 25])],
  },
  golemHurt: {
    peak: 0.3,
    noise: [air(400, 200, 0.3, 0.5, 1, 0, 0.01)],
    tones: [sung(70, 58, 0.35, 0.4, [300, 240, 2])],
  },
  golemBeaten: {
    peak: 0.4,
    noise: [air(200, 60, 1.2, 0.4, 0.8, 0, 0.05), ...clicks([0.3, 0.45, 0.62, 0.8, 0.95], 1200, 0.05, 0.2, 2)],
    tones: [sung(80, 40, 1.1, 0.45, [320, 180, 2], 0, [3, 20])],
  },
  kingHurt: { peak: 0.28, noise: rattle(6, 0.14, 0.28), tones: [sung(120, 100, 0.22, 0.4, [580, 480, 3])] },
  kingBeaten: { peak: 0.36, noise: rattle(16, 0.85, 0.26), tones: [sung(130, 70, 0.9, 0.4, [600, 380, 3], 0, [4, 30])] },
  bigGhostHurt: {
    peak: 0.28,
    noise: [air(800, 600, 0.28, 0.25, 0.8, 0, 0.05)],
    tones: [{ ...tone(380, 300, 0.3, 0.4, 0, 'sine', 0.03), wobble: [6, 50] }, { ...tone(570, 450, 0.3, 0.25, 0, 'sine', 0.03), wobble: [6, 50] }],
  },
  bigGhostBeaten: {
    peak: 0.34,
    noise: [air(1200, 300, 1.1, 0.25, 0.8, 0, 0.15)],
    tones: [{ ...tone(520, 140, 1.2, 0.4, 0, 'sine', 0.05), wobble: [5, 70] }, { ...tone(780, 210, 1.2, 0.25, 0, 'sine', 0.05), wobble: [5, 70] }],
  },
  bigEagleHurt: { peak: 0.28, tones: [sung(1100, 950, 0.18, 0.45, [2200, 2000, 4], 0, [22, 30])] },
  bigEagleBeaten: {
    peak: 0.36,
    noise: [air(400, 1200, 0.14, 0.3, 1, 0.5, 0.04), air(400, 1200, 0.14, 0.3, 1, 0.68, 0.04)],
    tones: [sung(1250, 600, 0.8, 0.45, [2500, 1300, 3.5], 0, [16, 40])],
  },
} satisfies Record<string, Cue>;

type VoiceCue = keyof typeof VOICE_CUES;
export type VoiceKind = { [K in VoiceCue]: K extends `${infer V}Hurt` ? V : never }[VoiceCue];

/** Each enemy and boss id's voice, and how fast it plays (small kinds sound smaller). */
export const VOICE_OF: Record<string, readonly [VoiceKind, number]> = {
  skeleton: ['skeleton', 1], captain: ['captain', 1], slime: ['slime', 1], slimeSmall: ['slime', 1.35],
  magmaSlime: ['magma', 1], magmaSlimeSmall: ['magma', 1.35], ghost: ['ghost', 1], frostGhost: ['frostGhost', 1],
  miniEagle: ['eagle', 1], lavaGolem: ['golem', 1], skeletonKing: ['king', 1], giantGhost: ['bigGhost', 1],
  giantEagle: ['bigEagle', 1],
};

export const ALL_MOMENT_CUES = { ...SHOW_CUES, ...BOSS_CUES, ...TELL_CUES, ...STEP_CUES, ...MOTION_CUES, ...VOICE_CUES };
export type MomentId = keyof typeof ALL_MOMENT_CUES;

