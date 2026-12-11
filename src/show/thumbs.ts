/**
 * Phone thumbs: a fighter standing behind the attack, jump or weapon button,
 * or behind the resting stick, is hidden by it. While any fighter's body, or
 * the ledge the player's own fighter stands on, is behind one, it is drawn
 * see-through (`TOUCH_SEE_THROUGH` in input/touch.ts) and comes back when they
 * leave. The camera keeps the player clear of them where the stage allows;
 * this covers where it cannot (a far start on a wide stage). Drawing only:
 * the hit areas never change.
 */
import { TOUCH_QUIET, TOUCH_SEE_THROUGH } from '../input/touch';
import type { Rect, RectList } from './layout';

/** Controls the fighters can hide behind (pause is small and in the corner). */
const SELECTORS = ['#touch [data-touch-block="attack"]', '#touch [data-touch-block="jump"]', '#touch [data-touch-block="weapon"]', '#touch .tc-stick'] as const;
/** Pixels a body may poke under a button's rim before it counts as behind it. */
const RIM = 6;
/** Frames between reads of where the buttons are drawn. */
const READ_EVERY = 30;

interface Button {
  el: HTMLElement;
  cx: number;
  cy: number;
  r: number;
  on: boolean;
}

/** True when the circle at (cx, cy) with radius r overlaps the rectangle. */
export function circleHitsRect(cx: number, cy: number, r: number, box: Rect): boolean {
  const nx = cx < box.l ? box.l : cx > box.r ? box.r : cx;
  const ny = cy < box.t ? box.t : cy > box.b ? box.b : cy;
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

export class SeeThrough {
  private readonly buttons: Button[] = [];
  private age = READ_EVERY;
  private quietOn = false;
  private w = 0;
  private h = 0;

  /** `fighters` are the bodies on screen this frame and `ledge` the player's footing, in CSS pixels. */
  update(fighters: RectList, width: number, height: number, ledge: Rect | null = null): void {
    this.age += 1;
    if (this.age >= READ_EVERY || width !== this.w || height !== this.h) this.read(width, height);
    for (let b = 0; b < this.buttons.length; b += 1) {
      const button = this.buttons[b]!;
      let behind = false;
      if (button.r > 0) {
        for (let i = 0; i < fighters.count && !behind; i += 1) {
          behind = circleHitsRect(button.cx, button.cy, button.r - RIM, fighters.items[i]!);
        }
        if (!behind && ledge) behind = circleHitsRect(button.cx, button.cy, button.r - RIM, ledge);
      }
      if (behind !== button.on) {
        button.on = behind;
        button.el.classList.toggle(TOUCH_SEE_THROUGH, behind);
      }
    }
  }

  /** While `on`, the whole overlay steps aside (the opening splash). Drawing only: touches still land. */
  quiet(on: boolean): void {
    if (on === this.quietOn) return;
    this.quietOn = on;
    if (typeof document !== 'undefined') document.getElementById('touch')?.classList.toggle(TOUCH_QUIET, on);
  }

  dispose(): void {
    this.quiet(false);
    for (const button of this.buttons) if (button.on) button.el.classList.remove(TOUCH_SEE_THROUGH);
    this.buttons.length = 0;
  }

  private read(width: number, height: number): void {
    this.age = 0;
    this.w = width;
    this.h = height;
    if (typeof document === 'undefined') return;
    if (this.buttons.length === 0) {
      for (const selector of SELECTORS) {
        const el = document.querySelector<HTMLElement>(selector);
        if (el) this.buttons.push({ el, cx: 0, cy: 0, r: 0, on: false });
      }
    }
    for (const button of this.buttons) {
      const r = button.el.getBoundingClientRect();
      button.cx = (r.left + r.right) / 2;
      button.cy = (r.top + r.bottom) / 2;
      button.r = Math.min(r.width, r.height) / 2;
    }
  }
}
