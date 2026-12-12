import { CHARACTERS, characterById } from './characters';
import type { Palette } from './types';
import { TROPHY_ROW_IDS, type TrophyRowId } from '../progress/types';

/** Skins stay at least this many degrees of hue from every fighter's original glow. */
export const MIN_SKIN_HUE_GAP_DEG = 15;

/** Worn when the whole trophy board is claimed. Any fighter can wear it. */
export const BOARD_SKIN_ID = 'grandChamp';

const COLOUR_STEPS = [
  { key: 'lime', label: 'Lime', mastery: 3 as const, core: 0x829f18, glow: 0xaef50a, accent: 0xfff3b0 },
  { key: 'pink', label: 'Pink', mastery: 6 as const, core: 0xcc3185, glow: 0xf42ab7, accent: 0xffd54a },
  { key: 'leaf', label: 'Leaf', mastery: 9 as const, core: 0x177650, glow: 0x46c70f, accent: 0xd8ffb0 },
] as const;

const MASTERY_TITLES: Record<string, { five: string; ten: string }> = {
  volt: { five: 'Spark Kid', ten: 'Volt Champ' },
  kaze: { five: 'Wind Kid', ten: 'Wind Champ' },
  grim: { five: 'Horn Kid', ten: 'Grim Champ' },
  ace: { five: 'Quick Shot', ten: 'Ace Champ' },
  blaze: { five: 'Fire Kid', ten: 'Fire Champ' },
  nova: { five: 'Star Kid', ten: 'Nova Champ' },
  shade: { five: 'Night Kid', ten: 'Shade Champ' },
  titan: { five: 'Iron Kid', ten: 'Titan Champ' },
  comet: { five: 'Space Kid', ten: 'Comet Champ' },
  rex: { five: 'Dino Kid', ten: 'Rex Champ' },
  frost: { five: 'Snow Kid', ten: 'Ice Champ' },
};

const ROW_TITLE_NAMES: Record<TrophyRowId, string> = {
  story: 'Story Hero',
  fighters: 'Team Hero',
  gear: 'Gear Hero',
  road: 'Road Hero',
  score: 'Score Hero',
  wild: 'Wild Hero',
  isles: 'Star Hero',
};

export interface SkinDef {
  id: string;
  /** Fighter id, or '*' when every fighter can wear it. */
  forCharacter: string;
  name: string;
  core: number;
  glow: number;
  accent: number;
  unlock: { kind: 'mastery'; level: 3 | 6 | 9 } | { kind: 'board' };
}

export interface TitleDef {
  id: string;
  name: string;
  unlock: { kind: 'mastery'; characterId: string; level: 5 | 10 } | { kind: 'row'; rowId: TrophyRowId };
}

function buildSkins(): SkinDef[] {
  const skins: SkinDef[] = [];
  for (const character of CHARACTERS) {
    for (const step of COLOUR_STEPS) {
      skins.push({
        id: `${character.id}_${step.key}`,
        forCharacter: character.id,
        name: `${step.label} ${character.name}`,
        core: step.core,
        glow: step.glow,
        accent: step.accent,
        unlock: { kind: 'mastery', level: step.mastery },
      });
    }
  }
  skins.push({
    id: BOARD_SKIN_ID,
    forCharacter: '*',
    name: 'Super Star',
    core: 0xac6251,
    glow: 0xf63180,
    accent: 0xffe44a,
    unlock: { kind: 'board' },
  });
  return skins;
}

function buildTitles(): TitleDef[] {
  const titles: TitleDef[] = [];
  for (const character of CHARACTERS) {
    const names = MASTERY_TITLES[character.id];
    if (!names) continue;
    titles.push({
      id: `title_${character.id}_5`,
      name: names.five,
      unlock: { kind: 'mastery', characterId: character.id, level: 5 },
    });
    titles.push({
      id: `title_${character.id}_10`,
      name: names.ten,
      unlock: { kind: 'mastery', characterId: character.id, level: 10 },
    });
  }
  for (const rowId of TROPHY_ROW_IDS) {
    titles.push({
      id: `title_row_${rowId}`,
      name: ROW_TITLE_NAMES[rowId],
      unlock: { kind: 'row', rowId },
    });
  }
  return titles;
}

export const SKINS: readonly SkinDef[] = buildSkins();
export const TITLES: readonly TitleDef[] = buildTitles();

export function skinById(id: string): SkinDef | undefined {
  return SKINS.find((skin) => skin.id === id);
}

export function titleById(id: string): TitleDef | undefined {
  return TITLES.find((title) => title.id === id);
}

export function skinsForCharacter(characterId: string): SkinDef[] {
  return SKINS.filter((skin) => skin.forCharacter === characterId || skin.forCharacter === '*');
}

export function masterySkinId(characterId: string, level: 3 | 6 | 9): string | undefined {
  return SKINS.find(
    (skin) =>
      skin.forCharacter === characterId &&
      skin.unlock.kind === 'mastery' &&
      skin.unlock.level === level,
  )?.id;
}

export function masteryTitleId(characterId: string, level: 5 | 10): string | undefined {
  return TITLES.find(
    (title) =>
      title.unlock.kind === 'mastery' &&
      title.unlock.characterId === characterId &&
      title.unlock.level === level,
  )?.id;
}

export function rowTitleId(rowId: TrophyRowId): string {
  return `title_row_${rowId}`;
}

export function isValidSkinForCharacter(characterId: string, skinId: string): boolean {
  if (!CHARACTERS.some((character) => character.id === characterId)) return false;
  const skin = skinById(skinId);
  if (!skin) return false;
  return skin.forCharacter === '*' || skin.forCharacter === characterId;
}

export function isValidTitleId(id: string): boolean {
  return TITLES.some((title) => title.id === id);
}

/** Palette a rig should build with. An unknown colour keeps the fighter's original. */
export function paletteFor(characterId: string, skinId: string): Palette {
  const character = characterById(characterId);
  const skin = skinId ? skinById(skinId) : undefined;
  if (!skin || (skin.forCharacter !== '*' && skin.forCharacter !== characterId)) {
    return { ...character.palette };
  }
  return { core: skin.core, glow: skin.glow, accent: skin.accent };
}

export function rgbHueDeg(hex: number): number {
  const red = ((hex >> 16) & 255) / 255;
  const green = ((hex >> 8) & 255) / 255;
  const blue = (hex & 255) / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const span = max - min;
  if (span === 0) return 0;
  let hue: number;
  if (max === red) hue = ((green - blue) / span) % 6;
  else if (max === green) hue = (blue - red) / span + 2;
  else hue = (red - green) / span + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  return hue;
}

export function hueDistanceDeg(a: number, b: number): number {
  const gap = Math.abs(a - b) % 360;
  return gap > 180 ? 360 - gap : gap;
}
