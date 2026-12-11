export type { ModeReadoutItem } from './hud/HudView';

/** Fight time as m:ss. A countdown rounds up so it reads 0:01 until the last frame. */
export function formatFightTime(frames: number, roundUp = false): string {
  const seconds = roundUp ? Math.ceil(frames / 60) : Math.floor(frames / 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
