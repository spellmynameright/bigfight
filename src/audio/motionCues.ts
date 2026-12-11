import type { GameEvents } from '../core/events';
import type { Vec2 } from '../data/types';

/** A fighter as the fight screen hands it over each drawn frame. */
export interface MovingFighter {
  alive: boolean;
  faction: string;
  state: string;
  facing: number;
  body: { pos: Vec2; vel: Vec2; grounded: boolean };
}

export type MotionCue = GameEvents['motion'];

/**
 * Footsteps, skids and get-ups have no sound: the game plays none for how a
 * fighter moves, so nothing is read and nothing is sent.
 */
export class MotionCues {
  constructor(_emit: (cue: MotionCue) => void) {}

  update(_fighters: readonly MovingFighter[], _dt: number): void {}
}
