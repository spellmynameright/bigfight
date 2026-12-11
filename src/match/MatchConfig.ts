import { ENEMIES, BOSSES } from '../data/enemies';
import { isValidSkinForCharacter } from '../data/skins';
import { LAUNCHPAD, LESSON_YARD, STAGES } from '../data/stages';
import type { WaveEnemy } from './waves';
import type { LevelDef, PowerupId } from '../data/types';

/**
 * Everything a match needs to construct itself identically on every peer.
 * Built locally for solo/campaign; delivered via the server's `matchStart`
 * for online play (seed, players, settings). Hand the SAME config + the same
 * per-frame inputs to any device and the sim plays out bit-identically.
 */

export type MatchModeId = 'campaign' | 'coop' | 'ffa' | 'teams';

export interface PlayerSetup {
  /** Stable identity: slot drives color, spawn point, HUD order. */
  slot: 0 | 1 | 2 | 3;
  characterId: string;
  weaponId: string;
  /** Campaign/co-op only; versus v1 has no sidekicks. */
  sidekickId: string | null;
  /** Combat gate: FFA unique per slot (1-4); teams share (1/2); PvE all 1. */
  teamId: number;
  nickname: string;
  cpuLevel?: number;
  skin?: string;
}

export interface MatchRules {
  launch?: boolean;
  lesson?: boolean;
  /** Damage at the start of each match fighter stock. */
  startDamage?: number;
  /** Optional stock handicap in slot order. */
  startingStocks?: readonly number[];
  /** Multiplies fighter gravity, including mobs and bosses. */
  gravityScale?: number;
  /** Seconds between crate drops when crates and eligible items are enabled. */
  crateInterval?: number;
  /** Permanent rage, hammer or freeze ray for each match fighter. */
  powerup?: PowerupId;
  /** Multiplies the boss defeat threshold. */
  bossHealthScale?: number;
  /** Replace scripted waves with an unbounded seeded sequence. */
  endless?: boolean;
  /** Frames of combat after the countdown. */
  timeLimitFrames?: number;
}

export interface MatchConfig {
  mode: MatchModeId;
  players: PlayerSetup[];
  /** Versus: explicit stage. Campaign/co-op: derived from levelId. */
  stageId?: string;
  levelId?: number;
  level?: LevelDef & { endlessEnemies?: readonly WaveEnemy[] };
  rules?: MatchRules;
  /** Stocks per player (versus + co-op). */
  stocks: number;
  /** Versus item crates (Smash items vibe) — host-toggleable later. */
  crates: boolean;
  /**
   * Crate contents — must be identical on every peer (NEVER derived from a
   * device's own save mid-match). Versus: all five. Co-op: host's unlocks.
   */
  powerupIds: PowerupId[];
  /** Sim RNG seed (host/server picks for online matches). */
  seed: number;
}

export const ALL_POWERUP_IDS: readonly PowerupId[] = [
  'healOrb',
  'shieldBubble',
  'rageMode',
  'giantHammer',
  'freezeRay',
];

export function isVersus(mode: MatchModeId): boolean {
  return mode === 'ffa' || mode === 'teams';
}

