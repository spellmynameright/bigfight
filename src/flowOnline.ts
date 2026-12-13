import { equippedDance } from '../shared/dances';
import type { CompletedCoop, CoopResultSummary, MatchResultSummary, VersusResultSummary } from '../shared/protocol';
import { choiceOpenForProgress } from '../shared/campaign';
import { coopPayouts, refreshOnlineSave } from './core/save';
import type { Game } from './Game';
import { LEVELS, WORLD_ONE_END } from './data/levels';
import { stageById } from './data/stages';
import { bossVictory } from './match/bossVictory';
import { versusGoldFor } from './match/rules';
import { withOnlineSkins } from './net/onlineSkins';
import { applyFight } from './progress/apply';
import { wonOnline } from './progress/onlineWin';
import {
  OnlineSession,
  type OnlineMatchEvent,
  type OnlineMatchReady,
  type OnlineState,
} from './online/OnlineSession';
import type { LevelEndResult, VersusEndResult } from './screens/GameplayScreen';
import { NetMatchScreen } from './screens/NetMatchScreen';
import { CoopResultsScreen } from './screens/online/CoopResultsScreen';
import { OnlineLobbyScreen } from './screens/online/OnlineLobbyScreen';
import { OnlineResultsScreen } from './screens/online/OnlineResultsScreen';
import type { Screen } from './screens/Screen';
import { preloadStage, stageDecoded } from './stages/plates';

/**
 * Owns one OnlineSession across browser, loadout, waiting room, match, results,
 * and rematches. Leaving online is the only point where the socket is closed.
 */
export function startOnlineFlow(game: Game, onExit: () => void): void {
  const flow = new OnlineFlow(game, onExit);
  flow.start();
}

class OnlineFlow {
  private readonly session: OnlineSession;
  private state: OnlineState | null = null;
  private stateUnsubscribe: (() => void) | null = null;
  private matchUnsubscribe: (() => void) | null = null;
  private activeMatch: OnlineMatchReady | null = null;
  private activeMatchScreen: NetMatchScreen | null = null;
  private pendingResult: MatchResultSummary | null = null;
  private localVersusResult: VersusEndResult | null = null;
  private resultsScreen: (Screen & { waitForHost(): void }) | null = null;
  private finishSent = false;
  private wantsLobby = false;
  private returnSent = false;
  private closed = false;
  private readonly rewardedMatches = new Set<string>();
  private readonly handledCoop = new Set<string>();

  constructor(
    private readonly game: Game,
    private readonly onExit: () => void,
  ) {
    this.session = new SaveLoadoutSession(game);
  }

  start(): void {
    this.stateUnsubscribe = this.session.subscribe((state) => this.handleState(state));
    this.showLobby();
    this.session.connect();
  }

  private showLobby(): void {
    if (this.closed) return;
    this.wantsLobby = false;
    this.returnSent = false;
    this.resultsScreen = null;
    this.activeMatch = null;
    this.activeMatchScreen = null;
    this.matchUnsubscribe?.();
    this.matchUnsubscribe = null;
    this.pendingResult = null;
    this.localVersusResult = null;
    this.finishSent = false;
    this.game.screens.replace(new OnlineLobbyScreen(this.session, {
      onBack: () => this.exitOnline(),
      onMatch: (match) => this.startMatch(match),
    }));
  }

  private startMatch(match: OnlineMatchReady): void {
    if (this.closed || this.activeMatch?.launch.matchId === match.launch.matchId) return;
    const config = withOnlineSkins(match.config, match.launch.players);
    this.activeMatch = { ...match, config };
    this.pendingResult = null;
    this.localVersusResult = null;
    this.finishSent = false;
    this.matchUnsubscribe?.();
    this.matchUnsubscribe = this.session.onMatch((event) => this.handleMatchEvent(event));

    const screen = new NetMatchScreen({
      match: config,
      localSlot: match.localSlot,
      transport: match.transport,
      startEpochMs: match.launch.startAt,
      tuning: match.tuning,
      nowMs: match.nowMs,
      onEmote: id => this.session.emote(match.launch.matchId, id),
      onMatchEnd: (result) => {
        this.localVersusResult = result;
        this.handleMatchEnd({ placements: result.placements, kosBySlot: result.kosBySlot });
      },
      onLevelEnd: (result) => this.handleMatchEnd(coopSummary(result)),
      actions: {
        pauseMatch: () => this.session.pauseMatch(),
        resumeMatch: () => this.session.resumeMatch(),
        forfeitMatch: () => this.session.forfeitMatch(),
      },
    });
    this.activeMatchScreen = screen;
    this.game.screens.replace(screen);
  }

  private handleMatchEvent(event: OnlineMatchEvent): void {
    const screen = this.activeMatchScreen;
    if (!screen) return;
    if (event.type === 'emote' && event.matchId === this.activeMatch?.launch.matchId) {
      screen.playEmote(event.slot, event.danceId);
    }
    if (event.type === 'paused') {
      const nickname = this.activeMatch?.launch.players
        .find((player) => player.playerId === event.playerId)?.nickname ?? 'A PLAYER';
      screen.onMatchPaused({
        pausedAt: event.pausedAt,
        isLocal: event.playerId === this.state?.playerId,
        reason: event.reason,
        nickname,
      });
    }
    else if (event.type === 'resumed') {
      screen.onMatchResumed(event.pausedAt, event.resumedAt);
    }
  }

