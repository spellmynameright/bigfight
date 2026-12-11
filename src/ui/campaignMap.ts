import { LEVELS } from '../data/levels';
import type { LevelDef, SaveData, StageTheme } from '../data/types';

/**
 * The campaign world: one painted sky, an island for every visit the
 * campaign makes, and one road that runs through every level in order, the
 * way a child follows it with a finger. A place visited twice gets two
 * islands, the second painted as another part of that place. Pure data and
 * rules, so the map screen only draws them and the tests can measure the
 * very road it draws.
 *
 * There are two worlds with the same islands: one that snakes across a
 * computer screen in three rows, and a wider one for phones that zigzags
 * once from left to right and scrolls sideways so every stop stays big
 * enough to press. Positions are in world units from the top left; a world
 * unit is the same size across and down.
 */

/** The painted island pictures, one per place and a second for places visited twice. */
export type IslandPicture =
  | 'rooftop' | 'rooftop2'
  | 'cavern'
  | 'graveyard'
  | 'ghostship' | 'ghostship2'
  | 'peak'
  | 'finale'
  | 'volcano' | 'volcano2'
  | 'ice';

export interface Island {
  /** The place: every level on the island is fought on a stage of this theme. */
  theme: StageTheme;
  picture: IslandPicture;
  /** The levels on this island, in the order the road reaches them. */
  levels: readonly number[];
  /** Centre of the island picture, in world units. */
  x: number;
  y: number;
  /** Width and height of the (square) island picture, in world units. */
  size: number;
  /** Drawn mirrored, for a stretch of road that runs right to left. */
  flip?: boolean;
}

export interface World {
  width: number;
  height: number;
  /** Every visit, in the order the road reaches it. */
  islands: readonly Island[];
}

type Spot = readonly [number, number];

/**
 * Where level stops stand on each picture's flat top, as fractions of the
 * trimmed picture from its top left (art/menus/prepare.py trims them),
 * read off the paintings. A picture has one spot for each level of the
 * visit it is painted for, first reached first.
 */
export const ISLAND_SPOTS: Readonly<Record<IslandPicture, readonly Spot[]>> = {
  rooftop: [[0.5, 0.48]],
  rooftop2: [[0.6, 0.5]],
  cavern: [[0.5, 0.56]],
  graveyard: [[0.28, 0.42], [0.68, 0.38]],
  ghostship: [[0.22, 0.52], [0.78, 0.5]],
  ghostship2: [[0.45, 0.56]],
  peak: [[0.36, 0.52], [0.76, 0.46]],
  finale: [[0.28, 0.32], [0.66, 0.48]],
  volcano: [[0.5, 0.58]],
  volcano2: [[0.5, 0.54]],
  ice: [[0.3, 0.6], [0.72, 0.6]],
};

/** The visits, in road order: picture and levels. Both worlds place these. */
const VISITS: readonly (readonly [StageTheme, IslandPicture, readonly number[]])[] = [
  ['rooftop', 'rooftop', [1]],
  ['cavern', 'cavern', [2]],
  ['graveyard', 'graveyard', [3, 4]],
  ['ghostship', 'ghostship', [5, 6]],
  ['rooftop', 'rooftop2', [7]],
  ['ghostship', 'ghostship2', [8]],
  ['peak', 'peak', [9, 10]],
  ['finale', 'finale', [11, 12]],
  ['volcano', 'volcano', [13]],
  ['ice', 'ice', [14, 15]],
  ['volcano', 'volcano2', [16]],
];

function place(width: number, height: number, spots: readonly (readonly [number, number, number, boolean?])[]): World {
  return {
    width,
    height,
    islands: VISITS.map(([theme, picture, levels], index) => {
      const [x, y, size, flip] = spots[index]!;
      return { theme, picture, levels, x, y, size, ...(flip ? { flip } : {}) };
    }),
  };
}

