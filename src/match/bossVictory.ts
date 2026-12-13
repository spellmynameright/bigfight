import type { BossId } from '../data/types';
import type { PlayerSetup } from './MatchConfig';

/** A local keepsake of the completed fight, independent of later changes to the save. */
export interface BossVictory {
  bossId: BossId;
  characterId: string;
  skin?: string;
}

export function bossVictory(
  bossId: BossId | undefined,
  won: boolean,
  defeated: boolean,
  player: Pick<PlayerSetup, 'characterId' | 'skin'>,
): BossVictory | undefined {
  if (!bossId || !won || !defeated) return;
  return { bossId, characterId: player.characterId, skin: player.skin };
}
