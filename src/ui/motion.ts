import { events } from '../core/events';
import { el } from './dom';

/**
 * How every menu moves, in one place. The numbers here are written onto the
 * page as CSS custom properties (`--m-*`), so styles.css and pages.css read
 * the same durations, curves and distances the code uses.
 *
 * A screen change is a short handover: the old screen's root stays on top
 * for a moment, already deaf to input, and slides away while the new
 * screen's pieces arrive one after another. The new screen takes presses
 * from its first frame, and every piece is solid well inside DEAD_LIMIT.
 *
 * With the calm setting (reduced motion) nothing here moves: screens cut,
 * numbers show their final value and a locked thing only says why.
 */
export const MOTION = {
  /** Ms. A press squashes and springs back. */
  press: 110,
  /** Ms. Hover or keyboard focus lifts a pressable. */
  lift: 140,
  /** Ms. The old screen leaving. */
  leave: 180,
  /** Ms. The new screen's first piece starts after this. */
  hand: 0,
  /** Ms. One piece of a screen arriving. */
  enter: 240,
  /** Ms between pieces (top bar, then content, then actions). */
  step: 35,
  /** At most this many steps of delay, so a long list is never slow to take a press. */
  maxSteps: 3,
  /** Ms between the items of a list (cards, tiles). */
  listStep: 30,
  /** At most this much delay across a list, however long. */
  listMax: 110,
  /** Ms. A number counting up. */
  count: 700,
  /** Ms. A locked thing wobbling. */
  wobble: 340,
  /** Ms. How long a locked thing's reason stays up. */
  say: 1700,
  /** Px, at 1920x1080 (scaled with the menu unit). */
  liftBy: 4,
  /** Px. How far a piece travels as it arrives. */
  riseBy: 26,
  /** Scale a press squashes to. */
  squash: 0.93,
  /** Curves. `pop` overshoots and settles, `out` decelerates, `in` accelerates away. */
  curves: {
    pop: 'cubic-bezier(0.3, 1.6, 0.45, 1)',
    out: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
    in: 'cubic-bezier(0.55, 0, 0.9, 0.4)',
    spring: 'cubic-bezier(0.25, 2.1, 0.4, 0.8)',
  },
} as const;

/** No press may wait longer than this for the screen it opened. */
export const DEAD_LIMIT = 250;

let installed = false;

/** Writes the motion rules onto the page and starts watching screen changes. Safe to call often. */
export function installMotion(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const style = document.documentElement.style;
  const ms = (value: number) => `${value}ms`;
  style.setProperty('--m-press', ms(MOTION.press));
  style.setProperty('--m-lift', ms(MOTION.lift));
  style.setProperty('--m-leave', ms(MOTION.leave));
  style.setProperty('--m-hand', ms(MOTION.hand));
  style.setProperty('--m-enter', ms(MOTION.enter));
  style.setProperty('--m-step', ms(MOTION.step));
  style.setProperty('--m-list-step', ms(MOTION.listStep));
  style.setProperty('--m-list-max', ms(MOTION.listMax));
  style.setProperty('--m-wobble', ms(MOTION.wobble));
  // Distances are px at 1920 wide, scaled with the menu unit (19.2 px there), never under 2 px.
  style.setProperty('--m-lift-by', `max(2px, calc(var(--u, 1px) * ${(MOTION.liftBy / 19.2).toFixed(3)}))`);
  style.setProperty('--m-rise-by', `max(6px, calc(var(--u, 1px) * ${(MOTION.riseBy / 19.2).toFixed(3)}))`);
  style.setProperty('--m-squash', String(MOTION.squash));
  for (const [name, curve] of Object.entries(MOTION.curves)) style.setProperty(`--m-${name}`, curve);
  const ui = document.getElementById('ui');
  if (ui) watchScreens(ui);
  listenForSilence();
}

function calm(): boolean {
  return document.documentElement.classList.contains('bf-calm');
}

