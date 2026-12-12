import type { MatchRules } from '../match/MatchConfig';
import { LEVELS, WORLD_ONE_END } from './levels';
import type { BossId, LevelDef } from './types';

/** Keep the five-leg World 1 course. Each new champion takes over the rematch. */
export function rushCourse(cleared: number) {
  const bosses = LEVELS.filter((level): level is LevelDef & { bossId: BossId } =>
    level.bossId !== undefined && level.id <= cleared);
  const last = bosses[bosses.length - 1];
  return last && last.id >= WORLD_ONE_END ? [...bosses, last] : bosses;
}

export const MODES = {
  campaign: { name: 'Campaign', description: 'Fight your way to the final boss.', opensAfter: 0 },
  quick: { name: 'Quick Battle', description: 'Pick a stage. Fight a computer player.', opensAfter: 0 },
  road: { name: 'Rumble Road', description: 'Fight six battles on the road.', opensAfter: 3 },
  endless: { name: 'Endless Waves', description: 'See how many waves you can beat.', opensAfter: 2 },
  bossRush: { name: 'Boss Rush', description: 'Fight the bosses you beat and race the clock.', opensAfter: 8 },
  launch: { name: 'Big Launch', description: 'Hit the bag and see how far it flies.', opensAfter: 0 },
  wild: { name: 'Wild Fights', description: 'Try a fight with a silly rule.', opensAfter: 0 },
  online: { name: 'Online', description: 'Join a fight with friends.', opensAfter: 0 },
} as const;

export type FightMode = keyof typeof MODES;

export const MODE_TUNING = {
  maxStocks: 5,
  versusLimit: 60 * 180,
  road: {
    skill: { easy: 20, normal: 40, hard: 60 },
    skills: { min: 10, max: 90, cleanWin: 5, win: 2, loss: -5, finalCpuBonus: 15 },
    bossHealthBase: 0.5,
    bossHealthPerSkill: 0.1,
    legs: [
      { kind: 'duel', stocks: 2 },
      { kind: 'duel', stocks: 2 },
      { kind: 'ffa', stocks: 2 },
      { kind: 'team', stocks: 2 },
      { kind: 'rival', stocks: 3 },
      { kind: 'boss', stocks: 3 },
    ],
    stamps: [0, 50, 70],
  },
  endless: {
    startingStocks: 3,
    stockEvery: 10,
    budgetBase: 4,
    budgetPerWave: 2,
    maxBudget: 19,
    budgetGrowth: 1.4,
    groupEvery: 5,
    levelsPerTier: 4,
    delay: 1.25,
    activeLimit: 9,
    event: { extraActive: 1, damage: 1.08, minGroup: 6, maxGroup: 9, extraEnemies: 1, budgetBonus: 5 },
    tiers: [
      { wave: 1, active: 6, threat: 0, mix: 0, stagger: 0.3, scale: 1 },
      { wave: 4, active: 7, threat: 0.05, mix: 1, stagger: 0.2, scale: 1.09 },
      { wave: 11, active: 8, threat: 0.72, mix: 2, stagger: 0.08, scale: 1.18 },
    ],
    finalThreatWave: 23,
    finalThreat: 2.7,
    lateThreatPerWave: 0.20,
    walkOffLaunch: {
      stages: ['cavern', 'ghostship'] as readonly string[],
      throughWave: 8, bonus: 0.65, cavernBonus: 0.32, lateFromWave: 11, lateBonusPerWave: 0.10, maxLateBonus: 0.85,
    },
    walkOffSplitWave: 23,
    platformLaunch: { stages: ['finale', 'icekingdom'] as readonly string[], fromWave: 15, throughWave: 19, bonus: 0.46 },
    weightPerThreat: 0.11,
    launchPerThreat: 0.7,
    speedPerThreat: 0.2,
    maxSpeedScale: 1.35,
    recoveryPerThreat: 0.44,
    minRecoveryScale: 0.55,
    quietFrames: 15 * 60,
    longWave: { frames: 41 * 60, weightScale: 0.42, nearSpawnAfter: 28 * 60 },
    starterRoster: {
      fromWave: 6, threatPerWave: 0.40, maxThreat: 2.25, longWaveFrames: 28 * 60, nearSpawnAfter: 8 * 60,
      cavernWeightScale: 0.28,
      graveyardLaunch: { fromWave: 12, throughWave: 16, bonus: 0.72 },
    },
    compactRoster: { nearSpawnAfter: 11 * 60, cavernLaunch: { fromWave: 11, throughWave: 16, bonus: 0.46 } },
  },
  bossRush: { startingStocks: 3, stockPerBoss: 1, health: 0.75, finalHealth: 1.3 },
} as const;

