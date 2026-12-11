import type { ShowCueId } from '../core/events';
import { BOSS_ANGRY_AT, BOSS_ARRIVAL, bossSound, SHOW_SOUND, VOICE_OF, type BossSound, type MomentId } from './moments';

/**
 * Which sound a moment gets, kept apart from the audio graph so it can be
 * checked without one. The engine asks these and plays what they say.
 */

/** A landing by how it came down: a tumble's thud, a hard fall, a soft hop or the plain landing. */
export function landSound(hard: boolean, speed: number): 'tumbleThud' | 'hardLand' | 'softLand' | 'land' {
  if (hard) return 'tumbleThud';
  if (speed >= 16) return 'hardLand';
  return speed < 7 ? 'softLand' : 'land';
}

/** The show's beats. A boss arriving gets the shared swell and then that boss's own arrival. */
export function showSounds(id: ShowCueId, boss: BossSound | null): ('bossIn' | MomentId)[] {
  if (id === 'bossArrive') return boss ? ['bossIn', BOSS_ARRIVAL[boss]] : ['bossIn'];
  const cue = SHOW_SOUND[id];
  return cue ? [cue] : [];
}

/** A boss turns angry once its health is down to its own line (the eagle holds out longer). */
export function isAngry(boss: BossSound, frac: number): boolean {
  return frac > 0 && frac <= BOSS_ANGRY_AT[boss];
}

/** The count-up tick climbs F major's pentatonic (semitones above its first note) as the number climbs. */
export const TICK_STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21] as const;
/** Ticks closer together than this are one tick. */
export const TICK_GAP = 0.05;

export class Ticker {
  private last = -Infinity;

  /** The tick's playback rate for a count `step` of the way up (0 to 1), or null if a tick just played. */
  rate(step: number | undefined, now: number): number | null {
    if (now - this.last < TICK_GAP) return null;
    this.last = now;
    const index = Math.round(Math.min(1, Math.max(0, step ?? 0)) * (TICK_STEPS.length - 1));
    return 2 ** (TICK_STEPS[index]! / 12);
  }
}

/** An enemy kind's light-hit voice waits this long after its last one; a solid hit waits only SOLID_VOICE_GAP. */
export const VOICE_GAP = 0.5;
export const SOLID_VOICE_GAP = 0.15;
/** A boss speaks only on a solid hit, at most this often. */
export const BOSS_VOICE_GAP = 0.6;

/** Keeps a crowd of the same kind from crying out on every hit. */
export class VoiceGate {
  private readonly at = new Map<string, number>();

  /** Whether `kind` cries out for a hit of `tier` at `now`; a yes counts as its last cry. */
  allow(kind: string, tier: number, now: number): boolean {
    if (!VOICE_OF[kind]) return false;
    const gap = now - (this.at.get(kind) ?? -Infinity);
    const quiet = bossSound(kind) !== null ? tier < 1 || gap < BOSS_VOICE_GAP : gap < (tier >= 1 ? SOLID_VOICE_GAP : VOICE_GAP);
    if (quiet) return false;
    this.at.set(kind, now);
    return true;
  }
}
