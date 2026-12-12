import type { StageDef, StageTheme } from './types';

type Deck = readonly [x: number, y: number, width: number];

interface Route {
  theme: StageTheme;
  event: string;
  hint: string;
  decks: readonly Deck[];
}

// The first two decks also serve as the two elevated enemy entrances.
// Keep the boss approaches clear at ground level and the exits above the springs open.
export const ISLAND_ROUTES = {
  17: { theme: 'kiteport', event: 'ferry', hint: 'Ride the ferry. Jump in gusts!',
    decks: [[-8.8, 3.2, 5.5], [8.8, 3.2, 5.5], [0, 6.1, 5.8]] },
  18: { theme: 'kiteport', event: 'breaker', hint: 'Jump the wave. Ride bright gusts!',
    decks: [[-8, 3, 6], [7.7, 5.7, 4.6], [0, 4.2, 5.2], [9, 2.8, 4.5]] },
  19: { theme: 'kiteport', event: 'thunder', hint: 'Dodge the bolt. Jump in gusts!',
    decks: [[-5.5, 3.6, 5.6], [5.5, 3.6, 5.6]] },
  20: { theme: 'clockgarden', event: 'pendulum', hint: 'Jump over the swinging clock!',
    decks: [[-7.9, 3.3, 7.2], [7.9, 3.3, 7.2], [0, 6.2, 7]] },
  21: { theme: 'clockgarden', event: 'fountain', hint: 'Ride jets. Flowers take turns!',
    decks: [[-9.4, 5.8, 6.4], [8.6, 3, 7.5], [-2.2, 3, 6]] },
  22: { theme: 'clockgarden', event: 'honey', hint: 'Catch honey hearts to heal!',
    decks: [[-9, 3.1, 6.3], [8.9, 3.1, 6.3], [0, 4.4, 8.5]] },
  23: { theme: 'moonspire', event: 'gates', hint: 'Hold Down in a gate to warp!',
    decks: [[-6.7, 3.4, 8], [6.7, 3.4, 8], [0, 6.3, 6.5]] },
  24: { theme: 'moonspire', event: 'comets', hint: 'Dodge stars. Ride bright rings!',
    decks: [[-9.1, 3, 6.4], [8.7, 5.9, 6.5], [1.4, 3, 7.5], [-4.8, 6.2, 5.8]] },
  25: { theme: 'moonspire', event: 'eclipse', hint: 'Hold Down to resist the eclipse!',
    decks: [[-9.6, 4.2, 6.7], [9.6, 4.2, 6.7], [0, 2.7, 6.5]] },
} as const satisfies Record<number, Route>;

export type IslandEvent = (typeof ISLAND_ROUTES)[keyof typeof ISLAND_ROUTES]['event'];

export function islandRoute(stageId: string, levelId?: number) {
  const route = ISLAND_ROUTES[levelId as keyof typeof ISLAND_ROUTES];
  return route?.theme === stageId ? route : undefined;
}

export function visitStage(base: StageDef, levelId?: number): StageDef {
  const route = islandRoute(base.id, levelId);
  if (!route) return base;
  const decks = route.decks.map(([x, y, w]) => ({ x, y, w, oneWay: true }));
  return {
    ...base,
    platforms: [{ ...base.platforms[0]! }, ...decks],
    versusSpawns: [-6, 6, -3, 3].map(x => ({ x, y: 0.5 })),
    enemySpawns: [
      { x: 10.5, y: 0.5 }, { x: 0, y: 0.5 }, { x: -10.5, y: 0.5 },
      ...decks.slice(0, 2).map(({ x, y }) => ({ x, y: y + 0.5 })),
    ],
  };
}
