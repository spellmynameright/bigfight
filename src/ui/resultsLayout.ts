import { levelById } from '../data/levels';
import type { GameModeId, Payout } from '../progress/types';

/** The tip a lost fight shows on the results screen, as a pure rule. */
export interface LoseTip {
  iconName: string;
  text: string;
}

/** What the header tells us about the fight that was lost. */
export interface LostFight {
  mode: GameModeId;
  levelId?: number;
}

const ISLAND_TIPS: Readonly<Record<number, string>> = {
  17: 'Jump into the wind at either edge to ride it up!',
  18: 'Let the eagles swoop past. Ride the wind behind them!',
  19: 'Dodge the slam, then jump over Gale Crab!',
  20: 'Duck on a flower to stay on the ground.',
  21: 'Ride a spring flower over the slimes. Watch for ghosts!',
  22: 'Wait for the beat. Step between the marked spots!',
  23: 'Fall through a star ring to slow down.',
  24: 'Leave the slow zone to drop past the eagles!',
  25: 'Move out of the dive mark. Hit Orbit Owl after landing!',
};

const GENERAL_TIPS: readonly LoseTip[] = [
  { iconName: 'jump', text: 'Knocked off the edge? Jump, then jump again to get back!' },
  { iconName: 'sword', text: 'Craft a new weapon in the Market and hit even harder.' },
  { iconName: 'crown', text: 'Every fight gives your fighter XP. Higher levels win prizes!' },
  { iconName: 'heart', text: 'Wait for the right moment. Hit, then get out of the way!' },
];

/**
 * One useful tip for a lost fight. A boss fight gets a boss tip, a wave or
 * Rumble Road fight gets one for its mode; otherwise a general tip that
 * changes from level to level, so trying again does not repeat one forever.
 */
export function loseTip(fight: LostFight, payouts: readonly Payout[] = []): LoseTip {
  const level = fight.levelId !== undefined ? safeLevel(fight.levelId) : null;
  const islandTip = level && ISLAND_TIPS[level.id];
  if (level && islandTip) return { iconName: level.bossId ? 'skull' : 'jump', text: islandTip };
  if (level?.bossId || fight.mode === 'bossRush') {
    return { iconName: 'skull', text: 'Bosses wind up before a big hit. Jump away, then hit back!' };
  }
  if (fight.mode === 'endless') {
    const record = payouts.some((payout) => payout.kind === 'record');
    return record
      ? { iconName: 'trophy', text: 'You beat your best wave! Stay near the middle to go even further.' }
      : { iconName: 'flag', text: 'Stay near the middle. Enemies knock you off from the edges!' };
  }
  if (fight.mode === 'road') return { iconName: 'heart', text: 'Rumble Road is long. Try not to lose a life early on!' };
  const index = (fight.levelId ?? 0) % GENERAL_TIPS.length;
  return GENERAL_TIPS[index]!;
}

function safeLevel(levelId: number): ReturnType<typeof levelById> | null {
  try {
    return levelById(levelId);
  } catch {
    return null;
  }
}