  private handleMatchEnd(result: MatchResultSummary): void {
    const active = this.activeMatch;
    if (!active || this.pendingResult) return;
    this.pendingResult = result;
    this.submitResultIfHost();
    this.maybeShowAuthoritativeResults();
  }

  private handleState(state: OnlineState): void {
    this.state = state;
    if (state.connection === 'reconnecting' || state.room?.phase === 'paused') this.finishSent = false;
    // The room's stage decodes while it waits, so the match opens on its backdrop.
    const settings = state.room?.settings;
    if (settings) {
      const level = LEVELS.find((entry) => entry.id === settings.levelId);
      const stageId = settings.mode === 'ffa' || settings.mode === 'teams' ? settings.stageId : level?.stageId;
      const visit = settings.mode === 'coop' ? level?.id : undefined;
      if (stageId && !stageDecoded(stageId, visit)) void preloadStage(stageId, visit).catch(() => undefined);
    }
    // Host migration can happen after a device has locally finished. The new
    // host takes over both result submission and the requested lobby return.
    this.submitResultIfHost();
    if (this.wantsLobby && !this.returnSent && state.room?.phase === 'results' && this.isHost()) {
      this.returnSent = true;
      this.session.returnToLobby();
    }
    this.maybeShowAuthoritativeResults();
    if (state.room?.completedCoop) this.handleCoopEnd(state.room.completedCoop, state);

    // The host moves the authoritative room back once; every guest follows
    // automatically instead of having to press a second results button.
    if (state.room?.phase === 'lobby' && (this.activeMatch || this.wantsLobby || this.resultsScreen)) this.showLobby();
  }

  private submitResultIfHost(): void {
    const active = this.activeMatch;
    const result = this.pendingResult;
    if (!active || !result || this.finishSent || !this.isHost()) return;
    if (this.state?.connection !== 'connected' || this.state.room?.phase !== 'match'
      || this.state.room.matchId !== active.launch.matchId) return;
    // The server accepts the deterministic summary from the current host only.
    this.finishSent = true;
    this.session.finishMatch(active.launch.matchId, result);
  }

  private maybeShowAuthoritativeResults(): void {
    const active = this.activeMatch;
    const local = this.localVersusResult;
    const authoritative = this.state?.room?.result;
    if (!active || !authoritative || 'kind' in authoritative || this.resultsScreen) return;
    if (this.state?.room?.phase !== 'results') return;

    const winnerTeam = local?.winnerTeam ?? active.config.players
      .find((player) => player.slot === authoritative.placements[0])?.teamId;
    const result = resultFromSummary(authoritative, winnerTeam);
    const winners = result.placements.filter(localSlot => wonOnline({
      placements: result.placements,
      localSlot,
      teamOf: slot => active.config.players.find(entry => entry.slot === slot)?.teamId,
      winnerTeam: local?.winnerTeam,
      foughtToEnd: local !== null,
    }));
    refreshOnlineSave(this.game.save);
    if (!choiceOpenForProgress(active.launch.settings, this.game.save.levelsBeaten)) {
      result.goldBySlot[active.localSlot] = 0;
    } else if (!this.rewardedMatches.has(active.launch.matchId)) {
      this.rewardedMatches.add(active.launch.matchId);
      const player = active.config.players.find((entry) => entry.slot === active.localSlot);
      applyFight(this.game.save, {
        mode: 'online',
        characterId: player?.characterId ?? '',
        won: winners.includes(active.localSlot),
        gold: result.goldBySlot[active.localSlot] ?? 0,
        // A match this device saw end carries its own counts. A match ended
        // from the pause menu has only what the room agreed on.
        stats: { ...(local?.stats?.slots[active.localSlot] ?? {}), kos: result.kosBySlot[active.localSlot] ?? 0 },
      });
      this.game.persist();
    }

    const screen = new OnlineResultsScreen(active.launch, result, active.localSlot, {
      winners,
      onBackToRoom: () => this.backToSameRoom(),
      onExitOnline: () => this.exitOnline(),
    });
    this.openResults(screen);
  }

