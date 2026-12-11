import { TIMESTEP } from '../config';
import { LEVELS } from '../data/levels';
import type { LevelDef, SaveData } from '../data/types';
import type { FightReport, StarKind } from './types';

type LevelWithPar = LevelDef & { parSeconds?: number };

/** 20 seconds a wave, 2.5 a mob, 75 for a boss, rounded up to a multiple of 5. */
export function parSecondsFromRule(level: {
  waves: readonly { enemies: readonly { count: number }[] }[];
  bossId?: string;
}): number {
  let mobs = 0;
  for (const wave of level.waves) {
    for (const group of wave.enemies) mobs += group.count;
  }
  const raw = level.waves.length * 20 + mobs * 2.5 + (level.bossId ? 75 : 0);
  return Math.ceil(raw / 5) * 5;
}

/**
 * A listed parSeconds wins when it is a positive finite number. Until the field
 * is on the level table, the rule above is the par.
 */
export function parSecondsForLevel(level: LevelDef): number {
  const listed = (level as LevelWithPar).parSeconds;
  if (typeof listed === 'number' && Number.isFinite(listed) && listed > 0) return listed;
  return parSecondsFromRule(level);
}

export function parFramesForLevel(level: LevelDef): number {
  return Math.round(parSecondsForLevel(level) / TIMESTEP);
}

export interface EarnedStars {
  clear: boolean;
  noKo: boolean;
  fast: boolean;
}

/**
 * Stars for one campaign clear. The clear star needs only the win. The other
 * two need the fight's own count: a report with no stock count or no clock
 * earns neither, because a star is never given for something nobody measured.
 */
export function starsForReport(report: FightReport, level: LevelDef): EarnedStars {
  if (report.mode !== 'campaign' || !report.won || report.levelId !== level.id) {
    return { clear: false, noKo: false, fast: false };
  }
  const stocksLost = report.stats?.stocksLost;
  const frames = nonNeg(report.stats?.frames);
  return {
    clear: true,
    noKo: typeof stocksLost === 'number' && Number.isFinite(stocksLost) && stocksLost <= 0,
    fast: frames > 0 && frames < parFramesForLevel(level),
  };
}

export function flippedStars(
  before: { clear: boolean; noKo: boolean; fast: boolean },
  earned: EarnedStars,
): StarKind[] {
  const kinds: StarKind[] = [];
  if (earned.clear && !before.clear) kinds.push('clear');
  if (earned.noKo && !before.noKo) kinds.push('noKo');
  if (earned.fast && !before.fast) kinds.push('fast');
  return kinds;
}

export function starTotals(save: SaveData): { earned: number; possible: number } {
  let earned = 0;
  for (const medal of Object.values(save.medals)) {
    if (medal.clear) earned += 1;
    if (medal.noKo) earned += 1;
    if (medal.fast) earned += 1;
  }
  return { earned, possible: LEVELS.length * 3 };
}

/**
 * Bosses in a full Boss Rush. One leg per campaign boss already beaten.
 * After all four, the rush adds the last boss again, so a full run is 5.
 */
export function bossesForFullRush(levelsBeaten: number): number {
  const beaten = [4, 8, 12, 16].filter((levelId) => levelId <= levelsBeaten).length;
  return beaten === 4 ? 5 : beaten;
}

function nonNeg(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}