export const RIVALS: Readonly<Record<string, string>> = {
  volt: 'kaze', kaze: 'volt', blaze: 'frost', frost: 'blaze', grim: 'nova', nova: 'grim',
  shade: 'ace', ace: 'shade', titan: 'rex', rex: 'titan', comet: 'volt',
};

export const RIVAL_FALLBACK = ['volt', 'kaze', 'grim', 'ace', 'comet', 'blaze', 'nova', 'rex', 'frost', 'shade', 'titan'];

interface WildFight {
  id: string;
  name: string;
  description: string;
  opensAfter: number;
  stageId: string;
  rules: MatchRules;
  stocks: number;
  mode: 'ffa' | 'teams' | 'campaign' | 'coop';
  cpu: readonly number[];
  boss?: BossId;
  generatedWaves?: number;
  enemyLevel?: number;
  starterWeapons?: boolean;
  bossWarmup?: boolean;
}

export const WILD_FIGHTS = [
  { id: 'moonJump', name: 'Moon Jump', description: 'Jump higher in a rooftop fight.', opensAfter: 0,
    stageId: 'rooftop', rules: { gravityScale: 0.6 }, stocks: 2, mode: 'ffa', cpu: [5] },
  { id: 'smashHour', name: 'Smash Hour', description: 'All four start at 120% damage. Hits send you farther.', opensAfter: 0,
    stageId: 'cavern', rules: { startDamage: 120 }, stocks: 2, mode: 'ffa', cpu: [3, 3, 3] },
  { id: 'crateStorm', name: 'Crate Storm', description: 'A crate falls every two seconds.', opensAfter: 3,
    stageId: 'rooftop', rules: { crateInterval: 2 }, stocks: 2, mode: 'ffa', cpu: [3, 3, 3] },
  { id: 'threeOnOne', name: 'Three on One', description: 'Take on three fighters with an extra life.', opensAfter: 3,
    stageId: 'cavern', rules: { startingStocks: [2, 1, 1, 1] }, stocks: 1, mode: 'teams', cpu: [2, 2, 2], starterWeapons: true },
  { id: 'beatTheClock', name: 'Beat the Clock', description: 'Beat the Skeleton King in 45 seconds.', opensAfter: 6,
    stageId: 'graveyard', rules: { bossHealthScale: 0.6, timeLimitFrames: 60 * 45 },
    stocks: 3, mode: 'campaign', cpu: [], boss: 'skeletonKing' },
  // Opens with its pair, one level before crates start to drop Rage Mode: a first taste of it.
  { id: 'rageRoom', name: 'Rage Room', description: 'Both fighters hit twice as hard all fight.', opensAfter: 6,
    stageId: 'ghostship', rules: { powerup: 'rageMode' }, stocks: 2, mode: 'ffa', cpu: [5] },
  { id: 'heavyBoots', name: 'Heavy Boots', description: 'Everyone falls faster.', opensAfter: 9,
    stageId: 'peak', rules: { gravityScale: 1.2 }, stocks: 2, mode: 'ffa', cpu: [3, 3, 3] },
  { id: 'ghostHunt', name: 'Ghost Hunt', description: 'Team up against a stronger Giant Ghost.', opensAfter: 9,
    stageId: 'peak', rules: { bossHealthScale: 1.25 }, stocks: 1, mode: 'coop', cpu: [1], boss: 'giantGhost', bossWarmup: true },
  { id: 'hammerTime', name: 'Hammer Time', description: 'Everyone swings a giant hammer.', opensAfter: 12,
    stageId: 'finale', rules: { powerup: 'giantHammer' }, stocks: 2, mode: 'teams', cpu: [3, 6, 6] },
  { id: 'moonWaves', name: 'Moon Waves', description: 'Jump higher. Beat six waves.', opensAfter: 12,
    stageId: 'finale', rules: { gravityScale: 0.6 }, stocks: 1, mode: 'campaign', cpu: [], generatedWaves: 6, enemyLevel: 3 },
  { id: 'freezeTag', name: 'Freeze Tag', description: 'All four fighters have a freeze ray.', opensAfter: 15,
    stageId: 'icekingdom', rules: { powerup: 'freezeRay' }, stocks: 2, mode: 'ffa', cpu: [3, 3, 3] },
  { id: 'eagleStorm', name: 'Eagle Storm', description: 'Team up to beat a stronger Giant Eagle. Crates drop every three seconds.',
    opensAfter: 15, stageId: 'finale', rules: { bossHealthScale: 1.4, crateInterval: 3 },
    stocks: 2, mode: 'coop', cpu: [3], boss: 'giantEagle' },
] as const satisfies readonly WildFight[];

export type WildId = typeof WILD_FIGHTS[number]['id'];
