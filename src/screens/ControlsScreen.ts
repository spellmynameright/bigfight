import { events } from '../core/events';
import type { Game } from '../Game';
import { BUTTON_SIZES, buttonSizeOf, type ButtonSize } from '../input/controlSettings';
import { lastDevice, type InputDevice } from '../input/device';
import { TOUCH_LABELS, touchIcon } from '../input/touch';
import type { TouchButtonId } from '../input/touchPad';
import { button, el, uiRoot } from '../ui/dom';
import '../ui/hud/caps.css';
import '../ui/hud/controls.css';
import { touchPicture } from '../ui/hud/touchPicture';
import { keyCap } from '../ui/keyCaps';
import { GameplayScreen } from './GameplayScreen';
import type { Screen } from './Screen';

/**
 * HOW TO PLAY: the three ways to play on one page. Keyboard and mouse as
 * real key caps, a controller as its own buttons, and touch as a picture of
 * the phone with the real button layout. Wide screens show all three side by
 * side; smaller ones show one at a time with a tab for each, starting on the
 * one the player is using. On a touch device the touch part also holds the
 * stick and button-size settings, and the picture follows them live.
 *
 * Pushed on top of whatever is running; over a fight it freezes the sim
 * exactly like the pause menu. Opens from: first desktop fight (once), the
 * pause menu, settings, and the `?` / F1 hotkey (see main.ts).
 */
export class ControlsScreen implements Screen {
  readonly isOverlay = true;
  private root: HTMLElement | null = null;

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const touch = game.input.isTouch;
    const using = lastDevice();

    this.root = uiRoot('bf-modal-backdrop cs');
    const panel = el('div', 'bf-panel bf-controls-panel cs-panel', this.root);
    const head = el('div', 'cs-head', panel);
    el('h1', 'bf-title', head).textContent = 'HOW TO PLAY';
    const tabs = el('div', 'cs-tabs', head);
    tabs.setAttribute('role', 'tablist');
    const columns = el('div', 'cs-columns', panel);

    const order: InputDevice[] = touch ? ['touch', 'pad', 'keys'] : ['keys', 'pad', 'touch'];
    const tabButtons = new Map<InputDevice, HTMLButtonElement>();
    const cols = new Map<InputDevice, HTMLElement>();
    const show = (device: InputDevice): void => {
      for (const [d, tab] of tabButtons) {
        tab.classList.toggle('is-on', d === device);
        tab.setAttribute('aria-selected', String(d === device));
      }
      for (const [d, col] of cols) col.classList.toggle('is-on', d === device);
    };
    for (const device of order) {
      const tab = button(TAB_NAMES[device], () => show(device), 'cs-tab', tabs);
      tab.setAttribute('role', 'tab');
      tabButtons.set(device, tab);
      const col = el('section', `cs-col cs-col-${device}`, columns);
      const title = el('h2', 'cs-col-title', col);
      title.textContent = TAB_NAMES[device];
      if (device === using) el('span', 'cs-using', title).textContent = 'YOU ARE USING THIS';
      cols.set(device, col);
      if (device === 'touch') this.buildTouch(game, col, touch);
      else drawRows(el('div', 'cs-rows', col), device === 'keys' ? KEY_ROWS : PAD_ROWS);
    }
    show(order.includes(using) ? using : order[0]!);

    const foot = el('div', 'cs-foot', panel);
    const tips = el('ul', 'bf-ctl-tips cs-tips', foot);
    for (const tip of TIPS) el('li', '', tips).textContent = tip;
    button('GOT IT!', () => game.screens.pop(), 'bf-button bf-button-green bf-ctl-done cs-done', foot);
    events.emit('ui', { kind: 'confirm' });
  }

  exit(game: Game): void {
    // Only a fight underneath wants its touch controls back (the pop already
    // happened, so `top` is the screen below).
    if (game.screens.top instanceof GameplayScreen) game.input.setGameplayControlsActive(true);
    this.root?.remove();
    this.root = null;
  }

  update(game: Game): void {
    if (game.input.state.pausePressed) game.screens.pop();
  }

  /** The phone picture, what each button does and, on touch devices, the two touch settings. */
  private buildTouch(game: Game, col: HTMLElement, touchDevice: boolean): void {
    const body = el('div', 'cs-touch', col);
    const left = el('div', 'cs-touch-left', body);
    const pictureBox = el('div', 'cs-picture', left);
    const settings = game.save.settings;
    const redraw = (): void => pictureBox.replaceChildren(touchPicture(settings.stick, settings.touchScale));
    redraw();
    drawRows(el('div', 'cs-rows', body), TOUCH_ROWS);
    if (!touchDevice) return;

    // Each button says how YOUR controls are now; pressing it changes them.
    const row = el('div', 'cs-settings', left);
    const stickLabel = (): string => (settings.stick === 'floating' ? 'STICK: FOLLOWS YOUR THUMB' : 'STICK: STAYS IN THE CORNER');
    const stickBtn = button(stickLabel(), () => {
      settings.stick = settings.stick === 'floating' ? 'fixed' : 'floating';
      stickBtn.textContent = stickLabel();
      game.persist();
      redraw();
    }, 'bf-button cs-setting', row);
    const order: ButtonSize[] = ['small', 'normal', 'big'];
    const sizeLabel = (): string => `BUTTONS: ${buttonSizeOf(settings.touchScale).toUpperCase()}`;
    const sizeBtn = button(sizeLabel(), () => {
      const now = order.indexOf(buttonSizeOf(settings.touchScale));
      settings.touchScale = BUTTON_SIZES[order[(now + 1) % order.length]!];
      sizeBtn.textContent = sizeLabel();
      game.persist();
      redraw();
    }, 'bf-button cs-setting', row);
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
  keys: string[];
  join?: string;
  what: string;
  tip?: string;
}

