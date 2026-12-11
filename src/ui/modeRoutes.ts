import type { Game } from '../Game';
import type { GameModeId } from '../progress/types';

/**
 * How each way to play starts, by mode id. The hub draws a card only for a
 * mode that has a route here, so a mode appears the moment its start
 * function is registered and never before.
 */
export type ModeRoute = (game: Game) => void;

const routes = new Map<GameModeId, ModeRoute>();

export function registerModeRoute(id: GameModeId, start: ModeRoute): void {
  routes.set(id, start);
}

export function modeRoute(id: GameModeId): ModeRoute | undefined {
  return routes.get(id);
}

/** Test seam: forget every route. */
export function clearModeRoutes(): void {
  routes.clear();
}
