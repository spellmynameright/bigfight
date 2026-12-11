import type { GameEvents, HitEvent } from '../core/events';
import type { Vec2 } from '../data/types';
import { clamp, mulberry32 } from '../core/math';
import { ALL_MOMENT_CUES, type MomentId } from './moments';
import { air, blast, bells, note, rush, tone, type Cue } from './recipe';

const F4 = note(-4);
const A4 = note(0);
const C5 = note(3);
const F5 = note(8);
const G5 = note(10);
const A5 = note(12);
const C6 = note(15);
const F6 = note(20);
const A6 = note(24);
const C7 = note(27);

/** A small wooden knock under a bell cue: the press itself. */
const knock = (cue: Cue): Cue => ({ ...cue, noise: [...(cue.noise ?? []), air(2400, 1700, 0.012, 0.06, 3, 0, 0.0008)] });
/** A light glitter that trails a reward. */
const sparkle = (at: number): ReturnType<typeof air> => air(7600, 9400, 0.16, 0.035, 2.2, at, 0.01);

export const cues = {
  swing0: rush(520, 1450, 0.095, 220, 0.23),
  swing1: rush(1900, 740, 0.11, 280, 0.22),
  swing2: rush(910, 2770, 0.14, 245, 0.17),
  weapon: rush(650, 2800, 0.16, 330, 0.17),
  prime: rush(4200, 1500, 0.08, 370, 0.15),
  primeHeavy: rush(390, 1180, 0.16, 183, 0.18),
  chargeElectric: rush(2350, 4110, 0.14, 660, 0.18),
  chargeMagic: rush(550, 2090, 0.18, 552, 0.18),
  chargeFire: rush(580, 1610, 0.22, 205, 0.17),
  bullet: { ...rush(3300, 690, 0.08, 175, 0.24), tones: [tone(520, 124, 0.059, 0.18, 0, 'triangle')] },
  slash: rush(830, 5270, 0.16, 360, 0.21),
  laser: { peak: 0.22, tones: [tone(1860, 480, 0.18, 0.2, 0, 'sawtooth'), tone(1110, 370, 0.16, 0.14)] },
  rocket: rush(290, 2050, 0.31, 94, 0.25),
  shockwave: blast(0.23, 0.29),
  bomb: rush(365, 920, 0.22, 140, 0.23),
  mine: bells([394, 695, 470], 0.038, 0.075, 0.19),
  bolt: { peak: 0.22, noise: [air(4100, 1800, 0.13, 0.19, 1.8)], tones: [tone(1510, 210, 0.12, 0.10, 0, 'square')] },
  orb: bells([420, 592, 851], 0.028, 0.12, 0.20),
  flame: rush(350, 1190, 0.40, 103, 0.24),
  freeze: bells([1980, 1480, 990], 0.036, 0.15, 0.21),
  feather: rush(410, 3050, 0.18, 510, 0.17),
  shield: {
    peak: 0.42,
    noise: [air(3900, 1600, 0.022, 0.11, 2)],
    tones: [tone(1092, 993, 0.13, 0.21), tone(1714, 1626, 0.084, 0.12), tone(536, 412, 0.07, 0.20)],
  },
  mobKo: blast(0.37, 0.67),
  stockKo: blast(0.55, 0.85),
  finalKo: blast(0.8, 0.98, true),
  explosion: blast(0.47, 0.52),
  jump: { peak: 0.26, noise: [air(850, 1250, 0.07, 0.035)], tones: [tone(290, 690, 0.12, 0.15, 0, 'triangle')] },
  doubleJump: { peak: 0.18, tones: [tone(410, 870, 0.12, 0.17, 0, 'triangle'), tone(650, 1240, 0.14, 0.11, 0.032)] },
  land: rush(920, 300, 0.069, 225, 0.28),
  hardLand: rush(1470, 365, 0.11, 195, 0.24),
  respawn: bells([440, 659, 880, 1320], 0.043, 0.16, 0.27),
  pickup: bells([782, 1175], 0.035, 0.092, 0.19),
  powerup: bells([494, 622, 831, 988], 0.046, 0.19, 0.33),
  crate: { peak: 0.29, noise: [air(1010, 370, 0.07, 0.28, 2)], tones: [tone(347, 130, 0.09, 0.26, 0, 'triangle')] },
  waveClear: bells([523, 740, 932, 1047], 0.060, 0.24, 0.39),
  // Under each boss's own arrival, and under the KO at the speakers.
  bossIn: {
    peak: 0.36,
    noise: [air(380, 1600, 0.64, 0.25, 1.4, 0, 0.05)],
    tones: [tone(190, 137, 0.70, 0.32, 0, 'sawtooth', 0.08), tone(307, 208, 0.62, 0.16, 0.08, 'triangle', 0.03)],
  },
  bossOut: { ...blast(0.65, 0.56, true), tones: [tone(724, 83, 0.62, 0.38, 0, 'triangle'), tone(1117, 340, 0.29, 0.16, 0.08)] },
  clear: bells([392, 494, 587, 784, 988], 0.072, 0.22, 0.40),
  fail: bells([586, 494, 369], 0.089, 0.20, 0.33),
  // The menus' family: one bell-and-wood voice, every note in F major (the menu track's key).
  move: bells([F5], 0, 0.049, 0.13),
  confirm: knock(bells([C5, F5], 0.031, 0.098, 0.21)),
  back: knock(bells([F5, C5], 0.044, 0.093, 0.17)),
  tab: knock(bells([G5, C6], 0.028, 0.062, 0.15)),
  card: { ...bells([A5, C6], 0.035, 0.085, 0.18), noise: [air(3800, 2200, 0.05, 0.05, 1.4, 0, 0.004)] },
  toggleOn: knock(bells([C5, G5], 0.045, 0.085, 0.17)),
  toggleOff: knock(bells([G5, C5], 0.045, 0.085, 0.15)),
  locked: {
    peak: 0.17,
    noise: [air(700, 400, 0.05, 0.12, 2, 0, 0.002)],
    tones: [{ ...tone(A4, A4, 0.17, 0.13, 0, 'triangle', 0.004), wobble: [14, 60] }, tone(A4 * 2.76, A4 * 2.76, 0.06, 0.02)],
  },
  tick: bells([F5], 0, 0.045, 0.2),
  buy: knock(bells([A5, C6, F6], 0.043, 0.092, 0.24)),
  error: bells([A4, F4], 0.068, 0.078, 0.19),
  unlock: { ...bells([F5, A5, C6, F6], 0.062, 0.17, 0.27), noise: [sparkle(0.18)] },
  reward: { ...bells([C6, F6, A6, C7, F6], 0.03, 0.075, 0.18), noise: [air(7000, 9000, 0.2, 0.05, 1.5, 0.02, 0.01)] },
  medal: { ...bells([A5, F6], 0.05, 0.2, 0.25), noise: [sparkle(0.06), air(500, 260, 0.04, 0.06, 1, 0, 0.002)] },
  levelUp: { ...bells([C5, F5, A5, C6], 0.075, 0.178, 0.29), noise: [sparkle(0.24)] },
  trophy: {
    ...bells([F5, A5, C6, F6, A5, F6], 0.07, 0.36, 0.3),
    noise: [sparkle(0.3), air(6200, 9000, 0.5, 0.05, 0.6, 0.12, 0.2)],
  },
  prize: {
    peak: 0.3,
    // A lid creaks up, pops open, and coins and a chord pour out.
    noise: [air(300, 900, 0.15, 0.2, 6, 0, 0.1), air(1500, 700, 0.03, 0.25, 1.5, 0.15, 0.001), sparkle(0.36)],
    tones: [F5, A5, C6, F6, A6].flatMap((hz, i) => [
      tone(hz, hz, 0.26, 0.13, 0.17 + 0.05 * i), tone(hz * 2.76, hz * 2.76, 0.1, 0.035, 0.17 + 0.05 * i),
    ]),
  },
  launchCheer: {
    peak: .48,
    noise: [
      air(430, 590, .58, .21, 1.1, 0, .10),
      air(1870, 940, .72, .18, .7, .045, .10),
      ...[.03, .05, .10, .15, .19, .28, .34, .43].map((at, i) => air(2800 - i * 140, 550, .045, .25, 1.45, at)),
    ],
    tones: [tone(1120, 1720, .19, .055, .12, 'sine', .045),
      tone(784, 784, .17, .09, 0), tone(1174, 1174, .23, .065, .075)],
  },
} satisfies Record<string, Cue>;

