import { equippedDance } from '../../shared/dances';
import { SAVE_KEY } from '../config';
import { roomLevelOpen, roomProgress } from '../../shared/campaign';
import { CHARACTERS } from '../data/characters';
import { LEVELS, WORLD_ONE_END } from '../data/levels';
import { isValidSkinForCharacter, isValidTitleId } from '../data/skins';
import { SIDEKICKS } from '../data/sidekicks';
import type { LevelMedal, MaterialId, SaveData, SaveRecords, SaveSettings, SaveStats } from '../data/types';
import { applyFight } from '../progress/apply';
import { isSkinUnlocked, isTitleUnlocked } from '../progress/mastery';
import { WILD_FIGHTS } from '../progress/modes';
import { isRewardId } from '../progress/trophies';
import type { FightReport, Payout } from '../progress/types';

const MATERIAL_IDS: readonly MaterialId[] = ['boneShard', 'slimeGoo', 'ghostEssence', 'feather', 'energyCore'];
const STARTER_WEAPONS = ['rustyPistol', 'practiceSword'];
const FIGHTER_IDS = new Set(CHARACTERS.map((character) => character.id));
const LEVEL_KEYS = new Set(LEVELS.map((level) => String(level.id)));
const WILD_IDS = new Set(WILD_FIGHTS.map((fight) => fight.id));

export function freshSave(): SaveData {
  return {
    version: 2,
    campaignSize: LEVELS.length,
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
    records: { quickFights: 0, quickStreak: 0, quickBest: 0, road: {}, endless: {}, launch: {}, bossRushBest: 0, bossRushFrames: 0, bossRushCourse: 0 },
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
/** The stored text as this tab last read or wrote it. Anything else in storage came from another tab. */
let lastSeen: string | null = null;
/** The last write never reached storage, so storage is behind this tab and not ahead of it. */
let writePending = false;

function readRaw(): string | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    storageOk = true;
    return raw ?? memoryFallback;
  } catch {
    storageOk = false;
    return memoryFallback;
  }
}

