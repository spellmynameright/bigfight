import { LEVELS, WORLD_ONE_END } from '../data/levels';
import type { BossId } from '../data/types';
import type { Payout } from '../progress/types';

/** The receipt belongs to this player. A repeat fight never opens the same road twice. */
export function bossArrival(bossId: BossId, payouts?: readonly Payout[]) {
  const from = LEVELS.find(level => level.bossId === bossId)!;
  const first = payouts?.some(p => p.kind === 'clear' && p.levelId === from.id);
  const next = first ? LEVELS.find(level => level.id === from.id + 1) : undefined;
  const reward = !payouts ? 'run' : !first ? 'replay' : !next ? 'complete'
    : from.id === WORLD_ONE_END ? 'world' : 'level';
  return { bossId, from, next, reward, destination: (next ?? from).id } as const;
}

export type BossArrival = ReturnType<typeof bossArrival>;
