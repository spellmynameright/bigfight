import type { BossVictory } from './bossVictory';
import type { FightMode } from '../data/modes';
import type { MaterialId } from '../data/types';
import type { FightStats, SlotStats } from './MatchState';
import type { PlayerSetup } from './MatchConfig';
import type { LevelEndResult, SimVersusEndResult } from '../screens/GameplayScreen';

export type LocalFightStats = SlotStats & Omit<FightStats, 'slots'>;

export interface FightOutcome {
  mode: FightMode;
  characterId: string;
  weaponId: string;
  won: boolean;
  levelId?: number;
  wildId?: string;
  stats: LocalFightStats;
  goldEarned: number;
  materialsEarned: Partial<Record<MaterialId, number>>;
  wave?: number;
  distanceX10?: number;
  lesson?: true;
  skillX10?: number;
  bossesBeaten?: number;
  runFrames?: number;
  legs?: FightOutcome[];
  victory?: BossVictory;
}

export function fightOutcome(
  mode: FightMode, setup: PlayerSetup, result: LevelEndResult | SimVersusEndResult,
): FightOutcome {
  const { slot, characterId, weaponId, teamId } = setup;
  const { slots, ...match } = result.stats;
  const localStats = slots[slot];
  if (!localStats) throw new Error(`No fight stats for slot ${slot}`);
  const common = { mode, characterId, weaponId, stats: { ...match, ...localStats } };
  if ('levelId' in result) {
    return {
      ...common, won: result.won, goldEarned: result.goldEarned, materialsEarned: result.materialsEarned,
      ...(result.victory && { victory: result.victory }),
      ...(mode === 'campaign' ? { levelId: result.levelId } : {}),
      ...(mode === 'endless' ? { wave: match.wavesCleared } : {}),
    };
  }
  return {
    ...common,
    won: result.winnerTeam === undefined ? result.placements[0] === slot : result.winnerTeam === teamId,
    goldEarned: result.goldBySlot[slot] ?? 0,
    materialsEarned: {},
  };
}

export function runOutcome(legs: readonly [FightOutcome, ...FightOutcome[]], won: boolean): FightOutcome {
  return legs.slice(1).reduce<FightOutcome>((run, leg) => {
    const materials = { ...run.materialsEarned };
    for (const id of Object.keys(leg.materialsEarned) as MaterialId[]) {
      materials[id] = (materials[id] ?? 0) + (leg.materialsEarned[id] ?? 0);
    }
    const a = run.stats;
    const b = leg.stats;
    return {
      ...run,
      victory: leg.victory,
      won,
      goldEarned: run.goldEarned + leg.goldEarned,
      materialsEarned: materials,
      stats: {
        frames: a.frames + b.frames, wavesCleared: a.wavesCleared + b.wavesCleared,
        bossDefeated: a.bossDefeated || b.bossDefeated, damageDealt: a.damageDealt + b.damageDealt,
        damageTaken: a.damageTaken + b.damageTaken, stocksLost: a.stocksLost + b.stocksLost,
        kos: a.kos + b.kos, mobKos: a.mobKos + b.mobKos, ringOutsTop: a.ringOutsTop + b.ringOutsTop,
      },
    };
  }, { ...legs[0], won, legs: [...legs] });
}
