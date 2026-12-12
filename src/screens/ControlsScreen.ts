import { events } from '../core/events';
import type { Game } from '../Game';
import { BUTTON_SIZES, buttonSizeOf, type ButtonSize } from '../input/controlSettings';
import { lastDevice, type InputDevice } from '../input/device';
import { TOUCH_LABELS, touchIcon } from '../input/touch';
import type { TouchButtonId } from '../input/touchPad';
import { el } from '../ui/dom';
import { calmMotion, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { pictureSvg } from '../ui/pagePictures';
import '../ui/hud/caps.css';
import '../ui/pages.css';
import { touchPicture } from '../ui/hud/touchPicture';
import { keyCap } from '../ui/keyCaps';
import { heroFor } from '../ui/heroMemory';
import { MoveDemos, type DemoMove } from '../ui/moveDemo';
import { GameplayScreen } from './GameplayScreen';
import type { Screen } from './Screen';

/** Which live move each row's picture stands for; rows not here are not moves. */
const MOVES: Partial<Record<string, DemoMove>> = { move: 'move', jump: 'jump', sword: 'attack', bolt: 'weapon', fall: 'drop', drop: 'drop' };

/**
 * One set of controls at a time, starting with the device the player last
 * used. Each move has a card with a small live fighter doing it, the keys
 * for it in big caps lighting up in time, and its few words under them.
 * The keys that are not moves (pause, menus) are a strip of small tiles.
 *
 * Opened as help during an online fight, which keeps going while you read,
 * the cards hold still drawings instead, so nothing extra draws.
 */
export class ControlsScreen implements Screen {
  readonly isOverlay = true;
  private root: HTMLElement | null = null;
  private demos: MoveDemos | null = null;
  private view: HTMLElement | null = null;

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    // Pushed on the screen stack, this page runs; entered by an online fight
    // as its help, the fight stays on top and runs, and this page only shows.
    const live = game.screens.top === this;
    const using = lastDevice();
    const root = this.root = menuRoot(game, 'bf-pages bf-controls-page', 'ice');
    topBar(root, { title: 'HOW TO PLAY', onBack: () => game.screens.pop() });
    const tabs = el('div', 'bf-control-tabs', root);
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Control type');
    const view = this.view = el('div', 'bf-control-view', root);
    const panel = el('div', 'bf-control-panel', view);
    const hint = el('span', 'bf-scroll-hint', view);
    hint.textContent = 'More below ▼';
    hint.setAttribute('aria-hidden', 'true');
    panel.addEventListener('scroll', () => this.markScroll(), { passive: true });
    const buttons = new Map<InputDevice, HTMLButtonElement>();
    const show = (device: InputDevice): void => {
      for (const [id, tab] of buttons) {
        tab.classList.toggle('bf-page-picked', id === device);
        tab.setAttribute('aria-pressed', String(id === device));
      }
      this.demos?.dispose();
      this.demos = null;
      panel.replaceChildren();
      panel.scrollTop = 0;
      if (live) {
        const hero = heroFor(game.save);
        this.demos = new MoveDemos(view, hero.characterId, game.save.skins[hero.characterId], hero.weaponId, () => calmMotion(game));
      }
      if (device === 'touch') this.buildTouch(game, panel, game.input.isTouch);
      else drawRows(panel, device === 'keys' ? KEY_ROWS : PAD_ROWS, this.demos);
      this.markScroll();
    };
    for (const device of ['keys', 'pad', 'touch'] as const) {
      const tab = menuButton(TAB_NAMES[device], () => {
        events.emit('ui', { kind: 'tab' });
        show(device);
      }, { tone: 'plain', size: 'lg', parent: tabs });
      buttons.set(device, tab);
    }
    show(using);

    events.emit('ui', { kind: 'confirm' });
  }

  exit(game: Game): void {
    // Only a fight underneath wants its touch controls back (the pop already
    // happened, so `top` is the screen below).
    if (game.screens.top instanceof GameplayScreen) game.input.setGameplayControlsActive(true);
    this.demos?.dispose();
    this.demos = null;
    this.view = null;
    this.root?.remove();
    this.root = null;
  }

  update(_game: Game, dt: number): void { this.demos?.update(dt); }

  render(): void {
    this.demos?.render();
  }

  onResize(): void { this.markScroll(); }

  /** A panel longer than its box fades at the bottom and says there is more, until scrolled to the end. */
  private markScroll(): void {
    const view = this.view;
    const panel = view?.querySelector<HTMLElement>('.bf-control-panel');
    if (!view || !panel) return;
    view.classList.toggle('bf-scrolls', panel.scrollHeight - panel.clientHeight - panel.scrollTop > 4);
  }

  /** The phone picture, the moves, what each button does and, on touch devices, the two touch settings. */
  private buildTouch(game: Game, col: HTMLElement, touchDevice: boolean): void {
    const body = el('div', 'bf-control-touch', col);
    const left = el('div', 'bf-control-touch-picture', body);
    const pictureBox = el('div', '', left);
    const settings = game.save.settings;
    const redraw = (): void => pictureBox.replaceChildren(touchPicture(settings.stick, settings.touchScale));
    redraw();
    drawRows(body, TOUCH_ROWS.filter(({ picture }) => picture !== 'fall' && picture !== 'pause'), this.demos);
    drawTiles(left, TOUCH_ROWS.filter(({ picture }) => picture === 'fall' || picture === 'pause'));
    if (!touchDevice) return;

    // Each button says how YOUR controls are now; pressing it changes them.
    const row = el('div', 'bf-control-touch-settings', left);
    const stickLabel = (): string => (settings.stick === 'floating' ? 'STICK FOLLOWS THUMB' : 'STICK STAYS PUT');
    const stickBtn = menuButton(stickLabel(), () => {
      settings.stick = settings.stick === 'floating' ? 'fixed' : 'floating';
      stickBtn.querySelector('.bf-btn-label')!.textContent = stickLabel();
      game.persist();
      redraw();
    }, { tone: 'plain', size: 'lg', parent: row });
    const order: ButtonSize[] = ['small', 'normal', 'big'];
    const sizeLabel = (): string => `BUTTONS ${buttonSizeOf(settings.touchScale).toUpperCase()}`;
    const sizeBtn = menuButton(sizeLabel(), () => {
      const now = order.indexOf(buttonSizeOf(settings.touchScale));
      settings.touchScale = BUTTON_SIZES[order[(now + 1) % order.length]!];
      sizeBtn.querySelector('.bf-btn-label')!.textContent = sizeLabel();
      game.persist();
      redraw();
    }, { tone: 'plain', size: 'lg', parent: row });
  }
}

