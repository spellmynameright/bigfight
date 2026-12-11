import { bossById } from '../data/enemies';
import { MODES } from '../data/modes';
import type { Game } from '../Game';
import type { LegInfo } from '../flowModes';
import { el } from '../ui/dom';
import { menuButton, menuRoot, topBar } from '../ui/menuKit';
import { pageBadge, pageHeading, pageImage, pagePanel, pageText } from '../ui/pageCards';
import { bossShot, fighterShot } from '../ui/portraits';
import type { Screen } from './Screen';

export class LegBreakScreen implements Screen {
  private root: HTMLElement | null = null;

  constructor(
    private readonly info: LegInfo,
    private readonly livesLeft: number,
    private readonly proceed: () => void,
    private readonly onBack: () => void,
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const { info } = this;
    const root = this.root = menuRoot(game, 'bf-pages bf-leg-break', info.mode === 'road' ? 'rooftop' : 'volcano');
    topBar(root, { title: MODES[info.mode].name, onBack: this.onBack });
    const body = el('div', 'bf-page-body bf-page-feature', root);
    const boss = info.nextBoss;
    pageImage(body, info.mode === 'road' ? 'rooftop' : 'volcano',
      () => boss ? bossShot(boss) : fighterShot(info.previous.characterId));
    const panel = pagePanel(body, 'bf-page-feature-copy');
    pageHeading(panel, info.retry ? 'Try this fight again' : info.mode === 'road' ? 'Fight won!' : 'Boss beaten!');
    pageText(panel, boss ? `Up next: ${bossById(boss).name}` : `Up next: Fight ${info.nextLeg} of ${info.totalLegs}`);
    pageBadge(panel, 'heart', `${this.livesLeft} ${this.livesLeft === 1 ? 'life' : 'lives'} left`);
    if (info.mode === 'road') pageText(panel, 'Your lives refill for the next fight.');
    const next = menuButton(info.retry ? 'TRY AGAIN ▶' : 'NEXT FIGHT ▶', () => {
      next.disabled = true;
      this.proceed();
    }, { tone: 'go', size: 'lg', parent: panel });
  }

  exit(): void { this.root?.remove(); this.root = null; }
  update(): void {}
}
