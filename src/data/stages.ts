/**
 * BIG FIGHT — stage layouts (design: Ryder).
 *
 * Fighter is ~1.8u tall. Main platform top sits at y=0; small one-way
 * platforms float at y 3–6.5. Blast zones: ±(halfWidth + 12) horizontal,
 * +18 top, -10 bottom. Enclosed stages add side walls (ring out above them).
 */

import { visitStage } from './islandRoutes';
import type { StageDef } from './types';

export const STAGES: readonly StageDef[] = [
  {
    id: 'rooftop',
    name: 'Neon Rooftop',
    theme: 'rooftop',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 24, oneWay: false },
      { x: -8, y: 3.5, w: 6, oneWay: true },
      { x: 8, y: 3.5, w: 6, oneWay: true },
    ],
    blast: { left: -24, right: 24, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -8, y: 0.5 },
      { x: 8, y: 0.5 },
      { x: -8, y: 4 },
      { x: 8, y: 4 },
    ],
    enemySpawns: [
      { x: 6, y: 0.5 },
      { x: -8, y: 4 },
      { x: 8, y: 4 },
      { x: 10, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: true,
    skyColor: 0x6ec2ff,
    glowColor: 0xff7a6e,
  },
  {
    id: 'cavern',
    name: 'Slime Cavern',
    theme: 'cavern',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 44, oneWay: false },
      { x: 0, y: 3.8, w: 6, oneWay: true },
    ],
    blast: { left: -23, right: 23, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -12, y: 0.5 },
      { x: 12, y: 0.5 },
      { x: -4, y: 0.5 },
      { x: 4, y: 0.5 },
    ],
    enemySpawns: [
      { x: 6, y: 0.5 },
      { x: -8, y: 0.5 },
      { x: 0, y: 4.3 },
      { x: 9, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: true,
    skyColor: 0x7de0c8,
    glowColor: 0x58d858,
  },
  {
    id: 'graveyard',
    name: 'Bone Graveyard',
    theme: 'graveyard',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 26, oneWay: false },
      { x: -8, y: 3.2, w: 5.5, oneWay: true },
      { x: 0, y: 5.2, w: 6, oneWay: true },
      { x: 8, y: 3.2, w: 5.5, oneWay: true },
    ],
    blast: { left: -25, right: 25, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -9, y: 0.5 },
      { x: 9, y: 0.5 },
      { x: -8, y: 3.7 },
      { x: 8, y: 3.7 },
    ],
    enemySpawns: [
      { x: 7, y: 0.5 },
      { x: -8, y: 3.7 },
      { x: 8, y: 3.7 },
      { x: 0, y: 5.7 },
      { x: -3, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: true,
    skyColor: 0xb8a8e8,
    glowColor: 0x9a6bff,
  },
  {
    id: 'ghostship',
    name: 'Ghost Ship',
    theme: 'ghostship',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 46, oneWay: false },
      { x: -6, y: 3.5, w: 6, oneWay: true },
      { x: 5, y: 5.5, w: 5.5, oneWay: true },
    ],
    blast: { left: -24, right: 24, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -12, y: 0.5 },
      { x: 12, y: 0.5 },
      { x: -6, y: 4 },
      { x: 5, y: 6 },
    ],
    enemySpawns: [
      { x: 7, y: 0.5 },
      { x: -6, y: 4 },
      { x: 5, y: 6 },
      { x: -9, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: false,
    skyColor: 0x8fd8e8,
    glowColor: 0x3cb8d8,
  },
  {
    id: 'peak',
    name: 'Eagle Peak',
    theme: 'peak',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 20, oneWay: false },
      { x: -3.5, y: 3.5, w: 6, oneWay: true },
      { x: 3.5, y: 6.5, w: 5.5, oneWay: true },
    ],
    blast: { left: -22, right: 22, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -7, y: 0.5 },
      { x: 7, y: 0.5 },
      { x: -3.5, y: 4 },
      { x: 3.5, y: 7 },
    ],
    enemySpawns: [
      { x: 6, y: 0.5 },
      { x: -3.5, y: 4 },
      { x: 3.5, y: 7 },
      { x: -8, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: false,
    skyColor: 0x9cc8ff,
    glowColor: 0xffc93e,
  },
  {
    id: 'finale',
    name: 'Final Arena',
    theme: 'finale',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 28, oneWay: false },
      { x: -7, y: 4, w: 6.5, oneWay: true },
      { x: 7, y: 4, w: 6.5, oneWay: true },
    ],
    blast: { left: -26, right: 26, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -9, y: 0.5 },
      { x: 9, y: 0.5 },
      { x: -7, y: 4.5 },
      { x: 7, y: 4.5 },
    ],
    enemySpawns: [
      { x: 8, y: 0.5 },
      { x: -8, y: 0.5 },
      { x: -7, y: 4.5 },
      { x: 7, y: 4.5 },
      { x: 2, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: false,
    skyColor: 0xffb86e,
    glowColor: 0xff5a8a,
  },
  {
    // Climb-the-crater layout: a center step leading to two high rim
    // platforms, so lava-arc projectiles have real lanes to threaten.
    id: 'volcano',
    name: 'Lava Volcano',
    theme: 'volcano',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 26, oneWay: false },
      { x: 0, y: 3.6, w: 7, oneWay: true },
      { x: -9, y: 5.8, w: 5, oneWay: true },
      { x: 9, y: 5.8, w: 5, oneWay: true },
    ],
    blast: { left: -25, right: 25, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -9, y: 0.5 },
      { x: 9, y: 0.5 },
      { x: -9, y: 6.3 },
      { x: 9, y: 6.3 },
    ],
    enemySpawns: [
      { x: 7, y: 0.5 },
      { x: 0, y: 4.1 },
      { x: -9, y: 6.3 },
      { x: 9, y: 6.3 },
      { x: -4, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: false,
    skyColor: 0xff9a66,
    glowColor: 0xff5a2e,
  },
  {
    // Staircase layout climbing left-to-right, like frozen castle ramparts.
    id: 'icekingdom',
    name: 'Ice Kingdom',
    theme: 'ice',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 24, oneWay: false },
      { x: -8, y: 3.0, w: 5.5, oneWay: true },
      { x: -1.5, y: 4.8, w: 5, oneWay: true },
      { x: 6.5, y: 3.4, w: 6, oneWay: true },
    ],
    blast: { left: -24, right: 24, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -8, y: 0.5 },
      { x: 8, y: 0.5 },
      { x: -8, y: 3.5 },
      { x: 6.5, y: 3.9 },
    ],
    enemySpawns: [
      { x: 6, y: 0.5 },
      { x: -8, y: 3.5 },
      { x: -1.5, y: 5.3 },
      { x: 6.5, y: 3.9 },
      { x: -3, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: false,
    skyColor: 0xa8d8ff,
    glowColor: 0x7de0ff,
  },
  {
    // Climb either side of the pier, then cross the split sail or drop through its middle.
    id: 'kiteport',
    name: 'Kite Harbor',
    theme: 'kiteport',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 26, oneWay: false },
      { x: -9.25, y: 3, w: 5.5, oneWay: true },
      { x: -3.4, y: 5.7, w: 4.6, oneWay: true },
      { x: 9.25, y: 3, w: 5.5, oneWay: true },
      { x: 3.4, y: 5.7, w: 4.6, oneWay: true },
    ],
    blast: { left: -25, right: 25, top: 18, bottom: -10 },
    playerSpawn: { x: -6, y: 0.5 },
    versusSpawns: [
      { x: -6, y: 0.5 }, { x: 6, y: 0.5 },
      { x: -9, y: 3.5 }, { x: 9, y: 3.5 },
    ],
    enemySpawns: [
      { x: 9.5, y: 0.5 }, { x: 0, y: 0.5 }, { x: -9.5, y: 0.5 },
      { x: 3.4, y: 6.2 }, { x: -3.4, y: 6.2 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: false,
    skyColor: 0x64cfff,
    glowColor: 0x32e5c0,
  },
  {
    // A broad canopy over the dial. Both spring beds have clear sky above them.
    id: 'clockgarden',
    name: 'Clock Garden',
    theme: 'clockgarden',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 28, oneWay: false },
      { x: 0, y: 3.4, w: 10, oneWay: true },
    ],
    blast: { left: -26, right: 26, top: 18, bottom: -10 },
    playerSpawn: { x: -5, y: 0.5 },
    versusSpawns: [
      { x: -6, y: 0.5 }, { x: 6, y: 0.5 },
      { x: -3, y: 3.9 }, { x: 3, y: 3.9 },
    ],
    enemySpawns: [
      { x: 11.5, y: 0.5 }, { x: 0, y: 3.9 }, { x: -11.5, y: 0.5 },
      { x: 2, y: 0.5 }, { x: -2, y: 0.5 },
    ],
    respawnPoint: { x: 0, y: 8 },
    unlockedAtStart: false,
    skyColor: 0xffbbbc,
    glowColor: 0xef477e,
  },
  {
    // From the low bridge, jump straight up at either end or run out to a high lens.
    id: 'moonspire',
    name: 'Moonspire',
    theme: 'moonspire',
    enclosed: false,
    platforms: [
      { x: 0, y: 0, w: 27, oneWay: false },
      { x: 0, y: 3, w: 9, oneWay: true },
      { x: -6.8, y: 5.9, w: 6.5, oneWay: true },
      { x: 6.8, y: 5.9, w: 6.5, oneWay: true },
    ],
    blast: { left: -25.5, right: 25.5, top: 18, bottom: -10 },
    playerSpawn: { x: -7, y: 0.5 },
    versusSpawns: [
      { x: -8, y: 0.5 }, { x: 8, y: 0.5 },
      { x: -2.8, y: 3.5 }, { x: 2.8, y: 3.5 },
    ],
    enemySpawns: [
      { x: 11.5, y: 0.5 }, { x: 0, y: 0.5 }, { x: -11.5, y: 0.5 },
      { x: 6.8, y: 6.4 }, { x: -6.8, y: 6.4 },
    ],
    respawnPoint: { x: 0, y: 8.5 },
    unlockedAtStart: false,
    skyColor: 0x434c9c,
    glowColor: 0x87eaff,
  },
];

