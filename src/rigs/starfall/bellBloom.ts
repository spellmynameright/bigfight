import * as THREE from 'three';
import { clamp } from '../../core/math';
import type { Palette } from '../../data/types';
import { gold, jade, joint, pearl, sides, type Frame, type Part, type Studio } from './studio';

const pine = 0x107669, mint = 0x99f384, berry = 0xaf215d, honey = 0xe38827;

function bell(a: Studio, mount: Part, size: number, color: number) {
  const cup = joint(mount, 'bell');
  cup.scale.setScalar(size);
  // The flared lip rolls back into the hollow interior, so a lifted bell shows its clapper.
  const profile = [[0, 0], [0.26, -0.06], [0.39, -0.26], [0.45, -0.65], [0.59, -0.85],
    [0.59, -0.94], [0.5, -0.94], [0.33, -0.62], [0.25, -0.23], [0, -0.15]] as const;
  a.mesh(cup, color, new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 24), [0, 0, 0]);
  a.ring(cup, gold, [0, -0.89, 0], 0.57, 0.075).rotation.x = Math.PI / 2;
  a.ring(cup, berry, [0, -0.31, 0], 0.38, 0.055).rotation.x = Math.PI / 2;
  a.star(cup, pearl, [0, -0.59, 0.46], 0.18);
  const clapper = joint(cup, 'clapper', 0, -0.37);
  a.oval(clapper, honey, [0, -0.43, 0], [0.075, 0.45, 0.075], true);
  a.oval(clapper, gold, [0, -0.71, 0], [0.22, 0.22, 0.22]);
  return { cup, clapper };
}

