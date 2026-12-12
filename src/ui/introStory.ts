import { events } from '../core/events';
import { HELD_PRESS } from '../input/menuKeys';
import { storyFrame } from './storyMotion';
import { el } from './dom';
import { menuButton } from './menuKit';
import { stageOrigin } from './originSets';
import { origins } from './origins';
import './introStory.css';

// Two bars per shot. The fifth bar hits on the switch to the signature move.
const SHOT = 5;
export const REVEAL = 2 * SHOT;

export class IntroStory {
  private time = 0;
  private readonly actor: HTMLElement;
  private readonly closeup: HTMLElement;
  private readonly burst: HTMLElement;
  private readonly shadow: HTMLElement;
  private readonly skip: HTMLButtonElement;
  private readonly caption: HTMLElement;
  private readonly label: HTMLElement;
  private readonly plate: SVGSVGElement;
  private readonly origin;

  constructor(private root: HTMLElement, private id: string, private calm: boolean,
    private reveal: () => void, close: () => void,
    private action?: { seconds: number; title: string; name: string; start: () => void }) {
    this.origin = origins[id]!;
    this.actor = root.querySelector<HTMLElement>('.bf-intro-hero')!;
    if (action) root.style.setProperty('--story-duration', this.duration + 's');
    const world = el('div', 'bf-origin', root);
    world.setAttribute('aria-hidden', 'true');
    el('div', 'bf-origin-sky', world);
    el('div', 'bf-origin-halo', world);
    this.plate = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const wide = root.dataset.shelf !== 'weapons';
    this.plate.setAttribute('viewBox', wide ? '0 0 1600 900' : '0 0 400 400');
    if (wide) this.plate.setAttribute('preserveAspectRatio', 'none');
    world.append(this.plate);
    el('div', 'bf-origin-near', world);
    el('div', 'bf-origin-ground', world);
    el('div', 'bf-origin-specks', world);
    this.shadow = el('div', 'bf-story-shadow', world);
    this.closeup = el('div', 'bf-story-cut', world);
    this.burst = el('div', 'bf-story-burst', root);
    this.burst.setAttribute('aria-hidden', 'true');
    this.burst.style.setProperty('--accent', storyFrame(id, 0).color);
    for (let i = 0; i < 19; i++) {
      const ray = el('i', '', this.burst);
      ray.style.setProperty('--angle', (i * 137) + 'deg');
      ray.style.setProperty('--reach', (14 + i * 37 % 24) + 'dvh');
    }
    if (id === 'shade') {
      const petals = el('div', 'bf-petals', root);
      petals.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 24; i++) {
        const petal = el('i', '', petals);
        petal.style.left = (i * 73 % 138 - 38) + '%';
        petal.style.animationDelay = -i * .73 + 's';
        petal.style.animationDuration = (4 + i % 5) + 's';
      }
    }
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
    if (!this.calm) this.direct();
    this.skip.focus({ preventScroll: true });
    events.emit('characterIntro', { id: this.id });
  }

  private direct(): void {
    const t = this.time;
    const { x, y, size, alpha, cutIn, accent } = storyFrame(this.id, t);
    const portrait = size >= 1.32;
    this.actor.classList.toggle('bf-tight', portrait);
    this.actor.style.transform = `translate(${x - 50}vw, ${y - 50}dvh) scale(${portrait ? size / 1.6 : size})`;
    this.actor.style.opacity = String(alpha);
    this.closeup.style.opacity = String(cutIn);
    this.shadow.style.transform = `translateX(${x}vw) scale(${size})`;
    this.shadow.style.opacity = String(alpha * Math.max(0, Math.min(1, (y + size * 30 - 52) / 21)));
    const p = (t - accent) / .72;
    if (p >= 0 && p < 1) {
      const hit = storyFrame(this.id, accent);
      this.burst.style.transform = `translate(${hit.x}vw, ${this.id === 'grim' ? 74 : hit.y}dvh) scale(${.18 + 1 - (1-p)**3})`;
      this.burst.style.opacity = String((1-p)**2);
    } else this.burst.style.opacity = '0';
  }

  private panel(after: boolean): void {
    this.root.dataset.chapter = after ? 'turn' : 'origin';
    this.caption.textContent = after ? this.origin.after : this.origin.before;
    this.plate.innerHTML = stageOrigin(this.id, this.origin.paint(after), after);
  }

  private clearShot(): void {
    this.actor.classList.remove('bf-tight');
    this.actor.style.removeProperty('transform');
    this.actor.style.removeProperty('opacity');
    this.closeup.style.opacity = this.burst.style.opacity = this.shadow.style.opacity = '0';
  }

  playAction(repeat = true): void {
    if (!this.action) return;
    this.clearShot();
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
    else if (this.time < REVEAL) {
      if (previous < SHOT && this.time >= SHOT) this.panel(true);
      this.direct();
    }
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
    this.clearShot();
    delete this.root.dataset.chapter;
    delete this.root.dataset.holdKeys;
    this.root.setAttribute('aria-describedby', 'bf-intro-line');
    this.reveal();
  }

  dispose(): void { events.emit('characterIntro', { id: null }); }
}
