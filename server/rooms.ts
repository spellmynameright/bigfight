import { isDanceId, type DanceId } from '../shared/dances';
import {
  LOOT_PARTS,
  MATCH_START_LEAD_MS,
  MAX_PLAYERS,
  type MatchLaunch,
  type MatchResultSummary,
  type RoomPlayer,
  type RoomSettings,
  type RoomState,
  type RoomSummary,
  type RoomVisibility,
  type Team,
} from '../shared/protocol';
import { choiceOpenForProgress, partyProgress, roomChoiceOpen, roomLevelOpen, roomProgress, roomStageGate } from '../shared/campaign';
import { levelById } from '../src/data/levels';

const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const DEFAULT_SETTINGS: RoomSettings = {
  mode: 'ffa',
  stocks: 3,
  stageId: 'rooftop',
  levelId: 1,
};

export type RoomErrorCode =
  | 'notFound'
  | 'full'
  | 'inProgress'
  | 'releaseMismatch'
  | 'alreadyInRoom'
  | 'notHost'
  | 'notReady'
  | 'invalidResult'
  | 'invalidPhase'
  | 'characterTaken';

export class RoomError extends Error {
  constructor(readonly code: RoomErrorCode) {
    super(code);
  }
}

interface RoomRecord extends RoomState {
  createdAt: number;
  updatedAt: number;
  joinOrder: string[];
  launch?: MatchLaunch;
}

export interface RoomDirectoryOptions {
  now?: () => number;
  createId?: () => string;
  createCode?: () => string;
  createSeed?: () => number;
}

export class RoomDirectory {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly roomIdByCode = new Map<string, string>();
  private readonly roomIdByPlayer = new Map<string, string>();
  private readonly now: () => number;
  private readonly createId: () => string;
  private readonly createCode: () => string;
  private readonly createSeed: () => number;

  constructor(options: RoomDirectoryOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.createCode = options.createCode ?? (() => randomCode());
    this.createSeed = options.createSeed ?? (() => crypto.getRandomValues(new Uint32Array(1))[0]! >>> 0);
  }

  create(input: {
    playerId: string;
    releaseId: string;
    nickname: string;
    visibility: RoomVisibility;
    name?: string;
  }): RoomState {
    this.assertPlayerFree(input.playerId);
    const id = this.uniqueId();
    const code = this.uniqueCode();
    const nickname = cleanNickname(input.nickname, 'PLAYER 1');
    const now = this.now();
    const player = createPlayer(input.playerId, nickname, 0);
    const room: RoomRecord = {
      id,
      code,
      name: cleanRoomName(input.name, `${nickname}'S GAME`),
      visibility: input.visibility === 'private' ? 'private' : 'public',
      releaseId: input.releaseId,
      hostId: input.playerId,
      phase: 'lobby',
      settings: { ...DEFAULT_SETTINGS },
      players: [player],
      countdownEndsAt: null,
      matchId: null,
      pauseStartedAt: null,
      pausedBy: null,
      result: null,
      createdAt: now,
      updatedAt: now,
      joinOrder: [input.playerId],
    };
    this.rooms.set(id, room);
    this.roomIdByCode.set(code, id);
    this.roomIdByPlayer.set(input.playerId, id);
    return snapshot(room);
  }

  join(input: {
    playerId: string;
    releaseId: string;
    nickname: string;
    levelsBeaten?: number;
    roomId?: string;
    code?: string;
  }): RoomState {
    this.assertPlayerFree(input.playerId);
    const room = this.find(input.roomId, input.code);
    if (!room) throw new RoomError('notFound');
    if (room.releaseId !== input.releaseId) throw new RoomError('releaseMismatch');
    if (room.phase !== 'lobby') throw new RoomError('inProgress');
    if (room.players.length >= MAX_PLAYERS) throw new RoomError('full');
    const slot = lowestFreeSlot(room.players);
    if (slot < 0) throw new RoomError('full');
    const player = createPlayer(input.playerId, cleanNickname(input.nickname, `PLAYER ${slot + 1}`), slot);
    player.levelsBeaten = roomProgress(input.levelsBeaten);
    room.players.push(player);
    resetLockedChoices(room);
    room.joinOrder.push(input.playerId);
    this.roomIdByPlayer.set(input.playerId, room.id);
    this.touch(room);
    return snapshot(room);
  }

