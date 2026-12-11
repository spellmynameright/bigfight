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

export type WaveTier = 1 | 2 | 3;

export function waveTier(wave: number): WaveTier {
  return wave >= tuning.tiers[2].wave ? 3 : wave >= tuning.tiers[1].wave ? 2 : 1;
}

export function isEventWave(wave: number): boolean {
  return wave % tuning.groupEvery === 0;
}

export function endlessLaunchBonus(wave: number, stageId: string): number {
  const edge = tuning.walkOffLaunch;
  if (edge.stages.includes(stageId)) {
    const opening = tuning.tiers[1].wave;
    const ramp = Math.min(1, Math.max(0, (wave - opening + 1) / (edge.throughWave - opening + 1)));
    const bonus = edge.bonus + (stageId === 'cavern' ? edge.cavernBonus : 0);
    return bonus * ramp + Math.min(edge.maxLateBonus,
      Math.max(0, wave - edge.lateFromWave) * edge.lateBonusPerWave);
  }

  const platforms = tuning.platformLaunch;
  if (platforms.stages.includes(stageId)) {
    const ramp = Math.min(1, Math.max(0, (wave - platforms.fromWave) / (platforms.throughWave - platforms.fromWave)));
    return platforms.bonus * ramp;
  }
  return 0;
}

export function endlessProfile(wave: number, stageLaunchBonus = 0) {
  const tier = waveTier(wave);
  const profile = tuning.tiers[tier - 1]!;
  const event = isEventWave(wave);
  const next = tier === 3 ? { wave: tuning.finalThreatWave, threat: tuning.finalThreat } : tuning.tiers[tier];
  const fraction = tier === 1 ? 0 : Math.min(1, (wave - profile.wave) / (next.wave - profile.wave));
  const threat = profile.threat + fraction * (next.threat - profile.threat);
  const late = Math.max(0, wave - tuning.finalThreatWave) * tuning.lateThreatPerWave;
  return {
    tier,
    event,
    damage: (1 + threat + late) * (event ? tuning.event.damage : 1),
    launch: (1 + (threat + late) * tuning.launchPerThreat) * (1 + stageLaunchBonus),
    weight: 1 + threat * tuning.weightPerThreat,
    speed: Math.min(tuning.maxSpeedScale, 1 + threat * tuning.speedPerThreat),
    recovery: Math.max(tuning.minRecoveryScale, 1 - threat * tuning.recoveryPerThreat),
    activeLimit: Math.min(tuning.activeLimit, profile.active + (event ? tuning.event.extraActive : 0)),
    stagger: profile.stagger,
  };
}

/** Fixed-length fights retain their original wave schedule. */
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

export function generateEndlessWave(seed: number, wave: number, pool: readonly WaveEnemy[]): WaveDef {
  const profile = endlessProfile(wave);
  if (profile.tier === 1) return generateWave(seed, wave, pool);

  const rng = createSimRngSet(seed ^ Math.imul(wave, 0x9e3779b9)).reserve;
  const opening = tuning.tiers[1].wave - 1;
  const openingBudget = tuning.budgetBase + tuning.budgetPerWave * opening;
  let budget = Math.min(tuning.maxBudget, openingBudget + Math.floor((wave - opening) * tuning.budgetGrowth));
  if (profile.event) {
    const costFloor = Math.max(...pool.map(({ cost }) => cost)) - 1;
    const picks = pool.filter(({ cost }) => cost >= costFloor);
    const { enemyId, cost } = picks[rng.nextInt(picks.length)]!;
    const count = Math.min(tuning.event.maxGroup, Math.max(tuning.event.minGroup, Math.ceil((budget + tuning.event.budgetBonus) / cost) + tuning.event.extraEnemies));
    return { delay: tuning.delay, enemies: [{ enemyId, count }] };
  }

  const counts = new Map<string, number>();
  const mix = tuning.tiers[profile.tier - 1]!.mix;
  while (budget > 0) {
    const picks = pool.filter(({ cost }) => cost <= budget);
    const sample = () => picks[rng.nextInt(picks.length)]!;
    let pick = sample();
    for (let i = 0; i < mix; i++) {
      const challenger = sample();
      if (challenger.cost > pick.cost) pick = challenger;
    }
    budget -= pick.cost;
    counts.set(pick.enemyId, (counts.get(pick.enemyId) ?? 0) + 1);
  }
  return { delay: tuning.delay, enemies: [...counts].map(([enemyId, count]) => ({ enemyId, count })) };
}

/** Room for a parent's full model and for all of its split children on the KO step. */
export function waveEnemyTriangles(enemyId: string): number {
  const triangles = tuning.enemyTriangles[enemyId] ?? tuning.crowdTriangles;
  const enemy = enemyById(enemyId);
  if (!enemy.splitsInto) return triangles;
  return Math.max(triangles, enemy.splitsInto * (tuning.enemyTriangles[enemy.splitChildId ?? 'slimeSmall'] ?? triangles));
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
