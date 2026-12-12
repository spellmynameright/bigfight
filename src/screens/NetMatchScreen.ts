import type { DanceId } from '../../shared/dances';
import { addAudioControls } from '../audio/controls';
import type { InputState } from '../contracts';
import { events } from '../core/events';
import { LEVELS } from '../data/levels';
import type { Game } from '../Game';
import { assertOnlineConfig, type MatchConfig } from '../match/MatchConfig';
import { FrameClock } from '../net/FrameClock';
import { NetIntentSource } from '../net/inputCodec';
import { estimateFrameLead, MatchPacer, type PacerStats } from '../net/pacing';
import { RollbackSession, type RollbackStats } from '../net/RollbackSession';
import { simPhase } from '../net/simPhase';
import type { NetTransport } from '../net/transport';
import { chooseNetworkTuning, type NetworkTuning } from '../net/tuning';
import { stageDecoded } from '../stages/plates';
import { button, el, uiRoot } from '../ui/dom';
import { ControlsScreen } from './ControlsScreen';
import { GameplayScreen, type LevelEndResult, type VersusEndResult } from './GameplayScreen';
import type { Screen } from './Screen';

/** Leave time to build and warm the stage before the server's frame zero. */
const STAGE_BUILD_LEAD_MS = 200;
const NEUTRAL_INPUT: InputState = {
  moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false, attackPressed: false,
  attackHeld: false, weaponPressed: false, weaponHeld: false, pausePressed: false, anyPressed: false,
};

export interface NetMatchScreenOptions {
  match: MatchConfig;
  localSlot: number;
  transport: NetTransport;
  /** Wall-clock ms when frame 0 starts (server matchStart epoch + countdown). */
  startEpochMs: number;
  onMatchEnd: (result: VersusEndResult) => void;
  onLevelEnd?: (result: LevelEndResult) => void;
  /** Measured in the lobby after direct/relay transport selection. */
  tuning?: NetworkTuning;
  /** Server-synchronized wall clock; LobbySocket.serverNow supplies this. */
  nowMs?: () => number;
  onEmote?: (id: DanceId) => void;
  onDisconnect?: (slot: number) => void;
  actions?: {
    pauseMatch(): void;
    resumeMatch(): void;
    forfeitMatch(): void;
  };
}

/**
 * Online match wrapper: owns the GameplayScreen + RollbackSession and paces
 * the sim by the shared FrameClock instead of the local accumulator. The
 * inner screen renders/behaves exactly like solo — it just eats NetIntentSource
 * inputs the session decodes from the wire.
 */
export interface NetDiagnostics {
  rollback: RollbackStats;
  pacer: PacerStats;
  peers: { slot: number; path: string; rttMs: number; jitterMs: number; connected: boolean }[];
}

export class NetMatchScreen implements Screen {
  private inner: GameplayScreen | null = null;
  private session: RollbackSession | null = null;
  private readonly clock = new FrameClock();
  private readonly pacer = new MatchPacer();
  private reconnectPaused = false;
  private game: Game | null = null;
  private menuRoot: HTMLElement | null = null;
  private help: ControlsScreen | null = null;
  private helpAfterResume = false;
  private loadingRoot: HTMLElement | null = null;
  private bannerRoot: HTMLElement | null = null;
  private stallBannerActive = false;
  private menuButtons: HTMLButtonElement[] = [];
  private locallyEnded = false;
  private stopped = false;
  private nextLogFrame = 0;

  constructor(private readonly opts: NetMatchScreenOptions) {}

  enter(game: Game): void {
    assertOnlineConfig(this.opts.match);
    this.game = game;
    this.clock.start(this.opts.startEpochMs);
    if (!this.prepareFight(game)) {
      this.loadingRoot = uiRoot('bf-modal-backdrop');
      const panel = el('div', 'bf-panel', this.loadingRoot);
      el('p', 'bf-hint', panel).textContent = 'Getting the stage ready…';
    }
  }