  listPublic(releaseId?: string): RoomSummary[] {
    const summaries: { room: RoomRecord; summary: RoomSummary }[] = [];
    for (const room of this.rooms.values()) {
      if (room.visibility !== 'public' || room.phase !== 'lobby') continue;
      if (releaseId && room.releaseId !== releaseId) continue;
      const host = room.players.find((player) => player.playerId === room.hostId);
      summaries.push({
        room,
        summary: {
          id: room.id,
          name: room.name,
          hostNickname: host?.nickname ?? 'PLAYER',
          mode: room.settings.mode,
          playerCount: room.players.filter((player) => player.connected).length,
          maxPlayers: MAX_PLAYERS,
          stageId: room.settings.mode === 'coop' ? levelById(room.settings.levelId).stageId : room.settings.stageId,
          releaseId: room.releaseId,
        },
      });
    }
    summaries.sort((a, b) => b.room.updatedAt - a.room.updatedAt || a.room.id.localeCompare(b.room.id));
    return summaries.map((entry) => entry.summary);
  }

  roomForPlayer(playerId: string): RoomState | null {
    const roomId = this.roomIdByPlayer.get(playerId);
    const room = roomId ? this.rooms.get(roomId) : undefined;
    return room ? snapshot(room) : null;
  }

  get(roomId: string): RoomState | null {
    const room = this.rooms.get(roomId);
    return room ? snapshot(room) : null;
  }