/** Look up a stage by id; throws on unknown id. */
export const LAUNCH_PAD_EDGE = 6;
export const LAUNCH_FIELD_Y = -1.5;
export const LAUNCH_LIMIT = 136;

export const LAUNCHPAD: StageDef = {
  id: 'launchpad',
  name: 'Launch Field',
  theme: 'peak',
  enclosed: false,
  platforms: [
    { x: 0, y: 0, w: 2 * LAUNCH_PAD_EDGE, oneWay: false },
    { x: (LAUNCH_LIMIT + 4) / 2, y: LAUNCH_FIELD_Y, w: LAUNCH_LIMIT + 28, oneWay: false },
  ],
  blast: { left: -15, right: LAUNCH_LIMIT, top: 90, bottom: -11 },
  playerSpawn: { x: -3.4, y: 0.03 },
  enemySpawns: [{ x: 0, y: 0 }],
  respawnPoint: { x: -3.4, y: 0.03 },
  unlockedAtStart: false,
  skyColor: 0xa4e7ec,
  glowColor: 0xffb14e,
};

/** Practice uses the rooftop art with one floor so both jumps land by the bag. */
const rooftop = STAGES.find(({ id }) => id === 'rooftop')!;
export const LESSON_YARD: StageDef = {
  ...rooftop,
  id: 'lesson-yard',
  name: 'Lesson Roof',
  platforms: rooftop.platforms.filter(({ oneWay }) => !oneWay),
  unlockedAtStart: false,
};

export function stageById(id: string, levelId?: number): StageDef {
  if (id === LAUNCHPAD.id) return LAUNCHPAD;
  if (id === LESSON_YARD.id) return LESSON_YARD;
  const def = STAGES.find((s) => s.id === id);
  if (!def) throw new Error(`Unknown stage id: ${id}`);
  return visitStage(def, levelId);
}
