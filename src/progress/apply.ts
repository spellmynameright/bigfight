import { CHARACTERS } from '../data/characters';
import { LEVELS } from '../data/levels';
import type { MaterialId, SaveData } from '../data/types';
import { bossesForFullRush, flippedStars, starsForReport } from './medals';
import { masteryClaimId, masteryGrant, masteryLevel, masteryXpGain } from './mastery';
import { readyRowIds } from './trophies';
import { TROPHIES } from '../data/trophies';
import { WILD_FIGHTS } from './modes';
import type { FightReport, Payout, StarKind } from './types';

const GOLD_CAP = 9_999_999;
const MATERIAL_CAP = 9999;
const STAT_CAP = 9_999_999;
const MATERIAL_IDS: readonly MaterialId[] = ['boneShard', 'slimeGoo', 'ghostEssence', 'feather', 'energyCore'];

function knownFighter(id: string): boolean {
  return CHARACTERS.some((character) => character.id === id);
}

function knownWild(id: string): boolean {
  return WILD_FIGHTS.some((fight) => fight.id === id);
}

function addGold(save: SaveData, amount: number | undefined): number {
  if (save.gold >= GOLD_CAP) return 0;
  const add = nonNeg(amount);
  if (add <= 0) return 0;
  const got = Math.min(add, GOLD_CAP - save.gold);
  save.gold += got;
  return got;
}

function addMaterials(
  save: SaveData,
  materials: Partial<Record<MaterialId, number>> | undefined,
): Partial<Record<MaterialId, number>> {
  const paid: Partial<Record<MaterialId, number>> = {};
  if (!materials) return paid;
  for (const id of MATERIAL_IDS) {
    const add = nonNeg(materials[id]);
    if (add <= 0) continue;
    const have = save.materials[id] ?? 0;
    if (have >= MATERIAL_CAP) continue;
    const got = Math.min(add, MATERIAL_CAP - have);
    save.materials[id] = have + got;
    paid[id] = got;
  }
  return paid;
}

function bumpStat(current: number, amount: number | undefined): number {
  return Math.min(STAT_CAP, current + nonNeg(amount));
}

