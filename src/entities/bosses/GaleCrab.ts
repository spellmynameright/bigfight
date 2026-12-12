import { clamp } from '../../core/math';
import { attack, direct, type Move, type Score } from './Encounter';
import { StarfallBoss, type BossCallbacks } from './StarfallBoss';

const CLAW = attack('galeCrabSlam', 'slam', 23, 12.5, 57);
const RUN = attack('galeCrabSkitter', 'lunge', 18, 10.5, 48);
const SAIL = attack('galeCrabGust', 'cast', 17, 10, 65);
const PINCH = attack('galeCrabPincer', 'slash', 21, 11.5, 54);

/** Kite-assisted bound to put the big claw over the locked spot. The back claw stays tucked. */
const slam = direct(a => {
  const dir = a.targetX >= a.x ? 1 : -1;
  const reach = a.halfW + 1.05;
  const x = clamp(a.targetX - dir * reach, a.left + a.halfW, a.right - a.halfW);
  return {
    attack: CLAW, dir, warn: 49 - a.tier * 4, live: 11, rest: 0,
    launch: { x, y: a.floor }, arcHeight: 2.8,
    hits: [{ x: x + dir * reach, y: a.floor + 1.4, w: 3.7, h: 2.8 }],
  };
});

/** A low claw leads the run. It can be cleared with even the heaviest fighter's first jump. */
const skitter: Move = a => {
  const mid = (a.left + a.right) / 2;
  const dir = Math.abs(a.x - mid) < 2 ? (a.targetX >= a.x ? 1 : -1) : a.x < mid ? 1 : -1;
  const x = dir === 1 ? a.right - a.halfW - 0.45 : a.left + a.halfW + 0.45;
  const lead = dir * (a.halfW - 0.35);
  const live = Math.ceil(Math.abs(x - a.x) * 60 / (15 + 2 * a.tier)) + 1;
  return {
    attack: RUN, dir, warn: 36 - a.tier * 2, live, rest: 0,
    launch: { x: a.x, y: a.floor }, finish: { x, y: a.floor },
    hits: [{ x: a.x + lead, toX: x + lead, y: a.floor + 0.7, w: 2.3, h: 1.4 }],
  };
};

/** The folded sail opens. Its wind catches platform campers as well as feet on the deck. */
const gust: Move = a => {
  const dir = a.x < (a.left + a.right) / 2 ? 1 : -1;
  const y = clamp(a.targetY + 0.68, a.floor + 0.68, a.floor + 7);
  return {
    attack: SAIL, dir, warn: 40 - a.tier * 3, live: 57 - a.tier * 5, rest: 53 - a.tier * 6,
    hits: [{ x: a.x, toX: dir === 1 ? a.right : a.left, y, w: 1.5, h: 1.35 }],
  };
};

const pincer: Move = a => ({
  attack: PINCH, dir: a.targetX >= a.x ? 1 : -1, warn: 38, live: 12, rest: 0,
  hits: [-1, 1].map(side => ({ x: a.x + side * 2.35, y: a.floor + 1, w: 3.1, h: 2 })),
});

const OPEN = [slam, skitter, gust];
const GALE = [slam, skitter, pincer, gust];
const STORM = [slam, skitter, pincer, skitter, gust];
export const crabScore: Score = tier => tier === 0 ? OPEN : tier === 1 ? GALE : STORM;

export class GaleCrab extends StarfallBoss {
  constructor(...callbacks: BossCallbacks) {
    super('galeCrab', crabScore, ...callbacks);
  }
}