/** Roots that change screens: menus, online pages and their overlays. */
function isScreenRoot(node: Node): node is HTMLElement {
  return node instanceof HTMLElement && (node.matches('.bf-menu, .bf-online-screen')) && !node.classList.contains('bf-leaving');
}

/**
 * Watches #ui: a screen root taken away comes back for a moment as the
 * leaving copy, and a screen root put in has its pieces numbered so they
 * arrive in order. Observer callbacks run after the whole screen change, so
 * the leaving copy goes on top of the new screen in the same frame.
 */
function watchScreens(ui: HTMLElement): void {
  new MutationObserver((records) => {
    const added: HTMLElement[] = [];
    const removed: HTMLElement[] = [];
    for (const record of records) {
      for (const node of record.removedNodes) if (isScreenRoot(node) && !node.isConnected) removed.push(node);
      for (const node of record.addedNodes) if (isScreenRoot(node)) added.push(node);
    }
    for (const root of added) arrive(root);
    // A root both added and removed in one change (a screen that opened and closed at once) never shows.
    const arrived = added.filter((root) => root.isConnected);
    if (arrived.length > 0) for (const root of removed) leave(ui, root);
  }).observe(ui, { childList: true });
}

/** Numbers a new screen's direct pieces: top bar first, then the rest in the order they stand. */
function arrive(root: HTMLElement): void {
  if (calm()) return;
  root.classList.add('bf-arriving');
  let piece = 0;
  for (const child of Array.from(root.children)) {
    if (!(child instanceof HTMLElement) || child.matches('.bf-scene')) continue;
    child.style.setProperty('--piece', String(Math.min(piece, MOTION.maxSteps)));
    piece += 1;
  }
  window.setTimeout(() => root.classList.remove('bf-arriving'), MOTION.hand + MOTION.step * MOTION.maxSteps + MOTION.enter + 40);
}

/**
 * The old screen, back for a moment on top of the new one: deaf to every
 * press and to the keyboard, hidden from readers, sliding and fading away.
 * It stands in a closed shadow root of its own, drawn with the page's
 * styles, so nothing that looks the page up (the keys, a screen, a test)
 * can find the old screen's pieces twice; in the page's order it comes
 * before the new screen, which stays the last thing in #ui.
 */
function leave(ui: HTMLElement, root: HTMLElement): void {
  // A story disposes its cast on exit. Never fade an empty stage over the victory animation.
  if (calm() || root.matches('.bf-encore, .bf-boss-clear')) return;
  const styles = pageStyles();
  if (!styles) return;
  root.classList.remove('bf-arriving');
  root.classList.add('bf-leaving');
  root.querySelectorAll('.bf-stage-canvas').forEach((canvas) => canvas.remove());
  const host = document.createElement('div');
  host.className = 'bf-leaving-host';
  host.inert = true;
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position: fixed; inset: 0; z-index: 50; pointer-events: none;';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.adoptedStyleSheets = [styles];
  // The page's rules are written for screens inside #ui: the copy stands in one too.
  const frame = document.createElement('div');
  frame.id = 'ui';
  frame.append(root);
  shadow.append(frame);
  ui.insertBefore(host, ui.firstChild);
  window.setTimeout(() => host.remove(), MOTION.leave + 20);
}

let shared: { key: string; sheet: CSSStyleSheet } | null = null;

/**
 * The page's styles as one sheet a shadow root can take, made again only
 * when the page's styles change (a new sheet, or rules added in development).
 */
function pageStyles(): CSSStyleSheet | null {
  if (typeof CSSStyleSheet === 'undefined' || !('replaceSync' in CSSStyleSheet.prototype)) return null;
  const sheets: CSSRuleList[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      sheets.push(sheet.cssRules);
    } catch {
      // A sheet from another origin cannot be read; the menus have none.
    }
  }
  const key = sheets.map((rules) => rules.length).join(',');
  if (shared?.key === key) return shared.sheet;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(sheets.flatMap((rules) => Array.from(rules, (rule) => rule.cssText)).filter((text) => !text.startsWith('@import')).join('\n'));
  shared = { key, sheet };
  return sheet;
}

