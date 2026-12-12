import { events } from '../core/events';
import type { Game } from '../Game';
import { el, uiRoot } from '../ui/dom';
import { calmMotion, menuButton, topBar } from '../ui/menuKit';
import '../ui/pages.css';
import { ControlsScreen } from './ControlsScreen';
import type { Screen } from './Screen';
import { SettingsScreen } from './SettingsScreen';

export class PauseOverlay implements Screen {
  readonly isOverlay = true;
  private root: HTMLElement | null = null;

  constructor(
    private readonly callbacks: {
      onRestart?: () => void;
      onQuit: () => void;
    },
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    document.documentElement.classList.toggle('bf-calm', calmMotion(game));
    // No sheet: the fight stays in sight behind a light shade.
    const root = this.root = uiRoot('bf-menu bf-pages bf-pause');
    const resume = () => game.screens.pop();
    topBar(root, { title: 'PAUSED' });
    const body = el('div', 'bf-pause-body', root);
    const main = el('div', 'bf-pause-main', body);
    const resumeButton = menuButton('RESUME', resume, { tone: 'go', size: 'lg', parent: main });
    resumeButton.dataset.back = '';
    resumeButton.dataset.menuFirst = '';
    menuButton('CONTROLS', () => game.screens.push(new ControlsScreen()), { tone: 'sun', size: 'lg', parent: main });
    menuButton('SETTINGS', () => game.screens.push(new SettingsScreen(() => game.screens.pop(), this.callbacks.onQuit)), {
      tone: 'sky', size: 'lg', parent: main,
    });
    if (this.callbacks.onRestart) {
      menuButton('RESTART', this.callbacks.onRestart, { tone: 'plain', size: 'lg', parent: main });
    }
    menuButton('QUIT FIGHT', this.callbacks.onQuit, { tone: 'hot', size: 'lg', parent: main });
    const side = el('section', 'bf-pause-sound', body);
    el('h2', 'bf-setup-heading', side).textContent = 'Sound';
    const change = () => {
      game.audio.syncSettings();
      game.persist();
    };
    const soundOn = () => !game.save.settings.muted;
    this.toggle(side, 'Sound', soundOn, () => {
      const muted = soundOn();
      game.save.settings.muted = muted;
      game.audio.setMuted(muted);
      change();
    });
    for (const [key, title] of [['volMusic', 'Music'], ['volSfx', 'Effects'], ['volVoice', 'Voice']] as const) {
      const row = el('div', 'bf-pause-volume', side);
      const value = el('span', '', row);
      const show = () => {
        const percent = Math.round(game.save.settings[key] * 100);
        value.textContent = `${title} ${percent}%`;
        value.style.setProperty('--volume', percent + '%');
      };
      for (const [amount, label] of [[-0.1, '−'], [0.1, '+']] as const) {
        const step = menuButton(label, () => {
          game.save.settings[key] = Math.max(0, Math.min(1, Math.round((game.save.settings[key] + amount) * 100) / 100));
          change();
          show();
        }, { tone: 'plain', size: 'lg', parent: row });
        step.setAttribute('aria-label', `${title} ${amount < 0 ? 'down' : 'up'}`);
      }
      show();
    }
    this.toggle(side, 'Both ears match', () => game.save.settings.monoAudio, () => {
      game.save.settings.monoAudio = !game.save.settings.monoAudio;
      change();
    });
    events.emit('ui', { kind: 'confirm' });
  }

  private toggle(parent: HTMLElement, label: string, read: () => boolean, change: () => void): void {
    const button = menuButton('', () => {
      change();
      show();
    }, { tone: 'plain', size: 'lg', parent, className: 'bf-pause-toggle' });
    const words = button.querySelector('.bf-btn-label')!;
    const show = () => {
      const on = read();
      button.setAttribute('aria-pressed', String(on));
      button.dataset.soundToggle = label === 'Sound' ? 'sound' : 'mono';
      words.textContent = on ? `✓ ${label.toUpperCase()} ON` : `${label.toUpperCase()} OFF`;
    };
    show();
  }

  exit(game: Game): void {
    game.input.setGameplayControlsActive(true);
    this.root?.remove();
    this.root = null;
  }

  update(game: Game): void {
    // P or the controller's Start button can also resume a paused fight.
    if (game.input.state.pausePressed) game.screens.pop();
  }
}
