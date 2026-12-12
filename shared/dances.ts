/** Unlocks follow campaign progress, including wins in older saves. */
export const DANCE_BOOK = [
  { id: 'signature', name: 'Signature', level: 0 },
  { id: 'bounce', name: 'Double Bounce', level: 0 },
  { id: 'slide', name: 'Moon Slide', level: 1 },
  { id: 'lock', name: 'Glitch Pop', level: 3 },
  { id: 'wave', name: 'Tidal Wave', level: 6 },
  { id: 'orbit', name: 'Supernova', level: 10 },
] as const;

export type DanceId = typeof DANCE_BOOK[number]['id'];

export function isDanceId(value: unknown): value is DanceId {
  return DANCE_BOOK.some(({ id }) => id === value);
}

export function equippedDance(save: { levelsBeaten: number; equippedDance?: unknown }): DanceId {
  return DANCE_BOOK.find(({ id, level }) => id === save.equippedDance && level <= save.levelsBeaten)?.id ?? 'bounce';
}
