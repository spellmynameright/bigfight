import { CHARACTERS } from './data/characters';
import { LEVELS } from './data/levels';
import { POWERUPS } from './data/powerups';
import { WEAPONS } from './data/weapons';
import type { CharacterDef, PowerupId, SaveData, WeaponDef } from './data/types';
import { MODE_UNLOCKS, WILD_FIGHTS } from './progress/modes';

/**
 * Progression rules in one place: what's unlocked is DERIVED from the save's
 * facts (levelsBeaten + purchases + crafts), never duplicated into flags.
 */

/** Check again on entry. A level picker can outlive a save restored in another tab. */
export function isCampaignLevelOpen(id: number, save: SaveData): boolean {
  return Number.isInteger(id) && id > 0 && id <= LEVELS.length && id <= save.levelsBeaten + 1;
}

export function isCharacterUnlocked(def: CharacterDef, save: SaveData): boolean {
  switch (def.unlock.type) {
    case 'starter':
      return true;
    case 'level':
      return save.levelsBeaten >= def.unlock.level;
    case 'gold':
      return save.purchasedCharacters.includes(def.id);
  }
}

export function unlockedCharacters(save: SaveData): CharacterDef[] {
  return CHARACTERS.filter((c) => isCharacterUnlocked(c, save));
}

export function ownedWeapons(save: SaveData): WeaponDef[] {
  return WEAPONS.filter((w) => save.craftedWeapons.includes(w.id));
}

export function craftableWeapons(save: SaveData): WeaponDef[] {
  return WEAPONS.filter((w) => !save.craftedWeapons.includes(w.id) && !w.starter);
}

export function unlockedPowerupIds(save: SaveData): PowerupId[] {
  return POWERUPS.filter((p) => save.levelsBeaten >= p.unlockAfterLevel).map((p) => p.id);
}

export function canAfford(save: SaveData, recipe: Partial<Record<string, number>>): boolean {
  for (const [id, count] of Object.entries(recipe)) {
    if ((save.materials[id as keyof SaveData['materials']] ?? 0) < (count ?? 0)) return false;
  }
  return true;
}

/** Spend a material recipe (call only after canAfford). */
export function spendMaterials(save: SaveData, recipe: Partial<Record<string, number>>): void {
  for (const [id, count] of Object.entries(recipe)) {
    save.materials[id as keyof SaveData['materials']] -= count ?? 0;
  }
}

/** The campaign and online play are always open. An unknown name is not. */
export function isModeUnlocked(mode: string, save: SaveData): boolean {
  if (mode === 'campaign' || mode === 'online') return true;
  const row = MODE_UNLOCKS.find((entry) => entry.id === mode);
  if (!row) return false;
  return save.levelsBeaten >= row.opensAfterLevel;
}

export function modeUnlockHint(mode: string): string {
  return MODE_UNLOCKS.find((entry) => entry.id === mode)?.hint ?? '';
}

/** Wild fight ids the campaign clear has opened, in table order. */
export function openWildFights(save: SaveData): string[] {
  return WILD_FIGHTS.filter((fight) => save.levelsBeaten >= fight.opensAfterLevel).map((fight) => fight.id);
}

export function isWildFightOpen(id: string, save: SaveData): boolean {
  const fight = WILD_FIGHTS.find((entry) => entry.id === id);
  if (!fight) return false;
  return save.levelsBeaten >= fight.opensAfterLevel;
}
