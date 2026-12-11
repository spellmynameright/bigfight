import { levelById } from '../data/levels';
import type { GameModeId, Payout } from '../progress/types';

/**
 * How the results screen lays out, as pure rules: the grid that fits every
 * beat on screen at once with no scrolling, and the tip a lost fight shows.
 */

export interface FeedGrid {
  columns: number;
  rows: number;
  /** True when even the widest grid needs the small card style to fit. */
  compact: boolean;
}

/**
 * The fewest columns that fit `count` beat cards in a box of `width` by
 * `height`, every card at least `minWidth` by `minHeight`, `gap` apart.
 * Cards fill down each column first, so the first beat (YOU GOT) is always
 * top left. When nothing fits, the most columns the width allows, compact.
 */
export function feedGrid(count: number, width: number, height: number, minWidth: number, minHeight: number, gap: number): FeedGrid {
  const items = Math.max(1, Math.floor(count));
  const maxColumns = mostColumns(items, width, minWidth, gap);
  for (let columns = 1; columns <= maxColumns; columns += 1) {
    const rows = Math.ceil(items / columns);
    if (rows * minHeight + (rows - 1) * gap <= height) return { columns, rows, compact: false };
  }
  const rows = Math.ceil(items / maxColumns);
  let columns = maxColumns;
  while (columns > 1 && Math.ceil(items / (columns - 1)) === rows) columns -= 1;
  return { columns, rows, compact: true };
}

/**
 * Every grid the feed may take, roomiest first: one column up to the most
 * the width allows at full size, then the same again in the small card
 * style, whose cards may be as narrow as `compactMinWidth`. The screen keeps
 * the first one in which no card spills over.
 */
export function feedGrids(count: number, width: number, minWidth: number, gap: number, compactMinWidth = minWidth): FeedGrid[] {
  const items = Math.max(1, Math.floor(count));
  const grids: FeedGrid[] = [];
  for (const compact of [false, true]) {
    const maxColumns = mostColumns(items, width, compact ? Math.min(minWidth, compactMinWidth) : minWidth, gap);
    for (let columns = 1; columns <= maxColumns; columns += 1) {
      const rows = Math.ceil(items / columns);
      // Filled down each column, one column fewer would hold them all: skip the empty column.
      if (columns > 1 && Math.ceil(items / (columns - 1)) === rows) continue;
      grids.push({ columns, rows, compact });
    }
  }
  return grids;
}

function mostColumns(items: number, width: number, minWidth: number, gap: number): number {
  return Math.max(1, Math.min(items, Math.floor((width + gap) / (minWidth + gap))));
}

export interface LoseTip {
  iconName: string;
  text: string;
}

/** What the header tells us about the fight that was lost. */
export interface LostFight {
  mode: GameModeId;
  levelId?: number;
}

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
