import { events } from '../core/events';
import { bossById } from '../data/enemies';
import { WORLD_ONE_END } from '../data/levels';
import type { Game } from '../Game';
import type { BossArrival } from '../ui/bossArrival';
import { VictoryRoad } from '../ui/victoryRoad';
import { el, uiRoot } from '../ui/dom';
import { calmMotion, menuButton } from '../ui/menuKit';
import type { Screen } from './Screen';
import '../ui/bossClear.css';

function ease(t: number, start: number, duration: number) {
  const p = Math.max(0, Math.min(1, (t - start) / duration));
  return p * p * (3 - 2 * p);
}

/** The map is already centred underneath the reveal. Only this screen takes input. */
export class BossClearScreen implements Screen {
  private root!: HTMLElement;
  private scene!: HTMLElement;
  private road!: VictoryRoad;
  private headline!: HTMLElement;
  private ribbon!: HTMLElement;
  private detail!: HTMLElement;
  private advance!: HTMLElement;
  private night?: HTMLElement;
  private calm = false;
  private closed = false;
  private time = 0;
  private revealed = false;
  private readonly duration: number;

  constructor(
    private readonly arrival: BossArrival,
    private readonly done: () => void,
    private readonly map?: HTMLElement,
  ) {
    this.duration = arrival.reward === 'world' ? 6.4 : arrival.next || arrival.reward === 'complete' ? 5.8 : 2.8;
  }

  enter(game: Game) {
    this.calm = calmMotion(game);
    if (this.map) this.map.inert = true;
    const { reward, bossId, from } = this.arrival;
    const root = this.root = uiRoot('bf-menu bf-boss-clear');
    root.dataset.reward = reward;
    const scene = this.scene = el('div', 'bf-clear-scene', root);
    const sky = el('div', 'bf-clear-sky', scene);
    if (from.id > WORLD_ONE_END) sky.classList.add('bf-clear-night');
    if (reward === 'world') this.night = el('div', 'bf-clear-sky bf-clear-night', scene);
    this.road = new VictoryRoad(el('canvas', '', scene), this.arrival);
    const words = el('div', 'bf-clear-words', scene);
    words.setAttribute('role', 'status');
    words.setAttribute('aria-atomic', 'true');
    this.headline = el('h1', '', words);
    this.ribbon = el('strong', '', words);
    this.detail = el('span', '', words);
    this.headline.textContent = 'Boss defeated!';
    this.ribbon.textContent = bossById(bossId).name;
    if (reward === 'replay') this.detail.textContent = 'Level ' + from.id + ' cleared again';
    const button = menuButton(this.map ? 'MAP' : 'CONTINUE', () => this.press(), {
      parent: root, tone: 'go', className: 'bf-clear-go',
    });
    this.advance = button.querySelector('.bf-btn-label')!;
    if (this.arrival.next || reward === 'complete') this.advance.textContent = 'NEXT';
    button.dataset.back = button.dataset.menuFirst = '';
    button.focus({ preventScroll: true });
    events.emit('music', { mood: this.map ? 'menu' : 'victory', bossClear: true });
    if (this.calm) {
      this.reveal();
      if (!this.revealed) events.emit('ui', { kind: 'medal' });
    }
    this.render();
  }

  private reveal() {
    const { reward, next, bossId } = this.arrival;
    if (this.revealed || (!next && reward !== 'complete')) return;
    this.revealed = true;
    this.advance.textContent = this.map ? 'MAP' : 'CONTINUE';
    events.emit('ui', { kind: 'unlock' });
    this.headline.textContent = reward === 'complete' ? 'Campaign complete!'
      : reward === 'world' ? 'World 2 unlocked!' : 'Level ' + next!.id + ' unlocked!';
    this.ribbon.textContent = reward === 'world' ? 'Starfall Isles' : next?.name ?? 'All bosses defeated!';
    this.detail.textContent = reward === 'world'
      ? 'Level ' + next!.id + '  ·  ' + next!.name
      : bossById(bossId).name + ' defeated';
  }

  private press() {
    if (this.closed) return;
    if (!this.revealed && (this.arrival.next || this.arrival.reward === 'complete')) {
      // Even a player tapping quickly gets a chance to see what opened.
      this.time = 3.65;
      this.reveal();
      this.render();
      return;
    }
    this.finish();
  }

  private finish() {
    if (this.closed) return;
    this.closed = true;
    this.done();
  }

  update(_game: Game, dt: number) {
    if (this.closed || this.calm) return;
    const previous = this.time;
    this.time += dt;
    if (previous < 0.38 && this.time >= 0.38) events.emit('ui', { kind: 'medal' });
    if (this.arrival.next && previous < 1.95 && this.time >= 1.95) events.emit('storyCue', { cue: 'flutter' });
    if (previous < 2.75 && this.time >= 2.75) this.reveal();
    const handoff = this.duration - 0.55;
    if (this.map && previous < handoff && this.time >= handoff) events.emit('storyCue', { cue: 'twinkle' });
    if (this.time >= this.duration) this.finish();
  }

  render() {
    if (this.closed) return;
    const t = this.calm ? 4.4 : this.time;
    const swap = !!this.arrival.next || this.arrival.reward === 'complete';
    const appear = this.calm ? 1 : swap && t > 2.3 ? ease(Math.abs(t - 2.75), 0, 0.22) : ease(t, 0, 0.28);
    const out = this.map && !this.calm ? ease(t, this.duration - 0.89, 0.36) : 0;
    this.scene.style.opacity = String(ease(t, 0, 0.26) * (1 - out));
    this.advance.parentElement!.style.opacity = String(ease(t, 0.18, 0.22) * (1 - out));
    this.ribbon.style.opacity = String(this.arrival.next && !this.revealed ? 1 - ease(t, 1.36, 0.52) : 1);
    this.headline.parentElement!.style.opacity = String(appear);
    this.headline.style.transform = 'scale(' + (0.77 + 0.23 * appear) + ')';
    if (this.night) this.night.style.opacity = String(Math.min(1, Math.max(0, t - 1.65)));
    this.road.draw(t);
    if (this.calm || !this.map || t <= this.duration - 0.55) return;
    const target = this.map.querySelector('.bf-node-selected')?.getBoundingClientRect();
    if (!target) return;
    const x = target.left + target.width / 2;
    const y = target.top + target.height / 2;
    const feather = Math.min(innerWidth, innerHeight) * 0.25;
    const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const radius = (reach + feather) * ease(t, this.duration - 0.55, 0.55);
    this.root.style.maskImage = `radial-gradient(circle at ${x}px ${y}px, transparent ${radius - feather}px, black ${radius}px)`;
  }

  exit() {
    this.closed = true;
    this.root.remove();
    if (this.map) {
      this.map.inert = false;
      this.map.querySelector<HTMLElement>('.bf-node-selected')?.focus({ preventScroll: true });
    }
  }
}
