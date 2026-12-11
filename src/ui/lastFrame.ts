import type { Game } from '../Game';

/**
 * The fight's last picture, kept for the results to wipe away: the game's
 * canvas, and a still copy of what the fight drew over it (its banner, its
 * meters, the touch buttons). The game's canvas only holds a drawing until
 * the frame is shown, so the fight is drawn once more and copied in the same
 * task, before the fight leaves and takes its scene with it.
 */
export interface LastFrame {
  picture: HTMLCanvasElement;
  /** What lay over the picture, frozen as it stood; null when nothing did. */
  over: HTMLElement | null;
}

let kept: LastFrame | null = null;

/** Draws the fight as it stands now and keeps a copy. Call it before the results replace the fight. */
export function keepLastFrame(game: Game): void {
  kept = null;
  const renderer = game.renderer;
  if (renderer.contextLost) return;
  const source = renderer.canvas;
  if (source.width < 2 || source.height < 2) return;
  renderer.render(0);
  const picture = document.createElement('canvas');
  picture.width = source.width;
  picture.height = source.height;
  const context = picture.getContext('2d');
  if (!context) return;
  context.drawImage(source, 0, 0);
  kept = { picture, over: freezeOver() };
}

/** The kept picture, once: the next screen to ask gets nothing. */
export function takeLastFrame(): LastFrame | null {
  const frame = kept;
  kept = null;
  return frame;
}

/**
 * A still copy of everything shown over the game's canvas: each layer is
 * cloned, and every piece that was moving keeps the place, size and shade
 * it had at this moment, so the copy is the same picture and never plays.
 */
function freezeOver(): HTMLElement | null {
  const layers = ['ui', 'touch']
    .map((id) => document.getElementById(id))
    .filter((layer): layer is HTMLElement => Boolean(layer && layer.childElementCount > 0 && getComputedStyle(layer).display !== 'none'));
  if (layers.length === 0) return null;
  const over = document.createElement('div');
  over.className = 'bf-last-over';
  const scoped = layerRules();
  for (const layer of layers) {
    const copy = layer.cloneNode(true) as HTMLElement;
    copy.removeAttribute('id');
    copy.classList.add('bf-last-layer');
    copy.style.zIndex = getComputedStyle(layer).zIndex;
    freeze(layer, copy, scoped);
    over.appendChild(copy);
  }
  return over;
}

/**
 * The fight's style rules written for what sits in one of the layers by its
 * id (#ui, #touch). The copy has no id, two elements may not share one, so
 * a piece one of these rules styles takes the values it showed, written on
 * the piece itself.
 */
function layerRules(): CSSStyleRule[] {
  const found: CSSStyleRule[] = [];
  const walk = (rules: CSSRuleList): void => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        if (/#(ui|touch)\b/.test(rule.selectorText)) found.push(rule);
      } else if ('cssRules' in rule) {
        walk((rule as CSSGroupingRule).cssRules);
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      // A sheet from another origin cannot be read, and none of those style the layers.
    }
  }
  return found;
}

function freeze(from: Element, to: Element, scoped: CSSStyleRule[]): void {
  if (from instanceof HTMLElement || from instanceof SVGElement) {
    const target = to as HTMLElement;
    const style = getComputedStyle(from);
    for (const rule of scoped) {
      if (!matches(from, rule.selectorText)) continue;
      for (let i = 0; i < rule.style.length; i += 1) {
        const name = rule.style.item(i);
        target.style.setProperty(name, style.getPropertyValue(name));
      }
    }
    if (from.getAnimations().length > 0 || style.transitionProperty !== 'all') {
      target.style.animation = 'none';
      target.style.transition = 'none';
      target.style.transform = style.transform;
      target.style.opacity = style.opacity;
      target.style.filter = style.filter;
      target.style.clipPath = style.clipPath;
      target.style.visibility = style.visibility;
    }
    if (from instanceof HTMLCanvasElement && to instanceof HTMLCanvasElement) {
      to.getContext('2d')?.drawImage(from, 0, 0);
    }
  }
  const a = from.children;
  const b = to.children;
  for (let i = 0; i < a.length && i < b.length; i += 1) freeze(a[i]!, b[i]!, scoped);
}

/** A selector some engines refuse (a pseudo-element, a newer form) styles nothing here. */
function matches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
}
