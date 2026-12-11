/**
 * Whether the local player won an online match.
 *
 * A match fought to its end names its winner. A match ended from the pause
 * menu (END GAME, or a player leaving) has no such end: the server puts the
 * player who ended it last, and nobody on that player's team has won anything.
 */
export function wonOnline(match: {
  /** Slots best to worst, as every client received them. */
  placements: readonly number[];
  localSlot: number;
  teamOf: (slot: number) => number | undefined;
  /** The winning team of a team match this client saw end. */
  winnerTeam: number | undefined;
  /** This client saw the match end by fighting. */
  foughtToEnd: boolean;
}): boolean {
  const { placements, localSlot, teamOf } = match;
  const first = placements[0];
  if (first === undefined) return false;
  if (match.foughtToEnd) {
    return match.winnerTeam === undefined ? first === localSlot : teamOf(localSlot) === match.winnerTeam;
  }
  const last = placements[placements.length - 1];
  if (localSlot === last) return false;
  const myTeam = teamOf(localSlot);
  if (myTeam !== undefined && last !== undefined && myTeam === teamOf(last)) return false;
  return first === localSlot || (myTeam !== undefined && myTeam === teamOf(first));
}
