/**
 * Keyboard and gamepad navigation for every menu screen. Generic on purpose:
 * it looks at whatever buttons the TOP screen root under #ui holds, so a new
 * screen gets arrow-key and pad focus for free.
 *
 *   arrows / WASD, d-pad / stick  move focus to the nearest button that way
 *   Enter / Space / J / Z, pad A  press the focused button (first press just focuses)
 *   Esc, pad B  press the screen's back button (the "◀" round button or [data-back])
 *   mouse back (side) button  same as Esc, instead of leaving the site
 *
 * The pad reaches this through `menuMove` / `menuConfirm` / `menuBack`
 * (input/InputManager.ts), the same functions the keys use.
 *
 * A back button consumes Esc before the fight input can read it as Pause.
 */

export type MenuDir = 'left' | 'right' | 'up' | 'down';

const NAV_KEYS: Record<string, MenuDir> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
};
const CONFIRM_KEYS = new Set(['Enter', 'Space', 'KeyJ', 'KeyZ']);
const BACK_KEYS = new Set(['Escape']);

/** Class the focused button wears so the ring shows even after a mouse hover. */
const FOCUS_CLASS = 'bf-kb-focus';

/** Installs the global handler; returns an uninstaller. */
export function installMenuKeys(target: Window = window): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (isEditableTarget(event.target)) return;
    const dir = NAV_KEYS[event.code];
    if (dir) {
      if (menuMove(dir)) event.preventDefault();
      return;
    }
    if (event.repeat) return;
    if (CONFIRM_KEYS.has(event.code)) {
      // Enter on a focused button already clicks natively: don't double up.
      if (menuConfirm(event.code !== 'Enter')) event.preventDefault();
      return;
    }
    if (BACK_KEYS.has(event.code) && menuBack()) event.preventDefault();
  };
  const onMouseUp = (event: MouseEvent): void => {
    if (event.button !== 3) return;
    const root = topMenuRoot();
    const back = root ? backButton(root) : null;
    if (!back) return; // nothing to go back to in-game: let the browser have it
    event.preventDefault(); // stay on the site; Chrome navigates on mouseup
    back.click();
  };
  const onFocusOut = (event: FocusEvent): void => {
    (event.target as HTMLElement | null)?.classList?.remove(FOCUS_CLASS);
  };
  target.addEventListener('keydown', onKeyDown, { capture: true });
  target.addEventListener('focusout', onFocusOut, { capture: true });
  target.addEventListener('mouseup', onMouseUp, { capture: true });
  return () => {
    target.removeEventListener('keydown', onKeyDown, { capture: true });
    target.removeEventListener('mouseup', onMouseUp, { capture: true });
    target.removeEventListener('focusout', onFocusOut, { capture: true });
  };
}

/** Moves focus one button in `dir`. Returns false when no menu is up. */
export function menuMove(dir: MenuDir): boolean {
  const root = topMenuRoot();
  if (!root) return false;
  moveFocus(root, dir);
  return true;
}

/**
 * Presses the focused button, or focuses the main one when nothing has focus
 * yet. `click` false only focuses (the browser clicks on Enter by itself).
 * Returns false when no menu is up.
 */
export function menuConfirm(click = true): boolean {
  const root = topMenuRoot();
  if (!root) return false;
  const focused = focusedButton(root);
  if (!focused) {
    setFocus(root, initialButton(root));
    return true;
  }
  if (click) focused.click();
  return click;
}

/** Presses the screen's back button. Returns false when it has none. */
export function menuBack(): boolean {
  const root = topMenuRoot();
  const back = root ? backButton(root) : null;
  if (!back) return false;
  back.click();
  return true;
}

/** The last #ui child that holds any usable button = the active menu. */
function topMenuRoot(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const ui = document.getElementById('ui');
  if (!ui) return null;
  for (let i = ui.children.length - 1; i >= 0; i -= 1) {
    const child = ui.children[i] as HTMLElement;
    if (buttonsIn(child).length > 0) return child;
  }
  return null;
}

function buttonsIn(root: HTMLElement): HTMLButtonElement[] {
  const all = Array.from(root.querySelectorAll('button'));
  const scrollablePage = root.matches('.bf-pages');
  return all.filter((b) => !b.disabled && isVisible(b, scrollablePage));
}

/** Laid out and on screen. Uses offset sizes so a pop-in animation (scale
 * from 0) doesn't hide a button from the very first key press. */