export function bellBloom(a: Studio, root: Part, { core, glow, accent }: Palette) {
  const stem = joint(root, 'stem');
  a.cord(stem, pine, [[0, 0.34, 0], [-0.17, 1.05, 0], [0.15, 1.91, 0], [0, 2.77, 0]], 0.31);
  a.cord(stem, jade, [[0.18, 0.36, 0.24], [-0.11, 1.02, 0.29], [0.26, 1.92, 0.28], [0, 2.47, 0.24]], 0.062, true);
  for (const s of sides) {
    for (const i of [0, 1]) {
      const foot = joint(root, 'root-leaf', 0.23 * s, 0.37, i ? 0.36 : -0.26);
      foot.rotation.y = s * (i ? -0.38 : 0.36);
      a.oval(foot, i ? jade : pine, [s * 0.49, 0, 0], [0.8, 0.34, 0.48]).rotation.z = -s * 0.17;
      a.cord(foot, mint, [[0, 0.31, 0.2], [s * 0.52, 0.24, 0.28], [s, 0.08, 0.26]], 0.047, true);
    }
    a.plate(stem, s > 0 ? jade : pine, [0, 0.74, -0.06],
      [[0, 0], [s * 0.65, 0.12], [s * 1.04, 0.73], [s * 0.32, 0.58]], 0.24, 0.08);
  }
  // The upper stem arches out from the planted stalk so the face clears
  // the Garden's lip even when it pitches down. Portraits stay upright.
  const bend = 2;
  const arch = a.cord(stem, pine, [[0.05, 2.47, 0], [0, 2.76, 0.24],
    [-0.1, 2.82, 0.99], [0, 3.08, bend + 0.24]], 0.31);
  arch.visible = false;
  arch.scale.setScalar(0); // Full-body portrait bounds include hidden meshes.
  const tip = joint(root, 'stem-tip');
  const crown = joint(tip, 'flower', 0, 3.12);
  function enterFight() {
    // Cancel the stance yaw on the bend so turning doesn't shift the head sideways.
    arch.visible = true;
    arch.scale.setScalar(1);
    arch.rotation.y = -root.rotation.y;
    tip.position.set(0, 0, bend).applyQuaternion(arch.quaternion);
  }
  const head = joint(crown, 'flower-face', 0, 0, 0.49);
  for (let i = 0; i < 9; i++) {
    const petal = joint(crown, 'petal');
    petal.rotation.z = i * Math.PI * 2 / 9;
    a.oval(petal, i % 2 ? berry : glow, [0, 0.87, 0], [0.58, 0.75, 0.39]);
    a.oval(petal, 0xff83a7, [0, 1.07, 0.23], [0.26, 0.42, 0.17], true);
  }
  a.oval(head, accent, [0, 0, 0], [1.13, 1, 0.54]);
  a.oval(head, core, [0, -0.02, 0.18], [1.02, 0.88, 0.51], true);
  a.star(head, gold, [0, 0.6, 0.59], 0.2);
  const eyes = sides.map(s => {
    a.oval(head, glow, [0.71 * s, -0.25, 0.54], [0.18, 0.095, 0.08], true);
    return a.eye(head, s, [0.44 * s, 0.09, 0.62], 0.37, jade);
  });
  const smile = joint(head, 'smile', 0, -0.35, 0.67);
  a.cord(smile, pearl, [[-0.36, 0.04, 0], [-0.08, -0.11, 0.06], [0.2, -0.07, 0.04], [0.34, 0.13, 0]], 0.048, true);
  const choir = [-1, 0, 1].map(i => {
    const x = i * 1.48, y = i ? 0.98 : 1.65;
    a.cord(crown, pine, [[0, 0, -0.36], [x * 0.84, y + 0.12, -0.35], [x, y, 0.03]], 0.11);
    const hook = joint(crown, 'bell-petal', x, y, i ? 0.4 : 0.63);
    a.oval(hook, jade, [0, 0.06, 0], [0.26, 0.15, 0.22]);
    return { i, hook, ...bell(a, hook, i ? 0.86 : 0.7, i ? gold : glow) };
  });

  const arms = sides.map(s => {
    const arm = joint(root, s === 1 ? 'lead-vine' : 'echo-vine', s * 0.22, 1.74, 0.09);
    const coil = joint(arm, 'coil');
    const points: [number, number, number][] = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30, angle = t * Math.PI * 6;
      points.push([s * t * 2, Math.sin(angle) * 0.27, (1 - Math.cos(angle)) * 0.19]);
    }
    a.cord(coil, jade, points, 0.105);
    const hand = joint(arm, 'conducting-bell');
    a.oval(hand, mint, [0, 0.03, 0], [0.34, 0.18, 0.28]);
    a.oval(hand, pine, [0.21 * s, 0.18, 0], [0.19, 0.42, 0.17]).rotation.z = -s * 0.8;
    return { arm, coil, hand, s, ...bell(a, hand, 0.86, glow) };
  });

  // The vine lashes along the full width of the locked high or low lane. Its local +X
  // runs from the boss's end of the strike to the edge of the deck in either facing.
  const lash = joint(root, 'vine-lash');
  lash.userData.lockedLane = true;
  const path: [number, number, number][] = [];
  for (let i = 0; i <= 32; i++) path.push([i / 2, 0.15 * Math.sin(i * Math.PI / 4), 0]);
  a.cord(lash, pine, path, 0.146);
  for (let i = 1; i < 16; i += 2) {
    const s = i % 4 === 1 ? 1 : -1;
    a.plate(lash, jade, [i, s * 0.13, 0.09], [[-0.38, 0], [0.44, s * 0.36], [0.16, 0]], 0.09, 0.028);
  }

  function animate(f: Frame) {
    const { time, hit, tired, down, wind, strike, anger } = f;
    const peal = f.beat?.attack.id === 'bellBloomPeal', vine = f.poseId === 'slash', chord = f.poseId === 'cast';
    const beat = Math.sin(time * 4.4);
    const ring = f.reduced ? 1 : Math.cos(f.progress * Math.PI);
    const fall = 0.48 * down + 0.16 * tired + 0.21 * strike + 0.28 * f.entrance;
    const lift = (peal ? 0.12 : vine ? -0.25 : -0.13) * wind;
    stem.scale.y = 1 - fall + lift;
    crown.position.set(0.14 * beat - 0.42 * hit + 0.26 * down, 3.12 + 0.09 * beat - 2.7 * fall + 2.6 * lift + 0.13 * f.bounce, 0);
    crown.rotation.z = 0.08 * beat + 0.36 * hit - 0.38 * down + (chord ? -0.23 : 0.14) * wind;
    crown.rotation.x = 0.32 * strike - 0.22 * wind + 0.36 * tired + 0.43 * down;
    smile.rotation.z = 0.3 * wind - 0.36 * hit;
    smile.scale.y = 1 + 0.4 * strike - 0.9 * Math.max(down, hit);
    for (const blink of eyes) blink(f);
    for (const { i, hook, cup, clapper } of choir) {
      const leading = peal || (vine ? i === 1 : chord ? i !== 0 : i === 0);
      hook.rotation.z = i * (0.69 + 0.31 * anger + (leading ? 0.78 * wind - 0.46 * strike : 0) - 0.54 * down);
      cup.rotation.x = -0.38 + 0.14 * beat - (leading ? 0.62 * wind - 0.54 * strike : 0);
      clapper.rotation.z = 0.28 * Math.sin(time * 4.4 + i) + (leading ? 0.54 * wind - 0.68 * strike * ring : 0);
    }
    const lane = vine && strike ? f.beat?.hits[0] : undefined;
    lash.visible = !!lane;
    // Cancel the stance turn. Knockback can move the root but cannot move the lane.
    const start = lane && f.beat ? (lane.x - f.bodyX) * f.beat.dir - lane.w / 2 : 0;
    lash.rotation.y = -root.rotation.y;
    lash.position.set(start * Math.cos(root.rotation.y), lane ? lane.y - f.bodyY : 1.7, start * Math.sin(root.rotation.y));
    lash.scale.x = lane ? lane.w / 16 : 0.001;
    const high = (f.beat?.hits[0]?.y ?? 0) - f.bodyY > 2;
    for (const { arm, coil, hand, s, cup, clapper } of arms) {
      const solo = s > 0;
      const conduct = solo || peal || chord;
      const extend = vine && solo ? strike : 0;
      const length = 1.92 + 0.21 * s * beat + (peal ? 0.84 : chord ? 0.68 : vine ? -0.16 : 0.04) * wind
        + (conduct ? 0.45 : -0.36) * strike - 0.47 * down;
      arm.position.y = 1.74 - 0.39 * down;
      const raise = vine ? (solo ? (high ? 0.54 : -0.24) : 0.84) : conduct ? (chord ? 0.31 : 0.66) : -0.21;
      const reach = length + 1.16 * extend;
      arm.rotation.z = extend ? Math.asin(clamp((lash.position.y - arm.position.y) / reach, -1, 1))
        : s * (0.18 + s * 0.11 * beat + raise * wind + (conduct ? -0.25 : 0.68) * strike
          + 0.31 * hit - 0.16 * down - 0.18 * tired);
      coil.scale.x = reach / 2;
      hand.position.x = s * coil.scale.x * 2;
      hand.rotation.z = -arm.rotation.z + s * (0.46 + 0.18 * beat + (conduct ? 1.36 : -0.24) * wind
        + (chord ? 1.01 : -0.44) * strike + 1.62 * extend);
      cup.rotation.x = -0.5 - 0.22 * s * beat;
      clapper.rotation.z = 0.38 * s * beat - 0.72 * strike * ring;
    }
  }
  return { head, animate, enterFight };
}
