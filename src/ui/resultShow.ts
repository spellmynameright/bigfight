import type { LastFrame } from './lastFrame';

/**
 * The motion of the results show, drawn by the screen itself, frame by frame,
 * on the show's own clock: every entrance, chip, coin and wipe is a step of
 * `ShowClock.update`. Nothing runs on a timer of its own, so a frame of the
 * show is the same whoever steps it, and a press can finish everything at
 * once.
 *
 * The rules every piece keeps:
 * - nothing arrives in one frame: an entrance takes 13 frames and swells to
 *   1.1 times its size before it settles (a title squashes as it lands);
 * - nothing only fades: with calm motion, things cross-fade in place instead
 *   and nothing travels;
 * - a thing leaves by travelling into its chip, over 14 frames.
 */

export interface Tween {
  at: number;
  seconds: number;
  step: (t: number) => void;
  end?: () => void;
}

export class ShowClock {
  now = 0;
  private tweens: Tween[] = [];

  /** Runs `step` from 0 to 1 over `seconds`, starting `at` on the show's clock. */
  add(at: number, seconds: number, step: (t: number) => void, end?: () => void): Tween {
    const tween = { at, seconds: Math.max(1e-6, seconds), step, end };
    this.tweens.push(tween);
    return tween;
  }

  /** Every tween whose time has come takes its step; a finished one ends. */
  update(dt: number): void {
    this.now += dt;
    for (const tween of [...this.tweens]) {
      if (this.now < tween.at) continue;
      const t = Math.min(1, (this.now - tween.at) / tween.seconds);
      tween.step(t);
      if (t >= 1) {
        this.tweens.splice(this.tweens.indexOf(tween), 1);
        tween.end?.();
      }
    }
  }

  /** Every tween jumps to its end (a press that lands the rest of the show). */
  finishAll(): void {
    while (this.tweens.length > 0) {
      const tween = this.tweens.shift()!;
      tween.step(1);
      tween.end?.();
    }
  }

  clear(): void {
    this.tweens = [];
  }
}

/** Seconds an entrance takes: 13 frames. */
export const ARRIVE_SECONDS = 13 / 60;
/** Seconds a chip takes to pop in: 12 frames. */
export const POP_SECONDS = 12 / 60;
/** Seconds a calm cross-fade takes: 8 frames. */
export const FADE_SECONDS = 8 / 60;
/**
 * How far an entrance swells past its size before it settles; never less
 * than LEAST_PEAK, which keeps a swell of at least 1.05 on the frames drawn
 * either side of the peak.
 */
const PEAK = 1.1;
export const LEAST_PEAK = 1.055;

const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Size through an entrance: from 0.6 up to the peak at 55%, then down to whole. */
export function arriveScale(t: number, from = 0.6, peak = PEAK): number {
  if (t < 0.55) return from + (peak - from) * easeOut(t / 0.55);
  return peak - (peak - 1) * easeInOut((t - 0.55) / 0.45);
}

/** Hides a piece until its entrance. */
export function waitToArrive(node: HTMLElement): void {
  node.style.opacity = '0';
}

/**
 * A piece arrives: it swells in from 60% to 110% of its size (or `peak`) and
 * settles, rising `rise` px as it comes. Calm motion fades it in place instead.
 */
export function arrive(clock: ShowClock, node: HTMLElement, at: number, opts: { calm: boolean; rise?: number; seconds?: number; peak?: number; end?: () => void }): void {
  waitToArrive(node);
  if (opts.calm) {
    clock.add(at, FADE_SECONDS, (t) => {
      node.style.opacity = t >= 1 ? '' : String(t);
    }, opts.end);
    return;
  }
  const rise = opts.rise ?? 0;
  clock.add(at, opts.seconds ?? ARRIVE_SECONDS, (t) => {
    if (t >= 1) {
      node.style.opacity = '';
      node.style.transform = '';
      return;
    }
    node.style.opacity = String(Math.min(1, t / 0.3));
    node.style.transform = `translateY(${(rise * (1 - easeOut(t))).toFixed(2)}px) scale(${arriveScale(t, 0.6, opts.peak ?? PEAK).toFixed(4)})`;
  }, opts.end);
}

/**
 * A title lands: it drops in, squashes wide and low as it hits (1.14 by
 * 0.86), springs back tall and settles, over 18 frames.
 */
