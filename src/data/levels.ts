/**
 * BIG FIGHT — campaign levels (design: Ryder).
 *
 * Boss levels list only warm-up waves. The boss spawns via `bossId`
 * after all waves clear.
 */

import type { LevelDef, StageDef } from './types';

export const WORLD_ONE_END = 16;

export const LEVELS: readonly LevelDef[] = [
  {
    id: 1,
    name: 'First Fight',
    parSeconds: 55,
    stageId: 'rooftop',
    waves: [
      { enemies: [{ enemyId: 'skeleton', count: 2 }], delay: 1.2 },
      { enemies: [{ enemyId: 'skeleton', count: 3 }], delay: 1.4 },
    ],
    goldReward: 25,
  },
  {
    id: 2,
    name: 'Goo Trouble',
    parSeconds: 55,
    stageId: 'cavern',
    waves: [
      { enemies: [{ enemyId: 'slime', count: 2 }], delay: 1.2 },
      {
        enemies: [
          { enemyId: 'slime', count: 2 },
          { enemyId: 'skeleton', count: 1 },
        ],
        delay: 1.4,
      },
    ],
    goldReward: 35,
    unlocks: { powerupId: 'healOrb' },
  },
  {
    id: 3,
    name: 'Bone Yard',
    parSeconds: 55,
    stageId: 'graveyard',
    waves: [
      {
        enemies: [
          { enemyId: 'skeleton', count: 2 },
          { enemyId: 'slime', count: 1 },
        ],
        delay: 1.2,
      },
      {
        enemies: [
          { enemyId: 'skeleton', count: 2 },
          { enemyId: 'captain', count: 1 },
        ],
        delay: 1.5,
      },
    ],
    goldReward: 50,
    unlocks: { characterId: 'ace' },
  },
  {
    id: 4,
    name: 'The Bone King',
    parSeconds: 100,
    stageId: 'graveyard',
    waves: [{ enemies: [{ enemyId: 'skeleton', count: 2 }], delay: 1.2 }],
    bossId: 'skeletonKing',
    goldReward: 90,
    unlocks: { stageId: 'ghostship', characterId: 'comet' },
  },
  {
    id: 5,
    name: 'Haunted Waters',
    parSeconds: 55,
    stageId: 'ghostship',
    waves: [
      { enemies: [{ enemyId: 'ghost', count: 2 }], delay: 1.3 },
      {
        enemies: [
          { enemyId: 'ghost', count: 2 },
          { enemyId: 'skeleton', count: 2 },
        ],
        delay: 1.5,
      },
    ],
    goldReward: 60,
    unlocks: { powerupId: 'shieldBubble' },
  },
  {
    id: 6,
    name: 'Deck Brawl',
    parSeconds: 90,
    stageId: 'ghostship',
    waves: [
      {
        enemies: [
          { enemyId: 'ghost', count: 2 },
          { enemyId: 'slime', count: 2 },
        ],
        delay: 1.3,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 1 },
          { enemyId: 'ghost', count: 2 },
        ],
        delay: 1.5,
      },
      {
        enemies: [
          { enemyId: 'skeleton', count: 3 },
          { enemyId: 'slime', count: 1 },
        ],
        delay: 1.6,
      },
    ],
    goldReward: 75,
    unlocks: { characterId: 'blaze' },
  },
  {
    id: 7,
    name: 'Rooftop Rumble',
    parSeconds: 60,
    stageId: 'rooftop',
    waves: [
      {
        enemies: [
          { enemyId: 'skeleton', count: 3 },
          { enemyId: 'ghost', count: 1 },
        ],
        delay: 1.3,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 2 },
          { enemyId: 'slime', count: 2 },
        ],
        delay: 1.6,
      },
    ],
    goldReward: 85,
    unlocks: { powerupId: 'rageMode' },
  },
  {
    id: 8,
    name: 'The Haunting',
    parSeconds: 100,
    stageId: 'ghostship',
    waves: [{ enemies: [{ enemyId: 'ghost', count: 2 }], delay: 1.3 }],
    bossId: 'giantGhost',
    goldReward: 130,
    unlocks: { stageId: 'peak' },
  },
  {
    id: 9,
    name: 'Sky High',
    parSeconds: 60,
    stageId: 'peak',
    waves: [
      { enemies: [{ enemyId: 'miniEagle', count: 3 }], delay: 1.4 },
      {
        enemies: [
          { enemyId: 'miniEagle', count: 2 },
          { enemyId: 'skeleton', count: 2 },
        ],
        delay: 1.6,
      },
    ],
    goldReward: 90,
    unlocks: { characterId: 'nova' },
  },
  {
    id: 10,
    name: 'Storm Peak',
    parSeconds: 60,
    stageId: 'peak',
    waves: [
      {
        enemies: [
          { enemyId: 'miniEagle', count: 3 },
          { enemyId: 'ghost', count: 1 },
        ],
        delay: 1.5,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 2 },
          { enemyId: 'miniEagle', count: 2 },
        ],
        delay: 1.8,
      },
    ],
    goldReward: 110,
    unlocks: { powerupId: 'giantHammer', stageId: 'finale' },
  },
  {
    id: 11,
    name: 'The Gauntlet',
    parSeconds: 90,
    stageId: 'finale',
    waves: [
      {
        enemies: [
          { enemyId: 'skeleton', count: 2 },
          { enemyId: 'slime', count: 2 },
        ],
        delay: 1.5,
      },
      {
        enemies: [
          { enemyId: 'ghost', count: 2 },
          { enemyId: 'miniEagle', count: 2 },
        ],
        delay: 1.8,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 2 },
          { enemyId: 'ghost', count: 1 },
        ],
        delay: 2,
      },
    ],
    goldReward: 130,
  },
  {
    id: 12,
    name: 'Lord of the Skies',
    parSeconds: 105,
    stageId: 'finale',
    waves: [{ enemies: [{ enemyId: 'miniEagle', count: 3 }], delay: 1.5 }],
    bossId: 'giantEagle',
    goldReward: 250,
  },
  {
    id: 13,
    name: 'Lava Landing',
    parSeconds: 60,
    stageId: 'volcano',
    waves: [
      {
        enemies: [
          { enemyId: 'magmaSlime', count: 2 },
          { enemyId: 'skeleton', count: 2 },
        ],
        delay: 1.5,
      },
      {
        enemies: [
          { enemyId: 'magmaSlime', count: 3 },
          { enemyId: 'captain', count: 1 },
        ],
        delay: 1.8,
      },
    ],
    goldReward: 150,
    unlocks: { stageId: 'volcano', characterId: 'rex' },
  },
  {
    id: 14,
    name: 'Frozen Fortress',
    parSeconds: 60,
    stageId: 'icekingdom',
    waves: [
      { enemies: [{ enemyId: 'frostGhost', count: 3 }], delay: 1.5 },
      {
        enemies: [
          { enemyId: 'frostGhost', count: 2 },
          { enemyId: 'captain', count: 2 },
        ],
        delay: 1.8,
      },
    ],
    goldReward: 170,
    unlocks: { stageId: 'icekingdom', characterId: 'frost' },
  },
  {
    id: 15,
    name: 'Fire and Ice',
    parSeconds: 95,
    stageId: 'icekingdom',
    waves: [
      {
        enemies: [
          { enemyId: 'magmaSlime', count: 2 },
          { enemyId: 'frostGhost', count: 2 },
        ],
        delay: 1.6,
      },
      {
        enemies: [
          { enemyId: 'frostGhost', count: 2 },
          { enemyId: 'miniEagle', count: 3 },
        ],
        delay: 1.8,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 2 },
          { enemyId: 'magmaSlime', count: 2 },
        ],
        delay: 2,
      },
    ],
    goldReward: 200,
  },
  {
    id: 16,
    name: 'The Molten King',
    parSeconds: 105,
    stageId: 'volcano',
    waves: [{ enemies: [{ enemyId: 'magmaSlime', count: 3 }], delay: 1.5 }],
    bossId: 'lavaGolem',
    goldReward: 400,
  },
  // Meet the updrafts with light flyers before a captain guards the ground.
  {
    id: 17,
    name: 'Kite Launch',
    parSeconds: 85,
    stageId: 'kiteport',
    waves: [
      {
        enemies: [
          { enemyId: 'miniEagle', count: 2 },
          { enemyId: 'skeleton', count: 1 },
        ],
        delay: 1.5,
      },
      {
        enemies: [
          { enemyId: 'ghost', count: 2 },
          { enemyId: 'miniEagle', count: 1 },
        ],
        delay: 1.7,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 1 },
          { enemyId: 'skeleton', count: 1 },
          { enemyId: 'miniEagle', count: 2 },
        ],
        delay: 1.9,
      },
    ],
    goldReward: 210,
    unlocks: { stageId: 'kiteport' },
  },
  // Slow lunges cross fast swoops. The last pair of captains holds the pier.
  {
    id: 18,
    name: 'Crosswinds',
    parSeconds: 90,
    stageId: 'kiteport',
    waves: [
      {
        enemies: [
          { enemyId: 'ghost', count: 1 },
          { enemyId: 'miniEagle', count: 2 },
        ],
        delay: 1.5,
      },
      {
        enemies: [
          { enemyId: 'frostGhost', count: 1 },
          { enemyId: 'skeleton', count: 2 },
          { enemyId: 'miniEagle', count: 1 },
        ],
        delay: 1.8,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 2 },
          { enemyId: 'ghost', count: 1 },
          { enemyId: 'miniEagle', count: 2 },
        ],
        delay: 2,
      },
    ],
    goldReward: 240,
  },
  {
    id: 19,
    name: 'The Gale Guard',
    parSeconds: 105,
    stageId: 'kiteport',
    waves: [
      {
        enemies: [
          { enemyId: 'captain', count: 1 },
          { enemyId: 'miniEagle', count: 2 },
        ],
        delay: 1.6,
      },
    ],
    bossId: 'galeCrab',
    goldReward: 440,
  },
  // Ground waves teach spring timing. Save the first flying threat for last.
  {
    id: 20,
    name: 'Tick Tock',
    parSeconds: 90,
    stageId: 'clockgarden',
    waves: [
      {
        enemies: [
          { enemyId: 'skeleton', count: 2 },
          { enemyId: 'captain', count: 1 },
        ],
        delay: 1.6,
      },
      {
        enemies: [
          { enemyId: 'slime', count: 1 },
          { enemyId: 'skeleton', count: 2 },
          { enemyId: 'captain', count: 1 },
        ],
        delay: 1.8,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 2 },
          { enemyId: 'ghost', count: 2 },
        ],
        delay: 2,
      },
    ],
    goldReward: 250,
    unlocks: { stageId: 'clockgarden' },
  },
  // Split slimes make the floor crowded. Flyers cover the escape route.
  {
    id: 21,
    name: 'Spring Loaded',
    parSeconds: 95,
    stageId: 'clockgarden',
    waves: [
      {
        enemies: [
          { enemyId: 'slime', count: 1 },
          { enemyId: 'ghost', count: 2 },
          { enemyId: 'skeleton', count: 1 },
        ],
        delay: 1.5,
      },
      {
        enemies: [
          { enemyId: 'magmaSlime', count: 2 },
          { enemyId: 'skeleton', count: 1 },
          { enemyId: 'miniEagle', count: 1 },
        ],
        delay: 1.8,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 2 },
          { enemyId: 'magmaSlime', count: 1 },
          { enemyId: 'frostGhost', count: 2 },
        ],
        delay: 2,
      },
    ],
    goldReward: 280,
  },
  {
    id: 22,
    name: 'The Bell Keeper',
    parSeconds: 105,
    stageId: 'clockgarden',
    waves: [
      {
        enemies: [
          { enemyId: 'magmaSlime', count: 1 },
          { enemyId: 'captain', count: 1 },
          { enemyId: 'ghost', count: 1 },
        ],
        delay: 1.6,
      },
    ],
    bossId: 'bellBloom',
    goldReward: 480,
  },
  // Drift past the ground crew, then change height between pairs of flyers.
  {
    id: 23,
    name: 'Moon Bounce',
    parSeconds: 95,
    stageId: 'moonspire',
    waves: [
      {
        enemies: [
          { enemyId: 'magmaSlime', count: 1 },
          { enemyId: 'skeleton', count: 2 },
          { enemyId: 'miniEagle', count: 1 },
        ],
        delay: 1.6,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 1 },
          { enemyId: 'frostGhost', count: 2 },
          { enemyId: 'ghost', count: 1 },
        ],
        delay: 1.8,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 1 },
          { enemyId: 'miniEagle', count: 2 },
          { enemyId: 'ghost', count: 2 },
        ],
        delay: 2,
      },
    ],
    goldReward: 290,
    unlocks: { stageId: 'moonspire' },
  },
  // Aerial pursuit, a split swarm, then a two-captain guard with air cover.
  {
    id: 24,
    name: 'Star Chasers',
    parSeconds: 100,
    stageId: 'moonspire',
    waves: [
      {
        enemies: [
          { enemyId: 'miniEagle', count: 2 },
          { enemyId: 'ghost', count: 1 },
          { enemyId: 'frostGhost', count: 1 },
        ],
        delay: 1.6,
      },
      {
        enemies: [
          { enemyId: 'magmaSlime', count: 2 },
          { enemyId: 'miniEagle', count: 2 },
          { enemyId: 'ghost', count: 1 },
        ],
        delay: 1.8,
      },
      {
        enemies: [
          { enemyId: 'captain', count: 2 },
          { enemyId: 'frostGhost', count: 2 },
          { enemyId: 'miniEagle', count: 2 },
        ],
        delay: 2,
      },
    ],
    goldReward: 330,
  },
  {
    id: 25,
    name: 'The Last Eclipse',
    parSeconds: 105,
    stageId: 'moonspire',
    waves: [
      {
        enemies: [
          { enemyId: 'captain', count: 1 },
          { enemyId: 'frostGhost', count: 1 },
          { enemyId: 'miniEagle', count: 2 },
        ],
        delay: 1.7,
      },
    ],
    bossId: 'orbitOwl',
    goldReward: 550,
  },
];

export function stageUnlockLevel(stage: StageDef): number {
  if (stage.unlockedAtStart) return 0;
  return LEVELS.find((level) => level.unlocks?.stageId === stage.id)?.id ?? Infinity;
}

/** Look up a level by its 1-based id; throws on unknown id. */
export function levelById(id: number): LevelDef {
  const def = LEVELS.find((l) => l.id === id);
  if (!def) throw new Error(`Unknown level id: ${id}`);
  return def;
}
