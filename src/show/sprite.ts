/**
 * One piece of the show's page layer (a word, a plate, a tag). It writes to
 * the page only when what it shows visibly changes: opacity in steps of 1/50,
 * position in whole pixels, scale in steps of 1/200. A sprite at opacity 0 is
 * hidden once and then costs nothing.
 */
export class Sprite {
  readonly el: HTMLElement;
  private shown = false;
  private o = -1;
  private x = Number.NaN;
  private y = Number.NaN;
  private s = Number.NaN;
  private readonly texts = new Map<HTMLElement, string>();
  private colour = '';

  constructor(el: HTMLElement) {
    this.el = el;
    el.style.visibility = 'hidden';
  }

  /** Hide (opacity 0) or place it: centre at (x, y) in CSS pixels. */
  place(opacity: number, x: number, y: number, scale: number): void {
    const o = Math.round(Math.max(0, Math.min(1, opacity)) * 50);
    if (o === 0) {
      if (this.shown) {
        this.shown = false;
        this.el.style.visibility = 'hidden';
      }
      return;
    }
    if (!this.shown) {
      this.shown = true;
      this.el.style.visibility = 'visible';
    }
    if (o !== this.o) {
      this.o = o;
      this.el.style.opacity = String(o / 50);
    }
    const px = Math.round(x);
    const py = Math.round(y);
    const ps = Math.round(scale * 200);
    if (px !== this.x || py !== this.y || ps !== this.s) {
      this.x = px;
      this.y = py;
      this.s = ps;
      this.el.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%) scale(${ps / 200})`;
    }
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Set an element's text (this sprite's own or a child's) when it differs. */
  text(target: HTMLElement, value: string): void {
    if (this.texts.get(target) === value) return;
    this.texts.set(target, value);
    target.textContent = value;
  }

  /** The sprite's accent colour (CSS `--sc`). */
  color(value: string): void {
    if (value === this.colour) return;
    this.colour = value;
    this.el.style.setProperty('--sc', value);
  }
}