function nonNeg(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

function blankMedal() {
  return { clear: false, noKo: false, fast: false, bestFrames: 0 };
}

/**
 * The only place a fight changes the save. Display order: fight gold, fight
 * materials, first clear, new stars, wild clear, records, experience, mastery
 * rewards, trophies that just became true, rows that just became ready.
 * A loss adds less. It never subtracts.
 */
export function applyFight(save: SaveData, report: FightReport): Payout[] {
  const payouts: Payout[] = [];
  const doneBefore = new Set(TROPHIES.filter((tile) => tile.done(save)).map((tile) => tile.id));
  const readyBefore = new Set(readyRowIds(save));
  const fighterKnown = knownFighter(report.characterId);

  const goldGot = addGold(save, report.gold);
  if (goldGot > 0) {
    payouts.push({ kind: 'gold', amount: goldGot });
    save.stats.goldEarned = bumpStat(save.stats.goldEarned, goldGot);
  }

  const materials = addMaterials(save, report.materials);
  if (Object.keys(materials).length > 0) payouts.push({ kind: 'materials', materials });

  const campaign = applyCampaign(save, report);
  payouts.push(...campaign.front);
  const newStarCount = campaign.newStars;

  if (report.mode === 'wild' && report.won && report.wildId && knownWild(report.wildId)) {
    if (!save.wild.includes(report.wildId)) {
      save.wild.push(report.wildId);
      payouts.push({ kind: 'wild', wildId: report.wildId });
    }
  }

  payouts.push(...applyRecords(save, report, fighterKnown));
  if (campaign.time) {
    payouts.push({ kind: 'record', name: 'time', value: campaign.time.frames, levelId: campaign.time.levelId });
  }

  if (fighterKnown) payouts.push(...applyMastery(save, report, newStarCount));

  save.stats.fights = bumpStat(save.stats.fights, 1);
  if (report.won) save.stats.wins = bumpStat(save.stats.wins, 1);
  save.stats.kos = bumpStat(save.stats.kos, report.stats?.kos);
  save.stats.mobKos = bumpStat(save.stats.mobKos, report.stats?.mobKos);
  save.stats.bossKos = bumpStat(save.stats.bossKos, report.stats?.bossKos);
  save.stats.damageDealt = bumpStat(save.stats.damageDealt, report.stats?.damageDealt);
  save.stats.ringOutsTop = bumpStat(save.stats.ringOutsTop, report.stats?.ringOutsTop);

  for (const tile of TROPHIES) {
    if (!doneBefore.has(tile.id) && tile.done(save)) payouts.push({ kind: 'trophy', id: tile.id });
  }
  for (const rowId of readyRowIds(save)) {
    if (!readyBefore.has(rowId)) payouts.push({ kind: 'row', rowId });
  }
  return payouts;
}

function applyCampaign(
  save: SaveData,
  report: FightReport,
): { front: Payout[]; newStars: number; time: { levelId: number; frames: number } | null } {
  const front: Payout[] = [];
  if (report.mode !== 'campaign' || typeof report.levelId !== 'number') {
    return { front, newStars: 0, time: null };
  }
  const level = LEVELS.find((entry) => entry.id === report.levelId);
  if (!level) return { front, newStars: 0, time: null };

  if (report.won && report.levelId > save.levelsBeaten) {
    save.levelsBeaten = report.levelId;
    front.push({ kind: 'clear', levelId: report.levelId });
  }
  if (!report.won) return { front, newStars: 0, time: null };

  const key = String(level.id);
  const prev = save.medals[key] ?? blankMedal();
  const earned = starsForReport(report, level);
  const kinds: StarKind[] = flippedStars(prev, earned);
  prev.clear = prev.clear || earned.clear;
  prev.noKo = prev.noKo || earned.noKo;
  prev.fast = prev.fast || earned.fast;

  const frames = nonNeg(report.stats?.frames);
  let time: { levelId: number; frames: number } | null = null;
  if (frames > 0 && (prev.bestFrames === 0 || frames < prev.bestFrames)) {
    prev.bestFrames = frames;
    time = { levelId: level.id, frames };
  }
  save.medals[key] = prev;
  if (kinds.length > 0) front.push({ kind: 'stars', levelId: level.id, kinds });
  return { front, newStars: kinds.length, time };
}

function applyRecords(save: SaveData, report: FightReport, fighterKnown: boolean): Payout[] {
  const payouts: Payout[] = [];
  if (fighterKnown && report.mode === 'road' && report.won) {
    const stored = storedTenth(report.skill, 999);
    const prev = save.records.road[report.characterId] ?? 0;
    if (stored > prev) {
      save.records.road[report.characterId] = stored;
      payouts.push({ kind: 'record', name: 'road', value: stored });
    }
  }
  if (fighterKnown && report.mode === 'endless') {
    const wave = nonNeg(report.wave);
    const prev = save.records.endless[report.characterId] ?? 0;
    if (wave > prev) {
      const next = Math.min(wave, 99999);
      save.records.endless[report.characterId] = next;
      payouts.push({ kind: 'record', name: 'endless', value: next });
    }
  }
  if (fighterKnown && report.mode === 'launch') {
    const stored = storedTenth(report.distance, 9_999_999);
    const prev = save.records.launch[report.characterId] ?? 0;
    if (stored > prev) {
      save.records.launch[report.characterId] = stored;
      payouts.push({ kind: 'record', name: 'launch', value: stored });
    }
  }
  if (report.mode === 'bossRush') {
    const bosses = nonNeg(report.bosses);
    if (bosses > save.records.bossRushBest) {
      save.records.bossRushBest = Math.min(bosses, 99);
      payouts.push({ kind: 'record', name: 'bossRush', value: save.records.bossRushBest });
    }
    const need = bossesForFullRush(save.levelsBeaten);
    const frames = nonNeg(report.stats?.frames);
    if (report.won && need > 0 && bosses >= need && frames > 0) {
      if (save.records.bossRushFrames === 0 || frames < save.records.bossRushFrames) {
        save.records.bossRushFrames = frames;
        payouts.push({ kind: 'record', name: 'bossRushTime', value: frames });
      }
    }
  }
  return payouts;
}

function applyMastery(save: SaveData, report: FightReport, newStars: number): Payout[] {
  const payouts: Payout[] = [];
  const gain = masteryXpGain(report.won, report.stats, newStars);
  const before = save.mastery[report.characterId] ?? 0;
  const after = Math.min(STAT_CAP, before + gain);
  save.mastery[report.characterId] = after;
  const gained = after - before;
  if (gained > 0) payouts.push({ kind: 'xp', characterId: report.characterId, amount: gained, total: after });

  const beforeLevel = masteryLevel(before);
  const afterLevel = masteryLevel(after);
  for (let level = beforeLevel + 1; level <= afterLevel; level += 1) {
    const claimId = masteryClaimId(report.characterId, level);
    if (save.claimed.includes(claimId)) continue;
    save.claimed.push(claimId);
    const grant = masteryGrant(report.characterId, level);
    let gold: number | undefined;
    if (grant.gold) {
      const got = addGold(save, grant.gold);
      if (got > 0) {
        save.stats.goldEarned = bumpStat(save.stats.goldEarned, got);
        gold = got;
      }
    }
    const materials = grant.materials ? addMaterials(save, grant.materials) : undefined;
    const hasMaterials = materials !== undefined && Object.keys(materials).length > 0;
    payouts.push({
      kind: 'mastery',
      characterId: report.characterId,
      level,
      ...(gold !== undefined ? { gold } : {}),
      ...(hasMaterials ? { materials } : {}),
      ...(grant.skinId ? { skinId: grant.skinId } : {}),
      ...(grant.titleId ? { titleId: grant.titleId } : {}),
      ...(grant.nameplate ? { nameplate: true } : {}),
    });
  }
  return payouts;
}

/** Store a tenth-unit score (skill or distance) as an integer. 0 and bad numbers stay out. */
function storedTenth(value: number | undefined, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(max, Math.max(0, Math.round(value * 10)));
}
