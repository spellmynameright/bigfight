import type { Fighter } from '../entities/Fighter';

type Route = -1 | 0 | 1; // sweep, full chain, aerial
type Rush = [enemy: string, x: number, enter: number, run: number, strike: number, route: Route];
interface Duel {
  line: string;
  color: number;
  rushes: Rush[];
  // Music pulses and simulation ticks of the contacts, then the end of recovery.
  pulses: number[];
  frames: number[];
  recovery?: { from: number; speed: number };
  // Music pulse to fraction of the approach speed shed by contact.
  easeIntoHit?: Record<number, number>;
}

export const duelTime = (id: string) => id === 'shade' ? 5 : 3.75;

export const duels: Record<string, Duel> = {
  volt: {
    line: 'Two ghosts were draining the city’s last battery.',
    color: 0x45ecff, rushes: [['ghost', 2.50, 0, 0, 10, 1], ['frostGhost', -3.39, 7, 39, 57, 0]],
    pulses: [2, 4, 10, 12, 15, 20], frames: [15, 27, 62, 73, 90, 125], recovery: { from: 27, speed: .85 },
  },
  grim: {
    line: 'Lava slimes blocked the way to the miners.',
    color: 0xffb541, rushes: [['magmaSlime', 2.85, 0, 0, 12, 0], ['magmaSlime', 7.65, 13, 80, 94, -1]],
    pulses: [2, 3, 5, 8, 10, 12], frames: [19, 36, 56, 101, 124, 160],
    easeIntoHit: { 3: .65, 8: .45 },
  },
  ace: {
    line: 'The bandits who cut the brakes blocked Ace’s way.',
    color: 0xffd15a, rushes: [['captain', -3.2, 0, 0, 10, -1], ['skeleton', 3.35, 28, 53, 71, 1]],
    pulses: [3, 6, 12, 16, 24], frames: [14, 31, 75, 88, 126],
    easeIntoHit: { 12: .42 },
  },
  blaze: {
    line: 'Ice ghosts swooped in to snuff out the last ember.',
    color: 0xff5428, rushes: [['frostGhost', 3.2, 0, 0, 11, 0], ['frostGhost', -3.48, 6, 55, 74, 1]],
    pulses: [2, 3, 5, 10, 12, 16], frames: [16, 28, 43, 79, 93, 125],
    easeIntoHit: { 3: .55 },
  },
  nova: {
    line: 'A ghost tried to steal the fallen star.',
    color: 0xb097ff, rushes: [['ghost', -4.05, 0, 0, 18, 0]],
    pulses: [3, 5, 8, 12], frames: [24, 38, 56, 91],
  },
  shade: {
    line: 'Two raiders tried to put out the lights.',
    color: 0xd363ff, rushes: [['skeleton', 3.2, 0, 0, 10, 0], ['captain', -3.25, 17, 51, 69, 0]],
    pulses: [1, 2, 3, 4, 6, 7, 8, 9, 12], frames: [14, 25, 39, 48, 73, 84, 98, 105, 124],
    easeIntoHit: { 3: .42, 8: .42 },
  },
  titan: {
    line: 'A scrap collector had come for the little bots.',
    color: 0xff9656, rushes: [['captain', 4.3, 0, 0, 18, 0]],
    pulses: [4, 7, 13, 20], frames: [26, 43, 65, 108],
  },
  rex: {
    line: 'Two hungry slimes thought the egg was breakfast.',
    color: 0xadf948, rushes: [['slime', -3.2, 0, 0, 11, 1], ['slime', 2.22, 12, 44, 64, -1]],
    pulses: [2, 5, 12, 17, 24], frames: [17, 32, 70, 88, 131],
    easeIntoHit: { 2: .5 },
  },
  frost: {
    line: 'A lava slime was melting the ice under the chick!',
    color: 0x90faff, rushes: [['magmaSlime', 3.8, 0, 0, 16, -1]],
    pulses: [4, 8, 12], frames: [23, 44, 85],
  },
};

// Queue the alternate finish during the first hit. Leave the stick neutral
// on the opening swing so the fighter plants before taking off.
export function fightInputs(duel: Duel, frame: number, cast: Fighter[]): void {
  const hero = cast[0]!;
  let active = duel.rushes[0]!;
  for (const [i, rush] of duel.rushes.entries()) {
    const [, x, enter, run, strike] = rush;
    const foe = cast[i + 1]!;
    foe.intents.moveX = frame >= enter && !foe.damage ? -Math.sign(x) : 0;
    foe.intents.attackPressed = frame === strike + 1;
    if (frame >= run) active = rush;
  }
  const [, x, , run, strike, route] = active;
  hero.intents.aimX = Math.sign(x);
  hero.intents.moveX = frame >= run && frame < strike ? Math.sign(x) : 0;
  hero.intents.attackPressed = frame >= strike && frame < strike + (route ? 13 : 30);
  hero.intents.moveY = frame > strike ? route : 0;
}

export function fightTick(duel: Duel, time: number): number {
  const { pulses, frames } = duel;
  const pulse = time * pulses[pulses.length - 1]! / 5;
  let from = 0, start = 0;
  for (const [i, end] of pulses.entries()) {
    const to = frames[i]!;
    if (pulse <= end) {
      const p = (pulse - start) / (end - start);
      // Get the feet back under a flying kick before the turn. Preserve both contacts.
      const lead = duel.recovery?.from === from ? duel.recovery.speed : 0;
      // Borrow time from the middle of the windup for the shoulder turn.
      // Both endpoints stay on the score and the opening speed is unchanged.
      const ease = duel.easeIntoHit?.[end] ?? 0;
      return from + (to - from) * p * (1 + (lead + ease * p) * (1 - p));
    }
    from = to;
    start = end;
  }
  return from;
}
