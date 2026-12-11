import { events } from '../core/events';
import type { BossId } from '../data/types';
import { TROPHIES } from '../data/trophies';
import type { Game } from '../Game';
import { starTotals } from '../progress/medals';
import { isModeUnlocked, modeUnlockHint } from '../progression';
import { plateUrl } from '../stages/plates';
import { el } from '../ui/dom';
import { HUB_MODES, type HubMode } from '../ui/hubModes';
import { icon } from '../ui/icons';
import { counter, counterWords, formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { modeRoute } from '../ui/modeRoutes';
import type { HubSceneId } from '../ui/hubScenes';
import { bossShot, enemyShot, fighterShot, hubScene, photoInto } from '../ui/portraits';
import type { Screen } from './Screen';

/**
 * The hub, "PICK YOUR FIGHT": one big illustrated card per way to play,
 * Campaign the biggest. A card is drawn only for a mode that has a route;
 * a locked mode shows its lock and how to open it, and cannot be started.
 * The top strip carries gold, stars and trophies, and the ways to the
 * market and settings.
 */
export class ModeSelectScreen implements Screen {
  private root: HTMLElement | null = null;
  private picked = false;

  constructor(
    private readonly callbacks: {
      onBack: () => void;
      onSettings: () => void;
      onMarket: () => void;
      onStars: () => void;
      onTrophies: () => void;
      onFighters: () => void;
    },
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const root = menuRoot(game, 'bf-mode-screen', 'rooftop');
    this.root = root;
    const { right } = topBar(root, { title: 'PICK YOUR FIGHT', onBack: this.callbacks.onBack, backLabel: 'Back to the title' });

    const stars = starTotals(game.save);
    const trophies = TROPHIES.filter((tile) => tile.done(game.save)).length;
    const counters = el('div', 'bf-counters', right);
    counter(counters, 'gold', formatCount(game.save.gold), 'Gold');
    const link = (name: string, label: string, count: string, open: () => void) => {
      const button = menuButton(count, () => {
        events.emit('ui', { kind: 'confirm' });
        open();
      }, { tone: 'plain', iconName: name, parent: counters, className: 'bf-hub-counter' });
      button.setAttribute('aria-label', count === label ? label : `${label} ${count}`);
      if (count !== label) counterWords(button, label);
    };
    link('star', 'Stars', `${stars.earned}/${stars.possible}`, this.callbacks.onStars);
    link('trophy', 'Trophies', `${trophies}/${TROPHIES.length}`, this.callbacks.onTrophies);
    link('crown', 'Fighters', 'Fighters', this.callbacks.onFighters);
    menuButton('MARKET', () => {
      events.emit('ui', { kind: 'confirm' });
      this.callbacks.onMarket();
    }, { tone: 'sun', iconName: 'shop', parent: right, className: 'bf-topbar-action' });
    const settings = menuButton('', () => {
      events.emit('ui', { kind: 'confirm' });
      this.callbacks.onSettings();
    }, { tone: 'plain', iconName: 'gear', parent: right, className: 'bf-icon-button' });
    settings.setAttribute('aria-label', 'Settings');

    const modes = HUB_MODES.filter((mode) => modeRoute(mode.id));
    const grid = el('div', 'bf-hub', root);
    grid.dataset.count = String(modes.length);
    modes.forEach((mode, index) => this.card(grid, game, mode, index));

    events.emit('music', { mood: 'menu' });
  }

  private card(parent: HTMLElement, game: Game, mode: HubMode, index: number): void {
    const locked = !isModeUnlocked(mode.id, game.save);
    const card = el('button', `bf-mode-card bf-mode-${mode.id}${locked ? ' bf-mode-locked' : ''}`, parent);
    card.type = 'button';
    card.dataset.mode = mode.id;
    card.dataset.content = '';
    card.style.setProperty('--card', mode.color);
    card.style.setProperty('--i', String(index));
    if (locked) card.setAttribute('aria-disabled', 'true');

    const art = el('span', 'bf-mode-art', card);
    const plate = el('img', 'bf-mode-plate', art);
    plate.alt = '';
    plate.draggable = false;
    plate.src = plateUrl(mode.theme, 'far');
    const heroes = el('span', `bf-mode-heroes bf-mode-heroes-${mode.art.length}`, art);
    for (const piece of mode.art) {
      const image = el('img', piece.kind === 'scene' ? 'bf-mode-hero bf-mode-scene' : 'bf-mode-hero', heroes);
      image.alt = '';
      image.draggable = false;
      photoInto(image, () => {
        if (piece.kind === 'scene') return hubScene(piece.id as HubSceneId);
        if (piece.kind === 'boss') return bossShot(piece.id as BossId);
        if (piece.kind === 'enemy') return enemyShot(piece.id);
        return fighterShot(piece.id);
      });
    }

    const words = el('span', 'bf-mode-words', card);
    el('span', 'bf-mode-chip', words).textContent = mode.players;
    el('span', 'bf-mode-name', words).textContent = mode.name;
    el('span', 'bf-mode-line', words).textContent = mode.line;
    if (locked) {
      const lock = el('span', 'bf-mode-lock', card);
      icon('lock', 'bf-mode-lock-icon', lock);
      el('span', 'bf-mode-lock-hint', lock).textContent = modeUnlockHint(mode.id) || 'Keep playing to open it.';
    }

    card.addEventListener('click', () => {
      if (locked) {
        events.emit('ui', { kind: 'error' });
        card.classList.remove('bf-shake');
        void card.offsetWidth;
        card.classList.add('bf-shake');
        return;
      }
      const start = modeRoute(mode.id);
      if (this.picked || !start) return;
      this.picked = true;
      events.emit('ui', { kind: 'confirm' });
      start(game);
    });
  }

  exit(): void {
    this.root?.remove();
    this.root = null;
  }

  update(): void {}
}
