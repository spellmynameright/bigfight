import { SAVE_KEY } from '../config';
import { CHARACTERS } from '../data/characters';
import { LEVELS } from '../data/levels';
import { isValidSkinForCharacter, isValidTitleId } from '../data/skins';
import { SIDEKICKS } from '../data/sidekicks';
import type { LevelMedal, MaterialId, SaveData, SaveRecords, SaveSettings, SaveStats } from '../data/types';
import { WILD_FIGHTS } from '../progress/modes';
import { isRewardId } from '../progress/trophies';

const MATERIAL_IDS: readonly MaterialId[] = ['boneShard', 'slimeGoo', 'ghostEssence', 'feather', 'energyCore'];
const STARTER_WEAPONS = ['rustyPistol', 'practiceSword'];
const FIGHTER_IDS = new Set(CHARACTERS.map((character) => character.id));
const LEVEL_KEYS = new Set(LEVELS.map((level) => String(level.id)));
const WILD_IDS = new Set(WILD_FIGHTS.map((fight) => fight.id));

export function freshSave(): SaveData {
  return {
    version: 2,
    gold: 0,
    materials: { boneShard: 0, slimeGoo: 0, ghostEssence: 0, feather: 0, energyCore: 0 },
    purchasedCharacters: [],
    craftedWeapons: ['rustyPistol', 'practiceSword'],
    ownedSidekicks: [],
    equippedSidekick: null,
    levelsBeaten: 0,
    settings: freshSettings(),
    medals: {},
    mastery: {},
    skins: {},
    title: null,
    records: { road: {}, endless: {}, launch: {}, bossRushBest: 0, bossRushFrames: 0 },
    wild: [],
    stats: {
      fights: 0,
      wins: 0,
      kos: 0,
      mobKos: 0,
      bossKos: 0,
      goldEarned: 0,
      damageDealt: 0,
      ringOutsTop: 0,
    },
    claimed: [],
    lessonDone: false,
  };
}

function freshSettings(): SaveSettings {
  return {
    muted: false,
    quality: 'auto',
    shake: true,
    controlsSeen: false,
    shakeAmount: 1,
    flashes: true,
    reducedMotion: false,
    volMusic: 0.75,
    volSfx: 0.85,
    volVoice: 0.9,
    monoAudio: false,
    camera: 'dynamic',
    haptics: true,
    stick: 'floating',
    touchScale: 1,
    damageNumbers: true,
  };
}

let storageOk = true;
let memoryFallback: string | null = null;

function readRaw(): string | null {
  if (!storageOk) return memoryFallback;
  try {
    return localStorage.getItem(SAVE_KEY);
  } catch {
    storageOk = false;
    return memoryFallback;
  }
}

function writeRaw(json: string): void {
  memoryFallback = json;
  if (!storageOk) return;
  try {
    localStorage.setItem(SAVE_KEY, json);
  } catch {
    storageOk = false; // Safari private mode and other locked storage. Keep playing in memory.
  }
}

/** True when progress can't persist (show a one-time toast). */
export function saveIsMemoryOnly(): boolean {
  // Probe once on first ask.
  if (storageOk) {
    try {
      localStorage.setItem(SAVE_KEY + '_probe', '1');
      localStorage.removeItem(SAVE_KEY + '_probe');
    } catch {
      storageOk = false;
    }
  }
  return !storageOk;
}

export function loadSave(): SaveData {
  const raw = readRaw();
  if (!raw) return freshSave();
  if (!isReadable(raw)) keepUnreadable(raw);
  return saveFromJson(raw);
}

/** True when the stored text is a JSON object, which is all a save can be. */
function isReadable(raw: string): boolean {
  try {
    return isRecord(JSON.parse(raw) as unknown);
  } catch {
    return false;
  }
}

/**
 * A stored save that cannot be read is about to be replaced by a fresh one on
 * the next write. Keep the text under a second key first, so it is never the
 * game that throws a player's progress away.
 */
