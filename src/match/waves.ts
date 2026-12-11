import { createSimRngSet } from '../core/rng';
import { enemyById } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { MODE_TUNING } from '../data/modes';
import type { LevelDef, WaveDef } from '../data/types';

const tuning = MODE_TUNING.endless;
export type WaveEnemy = { enemyId: string; cost: number };

export function availableWaveEnemies(levels: readonly LevelDef[]): WaveEnemy[] {
  const enemies = new Map<string, number>();
  for (const level of levels) {
    const cost = Math.ceil(level.id / tuning.levelsPerTier);
    for (const wave of level.waves) {
      for (const { enemyId } of wave.enemies) {
        if (!enemies.has(enemyId)) enemies.set(enemyId, cost);
        const child = enemyById(enemyId).splitChildId;
        if (child && !enemies.has(child)) enemies.set(child, cost);
      }
    }
  }
  return [...enemies].map(([enemyId, cost]) => ({ enemyId, cost }));
}

export function waveEnemyPool(highestLevel: number): WaveEnemy[] {
  return availableWaveEnemies(LEVELS.slice(0, Math.max(1, highestLevel)));
}

export function generateWave(seed: number, wave: number, pool: readonly WaveEnemy[]): WaveDef {
  const rng = createSimRngSet(seed ^ Math.imul(wave, 0x9e3779b9)).reserve;
  let budget = tuning.budgetBase + tuning.budgetPerWave * wave;
  if (wave % tuning.groupEvery === 0) {
    const divisors = pool.filter(({ cost }) => budget % cost === 0);
    const { enemyId, cost } = divisors[rng.nextInt(divisors.length)]!;
    return { delay: tuning.delay, enemies: [{ enemyId, count: budget / cost }] };
  }

  const counts = new Map<string, number>();
  while (budget > 0) {
    const picks = pool.filter(({ cost }) => cost <= budget);
    const { enemyId, cost } = picks[rng.nextInt(picks.length)]!;
    budget -= cost;
    counts.set(enemyId, (counts.get(enemyId) ?? 0) + 1);
  }
  return { delay: tuning.delay, enemies: [...counts].map(([enemyId, count]) => ({ enemyId, count })) };
}

/** The pool needs room for the live group plus its split children. */
export function endlessPrewarm(level: LevelDef, pool: readonly WaveEnemy[]): LevelDef {
  return {
    ...level,
    waves: [{ delay: 0, enemies: pool.map(({ enemyId }) => ({ enemyId, count: tuning.activeLimit })) }],
  };
}

export function endlessStockBonus(wavesCleared: number): boolean {
  return wavesCleared > 0 && wavesCleared % tuning.stockEvery === 0;
}
