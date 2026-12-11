import { addAudioControls } from '../audio/controls';
import { events } from '../core/events';
import type { Game } from '../Game';
import { button, el, uiRoot } from '../ui/dom';
import '../ui/hud/controls.css';
import { ControlsScreen } from './ControlsScreen';
import type { Screen } from './Screen';
import { SettingsScreen } from './SettingsScreen';

/**
 * Pause overlay (pushed on top of GameplayScreen): big thumb-sized buttons to
 * resume, see the controls, open settings, restart or quit, plus the sound
 * switch and volume. The gameplay screen below keeps rendering, frozen.
 */
export class PauseOverlay implements Screen {
  readonly isOverlay = true;
  private root: HTMLElement | null = null;

  constructor(
    private readonly callbacks: {
      onRestart: () => void;
      onQuit: () => void;
    },
  ) {}

  enter(game: Game): void {
    // The touch layer sits above #ui: hide it so pause buttons are tappable.
    game.input.setGameplayControlsActive(false);
    this.root = uiRoot('bf-modal-backdrop cp');
    const panel = el('div', 'bf-panel cp-panel', this.root);
    el('h1', 'bf-title', panel).textContent = 'PAUSED';

    const body = el('div', 'cp-body', panel);
    const main = el('div', 'cp-main', body);
    button('RESUME', () => game.screens.pop(), 'bf-button bf-button-green cp-btn cp-resume', main);
    button('CONTROLS', () => game.screens.push(new ControlsScreen()), 'bf-button bf-button-yellow cp-btn', main);
    button(
      'SETTINGS',
      // A progress reset from here leaves the fight below out of date: quit to the map.
      () => game.screens.push(new SettingsScreen(() => game.screens.pop(), () => this.callbacks.onQuit())),
      'bf-button cp-btn',
      main,
    );
    button('RESTART LEVEL', () => this.callbacks.onRestart(), 'bf-button cp-btn', main);
    button('QUIT TO MAP', () => this.callbacks.onQuit(), 'bf-button bf-button-red cp-btn', main);

    const side = el('div', 'cp-side', body);
    // The switch says how the sound is now; pressing it changes it.
    const soundLabel = (): string => (game.audio.muted ? 'SOUND: OFF' : 'SOUND: ON');
    const soundBtn = button(
      soundLabel(),
      () => {
        const muted = !game.audio.muted;
        game.audio.setMuted(muted);
        game.save.settings.muted = muted;
        game.persist();
        soundBtn.textContent = soundLabel();
      },
      'bf-button cp-btn cp-sound',
      side,
    );
    addAudioControls(game, side);
    events.emit('ui', { kind: 'confirm' });
  }

  exit(game: Game): void {
    // Restore controls for the gameplay screen below (its own exit re-hides
    // them if we're quitting out).
    game.input.setGameplayControlsActive(true);
    this.root?.remove();
    this.root = null;
  }

  update(game: Game): void {
    if (game.input.state.pausePressed) game.screens.pop();
  }
}
