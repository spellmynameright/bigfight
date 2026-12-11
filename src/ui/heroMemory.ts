import { CHARACTERS, characterById } from '../data/characters';
import type { SaveData } from '../data/types';
import { isCharacterUnlocked, ownedWeapons, unlockedCharacters } from '../progression';

/**
 * Who stands at the front door: the fighter last taken into a fight, with
 * the weapon they carried. A menu preference only, kept beside the save
 * and never in it, so it touches no progress and travels with no backup.
 * Anything it names that the save no longer allows falls back quietly.
 */
const KEY = 'bigfight_hero_v1';

export interface Hero {
  characterId: string;
  weaponId: string | null;
}

/** Remembers the fighter and weapon of a fight that is starting. */
export function rememberHero(characterId: string, weaponId: string | null): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ characterId, weaponId }));
  } catch {
    // Private browsing or a full disk: the hub falls back to the most played fighter.
  }
}

function stored(): Partial<Hero> {
  try {
    const raw = localStorage.getItem(KEY);
    const value = raw ? (JSON.parse(raw) as unknown) : null;
    if (value && typeof value === 'object') return value as Partial<Hero>;
  } catch {
    // Unreadable: treated as nothing remembered.
  }
  return {};
}

/**
 * The hub's hero: the last fighter played if the save still has them,
 * else the one with the most fighter experience, else the first open
 * fighter. Their weapon is the one last carried if it is still owned.
 */
export function heroFor(save: SaveData): Hero {
  const memory = stored();
  const open = unlockedCharacters(save);
  let characterId = open[0]?.id ?? 'volt';
  const remembered = typeof memory.characterId === 'string' ? memory.characterId : null;
  if (remembered && isKnown(remembered) && isCharacterUnlocked(characterById(remembered), save)) {
    characterId = remembered;
  } else {
    let best = -1;
    for (const def of open) {
      const xp = save.mastery[def.id] ?? 0;
      if (xp > best) {
        best = xp;
        characterId = def.id;
      }
    }
  }
  const owned = ownedWeapons(save).map((weapon) => weapon.id);
  const weaponId = remembered === characterId && typeof memory.weaponId === 'string' && owned.includes(memory.weaponId)
    ? memory.weaponId
    : (owned[0] ?? null);
  return { characterId, weaponId };
}

function isKnown(id: string): boolean {
  return CHARACTERS.some((def) => def.id === id);
}