  setPlayer(playerId: string, patch: {
    levelsBeaten?: number;
    matchId?: string;
    nickname?: string;
    characterId?: string | null;
    weaponId?: string;
    skin?: string;
    team?: Team;
    claimed?: boolean;
    ready?: boolean;
    dance?: boolean;
    danceId?: DanceId;
  }): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    const player = requirePlayer(room, playerId);
    if (patch.matchId !== undefined) {
      // A restore can race the last countdown tick. Only the affected player
      // can reject this launch. Never turn it into a forfeit or a paid result.
      if ((room.phase !== 'match' && room.phase !== 'paused') || patch.matchId !== room.matchId
        || patch.levelsBeaten === undefined || roomProgress(patch.levelsBeaten) !== patch.levelsBeaten
        || choiceOpenForProgress(room.settings, patch.levelsBeaten)) throw new RoomError('invalidPhase');
      player.levelsBeaten = patch.levelsBeaten;
      resetLockedChoices(room);
      return this.reopenLobby(room);
    }
    if (room.phase !== 'lobby' && room.phase !== 'countdown') throw new RoomError('invalidPhase');
    const nextCharacterId = patch.characterId !== undefined ? cleanId(patch.characterId) : player.characterId;
    // A CLAIMED fighter (its player advanced past the roster, or is locked
    // in) is exclusive — first come, first served. Browsing dupes are fine:
    // two players may highlight the same fighter until one claims it.
    if (
      nextCharacterId !== null
      && (patch.claimed === true || patch.ready === true || patch.characterId !== undefined)
      && room.players.some((other) => (
        other.playerId !== playerId
        && (other.claimed || other.ready)
        && other.characterId === nextCharacterId
      ))
    ) {
      throw new RoomError('characterTaken');
    }
    if (patch.levelsBeaten !== undefined) {
      player.levelsBeaten = roomProgress(patch.levelsBeaten);
      if (room.phase === 'countdown' && !roomChoiceOpen(room.settings, room.players)) this.cancelCountdownRecord(room);
      resetLockedChoices(room);
    }
    if (patch.nickname !== undefined) player.nickname = cleanNickname(patch.nickname, player.nickname);
    if (player.characterId !== nextCharacterId) delete player.skin;
    if (patch.characterId !== undefined) player.characterId = nextCharacterId;
    if (typeof patch.skin === 'string') {
      const skin = cleanId(patch.skin);
      if (skin && skin === patch.skin) player.skin = skin;
      else delete player.skin;
    }
    if (patch.weaponId !== undefined) player.weaponId = cleanId(patch.weaponId) ?? 'rustyPistol';
    if (patch.team === 'A' || patch.team === 'B' || patch.team === null) player.team = patch.team;
    if (patch.claimed !== undefined) player.claimed = patch.claimed && player.characterId !== null;
    if (patch.ready !== undefined) player.ready = patch.ready;
    if (player.ready) player.claimed = true; // locking in implies the claim
    if (isDanceId(patch.danceId)) player.danceId = patch.danceId;
    if (patch.dance === true) player.danceSeq += 1;
    if (room.phase === 'countdown' && (!player.ready || !player.characterId)) this.cancelCountdownRecord(room);
    this.touch(room);
    return snapshot(room);
  }

  setSettings(playerId: string, patch: Partial<RoomSettings>): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    this.assertHost(room, playerId);
    if (room.phase !== 'lobby') throw new RoomError('invalidPhase');
    if (patch.mode === 'ffa' || patch.mode === 'teams' || patch.mode === 'coop') room.settings.mode = patch.mode;
    if (patch.stocks !== undefined && [1, 2, 3, 4, 5].includes(patch.stocks)) room.settings.stocks = patch.stocks;
    const cleared = partyProgress(room.players);
    if (typeof patch.stageId === 'string') {
      const stageId = cleanId(patch.stageId);
      if (stageId && roomStageGate(stageId) <= cleared) room.settings.stageId = stageId;
    }
    if (patch.levelId !== undefined && roomLevelOpen(patch.levelId, cleared)) room.settings.levelId = patch.levelId;
    this.touch(room);
    return snapshot(room);
  }

  startCountdown(playerId: string, durationMs = 3_000): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    this.assertHost(room, playerId);
    if (room.phase !== 'lobby') throw new RoomError('invalidPhase');
    const connected = room.players.filter((player) => player.connected);
    if (connected.length < 2 || connected.length !== room.players.length
      || connected.some((player) => !player.ready || !player.characterId)) {
      throw new RoomError('notReady');
    }
    if (hasDuplicateFighters(connected) || !roomChoiceOpen(room.settings, connected)) throw new RoomError('notReady');
    room.phase = 'countdown';
    room.countdownEndsAt = this.now() + Math.max(1_000, durationMs);
    room.result = null;
    this.touch(room);
    return snapshot(room);
  }

  cancelCountdown(playerId: string): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    this.assertHost(room, playerId);
    if (room.phase !== 'countdown') throw new RoomError('invalidPhase');
    this.cancelCountdownRecord(room);
    this.touch(room);
    return snapshot(room);
  }

  beginMatch(roomId: string): MatchLaunch {
    const room = this.rooms.get(roomId);
    if (!room) throw new RoomError('notFound');
    if (room.phase !== 'countdown') throw new RoomError('invalidPhase');
    if (room.countdownEndsAt === null || this.now() < room.countdownEndsAt) throw new RoomError('invalidPhase');
    const connected = room.players.filter((player) => player.connected);
    if (connected.length < 2 || connected.some((player) => !player.ready || !player.characterId)) {
      this.cancelCountdownRecord(room);
      throw new RoomError('notReady');
    }
    if (hasDuplicateFighters(connected) || !roomChoiceOpen(room.settings, connected)) {
      this.cancelCountdownRecord(room);
      throw new RoomError('notReady');
    }
    const matchId = this.uniqueId();
    room.phase = 'match';
    room.matchId = matchId;
    room.countdownEndsAt = null;
    room.pauseStartedAt = null;
    room.pausedBy = null;
    this.touch(room);
    const launch: MatchLaunch = {
      matchId,
      seed: this.createSeed(),
      startAt: this.now() + MATCH_START_LEAD_MS,
      settings: { ...room.settings },
      players: room.players.map(copyPlayer),
    };
    room.launch = launch;
    return structuredClone(launch);
  }

  finishMatch(playerId: string, matchId: string, result: unknown): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    this.assertHost(room, playerId);
    if (room.phase !== 'match' || room.matchId !== matchId) throw new RoomError('invalidPhase');
    if (!validResult(result, room.settings, room.players.length)) throw new RoomError('invalidResult');
    this.finishMatchRecord(room, result);
    this.touch(room);
    return snapshot(room);
  }

  pauseMatch(playerId: string): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    if (room.phase !== 'match') throw new RoomError('invalidPhase');
    room.phase = 'paused';
    room.pauseStartedAt = this.now();
    room.pausedBy = playerId;
    this.touch(room);
    return snapshot(room);
  }

  resumeMatch(playerId: string): {
    room: RoomState;
    resumed: { pausedAt: number; resumedAt: number } | null;
  } {
    const room = this.requireRoomForPlayer(playerId);
    if (room.phase !== 'paused' || room.pausedBy !== playerId) throw new RoomError('invalidPhase');
    room.pausedBy = null;
    let resumed: { pausedAt: number; resumedAt: number } | null = null;
    if (room.players.every((player) => player.connected)) {
      const resumedAt = this.now();
      resumed = { pausedAt: room.pauseStartedAt!, resumedAt };
      room.phase = 'match';
      room.pauseStartedAt = null;
    }
    this.touch(room);
    return { room: snapshot(room), resumed };
  }

  forfeitMatch(playerId: string): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    if (room.phase !== 'match' && room.phase !== 'paused') throw new RoomError('invalidPhase');
    requirePlayer(room, playerId);
    this.finishMatchRecord(room, interruptedResult(room, playerId));
    this.touch(room);
    return snapshot(room);
  }

  returnToLobby(playerId: string): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    this.assertHost(room, playerId);
    if (room.phase !== 'results' && room.phase !== 'paused') throw new RoomError('invalidPhase');
    return this.reopenLobby(room);
  }

  private reopenLobby(room: RoomRecord): RoomState {
    room.phase = 'lobby';
    room.matchId = null;
    room.result = null;
    room.countdownEndsAt = null;
    room.pauseStartedAt = null;
    room.pausedBy = null;
    delete room.launch;
    for (const player of room.players) player.ready = false;
    compactSlots(room.players);
    this.touch(room);
    return snapshot(room);
  }

  setConnected(playerId: string, connected: boolean): RoomState {
    const room = this.requireRoomForPlayer(playerId);
    const player = requirePlayer(room, playerId);
    player.connected = connected;
    if (!connected && room.phase === 'countdown') this.cancelCountdownRecord(room);
    else if (!connected && room.phase === 'match') {
      room.phase = 'paused';
      room.pauseStartedAt = this.now();
      room.pausedBy = null;
    }
    else if (
      connected
      && room.phase === 'paused'
      && room.pausedBy === null
      && room.players.every((candidate) => candidate.connected)
    ) {
      room.phase = 'match';
      room.pauseStartedAt = null;
    }
    this.touch(room);
    return snapshot(room);
  }

  removePlayer(playerId: string): RoomState | null {
    const room = this.requireRoomForPlayer(playerId);
    if ((room.phase === 'match' || room.phase === 'paused') && room.players.length > 1) {
      this.finishMatchRecord(room, interruptedResult(room, playerId));
    }
    room.players = room.players.filter((player) => player.playerId !== playerId);
    room.joinOrder = room.joinOrder.filter((id) => id !== playerId);
    this.roomIdByPlayer.delete(playerId);
    if (room.players.length === 0) {
      this.deleteRoom(room);
      return null;
    }
    if (room.hostId === playerId) room.hostId = room.joinOrder[0] ?? room.players[0]!.playerId;
    if (room.phase === 'countdown') this.cancelCountdownRecord(room);
    if (room.phase === 'lobby' || room.phase === 'results') compactSlots(room.players);
    this.touch(room);
    return snapshot(room);
  }

  private find(roomId?: string, code?: string): RoomRecord | null {
    if (roomId) return this.rooms.get(roomId) ?? null;
    const id = code ? this.roomIdByCode.get(code.trim().toUpperCase()) : undefined;
    return id ? this.rooms.get(id) ?? null : null;
  }

  private requireRoomForPlayer(playerId: string): RoomRecord {
    const roomId = this.roomIdByPlayer.get(playerId);
    const room = roomId ? this.rooms.get(roomId) : undefined;
    if (!room) throw new RoomError('notFound');
    return room;
  }

  private assertPlayerFree(playerId: string): void {
    if (this.roomIdByPlayer.has(playerId)) throw new RoomError('alreadyInRoom');
  }

  private assertHost(room: RoomRecord, playerId: string): void {
    if (room.hostId !== playerId) throw new RoomError('notHost');
  }

  private cancelCountdownRecord(room: RoomRecord): void {
    room.phase = 'lobby';
    room.countdownEndsAt = null;
  }

  private finishMatchRecord(room: RoomRecord, result: MatchResultSummary): void {
    room.phase = 'results';
    room.pauseStartedAt = null;
    room.pausedBy = null;
    if ('kind' in result) {
      const cap = coopLootCap(room.launch ? this.now() - room.launch.startAt : 0);
      const copy = result.kind === 'coop' ? {
        kind: result.kind,
        won: result.won,
        levelId: result.levelId,
        gold: Math.min(result.gold, cap.gold),
        parts: Object.fromEntries(Object.entries(result.parts).map(([id, count]) => [id, Math.min(count ?? 0, cap.part)])),
        frames: result.frames,
        bossDefeated: result.bossDefeated,
        slots: result.slots.map(({ stocksLost, kos, mobKos, damageDealt, ringOutsTop }) =>
          ({ stocksLost, kos, mobKos, damageDealt, ringOutsTop })),
      } : { kind: result.kind };
      room.result = copy;
      if (room.launch) room.completedCoop = { match: room.launch, result: copy };
    } else {
      room.result = { placements: [...result.placements], kosBySlot: [...result.kosBySlot] };
    }
    for (const player of room.players) player.ready = false;
    compactSlots(room.players);
  }

  private touch(room: RoomRecord): void {
    room.updatedAt = this.now();
  }

  private uniqueId(): string {
    let id = this.createId();
    while (this.rooms.has(id)) id = this.createId();
    return id;
  }

  private uniqueCode(): string {
    let code = this.createCode().toUpperCase();
    while (this.roomIdByCode.has(code)) code = this.createCode().toUpperCase();
    return code;
  }

  private deleteRoom(room: RoomRecord): void {
    this.rooms.delete(room.id);
    this.roomIdByCode.delete(room.code);
    for (const player of room.players) this.roomIdByPlayer.delete(player.playerId);
  }
}

