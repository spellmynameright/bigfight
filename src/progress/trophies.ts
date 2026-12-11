import { CHARACTERS } from '../data/characters';
import type { SaveData } from '../data/types';
import { BOARD_SKIN_ID } from '../data/skins';
import {
  ROW_CLAIM_GOLD,
  TROPHIES,
  isTrophyRowId,
  rowClaimId,
} from '../data/trophies';
import type { Payout, TrophyRowId } from './types';
import { TROPHY_ROW_IDS } from './types';

export const BOARD_CLAIM_ID = 'trophy:board';

export function isRewardId(id: string): boolean {
  if (id === BOARD_CLAIM_ID) return true;
  if (id.startsWith('row:')) return isTrophyRowId(id.slice(4));
  const match = /^mastery:([A-Za-z0-9]+):(\d+)$/.exec(id);
  if (!match) return false;
  const level = Number(match[2]);
  if (!Number.isInteger(level) || level < 2 || level > 10) return false;
  return CHARACTERS.some((character) => character.id === match[1]);
}

export function tilesInRow(rowId: TrophyRowId) {
  return TROPHIES.filter((tile) => tile.rowId === rowId);
}

export function rowComplete(save: SaveData, rowId: TrophyRowId): boolean {
  const tiles = tilesInRow(rowId);
  return tiles.length === 6 && tiles.every((tile) => tile.done(save));
}

/** Rows whose tiles are all done and whose reward has not been claimed. */
export function readyRowIds(save: SaveData): TrophyRowId[] {
  return TROPHY_ROW_IDS.filter(
    (rowId) => rowComplete(save, rowId) && !save.claimed.includes(rowClaimId(rowId)),
  );
}

function addClaimGold(save: SaveData, amount: number): number {
  const room = Math.max(0, 9_999_999 - save.gold);
  const got = Math.min(amount, room);
  save.gold += got;
  save.stats.goldEarned = Math.min(9_999_999, save.stats.goldEarned + got);
  return got;
}

/** Pay a finished row once: its title, plus a small gold purse. */
export function claimRow(save: SaveData, rowId: string): Payout[] {
  if (!isTrophyRowId(rowId)) return [];
  const claimId = rowClaimId(rowId);
  if (save.claimed.includes(claimId)) return [];
  if (!rowComplete(save, rowId)) return [];
  save.claimed.push(claimId);
  const gold = addClaimGold(save, ROW_CLAIM_GOLD);
  return [{ kind: 'rowReward', rowId, gold, titleId: `title_row_${rowId}` }];
}

/**
 * The whole board pays one colour, and only after every row reward is claimed.
 * Tiles being done is not enough: each row has to have been claimed.
 */
export function claimBoard(save: SaveData): Payout[] {
  if (save.claimed.includes(BOARD_CLAIM_ID)) return [];
  for (const rowId of TROPHY_ROW_IDS) {
    if (!save.claimed.includes(rowClaimId(rowId))) return [];
  }
  save.claimed.push(BOARD_CLAIM_ID);
  return [{ kind: 'board', skinId: BOARD_SKIN_ID }];
}
