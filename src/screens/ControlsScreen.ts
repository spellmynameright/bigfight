import { events } from '../core/events';
import type { Game } from '../Game';
import { BUTTON_SIZES, buttonSizeOf, type ButtonSize } from '../input/controlSettings';
import { lastDevice, type InputDevice } from '../input/device';
import { TOUCH_LABELS, touchIcon } from '../input/touch';
import type { TouchButtonId } from '../input/touchPad';
import { el } from '../ui/dom';
import { menuButton, menuRoot, topBar } from '../ui/menuKit';
import { pictureSvg } from '../ui/pagePictures';
import '../ui/hud/caps.css';
import '../ui/pages.css';
import { touchPicture } from '../ui/hud/touchPicture';
import { keyCap } from '../ui/keyCaps';
import { GameplayScreen } from './GameplayScreen';
import type { Screen } from './Screen';

/** One set of controls at a time, starting with the device the player last used. */
export class ControlsScreen implements Screen {
  readonly isOverlay = true;
  private root: HTMLElement | null = null;

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const using = lastDevice();
    const root = this.root = menuRoot(game, 'bf-pages bf-controls-page', 'ice');
    topBar(root, { title: 'HOW TO PLAY', onBack: () => game.screens.pop() });
    const tabs = el('div', 'bf-control-tabs', root);
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Control type');
    const panel = el('div', 'bf-control-panel', root);
    const buttons = new Map<InputDevice, HTMLButtonElement>();
    const show = (device: InputDevice): void => {
      for (const [id, tab] of buttons) {
        tab.classList.toggle('bf-page-picked', id === device);
        tab.setAttribute('aria-pressed', String(id === device));
      }
      panel.replaceChildren();
      panel.scrollTop = 0;
      if (device === 'touch') this.buildTouch(game, panel, game.input.isTouch);
      else drawRows(panel, device === 'keys' ? KEY_ROWS : PAD_ROWS);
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
    this.root?.remove();
    this.root = null;
  }

  update(): void {}

  /** The phone picture, what each button does and, on touch devices, the two touch settings. */
  private buildTouch(game: Game, col: HTMLElement, touchDevice: boolean): void {
    const body = el('div', 'bf-control-touch', col);
    const left = el('div', 'bf-control-touch-picture', body);
    const pictureBox = el('div', '', left);
    const settings = game.save.settings;
    const redraw = (): void => pictureBox.replaceChildren(touchPicture(settings.stick, settings.touchScale));
    redraw();
    drawRows(el('div', '', body), TOUCH_ROWS.filter(({ what }) => what !== 'PAUSE'));
    drawRows(left, TOUCH_ROWS.filter(({ what }) => what === 'PAUSE'));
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

function drawRows(parent: HTMLElement, rows: readonly ControlRow[]): void {
  const board = el('div', 'bf-control-board', parent);
  for (const row of rows) {
    const line = el('div', 'bf-control-tile', board);
    el('span', 'bf-control-picture', line).innerHTML = pictureSvg(row.picture);
    const keys = el('span', 'bf-control-caps', line);
    row.keys.forEach((group, index) => {
      if (index > 0) el('span', 'bf-control-or', keys).textContent = row.join ?? 'or';
      for (const token of group.split(' ')) {
        if (token.startsWith('~')) el('span', 'bf-control-word', keys).textContent = token.slice(1).replace(/_/g, ' ');
        else if (token.startsWith('@')) touchCap(token.slice(1) as TouchButtonId | 'stick', keys);
        else keyCap(token, keys);
      }
    });
    const what = el('span', 'bf-control-action', line);
    el('b', '', what).textContent = row.what;
    if (row.tip) el('small', '', what).textContent = row.tip;
  }
}

/** A small copy of a touch button, or of the stick. */
function touchCap(id: TouchButtonId | 'stick', parent: HTMLElement): void {
  const cap = el('span', `cs-tcap cs-tcap-${id}`, parent);
  if (id === 'stick') {
    cap.setAttribute('aria-label', 'stick');
    el('span', 'cs-tcap-knob', cap);
    return;
  }
  cap.setAttribute('aria-label', id === 'pause' ? 'pause button' : `${TOUCH_LABELS[id].toLowerCase()} button`);
  const icon = touchIcon(id);
  icon.setAttribute('class', 'cs-tcap-icon');
  cap.appendChild(icon);
}

// Desktop: left hand on WASD, right hand on the mouse. Attacks go toward the
// pointer, so you never have to turn around first.
const KEY_ROWS: ControlRow[] = [
  { picture: 'move', keys: ['A D', '← →'], what: 'MOVE' },
  { picture: 'jump', keys: ['SPACE', 'W', '↑'], what: 'JUMP', tip: 'Press again in the air to jump twice.' },
  { picture: 'sword', keys: ['LMB'], what: 'ATTACK', tip: 'Hit toward the mouse. Click 3 times for 3 hits.' },
  { picture: 'bolt', keys: ['RMB', 'E'], what: 'WEAPON', tip: 'Aim with the mouse. Wait to use it again.' },
  { picture: 'fall', keys: ['S', '↓'], what: 'FALL FAST', tip: 'Hold in the air. S + SPACE drops through a platform.' },
  { picture: 'pause', keys: ['ESC', 'P'], what: 'PAUSE', tip: 'Esc is at the top left.' },
  { picture: 'keyboard', keys: ['J', 'K'], join: 'and', what: 'WITHOUT MOUSE', tip: 'J or Z to hit. K or X for your weapon.' },
  { picture: 'arrows', keys: ['↑ ↓ ← →', 'ENTER'], join: 'then', what: 'MENUS', tip: 'Arrows pick. Enter opens. Esc goes back.' },
];

const PAD_ROWS: ControlRow[] = [
  { picture: 'move', keys: ['PAD_STICK', 'PAD_DPAD'], what: 'MOVE' },
  { picture: 'jump', keys: ['PAD_A'], what: 'JUMP', tip: 'Press again in the air to jump twice.' },
  { picture: 'sword', keys: ['PAD_X'], what: 'ATTACK', tip: 'Press 3 times for 3 hits.' },
  { picture: 'bolt', keys: ['PAD_B', 'PAD_RT'], what: 'WEAPON', tip: 'Wait a moment before using it again.' },
  { picture: 'fall', keys: ['~DOWN'], what: 'FALL FAST', tip: 'Hold in the air. DOWN + A drops through a platform.' },
  { picture: 'pause', keys: ['PAD_START'], what: 'PAUSE', tip: 'Unplug your controller and the game pauses for you.' },
  { picture: 'arrows', keys: ['PAD_DPAD', 'PAD_A'], join: 'then', what: 'MENUS', tip: 'B goes back.' },
];

const TOUCH_ROWS: ControlRow[] = [
  { picture: 'move', keys: ['@stick'], what: 'MOVE', tip: 'Drag on the left. Push far to run.' },
  { picture: 'jump', keys: ['@jump'], what: 'JUMP', tip: 'Tap again in the air to jump twice.' },
  { picture: 'sword', keys: ['@attack'], what: 'ATTACK', tip: 'Tap 3 times for 3 hits.' },
  { picture: 'bolt', keys: ['@weapon'], what: 'WEAPON', tip: 'Use it again when the ring fills.' },
  { picture: 'drop', keys: ['~DOWN_+ @jump'], what: 'DROP DOWN', tip: 'Fall through a platform.' },
  { picture: 'fall', keys: ['~DRAG_DOWN'], what: 'FAST FALL', tip: 'Drag down in the air.' },
  { picture: 'pause', keys: ['@pause'], what: 'PAUSE', tip: 'In the top right corner.' },
];
