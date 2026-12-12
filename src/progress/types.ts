import type { MaterialId } from '../data/types';

/** Modes a fight report can name. Names shown to players live in the mode table. */
export type GameModeId =
  | 'campaign'
  | 'quick'
  | 'road'
  | 'endless'
  | 'bossRush'
  | 'launch'
  | 'wild'
  | 'online';

export const WILD_FIGHT_IDS = [
  'moonJump',
  'smashHour',
  'crateStorm',
  'threeOnOne',
  'beatTheClock',
  'rageRoom',
  'heavyBoots',
  'ghostHunt',
  'hammerTime',
  'moonWaves',
  'freezeTag',
  'eagleStorm',
] as const;

export type WildFightId = (typeof WILD_FIGHT_IDS)[number];

// The original board still pays Super Star. Extra shelves have their own prizes.
export const BOARD_ROWS = ['story', 'fighters', 'gear', 'road', 'score', 'wild'] as const;
export const TROPHY_ROW_IDS = [...BOARD_ROWS, 'isles'] as const;

export type TrophyRowId = (typeof TROPHY_ROW_IDS)[number];

export type StarKind = 'clear' | 'noKo' | 'fast';

/**
 * Stats a fight can report. Every field is optional: a result screen that has
 * not grown a stats object yet is read as zeros.
 */
export interface FightStats {
  stocksLost?: number;
  /** Sim frames the fight lasted. 0, or a missing field, is not a stored time. */
  frames?: number;
  kos?: number;
  mobKos?: number;
  bossKos?: number;
  damageDealt?: number;
  /** Counted by the sim. The save does not store it. */
  damageTaken?: number;
  ringOutsTop?: number;
}

export interface FightReport {
  mode: GameModeId;
  characterId: string;
  won: boolean;
  levelId?: number;
  gold?: number;
  materials?: Partial<Record<MaterialId, number>>;
  stats?: FightStats;
  /** Endless wave reached. A loss can still raise the best wave. */
  wave?: number;
  /** Finishing road skill as a plain number (5.5), not times 10. */
  skill?: number;
  /** Launch distance as a plain number, not times 10. */
  distance?: number;
  lesson?: true;
  wildId?: string;
  /** Bosses beaten in this Boss Rush, including a run that ended early. */
  bosses?: number;
}

export type RecordName = 'road' | 'endless' | 'launch' | 'bossRush' | 'bossRushTime' | 'time';

export type Payout =
  | { kind: 'gold'; amount: number }
  | { kind: 'materials'; materials: Partial<Record<MaterialId, number>> }
  | { kind: 'clear'; levelId: number }
  | { kind: 'stars'; levelId: number; kinds: StarKind[] }
  | { kind: 'wild'; wildId: string }
  | { kind: 'record'; name: RecordName; value: number; levelId?: number }
  | { kind: 'xp'; characterId: string; amount: number; total: number }
  | {
      kind: 'mastery';
      characterId: string;
      level: number;
      gold?: number;
      materials?: Partial<Record<MaterialId, number>>;
      skinId?: string;
      titleId?: string;
      nameplate?: boolean;
    }
  | { kind: 'trophy'; id: string }
  | { kind: 'row'; rowId: TrophyRowId }
  | { kind: 'rowReward'; rowId: TrophyRowId; gold: number; titleId: string }
  | { kind: 'board'; skinId: string };
