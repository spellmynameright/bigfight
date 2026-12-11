import type { InputDevice } from '../../input/device';
import { el } from '../dom';
import { keyCap } from '../keyCaps';

/** One hint: cap groups ("RMB E" is two caps) and what they do. */
export type Hint = readonly [caps: string, what: string];

/** The fight's key hints for each kind of controls; touch shows none (its buttons say what they do). */
export const HINTS: Readonly<Record<InputDevice, readonly Hint[]>> = {
  keys: [
    ['WASD', 'MOVE'],
    ['SPACE', 'JUMP'],
    ['LMB', 'ATTACK'],
    ['RMB E', 'WEAPON'],
    ['ESC', 'PAUSE'],
    ['?', 'HELP'],
  ],
  pad: [
    ['PAD_STICK', 'MOVE'],
    ['PAD_A', 'JUMP'],
    ['PAD_X', 'ATTACK'],
    ['PAD_B PAD_RT', 'WEAPON'],
    ['PAD_START', 'PAUSE'],
  ],
  touch: [],
};

/** Replaces `strip`'s children with the hints for `device`. */
export function renderHints(strip: HTMLElement, device: InputDevice): void {
  strip.replaceChildren();
  strip.dataset.device = device;
  for (const [caps, what] of HINTS[device]) {
    const chip = el('span', 'fh-hint', strip);
    for (const cap of caps.split(' ')) keyCap(cap, chip, true);
    el('span', 'fh-hint-what', chip).textContent = what;
  }
}
