import { WILD_FIGHT_IDS, type WildFightId } from './types';

export interface ModeUnlock {
  id: 'quick' | 'launch' | 'endless' | 'road' | 'bossRush' | 'wild';
  opensAfterLevel: number;
  hint: string;
}

/** Which campaign clear opens each mode, and the line the hub can show. */
export const MODE_UNLOCKS: readonly ModeUnlock[] = [
  { id: 'quick', opensAfterLevel: 0, hint: 'Play any time.' },
  { id: 'launch', opensAfterLevel: 0, hint: 'Play any time.' },
  { id: 'endless', opensAfterLevel: 2, hint: 'Beat level 2.' },
  { id: 'road', opensAfterLevel: 3, hint: 'Beat level 3.' },
  { id: 'bossRush', opensAfterLevel: 8, hint: 'Beat level 8.' },
  { id: 'wild', opensAfterLevel: 0, hint: 'New fights open as you win.' },
];

export interface WildFightUnlock {
  id: WildFightId;
  opensAfterLevel: number;
}

/**
 * Twelve wild fights. Two are open from the start, then two more after
 * campaign levels 3, 6, 9, 12 and 15. Names and rules live with the mode table.
 */
const WILD_GATES = [0, 0, 3, 3, 6, 6, 9, 9, 12, 12, 15, 15] as const;

export const WILD_FIGHTS: readonly WildFightUnlock[] = WILD_FIGHT_IDS.map((id, index) => ({
  id,
  opensAfterLevel: WILD_GATES[index]!,
}));