/** A new teammate or a restored save can close either choice, even in the other mode. */
function resetLockedChoices(room: RoomRecord): void {
  const cleared = partyProgress(room.players);
  if (!roomLevelOpen(room.settings.levelId, cleared)) room.settings.levelId = DEFAULT_SETTINGS.levelId;
  if (roomStageGate(room.settings.stageId) > cleared) room.settings.stageId = DEFAULT_SETTINGS.stageId;
}

function createPlayer(playerId: string, nickname: string, slot: number): RoomPlayer {
  return {
    playerId,
    slot: slot as RoomPlayer['slot'],
    nickname,
    characterId: null,
    weaponId: 'rustyPistol',
    team: null,
    claimed: false,
    ready: false,
    connected: true,
    danceSeq: 0,
  };
}

function requirePlayer(room: RoomRecord, playerId: string): RoomPlayer {
  const player = room.players.find((candidate) => candidate.playerId === playerId);
  if (!player) throw new RoomError('notFound');
  return player;
}

function lowestFreeSlot(players: readonly RoomPlayer[]): number {
  for (let slot = 0; slot < MAX_PLAYERS; slot += 1) {
    if (!players.some((player) => player.slot === slot)) return slot;
  }
  return -1;
}

function compactSlots(players: RoomPlayer[]): void {
  players.sort((a, b) => a.slot - b.slot);
  for (let index = 0; index < players.length; index += 1) players[index]!.slot = index as RoomPlayer['slot'];
}

