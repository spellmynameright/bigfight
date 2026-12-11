import type { FightOutcome } from '../match/outcome';
import type { FightReport } from './types';

/**
 * What a finished fight (or a finished run of fights) tells the save.
 * The fight counts in sim frames and whole numbers. The save wants the wave
 * the player reached, the road skill as a plain number and, for a boss rush,
 * the clock of the whole run.
 */
export function reportFromOutcome(outcome: FightOutcome): FightReport {
  const { stats } = outcome;
  const bossKos = outcome.mode === 'bossRush' ? outcome.bossesBeaten ?? 0 : stats.bossDefeated ? 1 : 0;
  const report: FightReport = {
    mode: outcome.mode,
    characterId: outcome.characterId,
    won: outcome.won,
    gold: outcome.goldEarned,
    materials: { ...outcome.materialsEarned },
    stats: {
      stocksLost: stats.stocksLost,
      frames: outcome.runFrames ?? stats.frames,
      kos: stats.kos,
      mobKos: stats.mobKos,
      bossKos,
      damageDealt: stats.damageDealt,
      damageTaken: stats.damageTaken,
      ringOutsTop: stats.ringOutsTop,
    },
  };
  if (outcome.levelId !== undefined) report.levelId = outcome.levelId;
  if (outcome.wildId !== undefined) report.wildId = outcome.wildId;
  // A run ends on the wave after the last one cleared.
  if (outcome.mode === 'endless') report.wave = (outcome.wave ?? stats.wavesCleared) + 1;
  if (outcome.skillX10 !== undefined) report.skill = outcome.skillX10 / 10;
  if (outcome.mode === 'bossRush') report.bosses = outcome.bossesBeaten ?? 0;
  if (outcome.mode === 'launch' && outcome.distanceX10 !== undefined) report.distance = outcome.distanceX10 / 10;
  if (outcome.lesson && outcome.won) report.lesson = true;
  return report;
}