type CueName = keyof typeof cues;
type HitName = `hit${HitEvent['tier']}-${0 | 1 | 2}`;
export type SoundId = CueName | HitName | MomentId;

const starts: Record<string, CueName> = {
  rustyPistol: 'prime', practiceSword: 'swing2', laserRifle: 'chargeElectric', rocketLauncher: 'primeHeavy',
  energyKatana: 'weapon', thunderHammer: 'primeHeavy', stickyBomb: 'swing0', mineLayer: 'prime',
  lightningStaff: 'chargeElectric', freezeWand: 'chargeMagic', fireWave: 'chargeFire',
  blackHoleOrb: 'chargeMagic', magmaCannon: 'chargeFire', frostSaber: 'weapon',
};

export function weaponStart(weaponId?: string): CueName {
  return weaponId ? starts[weaponId] ?? 'weapon' : 'weapon';
}

const shots: Record<string, CueName> = {
  bullet: 'bullet', gun: 'bullet', slash: 'slash', laser: 'laser', rocket: 'rocket',
  shockwave: 'shockwave', bomb: 'bomb', mine: 'mine', bolt: 'bolt', orb: 'orb',
  flame: 'flame', freeze: 'freeze', feather: 'feather',
};

export function projectileSound(kind: string): CueName {
  return shots[kind] ?? 'orb';
}