  private prepareFight(game: Game): boolean {
    const config = this.opts.match;
    const stageId = config.stageId ?? LEVELS.find((level) => level.id === config.levelId)?.stageId;
    if (stageId && !stageDecoded(stageId, config.levelId) && this.now() < this.opts.startEpochMs - STAGE_BUILD_LEAD_MS) return false;
    this.loadingRoot?.remove();
    this.loadingRoot = null;
    simPhase.netMode = true;
    const playerCount = this.opts.match.players.length;
    const sources: NetIntentSource[] = [];
    for (let i = 0; i < playerCount; i += 1) sources.push(new NetIntentSource());

    const inner = new GameplayScreen({
      match: this.opts.match,
      onEmote: this.opts.onEmote,
      emotesActive: () => game.screens.top === this && !this.reconnectPaused && !this.menuRoot && !this.help && !this.bannerRoot && !this.locallyEnded,
      characterId: this.opts.match.players[this.opts.localSlot]?.characterId ?? 'volt',
      intentSources: sources,
      localSlot: this.opts.localSlot,
      onMatchEnd: (result) => {
        this.locallyEnded = true;
        this.opts.onMatchEnd(result);
      },
    });
    inner.enter(game);
    this.inner = inner;
    if (this.bannerRoot) game.input.setGameplayControlsActive(false);

    const tuning = this.opts.tuning ?? chooseNetworkTuning(
      this.opts.transport.peerSlots.map((slot) => this.opts.transport.stats(slot)),
    );
    this.session = new RollbackSession({
      game,
      screen: inner,
      transport: this.opts.transport,
      localSlot: this.opts.localSlot,
      playerCount,
      sources,
      inputDelay: tuning.inputDelayFrames,
      rollbackWindow: tuning.rollbackWindowFrames,
      canAdvance: () => !inner.onlineLevelEnded,
      sampleLocalInput: () => this.help ? NEUTRAL_INPUT : game.input.state,
      onPeerChange: (slot, event) => {
        if (event === 'lost' || event === 'left') this.opts.onDisconnect?.(slot);
      },
    });
    return true;
  }

  exit(game: Game): void {
    this.loadingRoot?.remove();
    this.loadingRoot = null;
    this.closeHelp();
    this.removeMenu();
    this.removeBanner();
    game.input.setGameplayControlsActive(false);
    simPhase.netMode = false;
    this.inner?.exit(game);
    this.inner = null;
    this.session = null;
    this.game = null;
    this.opts.transport.close();
  }

  playEmote(slot: number, id: DanceId): void {
    if (slot !== this.opts.localSlot) this.inner?.playEmote(slot, id);
  }

  update(game: Game, _dt: number): void {
    if (this.stopped) return;
    if (!this.inner && !this.prepareFight(game)) return;
    const session = this.session;
    if (!session) return;
    if (!this.help && game.input.state.pausePressed) {
      if (this.menuRoot) this.resumeFromMenu();
      else if (!this.reconnectPaused && !this.locallyEnded && this.opts.actions) {
        this.showMenu(game);
        this.opts.actions.pauseMatch();
      }
    }
    if (this.reconnectPaused) {
      session.flush();
      return;
    }
    // Follow the shared clock. The pacer bounds catch-up speed and DROPS big
    // backlogs by shifting the clock — a stall never becomes a fast-forward.
    const now = this.now();
    const frameBefore = session.frame;
    // Timesync: asymmetric stalls skew the peers' locally shifted clocks;
    // re-align to the input stream (skip the noisy first second of a match).
    if (frameBefore > 60 && this.opts.transport.peerSlots.length > 0) {
      let maxRtt = 0;
      for (const slot of this.opts.transport.peerSlots) {
        maxRtt = Math.max(maxRtt, this.opts.transport.stats(slot).rttMs);
      }
      const lead = estimateFrameLead(
        frameBefore,
        session.remoteInputFrontier,
        session.stats.inputDelayFrames,
        maxRtt,
      );
      this.pacer.sync(this.clock, lead);
    }
    const steps = this.pacer.plan(this.clock, now, frameBefore);
    if (steps > 0) session.pump(steps);
    else session.flush();
    if (this.inner?.onlineLevelEnded) {
      if (!this.locallyEnded && session.confirmedFrame >= session.frame - 1) {
        this.locallyEnded = true;
        this.opts.onLevelEnd?.(this.inner.onlineLevelResult());
      }
      return;
    }
    this.pacer.observe(steps, frameBefore, session.frame);
    this.syncStallBanner();
    this.logDiagnostics(session);
  }

  render(game: Game, alpha: number): void {
    this.pacer.onRender();
    this.inner?.render(game, alpha);
  }

  private now(): number {
    return this.opts.nowMs?.() ?? Date.now();
  }

