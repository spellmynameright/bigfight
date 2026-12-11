import { events, type HitEvent } from '../core/events';
import { lastDevice, lastPadIndex, type InputDevice } from './device';
import { rumblePad } from './gamepad';

/**
 * A short tick when YOUR hit lands, on the phone or on the pad you are
 * holding, when the haptics setting is on and the browser allows it.
 *
 * The phone's longer buzz on big hits (launches and ring-outs, both ways)
 * belongs to the fight effects (`render/fx/FxDirector.ts`), so on a phone
 * this only ticks light and solid hits and the two never stack. A pad has no
 * other rumble, so on a pad every tier rumbles, stronger as hits grow.
 */

/** Phone tick length, ms: felt, never a buzz. */
export const TICK_MS = 12;
/** Pad rumble per hit tier: [strong motor, weak motor, ms]. */
export const PAD_RUMBLE: readonly (readonly [number, number, number])[] = [
  [0, 0.35, 40],
  [0.15, 0.55, 60],
  [0.45, 0.8, 110],
  [0.8, 1, 160],
];
/** Two ticks closer than this (seconds) become one. */
const GAP = 0.08;

export interface HapticsOptions {
  slot: number;
  settings: () => { haptics: boolean };
  vibrate?: ((ms: number) => unknown) | null;
  rumble?: (padIndex: number, strong: number, weak: number, ms: number) => void;
  device?: () => InputDevice;
  padIndex?: () => number | null;
  /** Seconds, any monotonic clock (view timing only). */
  now?: () => number;
}

export class FightHaptics {
  private readonly off: () => void;
  private last = -Infinity;
  private readonly vibrate: ((ms: number) => unknown) | null;
  private readonly rumble: (padIndex: number, strong: number, weak: number, ms: number) => void;
  private readonly device: () => InputDevice;
  private readonly padIndex: () => number | null;
  private readonly now: () => number;

  constructor(private readonly opts: HapticsOptions) {
    this.vibrate = opts.vibrate === undefined ? defaultVibrate() : opts.vibrate;
    this.rumble = opts.rumble ?? ((i, s, w, ms) => rumblePad(i, s, w, ms));
    this.device = opts.device ?? lastDevice;
    this.padIndex = opts.padIndex ?? lastPadIndex;
    this.now = opts.now ?? (() => performance.now() / 1000);
    this.off = events.on('hit', (hit) => this.onHit(hit));
  }

  dispose(): void {
    this.off();
  }

  private onHit(hit: HitEvent): void {
    if (hit.attackerSlot !== this.opts.slot || hit.blocked || hit.damage <= 0) return;
    if (!this.opts.settings().haptics) return;
    const t = this.now();
    if (t - this.last < GAP) return;
    const device = this.device();
    if (device === 'pad') {
      const index = this.padIndex();
      if (index === null) return;
      const [strong, weak, ms] = PAD_RUMBLE[hit.tier] ?? PAD_RUMBLE[0]!;
      this.last = t;
      this.rumble(index, strong, weak, ms);
      return;
    }
    if (device !== 'touch' || hit.tier >= 2 || !this.vibrate) return;
    this.last = t;
    this.vibrate(TICK_MS);
  }
}

function defaultVibrate(): ((ms: number) => unknown) | null {
  const nav = typeof navigator === 'undefined' ? null : navigator;
  if (!nav || typeof nav.vibrate !== 'function') return null;
  return (ms) => nav.vibrate(ms);
}