export function land(clock: ShowClock, node: HTMLElement, at: number, opts: { calm: boolean; end?: () => void }): void {
  waitToArrive(node);
  if (opts.calm) {
    clock.add(at, FADE_SECONDS, (t) => {
      node.style.opacity = t >= 1 ? '' : String(t);
    }, opts.end);
    return;
  }
  const keys: [number, number, number][] = [[0, 0.55, 0.55], [0.4, 1.14, 0.86], [0.7, 0.97, 1.05], [1, 1, 1]];
  clock.add(at, 18 / 60, (t) => {
    if (t >= 1) {
      node.style.opacity = '';
      node.style.transform = '';
      return;
    }
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1]![0]) i += 1;
    const [t0, x0, y0] = keys[i]!;
    const [t1, x1, y1] = keys[i + 1]!;
    const k = easeInOut((t - t0) / (t1 - t0));
    const drop = t < 0.4 ? (1 - easeOut(t / 0.4)) * -0.6 : 0;
    node.style.opacity = String(Math.min(1, t / 0.25));
    node.style.transform = `translateY(${drop.toFixed(3)}em) scale(${(x0 + (x1 - x0) * k).toFixed(4)}, ${(y0 + (y1 - y0) * k).toFixed(4)})`;
  }, opts.end);
}

/** A chip pops in where its beat landed: 60% to 112% and settled, in 12 frames. Calm fades it in place. */
export function pop(clock: ShowClock, node: HTMLElement, at: number, calm: boolean): void {
  if (calm) {
    node.style.opacity = '0';
    clock.add(at, FADE_SECONDS, (t) => {
      node.style.opacity = t >= 1 ? '' : String(t);
    });
    return;
  }
  // Small from the frame it is first seen, never whole for a frame before it pops.
  node.style.transform = `scale(${arriveScale(0, 0.6, 1.12).toFixed(4)})`;
  clock.add(at, POP_SECONDS, (t) => {
    node.style.transform = t >= 1 ? '' : `scale(${arriveScale(t, 0.6, 1.12).toFixed(4)})`;
  });
}

/** A short swell of something already in place (the purse taking coins, a chip taking more). */
export function bump(clock: ShowClock, node: HTMLElement, at: number, calm: boolean, size = 1.15): void {
  if (calm) return;
  clock.add(at, 15 / 60, (t) => {
    node.style.transform = t >= 1 ? '' : `scale(${(1 + (size - 1) * Math.sin(Math.PI * t)).toFixed(4)})`;
  });
}

/**
 * A piece travels into its chip: straight there, speeding up, shrinking to
 * the chip's height, and fading only in its last few frames as the chip
 * pops in under it. Calm motion fades it where it stands.
 */
export function travel(clock: ShowClock, node: HTMLElement, chip: HTMLElement, at: number, seconds: number, calm: boolean, end: () => void): void {
  if (calm) {
    clock.add(at, FADE_SECONDS, (t) => {
      node.style.opacity = String(1 - t);
    }, end);
    return;
  }
  let from: DOMRect | null = null;
  let dx = 0;
  let dy = 0;
  let scale = 1;
  clock.add(at, seconds, (t) => {
    if (!from) {
      node.style.transform = '';
      from = node.getBoundingClientRect();
      const to = chip.getBoundingClientRect();
      dx = to.left + to.width / 2 - (from.left + from.width / 2);
      dy = to.top + to.height / 2 - (from.top + from.height / 2);
      scale = Math.max(0.06, Math.min(1, to.height / Math.max(1, from.height), to.width / Math.max(1, from.width)));
    }
    // Off at once and slowing into the chip: the beat area is clear for the next beat within a few frames.
    const k = 1 - (1 - t) ** 2;
    node.style.transform = `translate(${(dx * k).toFixed(2)}px, ${(dy * k).toFixed(2)}px) scale(${(1 + (scale - 1) * k).toFixed(4)})`;
    node.style.opacity = t < 0.75 ? '' : String(Math.max(0.15, 1 - (t - 0.75) / 0.25 * 0.85));
  }, end);
}

/** Where a box's middle is, in the coordinates of `inside`. */
export function middleOf(box: DOMRect, inside: DOMRect): { x: number; y: number } {
  return { x: box.left + box.width / 2 - inside.left, y: box.top + box.height / 2 - inside.top };
}

/**
 * Coins flying along an arc from one point to another inside `layer`, each
 * a little after the one before. `landed` runs as each one arrives.
 */
