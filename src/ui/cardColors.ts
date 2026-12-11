import type { CharacterDef, WeaponCategory } from '../data/types';

/** Card colour per weapon family, from the fight's candy set. */
export const WEAPON_CATEGORY_COLORS: Record<WeaponCategory, string> = {
  gun: '#2fb8ff',
  melee: '#ff4b8a',
  bomb: '#ffb21e',
  magic: '#8b5cf6',
};

/** What a weapon family does, in a word a young player knows. */
export const WEAPON_CATEGORY_WORDS: Record<WeaponCategory, string> = {
  gun: 'SHOOTS',
  melee: 'SWINGS',
  bomb: 'THROWS',
  magic: 'MAGIC',
};

/** A character's signature color as a CSS color string. */
export function characterCssColor(def: CharacterDef): string {
  return `#${def.palette.core.toString(16).padStart(6, '0')}`;
}
