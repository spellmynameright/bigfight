import { controlSettings } from './controlSettings';
import { lastDevice, onDeviceChange } from './device';
import { STICK_CONFIG } from './stick';
import { clampTouchScale, thumbZones, touchLayout, type TouchFightState } from './touchLayout';
import { emptySnapshot, TouchPadModel, type TouchButtonId } from './touchPad';

/**
 * The touch overlay for phones and tablets: a stick for the left thumb and
 * the action buttons for the right one (`input/stick.ts`, `input/touchPad.ts`
 * hold the maths). Attack is the biggest button, jump sits beside it, the
 * weapon sits above them with its recharge shown as a sweep, and pause is a
 * small button in the top-right corner, clear of the fight status.
 *
 * The stick floats (its base appears under the thumb and stays there) or sits
 * in one fixed spot, and the buttons come in three sizes: both follow the
 * settings live. Every target is at least 78 CSS pixels across, about 12 mm
 * on a phone, even when it is drawn smaller. Everything keeps inside the
 * notch and home-bar insets, and the stick's base never sits on the status
 * strip along the top.
 */

export const TOUCH_LABELS: Readonly<Record<Exclude<TouchButtonId, 'pause'>, string>> = {
  attack: 'ATTACK',
  jump: 'JUMP',
  weapon: 'WEAPON',
};

/** Button fills (light, dark) and icon colour; the HOW TO PLAY picture uses them too. */
export const TOUCH_COLORS: Readonly<Record<Exclude<TouchButtonId, 'pause'>, readonly [string, string, string]>> = {
  attack: ['#ff6475', '#d0283f', '#ffffff'],
  jump: ['#4ea1ff', '#1d5fd6', '#ffffff'],
  weapon: ['#ffd25e', '#eaa21c', '#3b2604'],
};

/**
 * Class the fight puts on a button while a fighter stands behind it: the
 * button is drawn as a hollow ring so the fighter shows through. Drawing
 * only; the hit area stays the same.
 */
export const TOUCH_SEE_THROUGH = 'is-see-through';

/** Class the fight puts on the overlay while the opening splash is up: the controls step aside so every panel shows whole. */
export const TOUCH_QUIET = 'tc-quiet';

let zonesFor = { w: 0, h: 0, scale: 0 };
let zones: ReturnType<typeof thumbZones> | null = null;
/**
 * The zones of the controls as the overlay last drew them, with the screen's
 * real notch and home-bar insets: on a phone with a notch the stick sits that
 * much further in than it would on a plain screen.
 */
let drawnZones: { w: number; h: number; scale: number; zones: ReturnType<typeof thumbZones> } | null = null;

/**
 * Where the thumbs and their controls sit on this screen now, as shares of
 * it, for the camera to keep the player's fighter clear of; null while the
 * last thing used was not the touch screen (the controls are dimmed then).
 */