  stoppedLevelResult(): LevelEndResult | null {
    if (!this.inner) return null;
    this.stopped = true;
    this.session?.settleConfirmed();
    return this.inner.onlineLevelResult(true);
  }

  toggleHelp(): void {
    if (this.help) this.closeHelp();
    else if (this.menuRoot) {
      if (this.menuButtons.some((item) => item.disabled)) return;
      this.helpAfterResume = true;
      this.resumeFromMenu();
    } else if (this.inner && !this.reconnectPaused && !this.bannerRoot && !this.locallyEnded) {
      this.openHelp();
    }
  }

  private openHelp(): void {
    const game = this.game;
    if (!game || this.help) return;
    const help = new ControlsScreen();
    this.help = help;
    // Keep the match at the top of the screen stack so it keeps pumping.
    help.enter(game);
    const root = document.querySelector<HTMLElement>('#ui > .bf-controls-page:last-child');
    if (!root) return;
    const note = el('p', 'bf-hint');
    note.textContent = 'The fight keeps going while you read.';
    note.style.color = 'white';
    note.style.fontSize = 'var(--fs-body)';
    note.style.margin = '0';
    root.querySelector('.bf-topbar')?.after(note);
    // The same Back click is used by Esc, controller B and the on-screen button.
    root.querySelector('.bf-back')?.addEventListener('click', (event) => {
      event.stopImmediatePropagation();
      this.closeHelp();
    }, { capture: true });
  }

  private closeHelp(): void {
    if (!this.game || !this.help) return;
    this.help.exit(this.game);
    this.help = null;
    this.restoreTouchControlsIfClear();
  }

  /** Live net diagnostics for the HUD / lobby debug / console. */
  get stats(): NetDiagnostics | null {
    const session = this.session;
    if (!session) return null;
    return {
      rollback: session.stats,
      pacer: this.pacer.stats,
      peers: this.opts.transport.peerSlots.map((slot) => {
        const peer = this.opts.transport.stats(slot);
        return { slot, path: peer.path, rttMs: peer.rttMs, jitterMs: peer.jitterMs, connected: peer.connected };
      }),
    };
  }

  /** ~Every 10s: one console line a phone playtest can be diagnosed from. */
  private logDiagnostics(session: RollbackSession): void {
    if (session.frame < this.nextLogFrame) return;
    this.nextLogFrame = session.frame + 600;
    const s = session.stats;
    const peers = this.opts.transport.peerSlots
      .map((slot) => {
        const peer = this.opts.transport.stats(slot);
        return `p${slot}:${peer.path}${peer.connected ? '' : '!'} ${Math.round(peer.rttMs)}ms±${Math.round(peer.jitterMs)}`;
      })
      .join(' ');
    console.info(
      `[net] f=${s.frame} conf=${s.confirmedFrame} ${peers} rollbacks=${s.rollbacks} `
      + `resim=${s.resimmedFrames} stalls=${s.stalledFrames} shifted=${this.pacer.stats.clockShiftFrames}f `
      + `sync=${this.pacer.stats.syncNudges} desyncs=${s.desyncs}`,
    );
  }

  /** Room server calls this after a paused player resumes their session. */
  repairConnections(): void {
    this.session?.repairConnections();
  }

  pauseForReconnect(pausedAt: number): void {
    if (this.reconnectPaused) return;
    this.reconnectPaused = true;
    this.clock.pause(pausedAt);
  }

  resumeAfterReconnect(pausedAt: number, resumedAt: number): void {
    this.onMatchResumed(pausedAt, resumedAt);
  }

  onMatchPaused(info: {
    pausedAt: number;
    isLocal: boolean;
    reason: 'menu' | 'connection';
    nickname: string;
  }): void {
    this.pauseForReconnect(info.pausedAt);
    if (info.reason === 'menu' && info.isLocal) {
      this.removeBanner();
      return;
    }
    // A connection pause supersedes the local pause menu (e.g. RESUME was
    // pressed while the other player is disconnected — the room stays paused).
    this.closeHelp();
    if (info.reason === 'connection') {
      this.helpAfterResume = false;
      this.removeMenu();
    }
    const subtitle = info.reason === 'menu'
      ? `${info.nickname} paused the fight`
      : info.isLocal
        ? 'Reconnecting…'
        : `${info.nickname} is reconnecting…`;
    this.showBanner(subtitle);
  }

