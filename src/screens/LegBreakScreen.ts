import { bossById } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { MODES, MODE_TUNING } from '../data/modes';
import { stageById } from '../data/stages';
import type { StageTheme } from '../data/types';
import type { Game } from '../Game';
import type { LegInfo } from '../flowModes';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { calmMotion, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { ROAD_PLACES } from '../ui/modePages';
import { MOTION } from '../ui/motion';
import { bossFootprint, fighterFootprint, heartRow } from '../ui/pageScene';
import { bossShot, fighterShot, photoNow, SHOW_SIZE } from '../ui/portraits';
import type { Screen } from './Screen';
import '../ui/pages.css';

/** How tall the stage draws every fighter, in its own units (see menuStage). */
const STAGE_TALL = 2.35 * 0.72;

/**
 * Between two fights of a run, a face-off: your fighter big and alive in
 * their look on the left, the next foe across from them at its real size
 * to yours (a boss towers over you, rising from below the screen), the
 * run's stops as a path of medals over the top, your lives as hearts at
 * your feet, and one button where a thumb expects it.
 */
export class LegBreakScreen implements Screen {
  private root: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private timers: number[] = [];
  /** Lays the foe out again from where the stage draws your fighter. */
  private placeFoe: (() => void) | undefined;
  private placed = false;

  constructor(
    private readonly info: LegInfo,
    private readonly proceed: () => void,
    private readonly onBack: () => void,
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const { info } = this;
    const calm = calmMotion(game);
    const boss = info.nextBoss;
    const bossStage = boss ? LEVELS.find(({ bossId }) => bossId === boss)?.stageId : undefined;
    const theme: StageTheme = bossStage ? stageById(bossStage).theme
      : info.mode === 'road' ? ROAD_PLACES[Math.min(ROAD_PLACES.length, info.nextLeg) - 1]! : 'volcano';
    const root = this.root = menuRoot(game, 'bf-pages bf-leg-break', theme);
    topBar(root, { title: MODES[info.mode].name, onBack: this.onBack });

    const body = el('div', 'bf-break-body', root);
    body.dataset.scene = '';

    // The run so far: a medal for each stop, won, next and still to come.
    const path = el('ol', 'bf-break-path', body);
    path.setAttribute('aria-label', `Fight ${info.nextLeg} of ${info.totalLegs}`);
    for (let leg = 1; leg <= info.totalLegs; leg += 1) {
      const state = leg < info.nextLeg ? 'won' : leg === info.nextLeg ? 'next' : 'ahead';
      const medal = el('li', `bf-break-medal bf-break-medal-${state}`, path);
      medal.setAttribute('aria-label', `Fight ${leg}: ${state === 'won' ? 'won' : state === 'next' ? 'next' : 'to come'}`);
      const face = el('span', 'bf-break-medal-face', medal);
      if (state === 'won') icon('check', 'bf-break-medal-icon', face);
      else el('b', '', face).textContent = String(leg);
      if (state === 'next') el('span', 'bf-break-medal-tag', medal).textContent = 'NEXT';
    }

    // You: live, in your look, idling and now and then flexing.
    const youId = info.previous.characterId;
    const hero = el('div', 'bf-break-hero', body);
    hero.setAttribute('aria-hidden', 'true');
    const stage = this.stage = new MenuStage(hero, { calm, span: 1.2, drawsPast: true });
    // A smaller plinth than the menus': the camera is close here, and the whole plinth shows under the fighter.
    stage.fighter(youId, { pose: 'idle', fidget: true, ring: true, plinth: 0.72, turn: -0.6, skin: game.save.skins[youId] });
    const lives = el('div', 'bf-scene-badge bf-break-lives', body);
    heartRow(lives, info.stocks);
    el('span', 'bf-scene-badge-value', lives).textContent = `Start with ${info.stocks} ${info.stocks === 1 ? 'life' : 'lives'}`;

    // The foe across from you, at its real size to yours.
    const leg = info.mode === 'road' ? MODE_TUNING.road.legs[info.nextLeg - 1] : undefined;
    const count = boss ? 1 : leg && (leg.kind === 'ffa' || leg.kind === 'team') ? 2 : 1;
    const you = fighterFootprint(youId);
    const print = boss ? bossFootprint(boss) : fighterFootprint('grim');
    const foes = el('div', `bf-break-foes${boss ? ' bf-break-foes-boss' : ''}`, body);
    foes.dataset.scene = '';
    for (let index = 0; index < count; index += 1) {
      const foe = el('img', `bf-break-foe${boss ? '' : ' bf-break-unknown'}`, foes);
      foe.alt = boss ? bossById(boss).name : 'A fighter you have not met yet';
      foe.draggable = false;
      // In the first frame: the foe rises in its turn with the rest, never late.
      photoNow(foe, () => boss ? bossShot(boss, SHOW_SIZE) : fighterShot('grim'));
      if (!boss) el('b', 'bf-setup-cpu-mark bf-break-mark', foes).textContent = '?';
    }
    // Sized from where the stage stands your fighter: one world unit is the
    // same number of pixels for both of you.
    this.placeFoe = () => {
      stage.measure();
      const feet = stage.project(0, 0);
      const head = stage.project(0, STAGE_TALL);
      if (!feet || !head) return;
      const unit = (feet.y - head.y) / you.height;
      const box = hero.getBoundingClientRect();
      const page = body.getBoundingClientRect();
      body.style.setProperty('--foe-side', `${(print.side * unit).toFixed(1)}px`);
      body.style.setProperty('--foe-under', `${(print.under * unit).toFixed(1)}px`);
      body.style.setProperty('--feet', `${(box.top - page.top + feet.y).toFixed(1)}px`);
      body.style.setProperty('--you-x', `${(box.left - page.left + feet.x).toFixed(1)}px`);
    };
    this.placeFoe();

    // The call lands with a slam, then moves up out of the way.
    const words = el('div', 'bf-break-words', body);
    const call = el('h2', 'bf-break-call', words);
    call.textContent = info.retry ? 'Rematch!' : info.mode === 'road' ? 'Fight won!' : 'Boss beaten!';
    const nextFight = boss ? bossById(boss).name : `Fight ${info.nextLeg} of ${info.totalLegs}`;
    el('p', 'bf-break-next', words).textContent = info.retry ? `Try ${nextFight} again.` : `Up next: ${nextFight}`;
    if (calm) words.classList.add('bf-break-words-rest');
    else this.timers.push(window.setTimeout(() => words.classList.add('bf-break-words-rest'), MOTION.enter + MOTION.say));

    const actions = el('div', 'bf-page-actions bf-break-actions', root);
    const next = menuButton(info.retry ? 'TRY AGAIN ▶' : 'NEXT FIGHT ▶', () => {
      next.disabled = true;
      this.proceed();
    }, { tone: 'go', size: 'xl', parent: actions });
    next.dataset.menuFirst = '';
  }

  onResize(): void { this.placeFoe?.(); }

  exit(): void {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers = [];
    this.placeFoe = undefined;
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
  }

  update(_game: Game, dt: number): void { this.stage?.update(dt); }
  render(): void {
    this.stage?.render();
    // Once more after the first frame, when the page's fonts and sizes have settled.
    if (!this.placed && this.placeFoe) {
      this.placed = true;
      this.placeFoe();
    }
  }
}