export function touchThumbZones(): ReturnType<typeof thumbZones> | null {
  if (typeof window === 'undefined' || lastDevice() !== 'touch') return null;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const scale = clampTouchScale(controlSettings().touchScale);
  if (drawnZones && drawnZones.w === w && drawnZones.h === h && drawnZones.scale === scale) return drawnZones.zones;
  if (!zones || zonesFor.w !== w || zonesFor.h !== h || zonesFor.scale !== scale) {
    zonesFor = { w, h, scale };
    zones = thumbZones(touchLayout({ width: w, height: h, safe: { left: 0, top: 0, right: 0, bottom: 0 }, scale, statusBottom: 0 }), w, h);
  }
  return zones;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS: Record<TouchButtonId, string> = {
  // A burst for a hit, an arrow for a jump, a star for the weapon, bars for pause.
  attack: 'M12 1.5l2.6 6.2 6.6-1.3-4.3 5.1 4.3 5.3-6.6-1.4L12 22.5l-2.6-7.1-6.6 1.4 4.3-5.3-4.3-5.1 6.6 1.3z',
  jump: 'M12 3l8 9h-5v8H9v-8H4z',
  weapon: 'M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.6z',
  pause: 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z',
};

export class TouchInput {
  /** True while the jump button is held (or was tapped since the last step). */
  jumpHeld = false;
  attackHeld = false;
  weaponHeld = false;
  pauseHeld = false;
  /** Stick axes, -1..1, up positive. */
  moveX = 0;
  moveY = 0;

  private readonly root: HTMLElement | null;
  private readonly model = new TouchPadModel();
  private readonly snap = emptySnapshot();
  private readonly buttons = new Map<TouchButtonId, HTMLElement>();
  private stickBase: HTMLElement | null = null;
  private stickKnob: HTMLElement | null = null;
  private safeProbe: HTMLElement | null = null;
  private visible = false;
  private fightState: TouchFightState = 'fighting';
  private interactionQueued = false;
  /** What the layout was built for; a change rebuilds it. */
  private laidOut = { w: 0, h: 0, scale: 0, stick: '' };
  private cooldownStep = -1;
  private readonly drawnDown = new Map<TouchButtonId, boolean>();
  private drawnStick = { active: false, bx: NaN, by: NaN, kx: NaN, ky: NaN };

  private readonly onPointerDown = (event: PointerEvent): void => {
    // A mouse on a touchscreen laptop is mouse combat (input/mouse.ts), not
    // the stick. Returning before preventDefault keeps its mousedown alive.
    if (event.pointerType === 'mouse') return;
    event.preventDefault();
    this.interactionQueued = true;
    const took = this.model.down(event.pointerId, event.clientX, event.clientY);
    if (took) {
      try {
        this.root?.setPointerCapture(event.pointerId);
      } catch {
        // Capture can fail for a pointer the browser already ended.
      }
    }
    this.draw();
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') return;
    this.model.move(event.pointerId, event.clientX, event.clientY);
    this.draw();
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.model.up(event.pointerId);
    this.draw();
  };

  /**
   * iOS can end a touch with no pointerup or pointercancel (system gestures,
   * palm edges). On every real touch change, a stick with no finger anywhere
   * near it lets go, and no finger on the glass at all lets go of everything.
   */
  private readonly onTouchChange = (event: TouchEvent): void => {
    if (event.touches.length === 0) {
      if (event.type === 'touchend') this.model.releaseContacts();
      else this.model.releaseAll();
      this.draw();
      return;
    }
    if (this.model.stickOwner === null) return;
    const stick = this.model.stick;
    const reach = STICK_CONFIG.radius * 3.5;
    for (let i = 0; i < event.touches.length; i += 1) {
      const touch = event.touches.item(i);
      if (!touch) continue;
      if (Math.hypot(touch.clientX - stick.knobX, touch.clientY - stick.knobY) < reach) return;
    }
    this.model.up(this.model.stickOwner);
    this.draw();
  };

  private readonly onLeave = (): void => {
    this.model.releaseAll();
    this.draw();
  };

  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'hidden') this.onLeave();
  };

  private readonly onResize = (): void => {
    if (this.visible) this.layout(true);
  };

  /** Builds the controls inside the supplied `#touch` root. */
  constructor(root: HTMLElement | null) {
    this.root = root;
    if (!root) return;
    injectStyles();
    root.textContent = '';
    root.classList.add('tc');
    root.style.display = 'none';
    root.style.pointerEvents = 'auto';

    this.safeProbe = make('div', 'tc-safe', root);
    this.stickBase = make('div', 'tc-stick', root);
    this.stickBase.setAttribute('aria-hidden', 'true');
    this.stickKnob = make('div', 'tc-knob', this.stickBase);

    for (const id of ['weapon', 'attack', 'jump', 'pause'] as TouchButtonId[]) {
      const btn = make('div', `tc-btn tc-${id}`, root);
      btn.dataset.touchBlock = id;
      btn.setAttribute('role', 'img');
      btn.setAttribute('aria-label', id === 'pause' ? 'pause' : TOUCH_LABELS[id].toLowerCase());
      if (id === 'weapon') make('div', 'tc-sweep', btn);
      btn.appendChild(touchIcon(id));
      if (id !== 'pause') make('span', 'tc-label', btn).textContent = TOUCH_LABELS[id];
      this.buttons.set(id, btn);
      this.drawnDown.set(id, false);
    }

    root.addEventListener('pointerdown', this.onPointerDown);
    root.addEventListener('pointermove', this.onPointerMove);
    root.addEventListener('pointerup', this.onPointerUp);
    root.addEventListener('pointercancel', this.onPointerUp);
    // Ups and cancels that escape the overlay still release what they owned;
    // losing the page releases everything so nothing stays held.
    window.addEventListener('pointerup', this.onPointerUp, { capture: true });
    window.addEventListener('pointercancel', this.onPointerUp, { capture: true });
    window.addEventListener('touchstart', this.onTouchChange, { capture: true, passive: true });
    window.addEventListener('touchend', this.onTouchChange, { capture: true, passive: true });
    window.addEventListener('touchcancel', this.onTouchChange, { capture: true, passive: true });
    window.addEventListener('blur', this.onLeave);
    window.addEventListener('pagehide', this.onLeave);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    onDeviceChange((device) => root.classList.toggle('tc-dim', device !== 'touch'));
    root.classList.toggle('tc-dim', lastDevice() !== 'touch');
  }

  /** Shows or hides the overlay. */
  setVisible(visible: boolean): void {
    if (!this.root) return;
    this.visible = visible;
    this.root.style.display = visible ? 'block' : 'none';
    if (visible) this.layout(true);
    else this.onLeave();
  }

  /**
   * Out of the fight (only pause stays, to leave) or past its end (nothing
   * stays): the controls go and anything held lets go.
   */
  setFightState(state: TouchFightState): void {
    if (state === this.fightState) return;
    this.fightState = state;
    this.root?.classList.toggle('tc-out', state === 'out');
    this.root?.classList.toggle('tc-over', state === 'over');
    if (state !== 'fighting') this.onLeave();
  }

  /** Weapon recharge sweep: 0 ready, 1 just used. Writes only when the sweep visibly moves. */
  setWeaponCooldown(frac: number): void {
    // Never light the ready button while even one recharge tick remains.
    const step = Math.ceil(Math.min(1, Math.max(0, frac)) * 48);
    if (step === this.cooldownStep) return;
    this.cooldownStep = step;
    const btn = this.buttons.get('weapon');
    if (!btn) return;
    btn.style.setProperty('--cd', String(step / 48));
    btn.classList.toggle('is-charging', step > 0);
  }

  /** Once per sim step: follow the settings and take the step's snapshot. */
  update(): void {
    if (this.visible) this.layout(false);
    const s = this.model.snapshot(this.snap);
    this.attackHeld = s.attack;
    this.jumpHeld = s.jump;
    this.weaponHeld = s.weapon;
    this.pauseHeld = s.pause;
    this.moveX = s.moveX;
    this.moveY = s.moveY;
    this.draw();
  }

  /** Returns and clears whether a finger went down since the last step. */
  consumeInteraction(): boolean {
    const interacted = this.interactionQueued;
    this.interactionQueued = false;
    return interacted;
  }

  /** Places every control for the window, the safe insets and the settings. */
  private layout(force: boolean): void {
    const root = this.root;
    if (!root) return;
    const settings = controlSettings();
    const scale = clampTouchScale(settings.touchScale);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const was = this.laidOut;
    if (!force && was.w === w && was.h === h && was.scale === scale && was.stick === settings.stick) return;
    this.laidOut = { w, h, scale, stick: settings.stick };

    const safe = this.safeProbe?.getBoundingClientRect();
    // Keep the floating base below whatever status the HUD shows at the top.
    const status = document.querySelector('[data-hud-status]');
    const layout = touchLayout({
      width: w,
      height: h,
      safe: {
        left: safe ? safe.left : 0,
        top: safe ? safe.top : 0,
        right: safe ? w - safe.right : 0,
        bottom: safe ? h - safe.bottom : 0,
      },
      scale,
      statusBottom: status ? status.getBoundingClientRect().bottom : 0,
    });
    drawnZones = { w, h, scale, zones: thumbZones(layout, w, h) };
    for (const b of layout.buttons) {
      const btn = this.buttons.get(b.id)!;
      btn.style.width = `${b.size}px`;
      btn.style.height = `${b.size}px`;
      btn.style.left = `${b.x - b.size / 2}px`;
      btn.style.top = `${b.y - b.size / 2}px`;
    }
    const stick = layout.stick;
    this.model.stick.configure(settings.stick, { ...STICK_CONFIG, radius: stick.radius }, stick.homeX, stick.homeY, stick.zone);
    this.model.setLayout(layout.buttons, (x) => x < stick.split);
    if (this.stickBase) {
      this.stickBase.style.width = `${stick.baseSize}px`;
      this.stickBase.style.height = `${stick.baseSize}px`;
      this.stickBase.classList.toggle('tc-fixed', settings.stick === 'fixed');
    }
    if (this.stickKnob) {
      this.stickKnob.style.width = `${stick.knob}px`;
      this.stickKnob.style.height = `${stick.knob}px`;
    }
    root.style.setProperty('--tc-s', String(scale));
    this.drawnStick = { active: !this.model.stick.active, bx: NaN, by: NaN, kx: NaN, ky: NaN };
    this.draw();
  }

  /** Writes what changed: held buttons and the stick's base and knob. */
  private draw(): void {
    for (const [id, btn] of this.buttons) {
      const down = this.model.held(id);
      if (this.drawnDown.get(id) === down) continue;
      this.drawnDown.set(id, down);
      btn.classList.toggle('is-down', down);
    }
    const stick = this.model.stick;
    const drawn = this.drawnStick;
    if (drawn.active !== stick.active) {
      drawn.active = stick.active;
      this.stickBase?.classList.toggle('is-active', stick.active);
    }
    if (drawn.bx !== stick.baseX || drawn.by !== stick.baseY) {
      drawn.bx = stick.baseX;
      drawn.by = stick.baseY;
      if (this.stickBase) this.stickBase.style.transform = `translate(${stick.baseX}px, ${stick.baseY}px) translate(-50%, -50%)`;
    }
    const kx = stick.knobX - stick.baseX;
    const ky = stick.knobY - stick.baseY;
    if (drawn.kx !== kx || drawn.ky !== ky) {
      drawn.kx = kx;
      drawn.ky = ky;
      if (this.stickKnob) this.stickKnob.style.transform = `translate(${kx}px, ${ky}px) translate(-50%, -50%)`;
    }
  }
}

