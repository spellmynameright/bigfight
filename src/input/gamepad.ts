import type { MenuDir } from './menuKeys';

/**
 * Gamepads through the browser's standard mapping. Up to four pads are read;
 * the one that last did something drives this device's fighter (and the
 * menus), so whichever pad a player picks up just works.
 *
 *   left stick / d-pad  move (menus: walk the buttons)
 *   A (bottom)          jump (menus: press)
 *   Y (top)             dance
 *   X (left)            attack
 *   B (right), RT       weapon (menus: B goes back)
 *   Start               pause
 *
 * Pads plugged in or pulled out mid-fight never throw. When the pad that was
 * driving the fighter goes away, `consumeLost()` reports it once so the fight
 * can pause.
 */

/** Standard-mapping button indices. */
export const PAD = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

export const MAX_PADS = 4;

/** Stick travel that reads as nothing (drift on worn pads). */
const STICK_DEAD = 0.24;
/** Stick travel that counts as a direction for menus and as "used". */
const STICK_ACTIVE = 0.5;
/** Trigger pull that counts as pressed. */
const TRIGGER_DOWN = 0.5;
/** Menu repeat while a direction is held: first after this many steps, then every few. */
const MENU_REPEAT_FIRST = 22;
const MENU_REPEAT_EVERY = 7;

/** The slice of the Gamepad API this reads (a stand-in can provide it in tests). */
export interface PadLike {
  readonly index: number;
  readonly id: string;
  readonly connected: boolean;
  readonly mapping?: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  readonly vibrationActuator?: {
    playEffect?: (type: string, params: Record<string, number>) => Promise<unknown>;
  } | null;
}

export type PadSource = () => readonly (PadLike | null)[] | null;

interface PadRead {
  id: string;
  moveX: number;
  moveY: number;
  jump: boolean;
  attack: boolean;
  weapon: boolean;
  pause: boolean;
  dance: boolean;
  back: boolean;
  dir: MenuDir | null;
}

function emptyRead(id: string): PadRead {
  return { id, moveX: 0, moveY: 0, jump: false, attack: false, weapon: false, pause: false, back: false, dance: false, dir: null };
}

export class GamepadInput {
  /** The driving pad's movement, -1..1, up positive. */
  moveX = 0;
  moveY = 0;
  jumpHeld = false;
  attackHeld = false;
  weaponHeld = false;
  pauseHeld = false;
  /** True on the step B went down on the driving pad (menus: back). */
  dancePressed = false;
  private prevDance = false;
  backPressed = false;
  /** True on the step A went down on the driving pad (menus: press). */
  confirmPressed = false;
  /** A menu step to take this step, with hold-to-repeat. */
  menuDir: MenuDir | null = null;

  private readonly reads: (PadRead | null)[] = [null, null, null, null];
  private active: number | null = null;
  private interacted = false;
  private lost = false;
  private heldDir: MenuDir | null = null;
  private heldDirSteps = 0;
  private prevBack = false;
  private prevConfirm = false;

  constructor(private readonly source: PadSource = defaultSource) {}

  /** `navigator.getGamepads()` index of the driving pad, or null. */
  get activeIndex(): number | null {
    return this.active;
  }

  /** Pads currently plugged in. */
  get connectedCount(): number {
    let n = 0;
    for (const read of this.reads) if (read) n += 1;
    return n;
  }

  /** Reads every pad once. Call exactly once per fixed step. */
  poll(): void {
    let pads: readonly (PadLike | null)[] | null = null;
    try {
      pads = this.source();
    } catch {
      pads = null;
    }
    for (let i = 0; i < MAX_PADS; i += 1) {
      const pad = pads?.[i] ?? null;
      const usable = pad && pad.connected !== false && Array.isArray(pad.buttons) && Array.isArray(pad.axes);
      const before = this.reads[i];
      if (!usable) {
        if (before) this.forget(i);
        continue;
      }
      // A different pad in the same slot is a pull-out plus a plug-in.
      if (before && before.id !== pad.id) this.forget(i);
      const prev = this.reads[i] ?? null;
      const next = readPad(pad);
      this.reads[i] = next;
      if (wokeUp(prev, next)) {
        this.active = i;
        this.interacted = true;
      }
    }

    const read = this.active === null ? null : this.reads[this.active] ?? null;
    this.moveX = read?.moveX ?? 0;
    this.moveY = read?.moveY ?? 0;
    this.jumpHeld = read?.jump ?? false;
    this.attackHeld = read?.attack ?? false;
    this.weaponHeld = read?.weapon ?? false;
    this.pauseHeld = read?.pause ?? false;
    const back = read?.back ?? false;
    const confirm = read?.jump ?? false;
    this.dancePressed = !!read?.dance && !this.prevDance;
    this.prevDance = !!read?.dance;
    this.backPressed = back && !this.prevBack;
    this.confirmPressed = confirm && !this.prevConfirm;
    this.prevBack = back;
    this.prevConfirm = confirm;
    this.menuDir = this.repeatDir(read?.dir ?? null);
  }

