import { events } from '../core/events';
import { HELD_PRESS } from '../input/menuKeys';
import { poseFightStance, poseIdle } from '../rigs/poses';
import { el } from './dom';
import { menuButton } from './menuKit';
import { origins } from './origins';
import './introStory.css';

// Two bars per shot. The fifth bar hits on the switch to the signature move.
const SHOT = 5;
export const REVEAL = 2 * SHOT;

export function storyPose(seconds: number) {
  const p = Math.min(seconds / REVEAL, 1);
  return {
    pose: seconds < SHOT ? poseIdle(seconds * .68) : poseFightStance(seconds * .86),
    yaw: .89 - .98 * p * p + .06 * Math.sin(seconds * 1.45),
  };
}

export class IntroStory {
  private time = 0;
  private readonly skip: HTMLButtonElement;
  private readonly caption: HTMLElement;
  private readonly label: HTMLElement;
  private readonly plate: SVGSVGElement;
  private readonly origin;

  constructor(private root: HTMLElement, private id: string, private calm: boolean,
    private reveal: () => void, close: () => void,
    private action?: { seconds: number; title: string; name: string; start: () => void }) {
    this.origin = origins[id]!;
    if (action) root.style.setProperty('--story-duration', this.duration + 's');
    const world = el('div', 'bf-origin', root);
    world.setAttribute('aria-hidden', 'true');
    el('div', 'bf-origin-sky', world);
    el('div', 'bf-origin-halo', world);
    this.plate = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.plate.setAttribute('viewBox', '0 0 400 400');
    world.append(this.plate);
    el('div', 'bf-origin-near', world);
    el('div', 'bf-origin-ground', world);
    el('div', 'bf-origin-specks', world);
    const overlay = el('div', 'bf-origin-overlay', root);
    this.label = el('div', 'bf-origin-place', overlay);
    this.caption = el('p', 'bf-origin-caption', overlay);
    this.caption.setAttribute('role', 'status');
    this.caption.id = 'bf-origin-caption';
    this.skip = menuButton(calm ? 'NEXT' : 'SKIP', () => this.advance(), { className: 'bf-origin-skip', parent: overlay });
    root.addEventListener(HELD_PRESS, e => {
      if ((e as CustomEvent).detail === 'back') close();
      else this.advance();
    });
    this.start();
  }

  get active(): boolean { return this.time < this.duration; }

  private get duration(): number { return REVEAL + (this.action?.seconds ?? 0); }

  start(): void {
    this.root.style.removeProperty('--story-offset');
    this.label.textContent = this.origin.place;
    this.time = 0;
    this.root.dataset.holdKeys = '';
    this.root.setAttribute('aria-describedby', this.caption.id);
    this.panel(false);
    this.skip.focus({ preventScroll: true });
    events.emit('characterIntro', { id: this.id });
  }

  private panel(after: boolean): void {
    this.root.dataset.chapter = after ? 'turn' : 'origin';
    this.caption.textContent = after ? this.origin.after : this.origin.before;
    this.plate.innerHTML = this.origin.paint(after);
  }

  playAction(repeat = true): void {
    if (!this.action) return;
    this.time = REVEAL;
    this.root.dataset.holdKeys = '';
    if (repeat) this.root.style.setProperty('--story-offset', -REVEAL + 's');
    this.root.dataset.chapter = 'action';
    this.root.setAttribute('aria-describedby', this.caption.id);
    this.label.textContent = this.action.name;
    this.caption.textContent = this.action.title;
    this.skip.focus({ preventScroll: true });
    if (repeat) events.emit('characterIntro', { id: this.id, offset: REVEAL });
    this.action.start();
  }

  update(dt: number): void {
    const previous = this.time;
    this.time += dt;
    if (this.time >= this.duration) this.finish();
    else if (previous < REVEAL && this.time >= REVEAL) this.playAction(false);
    else if (previous < SHOT && this.time >= SHOT) this.panel(true);
  }

  private advance(): void {
    if (!this.active) return;
    if (this.calm && this.time < SHOT) {
      this.time = SHOT;
      this.panel(true);
    } else if (this.calm && this.action && this.time < REVEAL) {
      this.playAction();
    } else {
      if (this.time < REVEAL) events.emit('characterIntro', { id: this.id, offset: REVEAL });
      this.finish();
    }
  }

  private finish(): void {
    this.time = this.duration;
    delete this.root.dataset.chapter;
    delete this.root.dataset.holdKeys;
    this.root.setAttribute('aria-describedby', 'bf-intro-line');
    this.reveal();
  }

  dispose(): void { events.emit('characterIntro', { id: null }); }
}
