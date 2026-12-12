import type { DanceId } from './dances';
/** Shared browser/server protocol. Keep runtime values and pure data only. */

export const PROTOCOL_VERSION = 8;
export const MAX_PLAYERS = 4;
/** Room transport and stage setup share the same frame-zero deadline. */
export const MATCH_START_LEAD_MS = 500;
export const LOOT_PARTS = ['boneShard', 'slimeGoo', 'ghostEssence', 'feather', 'energyCore'] as const;
export const RELAY_FLAG = 0x80;
export const RELAY_CHANNEL_GAME = 0;
export const RELAY_CHANNEL_CONTROL = 1;

export type GameMode = 'ffa' | 'teams' | 'coop';
export type RoomVisibility = 'public' | 'private';
export type RoomPhase = 'lobby' | 'countdown' | 'match' | 'paused' | 'results';
export type Team = 'A' | 'B' | null;

export interface RoomSettings {
  mode: GameMode;
  stocks: 1 | 2 | 3 | 4 | 5;
  stageId: string;
  levelId: number;
}

export interface RoomPlayer {
  playerId: string;
  slot: 0 | 1 | 2 | 3;
  nickname: string;
  characterId: string | null;
  weaponId: string;
  /** Missing means the fighter's original colours. */
  skin?: string;
  team: Team;
  /** Fighter taken past the roster (weapon screen onward) — exclusive,
   * first come first served. Merely browsing a fighter is NOT a claim. */
  claimed: boolean;
  ready: boolean;
  connected: boolean;
  danceSeq: number;
  danceId?: DanceId;
  /** Local campaign progress for Starfall choices. Zero before World 1 is complete. */
  levelsBeaten?: number;
}

export interface VersusResultSummary {
  placements: number[];
  kosBySlot: number[];
}

export interface CoopResultSummary {
  kind: 'coop';
  won: boolean;
  levelId: number;
  gold: number;
  parts: Partial<Record<(typeof LOOT_PARTS)[number], number>>;
  frames: number;
  bossDefeated: boolean;
  slots: {
    stocksLost: number;
    kos: number;
    mobKos: number;
    damageDealt: number;
    ringOutsTop: number;
  }[];
}

export type MatchResultSummary = VersusResultSummary | CoopResultSummary | { kind: 'coopStopped' };

export interface CompletedCoop {
  match: MatchLaunch;
  result: CoopResultSummary | { kind: 'coopStopped' };
}

export interface RoomState {
  id: string;
  code: string;
  name: string;
  visibility: RoomVisibility;
  releaseId: string;
  hostId: string;
  phase: RoomPhase;
  settings: RoomSettings;
  players: RoomPlayer[];
  countdownEndsAt: number | null;
  matchId: string | null;
  pauseStartedAt: number | null;
  pausedBy: string | null;
  result: MatchResultSummary | null;
  /** Last co-op ending, available to its players if they reconnect from the lobby. */
  completedCoop?: CompletedCoop;
}

export interface RoomSummary {
  id: string;
  name: string;
  hostNickname: string;
  mode: GameMode;
  playerCount: number;
  maxPlayers: number;
  stageId: string;
  releaseId: string;
}

export interface MatchLaunch {
  matchId: string;
  seed: number;
  startAt: number;
  settings: RoomSettings;
  players: RoomPlayer[];
}

export type JoinFailure =
  | 'notFound'
  | 'full'
  | 'inProgress'
  | 'releaseMismatch'
  | 'alreadyInRoom';

export type C2S =
  | { t: 'hello'; protocol: number; releaseId: string; resumeToken?: string }
  | { t: 'listRooms' }
  | { t: 'createRoom'; nickname: string; visibility: RoomVisibility; name?: string }
  | { t: 'joinRoom'; nickname: string; levelsBeaten?: number; roomId?: string; code?: string }
  | { t: 'leaveRoom' }
  /** A match id ties a late progress correction to the launch it rejects. */
  | { t: 'setPlayer'; levelsBeaten?: number; matchId?: string; nickname?: string; characterId?: string | null; weaponId?: string; skin?: string; team?: Team; claimed?: boolean; ready?: boolean; dance?: boolean; danceId?: DanceId }
  | { t: 'emote'; matchId: string; danceId: DanceId }
  | { t: 'setSettings'; settings: Partial<RoomSettings> }
  | { t: 'startMatch' }
  | { t: 'cancelCountdown' }
  | { t: 'pauseMatch' }
  | { t: 'resumeMatch' }
  | { t: 'forfeitMatch' }
  | { t: 'finishMatch'; matchId: string; result: MatchResultSummary }
  | { t: 'returnToLobby' }
  | { t: 'signal'; to: string; data: unknown }
  | { t: 'ping'; clientTs: number };

export type S2C =
  | { t: 'welcome'; playerId: string; resumeToken: string }
  | { t: 'roomList'; rooms: RoomSummary[] }
  | { t: 'room'; room: RoomState }
  | { t: 'joinFailed'; reason: JoinFailure; hostNickname?: string }
  | { t: 'protocolMismatch'; expected: number }
  | { t: 'countdown'; endsAt: number }
  | { t: 'matchStart'; match: MatchLaunch }
  | { t: 'emote'; matchId: string; slot: number; danceId: DanceId }
  | { t: 'matchPaused'; playerId: string; pausedAt: number; reason: 'menu' | 'connection' }
  | { t: 'matchResumed'; pausedAt: number; resumedAt: number }
  | { t: 'signal'; from: string; data: unknown }
  | { t: 'pong'; clientTs: number; serverTs: number };

export function encodeRelayFrame(targetSlot: number, channel: 0 | 1, payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(payload.length + 2);
  frame[0] = (targetSlot & 0x7f) | RELAY_FLAG;
  frame[1] = channel;
  frame.set(payload, 2);
  return frame;
}

export function decodeRelayFrame(frame: Uint8Array): { slot: number; channel: 0 | 1; payload: Uint8Array } | null {
  if (frame.length < 2 || (frame[0]! & RELAY_FLAG) === 0) return null;
  const channel = frame[1];
  if (channel !== RELAY_CHANNEL_GAME && channel !== RELAY_CHANNEL_CONTROL) return null;
  return { slot: frame[0]! & 0x7f, channel, payload: frame.subarray(2) };
}