export function stereoPosition(pos: Vec2, extent: number): number {
  return clamp(pos.x / extent, -1, 1) * 0.70;
}

const impactBody = [0.022, 0.042, 0.066, 0.079];
const impactPeaks = [0.32, 0.45, 0.59, 0.73];

function impact(tier: HitEvent['tier'], variant: number): Cue {
  const body = impactBody[tier]!;
  const scale = 1 + 0.081 * (variant - 1);
  const noise = [air(3750 * scale, 1130, 0.015, 0.38, 1.2, 0, 0.0006),
    air(1540 * scale, 570, body, 0.31 + tier * 0.025, 1.1)];
  const tones = [tone(730 * scale, 309, body, 0.25, 0.001, 'triangle', 0.0015)];
  if (tier >= 1) tones.push(tone(508 * scale, 230, body, 0.20, 0.002));
  if (tier >= 2) tones.push(tone(219 * scale, 83, body, 0.30, 0.002));
  if (tier === 3) {
    noise.push(air(1750, 570, 0.19, 0.122, 1.5, 0.027));
    tones.push(tone(391, 216, 0.18, 0.075, 0.034, 'triangle', 0.01));
  }
  return { noise, tones, peak: impactPeaks[tier]! };
}

function hitHash(hit: HitEvent): number {
  let hash = 2166136261;
  for (const value of [hit.pos.x, hit.pos.y, hit.dir.x, hit.dir.y, hit.damage, hit.kb, hit.attackerSlot, hit.victimSlot]) {
    hash = Math.imul(hash ^ Math.round(value * 128), 16777619);
  }
  return hash >>> 0;
}

/** 0 to 1, the same for the same hit on every client: picks a voice's pitch. */
export function hitVariation(hit: HitEvent): number {
  return ((hitHash(hit) >>> 4) % 1000) / 1000;
}

export function hitPlayback(hit: HitEvent): { id: SoundId; rate: number } {
  const hash = hitHash(hit);
  const variedRate = 0.94 + ((hash >>> 8) % 127) / 1000;
  if (hit.blocked) return { id: 'shield', rate: variedRate };
  const variant = (hash % 3) as 0 | 1 | 2;
  const rate = Math.max(variedRate, (impactBody[hit.tier]! + 0.002) * 60 / Math.max(1, hit.stopFrames));
  return { id: `hit${hit.tier}-${variant}`, rate };
}

const BAKE_RATE = 32_000;
const FADE_TAIL = 0.006;

const recipes = (): [SoundId, Cue][] => {
  const bank = [...Object.entries(cues), ...Object.entries(ALL_MOMENT_CUES)] as [SoundId, Cue][];
  const hits: [HitName, Cue][] = [];
  for (const tier of [0, 1, 2, 3] as const) {
    for (const variant of [0, 1, 2] as const) hits.push([`hit${tier}-${variant}`, impact(tier, variant)]);
  }
  return [...bank, ...hits];
};

function envelope(param: AudioParam, start: number, length: number, level: number, attack = 0.003): void {
  param.setValueAtTime(0, start);
  param.linearRampToValueAtTime(level, start + attack);
  param.exponentialRampToValueAtTime(0.0001, start + length - 0.001);
  param.linearRampToValueAtTime(0, start + length);
}

/** Every sound a menu press can make (the `ui` kinds): baked first, so the first press of a cold load is heard. */
const MENU_SOUNDS: Record<GameEvents['ui']['kind'], true> = {
  move: true, confirm: true, back: true, buy: true, error: true, unlock: true, reward: true, medal: true, levelUp: true,
  launchCheer: true, tab: true, card: true, toggleOn: true, toggleOff: true, locked: true, tick: true, trophy: true, prize: true,
};
/** Silence between cues on a render's timeline. */
const GAP = Math.ceil(BAKE_RATE * 0.025);
/** Cues rendered together. A render's cost grows with its nodes times its length, so small batches bake far faster. */
const BATCH = 12;

interface Clip {
  name: SoundId;
  cue: Cue;
  /** Where each noise layer starts reading the shared noise, drawn in recipe order so every bake is the same. */
  offsets: number[];
  /**
   * The cue's place on one timeline of every cue, in samples. A render's result depends on where in it a sound
   * starts, so each batch keeps every cue at this place and bakes exactly what one render of them all would.
   */
  start: number;
  length: number;
}

