import type { GameEvents } from '../core/events';
import type { Vec2 } from '../data/types';
import { isHardTurn, TURN_DUST_GAP } from '../render/fx/motionFx';

/**
 * Sounds read from how fighters move, once per drawn frame: footsteps while
 * running on the ground, a skid on a hard turn (the frame the skid dust is
 * drawn) and the get-up after a tumble lands. Only the match fighters are read;
 * enemies get no footsteps, so a crowd never fills the voices with feet.
 * Nothing here is read by the fight.
 */

export interface MovingFighter {
  alive: boolean;
  faction: string;
  state: string;
  facing: number;
  body: { pos: Vec2; vel: Vec2; grounded: boolean };
}

export type MotionCue = GameEvents['motion'];

/** One footstep per this much ground covered while running (world units). */
export const STRIDE = 1.05;
/** Slower than this (units/s) is a shuffle, not a run: no steps. */
export const STEP_SPEED = 1.5;
/** A jump between two drawn frames larger than this is a respawn or a rollback, not a stride. */
const TELEPORT = 1;

interface Track {
  x: number;
  travelled: number;
  foot: 0 | 1;
  state: string;
  alive: boolean;
  grounded: boolean;
  facing: number;
  vx: number;
  lastSkid: number;
}

export class MotionCues {
  private readonly tracks: (Track | undefined)[] = [];
  private now = 0;

  constructor(private readonly emit: (cue: MotionCue) => void) {}

  /** `dt` is the drawn frame's length in seconds (the skid gap is read on it). */
  update(fighters: readonly MovingFighter[], dt: number): void {
    this.now += dt;
    const now = this.now;
    for (let i = 0; i < fighters.length; i += 1) {
      const f = fighters[i]!;
      const body = f.body;
      const prev = this.tracks[i];
      const track: Track = prev ?? {
        x: body.pos.x, travelled: STRIDE * 0.5, foot: 0, state: f.state, alive: f.alive, grounded: body.grounded, facing: f.facing,
        vx: body.vel.x, lastSkid: -Infinity,
      };
      this.tracks[i] = track;
      if (prev) {
        const isPlayer = f.faction === 'player';
        const moved = Math.abs(body.pos.x - track.x);
        const running = f.alive && body.grounded && f.state === 'run' && Math.abs(body.vel.x) >= STEP_SPEED;
        if (running && moved < TELEPORT) {
          track.travelled += moved;
          if (track.travelled >= STRIDE) {
            track.travelled -= STRIDE;
            track.foot = track.foot === 0 ? 1 : 0;
            this.emit({ kind: 'step', pos: { x: body.pos.x, y: body.pos.y }, isPlayer, foot: track.foot });
          }
        } else if (!running) {
          // The first stride of a run lands half a stride in.
          track.travelled = STRIDE * 0.5;
        }
        const turned = isHardTurn(
          { alive: track.alive, grounded: track.grounded, facing: track.facing, vx: track.vx },
          { alive: f.alive, grounded: body.grounded, facing: f.facing, vx: body.vel.x },
        );
        if (turned && now - track.lastSkid >= TURN_DUST_GAP) {
          track.lastSkid = now;
          this.emit({ kind: 'skid', pos: { x: body.pos.x, y: body.pos.y }, isPlayer });
        }
        if (track.state === 'landing' && f.state !== 'landing' && f.alive && body.grounded) {
          this.emit({ kind: 'getUp', pos: { x: body.pos.x, y: body.pos.y }, isPlayer });
        }
      }
      track.x = body.pos.x;
      track.state = f.state;
      track.alive = f.alive;
      track.grounded = body.grounded;
      track.facing = f.facing;
      track.vx = body.vel.x;
    }
    this.tracks.length = fighters.length;
  }
}
