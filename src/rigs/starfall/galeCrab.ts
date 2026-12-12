import { smoothstep } from '../../core/math';
import type { Palette } from '../../data/types';
import { gold, ink, joint, pearl, sides, type Frame, type Part, type Studio } from './studio';

const coral = 0xff7961, garnet = 0xf04464, tangerine = 0xffb451;

export function galeCrab(a: Studio, root: Part, { core, glow, accent }: Palette) {
  const body = joint(root, 'carapace', 0, 1.4);
  a.oval(body, garnet, [0, 0.22, -0.3], [1.52, 1.13, 0.91]);
  a.oval(body, coral, [0, 0, 0.16], [1.4, 0.84, 0.86]);
  a.oval(body, tangerine, [0, -0.2, 0.51], [1.13, 0.59, 0.58], true);
  const head = joint(body, 'crab-mask', 0, 0.15, 0.85);
  a.cord(head, ink, [[-0.51, -0.2, 0.21], [-0.12, -0.36, 0.27], [0.32, -0.26, 0.24], [0.49, -0.09, 0.2]], 0.06, true);
  a.plate(head, pearl, [0.3, -0.29, 0.29], [[-0.11, 0], [0.08, 0.07], [0.02, -0.12]], 0.05, 0.01, true);
  // A knotted headscarf, with the eyes peering over the fold.
  a.oval(head, accent, [0, 0.25, -0.22], [1.2, 0.25, 0.46]);
  a.oval(head, garnet, [-1.13, 0.29, -0.08], [0.23, 0.23, 0.22]);
  const scarf = joint(head, 'silk-ties', -1.2, 0.32, -0.18);
  a.plate(scarf, accent, [0, 0, 0], [[0.09, 0], [-0.41, 0.32], [-0.93, 0.34], [-0.62, 0.1], [-0.83, -0.09], [-0.42, -0.04]], 0.08);
  a.star(head, gold, [0, 0.24, 0.27], 0.21);
  const eyes = sides.map(s => {
    const stalk = joint(head, 'eyestalk', 0.48 * s, 0.32, 0);
    a.oval(stalk, coral, [0, 0.29, 0], [0.22, 0.47, 0.24]);
    a.oval(stalk, garnet, [0, 0.6, 0], [0.49, 0.54, 0.4]);
    return { stalk, s, blink: a.eye(stalk, s, [0, 0.63, 0.31], 0.48, glow) };
  });

  // Koinobori with a forked tail, a bamboo spine and a pair of streaming silk ribbons.
  const sail = joint(body, 'fish-kite', -0.26, 0.34, -0.75);
  a.cord(sail, gold, [[0, 0, 0], [0.07, 1.46, 0], [0.34, 2.47, 0]], 0.065);
  a.plate(sail, core, [0, 0, 0], [[-1.68, 1.95], [-0.88, 1.67], [0.4, 2.55], [1.56, 2.02],
    [1.09, 1.02], [-0.14, 0.77], [-0.92, 1.25], [-1.86, 0.73], [-1.47, 1.37]], 0.23);
  a.plate(sail, glow, [0, 0, 0.14], [[-0.96, 1.49], [0.42, 2.43], [1.44, 1.98], [1, 1.1], [-0.15, 0.88]], 0.05, 0.015, true);
  a.plate(sail, accent, [0, 0, 0.15], [[-1.5, 1.8], [-0.92, 1.47], [-1.63, 0.97], [-1.33, 1.36]], 0.04, 0.015, true);
  for (const x of [-0.27, 0.11]) {
    a.cord(sail, pearl, [[x, 1.14, 0.2], [x + 0.33, 1.68, 0.2], [x + 0.14, 1.97 + x * 0.55, 0.2]], 0.064, true);
  }
  a.oval(sail, pearl, [0.85, 1.88, 0.21], [0.35, 0.35, 0.08], true);
  a.oval(sail, ink, [0.9, 1.9, 0.27], [0.23, 0.24, 0.08], true);
  a.oval(sail, pearl, [0.95, 1.99, 0.34], [0.07, 0.07, 0.04], true);
  const tails = sides.map(s => {
    const silk = joint(sail, 'kite-streamer', -1.46, 1.4 + s * 0.22);
    a.cord(silk, s < 0 ? gold : glow, [[0, 0, 0], [-0.6, -0.17, 0], [-0.77, -0.58, 0.11], [-1, -0.76, 0.2]], 0.063);
    return { s, silk };
  });

  const legs = sides.flatMap(s => [0, 1, 2].map(i => {
    const leg = joint(root, 'walking-leg', s * (0.52 + 0.35 * i), 0.93, 0.52 - i * 0.53);
    a.cord(leg, garnet, [[0, 0, 0], [0.45 * s, -0.09, 0], [0.63 * s, -0.54, 0]], 0.17);
    a.oval(leg, coral, [0.41 * s, -0.14, 0], [0.28, 0.26, 0.28]);
    a.oval(leg, tangerine, [0.67 * s, -0.63, 0], [0.18, 0.32, 0.21]).rotation.z = s * 0.32;
    return { s, i, leg };
  }));
  const claws = sides.map(s => {
    const arm = joint(body, s > 0 ? 'great-claw' : 'back-claw', s, 0, 0.48);
    const palm = joint(arm, 'palm');
    const link = a.oval(arm, garnet, [0, 0, 0], [1, 0.24, 0.24]);
    const size = s > 0 ? 1 : 0.69;
    palm.scale.setScalar(size);
    a.oval(palm, coral, [0, 0, 0], [0.71, 0.7, 0.57]);
    a.oval(palm, tangerine, [0, -0.09, 0.24], [0.56, 0.51, 0.37], true);
    a.star(palm, pearl, [0, -0.02, 0.64], 0.25);
    const fingers = sides.map(d => {
      const finger = joint(palm, 'pincer', s * 0.24, d * 0.04);
      const blade: [number, number][] = [[-0.31, 0.06], [-0.26, 0.58], [0.27, 0.73], [0.78, 0.58],
        [1.09, 0.11], [0.69, 0.24], [0.47, 0.12], [0.28, 0.25]];
      a.plate(finger, d === 1 ? coral : garnet, [0, 0, 0], blade.map(([x, y]) => [s * x, d * y]), 0.52, 0.09);
      a.plate(finger, pearl, [0, 0, 0.35], [[s * 0.75, d * 0.53], [s, d * 0.18], [s * 0.61, d * 0.3]], 0.02, 0.02, true);
      return { d, finger };
    });
    return { s, arm, palm, link, fingers };
  });

  function animate(f: Frame) {
    const { time, hit, tired, down, anger, wind, strike } = f;
    const slam = f.poseId === 'slam', run = f.poseId === 'lunge', gust = f.poseId === 'cast';
    const pinch = f.poseId === 'slash';
    const breath = Math.sin(time * 3.2);
    const crouch = 0.36 * down + 0.22 * tired + 0.22 * wind + (run ? 0.33 : slam ? 0.24 : 0) * strike;
    body.position.y = 1.4 + 0.07 * breath - crouch + 0.11 * f.bounce;
    body.rotation.z = 0.23 * hit - 0.09 * tired + (slam ? 0.09 * wind - 0.11 * strike : 0);
    head.rotation.z = 0.05 * Math.sin(time * 2) + 0.22 * hit - 0.24 * down;
    scarf.rotation.z = 0.18 * breath + (run || gust ? 0.52 * strike : 0) - 0.32 * down;
    for (const { s, stalk, blink } of eyes) {
      blink(f);
      stalk.rotation.z = -s * (0.16 + 0.5 * down + 0.21 * hit - 0.14 * anger) - 0.13 * strike;
      stalk.scale.y = 1 - 0.5 * down - 0.17 * tired + 0.14 * wind;
    }
    sail.rotation.z = 0.18 + 0.06 * breath + 0.39 * hit + 0.4 * down + (gust ? 0.43 * wind - 0.32 * strike : (run ? 0.68 : pinch ? -0.47 : 0.21) * wind);
    sail.scale.set(1 + (gust ? 0.56 * strike - 0.47 * wind : 0.09 * anger),
      1 - 0.44 * down - 0.24 * tired + (gust ? 0.32 * strike : run ? -0.34 * strike : 0), 1);
    for (const { silk, s } of tails) silk.rotation.z = s * 0.17 + 0.16 * Math.sin(time * 5 + s) - (gust || run ? strike * 0.75 : 0);
    for (const { leg, i, s } of legs) {
      const step = run && strike ? Math.sin(f.age * 0.62 + i * 2.1 + s * 1.57) : 0;
      leg.rotation.z = step * 0.27 + f.air * s * 0.37;
      leg.position.y = 0.93 + Math.max(0, -s * step) * 0.32;
    }
    // Start the downswing four steps before contact. Both pincers close on the live beat.
    const release = f.beat && wind ? smoothstep(1 - (f.beat.warn - f.age) / 5) : 0;
    for (const { s, arm, palm, link, fingers } of claws) {
      const big = s > 0;
      const up = slam && big;
      const low = run || pinch;
      const swing = release * (run && !big ? 0.95 : 0.38);
      const cock = wind * (1 - swing), drive = strike + swing;
      const x = 0.78 + (up ? 0.6 : pinch ? 0.46 : run ? (big ? -0.45 : -0.15) : 0.24) * drive + (pinch ? 0.42 : -0.23) * cock;
      const y = 0.28 + s * 0.11 + 0.13 * Math.sin(time * 3 + s) + 0.33 * anger
        + (up ? 1.7 : gust || slam ? -0.32 : run ? (big ? -0.32 : 1.16) : 0.86) * cock
        + (up || low ? -0.89 : 0.85) * drive - 0.43 * tired - 0.69 * down + hit * 0.58;
      // Keep the articulated tips clear of the deck, even at the bottom of the skitter.
      const floor = (big ? 0.89 : 0.64) - body.position.y - (1 + x) * s * Math.sin(body.rotation.z);
      const height = Math.max(y, floor);
      arm.rotation.z = s * Math.atan2(height, x);
      const reach = Math.hypot(x, height);
      link.scale.x = reach * 0.57;
      link.position.x = s * reach / 2;
      palm.position.x = s * reach;
      palm.rotation.z = s * (0.42 + cock * 0.72 - (low || up ? 0.46 : 0) * drive - down * 0.42) - arm.rotation.z;
      for (const { d, finger } of fingers) {
        finger.rotation.z = s * d * (0.13 + 0.07 * breath + 0.45 * wind - 0.21 * strike - 0.14 * down);
      }
    }
  }
  return { head, animate };
}