const TAB_NAMES: Record<InputDevice, string> = {
  keys: 'KEYBOARD + MOUSE',
  pad: 'CONTROLLER',
  touch: 'TOUCH',
};

/**
 * One line: groups of caps (space-separated within a group; "~text" is a
 * plain word, "@id" a touch button) joined by "or", and what they do.
 */
interface ControlRow {
  /** A drawing of what the control does. */
  picture: string;
  keys: string[];
  join?: string;
  what: string;
  tip?: string;
}

/**
 * The rows as cards: a move gets a big card with its live fighter (or its
 * drawing, without `demos`), the rest go in one strip of small tiles.
 */
function drawRows(parent: HTMLElement, rows: readonly ControlRow[], demos: MoveDemos | null): void {
  const moves = rows.filter(({ picture }) => MOVES[picture]);
  const others = rows.filter(({ picture }) => !MOVES[picture]);
  if (moves.length) {
    const grid = el('div', 'bf-control-moves', parent);
    for (const row of moves) {
      const card = el('div', 'bf-move-card', grid);
      const stage = el('div', 'bf-move-stage', card);
      stage.dataset.content = '';
      const caps = drawCaps(card, row);
      drawWords(card, row);
      if (demos) {
        stage.setAttribute('aria-hidden', 'true');
        const keys = Array.from(caps.querySelectorAll<HTMLElement>('[data-key]'));
        demos.add(stage, MOVES[row.picture]!, (pressing) => {
          for (const key of keys) key.classList.toggle('bf-key-lit', pressing.includes(key.dataset.key!));
        });
      } else el('span', 'bf-control-picture', stage).innerHTML = pictureSvg(row.picture);
    }
  }
  if (others.length) drawTiles(parent, others);
}

/** Rows as one strip of small tiles: a drawing, the keys and the words. */
function drawTiles(parent: HTMLElement, rows: readonly ControlRow[]): void {
  const strip = el('div', 'bf-control-more', parent);
  for (const row of rows) {
    const tile = el('div', 'bf-control-tile', strip);
    el('span', 'bf-control-picture', tile).innerHTML = pictureSvg(row.picture);
    drawCaps(tile, row);
    drawWords(tile, row);
  }
}

/** A row's caps: groups of keys joined by "or", each key marked with the name the moves light. */
function drawCaps(parent: HTMLElement, row: ControlRow): HTMLElement {
  const keys = el('span', 'bf-control-caps', parent);
  row.keys.forEach((group, index) => {
    if (index > 0) el('span', 'bf-control-or', keys).textContent = row.join ?? 'or';
    for (const token of group.split(' ')) {
      let cap: HTMLElement;
      if (token.startsWith('~')) {
        cap = el('span', 'bf-control-word', keys);
        cap.textContent = token.slice(1).replace(/_/g, ' ');
      } else if (token.startsWith('@')) cap = touchCap(token.slice(1) as TouchButtonId | 'stick', keys);
      else cap = keyCap(token, keys);
      cap.dataset.key = token;
    }
  });
  return keys;
}