export function coins(
  clock: ShowClock,
  layer: HTMLElement,
  make: () => HTMLElement,
  from: { x: number; y: number },
  to: { x: number; y: number },
  opts: { at: number; count: number; seconds: number; size: number; spread: number; lift: number; landed?: (index: number) => void },
): void {
  for (let i = 0; i < opts.count; i += 1) {
    const coin = make();
    coin.classList.add('bf-rs-coin');
    coin.style.width = coin.style.height = `${opts.size}px`;
    coin.style.opacity = '0';
    layer.appendChild(coin);
    const side = (i - (opts.count - 1) / 2) * opts.spread;
    const mid = { x: (from.x + to.x) / 2 + side, y: Math.min(from.y, to.y) - opts.lift };
    clock.add(opts.at + i * 0.035, opts.seconds, (t) => {
      const u = easeInOut(t);
      const x = (1 - u) ** 2 * from.x + 2 * (1 - u) * u * mid.x + u * u * to.x;
      const y = (1 - u) ** 2 * from.y + 2 * (1 - u) * u * mid.y + u * u * to.y;
      coin.style.opacity = '1';
      coin.style.transform = `translate(${(x - opts.size / 2).toFixed(1)}px, ${(y - opts.size / 2).toFixed(1)}px) scale(${(0.7 + 0.5 * Math.sin(Math.PI * t)).toFixed(3)})`;
    }, () => {
      coin.remove();
      opts.landed?.(i);
    });
  }
}

/** A number counting up to `total` as `t` goes from 0 to 1, slowing at the end. */
export function countTo(total: number, t: number): number {
  return Math.round(total * (1 - (1 - Math.min(1, Math.max(0, t))) ** 3));
}

/**
 * The fight's last picture wiped away by a slanted band in the fighter's
 * colour, left to right, in `seconds`. Behind the band the results are
 * already there. Calm motion fades the picture out instead.
 */
export class Wipe {
  readonly node: HTMLElement;
  private readonly picture: HTMLElement;
  private readonly band: HTMLElement;
  private readonly edge: HTMLElement;
  private done = false;

  constructor(parent: HTMLElement, last: LastFrame, private readonly seconds: number, private readonly calm: boolean) {
    this.node = document.createElement('div');
    this.node.className = 'bf-rs-wipe';
    this.node.setAttribute('aria-hidden', 'true');
    // The fight's picture and what it drew over it go together, under one edge.
    this.picture = document.createElement('div');
    this.picture.className = 'bf-rs-wipe-picture';
    last.picture.className = 'bf-rs-wipe-canvas';
    this.picture.appendChild(last.picture);
    if (last.over) this.picture.appendChild(last.over);
    this.node.appendChild(this.picture);
    this.edge = document.createElement('div');
    this.edge.className = 'bf-rs-wipe-edge';
    this.band = document.createElement('div');
    this.band.className = 'bf-rs-wipe-band';
    if (!calm) this.node.append(this.edge, this.band);
    parent.appendChild(this.node);
    this.draw(0);
  }

  /** The band's geometry at `p` (0 to 1), in px of a `w` by `h` screen. */
  static edges(p: number, w: number, h: number): { lead: number; trail: number; slant: number } {
    const slant = h * 0.2;
    const width = w * 0.2;
    const lead = -slant + easeInOut(p) * (w + width + slant * 2);
    return { lead, trail: lead - width, slant };
  }

  /**
   * Seconds into the wipe when the band's trailing edge passes the point
   * (x, y): when what stands there is first seen whole.
   */
  static passes(x: number, y: number, w: number, h: number, seconds: number): number {
    for (let i = 0; i <= 120; i += 1) {
      const { trail, slant } = Wipe.edges(i / 120, w, h);
      if (trail - slant * (y / Math.max(1, h)) >= x) return (i / 120) * seconds;
    }
    return seconds;
  }

  draw(at: number): void {
    if (this.done) return;
    const p = Math.min(1, at / this.seconds);
    if (this.calm) {
      this.node.style.opacity = String(1 - Math.min(1, at / 0.2));
      if (at >= 0.2) this.end();
      return;
    }
    const w = this.node.clientWidth || window.innerWidth;
    const h = this.node.clientHeight || window.innerHeight;
    const { lead, trail, slant } = Wipe.edges(p, w, h);
    const px = (n: number) => `${n.toFixed(1)}px`;
    this.picture.style.clipPath = `polygon(${px(lead)} 0, ${px(w + 2)} 0, ${px(w + 2)} ${px(h)}, ${px(lead - slant)} ${px(h)})`;
    const rim = Math.max(3, w * 0.007);
    this.edge.style.clipPath = `polygon(${px(trail - rim)} 0, ${px(lead + rim)} 0, ${px(lead + rim - slant)} ${px(h)}, ${px(trail - rim - slant)} ${px(h)})`;
    this.band.style.clipPath = `polygon(${px(trail)} 0, ${px(lead)} 0, ${px(lead - slant)} ${px(h)}, ${px(trail - slant)} ${px(h)})`;
    if (p >= 1) this.end();
  }

  end(): void {
    if (this.done) return;
    this.done = true;
    this.node.remove();
  }
}