function drawRows(parent: HTMLElement, rows: readonly ControlRow[]): void {
  for (const row of rows) {
    const line = el('div', 'bf-ctl-row cs-row', parent);
    const keys = el('span', 'bf-ctl-keys', line);
    row.keys.forEach((group, index) => {
      if (index > 0) el('span', 'bf-ctl-or', keys).textContent = row.join ?? 'or';
      for (const token of group.split(' ')) {
        if (token.startsWith('~')) el('span', 'cs-word', keys).textContent = token.slice(1).replace(/_/g, ' ');
        else if (token.startsWith('@')) touchCap(token.slice(1) as TouchButtonId | 'stick', keys);
        else keyCap(token, keys);
      }
    });
    const what = el('span', 'bf-ctl-what', line);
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
  { keys: ['A D', '← →'], what: 'MOVE' },
  { keys: ['SPACE', 'W', '↑'], what: 'JUMP', tip: 'Press again in the air to double jump!' },
  { keys: ['LMB'], what: 'ATTACK', tip: 'Hits toward your mouse pointer. Click 3 times for a combo!' },
  { keys: ['RMB', 'E'], what: 'WEAPON', tip: 'Big hit toward your pointer, then it needs a moment to recharge.' },
  { keys: ['S', '↓'], what: 'FALL FAST', tip: 'Hold in the air. S + SPACE drops through a platform.' },
  { keys: ['ESC', 'P'], what: 'PAUSE' },
  { keys: ['J', 'K'], join: 'and', what: 'NO MOUSE?', tip: 'J attacks, K fires your weapon. On the arrow keys? Z and X.' },
  { keys: ['↑ ↓ ← →', 'ENTER'], join: 'then', what: 'MENUS', tip: 'Or just click! ESC goes back. ? opens this page anytime.' },
];

const PAD_ROWS: ControlRow[] = [
  { keys: ['PAD_STICK', 'PAD_DPAD'], what: 'MOVE' },
  { keys: ['PAD_A'], what: 'JUMP', tip: 'Press again in the air to double jump!' },
  { keys: ['PAD_X'], what: 'ATTACK', tip: 'Press 3 times for a combo!' },
  { keys: ['PAD_B', 'PAD_RT'], what: 'WEAPON', tip: 'Big hit, then it needs a moment to recharge.' },
  { keys: ['~DOWN'], what: 'FALL FAST', tip: 'Hold in the air. DOWN + A drops through a platform.' },
  { keys: ['PAD_START'], what: 'PAUSE', tip: 'Unplug your controller and the game pauses for you.' },
  { keys: ['PAD_DPAD', 'PAD_A'], join: 'then', what: 'MENUS', tip: 'B goes back.' },
];

const TOUCH_ROWS: ControlRow[] = [
  { keys: ['@stick'], what: 'MOVE', tip: 'Drag on the left. Push far to run.' },
  { keys: ['@jump'], what: 'JUMP', tip: 'Tap again in the air to double jump!' },
  { keys: ['@attack'], what: 'ATTACK', tip: 'Tap 3 times for a combo!' },
  { keys: ['@weapon'], what: 'WEAPON', tip: 'Big hit. The ring shows it charging.' },
  { keys: ['~DOWN_+ @jump'], what: 'DROP DOWN', tip: 'Fall through a platform.' },
  { keys: ['~DRAG_DOWN'], what: 'FAST FALL', tip: 'Drag down in the air.' },
  { keys: ['@pause'], what: 'PAUSE', tip: 'In the top right corner.' },
];

const TIPS = [
  'Knock baddies off the edge to KO them. More damage % = they fly farther!',
  'Got launched? Double jump back toward the stage before you fall off.',
  'Smash the crates: hammers, shields and freeze rays are inside.',
  'Losing keeps all your loot, so retry as many times as you like.',
];
