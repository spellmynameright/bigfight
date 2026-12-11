import type { SaveSettings } from '../data/types';

/**
 * The settings the controls read, live. A fight binds the save's settings
 * (`bindControlSettings(() => game.save.settings)`), so a change made from the
 * pause menu applies the moment the fight resumes.
 */

export type ControlSettings = Pick<SaveSettings, 'stick' | 'touchScale' | 'haptics' | 'reducedMotion'>;

export type ButtonSize = 'small' | 'normal' | 'big';

/** The three button sizes the settings offer, as `touchScale` values. */
export const BUTTON_SIZES: Readonly<Record<ButtonSize, number>> = { small: 0.8, normal: 1, big: 1.25 };

const DEFAULTS: ControlSettings = { stick: 'floating', touchScale: 1, haptics: true, reducedMotion: false };

let getter: () => ControlSettings = () => DEFAULTS;

export function bindControlSettings(read: () => ControlSettings): void {
  getter = read;
}

export function controlSettings(): ControlSettings {
  return getter();
}

/** The named size closest to a stored `touchScale` (older saves hold any value from 0.8 to 1.4). */
export function buttonSizeOf(scale: number): ButtonSize {
  let best: ButtonSize = 'normal';
  let bestGap = Infinity;
  for (const [name, value] of Object.entries(BUTTON_SIZES) as [ButtonSize, number][]) {
    const gap = Math.abs(value - scale);
    if (gap < bestGap) {
      bestGap = gap;
      best = name;
    }
  }
  return best;
}