  /** Returns and clears whether a pad was used since the last call. */
  consumeInteraction(): boolean {
    const v = this.interacted;
    this.interacted = false;
    return v;
  }

  /** Returns and clears whether the driving pad went away since the last call. */
  consumeLost(): boolean {
    const v = this.lost;
    this.lost = false;
    return v;
  }

  private forget(index: number): void {
    this.reads[index] = null;
    if (this.active === index) {
      this.active = null;
      this.lost = true;
    }
  }

  private repeatDir(dir: MenuDir | null): MenuDir | null {
    if (dir === null || dir !== this.heldDir) {
      this.heldDir = dir;
      this.heldDirSteps = 0;
      return dir;
    }
    this.heldDirSteps += 1;
    const n = this.heldDirSteps - MENU_REPEAT_FIRST;
    return n >= 0 && n % MENU_REPEAT_EVERY === 0 ? dir : null;
  }
}

function readPad(pad: PadLike): PadRead {
  const out = emptyRead(pad.id);
  const down = (i: number): boolean => {
    const b = pad.buttons[i];
    return !!b && (b.pressed || b.value > TRIGGER_DOWN);
  };
  const ax = finite(pad.axes[0]);
  const ay = finite(pad.axes[1]);
  const len = Math.hypot(ax, ay);
  let sx = 0;
  let sy = 0;
  if (len > STICK_DEAD) {
    const scaled = Math.min(1, (len - STICK_DEAD) / (1 - STICK_DEAD));
    sx = (ax / len) * scaled;
    sy = (-ay / len) * scaled;
  }
  const dl = down(PAD.LEFT);
  const dr = down(PAD.RIGHT);
  const du = down(PAD.UP);
  const dd = down(PAD.DOWN);
  out.moveX = dl !== dr ? (dr ? 1 : -1) : sx;
  out.moveY = du !== dd ? (du ? 1 : -1) : sy;
  out.jump = down(PAD.A);
  out.attack = down(PAD.X);
  out.weapon = down(PAD.B) || down(PAD.RT);
  out.pause = down(PAD.START);
  out.dance = down(PAD.Y);
  out.back = down(PAD.B);
  if (dl || dr || du || dd) {
    out.dir = du ? 'up' : dd ? 'down' : dl ? 'left' : 'right';
  } else if (len > STICK_ACTIVE) {
    out.dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : ay > 0 ? 'down' : 'up';
  }
  return out;
}

/** A pad counts as picked up when a button goes down or the stick is pushed. */
function wokeUp(prev: PadRead | null, next: PadRead): boolean {
  const before = prev ?? emptyRead(next.id);
  return (
    (next.jump && !before.jump)
    || (next.attack && !before.attack)
    || (next.weapon && !before.weapon)
    || (next.dance && !before.dance)
    || (next.pause && !before.pause)
    || (next.dir !== null && next.dir !== before.dir)
  );
}

/** A short rumble on one pad, where the pad and the browser support it. Never throws. */
export function rumblePad(index: number, strong: number, weak: number, ms: number, source: PadSource = defaultSource): void {
  let pad: PadLike | null = null;
  try {
    pad = source()?.[index] ?? null;
  } catch {
    return;
  }
  const actuator = pad?.vibrationActuator;
  if (!actuator || typeof actuator.playEffect !== 'function') return;
  try {
    void actuator
      .playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak, startDelay: 0 })
      .catch(() => undefined);
  } catch {
    // Some browsers expose the actuator but refuse the effect.
  }
}

function finite(v: number | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

function defaultSource(): readonly (PadLike | null)[] | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
  return navigator.getGamepads() as unknown as readonly (PadLike | null)[];
}