function keepUnreadable(raw: string): void {
  try {
    localStorage.setItem(SAVE_KEY + '_unreadable', raw);
  } catch {
    // Storage is locked or full. There is nowhere to keep it.
  }
}

export function saveFromJson(raw: string): SaveData {
  try {
    return normalizeSave(JSON.parse(raw) as unknown);
  } catch {
    return freshSave();
  }
}

/**
 * Build a version 2 save from anything. A version 1 save keeps every old field.
 * One bad field is cleaned. The rest of the save is kept. Arrays and other
 * non-objects become a fresh save, because there is no object to recover.
 */
export function normalizeSave(input: unknown): SaveData {
  if (!isRecord(input)) return freshSave();
  const base = freshSave();
  const settingsIn = isRecord(input.settings) ? { ...input.settings } : {};
  // A save from before the shake slider carries only the on/off switch.
  if (settingsIn.shake === false && settingsIn.shakeAmount === undefined) settingsIn.shakeAmount = 0;

  const ownedSidekicks = stringList(input.ownedSidekicks);
  return {
    version: 2,
    gold: clampNumber(input.gold, 0, 0, 9_999_999),
    materials: cleanMaterials(input.materials),
    purchasedCharacters: stringList(input.purchasedCharacters),
    craftedWeapons: withStarters(stringList(input.craftedWeapons)),
    ownedSidekicks,
    equippedSidekick: cleanSidekick(input.equippedSidekick, ownedSidekicks),
    levelsBeaten: Math.floor(clampNumber(input.levelsBeaten, 0, 0, LEVELS.length)),
    settings: cleanSettings(settingsIn, base.settings),
    medals: cleanMedals(input.medals),
    mastery: cleanMastery(input.mastery),
    skins: cleanSkins(input.skins),
    title: typeof input.title === 'string' && isValidTitleId(input.title) ? input.title : null,
    records: cleanRecords(input.records),
    wild: uniqueKnown(stringList(input.wild), WILD_IDS),
    stats: cleanStats(input.stats),
    claimed: uniqueKnown(stringList(input.claimed), isRewardId),
    lessonDone: input.lessonDone === true,
  };
}

export function writeSave(data: SaveData): void {
  writeRaw(JSON.stringify(normalizeSave(data)));
}

export function resetSave(): SaveData {
  const fresh = freshSave();
  writeSave(fresh);
  return fresh;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

/** Old saves may hold a fractional gold total. Keep it. Only the range is forced. */
function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function intIn(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.floor(Math.min(max, Math.max(min, value)));
}

function roundIn(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.round(Math.min(max, Math.max(min, value)));
}

function withStarters(ids: string[]): string[] {
  const weapons = [...ids];
  for (const starter of STARTER_WEAPONS) {
    if (!weapons.includes(starter)) weapons.push(starter);
  }
  return weapons;
}

function cleanSidekick(value: unknown, owned: string[]): string | null {
  if (typeof value !== 'string') return null;
  if (!owned.includes(value)) return null;
  if (!SIDEKICKS.some((sidekick) => sidekick.id === value)) return null;
  return value;
}

function cleanMaterials(value: unknown): Record<MaterialId, number> {
  const source = isRecord(value) ? value : {};
  const materials = { boneShard: 0, slimeGoo: 0, ghostEssence: 0, feather: 0, energyCore: 0 };
  for (const id of MATERIAL_IDS) materials[id] = intIn(source[id], 0, 9999) ?? 0;
  return materials;
}

function cleanSettings(input: Record<string, unknown>, fresh: SaveSettings): SaveSettings {
  const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
  const settings: SaveSettings = {
    muted: flag(input.muted, fresh.muted),
    quality: fresh.quality,
    shake: true,
    controlsSeen: flag(input.controlsSeen, fresh.controlsSeen),
    shakeAmount: clampNumber(input.shakeAmount, fresh.shakeAmount, 0, 1),
    flashes: flag(input.flashes, fresh.flashes),
    reducedMotion: flag(input.reducedMotion, fresh.reducedMotion),
    volMusic: clampNumber(input.volMusic, fresh.volMusic, 0, 1),
    volSfx: clampNumber(input.volSfx, fresh.volSfx, 0, 1),
    volVoice: clampNumber(input.volVoice, fresh.volVoice, 0, 1),
    monoAudio: flag(input.monoAudio, fresh.monoAudio),
    camera: fresh.camera,
    haptics: flag(input.haptics, fresh.haptics),
    stick: fresh.stick,
    touchScale: clampNumber(input.touchScale, fresh.touchScale, 0.8, 1.4),
    damageNumbers: flag(input.damageNumbers, fresh.damageNumbers),
  };
  if (input.quality === 'auto' || input.quality === 'mobile' || input.quality === 'high') {
    settings.quality = input.quality;
  }
  if (input.camera === 'dynamic' || input.camera === 'steady') settings.camera = input.camera;
  if (input.stick === 'floating' || input.stick === 'fixed') settings.stick = input.stick;
  settings.shake = settings.shakeAmount > 0;
  return settings;
}

function cleanMedals(value: unknown): Record<string, LevelMedal> {
  if (!isRecord(value)) return {};
  const medals: Record<string, LevelMedal> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!LEVEL_KEYS.has(key)) continue;
    const entry = isRecord(raw) ? raw : {};
    medals[key] = {
      clear: entry.clear === true,
      noKo: entry.noKo === true,
      fast: entry.fast === true,
      bestFrames: intIn(entry.bestFrames, 0, 9_999_999) ?? 0,
    };
  }
  return medals;
}