  private handleCoopEnd(completed: CompletedCoop, state: OnlineState): void {
    const { match, result } = completed;
    const player = match.players.find((entry) => entry.playerId === state.playerId);
    if (!player?.characterId || this.handledCoop.has(match.matchId)) return;
    this.handledCoop.add(match.matchId);
    const stopped = result.kind === 'coopStopped';
    const level = LEVELS.find((entry) => entry.id === match.settings.levelId);
    if (!level) return;
    const unfinished = stopped && this.activeMatch?.launch.matchId === match.matchId
      ? this.activeMatchScreen?.stoppedLevelResult() : null;
    const summary = stopped ? (unfinished ? coopSummary(unfinished) : null) : result;
    const apply = (): void => {
      const save = this.game.save;
      const payouts = summary ? coopPayouts(save, match, {
        // Campaign rewards already check whether this level is open on this save.
        mode: 'campaign',
        levelId: level.id,
        characterId: player.characterId!,
        won: summary.won,
        gold: summary.gold,
        materials: summary.parts,
        stats: { frames: summary.frames, bossKos: summary.bossDefeated ? 1 : 0, ...summary.slots[player.slot] },
      }) : null;
      const locked = !choiceOpenForProgress(match.settings, save.levelsBeaten);
      const counts = summary?.won === true && level.id <= save.levelsBeaten;
      const finale = counts && level.id === LEVELS.length;
      const openStage = counts && level.id > WORLD_ONE_END && level.unlocks?.stageId;
      let note = 'You keep your loot.';
      if (locked) note = 'Open this level on your map to earn rewards here.';
      else if (stopped) note = 'The fight ended early. You keep your loot.';
      else if (summary?.won && !counts) note = 'Beat the earlier levels to open this one on your map.';
      else if (finale) note = 'You brought the stars back to Starfall Isles!';
      else if (counts && level.id === WORLD_ONE_END) note = 'World 2 is open! Head to Starfall Isles.';
      else if (openStage) note = `Play ${stageById(openStage).name} in other modes!`;
      else if (counts) note = 'This win counts on your map.';
      const current = this.state?.room;
      if (this.closed || current?.phase !== 'results' || current.matchId !== match.matchId) return;
      const active = this.activeMatch;
      const fighter = active?.launch.matchId === match.matchId
        ? active.config.players.find(p => p.slot === active.localSlot) : undefined;
      this.openResults(new CoopResultsScreen({
        title: locked ? 'LEVEL LOCKED' : stopped ? 'FIGHT STOPPED' : finale ? 'YOU DID IT!' : summary?.won ? 'LEVEL BEATEN!' : 'TRY AGAIN!',
        won: !locked && summary?.won === true,
        // A refresh returns to the receipt, without repeating the story.
        victory: !stopped && !locked && fighter
          ? bossVictory(level.bossId, result.won, result.bossDefeated, fighter)
          : undefined,
        levelName: level.name,
        theme: stageById(level.stageId).theme,
        players: match.players,
        localPlayerId: player.playerId,
        payouts: payouts ?? [],
        note,
        onRoom: () => this.backToSameRoom(),
        onExit: () => this.exitOnline(),
      }));
    };
    if (navigator.locks) void navigator.locks.request('bigfight-coop-save', apply);
    else apply();
  }

  private openResults(screen: NonNullable<OnlineFlow['resultsScreen']>): void {
    this.matchUnsubscribe?.();
    this.matchUnsubscribe = null;
    this.activeMatchScreen = null;
    this.resultsScreen = screen;
    this.game.screens.replace(screen);
  }

  private backToSameRoom(): void {
    const room = this.state?.room;
    if (room?.phase === 'lobby') {
      this.showLobby();
      return;
    }

    this.wantsLobby = true;
    if (this.isHost() && room?.phase === 'results') {
      this.returnSent = true;
      this.session.returnToLobby();
    } else this.resultsScreen?.waitForHost();
  }

  private isHost(): boolean {
    const state = this.state;
    return Boolean(state?.playerId && state.room?.hostId === state.playerId);
  }

  private exitOnline(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.state?.room) this.session.leaveRoom();
    this.matchUnsubscribe?.();
    this.stateUnsubscribe?.();
    this.matchUnsubscribe = null;
    this.stateUnsubscribe = null;
    this.session.close();
    this.onExit();
  }
}

/** The room records the look along with the fighter pick, including a reset to the plain look. */
class SaveLoadoutSession extends OnlineSession {
  constructor(private readonly game: Game) {
    super({ levelsBeaten: (checkStorage) => {
      if (checkStorage) refreshOnlineSave(game.save);
      return game.save.levelsBeaten;
    } });
  }

  override setPlayer(patch: Parameters<OnlineSession['setPlayer']>[0]): void {
    const character = patch.characterId;
    super.setPlayer({
      danceId: equippedDance(this.game.save),
      ...patch,
      ...(character ? { skin: this.game.save.skins[character] ?? '' } : {}),
    });
  }
}

function coopSummary(result: LevelEndResult): CoopResultSummary {
  return {
    kind: 'coop',
    won: result.won,
    levelId: result.levelId,
    gold: result.goldEarned,
    parts: result.materialsEarned,
    frames: result.stats.frames,
    bossDefeated: result.stats.bossDefeated,
    slots: result.stats.slots,
  };
}

function resultFromSummary(summary: VersusResultSummary, winnerTeam?: number): VersusEndResult {
  const goldBySlot = new Array<number>(summary.kosBySlot.length).fill(0);
  for (let place = 0; place < summary.placements.length; place += 1) {
    const slot = summary.placements[place]!;
    goldBySlot[slot] = versusGoldFor(place, summary.kosBySlot[slot] ?? 0);
  }
  return {
    placements: [...summary.placements],
    kosBySlot: [...summary.kosBySlot],
    goldBySlot,
    ...(winnerTeam === undefined ? {} : { winnerTeam }),
  };
}
