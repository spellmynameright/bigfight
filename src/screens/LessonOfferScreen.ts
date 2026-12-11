import * as THREE from 'three';
import { el } from '../ui/dom';
import { calmMotion, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { enemyShot, photoInto } from '../ui/portraits';
import type { Game } from '../Game';
import type { Screen } from './Screen';
import '../ui/pages.css';

/** Where Volt stands on the stage, in stage units. */
const VOLT_X = -0.45;

/**
 * The roof deck the lesson happens on, drawn edge to edge: the top the
 * fighters stand on, its lit edge and the wall below. Stretched to fit.
 */
const ROOF = `<svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
  <defs>
    <linearGradient id="bf-roof-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b8a9e6"/><stop offset="1" stop-color="#d8cef6"/></linearGradient>
    <linearGradient id="bf-roof-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b58a8"/><stop offset="1" stop-color="#2f2457"/></linearGradient>
  </defs>
  <rect x="0" y="0" width="1000" height="10" fill="#8c79c9"/>
  <rect x="0" y="10" width="1000" height="112" fill="url(#bf-roof-top)"/>
  <g stroke="#8c79c9" stroke-opacity="0.55" stroke-width="2" vector-effect="non-scaling-stroke">
    ${Array.from({ length: 21 }, (_, i) => `<line x1="${500 + (i - 10) * 52}" y1="10" x2="${500 + (i - 10) * 66}" y2="122"/>`).join('')}
    <line x1="0" y1="48" x2="1000" y2="48"/>
    <line x1="0" y1="88" x2="1000" y2="88"/>
  </g>
  <rect x="0" y="122" width="1000" height="12" fill="#f3eeff"/>
  <rect x="0" y="134" width="1000" height="6" fill="#42dafa"/>
  <rect x="0" y="140" width="1000" height="160" fill="url(#bf-roof-wall)"/>
  <g stroke="#1d1236" stroke-opacity="0.35" stroke-width="3" vector-effect="non-scaling-stroke">
    ${Array.from({ length: 7 }, (_, i) => `<line x1="${(i + 1) * 125}" y1="140" x2="${(i + 1) * 125}" y2="300"/>`).join('')}
  </g>
</svg>`;

const feet = new THREE.Vector3();

/**
 * The first thing a new player sees: Volt and the bag on the lesson roof,
 * the coach's call in big words, and one loud button to start.
 */
export class LessonOfferScreen implements Screen {
  private root: HTMLElement | null = null;
  private hero: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  /** The window size the roof line was last measured at. */
  private placedFor = '';

  constructor(
    private readonly onLearn: () => void,
    private readonly onSkip: () => void,
    private readonly onBack: () => void,
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const root = this.root = menuRoot(game, 'bf-pages bf-lesson-offer', 'rooftop');
    topBar(root, { title: 'FIRST LESSON', onBack: this.onBack });
    const roof = el('div', 'bf-lesson-roof', root);
    roof.dataset.scene = '';
    roof.innerHTML = ROOF;
    el('span', 'bf-lesson-shadow bf-lesson-shadow-volt', root);
    const body = el('div', 'bf-lesson-body', root);
    const hero = this.hero = el('div', 'bf-lesson-hero', body);
    hero.dataset.scene = '';
    this.stage = new MenuStage(hero, { calm: calmMotion(game), span: 2.2 });
    // Idling with life and the odd cheer, as Volt does on the title and the hub.
    this.stage.fighter('volt', { x: VOLT_X, turn: 0.5, pose: 'idle', fidget: true, ring: false, skin: game.save.skins.volt });
    // This is the same bag the player hits during the lesson.
    const spot = el('span', 'bf-lesson-bag', root);
    spot.dataset.scene = '';
    const bag = el('img', 'bf-lesson-bag-photo', spot);
    bag.alt = '';
    photoInto(bag, () => enemyShot('trainingBag'));
    const coach = el('div', 'bf-lesson-coach', body);
    el('h2', 'bf-lesson-call', coach).textContent = 'Ready, Volt?';
    el('p', 'bf-lesson-line', coach).textContent = 'Learn to jump, hit and send the bag flying.';
    const actions = el('div', 'bf-page-actions bf-lesson-actions', root);
    menuButton('SKIP', this.onSkip, { tone: 'plain', size: 'md', parent: actions, className: 'bf-lesson-skip' });
    const learn = menuButton('LEARN TO FIGHT', this.onLearn, { tone: 'go', size: 'xl', parent: actions, className: 'bf-lesson-go' });
    learn.dataset.menuFirst = '';
  }

  exit(): void {
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.hero = null;
  }

  update(_game: Game, dt: number): void { this.stage?.update(dt); }

  render(): void {
    this.stage?.render();
    this.placeRoof();
  }

  /**
   * Puts the roof's top, the bag and Volt's shadow on the line Volt's feet
   * stand on. The stage's camera frames the fighter by the window's size, so
   * the line is found again only when the size changes.
   */
  private placeRoof(): void {
    const { root, hero, stage } = this;
    if (!root || !hero || !stage) return;
    const size = `${root.clientWidth}x${root.clientHeight}x${hero.clientWidth}x${hero.clientHeight}`;
    if (size === this.placedFor || hero.clientHeight === 0) return;
    this.placedFor = size;
    const box = root.getBoundingClientRect();
    const view = hero.getBoundingClientRect();
    feet.set(VOLT_X, 0, 0).project(stage.camera);
    root.style.setProperty('--feet', `${(view.top - box.top + ((1 - feet.y) / 2) * view.height).toFixed(1)}px`);
    root.style.setProperty('--volt-x', `${(view.left - box.left + ((1 + feet.x) / 2) * view.width).toFixed(1)}px`);
  }
}
