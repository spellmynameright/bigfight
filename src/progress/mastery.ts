import type { MaterialId, SaveData } from '../data/types';
import { masterySkinId, masteryTitleId, skinById, titleById } from '../data/skins';
import type { FightStats } from './types';

/** Level 1 starts at 0. Rewards begin at level 2. */
export const MASTERY_THRESHOLDS = [0, 60, 150, 280, 450, 660, 910, 1200, 1530, 1900] as const;

/**
 * Level 8 pays a material bag. The design names the reward and not the counts,
 * so each crafting material pays 2.
 */
export const LEVEL_8_MATERIALS: Record<MaterialId, number> = {
  boneShard: 2,
  slimeGoo: 2,
  ghostEssence: 2,
  feather: 2,
  energyCore: 2,
};

export function masteryClaimId(characterId: string, level: number): string {
  return `mastery:${characterId}:${level}`;
}

export function masteryLevel(xp: number): number {
  const safe = Number.isFinite(xp) ? xp : 0;
  let level = 1;
  for (let index = 0; index < MASTERY_THRESHOLDS.length; index += 1) {
    if (safe >= MASTERY_THRESHOLDS[index]!) level = index + 1;
  }
  return level;
}

export interface MasteryProgress {
  level: number;
  /** Experience earned inside the current level. */
  earned: number;
  /** Experience the next level still needs, or null at level 10. */
  need: number | null;
  /** Threshold of the next level, or null at level 10. */
  next: number | null;
}

export function masteryProgress(xp: number): MasteryProgress {
  const level = masteryLevel(xp);
  const floor = MASTERY_THRESHOLDS[level - 1] ?? 0;
  const next = level >= MASTERY_THRESHOLDS.length ? null : (MASTERY_THRESHOLDS[level] ?? null);
  return {
    level,
    earned: Math.max(0, Math.floor(xp) - floor),
    need: next === null ? null : next - floor,
    next,
  };
}

function count(value: number | undefined, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(max, Math.floor(value));
}

/** Experience this fight grants. New stars are the ones that flipped on this fight. */
export function masteryXpGain(won: boolean, stats: FightStats | undefined, newStars: number): number {
  return 20 + (won ? 10 : 0) + count(stats?.mobKos, 30) + count(stats?.kos, 9_999_999) * 2 + count(newStars, 3) * 10;
}

export interface MasteryGrant {
  level: number;
  gold?: number;
  materials?: Partial<Record<MaterialId, number>>;
  skinId?: string;
  titleId?: string;
  nameplate?: boolean;
}

export function masteryGrant(characterId: string, level: number): MasteryGrant {
  const grant: MasteryGrant = { level };
  if (level === 2) grant.gold = 50;
  if (level === 3) grant.skinId = masterySkinId(characterId, 3);
  if (level === 4) grant.gold = 100;
  if (level === 5) grant.titleId = masteryTitleId(characterId, 5);
  if (level === 6) grant.skinId = masterySkinId(characterId, 6);
  if (level === 7) grant.gold = 200;
  if (level === 8) grant.materials = { ...LEVEL_8_MATERIALS };
  if (level === 9) grant.skinId = masterySkinId(characterId, 9);
  if (level === 10) {
    grant.titleId = masteryTitleId(characterId, 10);
    grant.nameplate = true;
  }
  return grant;
}

export function isSkinUnlocked(save: SaveData, characterId: string, skinId: string): boolean {
  const skin = skinById(skinId);
  if (!skin) return false;
  if (skin.unlock.kind === 'board') return save.claimed.includes('trophy:board');
  if (skin.forCharacter !== characterId) return false;
  return masteryLevel(save.mastery[characterId] ?? 0) >= skin.unlock.level;
}

export function isTitleUnlocked(save: SaveData, titleId: string): boolean {
  const title = titleById(titleId);
  if (!title) return false;
  if (title.unlock.kind === 'row') return save.claimed.includes(`row:${title.unlock.rowId}`);
  return masteryLevel(save.mastery[title.unlock.characterId] ?? 0) >= title.unlock.level;
}

/** Level 10's gold name plate. There is no separate save field: the claim is the plate. */
export function hasNameplate(save: SaveData, characterId: string): boolean {
  return save.claimed.includes(masteryClaimId(characterId, 10));
}
