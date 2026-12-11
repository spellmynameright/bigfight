import { el } from '../ui/dom';
import { menuButton, menuRoot, topBar } from '../ui/menuKit';
import { pageHeading, pageImage, pagePanel, pageText } from '../ui/pageCards';
import { enemyShot, fighterShot, photoInto } from '../ui/portraits';
import type { Game } from '../Game';
import type { Screen } from './Screen';

export class LessonOfferScreen implements Screen {
  private root: HTMLElement | null = null;

  constructor(
    private readonly onLearn: () => void,
    private readonly onSkip: () => void,
    private readonly onBack: () => void,
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const root = this.root = menuRoot(game, 'bf-pages bf-lesson-offer', 'rooftop');
    topBar(root, { title: 'FIRST LESSON', onBack: this.onBack });
    const body = el('div', 'bf-page-body bf-page-feature', root);
    const art = pageImage(body, 'rooftop', () => fighterShot('volt'));
    art.classList.add('bf-lesson-art');
    const bag = el('img', 'bf-page-portrait bf-lesson-bag', art);
    bag.alt = '';
    // This is the same bag the player hits during the lesson.
    photoInto(bag, () => enemyShot('trainingBag'));
    const panel = pagePanel(body, 'bf-page-feature-copy');
    pageHeading(panel, 'Ready, Volt?');
    pageText(panel, 'Learn to jump, hit and send the bag flying.');
    menuButton('LEARN TO FIGHT', this.onLearn, { tone: 'go', size: 'xl', parent: panel });
    menuButton('SKIP', this.onSkip, { tone: 'plain', size: 'lg', parent: panel });
  }

  exit(): void { this.root?.remove(); this.root = null; }
  update(): void {}
}
