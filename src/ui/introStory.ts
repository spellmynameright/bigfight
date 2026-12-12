import { Vector3 } from 'three';
import type { WeaponShow } from './weaponShow';
import { directRescue } from './cloudPeak';
import { landings, relicScenes } from './introLandmarks';
import { directFlight } from './kiteport';
import { events } from '../core/events';
import { HELD_PRESS } from '../input/menuKeys';
import { storyFrame } from './storyMotion';
import { el } from './dom';
import { menuButton } from './menuKit';
import { stageOrigin } from './originSets';
import { origins } from './origins';
import './introStory.css';

// A fight pauses the rescue for one shot. The hero resumes the interrupted gesture afterwards.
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
  private readonly call: HTMLElement;
  private readonly label: HTMLElement;
  private readonly plate: SVGSVGElement;
  private readonly origin;
  private readonly wipe: HTMLElement;
  private readonly point = new Vector3();
  private siphons: SVGPathElement[][] = [];
  private recharge?: SVGGraphicsElement | null;
  private wires: SVGPathElement[] = [];
  private train?: SVGGraphicsElement | null;
  private rope?: SVGPathElement | null;
  private rocket?: SVGGraphicsElement | null;
  private rescue?: ReturnType<typeof directRescue>;
  private flight?: ReturnType<typeof directFlight>;

  constructor(private root: HTMLElement, private id: string, private calm: boolean,
    private reveal: () => void, close: () => void,
    private action?: { seconds: number; title: string; name: string; start: () => void },
    private duel?: { at: number; line: string; start: () => void; end: (t: number) => void },
    private dragon?: { mouth: () => { x: number; y: number }; still: (t: number) => void }) {
    this.origin = origins[id]!;
    this.actor = root.querySelector<HTMLElement>('.bf-intro-hero')!;
    if (action || duel) root.style.setProperty('--story-duration', this.duration + 's');
    const world = el('div', 'bf-origin', root);
    world.setAttribute('aria-hidden', 'true');
    el('div', 'bf-origin-sky', world);
    el('div', 'bf-origin-halo', world);
    this.plate = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const wide = root.dataset.shelf !== 'weapons';
    this.plate.setAttribute('viewBox', wide ? '0 0 1600 900' : '0 0 400 400');
    if (wide) this.plate.setAttribute('preserveAspectRatio', 'none');
    world.append(this.plate);
    if (action) {
      const backdrop = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      backdrop.setAttribute('viewBox', '0 0 600 600');
      backdrop.classList.add('bf-action-set');
      backdrop.innerHTML = relicScenes[id as keyof typeof relicScenes];
      world.append(backdrop);
    }
    el('div', 'bf-origin-near', world);
    const ground = el('div', 'bf-origin-ground', world);
    const floor = landings[id];
    if (floor && root.dataset.shelf === 'fighters' && id !== 'nova') {
      // Use the same strip of stage under the action and the final pose.
      const strip = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      strip.setAttribute('viewBox', '0 471 600 232');
      strip.setAttribute('preserveAspectRatio', 'none');
      strip.innerHTML = floor;
      ground.append(strip);
    }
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
    this.wipe = el('div', 'bf-reward-wipe', root);
    this.wipe.setAttribute('aria-hidden', 'true');
    this.label = el('div', 'bf-origin-place', overlay);
    this.caption = el('p', 'bf-origin-caption', overlay);
    this.caption.setAttribute('role', 'status');
    this.caption.id = 'bf-origin-caption';
    this.call = el('div', 'bf-origin-call', overlay);
    this.call.setAttribute('role', 'status');
    this.skip = menuButton(calm ? 'NEXT' : 'SKIP', () => this.advance(), { className: 'bf-origin-skip', parent: overlay });
    root.addEventListener(HELD_PRESS, e => {
      if ((e as CustomEvent).detail === 'back') close();
      else this.advance();
    });
    this.start();
  }

  get active(): boolean { return this.time < this.duration; }

  private get duration(): number { return REVEAL + (this.action?.seconds ?? (this.duel ? SHOT : 0)); }

  start(): void {
    this.root.style.removeProperty('--story-offset');
    this.wipe.style.removeProperty('transform');
    delete this.root.dataset.curtain;
    this.label.textContent = this.origin.place;
    this.time = 0;
    this.root.dataset.holdKeys = '';
    this.root.setAttribute('aria-describedby', this.caption.id);
    this.panel(false);
    if (!this.calm) this.direct();
    this.skip.focus({ preventScroll: true });
    events.emit('characterIntro', { id: this.id });
  }

  aimFlight(t = this.time): void {
    if (this.flight && this.dragon) this.flight(t, this.dragon.mouth(), innerWidth / innerHeight);
  }

  // The live actor is framed in a square measured in viewport heights.
  // Convert the projected knuckle into the stretched skyline's coordinates.
  aimCharge(hand: Vector3, t: number): void {
    const frame = storyFrame('volt', t);
    const x = frame.x * 16 + hand.x * 800 * frame.size * innerHeight / innerWidth;
    const y = frame.y * 9 - hand.y * 450 * frame.size;
    const span = 1216 - x;
    const corner = (u: number, rise: number) => `L${x + span*u} ${y + (337-y)*u + rise}`;
    const path = `M${x} ${y}` + corner(.32,-45) + corner(.23,33) + corner(.63,-38)
      + corner(.54,39) + corner(.83,-27) + corner(.8,18) + 'L1216 337';
    for (const wire of this.wires) wire.setAttribute('d', path);
  }

  // The locomotive keeps moving through the duel. Carry its exact position
  // into the second painting and pull the loop tight around the stack.
  private locomotive(): number {
    const stop = Math.max(0, this.time - 10);
    return 153 + 10 * Math.max(0, 10 - this.time)
      - 67 * (1 - Math.exp(-3 * stop) * (Math.cos(3 * stop) + .95 * Math.sin(3 * stop)));
  }

  aimLasso(hand: Vector3, t: number): void {
    if (!this.rope) return;
    const frame = storyFrame('ace', t);
    const x = frame.x * 16 + hand.x * 800 * frame.size * innerHeight / innerWidth;
    const y = frame.y * 9 - hand.y * 450 * frame.size;
    const p = Math.min(1, (t - 4.45) / .55);
    const slack = Math.max(0, t - 6.44);
    const cx = x + (828 + (this.locomotive() + 21) * 1.7 - x) * p;
    const cy = y + (356 - y) * p - 155 * Math.sin(Math.PI * p);
    const radius = 41 * p + 68 * Math.sin(Math.PI * p);
    this.rope.style.opacity = String(Math.max(0, 1 - slack * 2));
    this.rope.setAttribute('d', `M${x} ${y} Q${(x+cx)/2} ${(y+cy)/2+16+slack*210} ${cx-radius} ${cy}`
      + `a${radius} ${radius*.46} 0 1 1 ${2*radius} 0 a${radius} ${radius*.46} 0 1 1 ${-2*radius} 0`);
  }

  connectGrid(show: WeaponShow): void {
    this.siphons.forEach((pair, i) => {
      const live = show.trackOpponent(i, this.point);
      const { x, y } = this.point;
      const d = live ? `M1216 337Q${(1216+x)/2} ${i ? -132 : 158} ${x} ${y}` : '';
      for (const path of pair) path.setAttribute('d', d);
    });
  }

  private direct(t = this.time): void {
    const { x, y, size, alpha, cutIn, accent } = storyFrame(this.id, t);
    const portrait = size >= 1.32;
    this.actor.classList.toggle('bf-tight', portrait);
    this.actor.style.transform = `translate(${x - 50}vw, ${y - 50}dvh) scale(${portrait ? size / 1.6 : size})`;
    this.actor.style.opacity = String(alpha);
    this.closeup.style.opacity = String(cutIn);
    this.shadow.style.transform = `translateX(${x}vw) scale(${size})`;
    this.shadow.style.opacity = String(alpha * Math.max(0, Math.min(1, (y + size * 30 - 52) / 21)));
    this.rescue?.(t);
    if (this.recharge) {
      const p = Math.min(1, Math.max(0, (t - 4.51) / .36));
      this.recharge.style.strokeDasharray = `${p * 100} 120`;
      this.recharge.style.opacity = String(Math.min(1, p * 5, Math.max(0, (5.56 - t) * 3)));
    }
    if (this.rocket) {
      // Comet lands on the mail rocket. Keep the deck under the rider as
      // the camera pulls back, in the post office's local drawing coordinates.
      const riding = t >= 5.8;
      const scale = riding ? size : .54;
      const deck = riding ? y + 32 * size : 58;
      const cx = ((riding ? x : 46) * 16 - 792) / 1.59;
      const cy = ((deck + 10 * scale) * 9 - 56) / 1.59;
      this.rocket.setAttribute('transform', `translate(${cx} ${cy}) rotate(78) scale(${scale * 2.65})`);
    }
    const p = (t - accent) / .72;
    if (p >= 0 && p < 1) {
      const hit = storyFrame(this.id, accent);
      const originX = this.id === 'volt' ? 76 : this.id === 'kaze' ? 59 : hit.x;
      const originY = this.id === 'volt' ? 37.5 : this.id === 'grim' ? 74 : this.id === 'kaze' ? 39 : hit.y;
      this.burst.style.transform = `translate(${originX}vw, ${originY}dvh) scale(${.18 + 1 - (1-p)**3})`;
      this.burst.style.opacity = String((1-p)**2);
    } else this.burst.style.opacity = '0';
  }

  private panel(after: boolean): void {
    this.root.dataset.chapter = after ? 'turn' : 'origin';
    this.caption.textContent = after ? this.origin.after : this.origin.before;
    const call = after ? this.origin.closingCall : this.origin.openingCall;
    this.call.hidden = true;
    this.call.textContent = '';
    if (call) {
      this.call.style.left = call.x + '%';
      this.call.style.top = call.y + '%';
      if (this.calm) this.say(call.line);
    }
    this.plate.innerHTML = stageOrigin(this.id, this.origin.paint(after), after);
    if (this.id === 'volt') {
      this.siphons = Array.from(this.plate.querySelectorAll('.bf-siphon'), g => Array.from(g.querySelectorAll('path')));
      this.recharge = this.plate.querySelector('.bf-recharge');
      this.wires = Array.from(this.plate.querySelectorAll('.bf-recharge path'));
    }
    if (this.id === 'ace') {
      this.train = this.plate.querySelector('.bf-train');
      if (!this.calm) this.train?.setAttribute('transform', `translate(${this.locomotive()} 0)`);
      this.rope = this.plate.querySelector('.bf-catch');
    }
    if (this.id === 'kaze') {
      this.rescue = directRescue(this.plate);
      if (this.calm) this.rescue(after ? 9.8 : 2.4);
    }
    if (this.id === 'comet') {
      this.rocket = this.plate.querySelector('.bf-mail-rocket');
      if (this.calm) this.rocket?.setAttribute('transform', 'translate(148 226) rotate(56) scale(1.36)');
    }
    if (this.dragon) {
      this.flight = directFlight(this.plate);
      if (this.calm) {
        const t = after ? 6.2 : 1.65;
        this.time = t;
        this.dragon.still(t);
        this.direct(t);
      }
    }
  }

  private say(line: string): void {
    this.call.hidden = false;
    this.call.textContent = line;
  }

  private clearShot(): void {
    this.call.hidden = true;
    this.actor.classList.remove('bf-tight');
    this.actor.style.removeProperty('transform');
    this.actor.style.removeProperty('opacity');
    this.closeup.style.opacity = this.burst.style.opacity = this.shadow.style.opacity = '0';
  }

  playAction(repeat = true): void {
    if (!this.action) return;
    this.clearShot();
    delete this.root.dataset.curtain;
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

  private confront(): void {
    this.clearShot();
    this.root.dataset.chapter = 'duel';
    if (this.caption.textContent !== this.duel!.line) this.caption.textContent = this.duel!.line;
    this.duel!.start();
  }

  update(dt: number): void {
    const previous = this.time;
    this.time += dt;
    if (this.time >= this.duration) return this.finish();
    const left = this.duration - this.time;
    if (left < .23) {
      this.root.dataset.curtain = '';
      this.wipe.style.transform = `translateX(${-100 * (left / .23) ** 2}%) skewX(-21deg)`;
    }
    if (this.train) this.train.setAttribute('transform', `translate(${this.locomotive()} 0)`);
    let t = this.time;
    if (this.id === 'volt' && previous < 2.5 && t >= 2.5 && this.duel) this.caption.textContent = this.duel.line;
    if (this.duel && t >= this.duel.at) {
      if (previous < this.duel.at) this.confront();
      t -= SHOT;
      if (t < this.duel.at) {
        if (t >= this.duel.at - .48 && this.id !== 'shade' && this.caption.textContent === this.duel.line) {
          this.caption.textContent = this.id === 'volt' ? 'One last spark...'
            : this.id === 'grim' ? '“Stand back!”' : this.id === 'ace' ? 'The train was still rolling!' : '';
        }
        return;
      }
      if (previous < this.duel.at + SHOT) {
        this.duel.end(t);
        this.root.dataset.chapter = 'origin';
      }
      // Keep the stakes on screen until the saving move lands.
      if (t < SHOT) return this.direct(t);
    }
    if (t >= REVEAL) {
      if (previous < REVEAL) this.playAction(false);
      return;
    }
    if (t >= SHOT && this.root.dataset.chapter !== 'turn') this.panel(true);
    const call = t < SHOT ? this.origin.openingCall : this.origin.closingCall;
    if (call && this.call.hidden && t % SHOT >= call.delay) this.say(call.line);
    this.direct(t);
  }

  private advance(): void {
    if (!this.active) return;
    if (this.calm && this.time < SHOT) {
      this.time = SHOT;
      if (this.duel) this.confront();
      else this.panel(true);
    } else if (this.calm && this.duel && this.time < REVEAL) {
      this.time = REVEAL;
      this.duel.end(SHOT);
      this.panel(true);
    } else if (this.calm && this.action && this.time < REVEAL) {
      this.playAction();
    } else {
      const offset = this.duel ? this.duration : REVEAL;
      if (this.time < offset) events.emit('characterIntro', { id: this.id, offset });
      this.finish();
    }
  }

  private finish(): void {
    this.time = this.duration;
    this.clearShot();
    this.wipe.style.removeProperty('transform');
    delete this.root.dataset.chapter;
    delete this.root.dataset.holdKeys;
    this.root.setAttribute('aria-describedby', 'bf-intro-line');
    this.reveal();
  }

  dispose(): void { events.emit('characterIntro', { id: null }); }
}
