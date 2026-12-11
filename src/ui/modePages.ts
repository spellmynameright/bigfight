import { LEVELS } from '../data/levels';
import { MODES, WILD_FIGHTS } from '../data/modes';
import { STAGES } from '../data/stages';
import type { SaveData } from '../data/types';
import type { ModeAccess } from '../match/modePlans';
import type { FightOutcome } from '../match/outcome';
import { isWildFightOpen, ownedWeapons, unlockedCharacters } from '../progression';
import type { ResultsHeader } from '../screens/ResultsScreen';

export type OfflineMode = Exclude<keyof typeof MODES, 'campaign' | 'online'>;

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

export function modeResultsHeader(mode: OfflineMode, outcome: Pick<FightOutcome, 'won' | 'characterId'>): ResultsHeader {
  return { won: outcome.won, characterId: outcome.characterId, mode };
}
