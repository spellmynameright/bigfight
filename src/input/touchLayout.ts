import { STICK_CONFIG, type StickZone } from './stick';
import type { ButtonCircle, TouchButtonId } from './touchPad';

/**
 * Where the touch controls go for a screen, free of the DOM: the overlay
 * places its elements from this, and the HOW TO PLAY page draws its picture
 * of the controls from it, so the picture can never drift from the real
 * thing.
 */

/** Smallest hit target, CSS pixels (about 12 mm on a phone). */
export const MIN_TARGET = 78;

/** Drawn diameters at normal size, CSS pixels. */
export const BUTTON_DIAMETERS: Readonly<Record<TouchButtonId, number>> = { attack: 104, jump: 84, weapon: 76, pause: 44 };
/**
 * Gaps from the safe edges of the screen (inside the notch and home-bar insets) and between buttons at
 * normal size: the controls sit as low and as far out as a thumb reaches, off the fight.
 */
const EDGE = 8;
const GAP = 16;
/** Knob diameter at normal size. */
const KNOB = 58;

export interface TouchScreen {
  width: number;
  height: number;
  /** Notch and home-bar insets, CSS pixels. */
  safe: { left: number; top: number; right: number; bottom: number };
  /** The touch button size setting (`touchScale`, 0.8 to 1.4). */
  scale: number;
  /** Bottom edge of the fight status along the top; the stick's base stays below it. */
  statusBottom: number;
}

export interface PlacedButton extends ButtonCircle {
  /** Drawn diameter; the hit circle `r` may be larger (never under `MIN_TARGET`). */
  size: number;
}

export interface TouchLayout {
  buttons: PlacedButton[];
  scale: number;
  stick: {
    /** The rim radius the stick maths uses. */
    radius: number;
    /** Drawn base diameter and knob diameter. */
    baseSize: number;
    knob: number;
    /** Where a fixed stick sits and a floating one rests. */
    homeX: number;
    homeY: number;
    /** The area a floating base keeps inside. */
    zone: StickZone;
    /** Fingers left of this x drive the stick. */
    split: number;
  };
}

export function clampTouchScale(scale: number): number {
  return Math.min(1.4, Math.max(0.8, Number.isFinite(scale) && scale > 0 ? scale : 1));
}

export function touchLayout(screen: TouchScreen): TouchLayout {
  const { width: w, height: h, safe } = screen;
  const scale = clampTouchScale(screen.scale);
  const d = {
    attack: BUTTON_DIAMETERS.attack * scale,
    jump: BUTTON_DIAMETERS.jump * scale,
    weapon: BUTTON_DIAMETERS.weapon * scale,
    pause: BUTTON_DIAMETERS.pause,
  };
  // Attack, the big one, lowest; jump a little higher in the corner, so the two follow the thumb's arc.
  const jump = { x: w - safe.right - EDGE - d.jump / 2, y: h - safe.bottom - EDGE - 8 - d.jump / 2 };
  const attack = { x: jump.x - d.jump / 2 - GAP * scale - d.attack / 2, y: h - safe.bottom - EDGE - d.attack / 2 };
  const weapon = { x: (attack.x + jump.x) / 2, y: attack.y - d.attack / 2 - GAP * scale - d.weapon / 2 - 2 };
  const pause = { x: w - safe.right - 8 - MIN_TARGET / 2, y: safe.top + 6 + MIN_TARGET / 2 };
  const place = (id: TouchButtonId, c: { x: number; y: number }, size: number): PlacedButton => ({
    id,
    x: c.x,
    y: c.y,
    r: Math.max(size, MIN_TARGET) / 2,
    size,
  });

  const radius = STICK_CONFIG.radius * scale;
  const baseSize = radius * 2 + 28;
  const half = baseSize / 2;
  const split = w * 0.5;
  const statusBottom = Math.max(safe.top, screen.statusBottom);
  return {
    buttons: [
      place('attack', attack, d.attack),
      place('jump', jump, d.jump),
      place('weapon', weapon, d.weapon),
      place('pause', pause, d.pause),
    ],
    scale,
    stick: {
      radius,
      baseSize,
      knob: KNOB * scale,
      homeX: safe.left + EDGE + half,
      homeY: h - safe.bottom - EDGE - half,
      zone: { left: safe.left + half, top: statusBottom + half, right: split - half * 0.5, bottom: h - safe.bottom - half },
      split,
    },
  };
}

/**
 * The corners of the screen the controls cover, as shares of it: the stick's
 * resting place on the left and the attack, jump and weapon buttons on the
 * right (pause is small and up top). `top` counts up from the bottom edge.
 */
export function thumbZones(layout: TouchLayout, width: number, height: number): {
  left: { right: number; top: number };
  right: { left: number; top: number };
} {
  let left = width;
  let top = height;
  for (const b of layout.buttons) {
    if (b.id === 'pause') continue;
    left = Math.min(left, b.x - b.size / 2);
    top = Math.min(top, b.y - b.size / 2);
  }
  const stick = layout.stick;
  const half = stick.baseSize / 2;
  return {
    left: { right: (stick.homeX + half) / width, top: 1 - (stick.homeY - half) / height },
    right: { left: left / width, top: 1 - top / height },
  };
}

/**
 * What the touch controls show for where the player is in the fight: all of
 * them while fighting; only pause while out and the fight goes on (pause is
 * how to leave); none in the beat after the fight ends.
 */
export type TouchFightState = 'fighting' | 'out' | 'over';

export function touchFightState(out: boolean, ended: boolean): TouchFightState {
  if (ended) return 'over';
  return out ? 'out' : 'fighting';
}
