/**
 * BIG FIGHT — playable character roster (design: Ryder).
 *
 * 11 fighters. Stats follow the archetype spread: speed 5.5–10, power 0.9–1.15,
 * weight 85–115, jumpVel 13–16. Combos are exactly [jab1, jab2, finisher];
 * heavier fighters get slower windups and bigger damage.
 */

import type { AttackDef, CharacterDef } from './types';

// Frames at 60 Hz. The first two strikes keep a fresh opponent close.
// A clean hit can link after a few recovery frames. Misses take the full time.
function move(
  id: string, poseId: string,
  [startup, active, recover]: [number, number, number],
  [damage, baseKb, kbGrowth, angleDeg]: [number, number, number, number],
  [reach, y, h]: [number, number, number],
  travel: Pick<AttackDef, 'linkFrames' | 'stride' | 'hop' | 'dive'> = {},
): AttackDef {
  // Overlap at point blank even against the narrowest fighter.
  const near = 0.18;
  return {
    id, poseId, damage, baseKb, kbGrowth, angleDeg, ...travel,
    windup: startup / 60, active: active / 60, recover: recover / 60,
    hitbox: { x: (reach + near) / 2, w: reach - near, y, h },
    sfx: id.endsWith('Jab1') || id.endsWith('Jab2') ? 'hitLight' : 'hitHeavy',
  };
}

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: 'volt',
    name: 'Volt',
    tagline: 'Fully charged and ready to rumble!',
    archetype: 'robot',
    speed: 7.5,
    power: 1.0,
    weight: 100,
    jumpVel: 14.5,
    jumps: 2,
    palette: { core: 0x3fb8ff, glow: 0x1f6fd8, accent: 0xffd94a },
    proportions: { height: 1.8, bulk: 1.0, headSize: 1.0 },
    combo: [
      move('voltJab1', 'jab1', [5, 3, 8], [3, 2.3, .012, 18], [1.20, 1.12, .83], { linkFrames: 1, stride: 1.3 }),
      move('voltJab2', 'jab2', [4, 4, 9], [3, 2.6, .013, 56], [1.28, .94, 1.05], { linkFrames: 2, stride: 4 }),
      move('voltFinisher', 'finisher', [8, 5, 14], [6, 7, .14, 39], [1.52, 1.04, 1.0], { stride: 3 }),
    ],
    routes: {
      low: move('voltBreak', 'slam', [7, 5, 15], [5, 6, .12, 68], [1.34, .57, .96], { stride: 2 }),
      air: move('voltAir', 'kick', [5, 6, 12], [5, 6.1, .12, 34], [1.33, .65, 1.05], { hop: 6, stride: 3 }),
    },
    unlock: { type: 'starter' },
  },
  {
    id: 'kaze',
    name: 'Kaze',
    tagline: 'Blink and you already lost.',
    archetype: 'ninja',
    speed: 9.5,
    power: 0.92,
    weight: 87,
    jumpVel: 15,
    jumps: 2,
    palette: { core: 0x54d964, glow: 0x2fa348, accent: 0xf2fff4 },
    proportions: { height: 1.65, bulk: 0.85, headSize: 0.95 },
    combo: [
      move('kazeJab1', 'jab1', [4, 3, 6], [3, 2.1, .013, 32], [1.15, .76, .91], { linkFrames: 1 }),
      move('kazeJab2', 'kick', [5, 3, 6], [3, 2.5, .013, 63], [1.26, 1, 1.1], { linkFrames: 1, stride: 4 }),
      move('kazeFinisher', 'spin', [6, 6, 12], [5, 6.5, .13, 53], [1.37, .89, 1.28], { hop: 5.5, stride: 3 }),
    ],
    routes: {
      low: move('kazeBreak', 'kick', [5, 4, 10], [4, 5.9, .105, 21], [1.34, .41, .77], { stride: 5 }),
      air: move('kazeAir', 'spin', [4, 7, 11], [5, 6, .12, 61], [1.24, .85, 1.3], { hop: 7, stride: 5.7 }),
    },
    unlock: { type: 'starter' },
  },
  {
    id: 'grim',
    name: 'Grim',
    tagline: 'Big horns. Bigger slams.',
    archetype: 'monster',
    speed: 6,
    power: 1.13,
    weight: 114,
    jumpVel: 13.2,
    jumps: 2,
    palette: { core: 0xb06ef5, glow: 0x7a3fc4, accent: 0xffd23e },
    proportions: { height: 2.1, bulk: 1.35, headSize: 0.9 },
    combo: [
      move('grimJab1', 'jab1', [7, 5, 10], [4, 2.55, .012, 39], [1.35, 1.07, 1.13], { linkFrames: 3 }),
      move('grimJab2', 'jab2', [6, 5, 11], [4, 3.2, .012, 74], [1.34, .92, 1.22], { linkFrames: 2, stride: 2.5 }),
      move('grimFinisher', 'slam', [10, 6, 17], [8, 7.5, .15, 27], [1.6, 1.04, 1.23], { stride: 1.5 }),
    ],
    routes: {
      low: move('grimBreak', 'uppercut', [9, 5, 16], [6, 7, .13, 79], [1.45, .96, 1.54], { stride: 1.7 }),
      air: move('grimAir', 'slam', [8, 7, 17], [7, 7, .14, -46], [1.47, .68, 1.23], { hop: 6, stride: 1.5, dive: 5 }),
    },
    unlock: { type: 'starter' },
  },
  {
    id: 'ace',
    name: 'Ace',
    tagline: 'Fastest pistol-whip in the neon west.',
    archetype: 'gunhero',
    speed: 7.8,
    power: 1.0,
    weight: 97,
    jumpVel: 14.2,
    jumps: 2,
    palette: { core: 0xffa02e, glow: 0xd4661a, accent: 0x7adfff },
    proportions: { height: 1.8, bulk: 0.95, headSize: 1.0 },
    combo: [
      move('aceJab1', 'jab1', [4, 3, 9], [3, 2.15, .014, 33], [1.18, .97, .81], { linkFrames: 2, stride: 3.8 }),
      move('aceJab2', 'kick', [6, 3, 7], [3, 2.4, .012, 49], [1.29, 1.16, .92], { linkFrames: 1, stride: 2.6 }),
      move('aceFinisher', 'finisher', [7, 5, 13], [6, 7, .14, 32], [1.5, 1.13, 1.07], { stride: 3 }),
    ],
    routes: {
      low: move('aceBreak', 'kick', [6, 5, 11], [4, 6.3, .12, 19], [1.42, .67, .98], { stride: 2.8 }),
      air: move('aceAir', 'kick', [5, 5, 13], [5, 6.8, .115, 28], [1.45, .74, 1.05], { hop: 5, stride: 3 }),
    },
    unlock: { type: 'level', level: 3 },
  },
  {
    id: 'blaze',
    name: 'Blaze',
    tagline: 'Claws out, flames up!',
    archetype: 'monster',
    speed: 8.8,
    power: 1.06,
    weight: 88,
    jumpVel: 14.8,
    jumps: 2,
    palette: { core: 0xff5a3c, glow: 0xd42a1a, accent: 0xffc93e },
    proportions: { height: 1.7, bulk: 0.9, headSize: 1.05 },
    combo: [
      move('blazeJab1', 'jab1', [5, 4, 7], [3, 2.3, .012, 36], [1.21, 1.01, 1.04], { linkFrames: 1 }),
      move('blazeJab2', 'kick', [4, 4, 8], [3, 2.7, .012, 58], [1.24, .82, .99], { linkFrames: 1, stride: 4 }),
      move('blazeFinisher', 'finisher', [7, 5, 14], [6, 7, .14, 46], [1.42, .88, 1.16], { hop: 4, stride: 3 }),
    ],
    routes: {
      low: move('blazeBreak', 'jab1', [5, 6, 12], [5, 5.4, .105, 36], [1.36, .55, .85], { stride: 5 }),
      air: move('blazeAir', 'jab1', [6, 6, 12], [5, 6.8, .12, -24], [1.35, .61, 1.2], { hop: 6, stride: 4, dive: 4 }),
    },
    unlock: { type: 'level', level: 6 },
  },
  {
    id: 'nova',
    name: 'Nova',
    tagline: 'Jumps so high she visits the stars.',
    archetype: 'robot',
    speed: 7.2,
    power: 1.02,
    weight: 93,
    jumpVel: 16,
    jumps: 2,
    palette: { core: 0xf5e9c8, glow: 0xe8b93e, accent: 0x66d9ff },
    proportions: { height: 1.85, bulk: 0.95, headSize: 1.0 },
    combo: [
      move('novaJab1', 'jab1', [6, 4, 8], [3, 2.45, .014, 61], [1.2, 1.12, 1.04], { linkFrames: 2, stride: 1.8 }),
      move('novaJab2', 'jab2', [5, 5, 9], [3, 3.15, .015, 77], [1.23, 1.14, 1.18], { linkFrames: 2, stride: 2 }),
      move('novaFinisher', 'uppercut', [8, 6, 14], [6, 7.5, .14, 80], [1.36, 1.17, 1.58], { hop: 4.5, stride: 1.5 }),
    ],
    routes: {
      low: move('novaBreak', 'jab2', [7, 5, 12], [5, 6.4, .12, 34], [1.45, .88, 1.07], { stride: 2.5 }),
      air: move('novaAir', 'uppercut', [6, 7, 14], [5, 7.1, .13, 83], [1.24, 1.21, 1.56], { hop: 7.5, stride: 3.4 }),
    },
    unlock: { type: 'level', level: 9 },
  },
  {
    id: 'shade',
    name: 'Shade',
    tagline: 'Now you see me... now you don\'t.',
    archetype: 'ninja',
    speed: 10,
    power: 0.9,
    weight: 85,
    jumpVel: 15.5,
    jumps: 2,
    palette: { core: 0x6f4fd8, glow: 0x4a2fa0, accent: 0xff4fd8 },
    proportions: { height: 1.6, bulk: 0.8, headSize: 0.9 },
    combo: [
      move('shadeJab1', 'jab1', [4, 3, 6], [3, 2, .012, 48], [1.13, .9, .94], { linkFrames: 1 }),
      move('shadeJab2', 'kick', [4, 4, 6], [3, 2.4, .012, 31], [1.26, .46, .83], { linkFrames: 2, stride: 4 }),
      move('shadeFinisher', 'spin', [5, 5, 11], [5, 6.5, .13, 38], [1.37, .88, 1.25], { hop: 5.5, stride: 4 }),
    ],
    routes: {
      low: move('shadeBreak', 'jab2', [4, 4, 11], [4, 5.9, .11, 65], [1.21, .83, 1.14], { stride: 4.5 }),
      air: move('shadeAir', 'kick', [5, 5, 10], [5, 6.4, .11, -38], [1.26, .55, 1.07], { hop: 6, stride: 4, dive: 6 }),
    },
    unlock: { type: 'gold', cost: 750 },
  },
  {
    id: 'titan',
    name: 'Titan',
    tagline: 'One piston punch. That\'s all it takes.',
    archetype: 'robot',
    speed: 5.5,
    power: 1.15,
    weight: 115,
    jumpVel: 13,
    jumps: 2,
    palette: { core: 0x9aa7b8, glow: 0x5a6a7d, accent: 0xff8a3c },
    proportions: { height: 2.2, bulk: 1.4, headSize: 0.85 },
    combo: [
      move('titanJab1', 'jab1', [8, 4, 12], [4, 2.65, .012, 27], [1.48, 1.26, 1.07], { linkFrames: 4 }),
      move('titanJab2', 'jab2', [6, 5, 12], [4, 2.8, .012, 42], [1.51, .84, 1.14], { linkFrames: 3, stride: 3 }),
      move('titanFinisher', 'slam', [11, 6, 19], [9, 8, .16, 47], [1.72, .91, 1.41], { stride: 1.5 }),
    ],
    routes: {
      low: move('titanBreak', 'jab1', [9, 6, 17], [7, 7.6, .145, 19], [1.68, .73, 1.04], { stride: 1.8 }),
      air: move('titanAir', 'kick', [8, 8, 17], [8, 7.5, .15, -64], [1.3, .44, 1.22], { hop: 5, stride: 2.5, dive: 8 }),
    },
    unlock: { type: 'gold', cost: 1200 },
  },
  {
    id: 'comet',
    name: 'Comet',
    tagline: 'Blast off — the sky is not the limit!',
    archetype: 'robot',
    speed: 7.6,
    power: 0.98,
    weight: 92,
    jumpVel: 15.2,
    jumps: 2,
    palette: { core: 0xeaf0ff, glow: 0x8a9bff, accent: 0xff8a3c },
    proportions: { height: 1.8, bulk: 1.02, headSize: 1.05 },
    combo: [
      move('cometJab1', 'kick', [5, 4, 8], [3, 2.4, .012, 54], [1.16, .91, .92], { linkFrames: 2, stride: 3.6 }),
      move('cometJab2', 'jab2', [6, 4, 7], [3, 2.75, .013, 51], [1.24, 1.01, 1.04], { linkFrames: 1, stride: 2 }),
      move('cometFinisher', 'finisher', [7, 6, 13], [6, 7, .14, 59], [1.49, 1.1, 1.13], { hop: 5, stride: 1.6 }),
    ],
    routes: {
      low: move('cometBreak', 'kick', [6, 6, 13], [5, 6.6, .115, 27], [1.37, .6, .95], { stride: 3.2 }),
      air: move('cometAir', 'jab1', [7, 7, 14], [6, 6.8, .125, -53], [1.37, .68, 1.18], { hop: 7, stride: 2.4, dive: 7 }),
    },
    unlock: { type: 'level', level: 4 },
  },
  {
    id: 'rex',
    name: 'Rex',
    tagline: 'CHOMP first, ask questions never.',
    archetype: 'monster',
    speed: 8.2,
    power: 1.05,
    weight: 96,
    jumpVel: 14.4,
    jumps: 2,
    palette: { core: 0x2fbf8f, glow: 0x1a8a5f, accent: 0xff8a3c },
    proportions: { height: 1.9, bulk: 1.1, headSize: 1.1 },
    combo: [
      move('rexJab1', 'jab1', [6, 4, 8], [4, 2.35, .012, 34], [1.27, 1.23, 1.09], { linkFrames: 2 }),
      move('rexJab2', 'kick', [7, 4, 9], [4, 2.85, .014, 59], [1.31, .57, 1.02], { linkFrames: 2, stride: 2.5 }),
      move('rexFinisher', 'spin', [9, 6, 14], [7, 7.2, .14, 37], [1.55, .83, 1.25], { stride: 2 }),
    ],
    routes: {
      low: move('rexBreak', 'jab1', [6, 5, 13], [5, 6.3, .115, 67], [1.32, 1.03, 1.1], { stride: 3.5 }),
      air: move('rexAir', 'jab1', [6, 7, 13], [6, 6.7, .13, 29], [1.4, 1, 1.17], { hop: 5.5, stride: 3.5 }),
    },
    unlock: { type: 'level', level: 13 },
  },
  {
    id: 'frost',
    name: 'Frost',
    tagline: 'The abominable snow-BRO.',
    archetype: 'monster',
    speed: 6.4,
    power: 1.1,
    weight: 108,
    jumpVel: 13.4,
    jumps: 2,
    palette: { core: 0xeef8ff, glow: 0x8fd8f2, accent: 0x4fb8ff },
    proportions: { height: 2.05, bulk: 1.3, headSize: 0.95 },
    combo: [
      move('frostJab1', 'jab1', [7, 5, 11], [4, 2.7, .012, 62], [1.32, .94, 1.17], { linkFrames: 2 }),
      move('frostJab2', 'jab2', [8, 5, 9], [4, 2.8, .012, 43], [1.4, 1.14, 1.18], { linkFrames: 2, stride: 2.5 }),
      move('frostFinisher', 'slam', [10, 6, 16], [8, 7.8, .15, 50], [1.59, .91, 1.34], { stride: 1.8 }),
    ],
    routes: {
      low: move('frostBreak', 'slam', [8, 7, 16], [6, 7, .13, 30], [1.55, .58, 1.08], { stride: 3 }),
      air: move('frostAir', 'jab2', [7, 8, 16], [7, 7, .13, 54], [1.45, .84, 1.4], { hop: 5.5, stride: 3 }),
    },
    unlock: { type: 'level', level: 14 },
  },
];

/** Look up a character by id; throws on unknown id. */
export function characterById(id: string): CharacterDef {
  const def = CHARACTERS.find((c) => c.id === id);
  if (!def) throw new Error(`Unknown character id: ${id}`);
  return def;
}
