import { LEVELS, WORLD_ONE_END } from '../data/levels';
import type { SaveRecords } from '../data/types';
import type { FightOutcome } from '../match/outcome';
import type { GameModeId, Payout, RecordName } from '../progress/types';

/**
 * The words at the top of the results screen, and whether the fighter
 * stands as a winner. Score modes (Endless Waves, Boss Rush, Rumble Road,
 * Big Launch) name what the player reached, and a new best never reads as a
 * failure. A mode's own summary lines (Big Launch's throw, Quick Battle's
 * wins in a row) come in through `summary` and are drawn as they are.
 */

export interface ResultSummary {
  headline?: string;
  score?: string;
  best: string;
  note?: string;
  newBest: boolean;
}

export interface HeadlineInput {
  won: boolean;
  mode: GameModeId;
  characterId: string;
  levelId?: number;
  levelName?: string;
  /** The mode's name, for modes with nothing to count. */
  modeName?: string;
  summary?: ResultSummary;
  outcome?: Pick<FightOutcome, 'wave' | 'bossesBeaten' | 'skillX10'>;
  /** The save's records after this fight was paid. */
  records: SaveRecords;
  payouts: readonly Payout[];
}

export interface Headline {
  title: string;
  /** A short line under the title, when there is no score to show. */
  sub?: string;
  /** What the player reached, drawn large right under the title. */
  score?: string;
  best?: string;
  note?: string;
  newBest: boolean;
  /** Stand as a winner: a win, a new best, or a run that got somewhere. */
  celebrate: boolean;
}

const RECORDS_OF: Partial<Record<GameModeId, readonly RecordName[]>> = {
  endless: ['endless'],
  bossRush: ['bossRush', 'bossRushTime'],
  road: ['road'],
  launch: ['launch'],
};

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function resultHeadline(input: HeadlineInput): Headline {
  const { won, mode, summary, outcome, records, characterId } = input;
  const recordFell = (RECORDS_OF[mode] ?? []).some((name) => input.payouts.some((pay) => pay.kind === 'record' && pay.name === name));
  switch (mode) {
    case 'campaign':
      if (won && input.levelId === LEVELS.length) {
        return { title: 'YOU DID IT!', sub: 'You brought the stars back!', newBest: false, celebrate: true };
      }
      if (won && input.levelId === WORLD_ONE_END && input.payouts.some((p) => p.kind === 'clear' && p.levelId === WORLD_ONE_END)) {
        return { title: 'WORLD 1 CLEAR!', sub: 'Starfall Isles is open!', newBest: false, celebrate: true };
      }
      return won
        ? { title: 'LEVEL CLEAR!', sub: input.levelId !== undefined ? `Level ${input.levelId}: ${input.levelName ?? ''}`.trim() : undefined, newBest: false, celebrate: true }
        : { title: 'SO CLOSE!', sub: 'You can do it. Try again!', newBest: false, celebrate: false };
    case 'endless': {
      // The game counts the wave a run reached (one past the last one beaten), as the set-up page and trophies do.
      const waves = Math.max(0, outcome?.wave ?? 0);
      const reached = waves + 1;
      const best = Math.max(reached, records.endless[characterId] ?? 0);
      return {
        title: recordFell ? 'NEW BEST!' : waves > 0 ? 'GREAT RUN!' : 'SO CLOSE!',
        score: `You reached wave ${reached}`,
        best: `Best wave: ${best}`,
        newBest: recordFell,
        celebrate: recordFell || waves > 0,
      };
    }
    case 'bossRush': {
      const bosses = Math.max(0, outcome?.bossesBeaten ?? 0);
      const best = Math.max(bosses, records.bossRushBest);
      return {
        title: won ? 'BOSS RUSH DONE!' : recordFell ? 'NEW BEST!' : bosses > 0 ? 'GREAT RUN!' : 'SO CLOSE!',
        score: count(bosses, 'boss beaten', 'bosses beaten'),
        best: `Your best: ${count(best, 'boss', 'bosses')}`,
        newBest: recordFell,
        celebrate: won || recordFell || bosses > 0,
      };
    }
    case 'road': {
      const score = Math.max(0, outcome?.skillX10 ?? 0) / 10;
      const best = Math.max(score, (records.road[characterId] ?? 0) / 10);
      return {
        title: recordFell ? 'NEW BEST!' : 'ROAD DONE!',
        score: `Road score: ${score.toFixed(1)}`,
        best: `Your best: ${best.toFixed(1)}`,
        newBest: recordFell,
        celebrate: true,
      };
    }
    case 'launch':
      // A throw that went somewhere is a win; a miss is a loss with no metres.
      if (won) {
        return {
          title: recordFell || summary?.newBest ? 'NEW BEST!' : summary?.headline ?? 'BIG LAUNCH!',
          score: summary?.score,
          best: summary?.best,
          newBest: recordFell || Boolean(summary?.newBest),
          celebrate: true,
        };
      }
      // The best throw only once there is one: never "0.0 m".
      return { title: 'SO CLOSE!', note: summary?.note, best: (records.launch[characterId] ?? 0) > 0 ? summary?.best : undefined, newBest: false, celebrate: false };
    default:
      return {
        title: won ? 'YOU WIN!' : 'SO CLOSE!',
        sub: summary ? undefined : won ? input.modeName : 'You can do it. Try again!',
        score: summary?.score,
        best: summary?.best,
        note: summary?.note,
        newBest: Boolean(summary?.newBest),
        celebrate: won,
      };
  }
}
