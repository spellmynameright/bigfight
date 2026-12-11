import type { HitEvent } from '../core/events';
import type { Vec2 } from '../data/types';
import { clamp, mulberry32 } from '../core/math';

type Tone = { from: number; to: number; length: number; gain: number; at?: number; type?: OscillatorType; attack?: number };
type Noise = { from: number; to: number; length: number; gain: number; q?: number; at?: number; attack?: number };
type Cue = { peak: number; tones?: Tone[]; noise?: Noise[] };

const tone = (from: number, to: number, length: number, gain: number, at = 0, type: OscillatorType = 'sine', attack = 0.003): Tone =>
  ({ from, to, length, gain, at, type, attack });
const air = (from: number, to: number, length: number, gain: number, q = 1, at = 0, attack = 0.003): Noise =>
  ({ from, to, length, gain, q, at, attack });
const bells = (notes: readonly number[], step: number, length: number, peak: number): Cue => ({
  peak,
  tones: notes.flatMap((hz, i) => [
    tone(hz, hz, length, 0.13, i * step),
    tone(hz * 2.76, hz * 2.76, length * 0.45, 0.035, i * step),
  ]),
});
const rush = (from: number, to: number, length: number, hz: number, peak: number): Cue => ({
  peak,
  noise: [air(from, to, length, 0.2, 1.25, 0, 0.018)],
  tones: [tone(hz, hz * 0.65, length * 0.78, 0.05, 0.006, 'triangle', 0.012)],
});
const blast = (duration: number, peak: number, final = false): Cue => ({
  peak,
  noise: [air(2500, 370, duration * 0.75, 0.42), air(950, 175, duration, 0.48, 0.8, 0.008)],
  tones: [
    tone(390, 145, duration * 0.62, 0.42, 0, 'triangle'),
    tone(132, 49, duration * 0.7, 0.26, 0.006),
    ...(final ? [tone(580, 301, duration * 0.8, 0.22, 0.035, 'sawtooth'),
      tone(840, 430, duration - 0.08, 0.15, 0.08, 'triangle')] : []),
  ],
});

export const cues = {
  swing0: rush(520, 1450, 0.095, 220, 0.14),
  swing1: rush(1900, 740, 0.11, 280, 0.15),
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
  jump: { peak: 0.15, noise: [air(850, 1250, 0.07, 0.035)], tones: [tone(290, 690, 0.12, 0.15, 0, 'triangle')] },
  doubleJump: { peak: 0.18, tones: [tone(410, 870, 0.12, 0.17, 0, 'triangle'), tone(650, 1240, 0.14, 0.11, 0.032)] },
  land: rush(920, 300, 0.069, 225, 0.15),
  hardLand: rush(1470, 365, 0.11, 195, 0.24),
  respawn: bells([440, 659, 880, 1320], 0.043, 0.16, 0.27),
  pickup: bells([782, 1175], 0.035, 0.092, 0.19),
  powerup: bells([494, 622, 831, 988], 0.046, 0.19, 0.33),
  crate: { peak: 0.29, noise: [air(1010, 370, 0.07, 0.28, 2)], tones: [tone(347, 130, 0.09, 0.26, 0, 'triangle')] },
  waveClear: bells([523, 740, 932, 1047], 0.060, 0.24, 0.39),
  bossIn: {
    peak: 0.57,
    noise: [air(380, 1600, 0.64, 0.25, 1.4, 0, 0.05)],
    tones: [tone(190, 137, 0.70, 0.32, 0, 'sawtooth', 0.08), tone(307, 208, 0.62, 0.16, 0.08, 'triangle', 0.03)],
  },
  bossOut: { ...blast(0.65, 0.56, true), tones: [tone(724, 83, 0.62, 0.38, 0, 'triangle'), tone(1117, 340, 0.29, 0.16, 0.08)] },
  clear: bells([392, 494, 587, 784, 988], 0.072, 0.22, 0.40),
  fail: bells([586, 494, 369], 0.089, 0.20, 0.33),
  move: bells([610], 0, 0.049, 0.13),
  confirm: bells([435, 726], 0.031, 0.098, 0.21),
  back: bells([510, 342], 0.044, 0.093, 0.17),
  buy: bells([740, 932, 1385], 0.043, 0.092, 0.24),
  error: bells([311, 277], 0.068, 0.078, 0.19),
  unlock: bells([554, 695, 827, 1244], 0.062, 0.17, 0.27),
  reward: bells([943, 1047], 0.043, 0.077, 0.17),
  medal: bells([601, 817, 1027], 0.057, 0.174, 0.25),
  levelUp: bells([390, 587, 784, 1174], 0.075, 0.178, 0.29),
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
export type SoundId = CueName | HitName;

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
  const bank = Object.entries(cues) as [CueName, Cue][];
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

let baked: Promise<Map<SoundId, AudioBuffer>> | undefined;

export function bakeEffects(): Promise<Map<SoundId, AudioBuffer>> {
  return baked ??= renderEffects();
}

async function renderEffects(): Promise<Map<SoundId, AudioBuffer>> {
  let cursor = 0;
  const clips = recipes().map(([name, cue]) => {
    const layers = [...(cue.noise ?? []), ...(cue.tones ?? [])];
    const length = Math.ceil(BAKE_RATE * (Math.max(...layers.map(layer => (layer.at ?? 0) + layer.length)) + FADE_TAIL));
    const start = cursor;
    cursor += length + Math.ceil(BAKE_RATE * 0.025);
    return { name, cue, start, length };
  });
  const offline = new OfflineAudioContext(1, cursor, BAKE_RATE);
  const noise = offline.createBuffer(1, BAKE_RATE * 4, BAKE_RATE);
  const rng = mulberry32(0x7086);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = rng() * 2 - 1;
  for (const { cue, start } of clips) {
    const at = start / BAKE_RATE;
    for (const layer of cue.tones ?? []) {
      const when = at + (layer.at ?? 0);
      const source = offline.createOscillator();
      source.type = layer.type ?? 'sine';
      source.frequency.setValueAtTime(layer.from, when);
      source.frequency.exponentialRampToValueAtTime(layer.to, when + layer.length);
      const gain = offline.createGain();
      envelope(gain.gain, when, layer.length, layer.gain, layer.attack);
      source.connect(gain).connect(offline.destination);
      source.start(when);
      source.stop(when + layer.length);
    }
    for (const layer of cue.noise ?? []) {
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
      source.start(when, rng() * 2, layer.length);
    }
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