  onMatchResumed(pausedAt: number, resumedAt: number): void {
    this.clock.resume(pausedAt, resumedAt);
    this.session?.repairConnections();
    this.reconnectPaused = false;
    this.removeBanner();
    this.removeMenu();
    if (this.helpAfterResume) {
      this.helpAfterResume = false;
      this.openHelp();
    }
  }

  private showMenu(game: Game): void {
    if (this.menuRoot) return;
    game.input.setGameplayControlsActive(false);
    const root = uiRoot('bf-modal-backdrop');
    this.menuRoot = root;
    const panel = el('div', 'bf-panel', root);
    el('h1', 'bf-title', panel).textContent = 'PAUSED';

    const col = el('div', 'bf-button-col', panel);
    const resume = button('RESUME', () => this.resumeFromMenu(), 'bf-button bf-button-green', col);
    const sound = button(
      game.audio.muted ? 'SOUND: OFF' : 'SOUND: ON',
      () => {
        const muted = !game.audio.muted;
        game.audio.setMuted(muted);
        game.save.settings.muted = muted;
        game.persist();
        sound.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
      },
      'bf-button',
      col,
    );
    addAudioControls(game, col);
    const help = button('HOW TO PLAY', () => this.toggleHelp(), 'bf-button', col);
    const endGame = button(
      'END GAME',
      () => {
        for (const menuButton of this.menuButtons) menuButton.disabled = true;
        this.opts.actions?.forfeitMatch();
      },
      'bf-button bf-button-red',
      col,
    );
    this.menuButtons = [resume, sound, endGame, help];
    events.emit('ui', { kind: 'confirm' });
  }

  private resumeFromMenu(): void {
    if (!this.menuRoot || !this.opts.actions) return;
    if (this.menuButtons.some((menuButton) => menuButton.disabled)) return;
    // Keep the menu up until the server confirms (onMatchResumed removes it):
    // if the other player is disconnected the room STAYS paused, and removing
    // the menu now would strand this player on a frozen fight with no UI.
    const [resume, sound] = this.menuButtons;
    if (resume) {
      resume.disabled = true;
      resume.textContent = 'RESUMING…';
    }
    if (sound) sound.disabled = true;
    // END GAME stays enabled — always an exit even if the resume never lands.
    this.opts.actions.resumeMatch();
  }

  /** Connection-hiccup banner while the rollback window is exhausted. */
  private syncStallBanner(): void {
    const stalled = this.pacer.connectionStalled;
    if (stalled && !this.stallBannerActive && !this.menuRoot && !this.bannerRoot && !this.help) {
      this.showBanner('Connection hiccup — hang tight!', 'HOLD ON!');
      this.stallBannerActive = true;
      console.info(`[net] stall: waiting for remote inputs at frame ${this.session?.frame}`);
    } else if (!stalled && this.stallBannerActive) {
      this.stallBannerActive = false;
      this.removeBanner();
      console.info(
        `[net] stall recovered at frame ${this.session?.frame} `
        + `(clock shifted ${this.pacer.stats.clockShiftFrames}f total instead of fast-forwarding)`,
      );
    }
  }

  private showBanner(subtitle: string, titleText = 'PAUSED'): void {
    const game = this.game;
    if (!game) return;
    this.removeBanner();
    game.input.setGameplayControlsActive(false);
    const root = uiRoot('bf-modal-backdrop');
    this.bannerRoot = root;
    const panel = el('div', 'bf-panel', root);
    const title = el('h1', 'bf-title', panel);
    title.textContent = titleText;
    title.style.fontSize = 'clamp(42px, 9vw, 72px)';
    const copy = el('p', '', panel);
    copy.textContent = subtitle;
    copy.style.margin = '0';
    copy.style.fontSize = '16px';
    copy.style.fontWeight = '700';
  }

  private removeMenu(): void {
    this.menuRoot?.remove();
    this.menuRoot = null;
    this.menuButtons = [];
    this.restoreTouchControlsIfClear();
  }

  private removeBanner(): void {
    this.bannerRoot?.remove();
    this.bannerRoot = null;
    this.stallBannerActive = false;
    this.restoreTouchControlsIfClear();
  }

  private restoreTouchControlsIfClear(): void {
    if (!this.menuRoot && !this.bannerRoot && !this.help && this.inner) this.game?.input.setGameplayControlsActive(true);
  }
}
