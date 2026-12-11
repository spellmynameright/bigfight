import { MODES, WILD_FIGHTS as WILD_TABLE } from '../data/modes';
import type { WildFightId } from './types';

export interface ModeUnlock {
  id: 'quick' | 'launch' | 'endless' | 'road' | 'bossRush' | 'wild';
  opensAfterLevel: number;
  hint: string;
}

function hintFor(level: number): string {
  return level <= 0 ? 'Play any time.' : `Beat level ${level}.`;
}

/**
 * Which campaign clear opens each mode, and the line the hub can show.
 * The levels are read from the mode table, so the hub and the fights agree.
 */
export const MODE_UNLOCKS: readonly ModeUnlock[] = [
  { id: 'quick', opensAfterLevel: MODES.quick.opensAfter, hint: hintFor(MODES.quick.opensAfter) },
  { id: 'launch', opensAfterLevel: MODES.launch.opensAfter, hint: hintFor(MODES.launch.opensAfter) },
  { id: 'endless', opensAfterLevel: MODES.endless.opensAfter, hint: hintFor(MODES.endless.opensAfter) },
  { id: 'road', opensAfterLevel: MODES.road.opensAfter, hint: hintFor(MODES.road.opensAfter) },
  { id: 'bossRush', opensAfterLevel: MODES.bossRush.opensAfter, hint: hintFor(MODES.bossRush.opensAfter) },
  { id: 'wild', opensAfterLevel: MODES.wild.opensAfter, hint: 'New fights open as you win.' },
];

export interface WildFightUnlock {
  id: WildFightId;
  opensAfterLevel: number;
}

/**
 * The twelve wild fights and the campaign clear that opens each. Names, rules
 * and levels live in one place, the mode table.
 */
export const WILD_FIGHTS: readonly WildFightUnlock[] = WILD_TABLE.map((fight) => ({
  id: fight.id,
  opensAfterLevel: fight.opensAfter,
}));