function make(tag: string, className: string, parent: HTMLElement): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  parent.appendChild(node);
  return node;
}

/** A touch button's icon, as drawn on the button (the HOW TO PLAY page draws it too). */
export function touchIcon(id: TouchButtonId): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('tc-icon');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[id]);
  svg.appendChild(path);
  return svg;
}

/** The overlay's look lives here so the controls work in any screen that shows them. */
function injectStyles(): void {
  if (document.getElementById('tc-style')) return;
  const style = document.createElement('style');
  style.id = 'tc-style';
  style.textContent = TOUCH_CSS;
  document.head.appendChild(style);
}

const TOUCH_CSS = `
#touch.tc { --tc-s: 1; user-select: none; -webkit-user-select: none; }
.tc-safe { position: fixed; left: var(--safe-l); top: var(--safe-t); right: var(--safe-r); bottom: var(--safe-b); pointer-events: none; visibility: hidden; }
.tc-btn {
  position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  border-radius: 50%; color: #fff; pointer-events: none;
  background: radial-gradient(circle at 50% 35%, #ffffff30, #ffffff00 62%), var(--tc-fill);
  border: 3px solid #ffffffd9;
  box-shadow: 0 5px 0 #0b122480, 0 8px 18px #0b122450, inset 0 -6px 0 #00000026;
  transition: transform 60ms ease-out, box-shadow 60ms ease-out, opacity 160ms ease;
  opacity: 0.8;
}
.tc-btn.is-down { transform: translateY(3px) scale(0.95); box-shadow: 0 2px 0 #0b122480, inset 0 -3px 0 #00000026; opacity: 1; }
.tc-attack { --tc-fill: linear-gradient(160deg, ${TOUCH_COLORS.attack[0]}, ${TOUCH_COLORS.attack[1]}); }
.tc-jump { --tc-fill: linear-gradient(160deg, ${TOUCH_COLORS.jump[0]}, ${TOUCH_COLORS.jump[1]}); }
.tc-weapon { --tc-fill: linear-gradient(160deg, ${TOUCH_COLORS.weapon[0]}, ${TOUCH_COLORS.weapon[1]}); color: ${TOUCH_COLORS.weapon[2]}; }
.tc-pause { --tc-fill: #0b1224b3; border-width: 2px; opacity: 0.9; }
.tc-icon { width: 38%; height: 38%; fill: currentColor; filter: drop-shadow(0 2px 0 #0003); position: relative; }
.tc-pause .tc-icon { width: 46%; height: 46%; }
.tc-label { position: relative; font: italic 900 calc(13px * var(--tc-s)) 'Barlow Condensed', 'Arial Narrow', sans-serif; letter-spacing: 0.06em; line-height: 1; text-shadow: 0 1px 0 #0004; }
.tc-weapon .tc-label { font-size: calc(12px * var(--tc-s)); }
.tc-sweep {
  position: absolute; inset: -3px; border-radius: 50%; pointer-events: none;
  /* The centre stays clear. The gold arc fills clockwise as the move recovers. */
  background: conic-gradient(#ffe16c calc((1 - var(--cd, 0)) * 1turn), #171830 0);
  mask-image: radial-gradient(closest-side, transparent 80%, #000 83%);
}
.tc-weapon.is-charging {
  --tc-fill: linear-gradient(155deg, #454c72, #222543);
  color: #fff;
  border-color: #171830;
}
.tc-weapon:not(.is-charging) .tc-sweep { display: none;
}
.tc-weapon:not(.is-charging) { box-shadow: 0 5px 0 #0b122480, 0 0 0 4px #ffd25e55, 0 8px 18px #0b122450, inset 0 -6px 0 #00000026; }
.tc-stick { position: absolute; left: 0; top: 0; border-radius: 50%; pointer-events: none;
  border: 3px solid #ffffff; background: radial-gradient(circle, #0b122440 0 55%, #0b122466 100%);
  opacity: 0.95; transition: opacity 120ms ease; }
/* Resting, the stick still shows where it lives: a ring with a dark rim that reads on light and dark stages, and its name. */
.tc-stick:not(.is-active) { opacity: 0.75; border-width: 3px; background: radial-gradient(circle, #0b122414 0 55%, #0b122433 100%);
  box-shadow: 0 0 0 2px #0b122480, inset 0 0 0 2px #0b122440; }
.tc-stick:not(.is-active)::after { content: 'MOVE'; position: absolute; left: 50%; bottom: 100%; transform: translate(-50%, -3px);
  font: italic 900 calc(13px * var(--tc-s)) 'Barlow Condensed', 'Arial Narrow', sans-serif; letter-spacing: 0.08em; color: #fff;
  -webkit-text-stroke: 3px #0b1224; paint-order: stroke fill; }
.tc-stick:not(.is-active) .tc-knob { opacity: 0.8; }
/* Anything behind the resting stick shows through it: the ring fades to about a quarter, its name kept. */
.tc-stick.is-see-through:not(.is-active) { opacity: 0.25; background: none; box-shadow: 0 0 0 2px #0b122459; transition: opacity 180ms ease; }
.tc-stick.is-see-through:not(.is-active) .tc-knob { opacity: 0.3; }
.tc-stick.is-active { transition: none; }
/* See-through, so the fighter under the thumb still shows. */
.tc-knob { position: absolute; left: 50%; top: 50%; border-radius: 50%;
  background: radial-gradient(circle at 50% 35%, rgba(255, 255, 255, 0.5), rgba(201, 214, 234, 0.35)); border: 3px solid #fff;
  box-shadow: 0 0 0 2px #0b122466, 0 4px 10px #0b122433; }
#touch.tc-dim .tc-btn, #touch.tc-dim .tc-stick { opacity: 0.3; }
#touch.tc-quiet .tc-btn, #touch.tc-quiet .tc-stick { opacity: 0; }
#touch.tc-out .tc-btn:not(.tc-pause), #touch.tc-out .tc-stick, #touch.tc-over .tc-btn, #touch.tc-over .tc-stick { opacity: 0; visibility: hidden; }
/* Anything behind a button shows through it: the button fades to about a quarter and comes back while pressed. */
.tc-btn.is-see-through:not(.is-down) { opacity: 0.25; transition: transform 60ms ease-out, box-shadow 60ms ease-out, opacity 180ms ease; }
@media (prefers-reduced-motion: reduce) { .tc-btn, .tc-stick { transition: none; } }
`;
