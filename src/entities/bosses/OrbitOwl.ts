import { TIMESTEP } from '../../config';
import { clamp } from '../../core/math';
import { attack, direct, type Aim, type Beat, type Move, type Score, type Shot } from './Encounter';
import { StarfallBoss, type BossCallbacks } from './StarfallBoss';

const DIVE = attack('orbitOwlDive', 'swoop', 26, 13.5, 68);
const STARS = attack('orbitOwlStars', 'shoot', 17, 10, 55);
const WINGS = attack('orbitOwlWings', 'slash', 22, 12, 51);
const ECLIPSE = attack('orbitOwlEclipse', 'cast', 27, 14, 72);

/** The talons trace the column, then the wings hit the deck. Both share one strike. */
const dive = direct(a => {
  const x = clamp(a.targetX, a.left + a.halfW, a.right - a.halfW);
  const steps = 21 - a.tier * 2;
  const y = a.floor + 7.6;
  return {
    attack: DIVE, dir: x >= a.x ? 1 : -1, warn: 50 - a.tier * 4, live: steps + 6, rest: 22 - 4 * a.tier,
    launch: { x, y }, finish: { x, y: a.floor }, diveSteps: steps,
    hits: [
      { x, y: y + 1, toY: a.floor + 1, w: 2.8, h: 2 },
      { x, y: a.floor + 0.75, w: 5.6, h: 1.5, delay: steps - 1 },
    ],
  };
});

/** A pair of wing tips sweep out from the owl, leaving the middle open. */
const wings: Move = a => {
  const x = (a.left + a.right) / 2;
  const y = a.floor + (a.targetY > a.floor + 2.2 ? 3.6 : 0.68);
  return {
    attack: WINGS, dir: a.targetX >= x ? 1 : -1, warn: 39 - a.tier * 3, live: 38 - 3 * a.tier, rest: 0,
    launch: { x, y: a.floor + 1.4 },
    hits: [-1, 1].map(side => ({ x: x + side * 2.3, toX: side === 1 ? a.right : a.left, y, w: 1.8, h: 1.36 })),
  };
};

/** Stars can be smashed. Horizontal lanes keep an entire fighter's height clear between them. */
function stars(a: Aim, returning: boolean): Beat {
  const mid = (a.left + a.right) / 2;
  const dir = (returning ? a.x : a.targetX) >= mid ? 1 : -1;
  const x = dir === 1 ? a.left + a.halfW : a.right - a.halfW;
  const speed = 18 + 2 * a.tier;
  const steps = Math.ceil((a.right - a.left - a.halfW) / (speed * TIMESTEP));
  const low = a.floor + (returning ? 2.85 : 0.68);
  const shots: Shot[] = [];
  for (let i = 0; i < (a.tier ? 3 : 2); i += 1) {
    shots.push({
      x, y: low + i * 3.6, dir,
      def: {
        id: 'orbitOwlStar', visual: 'orb', speed, angleDeg: 0, gravityScale: 0, hp: 1,
        lifetime: (steps + 0.5) * TIMESTEP, radius: 0.4, color: 0xffdf70, trailColor: 0x64cfff,
      },
    });
  }
  return {
    attack: STARS, dir, warn: 43 - 3 * a.tier, live: steps, rest: a.tier === 2 ? 0 : 46 - 6 * a.tier,
    launch: { x, y: a.floor + 1.1 }, arcHeight: 3, hits: [], shots,
  };
}

const volley: Move = a => stars(a, false);
const returnVolley: Move = a => stars(a, true);

/** Last quarter only. The astrolabe closes on the centre and the two outer terraces. */
const eclipse: Move = a => {
  const x = (a.left + a.right) / 2;
  const span = (a.right - a.left) / 3;
  return {
    attack: ECLIPSE, dir: a.targetX >= x ? 1 : -1, warn: 52, live: 12, rest: 47,
    launch: { x, y: a.floor },
    hits: [-1, 0, 1].map(i => ({ x: x + span * i, y: a.floor + 4.8, w: 4, h: 9.6 })),
    safePads: true,
  };
};

const NIGHT = [dive, wings, volley];
const ORBIT = [dive, wings, dive, volley];
const TOTALITY = [eclipse, dive, wings, volley, returnVolley, dive];
export const owlScore: Score = tier => tier === 0 ? NIGHT : tier === 1 ? ORBIT : TOTALITY;

export class OrbitOwl extends StarfallBoss {
  constructor(...callbacks: BossCallbacks) {
    super('orbitOwl', owlScore, ...callbacks);
  }
}
