import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { WEAPONS } from '../data/weapons';
import { showIntro } from '../ui/marketIntro';
import { events } from '../core/events';
import type { Game } from '../Game';
import { button, el } from '../ui/dom';
import { MenuStage } from '../ui/menuStage';
import { swallowPressClick } from '../ui/pressClick';
import { calmMotion, menuButton, menuRoot } from '../ui/menuKit';
import { applyUpdate, updateAvailable } from '../updates';
import { warmMapPictures } from './LevelMapScreen';
import { warmHubPictures } from './ModeSelectScreen';
import type { Screen } from './Screen';

/**
 * Title screen: the logo large over a painted stage, the three starter
 * fighters standing big on their plinths, and one button, PLAY. It opens
 * as a short show (the logo slams in word by word, the fighters pop up one
 * after another, PLAY bounces in last) and then holds. A tap anywhere (or
 * any key) plays at once, even mid-show; that first tap is the one that
 * unlocks sound.
 */
/** Seconds into the title before the hub's and the map's pictures are taken, after the logo and fighters have landed. */
const WARM_AFTER = 1.8;

export class TitleScreen implements Screen {
  private root: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private t = 0;
  private started = false;
  private watch?: () => void;

  private start = (): void => {
    if (this.started) return;
    if (this.watch) return this.watch();
    this.started = true;
    events.emit('ui', { kind: 'confirm' });
    this.onPlay();
  };
  /** The hub's pictures are taken once the title's own show is over. */
  private warmed = false;

  constructor(private readonly onPlay: () => void) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const root = menuRoot(game, 'bf-title-screen', 'finale');
    this.root = root;

    const logo = el('div', 'bf-title-logo', root);
    logo.dataset.content = '';
    const mark = el('div', 'bf-logo', logo);
    mark.innerHTML = PISTOL_SVG;
    const word = el('div', 'bf-logo-word', logo);
    word.innerHTML = '<span class="bf-logo-big">BIG</span> <span class="bf-logo-fight">FIGHT</span>';
    el('div', 'bf-title-kicker', logo).textContent = '1-4 PLAYERS · PLATFORM FIGHTER';

    const stageBox = el('div', 'bf-title-stage', root);
    stageBox.dataset.content = '';
    this.stage = new MenuStage(stageBox, { calm: calmMotion(game), span: 4.2, drawsPast: true });
    // After the logo lands, the three step up one by one, the middle one last and biggest.
    this.stage.fighter('kaze', { x: -1.55, plinth: 0.74, turn: 0.42, phase: 0.6, delay: 0.55 });
    this.stage.fighter('grim', { x: 1.6, plinth: 0.74, turn: -0.42, phase: 3.1, delay: 0.7 });
    this.stage.fighter('volt', { x: 0, scale: 1.025, plinth: 0.78, turn: 0.12, phase: 1.9, delay: 0.85, fidget: true });

    const play = menuButton('PLAY', this.start, { tone: 'hot', size: 'xl', className: 'bf-title-play', parent: root });
    play.setAttribute('aria-label', 'Play');
    // One tap enables audio and opens the actual replay on a private preview.
    // Returning leaves PLAY and the player's inventory just as they were.
    if (import.meta.env.VITE_ARENA_PREVIEW === '1') {
      const id = new URLSearchParams(location.search).get('intro');
      const shelves = { fighters: CHARACTERS, sidekicks: SIDEKICKS, weapons: WEAPONS };
      for (const shelf of Object.keys(shelves) as (keyof typeof shelves)[]) {
        const item = shelves[shelf].find(def => def.id === id);
        if (!item) continue;
        const label = play.querySelector('.bf-btn-label')!;
        label.textContent = 'WATCH INTRO';
        play.setAttribute('aria-label', 'Watch ' + item.name);
        this.watch = () => {
          this.watch = undefined;
          label.textContent = 'PLAY';
          play.setAttribute('aria-label', 'Play');
          showIntro(game, root, this.stage!, play, shelf, { ...item, line: item.tagline }, false);
        };
      }
    }
    root.addEventListener('pointerdown', () => {
      if (this.started) return;
      // The press is still down when the next page appears: its click must not pick a card there.
      swallowPressClick();
      this.start();
    });
    events.emit('music', { mood: 'menu' });

    // Quiet update check: a one-tap refresh beats force-quitting the webapp
    // (save data survives the reload untouched).
    void updateAvailable().then((available) => {
      if (!available || !this.root) return;
      const updateBtn = button('UPDATE', () => applyUpdate(), 'bf-btn bf-btn-sun bf-btn-md bf-update-pill', this.root);
      updateBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    });
  }

  exit(): void {
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
  }

  update(game: Game, dt: number): void {
    this.t += dt;
    if (!this.warmed && this.t > WARM_AFTER) {
      this.warmed = true;
      warmHubPictures(game.save);
      warmMapPictures();
    }
    this.stage?.update(dt);
    // Keyboard start.
    if (game.input.state.anyPressed && this.t > 0.5) this.start();
  }

  render(): void {
    this.stage?.render();
  }
}

/** Friendly cartoon pistol: chunky rounded shapes, thick outline, star muzzle. */
const PISTOL_SVG = `
<svg viewBox="0 0 240 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <g stroke="#1d1236" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
    <rect x="18" y="38" width="170" height="42" rx="20" fill="#4ab0ff"/>
    <rect x="30" y="46" width="120" height="12" rx="6" fill="#8fd3ff" stroke="none"/>
    <path d="M60 78 L118 78 L106 122 Q102 132 90 130 L66 126 Q56 124 58 112 Z" fill="#ffc93e"/>
    <rect x="96" y="74" width="42" height="26" rx="12" fill="#3a8fe0"/>
    <path d="M112 84 q10 16 0 24" fill="none"/>
    <circle cx="196" cy="59" r="14" fill="#ff5a8a"/>
  </g>
  <g fill="#fff27a" stroke="#1d1236" stroke-width="5" stroke-linejoin="round">
    <path d="M212 59 l14 -8 -6 12 16 2 -16 6 8 12 -15 -6 -2 15 -7 -14 -12 8 6 -13 z"/>
  </g>
</svg>`;
