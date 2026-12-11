/**
 * The building blocks every baked sound is written in: tones that glide from
 * one pitch to another, and bands of noise that sweep. A tone may pass through
 * a band (a voice's mouth) and may wobble (vibrato). Each layer rises to its
 * level over `attack` seconds and then dies away by its end, so a long attack
 * makes a swell that peaks just before the layer ends.
 */
export type Tone = {
  from: number;
  to: number;
  length: number;
  gain: number;
  at?: number;
  type?: OscillatorType;
  attack?: number;
  /** A band-pass the tone is sung through: centre from, centre to, Q. */
  band?: readonly [number, number, number];
  /** Vibrato: rate in Hz, depth in cents. */
  wobble?: readonly [number, number];
};
export type Noise = { from: number; to: number; length: number; gain: number; q?: number; at?: number; attack?: number };
export type Cue = { peak: number; tones?: Tone[]; noise?: Noise[] };

export const tone = (from: number, to: number, length: number, gain: number, at = 0, type: OscillatorType = 'sine', attack = 0.003): Tone =>
  ({ from, to, length, gain, at, type, attack });
export const air = (from: number, to: number, length: number, gain: number, q = 1, at = 0, attack = 0.003): Noise =>
  ({ from, to, length, gain, q, at, attack });

/** A sung tone: a buzzy source through a moving band, with an optional wobble. */
export const sung = (
  from: number, to: number, length: number, gain: number,
  band: readonly [number, number, number], at = 0, wobble?: readonly [number, number], type: OscillatorType = 'sawtooth', attack = 0.012,
): Tone => ({ from, to, length, gain, at, type, attack, band, ...(wobble ? { wobble } : {}) });

export const bells = (notes: readonly number[], step: number, length: number, peak: number): Cue => ({
  peak,
  tones: notes.flatMap((hz, i) => [
    tone(hz, hz, length, 0.13, i * step),
    tone(hz * 2.76, hz * 2.76, length * 0.45, 0.035, i * step),
  ]),
});

export const rush = (from: number, to: number, length: number, hz: number, peak: number): Cue => ({
  peak,
  noise: [air(from, to, length, 0.2, 1.25, 0, 0.018)],
  tones: [tone(hz, hz * 0.65, length * 0.78, 0.05, 0.006, 'triangle', 0.012)],
});

export const blast = (duration: number, peak: number, final = false): Cue => ({
  peak,
  noise: [air(2500, 370, duration * 0.75, 0.42), air(950, 175, duration, 0.48, 0.8, 0.008)],
  tones: [
    tone(390, 145, duration * 0.62, 0.42, 0, 'triangle'),
    tone(132, 49, duration * 0.7, 0.26, 0.006),
    ...(final ? [tone(580, 301, duration * 0.8, 0.22, 0.035, 'sawtooth'),
      tone(840, 430, duration - 0.08, 0.15, 0.08, 'triangle')] : []),
  ],
});

/** Joins cues into one, each layer moved by its own start; the loudest peak wins. */
export function join(...parts: readonly (readonly [number, Cue])[]): Cue {
  const tones: Tone[] = [];
  const noise: Noise[] = [];
  let peak = 0;
  for (const [at, cue] of parts) {
    peak = Math.max(peak, cue.peak);
    for (const t of cue.tones ?? []) tones.push({ ...t, at: (t.at ?? 0) + at });
    for (const n of cue.noise ?? []) noise.push({ ...n, at: (n.at ?? 0) + at });
  }
  return { peak, tones, noise };
}

/** A cue's length in seconds: the end of its last layer. */
export function cueLength(cue: Cue): number {
  let end = 0;
  for (const layer of [...(cue.tones ?? []), ...(cue.noise ?? [])]) end = Math.max(end, (layer.at ?? 0) + layer.length);
  return end;
}

/** Pitch of a note `semitones` above A4. */
export const note = (semitones: number): number => 440 * 2 ** (semitones / 12);