function cleanMastery(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const mastery: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!FIGHTER_IDS.has(key)) continue;
    const xp = intIn(raw, 0, 9_999_999);
    if (xp === undefined) continue;
    mastery[key] = xp;
  }
  return mastery;
}

function cleanSkins(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const skins: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!FIGHTER_IDS.has(key) || typeof raw !== 'string' || raw === '') continue;
    if (!isValidSkinForCharacter(key, raw)) continue;
    skins[key] = raw;
  }
  return skins;
}

function cleanRecords(value: unknown): SaveRecords {
  const empty: SaveRecords = { road: {}, endless: {}, launch: {}, bossRushBest: 0, bossRushFrames: 0 };
  if (!isRecord(value)) return empty;
  return {
    road: cleanScoreMap(value.road, 999, true),
    endless: cleanScoreMap(value.endless, 99999, false),
    launch: cleanScoreMap(value.launch, 9_999_999, true),
    bossRushBest: intIn(value.bossRushBest, 0, 99) ?? 0,
    bossRushFrames: intIn(value.bossRushFrames, 0, 9_999_999) ?? 0,
  };
}

function cleanScoreMap(value: unknown, max: number, round: boolean): Record<string, number> {
  if (!isRecord(value)) return {};
  const scores: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!FIGHTER_IDS.has(key)) continue;
    const score = round ? roundIn(raw, 0, max) : intIn(raw, 0, max);
    if (score === undefined) continue;
    scores[key] = score;
  }
  return scores;
}

function cleanStats(value: unknown): SaveStats {
  const source = isRecord(value) ? value : {};
  const stat = (key: keyof SaveStats): number => intIn(source[key], 0, 9_999_999) ?? 0;
  return {
    fights: stat('fights'),
    wins: stat('wins'),
    kos: stat('kos'),
    mobKos: stat('mobKos'),
    bossKos: stat('bossKos'),
    goldEarned: stat('goldEarned'),
    damageDealt: stat('damageDealt'),
    ringOutsTop: stat('ringOutsTop'),
  };
}

function uniqueKnown(ids: string[], known: Set<string> | ((id: string) => boolean)): string[] {
  const allow = typeof known === 'function' ? known : (id: string) => known.has(id);
  const kept: string[] = [];
  for (const id of ids) {
    if (!allow(id) || kept.includes(id)) continue;
    kept.push(id);
  }
  return kept;
}
