import { LEVELS } from '../data/levels';
import { stageById } from '../data/stages';
import type { LevelDef, SaveData, StageTheme } from '../data/types';

/**
 * The campaign world: one painted sky with eight floating islands, one for
 * each place the campaign visits, and a node for every level standing on the
 * island its stage belongs to. Pure data and rules, so the map screen only
 * draws them.
 *
 * There are two worlds with the same islands: one shaped to fill a computer
 * screen, and a wider one for phones that scrolls sideways so every node
 * stays big enough to press. Positions are in world units from the top left.
 */

export interface Island {
  theme: StageTheme;
  /** Centre of the island picture, in world units. */
  x: number;
  y: number;
  /** Width and height of the (square) island picture, in world units. */
  size: number;
}

export interface World {
  width: number;
  height: number;
  /** The eight places, in the order the campaign first visits them. */
  islands: readonly Island[];
}

/**
 * Where level nodes stand on each island's flat top, as fractions of the
 * picture from its top left, read off the painted islands. A level takes the
 * next free spot in campaign order.
 */
export const ISLAND_SPOTS: Readonly<Record<StageTheme, readonly (readonly [number, number])[]>> = {
  rooftop: [[0.38, 0.48], [0.72, 0.43]],
  cavern: [[0.5, 0.52]],
  graveyard: [[0.3, 0.46], [0.7, 0.4]],
  ghostship: [[0.2, 0.49], [0.5, 0.6], [0.8, 0.49]],
  peak: [[0.42, 0.48], [0.76, 0.42]],
  finale: [[0.36, 0.44], [0.66, 0.34]],
  volcano: [[0.22, 0.46], [0.8, 0.44]],
  ice: [[0.38, 0.52], [0.74, 0.48]],
};

/** For a computer screen: two rows of islands, the whole journey in view. */
export const WORLD: World = {
  width: 150,
  height: 100,
  islands: [
    { theme: 'rooftop', x: 18, y: 70, size: 34 },
    { theme: 'cavern', x: 33, y: 27, size: 34 },
    { theme: 'graveyard', x: 66, y: 27, size: 34 },
    { theme: 'ghostship', x: 50, y: 70, size: 34 },
    { theme: 'peak', x: 83, y: 70, size: 34 },
    { theme: 'finale', x: 100, y: 27, size: 34 },
    { theme: 'volcano', x: 117, y: 70, size: 34 },
    { theme: 'ice', x: 133, y: 27, size: 34 },
  ],
};

/** For phones: the same journey stretched out, scrolled sideways. */
export const WIDE_WORLD: World = {
  width: 260,
  height: 100,
  islands: [
    { theme: 'rooftop', x: 24, y: 70, size: 48 },
    { theme: 'cavern', x: 48, y: 27, size: 48 },
    { theme: 'graveyard', x: 98, y: 27, size: 48 },
    { theme: 'ghostship', x: 74, y: 70, size: 48 },
    { theme: 'peak', x: 126, y: 70, size: 48 },
    { theme: 'finale', x: 160, y: 27, size: 48 },
    { theme: 'volcano', x: 196, y: 70, size: 48 },
    { theme: 'ice', x: 232, y: 27, size: 48 },
  ],
};

/** The island a level is fought on: the one painted as its stage. */
export function islandForLevel(level: LevelDef, world: World = WORLD): Island {
  const theme = stageById(level.stageId).theme;
  const island = world.islands.find((entry) => entry.theme === theme);
  if (!island) throw new Error(`No island for ${theme}`);
  return island;
}

/** Where each level's node stands, in world units. */
export function nodePositions(levels: readonly LevelDef[] = LEVELS, world: World = WORLD): Map<number, { x: number; y: number; island: Island }> {
  const used = new Map<StageTheme, number>();
  const out = new Map<number, { x: number; y: number; island: Island }>();
  for (const level of levels) {
    const island = islandForLevel(level, world);
    const index = used.get(island.theme) ?? 0;
    used.set(island.theme, index + 1);
    const spot = ISLAND_SPOTS[island.theme][index];
    if (!spot) throw new Error(`Island ${island.theme} has no spot for level ${level.id}`);
    out.set(level.id, {
      x: island.x + (spot[0] - 0.5) * island.size,
      y: island.y + (spot[1] - 0.5) * island.size,
      island,
    });
  }
  return out;
}

export type NodeState = 'beaten' | 'next' | 'locked';

export interface MapNode {
  levelId: number;
  state: NodeState;
  boss: boolean;
  /** The level's three stars: win, no lives lost, fast. */
  stars: [boolean, boolean, boolean];
}

/** Every level's node as a save sees it. */
export function mapNodes(save: SaveData, levels: readonly LevelDef[] = LEVELS): MapNode[] {
  const beaten = Math.max(0, Math.min(save.levelsBeaten, levels.length));
  return levels.map((level) => {
    const medal = save.medals[String(level.id)];
    const state: NodeState = level.id <= beaten ? 'beaten' : level.id === beaten + 1 ? 'next' : 'locked';
    return {
      levelId: level.id,
      state,
      boss: Boolean(level.bossId),
      stars: [Boolean(medal?.clear), Boolean(medal?.noKo), Boolean(medal?.fast)],
    };
  });
}

/** The level the map opens on: the next one to beat, or the last when all are beaten. */
export function openingLevel(save: SaveData, levels: readonly LevelDef[] = LEVELS): number {
  return Math.min(Math.max(0, save.levelsBeaten) + 1, levels.length);
}

/**
 * Arrow keys walk the path: right and down go to the next level, left and up
 * to the one before. Returns null at either end of the path or when the
 * level that way is locked.
 */
export function pathStep(save: SaveData, from: number, dir: 'left' | 'right' | 'up' | 'down', levels: readonly LevelDef[] = LEVELS): number | null {
  const to = dir === 'right' || dir === 'down' ? from + 1 : from - 1;
  if (to < 1 || to > levels.length) return null;
  return to <= Math.max(0, save.levelsBeaten) + 1 ? to : null;
}
