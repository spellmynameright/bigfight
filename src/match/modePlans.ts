import { createSimRngSet, type SimRng } from '../core/rng';
import { CHARACTERS } from '../data/characters';
import { LEVELS, stageUnlockLevel } from '../data/levels';
import { MODES, MODE_TUNING, RIVALS, RIVAL_FALLBACK, rushCourse, WILD_FIGHTS, type WildId } from '../data/modes';
import { POWERUPS } from '../data/powerups';
import { STAGES } from '../data/stages';
import type { BossId, LevelDef } from '../data/types';
import { WEAPONS } from '../data/weapons';
import { ALL_POWERUP_IDS, assertMatchConfig, type MatchConfig, type PlayerSetup } from './MatchConfig';
import { generateWave, waveEnemyPool, type WaveEnemy } from './waves';

export interface ModeAccess {
  unlockedFighterIds: readonly string[];
  ownedWeaponIds: readonly string[];
  unlockedStageIds: readonly string[];
  highestLevelBeaten: number;
  bossesBeaten: readonly BossId[];
}

export type Loadout = Pick<PlayerSetup, 'characterId' | 'weaponId' | 'skin'>;

export interface ModeRequest extends Loadout {
  access: ModeAccess;
  seed: number;
}

export interface QuickRequest extends ModeRequest {
  stageId: string;
  stocks: number;
  crates: boolean;
  opponents: readonly number[];
  /** For teams, choose whether to name a partner or use one of three CPU picks. */
  teams?: { partner: number } | { partnerIndex: 0 | 1 | 2 };
}

export interface RoadRequest extends ModeRequest {
  difficulty: keyof typeof MODE_TUNING.road.skill;
}

export interface EndlessRequest extends ModeRequest {
  stageId: string;
}

export interface WildRequest extends ModeRequest {
  wildId: WildId;
}

const tuning = MODE_TUNING;

function checked(config: MatchConfig): MatchConfig {
  assertMatchConfig(config);
  return config;
}

function setup(slot: number, teamId: number, loadout: Loadout, cpuLevel?: number): PlayerSetup {
  return { ...loadout, slot: slot as PlayerSetup['slot'], teamId, nickname: '', sidekickId: null, cpuLevel };
}

function catalog(request: ModeRequest) {
  const { access } = request;
  const fighters = CHARACTERS.map(({ id }) => id).filter((id) => access.unlockedFighterIds.includes(id));
  const weapons = WEAPONS.map(({ id }) => id).filter((id) => access.ownedWeaponIds.includes(id));
  const stages = STAGES.filter((stage) =>
    access.unlockedStageIds.includes(stage.id) && stageUnlockLevel(stage) <= access.highestLevelBeaten).map(({ id }) => id);
  if (!fighters.includes(request.characterId) || !weapons.includes(request.weaponId)
    || stages.length === 0 || !Number.isSafeInteger(request.seed) || request.seed < 0
    || !Number.isInteger(access.highestLevelBeaten) || access.highestLevelBeaten < 0
    || access.highestLevelBeaten > LEVELS.length) throw new Error('Choose an unlocked fighter, weapon and stage');
  const powerupIds = POWERUPS.filter(({ unlockAfterLevel }) => unlockAfterLevel <= access.highestLevelBeaten)
    .map(({ id }) => id);
  return { fighters, weapons, stages, powerupIds };
}

function local(request: ModeRequest): PlayerSetup {
  const { characterId, weaponId, skin } = request;
  return setup(0, 1, { characterId, weaponId, skin });
}

function pick<T>(rng: SimRng, entries: readonly T[]): T {
  return entries[rng.nextInt(entries.length)]!;
}

function cpuLoadout(
  rng: SimRng, list: ReturnType<typeof catalog>, exclude: readonly string[] = [], previous: readonly string[] = [],
): Loadout {
  const fresh = list.fighters.filter((id) => !previous.includes(id));
  const allowed = fresh.length ? fresh : list.fighters;
  const available = allowed.filter((id) => !exclude.includes(id));
  return { characterId: pick(rng, available.length ? available : allowed), weaponId: pick(rng, list.weapons) };
}

export function planQuick(request: QuickRequest): MatchConfig {
  const list = catalog(request);
  const { opponents, teams } = request;
  if (!list.stages.includes(request.stageId) || opponents.length < 1 || opponents.length > 3
    || (teams && ('partner' in teams ? opponents.length !== 2
      : opponents.length !== 3 || ![0, 1, 2].includes(teams.partnerIndex)))) {
    throw new Error('Choose a stage and the right number of fighters');
  }
  const rng = createSimRngSet(request.seed).reserve;
  const players = [local(request)];
  const levels = teams && 'partner' in teams ? [teams.partner, ...opponents] : opponents;
  const partnerIndex = teams && 'partnerIndex' in teams ? teams.partnerIndex : 0;
  for (const [index, level] of levels.entries()) {
    const teamId = teams ? (index === partnerIndex ? 1 : 2) : index + 2;
    players.push(setup(index + 1, teamId, cpuLoadout(rng, list, players.map(({ characterId }) => characterId)), level));
  }
  return checked({
    mode: teams ? 'teams' : 'ffa', players, stageId: request.stageId, stocks: request.stocks,
    crates: request.crates, powerupIds: [...ALL_POWERUP_IDS], seed: request.seed, rules: { timeLimitFrames: tuning.versusLimit },
  });
}

