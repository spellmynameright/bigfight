import type { SaveSettings } from '../../data/types';

/** The settings the fight's camera and effects read, live, every frame. */
export type FxSettings = Pick<
  SaveSettings,
  'shake' | 'shakeAmount' | 'flashes' | 'reducedMotion' | 'camera' | 'haptics' | 'damageNumbers'
>;

/** Defaults for screens and tests that run without a save. */
export const DEFAULT_FX_SETTINGS: FxSettings = {
  shake: true,
  shakeAmount: 1,
  flashes: true,
  reducedMotion: false,
  camera: 'dynamic',
  haptics: true,
  damageNumbers: true,
};

const reduceQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

/** The player's reduced-motion setting, or the system's when that is set. */
export function motionReduced(settings: FxSettings): boolean {
  return settings.reducedMotion || reduceQuery?.matches === true;
}

let current: () => FxSettings = () => DEFAULT_FX_SETTINGS;

/**
 * Where the rigs and effects read settings from. The fight installs a getter on
 * the live save so a change in the pause menu applies on the next frame.
 */
export function setFxSettingsSource(source: () => FxSettings): void {
  current = source;
}

/** Camera shake strength, 0 to 1; 0 whenever the master switch is off. */
export function shakeStrength(settings: FxSettings): number {
  if (settings.shake === false) return 0;
  const amount = settings.shakeAmount;
  return amount > 0 ? Math.min(1, amount) : 0;
}

export function fxSettings(): FxSettings {
  return current();
}