function drawWords(parent: HTMLElement, row: ControlRow): void {
  const what = el('span', 'bf-control-action', parent);
  el('b', '', what).textContent = row.what;
  if (row.tip) el('small', '', what).textContent = row.tip;
}

/** A small copy of a touch button, or of the stick. */
function touchCap(id: TouchButtonId | 'stick', parent: HTMLElement): HTMLElement {
  const cap = el('span', `cs-tcap cs-tcap-${id}`, parent);
  if (id === 'stick') {
    cap.setAttribute('aria-label', 'stick');
    el('span', 'cs-tcap-knob', cap);
    return cap;
  }
  cap.setAttribute('aria-label', id === 'pause' ? 'pause button' : `${TOUCH_LABELS[id].toLowerCase()} button`);
  const icon = touchIcon(id);
  icon.setAttribute('class', 'cs-tcap-icon');
  cap.appendChild(icon);
  return cap;
}

// Desktop: left hand on WASD, right hand on the mouse. Attacks go toward the
// pointer, so you never have to turn around first.
const KEY_ROWS: ControlRow[] = [
  { picture: 'move', keys: ['A D', '← →'], what: 'MOVE' },
  { picture: 'jump', keys: ['SPACE', 'W', '↑'], what: 'JUMP', tip: 'Press again in the air to jump twice.' },
  { picture: 'sword', keys: ['LMB'], what: 'ATTACK', tip: 'Aim and click 3 times. Add W or S on hit 2 or 3.' },
  { picture: 'bolt', keys: ['RMB', 'E'], what: 'WEAPON', tip: 'Aim with the mouse. Wait to use it again.' },
  { picture: 'fall', keys: ['S', '↓'], what: 'FALL FAST', tip: 'Hold in the air. S + SPACE drops through a platform.' },
  { picture: 'pause', keys: ['ESC', 'P'], what: 'PAUSE', tip: 'Esc is at the top left.' },
  { picture: 'keyboard', keys: ['J', 'K'], join: 'and', what: 'WITHOUT MOUSE', tip: 'J or Z to hit. K or X for your weapon.' },
  { picture: 'arrows', keys: ['↑ ↓ ← →', 'ENTER'], join: 'then', what: 'MENUS', tip: 'Arrows pick. Enter opens. Esc goes back.' },
];

const PAD_ROWS: ControlRow[] = [
  { picture: 'move', keys: ['PAD_STICK', 'PAD_DPAD'], what: 'MOVE' },
  { picture: 'jump', keys: ['PAD_A'], what: 'JUMP', tip: 'Press again in the air to jump twice.' },
  { picture: 'sword', keys: ['PAD_X'], what: 'ATTACK', tip: 'Press 3 times. Try up or down on hit 2 or 3.' },
  { picture: 'bolt', keys: ['PAD_B', 'PAD_RT'], what: 'WEAPON', tip: 'Wait a moment before using it again.' },
  { picture: 'fall', keys: ['~DOWN'], what: 'FALL FAST', tip: 'Hold in the air. DOWN + A drops through a platform.' },
  { picture: 'pause', keys: ['PAD_START'], what: 'PAUSE', tip: 'Unplug your controller and the game pauses for you.' },
  { picture: 'arrows', keys: ['PAD_DPAD', 'PAD_A'], join: 'then', what: 'MENUS', tip: 'B goes back.' },
];

const TOUCH_ROWS: ControlRow[] = [
  { picture: 'move', keys: ['@stick'], what: 'MOVE', tip: 'Drag on the left. Push far to run.' },
  { picture: 'jump', keys: ['@jump'], what: 'JUMP', tip: 'Tap again in the air to jump twice.' },
  { picture: 'sword', keys: ['@attack'], what: 'ATTACK', tip: 'Tap 3 times. Drag up or down on hit 2 or 3.' },
  { picture: 'bolt', keys: ['@weapon'], what: 'WEAPON', tip: 'Use it again when the ring fills.' },
  { picture: 'drop', keys: ['~DOWN_+ @jump'], what: 'DROP DOWN', tip: 'Fall through a platform.' },
  { picture: 'fall', keys: ['~DRAG_DOWN'], what: 'FAST FALL', tip: 'Drag down in the air.' },
  { picture: 'pause', keys: ['@pause'], what: 'PAUSE', tip: 'In the top right corner.' },
];