export interface RoadState {
  leg: number;
  attempt: number;
  skillX10: number;
  previousOpponents: readonly string[];
}

export function beginRoad(request: RoadRequest): RoadState {
  const skillX10 = tuning.road.skill[request.difficulty];
  if (!skillX10 || request.access.highestLevelBeaten < MODES.road.opensAfter) throw new Error('Road is locked');
  return { leg: 1, attempt: 0, skillX10, previousOpponents: [] };
}

export function advanceRoad(
  state: RoadState, won: boolean, stocksLost: number, opponents: readonly string[],
): RoadState {
  const skill = tuning.road.skills;
  const change = won ? (stocksLost === 0 ? skill.cleanWin : skill.win) : skill.loss;
  return {
    leg: state.leg + Number(won),
    attempt: won ? 0 : state.attempt + 1,
    skillX10: Math.min(skill.max, Math.max(skill.min, state.skillX10 + change)),
    previousOpponents: won ? [...opponents] : state.previousOpponents,
  };
}

function bossLevels(access: ModeAccess): (LevelDef & { bossId: BossId })[] {
  return LEVELS.filter((level): level is LevelDef & { bossId: BossId } =>
    level.bossId !== undefined && level.id <= access.highestLevelBeaten && access.bossesBeaten.includes(level.bossId));
}

function codeLevel(
  level: Omit<LevelDef, 'id' | 'parSeconds' | 'unlocks'> & { endlessEnemies?: readonly WaveEnemy[] },
) {
  return { ...level, id: 0, parSeconds: 0 };
}

function bossLeg({ name, stageId, bossId, goldReward }: LevelDef & { bossId: BossId }) {
  return codeLevel({ name, stageId, bossId, goldReward, waves: [] });
}

export function planRoadLeg(request: RoadRequest, state: RoadState): MatchConfig {
  const list = catalog(request);
  const legSeed = (request.seed ^ Math.imul(state.leg, 0x9e3779b9)) >>> 0;
  const seed = (legSeed ^ Math.imul(state.attempt, 0x85ebca6b)) >>> 0;
  const rng = createSimRngSet(legSeed).reserve;
  const players = [local(request)];
  const leg = tuning.road.legs[state.leg - 1];
  if (!leg) throw new Error('All road fights are complete');
  const { kind, stocks } = leg;
  const common = { players, stocks, crates: true, powerupIds: list.powerupIds, seed };
  const bosses = bossLevels(request.access);
  const boss = bosses[bosses.length - 1];
  if (kind === 'boss' && boss) {
    const bossHealthScale = tuning.road.bossHealthBase + tuning.road.bossHealthPerSkill * state.skillX10 / 10;
    return checked({ ...common, mode: 'campaign', levelId: 0, level: bossLeg(boss), rules: { bossHealthScale } });
  }

  const stageId = pick(rng, list.stages);
  const rivals = RIVAL_FALLBACK.filter((id) => id !== request.characterId && list.fighters.includes(id));
  const rival = RIVALS[request.characterId];
  const preferredRival = rival && list.fighters.includes(rival) ? rival : rivals[0];
  const teams = kind === 'team';
  const rivalsCount = kind === 'ffa' || teams ? 2 : 1;
  const skill = state.skillX10 + (kind === 'boss' ? tuning.road.skills.finalCpuBonus : 0);
  const cpu = Math.min(9, Math.round(skill / 10));
  if (teams) players.push(setup(1, 1, cpuLoadout(rng, list, [request.characterId]), cpu));
  for (let index = 0; index < rivalsCount; index += 1) {
    const chosen = players.slice(1).map(({ characterId }) => characterId);
    // Save the final rival for its duel when the roster has another choice.
    const reservedRival = kind === 'team' && preferredRival && list.fighters.some((id) =>
      id !== preferredRival && ![...state.previousOpponents, ...chosen].includes(id)) ? [preferredRival] : [];
    const opponent = kind === 'rival' && preferredRival
      ? { characterId: preferredRival, weaponId: pick(rng, list.weapons) }
      : cpuLoadout(rng, list, [...chosen, ...reservedRival], state.previousOpponents);
    players.push(setup(players.length, teams ? 2 : index + 2, opponent, cpu));
  }
  return checked({ ...common, mode: teams ? 'teams' : 'ffa', stageId, rules: { timeLimitFrames: tuning.versusLimit } });
}

