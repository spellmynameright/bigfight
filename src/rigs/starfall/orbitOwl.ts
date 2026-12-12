import type { Palette } from '../../data/types';
import { gold, jade, joint, pearl, rose, sides, type Frame, type Part, type Studio } from './studio';

const dusk = 0x6951c6, violet = 0xa381ff, cloud = 0xbacfff, amber = 0xf79532;

export function orbitOwl(a: Studio, root: Part, { core, glow, accent }: Palette) {
  const body = joint(root, 'mantle', 0, 2.16);
  a.oval(body, core, [0, -0.1, 0], [1.31, 1.83, 0.95]);
  a.oval(body, cloud, [0, -0.35, 0.39], [0.96, 1.35, 0.72], true);
  const head = joint(body, 'owl-mask', 0, 1.32, 0.21);
  a.oval(head, dusk, [0, 0, 0], [1.49, 1.23, 1.02]);
  const disk = joint(head, 'beak', 0, -0.35, 1.09);
  a.plate(disk, amber, [0, -0.13, 0], [[-0.23, 0.03], [0, -0.38], [0.23, 0.03]], 0.14, 0.04);
  a.plate(head, gold, [0, -0.26, 1.23], [[-0.28, 0], [0, -0.39], [0.28, 0], [0, 0.18]], 0.18);
  a.star(head, gold, [0, 0.78, 0.82], 0.27);
  const eyes = sides.map(s => {
    const horn = joint(head, 'ear-tuft', s * 0.86, 0.56, -0.02);
    a.plate(horn, core, [0, 0, 0], [[-s * 0.51, 0.24], [s * 0.29, 0.66], [s * 0.82, 1.11],
      [s * 0.63, 0.41], [s * 0.82, 0.51], [s * 0.42, -0.42], [-s * 0.12, -0.41]], 0.55, 0.07);
    a.plate(horn, glow, [0, 0, 0.35], [[-s * 0.26, 0.19], [s * 0.64, 0.84], [s * 0.31, -0.11]], 0.04, 0.02, true);
    a.oval(head, pearl, [s * 0.62, -0.05, 0.49], [0.8, 0.93, 0.52]).rotation.z = -s * 0.32;
    a.oval(head, core, [s * 0.63, 0.03, 0.84], [0.67, 0.73, 0.34], true);
    a.ring(head, gold, [s * 0.62, 0.01, 1.04], 0.56, 0.048);
    for (const n of [0, 1]) {
      a.plate(head, n ? glow : violet, [s * 0.93, -0.51 - 0.22 * n, 0.63],
        [[-0.42 * s, 0], [s * 0.57, 0.21], [s * 0.31, -0.15], [-0.06 * s, -0.28]], 0.09, 0.03);
    }
    return { s, horn, blink: a.eye(head, s, [s * 0.61, 0.03, 1.15], 0.55, accent) };
  });

  const dial = joint(body, 'astrolabe', 0, -0.61, 1.08);
  a.oval(dial, core, [0, 0, 0], [0.71, 0.71, 0.17]);
  const spokes = joint(dial, 'outer-orbit');
  a.ring(spokes, gold, [0, 0, 0.09], 0.68, 0.065);
  const inner = joint(dial, 'inner-orbit', 0, 0, 0.17);
  a.ring(inner, glow, [0, 0, 0], 0.43, 0.052);
  for (let i = 0; i < 8; i++) {
    const tick = joint(spokes, 'north-point');
    tick.rotation.z = i * Math.PI / 4;
    a.plate(tick, i % 2 ? glow : gold, [0, 0.58, 0.19],
      [[0, i % 2 ? 0.13 : 0.29], [-0.09, 0.03], [0, -0.16], [0.09, 0.03]], 0.04, 0.015, true);
  }
  a.oval(inner, rose, [0.43, 0, 0.04], [0.13, 0.13, 0.12], true);
  a.star(inner, pearl, [0, 0, 0.11], 0.32);

  const wings = sides.map(s => {
    const wing = joint(body, s > 0 ? 'wing-right' : 'wing-left', s * 0.91, 0.26, -0.22);
    const fan = joint(wing, 'fan', s * 0.66, 0.06);
    a.oval(wing, dusk, [s * 0.53, 0, 0], [0.87, 0.64, 0.58]);
    const feathers = [0, 1, 2, 3].map(i => {
      const quill = joint(fan, 'primary', 0, 0, -0.12 * i);
      const length = 2.29 - i * 0.2;
      const line: [number, number][] = [[-0.26, 0.32], [0.71, 0.46], [length * 0.79, 0.43], [length, 0.57],
        [length - 0.18, 0.18], [length * 0.64, -0.19], [0.44, -0.36], [-0.18, -0.23]];
      a.plate(quill, i % 2 ? violet : dusk, [0, 0, 0], line.map(([x, y]) => [x * s, y]), 0.22, 0.08);
      a.plate(quill, i % 2 ? jade : glow, [0, 0, 0.2],
        [[s * length * 0.54, 0.05], [s * (length - 0.09), 0.47], [s * (length - 0.26), 0.15], [s * length * 0.65, -0.13]], 0.02, 0.012, true);
      return { i, quill };
    });
    a.oval(fan, core, [s * 0.4, 0.03, 0.16], [1.08, 0.61, 0.34]);
    const line: [number, number, number][] = [[-s * 0.32, 0.17, 0.55], [s * 0.16, -0.18, 0.56],
      [s * 0.62, 0.18, 0.55], [s * 1.12, -0.04, 0.51]];
    a.cord(fan, glow, line, 0.045, true);
    for (const [i, p] of line.entries()) a.star(fan, i === 2 ? gold : pearl, p, i === 2 ? 0.25 : 0.135);
    const foot = joint(root, 'talons', s * 0.67, 0.46, 0.18);
    a.oval(foot, dusk, [0, 0.18, -0.08], [0.42, 0.47, 0.52]);
    for (const i of [-1, 0, 1]) {
      a.oval(foot, amber, [0.23 * i, -0.09, 0.26], [0.19, 0.27, 0.38]);
      a.plate(foot, gold, [0.23 * i, -0.24, 0.52], [[-0.12, 0.09], [0, -0.19], [0.12, 0.09], [0, 0.2]], 0.16);
    }
    return { s, wing, fan, feathers, foot };
  });

  function animate(f: Frame) {
    const { time, hit, down, wind, strike, progress, tired, anger } = f;
    const dive = f.poseId === 'swoop', sweep = f.poseId === 'slash', eclipse = f.poseId === 'cast';
    const impact = f.beat?.diveSteps;
    const land = dive && strike && (impact ? f.age >= impact - 1 : progress > 0.75) ? 1 : 0;
    const plunge = dive ? strike - land : 0;
    const high = sweep && (f.beat?.hits[0]?.y ?? 0) > (f.beat?.launch?.y ?? 0);
    const beat = Math.sin(time * 3.6);
    const fold = 0.44 * down + 0.24 * tired + 0.31 * land;
    body.scale.y = 1 - 0.24 * down - 0.12 * land;
    body.position.y = 2.16 + 0.09 * beat + 0.21 * hit - fold + 0.15 * f.bounce + 0.16 * plunge;
    body.rotation.z = 0.23 * hit - 0.19 * down + (sweep ? 0.06 : 0) * wind;
    head.rotation.z = -0.48 * down + 0.16 * hit + 0.11 * Math.sin(time * 1.6) + (eclipse ? -0.35 : 0.23) * wind;
    head.rotation.x = 0.32 * tired + 0.24 * down + 0.19 * plunge - 0.14 * wind;
    disk.position.y = -0.35 - 0.2 * (hit + strike);
    for (const { s, horn, blink } of eyes) {
      blink(f);
      horn.rotation.z = s * (0.33 * anger + 0.26 * wind - 0.66 * down - 0.24 * tired);
    }
    dial.scale.setScalar(1 + (eclipse ? 0.48 * wind + 0.73 * strike : 0.12 * anger) - 0.25 * down);
    spokes.rotation.z = time * 0.95 + (eclipse && !f.reduced ? Math.PI * (wind + strike * (1 + progress)) : 0);
    inner.rotation.z = -spokes.rotation.z * 1.72;
    for (const { s, wing, fan, feathers, foot } of wings) {
      const opening = dive ? 0.48 : sweep ? (high ? -0.57 : 0.12) : eclipse ? 0.78 : s * 0.46;
      const sweepAngle = high ? 0.08 + 0.33 * progress : -1.08 + 0.57 * progress;
      const attack = sweep ? sweepAngle : eclipse ? -0.22 : 0.3 - s * 0.37 + 0.22 * progress;
      const angle = -0.84 + 0.11 * beat + 0.27 * anger + 0.41 * hit - 0.15 * tired + 0.6 * down + 1.47 * f.entrance;
      wing.rotation.z = s * (strike ? (dive ? (land ? -0.52 : 0.73) : attack) : angle + (opening - angle) * wind);
      wing.scale.x = 0.9 + 0.13 * wind + (sweep ? 0.39 : 0.16) * strike - 0.3 * land - 0.22 * down;
      fan.rotation.z = s * (0.14 + 0.09 * beat + 0.36 * plunge - 0.32 * land - (sweep && !high ? 0.26 * strike : 0));
      for (const { i, quill } of feathers) {
        quill.rotation.z = -s * i * (0.26 + 0.1 * wind + 0.07 * strike - 0.2 * plunge - 0.15 * down);
      }
      foot.position.y = 0.48 + 0.19 * plunge + 0.36 * (f.air + (dive ? wind : 0)) + 0.05 * down;
      foot.rotation.z = -s * (0.34 * plunge + 0.58 * down);
      foot.scale.setScalar(1 + 0.27 * plunge);
    }
  }
  return { head, animate };
}
