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

/** The map is already centred underneath the reveal. Only this screen takes input. */
export class BossClearScreen implements Screen {
  private root!: HTMLElement;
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
    const sky = el('div', 'bf-clear-sky', root);
    if (from.id > WORLD_ONE_END) sky.classList.add('bf-clear-night');
    if (reward === 'world') this.night = el('div', 'bf-clear-sky bf-clear-night', root);
    this.road = new VictoryRoad(el('canvas', '', root), this.arrival);
    const words = el('div', 'bf-clear-words', root);
    words.setAttribute('role', 'status');
    words.setAttribute('aria-atomic', 'true');
    this.headline = el('h1', '', words);
    this.ribbon = el('strong', '', words);
    this.detail = el('span', '', words);
    this.headline.textContent = 'Boss defeated!';
    this.ribbon.textContent = bossById(bossId).name;
    if (reward === 'replay') this.detail.textContent = 'Level ' + from.id + ' cleared again';
    const button = menuButton(this.map ? 'MAP' : 'CONTINUE', () => this.press(), {
      parent: root, tone: 'plain', className: 'bf-clear-go',
    });
    this.advance = button.querySelector('.bf-btn-label')!;
    if (this.arrival.next || reward === 'complete') this.advance.textContent = 'NEXT';
    button.dataset.back = button.dataset.menuFirst = '';
    button.focus({ preventScroll: true });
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
    this.detail.textContent = bossById(bossId).name + ' defeated'
      + (reward === 'world' ? '  ·  Level ' + next!.id + '  ·  ' + next!.name : '');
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
    if (this.time >= this.duration) this.finish();
  }

  render() {
    if (this.closed) return;
    const t = this.calm ? 4.4 : this.time;
    const swap = !!this.arrival.next || this.arrival.reward === 'complete';
    const appear = this.calm ? 1 : swap && t > 2.3 ? Math.min(1, Math.abs(t - 2.75) / 0.22) : Math.min(1, t / 0.28);
    this.headline.parentElement!.style.opacity = String(appear);
    this.headline.style.transform = 'scale(' + (0.77 + 0.23 * appear) + ')';
    if (this.night) this.night.style.opacity = String(Math.min(1, Math.max(0, t - 1.65)));
    this.road.draw(t);
    if (this.calm || !this.map || t <= this.duration - 0.75) return;
    const target = this.map.querySelector('.bf-node-selected')?.getBoundingClientRect();
    if (!target) return;
    const x = target.left + target.width / 2;
    const y = target.top + target.height / 2;
    const p = 1 - (this.duration - t) / 0.75;
    const radius = Math.hypot(innerWidth, innerHeight) * p * p;
    this.root.style.maskImage = `radial-gradient(circle at ${x}px ${y}px, transparent ${radius}px, black ${radius + 6}px)`;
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
