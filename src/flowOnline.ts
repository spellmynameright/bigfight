import { LOOT_PARTS, type CompletedCoop, type CoopResultSummary, type MatchResultSummary, type VersusResultSummary } from '../shared/protocol';
import { events } from './core/events';
import { bankCoopFight } from './core/save';
import type { Game } from './Game';
import { LEVELS } from './data/levels';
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
import { OnlineLobbyScreen } from './screens/online/OnlineLobbyScreen';
import { OnlineResultsScreen } from './screens/online/OnlineResultsScreen';
import type { Screen } from './screens/Screen';
import { preloadStage, stageDecoded } from './stages/plates';
import { button, el, uiRoot } from './ui/dom';
import { icon, MATERIAL_NAMES } from './ui/icons';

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
    this.activeMatch = match;
    this.pendingResult = null;
    this.localVersusResult = null;
    this.finishSent = false;
    this.matchUnsubscribe?.();
    this.matchUnsubscribe = this.session.onMatch((event) => this.handleMatchEvent(event));

    const screen = new NetMatchScreen({
      match: withOnlineSkins(match.config, match.launch.players),
      localSlot: match.localSlot,
      transport: match.transport,
      startEpochMs: match.launch.startAt,
      tuning: match.tuning,
      nowMs: match.nowMs,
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
      if (stageId && !stageDecoded(stageId)) void preloadStage(stageId).catch(() => undefined);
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
    if (!this.rewardedMatches.has(active.launch.matchId)) {
      this.rewardedMatches.add(active.launch.matchId);
      const player = active.config.players.find((entry) => entry.slot === active.localSlot);
      const won = wonOnline({
        placements: result.placements,
        localSlot: active.localSlot,
        teamOf: (slot) => active.config.players.find((entry) => entry.slot === slot)?.teamId,
        winnerTeam: local?.winnerTeam,
        foughtToEnd: local !== null,
      });
      applyFight(this.game.save, {
        mode: 'online',
        characterId: player?.characterId ?? '',
        won,
        gold: result.goldBySlot[active.localSlot] ?? 0,
        // A match this device saw end carries its own counts. A match ended
        // from the pause menu has only what the room agreed on.
        stats: { ...(local?.stats?.slots[active.localSlot] ?? {}), kos: result.kosBySlot[active.localSlot] ?? 0 },
      });
      this.game.persist();
    }

    const screen = new OnlineResultsScreen(active.launch, result, active.localSlot, {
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
      if (summary) {
        bankCoopFight(save, match, {
          // Campaign rewards already check whether this level is open on this save.
          mode: 'campaign',
          levelId: level.id,
          characterId: player.characterId!,
          won: summary.won,
          gold: summary.gold,
          materials: summary.parts,
          stats: { frames: summary.frames, bossKos: summary.bossDefeated ? 1 : 0, ...summary.slots[player.slot] },
        });
      }
      const counts = summary?.won === true && level.id <= save.levelsBeaten + 1;
      const current = this.state?.room;
      if (this.closed || current?.phase !== 'results' || current.matchId !== match.matchId) return;
      this.openResults(new CoopResultsScreen({
        title: stopped ? 'FIGHT STOPPED' : summary?.won ? 'LEVEL BEATEN!' : 'TRY AGAIN!',
        won: summary?.won === true,
        levelName: level.name,
        gold: summary?.gold ?? 0,
        parts: summary?.parts ?? {},
        note: stopped ? 'The fight ended early. You keep your loot.'
          : summary?.won ? counts ? 'This win counts on your map.' : 'Beat the earlier levels to open this one on your map.'
            : 'You keep your loot.',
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
    super();
  }

  override setPlayer(patch: Parameters<OnlineSession['setPlayer']>[0]): void {
    const character = patch.characterId;
    super.setPlayer(character ? { ...patch, skin: this.game.save.skins[character] ?? '' } : patch);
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

class CoopResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private roomButton: HTMLButtonElement | null = null;

  constructor(private readonly result: {
    title: string;
    won: boolean;
    levelName: string;
    gold: number;
    parts: CoopResultSummary['parts'];
    note: string;
    onRoom: () => void;
    onExit: () => void;
  }) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    this.root = uiRoot('bf-modal-backdrop bf-results bf-online-results');
    const panel = el('div', 'bf-panel', this.root);
    el('h1', this.result.won ? 'bf-title bf-title-win' : 'bf-title', panel).textContent = this.result.title;
    el('p', 'bf-hint', panel).textContent = this.result.levelName;
    const loot = el('div', 'bf-loot', panel);
    this.lootRow(loot, 'gold', 'Gold earned', this.result.gold);
    for (const part of LOOT_PARTS) {
      const count = this.result.parts[part] ?? 0;
      if (count) this.lootRow(loot, part, MATERIAL_NAMES[part], count);
    }
    el('p', '', panel).textContent = this.result.note;
    const actions = el('div', 'bf-button-col', panel);
    this.roomButton = button('BACK TO SAME ROOM', this.result.onRoom, 'bf-button bf-button-green', actions);
    button('EXIT ONLINE', this.result.onExit, 'bf-button', actions);
    events.emit('music', { mood: 'results' });
    if (this.result.gold > 0 || LOOT_PARTS.some((part) => (this.result.parts[part] ?? 0) > 0)) {
      events.emit('ui', { kind: 'reward' });
    }
  }

  private lootRow(loot: HTMLElement, id: string, name: string, count: number): void {
    const row = el('div', 'bf-loot-row', loot);
    const badge = icon(id, 'bf-loot-icon', row);
    badge.style.width = '1.25em';
    badge.style.height = '1.25em';
    el('span', 'bf-loot-label', row).textContent = name;
    el('span', 'bf-loot-value', row).textContent = String(count);
  }

  waitForHost(): void {
    if (!this.roomButton) return;
    this.roomButton.disabled = true;
    this.roomButton.textContent = 'WAITING FOR HOST';
  }

  exit(): void {
    this.root?.remove();
    this.root = null;
    this.roomButton = null;
  }

  update(): void {}
}