/** Two players sharing a fighter must never reach a match (belt-and-braces —
 * setPlayer already rejects duplicate holds, but legacy clients can't be
 * trusted to have asked). */
function hasDuplicateFighters(players: readonly RoomPlayer[]): boolean {
  const seen = new Set<string>();
  for (const player of players) {
    if (!player.characterId) continue;
    if (seen.has(player.characterId)) return true;
    seen.add(player.characterId);
  }
  return false;
}

function interruptedResult(room: RoomRecord, forfeiterId: string): MatchResultSummary {
  if (room.settings.mode === 'coop') return { kind: 'coopStopped' };
  const ordered = [...room.players].sort((a, b) => a.slot - b.slot);
  const forfeiter = ordered.find((player) => player.playerId === forfeiterId);
  if (!forfeiter) throw new RoomError('notFound');
  return {
    placements: [
      ...ordered.filter((player) => player.playerId !== forfeiterId).map((player) => player.slot),
      forfeiter.slot,
    ],
    kosBySlot: new Array(ordered.length).fill(0),
  };
}

/**
 * The most loot the room passes on from a co-op fight that has run this long. The host's game counts the
 * loot and every player banks it, so a host cannot hand out more than a fight of that length could hold.
 * A real fight earns far less: its richest boss drops 300 gold and a mob at most 20 and one part.
 */
