import type { StateIO } from '../net/snapshots';
import { syncPractice, type PracticeState } from './practice';

/**
 * ALL multiplayer sim state, as plain scalars — snapshot/rollback-friendly by
 * construction. Nothing here references THREE or DOM; view layers derive from
 * it every rendered frame.
 */

export interface SlotStats {
  damageDealt: number;
  damageTaken: number;
  stocksLost: number;
  kos: number;
  mobKos: number;
  ringOutsTop: number;
}

export interface FightStats {
  slots: SlotStats[];
  frames: number;
  wavesCleared: number;
  bossDefeated: boolean;
  launchDistance?: number;
}

export interface SlotState extends SlotStats {
  stocks: number;
  /** Out of the match (stocks exhausted). */
  eliminated: boolean;
  /** Sim frame of elimination (-1 = alive); ties share a placement. */
  eliminationFrame: number;
  /** Last slot that hit this player (-1 none) — KO attribution. */
  lastHitBySlot: number;
  /** Attribution decays after 4s without a hit. */
  lastHitTimer: number;
  /** Delay before an available stock respawns. */
  respawnTimer: number;
}

export interface MatchState {
  frame: number;
  fightFrames: number;
  wavesCleared: number;
  bossDefeated: boolean;
  launchDistance?: number;
  timeLeft: number;
  practice?: PracticeState;
  slots: SlotState[];
  ended: boolean;
  /** Slot ids best-to-worst, filled when the match ends. */
  placements: number[];
}

export function createMatchState(playerCount: number, stocks: number, timeLimit = -1): MatchState {
  const slots: SlotState[] = [];
  for (let i = 0; i < playerCount; i += 1) {
    slots.push({
      stocks,
      eliminated: false,
      eliminationFrame: -1,
      kos: 0,
      damageDealt: 0,
      damageTaken: 0,
      stocksLost: 0,
      mobKos: 0,
      ringOutsTop: 0,
      lastHitBySlot: -1,
      lastHitTimer: 0,
      respawnTimer: 0,
    });
  }
  return { frame: 0, fightFrames: 0, wavesCleared: 0, bossDefeated: false, timeLeft: timeLimit, slots, ended: false, placements: [] };
}

/** Rollback snapshots — one function, both directions (see net/snapshots). */
export function syncMatchState(state: MatchState, io: StateIO): void {
  state.frame = io.i32(state.frame);
  state.fightFrames = io.i32(state.fightFrames);
  state.wavesCleared = io.i32(state.wavesCleared);
  state.bossDefeated = io.bool(state.bossDefeated);
  state.timeLeft = io.i32(state.timeLeft);
  if (state.launchDistance !== undefined) state.launchDistance = io.f64(state.launchDistance);
  if (state.practice) syncPractice(state.practice, io);
  state.ended = io.bool(state.ended);
  if (io.reading) {
    const count = io.i32(0);
    state.placements.length = 0;
    for (let i = 0; i < count; i += 1) state.placements.push(io.i32(0));
  } else {
    io.i32(state.placements.length);
    for (const p of state.placements) io.i32(p);
  }
  for (const slot of state.slots) {
    slot.stocks = io.i32(slot.stocks);
    slot.eliminated = io.bool(slot.eliminated);
    slot.eliminationFrame = io.i32(slot.eliminationFrame);
    slot.kos = io.i32(slot.kos);
    slot.damageDealt = io.f64(slot.damageDealt);
    slot.damageTaken = io.f64(slot.damageTaken);
    slot.stocksLost = io.i32(slot.stocksLost);
    slot.mobKos = io.i32(slot.mobKos);
    slot.ringOutsTop = io.i32(slot.ringOutsTop);
    slot.lastHitBySlot = io.i32(slot.lastHitBySlot);
    slot.lastHitTimer = io.f64(slot.lastHitTimer);
    slot.respawnTimer = io.f64(slot.respawnTimer);
  }
}

/** Append every scalar (replay digests / net snapshots). */
export function digestMatchState(state: MatchState, out: number[]): void {
  out.push(state.frame, state.fightFrames, state.wavesCleared, +state.bossDefeated, state.timeLeft, state.ended ? 1 : 0, state.placements.length);
  for (const p of state.placements) out.push(p);
  if (state.launchDistance !== undefined) out.push(state.launchDistance);
  const practice = state.practice;
  if (practice) out.push(+practice.launched, +practice.landed, practice.finish, practice.lessonStep, +practice.lessonFirstJump, practice.lessonSince);
  for (const slot of state.slots) {
    out.push(
      slot.stocks,
      slot.eliminated ? 1 : 0,
      slot.eliminationFrame,
      slot.kos,
      slot.damageDealt,
      slot.damageTaken,
      slot.stocksLost,
      slot.mobKos,
      slot.ringOutsTop,
      slot.lastHitBySlot,
      slot.lastHitTimer,
      slot.respawnTimer,
    );
  }
}

export function fightStats(state: MatchState): FightStats {
  return {
    frames: state.fightFrames,
    wavesCleared: state.wavesCleared,
    bossDefeated: state.bossDefeated,
    ...(state.launchDistance !== undefined ? { launchDistance: Math.round(state.launchDistance * 10) / 10 } : {}),
    slots: state.slots.map(({ damageDealt, damageTaken, stocksLost, kos, mobKos, ringOutsTop }) =>
      ({ damageDealt, damageTaken, stocksLost, kos, mobKos, ringOutsTop })),
  };
}