/**
 * For a computer screen: three rows that snake left to right, back, and
 * right again, the whole journey in view. Rows sit further apart than the
 * islands along a row, so the next stop is always the nearest one; the
 * corner islands sit between rows so the road turns round them.
 */
export const WORLD: World = place(130, 100, [
  [19, 19, 38], [50, 19, 38], [80, 20, 38], [110, 24, 38],
  [111, 54, 38, true], [83, 49, 38, true], [52, 49, 38, true], [20, 58, 38, true],
  [26, 80, 38], [65, 81, 38], [104, 80, 40],
]);

/** For phones: one zigzag from left to right, scrolled sideways. */
export const WIDE_WORLD: World = place(459, 100, [
  [31, 66, 58], [71, 34, 58], [111, 66, 58], [151, 34, 58], [191, 66, 58], [231, 34, 58],
  [271, 66, 58], [311, 34, 58], [346, 66, 58], [386, 34, 58], [428, 64, 62],
]);

/** The island a level stands on. */
export function islandForLevel(level: LevelDef, world: World = WORLD): Island {
  const island = world.islands.find((entry) => entry.levels.includes(level.id));
  if (!island) throw new Error(`No island for level ${level.id}`);
  return island;
}

export interface Stop {
  levelId: number;
  x: number;
  y: number;
  island: Island;
}

/** Where each level's stop stands, in world units. */
export function nodePositions(levels: readonly LevelDef[] = LEVELS, world: World = WORLD): Map<number, Stop> {
  const out = new Map<number, Stop>();
  for (const level of levels) {
    const island = islandForLevel(level, world);
    const index = island.levels.indexOf(level.id);
    const spot = ISLAND_SPOTS[island.picture][index];
    if (!spot) throw new Error(`Island ${island.picture} has no spot for level ${level.id}`);
    const across = island.flip ? 1 - spot[0] : spot[0];
    out.set(level.id, {
      levelId: level.id,
      x: island.x + (across - 0.5) * island.size,
      y: island.y + (spot[1] - 0.5) * island.size,
      island,
    });
  }
  return out;
}

export interface Point { x: number; y: number }

/** One stretch of road between two stops: a cubic curve. */
export interface RoadPiece {
  from: Point;
  bend1: Point;
  bend2: Point;
  to: Point;
}

/**
 * The road through every stop in level order: a smooth curve (Catmull-Rom,
 * as cubic pieces), one piece from each level to the next. The map draws
 * exactly these pieces and the tests walk them.
 */
export function roadPieces(world: World = WORLD, levels: readonly LevelDef[] = LEVELS): RoadPiece[] {
  const stops = nodePositions(levels, world);
  const points = levels.map((level) => stops.get(level.id)!);
  const pieces: RoadPiece[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    pieces.push({
      from: { x: p1.x, y: p1.y },
      bend1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
      bend2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
      to: { x: p2.x, y: p2.y },
    });
  }
  return pieces;
}

/** A point along a road piece, t from 0 (its start) to 1 (its end). */
export function pointOnPiece(piece: RoadPiece, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * piece.from.x + b * piece.bend1.x + c * piece.bend2.x + d * piece.to.x,
    y: a * piece.from.y + b * piece.bend1.y + c * piece.bend2.y + d * piece.to.y,
  };
}

/** The SVG path of the road's first `upTo` pieces. */
export function roadPathData(pieces: readonly RoadPiece[], upTo = pieces.length): string {
  if (pieces.length === 0) return '';
  const n = (value: number): string => value.toFixed(2);
  let out = `M ${n(pieces[0]!.from.x)} ${n(pieces[0]!.from.y)}`;
  for (const piece of pieces.slice(0, upTo)) {
    out += ` C ${n(piece.bend1.x)} ${n(piece.bend1.y)} ${n(piece.bend2.x)} ${n(piece.bend2.y)} ${n(piece.to.x)} ${n(piece.to.y)}`;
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