function isVisible(el: HTMLElement, scrollablePage: boolean): boolean {
  if (el.offsetWidth === 0 || el.offsetHeight === 0) return false;
  const rect = el.getBoundingClientRect();
  if (scrollablePage && el.closest('.bf-page-scroll')) return getComputedStyle(el).visibility !== 'hidden';
  if (rect.bottom < 0 || rect.right < 0) return false;
  if (window.innerHeight > 0 && rect.top > window.innerHeight) return false;
  if (window.innerWidth > 0 && rect.left > window.innerWidth) return false;
  return getComputedStyle(el).visibility !== 'hidden';
}

function focusedButton(root: HTMLElement): HTMLButtonElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLButtonElement) || active.disabled) return null;
  return root.contains(active) ? active : null;
}

/** Where focus lands first: the current pick if the screen shows one, then
 * the green "go" button, else the top-most of the biggest buttons: the main
 * action on every screen, never the little back arrow or the settings gear. */
function initialButton(root: HTMLElement): HTMLButtonElement | null {
  const available = buttonsIn(root);
  const first = available.find((button) => button.dataset.menuFirst !== undefined);
  if (first) return first;
  const buttons = available.filter((button) => !isBack(button));
  if (buttons.length === 0) return backButton(root);
  const selected = buttons.find((b) =>
    b.classList.contains('bf-tile-selected')
    || b.classList.contains('bf-page-picked')
    || b.classList.contains('bf-level-next')
    || b.classList.contains('bf-button-green'),
  );
  if (selected) return selected;
  const areas = buttons.map((b) => {
    const rect = b.getBoundingClientRect();
    return rect.width * rect.height;
  });
  const maxArea = Math.max(...areas);
  const index = areas.findIndex((area) => area >= maxArea * 0.9);
  return buttons[index] ?? null;
}

function backButton(root: HTMLElement): HTMLButtonElement | null {
  return buttonsIn(root).find(isBack) ?? null;
}

function isBack(button: HTMLButtonElement): boolean {
  return button.dataset.back !== undefined || button.textContent?.trim() === '◀';
}

function setFocus(root: HTMLElement, button: HTMLButtonElement | null): void {
  if (!button) return;
  for (const stale of root.querySelectorAll(`.${FOCUS_CLASS}`)) stale.classList.remove(FOCUS_CLASS);
  button.classList.add(FOCUS_CLASS);
  button.focus({ preventScroll: false });
  button.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

function moveFocus(root: HTMLElement, dir: MenuDir): void {
  const from = focusedButton(root);
  if (!from) {
    setFocus(root, initialButton(root));
    return;
  }
  const next = neighbor(from, buttonsIn(root), dir);
  if (next) setFocus(root, next);
}

/**
 * Nearest button in `dir`, three passes like TV/console UIs:
 *  1. beam: anything whose row/column overlaps ours; nearest wins
 *  2. cone: within ~30° of straight ahead (so "right" from a tile row skips
 *     the tiny back arrow up in the corner and lands on the bar below)
 *  3. anything ahead at all, so a lone button still gets reached
 * Nothing behind us ever counts.
 */
function neighbor<T extends HTMLElement>(from: HTMLElement, candidates: T[], dir: MenuDir): T | null {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  const horizontal = dir === 'left' || dir === 'right';
  const best: (T | null)[] = [null, null, null];
  const bestScore = [Infinity, Infinity, Infinity];
  for (const cand of candidates) {
    if (cand === from) continue;
    const b = cand.getBoundingClientRect();
    const bx = b.left + b.width / 2;
    const by = b.top + b.height / 2;
    const ahead = dir === 'left' ? ax - bx : dir === 'right' ? bx - ax : dir === 'up' ? ay - by : by - ay;
    if (ahead <= 0) continue;
    const perp = horizontal ? Math.abs(by - ay) : Math.abs(bx - ax);
    const overlap = horizontal
      ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      : Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const pass = overlap > 0 ? 0 : perp <= ahead * 0.6 ? 1 : 2;
    const score = pass === 0 ? ahead : ahead + perp * 1.5;
    if (score < bestScore[pass]!) {
      bestScore[pass] = score;
      best[pass] = cand;
    }
  }
  return best[0] ?? best[1] ?? best[2] ?? null;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || target.isContentEditable
  );
}