export function coopLootCap(elapsedMs: number): { gold: number; part: number } {
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000));
  return { gold: 1500 + 100 * seconds, part: 20 + 3 * seconds };
}

function validResult(value: unknown, settings: RoomSettings, players: number): value is MatchResultSummary {
  if (!isRecord(value)) return false;
  if (settings.mode !== 'coop') {
    const { placements, kosBySlot } = value;
    return value.kind === undefined
      && Array.isArray(placements) && placements.length === players && new Set(placements).size === players
      && placements.every((slot) => boundedInt(slot, players - 1))
      && Array.isArray(kosBySlot) && kosBySlot.length === players
      && kosBySlot.every((kos) => boundedInt(kos, 999));
  }
  const { kind, won, levelId, gold, parts, frames, bossDefeated, slots } = value;
  return kind === 'coop' && typeof won === 'boolean' && levelId === settings.levelId
    && boundedInt(gold, 9_999_999) && boundedInt(frames, 9_999_999) && typeof bossDefeated === 'boolean'
    && (!won || !levelById(settings.levelId).bossId || bossDefeated)
    && isRecord(parts) && Object.entries(parts).every(([id, count]) =>
      LOOT_PARTS.some((part) => part === id) && boundedInt(count, 9_999))
    && Array.isArray(slots) && slots.length === players && slots.every((slot: unknown) =>
      isRecord(slot) && boundedInt(slot.stocksLost, settings.stocks) && boundedInt(slot.kos, 999)
        && boundedInt(slot.mobKos, 9999) && boundedInt(slot.ringOutsTop, 999)
        && typeof slot.damageDealt === 'number' && slot.damageDealt >= 0 && slot.damageDealt <= 99_999);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function boundedInt(value: unknown, max: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;
}

function cleanNickname(value: string, fallback: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
  return cleaned || fallback;
}

function cleanRoomName(value: string | undefined, fallback: string): string {
  const cleaned = (value ?? '').replace(/[^A-Za-z0-9 '\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return cleaned || fallback;
}

function cleanId(value: string | null): string | null {
  if (value === null) return null;
  const cleaned = value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return cleaned || null;
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  let code = '';
  for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return code;
}

function snapshot(room: RoomRecord): RoomState {
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    visibility: room.visibility,
    releaseId: room.releaseId,
    hostId: room.hostId,
    phase: room.phase,
    settings: { ...room.settings },
    players: room.players.slice().sort((a, b) => a.slot - b.slot).map(copyPlayer),
    countdownEndsAt: room.countdownEndsAt,
    matchId: room.matchId,
    pauseStartedAt: room.pauseStartedAt,
    pausedBy: room.pausedBy,
    result: structuredClone(room.result),
    ...(room.completedCoop ? { completedCoop: structuredClone(room.completedCoop) } : {}),
  };
}

function copyPlayer(player: RoomPlayer): RoomPlayer {
  return { ...player };
}