let plan: { clips: Clip[]; noise: Float32Array<ArrayBuffer> } | undefined;
let menuBaked: Promise<Map<SoundId, AudioBuffer>> | undefined;
let baked: Promise<Map<SoundId, AudioBuffer>> | undefined;

function bakePlan(): { clips: Clip[]; noise: Float32Array<ArrayBuffer> } {
  if (plan) return plan;
  const rng = mulberry32(0x7086);
  const noise = new Float32Array(BAKE_RATE * 4);
  for (let i = 0; i < noise.length; i++) noise[i] = rng() * 2 - 1;
  let cursor = 0;
  const clips = recipes().map(([name, cue]) => {
    const layers = [...(cue.noise ?? []), ...(cue.tones ?? [])];
    const length = Math.ceil(BAKE_RATE * (Math.max(...layers.map(layer => (layer.at ?? 0) + layer.length)) + FADE_TAIL));
    const start = cursor;
    cursor += length + GAP;
    return { name, cue, offsets: (cue.noise ?? []).map(() => rng() * 2), start, length };
  });
  return plan = { clips, noise };
}

/** The menu sounds alone: ready well before the rest. */
export function bakeMenuEffects(): Promise<Map<SoundId, AudioBuffer>> {
  return menuBaked ??= (async () => {
    const { clips, noise } = bakePlan();
    return renderEffects(clips.filter(clip => clip.name in MENU_SOUNDS), noise);
  })();
}

/** Every cue: the menu sounds first, then the rest in small batches, one after another. */
export function bakeEffects(): Promise<Map<SoundId, AudioBuffer>> {
  return baked ??= (async () => {
    const bank = new Map(await bakeMenuEffects());
    const { clips, noise } = bakePlan();
    const rest = clips.filter(clip => !(clip.name in MENU_SOUNDS));
    for (let i = 0; i < rest.length; i += BATCH) {
      for (const [name, buffer] of await renderEffects(rest.slice(i, i + BATCH), noise)) bank.set(name, buffer);
    }
    return bank;
  })();
}

async function renderEffects(clips: readonly Clip[], samples: Float32Array<ArrayBuffer>): Promise<Map<SoundId, AudioBuffer>> {
  const end = Math.max(...clips.map(clip => clip.start + clip.length));
  const offline = new OfflineAudioContext(1, end, BAKE_RATE);
  const noise = offline.createBuffer(1, samples.length, BAKE_RATE);
  noise.copyToChannel(samples, 0);
  for (const { cue, start, offsets } of clips) {
    const at = start / BAKE_RATE;
    for (const layer of cue.tones ?? []) {
      const when = at + (layer.at ?? 0);
      const source = offline.createOscillator();
      source.type = layer.type ?? 'sine';
      source.frequency.setValueAtTime(layer.from, when);
      source.frequency.exponentialRampToValueAtTime(layer.to, when + layer.length);
      const gain = offline.createGain();
      envelope(gain.gain, when, layer.length, layer.gain, layer.attack);
      if (layer.wobble) {
        const lfo = offline.createOscillator();
        lfo.frequency.value = layer.wobble[0];
        const depth = offline.createGain();
        depth.gain.value = layer.wobble[1];
        lfo.connect(depth).connect(source.detune);
        lfo.start(when);
        lfo.stop(when + layer.length);
      }
      if (layer.band) {
        const band = offline.createBiquadFilter();
        band.type = 'bandpass';
        band.Q.value = layer.band[2];
        band.frequency.setValueAtTime(layer.band[0], when);
        band.frequency.exponentialRampToValueAtTime(layer.band[1], when + layer.length);
        source.connect(band).connect(gain).connect(offline.destination);
      } else {
        source.connect(gain).connect(offline.destination);
      }
      source.start(when);
      source.stop(when + layer.length);
    }
    (cue.noise ?? []).forEach((layer, index) => {
      const when = at + (layer.at ?? 0);
      const source = offline.createBufferSource();
      source.buffer = noise;
      const filter = offline.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = layer.q ?? 1;
      filter.frequency.setValueAtTime(layer.from, when);
      filter.frequency.exponentialRampToValueAtTime(layer.to, when + layer.length);
      const gain = offline.createGain();
      envelope(gain.gain, when, layer.length, layer.gain, layer.attack);
      source.connect(filter).connect(gain).connect(offline.destination);
      source.start(when, offsets[index]!, layer.length);
    });
  }
  const rendered = (await offline.startRendering()).getChannelData(0);
  const bank = new Map<SoundId, AudioBuffer>();
  for (const { name, cue, start, length } of clips) {
    const buffer = offline.createBuffer(1, length, BAKE_RATE);
    const output = buffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(rendered[start + i]!));
    for (let i = 0; i < length; i++) output[i] = rendered[start + i]! * cue.peak / peak;
    bank.set(name, buffer);
  }
  return bank;
}