export function planEndless(request: EndlessRequest): MatchConfig {
  const list = catalog(request);
  if (request.access.highestLevelBeaten < MODES.endless.opensAfter || !list.stages.includes(request.stageId)) {
    throw new Error('Endless waves are locked on this stage');
  }
  return checked({
    mode: 'campaign', players: [local(request)], stocks: tuning.endless.startingStocks,
    crates: true, powerupIds: list.powerupIds, seed: request.seed, levelId: 0,
    level: codeLevel({ name: MODES.endless.name, stageId: request.stageId, goldReward: 0, waves: [],
      endlessEnemies: waveEnemyPool(request.access.highestLevelBeaten) }),
    rules: { endless: true },
  });
}

export interface BossRushState {
  bossesBeaten: number;
  frames: number;
  stocks: number;
  ended: boolean;
}

export function beginBossRush(): BossRushState {
  return { bossesBeaten: 0, frames: 0, stocks: tuning.bossRush.startingStocks, ended: false };
}

export function bossRushLegs(request: ModeRequest) {
  const { highestLevelBeaten, bossesBeaten } = request.access;
  const course = rushCourse(highestLevelBeaten);
  if (highestLevelBeaten < MODES.bossRush.opensAfter || course.some(({ bossId }) => !bossesBeaten.includes(bossId))) {
    throw new Error('Boss rush is locked');
  }
  return course;
}

export function planBossRushLeg(request: ModeRequest, state: BossRushState): MatchConfig {
  const list = catalog(request);
  const course = bossRushLegs(request);
  const level = course[state.bossesBeaten];
  if (!level || state.ended) throw new Error('Boss rush is over');
  return checked({
    mode: 'campaign', players: [local(request)], levelId: 0, level: bossLeg(level),
    stocks: state.stocks, crates: true, powerupIds: list.powerupIds,
    seed: (request.seed ^ Math.imul(state.bossesBeaten + 1, 0x9e3779b9)) >>> 0,
    rules: { bossHealthScale: course[state.bossesBeaten - 1]?.bossId === level.bossId
      ? tuning.bossRush.finalHealth : tuning.bossRush.health },
  });
}

export function advanceBossRush(
  state: BossRushState, won: boolean, stocksLeft: number, frames: number, total: number,
): BossRushState {
  const bossesBeaten = state.bossesBeaten + Number(won);
  return {
    bossesBeaten, frames: state.frames + frames,
    stocks: Math.min(tuning.maxStocks, stocksLeft + (won ? tuning.bossRush.stockPerBoss : 0)),
    ended: !won || bossesBeaten === total,
  };
}

/** The campaign clear that opens a wild fight. The mode table is the whole gate. */
export function wildUnlockLevel(fight: typeof WILD_FIGHTS[number]): number {
  return fight.opensAfter;
}

export function planWild(request: WildRequest): MatchConfig {
  const list = catalog(request);
  const fight = WILD_FIGHTS.find(({ id }) => id === request.wildId);
  if (!fight || request.access.highestLevelBeaten < wildUnlockLevel(fight)
    || !list.stages.includes(fight.stageId)
    || ('boss' in fight && !request.access.bossesBeaten.includes(fight.boss))) throw new Error('Wild fight is locked');
  const rng = createSimRngSet(request.seed).reserve;
  const players = [local(request)];
  const starterWeapons = WEAPONS.filter(({ starter, id }) => starter && list.weapons.includes(id)).map(({ id }) => id);
  const cpuList = 'starterWeapons' in fight && starterWeapons.length ? { ...list, weapons: starterWeapons } : list;
  for (const [index, cpu] of fight.cpu.entries()) {
    const teamId = fight.mode === 'ffa' ? index + 2 : fight.mode === 'coop'
      || (fight.id === 'hammerTime' && index === 0) ? 1 : 2;
    players.push(setup(index + 1, teamId, cpuLoadout(rng, cpuList, players.map(({ characterId }) => characterId)), cpu));
  }
  const common = { mode: fight.mode, players, stocks: fight.stocks, seed: request.seed, powerupIds: list.powerupIds,
    crates: 'crateInterval' in fight.rules };
  if (fight.mode === 'ffa' || fight.mode === 'teams') {
    return checked({ ...common, stageId: fight.stageId, rules: { ...fight.rules, timeLimitFrames: tuning.versusLimit } });
  }
  const generated = 'generatedWaves' in fight ? Array.from({ length: fight.generatedWaves }, (_, index) =>
    generateWave(request.seed, index + 1, waveEnemyPool(Math.min(fight.enemyLevel, request.access.highestLevelBeaten)))) : [];
  const boss = 'boss' in fight ? fight.boss : undefined;
  const waves = 'bossWarmup' in fight ? LEVELS.find(({ bossId }) => bossId === boss)?.waves ?? [] : generated;
  return checked({
    ...common, levelId: 0,
    level: codeLevel({ name: fight.name, stageId: fight.stageId, waves, bossId: boss, goldReward: 0 }),
    rules: { ...fight.rules },
  });
}
