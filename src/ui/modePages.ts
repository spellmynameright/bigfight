import { LEVELS } from '../data/levels';
import { MODES, WILD_FIGHTS } from '../data/modes';
import { STAGES } from '../data/stages';
import type { SaveData, SaveRecords, StageTheme } from '../data/types';
import type { ModeAccess } from '../match/modePlans';
import type { FightOutcome } from '../match/outcome';
import { isWildFightOpen, ownedWeapons, unlockedCharacters } from '../progression';
import type { Payout } from '../progress/types';
import type { ResultsHeader } from '../screens/ResultsScreen';

export type OfflineMode = Exclude<keyof typeof MODES, 'campaign' | 'online'>;

/** The places Rumble Road's six stops are drawn as, start to finish. */
export const ROAD_PLACES: readonly StageTheme[] = ['rooftop', 'cavern', 'graveyard', 'ghostship', 'peak', 'finale'];

/** Display every stage, including how to open ones the player cannot pick yet. */
export function stageChoices(save: SaveData) {
  return STAGES.map((stage) => {
    const level = LEVELS.find((entry) => entry.unlocks?.stageId === stage.id);
    const open = stage.unlockedAtStart || (level !== undefined && save.levelsBeaten >= level.id);
    return { stage, open, hint: open ? '' : level ? `Beat level ${level.id}.` : 'Keep playing Campaign.' };
  });
}

export function modeAccess(save: SaveData): ModeAccess {
  return {
    unlockedFighterIds: unlockedCharacters(save).map(({ id }) => id),
    ownedWeaponIds: ownedWeapons(save).map(({ id }) => id),
    unlockedStageIds: stageChoices(save).filter(({ open }) => open).map(({ stage }) => stage.id),
    highestLevelBeaten: save.levelsBeaten,
    bossesBeaten: LEVELS.flatMap(({ id, bossId }) => bossId && id <= save.levelsBeaten ? [bossId] : []),
  };
}

export function wildChoices(save: SaveData) {
  const access = modeAccess(save);
  return WILD_FIGHTS.map((fight) => {
    const stage = stageChoices(save).find(({ stage }) => stage.id === fight.stageId);
    const boss = 'boss' in fight ? LEVELS.find(({ bossId }) => bossId === fight.boss) : undefined;
    const lockedThrough = Math.max(fight.opensAfter, boss?.id ?? 0);
    const open = isWildFightOpen(fight.id, save) && !!stage?.open
      && (!('boss' in fight) || access.bossesBeaten.includes(fight.boss));
    const hint = save.levelsBeaten < lockedThrough ? `Beat level ${lockedThrough}.` : stage?.hint;
    return { fight, open, hint: open ? '' : hint || 'Keep playing Campaign.', won: save.wild.includes(fight.id) };
  });
}

export interface ModeResultsHeader extends ResultsHeader {
  summary?: {
    headline?: string;
    score?: string;
    best: string;
    note?: string;
    newBest: boolean;
  };
}

interface ResultRecords {
  records: SaveRecords;
  payouts: readonly Payout[];
  oldQuickBest: number;
}

export function modeResultsHeader(
  mode: OfflineMode,
  outcome: Pick<FightOutcome, 'won' | 'characterId' | 'distanceX10'>,
  result?: ResultRecords,
): ModeResultsHeader {
  const header: ModeResultsHeader = { won: outcome.won, characterId: outcome.characterId, mode };
  if (mode === 'launch') {
    const distance = Math.max(0, outcome.distanceX10 ?? 0);
    const newBest = result?.payouts.some((pay) => pay.kind === 'record' && pay.name === 'launch') ?? false;
    header.won = distance > 0;
    header.summary = {
      headline: distance ? 'BIG LAUNCH!' : 'TRY ANOTHER THROW',
      score: launchMetres(distance),
      best: `Best throw: ${launchMetres(result?.records.launch[outcome.characterId] ?? 0)}`,
      note: distance ? undefined : 'The bag did not fly. Hit it before the timer runs out!',
      newBest,
    };
  } else if (mode === 'quick' && result) {
    header.summary = {
      score: winsInARow(result.records.quickStreak),
      best: `Best: ${winsInARow(result.records.quickBest)}`,
      newBest: result.records.quickBest > result.oldQuickBest,
    };
  }
  return header;
}

export function launchMetres(tenths: number): string {
  return `${(tenths / 10).toFixed(1)} m`;
}

/** Round lengths for the launch field: each at most 1.5 times the one before, times ten as needed. */
const FIELD_LENGTHS = [1, 1.5, 2, 3, 4, 5, 6, 8];
/** Ground marks every 1, 2 or 5, times ten as needed. */
const MARK_STEPS = [1, 2, 5];

/**
 * The Big Launch field's length and the gap between its ground marks, both
 * in tenths of a metre, for a best throw (also in tenths). The field ends a
 * little past the best throw on a round length, so the throw lands 59 to 89%
 * of the way across however short or long it is (a 0.1 m throw, half way, on a
 * 0.2 m field); at most six marks. With no throw yet the field is 30 m.
 */
export function launchField(best: number | undefined): { far: number; step: number } {
  let far = 300;
  if (best && best > 0) {
    far = 0;
    for (let scale = 1; far === 0; scale *= 10) far = Math.ceil((FIELD_LENGTHS.find((length) => Math.ceil(length * scale) >= best * 1.12) ?? 0) * scale);
  }
  let step = 0;
  for (let scale = 1; step === 0; scale *= 10) step = (MARK_STEPS.find((each) => far / (each * scale) <= 5) ?? 0) * scale;
  return { far, step };
}

export function winsInARow(count: number): string {
  return `${count} ${count === 1 ? 'win' : 'wins'} in a row`;
}
