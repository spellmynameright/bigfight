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
  travel: Pick<AttackDef, 'linkFrames' | 'stride' | 'hop' | 'dive' | 'duck'> = {},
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

// The first frame of a launcher catches a standing opponent. Its far
// edge draws back over the fighter on the way up (Fighter.readAttackBox).
// Airborne strikes include the centre line so a stacked target is hittable.
function vertical(
  id: string, pose: string, kind: NonNullable<AttackDef['vertical']>,
  frames: [number, number, number], impact: [number, number, number, number],
  [reach, bottom, top]: [number, number, number],
  travel: Pick<AttackDef, 'stride' | 'dive' | 'spikeFrames' | 'groundAngle' | 'rebound'> = {},
): AttackDef {
  const near = kind === 'rise' ? -.15 : -.44;
  const attack = move(id, pose, frames, impact, [reach, (bottom + top) / 2, top - bottom]);
  return { ...attack, vertical: kind, ...travel,
    hitbox: { ...attack.hitbox, x: (near + reach) / 2, w: reach - near },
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
      low: move('voltBreak', 'slam', [10, 8, 17], [5, 6, .12, 68], [1.34, .57, .96], { stride: 1.4, duck: 0.12 }),
      air: move('voltAir', 'kick', [5, 6, 12], [5, 6.1, .12, 34], [1.33, .65, 1.05], { hop: 6, stride: 3 }),
      rise: vertical('voltRise', 'uppercut', 'rise', [9, 6, 15], [5, 17.81, .066, 85], [1.23, .84, 2.04], { stride: 1.8 }),
      sky: vertical('voltSky', 'uppercut', 'sky', [8, 8, 13], [4, 9.2, .11, 81], [.97, 1.32, 2.28]),
      dive: vertical('voltDive', 'kick', 'dive', [9, 9, 16], [6, 8, .13, -76], [.87, -0.16, .51], { dive: 9, spikeFrames: 3, groundAngle: 39, rebound: 6 }),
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
      low: move('kazeBreak', 'kick', [8, 7, 13], [4, 5.9, .105, 21], [1.34, .41, .77], { stride: 3.12, duck: 0.11 }),
      air: move('kazeAir', 'spin', [4, 7, 11], [5, 6, .12, 61], [1.24, .85, 1.3], { hop: 7, stride: 5.7 }),
      rise: vertical('kazeRise', 'kick', 'rise', [8, 6, 14], [4, 18.84, .058, 82], [1.18, .68, 1.9], { stride: 3.0 }),
      sky: vertical('kazeSky', 'kick', 'sky', [8, 9, 14], [4, 9.7, .103, 75], [1.02, 1.17, 2.06]),
      dive: vertical('kazeDive', 'kick', 'dive', [8, 8, 13], [5, 7.3, .11, -64], [1.08, -.025, .56], { dive: 8, spikeFrames: 2, groundAngle: 29, rebound: 7.6 }),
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
      low: move('grimBreak', 'uppercut', [12, 8, 19], [6, 7, .13, 79], [1.45, .96, 1.54], { stride: 1.27, duck: 0.14 }),
      air: move('grimAir', 'slam', [8, 7, 17], [7, 7, .14, -46], [1.47, .68, 1.23], { hop: 6, stride: 1.5, dive: 5 }),
      rise: vertical('grimRise', 'uppercut', 'rise', [12, 7, 19], [7, 14.86, .074, 86], [1.42, .92, 2.23], { stride: 1.72 }),
      sky: vertical('grimSky', 'uppercut', 'sky', [10, 10, 17], [7, 8, .14, 86], [1.23, 1.24, 2.42]),
      dive: vertical('grimDive', 'slam', 'dive', [12, 11, 19], [8, 9, .15, -80], [1.18, -0.32, .74], { dive: 12, spikeFrames: 4, groundAngle: 52, rebound: 2.5 }),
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
      low: move('aceBreak', 'kick', [9, 8, 14], [4, 6.3, .12, 19], [1.42, .67, .98], { stride: 1.87, duck: 0.12 }),
      air: move('aceAir', 'kick', [5, 5, 13], [5, 6.8, .115, 28], [1.45, .74, 1.05], { hop: 5, stride: 3 }),
      rise: vertical('aceRise', 'uppercut', 'rise', [8, 5, 15], [5, 17.76, .063, 83], [1.3, .91, 2.0], { stride: 1.05 }),
      sky: vertical('aceSky', 'kick', 'sky', [8, 8, 14], [5, 9, .12, 78], [1.07, 1.14, 2.05]),
      dive: vertical('aceDive', 'kick', 'dive', [8, 9, 15], [5, 7.7, .116, -60], [1.04, -0.18, .56], { dive: 7, spikeFrames: 3, groundAngle: 23, rebound: 5 }),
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
      low: move('blazeBreak', 'jab1', [8, 9, 14], [5, 5.4, .105, 36], [1.36, .55, .85], { stride: 3.12, duck: 0.22 }),
      air: move('blazeAir', 'jab1', [6, 6, 12], [5, 6.8, .12, -24], [1.35, .61, 1.2], { hop: 6, stride: 4, dive: 4 }),
      rise: vertical('blazeRise', 'uppercut', 'rise', [9, 7, 14], [5, 16.32, .062, 84], [1.24, .69, 2.02], { stride: 2.56 }),
      sky: vertical('blazeSky', 'uppercut', 'sky', [8, 9, 15], [5, 9.5, .12, 73], [1.16, 1.11, 2.12]),
      dive: vertical('blazeDive', 'jab1', 'dive', [10, 10, 15], [6, 8, .12, -67], [1.06, -0.16, .61], { dive: 10, spikeFrames: 3, groundAngle: 33, rebound: 6.8 }),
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
      low: move('novaBreak', 'jab2', [10, 8, 15], [5, 6.4, .12, 34], [1.45, .88, 1.07], { stride: 1.75, duck: 0.11 }),
      air: move('novaAir', 'uppercut', [6, 7, 14], [5, 7.1, .13, 83], [1.24, 1.21, 1.56], { hop: 7.5, stride: 3.4 }),
      rise: vertical('novaRise', 'uppercut', 'rise', [10, 7, 15], [5, 18.06, .066, 90], [1.23, .85, 2.12], { stride: 0.91 }),
      sky: vertical('novaSky', 'uppercut', 'sky', [9, 10, 15], [5, 10, .13, 90], [.98, 1.27, 2.39]),
      dive: vertical('novaDive', 'kick', 'dive', [10, 10, 16], [5, 7.8, .13, -89], [.83, -.025, .44], { dive: 8, spikeFrames: 3, groundAngle: 82, rebound: 8.5 }),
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
      low: move('shadeBreak', 'jab2', [7, 7, 13], [4, 5.9, .11, 65], [1.21, .83, 1.14], { stride: 2.57, duck: 0.09 }),
      air: move('shadeAir', 'kick', [5, 5, 10], [5, 6.4, .11, -38], [1.26, .55, 1.07], { hop: 6, stride: 4, dive: 6 }),
      rise: vertical('shadeRise', 'uppercut', 'rise', [7, 5, 13], [4, 21.01, .061, 87], [1.17, .84, 1.88], { stride: 2.06 }),
      sky: vertical('shadeSky', 'uppercut', 'sky', [7, 8, 13], [4, 9.8, .11, 84], [.89, 1.19, 2.05]),
      dive: vertical('shadeDive', 'kick', 'dive', [7, 8, 15], [5, 7.6, .115, -87], [.74, -.025, .39], { dive: 13, spikeFrames: 2, groundAngle: 69, rebound: 3 }),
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
      low: move('titanBreak', 'jab1', [13, 9, 18], [7, 7.6, .145, 19], [1.68, .73, 1.04], { stride: 1.25, duck: 0.11 }),
      air: move('titanAir', 'kick', [8, 8, 17], [8, 7.5, .15, -64], [1.3, .44, 1.22], { hop: 5, stride: 2.5, dive: 8 }),
      rise: vertical('titanRise', 'uppercut', 'rise', [13, 7, 20], [8, 14.72, .083, 84], [1.55, .93, 2.37], { stride: 1.08 }),
      sky: vertical('titanSky', 'uppercut', 'sky', [11, 9, 18], [8, 8.2, .14, 80], [1.15, 1.42, 2.59]),
      dive: vertical('titanDive', 'kick', 'dive', [12, 11, 21], [9, 9.5, .16, -90], [1, -0.21, .52], { dive: 15, spikeFrames: 4, groundAngle: 63, rebound: 0 }),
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
      low: move('cometBreak', 'kick', [9, 8, 15], [5, 6.6, .115, 27], [1.37, .6, .95], { stride: 2.13, duck: 0.08 }),
      air: move('cometAir', 'jab1', [7, 7, 14], [6, 6.8, .125, -53], [1.37, .68, 1.18], { hop: 7, stride: 2.4, dive: 7 }),
      rise: vertical('cometRise', 'uppercut', 'rise', [9, 7, 15], [5, 18.35, .063, 85], [1.24, .78, 2.07], { stride: 2.67 }),
      sky: vertical('cometSky', 'uppercut', 'sky', [8, 9, 14], [5, 9.8, .12, 79], [1.09, 1.29, 2.29]),
      dive: vertical('cometDive', 'jab1', 'dive', [10, 10, 17], [7, 8.3, .132, -73], [.96, -0.37, .55], { dive: 14, spikeFrames: 3, groundAngle: 38, rebound: 4.5 }),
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
      low: move('rexBreak', 'jab1', [9, 8, 15], [5, 6.3, .115, 67], [1.32, 1.03, 1.1], { stride: 2.33, duck: 0.15 }),
      air: move('rexAir', 'jab1', [6, 7, 13], [6, 6.7, .13, 29], [1.4, 1, 1.17], { hop: 5.5, stride: 3.5 }),
      rise: vertical('rexRise', 'uppercut', 'rise', [10, 6, 16], [6, 16.67, .066, 85], [1.28, .88, 2.02], { stride: 2.03 }),
      sky: vertical('rexSky', 'uppercut', 'sky', [9, 9, 16], [6, 9, .127, 77], [1.04, 1.26, 2.16]),
      dive: vertical('rexDive', 'kick', 'dive', [10, 9, 17], [7, 8.4, .13, -71], [1.04, -0.17, .52], { dive: 10, spikeFrames: 3, groundAngle: 44, rebound: 4 }),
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
      low: move('frostBreak', 'slam', [11, 10, 18], [6, 7, .13, 30], [1.55, .58, 1.08], { stride: 2.18, duck: 0.17 }),
      air: move('frostAir', 'jab2', [7, 8, 16], [7, 7, .13, 54], [1.45, .84, 1.4], { hop: 5.5, stride: 3 }),
      rise: vertical('frostRise', 'uppercut', 'rise', [11, 8, 18], [6, 15.24, .072, 85], [1.45, .73, 2.19], { stride: 1.6 }),
      sky: vertical('frostSky', 'uppercut', 'sky', [10, 11, 16], [6, 8.4, .132, 87], [1.3, 1.19, 2.39]),
      dive: vertical('frostDive', 'slam', 'dive', [12, 11, 18], [8, 8.8, .142, -78], [1.22, -0.2, .69], { dive: 11, spikeFrames: 4, groundAngle: 59, rebound: 3.4 }),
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
