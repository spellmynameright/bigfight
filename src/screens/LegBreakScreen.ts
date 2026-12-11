import { bossById } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { MODES, MODE_TUNING } from '../data/modes';
import { stageById } from '../data/stages';
import type { StageTheme } from '../data/types';
import type { Game } from '../Game';
import type { LegInfo } from '../flowModes';
import { el } from '../ui/dom';
import { menuButton, menuRoot, topBar } from '../ui/menuKit';
import { ROAD_PLACES } from '../ui/modePages';
import { bossFootprint, fighterFootprint, heartRow, standing } from '../ui/pageScene';
import { bossShot, fighterShot } from '../ui/portraits';
import type { Screen } from './Screen';
import '../ui/pages.css';

/**
 * Between two fights of a run: your fighter facing the next foe in the place
 * the next fight happens, the lives you start it with, and one button.
 */
export class LegBreakScreen implements Screen {
  private root: HTMLElement | null = null;

  constructor(
    private readonly info: LegInfo,
    private readonly proceed: () => void,
    private readonly onBack: () => void,
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const { info } = this;
    const boss = info.nextBoss;
    const bossStage = boss ? LEVELS.find(({ bossId }) => bossId === boss)?.stageId : undefined;
    const theme: StageTheme = bossStage ? stageById(bossStage).theme
      : info.mode === 'road' ? ROAD_PLACES[Math.min(ROAD_PLACES.length, info.nextLeg) - 1]! : 'volcano';
    const root = this.root = menuRoot(game, 'bf-pages bf-leg-break', theme);
    topBar(root, { title: MODES[info.mode].name, onBack: this.onBack });

    const body = el('div', 'bf-break-body', root);
    const words = el('div', 'bf-break-words', body);
    el('h2', 'bf-break-call', words).textContent = info.retry ? 'Rematch!' : info.mode === 'road' ? 'Fight won!' : 'Boss beaten!';
    const nextFight = boss ? bossById(boss).name : `Fight ${info.nextLeg} of ${info.totalLegs}`;
    el('p', 'bf-setup-line', words).textContent = info.retry ? `Try ${nextFight} again.` : `Up next: ${nextFight}`;
    const lives = el('div', 'bf-scene-badge bf-break-lives', words);
    el('span', 'bf-scene-badge-value', lives).textContent = `Start with ${info.stocks} ${info.stocks === 1 ? 'life' : 'lives'}`;
    heartRow(lives, info.stocks);

    // You on the left, facing the next foe; fighters still to meet are dark.
    // A boss keeps its size to yours up to a little under twice your height,
    // so you stay big enough to see beside the biggest one.
    const scene = el('div', 'bf-break-scene', body);
    scene.dataset.scene = '';
    const leg = info.mode === 'road' ? MODE_TUNING.road.legs[info.nextLeg - 1] : undefined;
    const foes = boss ? 1 : leg && (leg.kind === 'ffa' || leg.kind === 'team') ? 2 : 1;
    const you = fighterFootprint(info.previous.characterId);
    const foe = boss ? bossFootprint(boss) : fighterFootprint('grim');
    const grow = Math.min(1, (you.height * 1.7) / foe.height);
    const tallest = Math.max(you.height, foe.height * grow);
    const across = you.side + foe.side * grow * foes + 0.8;
    scene.style.setProperty('--unit', `min(calc(80cqh / ${tallest.toFixed(3)}), calc(90cqw / ${across.toFixed(3)}))`);
    standing(scene, () => fighterShot(info.previous.characterId), you, 'var(--unit)', 'bf-break-you');
    el('b', 'bf-setup-vs bf-break-vs', scene).textContent = 'VS';
    const side = el('span', 'bf-break-foes', scene);
    for (let index = 0; index < foes; index += 1) {
      const figure = standing(side, () => boss ? bossShot(boss) : fighterShot('grim'), foe, `calc(var(--unit) * ${grow.toFixed(3)})`, boss ? 'bf-break-boss' : 'bf-break-unknown');
      if (!boss) el('b', 'bf-setup-cpu-mark bf-break-mark', figure).textContent = '?';
    }

    const actions = el('div', 'bf-page-actions bf-break-actions', root);
    const next = menuButton(info.retry ? 'TRY AGAIN ▶' : 'NEXT FIGHT ▶', () => {
      next.disabled = true;
      this.proceed();
    }, { tone: 'go', size: 'xl', parent: actions });
  }

  exit(): void { this.root?.remove(); this.root = null; }
  update(): void {}
}
