import { CHARACTERS } from '../data/characters';
import type { CharacterDef, MaterialId, SaveData, SidekickDef, WeaponDef } from '../data/types';
import { canAfford, isCharacterUnlocked, unlockedCharacters } from '../progression';
import { MATERIAL_IDS, MATERIAL_NAMES } from './icons';

/**
 * What one thing in the Market costs a save, and what its button says.
 * Pure rules, so the screen only draws them: CRAFT or UNLOCK when you can,
 * the plain words of what is missing when you cannot yet, YOURS once it is.
 */

export interface PricePart {
  /** A material id, or 'gold'. Also the name of its icon. */
  id: MaterialId | 'gold';
  name: string;
  need: number;
  have: number;
}

export type OfferState = 'owned' | 'ready' | 'short';

export interface Offer {
  state: OfferState;
  price: PricePart[];
  /** The button's words. */
  word: string;
}

const formatNumber = (value: number): string => Math.max(0, Math.floor(value)).toLocaleString('en-US');

/** "NEED 3 MORE BONE SHARDS", or several joined with AND. */
export function missingWords(price: readonly PricePart[]): string {
  const short = price.filter((part) => part.have < part.need);
  if (short.length === 0) return '';
  const parts = short.map((part) => {
    const count = part.need - Math.max(0, part.have);
    // One of a thing reads "1 FEATHER", never "1 FEATHERS".
    const name = count === 1 ? part.name.replace(/([^s])s$/, '$1') : part.name;
    return `${formatNumber(count)} ${short.length === 1 ? 'MORE ' : ''}${name.toUpperCase()}`;
  });
  const list = parts.length <= 2 ? parts.join(' AND ') : `${parts.slice(0, -1).join(', ')} AND ${parts[parts.length - 1]}`;
  return `NEED ${list}`;
}

function offer(owned: boolean, price: PricePart[], getWord: string): Offer {
  if (owned) return { state: 'owned', price, word: 'YOURS' };
  const ready = price.every((part) => part.have >= part.need);
  return { state: ready ? 'ready' : 'short', price, word: ready ? getWord : missingWords(price) };
}

export function weaponOffer(save: SaveData, weapon: WeaponDef): Offer {
  const price: PricePart[] = MATERIAL_IDS.filter((id) => (weapon.recipe[id] ?? 0) > 0).map((id) => ({
    id,
    name: MATERIAL_NAMES[id],
    need: weapon.recipe[id] ?? 0,
    have: save.materials[id] ?? 0,
  }));
  const owned = Boolean(weapon.starter) || save.craftedWeapons.includes(weapon.id);
  const result = offer(owned, price, 'CRAFT');
  // The save's own rule has the last word on whether it can be made.
  if (result.state === 'ready' && !canAfford(save, weapon.recipe)) return { ...result, state: 'short', word: missingWords(price) || 'NOT YET' };
  return result;
}

export function fighterOffer(save: SaveData, def: CharacterDef): Offer {
  const cost = def.unlock.type === 'gold' ? def.unlock.cost : 0;
  return offer(isCharacterUnlocked(def, save), [{ id: 'gold', name: 'Gold', need: cost, have: save.gold }], 'UNLOCK');
}

export function sidekickOffer(save: SaveData, sidekick: SidekickDef): Offer {
  return offer(save.ownedSidekicks.includes(sidekick.id), [{ id: 'gold', name: 'Gold', need: sidekick.goldCost, have: save.gold }], 'UNLOCK');
}

/** The fighter the Market dresses: the one you have played most, or your first fighter. */
export function yourFighter(save: SaveData): string {
  const unlocked = unlockedCharacters(save);
  let best: CharacterDef | null = null;
  let most = -1;
  for (const def of unlocked) {
    const xp = save.mastery[def.id] ?? 0;
    if (xp > most) {
      most = xp;
      best = def;
    }
  }
  return (best ?? CHARACTERS[0]!).id;
}
