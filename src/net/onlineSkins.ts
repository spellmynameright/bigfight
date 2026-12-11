import type { RoomPlayer } from '../../shared/protocol';
import { isValidSkinForCharacter } from '../data/skins';
import type { MatchConfig } from '../match/MatchConfig';

/** Check each wire look against its fighter before passing colours to the rig. */
export function withOnlineSkins(config: MatchConfig, players: readonly RoomPlayer[]): MatchConfig {
  return {
    ...config,
    players: config.players.map((player) => {
      const skin = players.find(({ slot }) => slot === player.slot)?.skin;
      return {
        ...player,
        skin: typeof skin === 'string' && isValidSkinForCharacter(player.characterId, skin) ? skin : undefined,
      };
    }),
  };
}