/** Fail early on malformed room/server data instead of silently desyncing. */
export function assertMatchConfig(config: MatchConfig): void {
  if (config.players.length < 1 || config.players.length > 4) {
    throw new Error(`MatchConfig requires 1-4 players (got ${config.players.length})`);
  }
  if (!Number.isInteger(config.stocks) || config.stocks < 1 || config.stocks > 5) {
    throw new Error(`MatchConfig stocks must be an integer from 1-5 (got ${config.stocks})`);
  }
  if (!Number.isInteger(config.seed) || config.seed < -1) {
    throw new Error(`MatchConfig seed must be a non-negative integer (-1 is solo auto-seed)`);
  }
  for (let i = 0; i < config.players.length; i += 1) {
    const player = config.players[i]!;
    assertRange('cpuLevel', player.cpuLevel, 1, 9, true);
    if (player.skin !== undefined && typeof player.skin !== 'string') throw new Error('Invalid fighter skin');
    if (player.slot !== i) {
      throw new Error(`MatchConfig players must be in contiguous slot order (index ${i}, slot ${player.slot})`);
    }
    if (!player.characterId || !player.weaponId || !Number.isInteger(player.teamId)) {
      throw new Error(`MatchConfig slot ${i} is missing a character, weapon, or integer team`);
    }
  }
  const { level, rules } = config;
  if (level !== undefined) {
    if (!level || config.levelId !== 0 || level.id !== 0 || isVersus(config.mode)
      || (level.stageId !== LAUNCHPAD.id && level.stageId !== LESSON_YARD.id && !STAGES.some((stage) => stage.id === level.stageId))
      || typeof level.name !== 'string' || !Number.isSafeInteger(level.goldReward) || level.goldReward < 0
      || (level.bossId !== undefined && !BOSSES.some((boss) => boss.id === level.bossId))
      || !Array.isArray(level.waves) || level.waves.some((wave) => !wave || !Number.isFinite(wave.delay)
        || wave.delay < 0 || !Array.isArray(wave.enemies) || wave.enemies.some((entry) =>
          !entry || !Number.isSafeInteger(entry.count) || entry.count < 1
          || !ENEMIES.some((enemy) => enemy.id === entry.enemyId)))) {
      throw new Error('Invalid custom level');
    }
  }
  if (rules !== undefined) {
    if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw new Error('Invalid match rules');
    assertRange('startDamage', rules.startDamage, 0, Number.MAX_SAFE_INTEGER);
    if (rules.startingStocks !== undefined) {
      if (!Array.isArray(rules.startingStocks) || rules.startingStocks.length !== config.players.length) {
        throw new Error('Starting stocks must cover every slot');
      }
      for (const value of rules.startingStocks) {
        if (value === undefined) throw new Error('Missing starting stocks for slot');
        assertRange('startingStocks', value, 1, 5, true);
      }
    }
    assertRange('gravityScale', rules.gravityScale, 0.6, 1.2);
    assertRange('crateInterval', rules.crateInterval, Number.EPSILON, Number.MAX_SAFE_INTEGER);
    assertRange('bossHealthScale', rules.bossHealthScale, 0.5, 1.5);
    assertRange('timeLimitFrames', rules.timeLimitFrames, 1, 0x7fffffff, true);
    if (rules.powerup !== undefined && !['rageMode', 'giantHammer', 'freezeRay'].includes(rules.powerup)) {
      throw new Error('Invalid permanent powerup');
    }
    if (rules.endless !== undefined && (typeof rules.endless !== 'boolean'
      || (rules.endless && (!level || level.bossId)))) throw new Error('Invalid endless rules');
    if (rules.launch !== undefined && typeof rules.launch !== 'boolean') throw new Error('Invalid launch rules');
    if (rules.lesson !== undefined && typeof rules.lesson !== 'boolean') throw new Error('Invalid lesson rules');
    if (rules.launch || rules.lesson) {
      const practiceRule = rules.launch ? 'launch' : 'lesson';
      if (Object.keys(rules).some((key) => key !== practiceRule)
        || config.mode !== 'campaign' || config.players.length !== 1
        || config.players[0]!.teamId === 0 || config.players[0]!.sidekickId !== null || config.crates
        || config.stageId !== undefined || !level || level.bossId || level.waves.length || level.goldReward !== 0
        || level.stageId !== (rules.launch ? LAUNCHPAD.id : LESSON_YARD.id)) {
        throw new Error('Practice needs one fighter, a bag, and a safe stage');
      }
    }
    const pool = level?.endlessEnemies;
    if (pool !== undefined && (!Array.isArray(pool) || !pool.some((entry) => entry?.cost === 1)
      || new Set(pool.map((entry) => entry?.enemyId)).size !== pool.length || pool.some((entry) => !entry
        || !Number.isInteger(entry.cost) || entry.cost < 1 || entry.cost > 4
        || !ENEMIES.some((enemy) => enemy.id === entry.enemyId)))) throw new Error('Invalid endless enemy pool');
  }
  if ((config.stageId === LESSON_YARD.id || level?.stageId === LESSON_YARD.id) && !rules?.lesson) {
    throw new Error('Lesson Roof requires local lesson rules');
  }
  if ((config.stageId === LAUNCHPAD.id || level?.stageId === LAUNCHPAD.id) && !rules?.launch) {
    throw new Error('Launch Field requires local launch rules');
  }
  if (isVersus(config.mode) && !config.stageId) {
    throw new Error(`MatchConfig ${config.mode} mode requires a stageId`);
  }
  if (!isVersus(config.mode) && config.levelId === undefined) {
    throw new Error(`MatchConfig ${config.mode} mode requires a levelId`);
  }
}

function assertRange(name: string, value: number | undefined, min: number, max: number, integer = false): void {
  if (value !== undefined && (!Number.isFinite(value) || value < min || value > max
    || (integer && !Number.isInteger(value)))) throw new Error(`Invalid match setting: ${name}`);
}

export function assertOnlineConfig(config: MatchConfig): void {
  if (config.rules !== undefined || config.level !== undefined || config.stageId === LAUNCHPAD.id || config.stageId === LESSON_YARD.id
    || config.players.some(({ cpuLevel, characterId, skin }) =>
      cpuLevel !== undefined || (skin !== undefined && !isValidSkinForCharacter(characterId, skin)))) {
    throw new Error('Online matches cannot use local match settings');
  }
}
