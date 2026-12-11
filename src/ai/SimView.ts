import type { IIntentSource } from '../contracts';
import type { StageDef } from '../data/types';
import type { Boss } from '../entities/Boss';
import type { Fighter } from '../entities/Fighter';
import type { Player } from '../entities/Player';
import type { PowerupSpawner } from '../entities/PowerupCrate';
import type { ProjectileManager } from '../entities/Projectile';
import type { MatchModeId } from '../match/MatchConfig';

/**
 * What a computer-controlled fighter may look at when it decides its next
 * step: the same things a person sees on screen. It is read-only by
 * convention. A thinker never writes to anything it is shown and never reads
 * another slot's inputs.
 */
export interface SimView {
  /** Sim frame since the match was built (the countdown is included). */
  frame: number;
  dt: number;
  /** The match slot this thinker drives. */
  slot: number;
  mode: MatchModeId;
  stage: StageDef;
  /** Every match fighter in slot order (check `alive`). */
  players: readonly Player[];
  /** Enemy fighters in stable order (check `alive`). */
  mobs: readonly Fighter[];
  boss: Boss | null;
  projectiles: ProjectileManager;
  crates: PowerupSpawner;
}

/**
 * An intent source that decides for itself. The match calls `think` once per
 * fixed step after the countdown, before any fighter reads its intents.
 *
 * Local matches only: a thinker keeps state that rollback snapshots do not
 * carry, so it must never be handed to a networked match.
 */
export interface ThinkingIntentSource extends IIntentSource {
  think(view: SimView): void;
}

export function isThinkingSource(source: IIntentSource): source is ThinkingIntentSource {
  return typeof (source as Partial<ThinkingIntentSource>).think === 'function';
}
