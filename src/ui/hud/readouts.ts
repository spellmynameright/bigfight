/** What the fight HUD shows, as plain functions (tested in readouts.test.ts). */

/** Damage where the number turns yellow, orange and red. */
export const DAMAGE_STEPS: readonly number[] = [40, 80, 120];

/** 0 white, 1 yellow, 2 orange, 3 red: the colour deepens as damage rises. */
export type DamageTone = 0 | 1 | 2 | 3;

export function damageTone(damage: number): DamageTone {
  let tone = 0;
  for (const step of DAMAGE_STEPS) if (damage >= step) tone += 1;
  return tone as DamageTone;
}

/** The whole number shown, never negative. */
export function shownDamage(damage: number): number {
  return Number.isFinite(damage) ? Math.max(0, Math.round(damage)) : 0;
}

export type WavePip = 'done' | 'now' | 'next';

export interface WaveReadout {
  /** One pip per wave when the level has a last wave, else null. */
  pips: WavePip[] | null;
  /** The plain count: "2 OF 3" with a last wave, "7" without one. */
  text: string;
}

/**
 * `current` is the wave being fought (1-based), `total` the level's waves or
 * null when there is no last wave, `cleared` how many waves are beaten.
 */
export function waveReadout(current: number, total: number | null, cleared: number): WaveReadout {
  const now = Math.max(1, Math.floor(current));
  if (total === null || !Number.isFinite(total) || total <= 0) {
    return { pips: null, text: String(now) };
  }
  const count = Math.floor(total);
  const done = Math.min(count, Math.max(0, Math.floor(cleared), now - 1));
  const pips: WavePip[] = [];
  for (let i = 1; i <= count; i += 1) pips.push(i <= done ? 'done' : i === done + 1 ? 'now' : 'next');
  return { pips, text: `${Math.min(now, count)} OF ${count}` };
}

/** Wave banner text: the next wave's number, or a cheer for the last one. */
export function waveBanner(nextWave: number, total: number | null): string {
  if (total !== null && Number.isFinite(total) && nextWave === total) return 'LAST WAVE!';
  if (total !== null && Number.isFinite(total) && total > 0) return `WAVE ${nextWave} OF ${total}`;
  return `WAVE ${nextWave}`;
}

/** Player colours by slot (P1 blue, P2 pink, P3 yellow, P4 violet). */
export const SLOT_COLORS: readonly string[] = ['#28c7fa', '#ff5a8a', '#ffc93e', '#9a6bff'];
/** Team colours: team 1 red, team 2 blue. */
export const TEAM_COLORS: Readonly<Record<number, string>> = { 1: '#ff4d5e', 2: '#3d8bff' };

/** A fighter's HUD colour: its team's in a team fight, else its slot's. */
export function fighterColor(teams: boolean, slot: number, teamId: number): string {
  if (teams) return TEAM_COLORS[teamId] ?? SLOT_COLORS[slot] ?? SLOT_COLORS[0]!;
  return SLOT_COLORS[slot] ?? SLOT_COLORS[0]!;
}

/** Stock pips drawn, so a long endless run never overflows the card. */
export const MAX_STOCK_PIPS = 6;