/** Storage can refuse one write (full, locked) and take the next, so every write is tried. */
function writeRaw(json: string): void {
  memoryFallback = json;
  lastSeen = json;
  try {
    localStorage.setItem(SAVE_KEY, json);
    storageOk = true;
    writePending = false;
  } catch {
    storageOk = false; // Safari private mode and other locked storage. Keep playing in memory.
    writePending = true;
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
  lastSeen = raw;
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
  const coopReceipts = cleanCoopReceipts(input.coopReceipts);
  // A high counter from an older game cannot stand for wins in a new world.
  // Older players may have cleared levels before the game awarded medals.
  const knownSize = input.version === 2 && typeof input.campaignSize === 'number'
    && Number.isInteger(input.campaignSize) && input.campaignSize >= WORLD_ONE_END && input.campaignSize <= LEVELS.length
    ? input.campaignSize : WORLD_ONE_END;
  const medals = cleanMedals(input.medals);
  const reported = input.levelsBeaten;
  let levelsBeaten = 0;
  if (typeof reported === 'number' && Number.isInteger(reported) && reported >= 0 && reported <= knownSize) {
    levelsBeaten = reported;
  } else {
    // A broken count alone cannot unlock the next world. Recover the last
    // World 1 win and then only consecutive wins beyond the Molten King.
    for (let id = WORLD_ONE_END; id > 0; id--) {
      if (medals[id]?.clear) {
        levelsBeaten = id;
        break;
      }
    }
    while (levelsBeaten < knownSize && medals[levelsBeaten + 1]?.clear) levelsBeaten++;
  }
  for (const key of Object.keys(medals)) {
    if (Number(key) > Math.max(WORLD_ONE_END, levelsBeaten)) delete medals[key];
  }
  const save: SaveData = {
    version: 2,
    campaignSize: LEVELS.length,
    gold: clampNumber(input.gold, 0, 0, 9_999_999),
    materials: cleanMaterials(input.materials),
    purchasedCharacters: stringList(input.purchasedCharacters),
    craftedWeapons: withStarters(stringList(input.craftedWeapons)),
    ownedSidekicks,
    equippedSidekick: cleanSidekick(input.equippedSidekick, ownedSidekicks),
    levelsBeaten,
    settings: cleanSettings(settingsIn, base.settings),
    medals,
    mastery: cleanMastery(input.mastery),
    skins: cleanSkins(input.skins),
    title: typeof input.title === 'string' && isValidTitleId(input.title) ? input.title : null,
    records: cleanRecords(input.records),
    wild: uniqueKnown(stringList(input.wild), WILD_IDS),
    stats: cleanStats(input.stats),
    claimed: uniqueKnown(stringList(input.claimed), isRewardId),
    ...(coopReceipts.length ? { coopReceipts } : {}),
    lessonDone: input.lessonDone === true,
  };
  // Nothing is worn that this save has not unlocked.
  if (save.title !== null && !isTitleUnlocked(save, save.title)) save.title = null;
  if (input.equippedDance !== undefined) {
    const choice = equippedDance({ levelsBeaten: save.levelsBeaten, equippedDance: input.equippedDance });
    if (choice === input.equippedDance) save.equippedDance = choice;
  }
  for (const [fighterId, skinId] of Object.entries(save.skins)) {
    if (!isSkinUnlocked(save, fighterId, skinId)) delete save.skins[fighterId];
  }
  return save;
}

/**
 * Store the save. When another tab stored something since this tab last looked,
 * its progress is folded into `data` first, so a tab left open in the
 * background can never write an old copy over a newer one.
 */
export function writeSave(data: SaveData): void {
  const behind = writePending;
  const stored = readRaw();
  if (!behind && storageOk && stored !== null && stored !== lastSeen && isReadable(stored)) {
    replaceSave(data, keepMost(normalizeSave(data), saveFromJson(stored)));
  }
  const cleaned = normalizeSave(data);
  // An explicit empty list also marks a current write after a backup restore.
  writeRaw(JSON.stringify({ ...cleaned, coopReceipts: cleaned.coopReceipts ?? [] }));
}

export function resetSave(): SaveData {
  const fresh = freshSave();
  writeRaw(JSON.stringify({ ...fresh, coopReceipts: [] }));
  return fresh;
}

/**
 * Another tab stored `raw`. Bring this tab's save up to date in place.
 * A save written by this version is taken as it is. One written by an older
 * copy of the game still open somewhere knows less, so the two are combined
 * and 'merged' tells the caller to store the result.
 */
export function adoptStoredSave(target: SaveData, raw: string | null): 'ignored' | 'adopted' | 'merged' {
  if (raw === null || raw === lastSeen || !isReadable(raw)) return 'ignored';
  const theirs = saveFromJson(raw);
  const incoming = JSON.parse(raw) as { version?: unknown; campaignSize?: unknown; coopReceipts?: unknown };
  const oldCoopFormat = Boolean(target.coopReceipts?.length) && !Array.isArray(incoming.coopReceipts);
  const olderCampaign = incoming.campaignSize !== LEVELS.length && target.levelsBeaten > WORLD_ONE_END;
  if (incoming.version === 2 && !oldCoopFormat && !olderCampaign) {
    lastSeen = raw;
    replaceSave(target, theirs);
    return 'adopted';
  }
  replaceSave(target, keepMost(normalizeSave(target), theirs));
  return 'merged';
}

function replaceSave(target: SaveData, next: SaveData): void {
  const bag = target as unknown as Record<string, unknown>;
  for (const key of Object.keys(bag)) delete bag[key];
  Object.assign(bag, next);
}

/**
 * Combine two cleaned saves so nothing either one earned is lost: the larger
 * of every amount, the better of every record, everything either one owns.
 * Choices (settings, what is worn or equipped) stay `mine`.
 */
export function keepMost(mine: SaveData, theirs: SaveData): SaveData {
  const union = (a: readonly string[], b: readonly string[]): string[] => [...new Set([...a, ...b])];
  const larger = (a: Record<string, number>, b: Record<string, number>): Record<string, number> => {
    const out: Record<string, number> = { ...a };
    for (const [key, value] of Object.entries(b)) out[key] = Math.max(out[key] ?? 0, value);
    return out;
  };
  const quicker = (a: number, b: number): number => (a > 0 && b > 0 ? Math.min(a, b) : Math.max(a, b));

  const medals: Record<string, LevelMedal> = {};
  for (const key of union(Object.keys(mine.medals), Object.keys(theirs.medals))) {
    const a = mine.medals[key];
    const b = theirs.medals[key];
    medals[key] = {
      clear: a?.clear === true || b?.clear === true,
      noKo: a?.noKo === true || b?.noKo === true,
      fast: a?.fast === true || b?.fast === true,
      bestFrames: quicker(a?.bestFrames ?? 0, b?.bestFrames ?? 0),
    };
  }

  // The rush time belongs to the longer course. On the same course the quicker one stands.
  const a = mine.records;
  const b = theirs.records;
  const course = Math.max(a.bossRushCourse, b.bossRushCourse);
  const rushFrames =
    a.bossRushCourse === b.bossRushCourse
      ? quicker(a.bossRushFrames, b.bossRushFrames)
      : a.bossRushCourse > b.bossRushCourse
        ? a.bossRushFrames
        : b.bossRushFrames;

  return normalizeSave({
    ...mine,
    gold: Math.max(mine.gold, theirs.gold),
    materials: larger(mine.materials, theirs.materials),
    purchasedCharacters: union(mine.purchasedCharacters, theirs.purchasedCharacters),
    craftedWeapons: union(mine.craftedWeapons, theirs.craftedWeapons),
    ownedSidekicks: union(mine.ownedSidekicks, theirs.ownedSidekicks),
    levelsBeaten: Math.max(mine.levelsBeaten, theirs.levelsBeaten),
    medals,
    mastery: larger(mine.mastery, theirs.mastery),
    records: {
      quickFights: Math.max(a.quickFights, b.quickFights),
      quickStreak: a.quickFights === b.quickFights ? Math.min(a.quickStreak, b.quickStreak)
        : a.quickFights > b.quickFights ? a.quickStreak : b.quickStreak,
      quickBest: Math.max(a.quickBest, b.quickBest),
      road: larger(a.road, b.road),
      endless: larger(a.endless, b.endless),
      launch: larger(a.launch, b.launch),
      bossRushBest: Math.max(a.bossRushBest, b.bossRushBest),
      bossRushFrames: rushFrames,
      bossRushCourse: course,
    },
    wild: union(mine.wild, theirs.wild),
    stats: larger(
      mine.stats as unknown as Record<string, number>,
      theirs.stats as unknown as Record<string, number>,
    ),
    claimed: union(mine.claimed, theirs.claimed),
    coopReceipts: [...(mine.coopReceipts ?? []), ...(theirs.coopReceipts ?? [])],
    lessonDone: mine.lessonDone || theirs.lessonDone,
  });
}

// Co-op receipts and the loot they cover always travel in the same save.
type CoopReceipt = NonNullable<SaveData['coopReceipts']>[number];
const COOP_RECEIPT_LIMIT = 48;

function cleanCoopReceipts(value: unknown): CoopReceipt[] {
  if (!Array.isArray(value)) return [];
  const starts = new Map<string, number>();
  for (const entry of value as unknown[]) {
    if (!isRecord(entry)) continue;
    const { matchId, startAt } = entry;
    if (typeof matchId !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(matchId)
      || typeof startAt !== 'number' || !Number.isSafeInteger(startAt) || startAt < 0) continue;
    starts.set(matchId, Math.max(starts.get(matchId) ?? 0, startAt));
  }
  return Array.from(starts, ([matchId, startAt]) => ({ matchId, startAt }))
    .sort((a, b) => a.startAt - b.startAt || a.matchId.localeCompare(b.matchId))
    .slice(-COOP_RECEIPT_LIMIT);
}

/** A launch or result can arrive before another tab's storage event. */
export function refreshOnlineSave(save: SaveData): void {
  const stored = readRaw();
  if (!writePending && stored !== null && stored !== lastSeen && isReadable(stored)) {
    adoptStoredSave(save, stored);
  }
}

/** Called under the co-op save lock so open tabs cannot bank one match twice. */
export function bankCoopFight(save: SaveData, receipt: CoopReceipt, report: FightReport): boolean {
  return coopPayouts(save, receipt, report) !== null;
}

/** Return only rewards this tab banked, under the same lock and receipt check as the save. */
export function coopPayouts(save: SaveData, receipt: CoopReceipt, report: FightReport): Payout[] | null {
  refreshOnlineSave(save);
  if (!roomLevelOpen(report.levelId ?? 0, roomProgress(save.levelsBeaten))) return null;
  if (save.coopReceipts?.some(({ matchId }) => matchId === receipt.matchId)) {
    if (writePending) writeSave(save);
    return null;
  }
  const payouts = applyFight(save, { ...report });
  save.coopReceipts = cleanCoopReceipts([...(save.coopReceipts ?? []), receipt]);
  writeSave(save);
  return payouts;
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
  if (!isRecord(value)) return freshSave().records;
  const quickFights = intIn(value.quickFights, 0, 9_999_999) ?? 0;
  const quickStreak = intIn(value.quickStreak, 0, quickFights) ?? 0;
  return {
    quickFights,
    quickStreak,
    quickBest: Math.max(quickStreak, intIn(value.quickBest, 0, quickFights) ?? 0),
    road: cleanScoreMap(value.road, 999, true),
    endless: cleanScoreMap(value.endless, 99999, false),
    launch: cleanScoreMap(value.launch, 9_999_999, true),
    bossRushBest: intIn(value.bossRushBest, 0, 99) ?? 0,
    bossRushFrames: intIn(value.bossRushFrames, 0, 9_999_999) ?? 0,
    bossRushCourse: intIn(value.bossRushCourse, 0, 99) ?? 0,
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
