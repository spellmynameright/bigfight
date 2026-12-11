import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENEMIES } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { WILD_FIGHTS } from '../data/modes';
import type { StageTheme } from '../data/types';
import { LIVING } from './living';
import { PAINT_KITS } from './paintKits';
import { THEME_KITS } from './themes';

/**
 * How well the fighters stand off each stage, as measured in a browser by
 * `npx tsx scripts/check-backgrounds.mjs readability <url> --write`: the
 * lightest and the darkest fighter on every place a fighter can stand, the
 * contrast along the edge of their silhouette against what is drawn behind
 * it. Node only (tests and the measuring script); the game never reads it.
 */

/** The fighters measured: the lightest and the darkest. */
export const READ_FIGHTERS = ['frost', 'shade'] as const;
/** Screen sizes measured: a desktop, and a phone held sideways. */
export const READ_SIZES = ['1920x1080', '844x390'] as const;
/** The cameras the bar holds at: the steady setting and the dynamic camera's widest. */
export const READ_CAMERAS = ['steady', 'far'] as const;
/** At every place, the median edge contrast is at least this... */
export const MEDIAN_BAR = 3.5;
/** ...and at least this share of the edge (percent) reaches 3:1. */
export const SHARE_BAR = 75;

/**
 * The enemies measured on every stage: all of them, because Endless waves draw
 * from the whole roster on whichever stage the player picks.
 */
export const READ_ENEMIES: readonly string[] = ENEMIES.map(({ id }) => id);

/** The bosses any mode calls on a stage: its campaign boss levels (also Boss Rush and Rumble Road) and Wild Fights. */
export function bossesOn(stageId: string): string[] {
  const bosses = new Set<string>();
  for (const level of LEVELS) if (level.bossId && level.stageId === stageId) bosses.add(level.bossId);
  for (const fight of WILD_FIGHTS) if ('boss' in fight && fight.stageId === stageId) bosses.add(fight.boss);
  return [...bosses];
}

/**
 * A body's own colour against the floor it stands on: the median luminance of
 * its fill (ink left out) against the walking surface under its feet, a WCAG
 * ratio at least this...
 */
export const FLOOR_BAR = 2;
/** ...or, for a body whose hue alone sets it off, a Lab (CIE76) difference of at least this. */
export const FLOOR_DIFFERENCE_BAR = 40;

/**
 * Enemies and bosses known to be under the floor bar, each with why the stage
 * keeps its floor (a body's own colour belongs to the cast, not the stage).
 * The test fails on any other body under the bar, and on a listed one that
 * clears it, so the list only shrinks.
 */
export const KNOWN_UNDER_FLOOR_BAR: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  cavern: {
    captain: 'cast colour: a pale steel blue near the moss floor that every other pale body clears',
    magmaSlime: 'cast colour: its red sits at the moss floor\'s value',
    magmaSlimeSmall: 'cast colour: its tan sits at the moss floor\'s value',
    miniEagle: 'cast colour: its gold sits at the moss floor\'s value',
  },
  ghostship: {
    giantGhost: 'cast colour: the boss\'s grey sits near the deck that every small pale body clears',
    magmaSlime: 'cast colour: its red sits at the deck\'s value and hue',
  },
  peak: Object.fromEntries(['skeleton', 'slime', 'slimeSmall', 'ghost', 'frostGhost', 'miniEagle', 'captain', 'magmaSlimeSmall', 'giantGhost'].map((id) => [id, 'the snow floor is kept: one deep enough for pale bodies reads as ice, not snow'])),
  finale: Object.fromEntries(['skeleton', 'slime', 'slimeSmall', 'ghost', 'frostGhost', 'miniEagle', 'captain', 'magmaSlimeSmall'].map((id) => [id, 'the pale floor is kept: one deep enough for pale bodies hides the Giant Eagle'])),
  icekingdom: Object.fromEntries(['skeleton', 'slime', 'slimeSmall', 'ghost', 'frostGhost', 'miniEagle', 'captain', 'magmaSlimeSmall'].map((id) => [id, 'the ice floor is kept: one deep enough for pale bodies no longer reads as ice'])),
  volcano: Object.fromEntries(['skeleton', 'slime', 'slimeSmall', 'ghost', 'frostGhost', 'miniEagle', 'captain', 'magmaSlimeSmall'].map((id) => [id, 'the ash floor is kept: one deep enough for pale bodies hides the Lava Golem'])),
};

/** One fighter at one camera and size: its worst place by median and by share. */
export interface Reading {
  size: string;
  camera: string;
  fighter: string;
  median: number;
  medianAt: [number, number];
  share: number;
  shareAt: [number, number];
}

/** One body (an enemy, a boss or a measured fighter) at one size: medians over every place and both cameras. */
export interface BodyReading {
  size: string;
  subject: string;
  kind: 'fighter' | 'enemy' | 'boss';
  /** The fill's median luminance against the floor's, as a WCAG ratio. */
  floor: number;
  /** The Lab difference of their mean colours. */
  floorDifference: number;
  /** The same against the backdrop behind the body (recorded, not held to a bar). */
  band: number | null;
  bandDifference: number | null;
}

export interface StageReadings {
  theme: StageTheme;
  /** What the stage drew behind the fighters when they were measured. */
  fingerprint: string;
  readings: Reading[];
  bodies: BodyReading[];
}

const BACKGROUNDS = fileURLToPath(new URL('../../public/backgrounds/', import.meta.url));

/**
 * A digest of everything a stage draws behind the fighters: its backdrop
 * plates, painted platforms and walking surface, its platform colours, its
 * painted kit's layout and its living things. Any change to these needs the
 * stage measured again.
 */
export function stageFingerprint(theme: StageTheme): string {
  const hash = createHash('sha256');
  const folder = `${BACKGROUNDS}${theme}/`;
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.webp')).sort()) {
    hash.update(file);
    hash.update(readFileSync(folder + file));
  }
  hash.update(JSON.stringify(THEME_KITS[theme]));
  hash.update(JSON.stringify(PAINT_KITS[theme] ?? null));
  hash.update(JSON.stringify(LIVING[theme]));
  return hash.digest('hex').slice(0, 16);
}
