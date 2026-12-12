import { clamp } from '../../core/math';
import { attack, direct, type Aim, type Move, type Score, type Strike } from './Encounter';
import { StarfallBoss, type BossCallbacks } from './StarfallBoss';

const TOLL = attack('bellBloomToll', 'slam', 24, 12.5, 76);
const CHORD = attack('bellBloomChord', 'cast', 21, 11, 74);
const VINE = attack('bellBloomVine', 'slash', 19, 11, 52);
const PEAL = attack('bellBloomPeal', 'slam', 26, 13, 70);

// First downbeat after a long count-in. Each next strike is exactly one beat later,
// including the previous strike's eight live steps. The closing peal waits an extra half beat.
const interval = (a: Aim) => 54 - a.tier * 4;
const LIVE = 8;
const bell = (a: Aim, x: number, w: number): Strike => ({ x, y: a.floor + 4.5, w, h: 9 });

const toll = direct(a => ({
  attack: TOLL, dir: a.targetX >= a.x ? 1 : -1, warn: interval(a) + 5, live: LIVE, rest: 0, safePads: true,
  hits: [bell(a, a.targetX, 3.25)],
}));

/** Ring alternating pairs of bells across the garden. The skipped bells leave two broad exits. */
const chord: Move = a => {
  const cell = (a.right - a.left) / 4;
  const first = a.targetX < (a.left + a.right) / 2 ? 0 : 1;
  return {
    attack: CHORD, dir: first ? 1 : -1, warn: interval(a) - LIVE, live: LIVE, rest: 0, safePads: true,
    hits: [first, first + 2].map(i => bell(a, a.left + (i + 0.5) * cell, Math.min(3.3, cell * 0.55))),
  };
};

const vine: Move = a => {
  const dir = a.targetX >= a.x ? 1 : -1;
  const edge = dir === 1 ? a.right : a.left;
  const y = a.floor + (a.targetY > a.floor + 2 ? 3.7 : 0.62);
  return {
    attack: VINE, dir, warn: interval(a) - LIVE, live: LIVE, rest: 0,
    hits: [{ x: (a.x + edge) / 2, y, w: Math.abs(edge - a.x), h: 1.24 }],
  };
};

const peal: Move = a => {
  const x = clamp(a.targetX, a.left + 2, a.right - 2);
  const hits = [bell(a, x, 3.6)];
  for (const side of [-1, 1]) {
    const echo = x + side * 6.4;
    if (echo > a.left && echo < a.right) hits.push(bell(a, echo, 2.8));
  }
  return {
    attack: PEAL, dir: a.targetX >= a.x ? 1 : -1, warn: interval(a) * 1.5 - LIVE, live: LIVE,
    rest: 48 - 5 * a.tier, hits, safePads: true,
  };
};

const OPEN = [toll, chord, peal];
const SWING = [toll, chord, vine, peal];
const REPRISE = [toll, vine, chord, vine, peal];
const SYNCOPATION = [toll, chord, vine, chord, peal];
export const bloomScore: Score = (tier, round) => {
  if (tier === 0) return OPEN;
  if (tier === 1) return SWING;
  return round % 2 ? SYNCOPATION : REPRISE;
};

export class BellBloom extends StarfallBoss {
  constructor(...callbacks: BossCallbacks) {
    super('bellBloom', bloomScore, ...callbacks);
  }
}
