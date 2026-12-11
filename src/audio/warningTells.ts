import type { WarningShape } from '../render/warningMarks';
import { TELL_SECONDS } from './moments';

/**
 * A boss's warnings, heard. The marks are read every drawn frame; each warning
 * family gets one short rising tell that ends as the hit lands, panned to where
 * the hit will land. When the hit will land is read from how fast the drawn
 * warning fills (its `progress` runs 0 to 1 and reaches 1 as the hit comes),
 * over the last part of a second since it began to rise, so a warning that
 * speeds up when the boss is angry, or waits empty before its turn, is still
 * met on its beat. One danger tell plays at a time (the first to
 * come); a safe place's tell may play beside it.
 */

export type TellFamily = 'burst' | 'swoop' | 'volley' | 'punch' | 'safe';
export const TELL_FAMILIES: readonly TellFamily[] = ['burst', 'swoop', 'volley', 'punch', 'safe'];

/** A box this long or longer is a lane (a swoop, a charge, ground waves), not a punch. */
export const LANE_WIDTH = 4;

export function familyOf(shape: Pick<WarningShape, 'kind' | 'w' | 'dir' | 'angle'>): TellFamily | null {
  switch (shape.kind) {
    case 'dome':
    case 'spot':
      return 'burst';
    case 'charge':
      return 'volley';
    case 'safe':
      return 'safe';
    case 'ring':
      return null;
    case 'zone':
      if (shape.angle !== 0) return 'volley';
      if (shape.dir === 0) return 'burst';
      return shape.w >= LANE_WIDTH ? 'swoop' : 'punch';
  }
}

/** Seconds of progress history used to read how fast a warning fills. */
const RATE_WINDOW = 0.15;
/** A warning whose progress has not moved for this long is held still, not filling. */
const HELD = 0.05;
/** A warning that has not been drawn for this long is gone (the fight paused or ended). */
const STALE = 0.12;
/** Progress at or past this means the hit has come. */
const LANDED = 0.999;
/** A tell is not started for a hit closer than this: too short to read as rising. */
const TOO_LATE = 0.12;

export interface TellStart {
  family: TellFamily;
  /** Seconds into the tell's buffer to start from, so it ends as the hit lands. */
  offset: number;
  /** Seconds from now until the hit. */
  lead: number;
  /** Where the hit lands, world x. */
  x: number;
}

interface FamilyState {
  samples: { t: number; p: number }[];
  started: boolean;
  /** When the started tell ends (the hit), on the same clock as `now`. */
  endsAt: number;
  landed: boolean;
  lastP: number;
}

/**
 * Pure bookkeeping: hand it the drawn shapes and the time; it says which tells
 * to start and which families have gone (their tells stop).
 */
export class WarningTells {
  private readonly states = new Map<TellFamily, FamilyState>();
  private lastSeen = -Infinity;
  private readonly present = new Map<TellFamily, { p: number; x: number; n: number }>();

  update(shapes: readonly WarningShape[], count: number, now: number, start: (tell: TellStart) => void, stop: (family: TellFamily) => void): void {
    if (now - this.lastSeen > STALE) this.forget(stop);
    this.lastSeen = now;
    const present = this.present;
    present.clear();
    for (let i = 0; i < count; i += 1) {
      const shape = shapes[i]!;
      const family = familyOf(shape);
      if (!family) continue;
      const entry = present.get(family);
      if (!entry) present.set(family, { p: shape.progress, x: shape.x, n: 1 });
      else {
        entry.p = Math.max(entry.p, shape.progress);
        entry.x += shape.x;
        entry.n += 1;
      }
    }
    for (const [family, state] of this.states) {
      if (present.has(family)) continue;
      this.states.delete(family);
      if (state.started && !state.landed) stop(family);
    }
    for (const [family, { p, x, n }] of present) {
      let state = this.states.get(family);
      // A warning that empties again is a new one.
      if (state && p < state.lastP - 0.05) {
        if (state.started && !state.landed) stop(family);
        state = undefined;
      }
      if (!state) {
        state = { samples: [], started: false, endsAt: -Infinity, landed: false, lastP: p };
        this.states.set(family, state);
      }
      state.lastP = p;
      if (p >= LANDED) {
        state.landed = true;
        continue;
      }
      const samples = state.samples;
      const last = samples[samples.length - 1];
      if (last && p <= last.p) {
        // The same step drawn again (a screen faster than the fight) says nothing new. A warning that has
        // not begun to rise, or is held still for longer (shown empty before its turn), rises from here.
        if (samples.length === 1 || now - last.t > HELD) samples.splice(0, samples.length, { t: now, p });
        continue;
      }
      samples.push({ t: now, p });
      while (samples.length > 2 && now - samples[1]!.t >= RATE_WINDOW) samples.shift();
      if (state.started || samples.length < 2) continue;
      const first = samples[0]!;
      const span = now - first.t;
      const rate = (p - first.p) / span;
      if (span < 0.03 || rate <= 0.05) continue;
      const lead = (1 - p) / rate;
      if (lead > TELL_SECONDS || lead < TOO_LATE) continue;
      if (family !== 'safe' && this.dangerPlaying(now)) continue;
      state.started = true;
      state.endsAt = now + lead;
      start({ family, offset: TELL_SECONDS - lead, lead, x: x / n });
    }
  }

  private dangerPlaying(now: number): boolean {
    for (const [family, state] of this.states) {
      if (family !== 'safe' && state.started && !state.landed && now < state.endsAt) return true;
    }
    return false;
  }

  /** Every tell stops (the fight was left, paused or hidden). */
  forget(stop: (family: TellFamily) => void): void {
    for (const [family, state] of this.states) if (state.started && !state.landed) stop(family);
    this.states.clear();
  }
}
