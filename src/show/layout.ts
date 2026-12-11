/**
 * Where a word may sit on screen: never over the fighters, the HUD or the
 * touch buttons. Plain rectangle maths in CSS pixels, no page access.
 */
export interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
}

export function rect(): Rect {
  return { l: 0, t: 0, r: 0, b: 0 };
}

export function setRect(out: Rect, l: number, t: number, r: number, b: number): Rect {
  out.l = l;
  out.t = t;
  out.r = r;
  out.b = b;
  return out;
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
}

/** A list of rectangles that is refilled every frame without allocating. */
export class RectList {
  readonly items: Rect[] = [];
  count = 0;

  clear(): void {
    this.count = 0;
  }

  push(l: number, t: number, r: number, b: number): Rect {
    if (this.count === this.items.length) this.items.push(rect());
    const out = setRect(this.items[this.count]!, l, t, r, b);
    this.count += 1;
    return out;
  }

  hits(box: Rect): boolean {
    for (let i = 0; i < this.count; i += 1) if (overlaps(box, this.items[i]!)) return true;
    return false;
  }
}

export interface Placement {
  /** The box's centre column: the one asked for, or one beside it when that column had no room. */
  x: number;
  y: number;
  scale: number;
  /** False when no free spot was found and the word sits at its preferred place, shrunk. */
  clear: boolean;
}

const SCALES = [1, 0.86, 0.72, 0.6] as const;
const probe = rect();

/** Sizes tried in the middle column before any column beside it: a word gives up a little size before it moves aside. */
const MIDDLE_FIRST = 2;

/**
 * The free spot for a box `w` by `h` nearest `preferY` between `top` and
 * `bottom` (searching upward first), in the column centred at `x`, shrinking
 * the box a step at a time when nothing fits. When the middle column has no
 * room at its first two sizes, columns further out on alternate sides are
 * tried too, as long as the box stays between `left` and `right`.
 */
export function placeBox(
  out: Placement,
  x: number,
  w: number,
  h: number,
  preferY: number,
  top: number,
  bottom: number,
  avoid: RectList,
  left = x,
  right = x,
): Placement {
  for (let pass = 0; pass < 2; pass += 1) {
    const sides = pass === 1;
    for (let s = 0; s < (sides ? SCALES.length : MIDDLE_FIRST); s += 1) {
      const scale = SCALES[s]!;
      const bw = w * scale;
      const bh = h * scale;
      const lo = top + bh / 2;
      const hi = bottom - bh / 2;
      if (lo > hi) continue;
      const start = Math.min(hi, Math.max(lo, preferY));
      const step = Math.max(4, bh * 0.2);
      const minX = left + bw / 2;
      const maxX = right - bw / 2;
      const side = Math.max(4, bw * 0.25, (right - left) / 16);
      const middle = !sides || s >= MIDDLE_FIRST;
      for (let c = middle ? 0 : 1; c <= (sides ? 16 : 0); c += 1) {
        const dx = side * Math.ceil(c / 2) * (c % 2 === 1 ? -1 : 1);
        const cx = x + dx;
        if (c > 0) {
          if (x - Math.abs(dx) < minX && x + Math.abs(dx) > maxX) break;
          if (cx < minX || cx > maxX) continue;
        }
        for (let k = 0; k <= 80; k += 1) {
          const up = start - step * k;
          const down = start + step * k;
          if (up < lo && down > hi) break;
          if (up >= lo && free(cx, up, bw, bh, avoid)) return done(out, cx, up, scale, true);
          if (k > 0 && down <= hi && free(cx, down, bw, bh, avoid)) return done(out, cx, down, scale, true);
        }
      }
    }
  }
  const scale = SCALES[SCALES.length - 1]!;
  const bh = h * scale;
  return done(out, x, Math.min(bottom - bh / 2, Math.max(top + bh / 2, preferY)), scale, false);
}

/**
 * The spot a word holds while it is up. A word keeps its spot for as long as
 * that spot stays free, so it does not hop when the camera or the fighters
 * move; when the spot is taken it glides to the new one.
 */
export interface Held {
  on: boolean;
  /** The column the word asked for. */
  ask: number;
  /** Where it is drawn. */
  x: number;
  y: number;
  scale: number;
}

export function held(): Held {
  return { on: false, ask: 0, x: 0, y: 0, scale: 1 };
}

/** Share of the way a pushed word moves to its new spot each frame. */
export const GLIDE = 0.3;

/**
 * Like `placeBox`, but a word that is already up keeps its spot while the spot
 * is free, and moves `GLIDE` of the way to a new one per frame when it is not
 * (all at once when `snap`, or when the way there is not clear). A `pinned`
 * word does not keep a free spot: it goes to the one it asks for the same way.
 * `hold` is updated to where the word is drawn.
 */
export function holdBox(
  out: Placement,
  hold: Held,
  x: number,
  w: number,
  h: number,
  preferY: number,
  top: number,
  bottom: number,
  avoid: RectList,
  snap: boolean,
  left = x,
  right = x,
  pinned = false,
): Placement {
  const same = hold.on && hold.ask === x;
  if (same && !pinned && free(hold.x, hold.y, w * hold.scale, h * hold.scale, avoid)) {
    return done(out, hold.x, hold.y, hold.scale, true);
  }
  placeBox(out, x, w, h, preferY, top, bottom, avoid, left, right);
  const nx = hold.x + (out.x - hold.x) * GLIDE;
  const y = hold.y + (out.y - hold.y) * GLIDE;
  const scale = hold.scale + (out.scale - hold.scale) * GLIDE;
  // A glide never passes over anything the word keeps clear of: it jumps to the new spot instead.
  if (same && !snap && out.clear && free(nx, y, w * scale, h * scale, avoid)) {
    out.x = Math.abs(out.x - nx) < 1 ? out.x : nx;
    out.y = Math.abs(out.y - y) < 1 ? out.y : y;
    out.scale = Math.abs(out.scale - scale) < 0.01 ? out.scale : scale;
  }
  keep(hold, x, out);
  return out;
}

/** Remember `out` as the spot a word asking for column `x` holds. */
export function keep(hold: Held, x: number, out: Placement): void {
  hold.on = true;
  hold.ask = x;
  hold.x = out.x;
  hold.y = out.y;
  hold.scale = out.scale;
}

/** Whether a box `w` by `h` centred on (x, y) touches nothing in `avoid`. */
export function free(x: number, y: number, w: number, h: number, avoid: RectList): boolean {
  setRect(probe, x - w / 2, y - h / 2, x + w / 2, y + h / 2);
  return !avoid.hits(probe);
}

function done(out: Placement, x: number, y: number, scale: number, clear: boolean): Placement {
  out.x = x;
  out.y = y;
  out.scale = scale;
  out.clear = clear;
  return out;
}
