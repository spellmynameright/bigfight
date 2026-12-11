import { skinsForCharacter } from '../data/skins';
import { CHARACTERS } from '../data/characters';
import type { SaveData } from '../data/types';
import { isSkinUnlocked, masteryLevel } from '../progress/mastery';

/**
 * What the pages have already shown the player: each fighter's level, the
 * looks already lit up, and each best already cheered. A page compares the
 * save with this to know which prizes are new and gives them their moment.
 *
 * A menu memory only, kept beside the save and never in it: the save holds
 * every prize the moment it is earned, so this touches no progress and
 * travels with no backup. Losing it only means a moment is not replayed.
 * The first time it is read it takes in everything the save already has,
 * so a player who had progress before it existed gets no old moments.
 */
const KEY = 'bigfight_seen_v1';

interface Seen {
  levels: Record<string, number>;
  looks: string[];
  bests: Record<string, number>;
}

/** The bests a set-up page shows, each as one number that only grows. */
export function bestsOf(save: SaveData): Record<string, number> {
  const { records } = save;
  const bests: Record<string, number> = {
    quick: records.quickBest,
    bossRush: records.bossRushBest,
    launch: Math.max(0, ...Object.values(records.launch)),
    endless: Math.max(0, ...Object.values(records.endless)),
    road: Math.max(0, ...Object.values(records.road)),
  };
  for (const [id, wave] of Object.entries(records.endless)) bests[`endless:${id}`] = wave;
  for (const [id, score] of Object.entries(records.road)) bests[`road:${id}`] = score;
  return bests;
}

function lookKey(characterId: string, skinId: string): string {
  return `${characterId}:${skinId}`;
}

function everything(save: SaveData): Seen {
  const levels: Record<string, number> = {};
  const looks: string[] = [];
  for (const { id } of CHARACTERS) {
    levels[id] = masteryLevel(save.mastery[id] ?? 0);
    for (const skin of skinsForCharacter(id)) if (isSkinUnlocked(save, id, skin.id)) looks.push(lookKey(id, skin.id));
  }
  return { levels, looks, bests: bestsOf(save) };
}

function read(save: SaveData): Seen {
  try {
    const raw = localStorage.getItem(KEY);
    const value = raw ? (JSON.parse(raw) as Partial<Seen>) : null;
    if (value && typeof value === 'object') {
      return {
        levels: value.levels && typeof value.levels === 'object' ? value.levels : {},
        looks: Array.isArray(value.looks) ? value.looks.filter((each): each is string => typeof each === 'string') : [],
        bests: value.bests && typeof value.bests === 'object' ? value.bests : {},
      };
    }
  } catch {
    // Unreadable: start again from what the save has.
  }
  const seen = everything(save);
  write(seen);
  return seen;
}

function write(seen: Seen): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(seen));
  } catch {
    // Private browsing or a full disk: a moment may play again, nothing is lost.
  }
}

/** The fighter level the pages last showed for this fighter. */
export function seenLevel(save: SaveData, characterId: string): number {
  const level = read(save).levels[characterId];
  return typeof level === 'number' && Number.isFinite(level) ? level : 1;
}

/** Whether the pages have already lit this look up. */
export function seenLook(save: SaveData, characterId: string, skinId: string): boolean {
  return read(save).looks.includes(lookKey(characterId, skinId));
}

/** The best the pages last cheered under `key` (see `bestsOf`). */
export function seenBest(save: SaveData, key: string): number {
  const best = read(save).bests[key];
  return typeof best === 'number' && Number.isFinite(best) ? best : 0;
}

/** Marks a fighter's level, and the looks it opened, as shown. */
export function noteFighter(save: SaveData, characterId: string): void {
  const seen = read(save);
  seen.levels[characterId] = masteryLevel(save.mastery[characterId] ?? 0);
  for (const skin of skinsForCharacter(characterId)) {
    const key = lookKey(characterId, skin.id);
    if (isSkinUnlocked(save, characterId, skin.id) && !seen.looks.includes(key)) seen.looks.push(key);
  }
  write(seen);
}

/** Marks one look, open for every fighter (the trophy board's), as shown on every fighter. */
export function noteLookForAll(save: SaveData, skinId: string): void {
  const seen = read(save);
  for (const { id } of CHARACTERS) {
    const key = lookKey(id, skinId);
    if (isSkinUnlocked(save, id, skinId) && !seen.looks.includes(key)) seen.looks.push(key);
  }
  write(seen);
}

/** Marks the bests under these keys as cheered. */
export function noteBests(save: SaveData, keys: readonly string[]): void {
  const seen = read(save);
  const now = bestsOf(save);
  for (const key of keys) seen.bests[key] = now[key] ?? 0;
  write(seen);
}
