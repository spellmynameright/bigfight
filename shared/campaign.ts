import { LEVELS, WORLD_ONE_END } from '../src/data/levels';
import type { RoomPlayer, RoomSettings } from './protocol';

// The room only needs to know about Starfall progress. World 1 keeps its
// original party rules, including helping a friend on a later level.
export function roomProgress(cleared: unknown): number {
  return typeof cleared === 'number' && Number.isInteger(cleared)
    && cleared >= WORLD_ONE_END && cleared <= LEVELS.length ? cleared : 0;
}

export function partyProgress(players: readonly RoomPlayer[]): number {
  return players.length ? Math.min(...players.map((player) => roomProgress(player.levelsBeaten))) : 0;
}

export function roomLevelOpen(levelId: number, cleared: number): boolean {
  return Number.isInteger(levelId) && levelId >= 1 && levelId <= LEVELS.length
    && (levelId <= WORLD_ONE_END || levelId <= cleared + 1);
}

export function roomStageGate(stageId: string): number {
  if (LEVELS.some((level) => level.id <= WORLD_ONE_END && level.stageId === stageId)) return 0;
  return LEVELS.find((level) => level.unlocks?.stageId === stageId)?.id ?? Infinity;
}

export function roomChoiceOpen(settings: RoomSettings, players: readonly RoomPlayer[]): boolean {
  return choiceOpenForProgress(settings, partyProgress(players));
}

export function choiceOpenForProgress(settings: RoomSettings, levelsBeaten: number): boolean {
  const cleared = roomProgress(levelsBeaten);
  return settings.mode === 'coop' ? roomLevelOpen(settings.levelId, cleared) : roomStageGate(settings.stageId) <= cleared;
}