/**
 * Staggers a list's items as they arrive: each item gets its place (`--i`),
 * and the CSS caps the delay at the list maximum, so the last item of a
 * long list is as quick to take a press as the first of a short one.
 */
export function stagger(items: Iterable<HTMLElement>): void {
  let index = 0;
  for (const item of items) {
    item.style.setProperty('--i', String(index));
    item.classList.add('bf-list-in');
    index += 1;
  }
}

const counting = new WeakMap<HTMLElement, number>();

/**
 * Counts a number up from `from` to `to` in the node, formatted by `format`.
 * Calm shows the final number at once. Returns when it will land, in ms.
 */
export function countUp(
  node: HTMLElement,
  to: number,
  opts: { from?: number; ms?: number; format?: (value: number) => string; tick?: boolean } = {},
): number {
  const format = opts.format ?? ((value: number) => Math.round(value).toLocaleString('en-US'));
  const from = opts.from ?? 0;
  const ms = opts.ms ?? MOTION.count;
  const old = counting.get(node);
  if (old) cancelAnimationFrame(old);
  if (calm() || ms <= 0 || from === to || typeof requestAnimationFrame !== 'function') {
    node.textContent = format(to);
    return 0;
  }
  const start = performance.now();
  let lastShown = '';
  const frame = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    const eased = 1 - Math.pow(1 - t, 3);
    const text = format(from + (to - from) * eased);
    if (text !== lastShown) {
      node.textContent = text;
      lastShown = text;
    }
    if (t < 1) counting.set(node, requestAnimationFrame(frame));
    else {
      counting.delete(node);
      node.classList.remove('bf-counting');
      void node.offsetWidth;
      node.classList.add('bf-counted');
    }
  };
  node.textContent = format(from);
  node.classList.add('bf-counting');
  counting.set(node, requestAnimationFrame(frame));
  return ms;
}

/**
 * A locked thing pressed: it wobbles, buzzes and says why in a bubble over
 * itself. Calm skips the wobble and keeps the words.
 */
export function lockedPress(node: HTMLElement, reason: string): void {
  events.emit('ui', { kind: 'locked' });
  if (!calm()) {
    node.classList.remove('bf-wobble');
    void node.offsetWidth;
    node.classList.add('bf-wobble');
  }
  const host = node.closest<HTMLElement>('.bf-menu, .bf-online-screen') ?? document.body;
  host.querySelectorAll('.bf-lock-say').forEach((old) => old.remove());
  const bubble = el('div', 'bf-lock-say', host);
  bubble.setAttribute('role', 'status');
  bubble.textContent = reason;
  const box = node.getBoundingClientRect();
  const hostBox = host.getBoundingClientRect();
  bubble.style.left = `${box.left + box.width / 2 - hostBox.left}px`;
  bubble.style.top = `${Math.max(8, box.top - hostBox.top + Math.min(box.height * 0.35, 60))}px`;
  window.setTimeout(() => bubble.remove(), MOTION.say);
}

/**
 * Every press makes a sound. Screens pick their own (confirm, back, buy,
 * error); a press that made none gets the plain one here once the click has
 * finished, so nothing pressable is ever silent.
 */
let heard = 0;
function listenForSilence(): void {
  events.on('ui', () => {
    heard += 1;
  });
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button, [role="button"], a[href]') : null;
    if (!target || !target.closest('#ui')) return;
    const before = heard;
    window.setTimeout(() => {
      if (heard !== before) return;
      events.emit('ui', { kind: pressSound(target) });
    }, 0);
  }, true);
}

/** The sound a press gets when its screen chose none. */
export function pressSound(target: HTMLElement): 'back' | 'error' | 'move' | 'confirm' {
  if (target.matches('.bf-back, [data-back]')) return 'back';
  if (target.getAttribute('aria-disabled') === 'true' || (target instanceof HTMLButtonElement && target.disabled)) return 'error';
  if (target.matches('[role="tab"], [aria-pressed], [role="switch"], .bf-tab')) return 'move';
  return 'confirm';
}
