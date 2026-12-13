import { dragonFrame } from './kiteport';
import { poseFall, poseJump, poseLanding, poseRun, type Pose } from '../rigs/poses';

// Play the action on the score clock. Positions are percentages of the picture,
// measured at the actor's feet. A cut changes the lens without sliding the actor.
type Gesture = 'run' | 'leap' | 'fall' | 'land' | 'listen' | 'lift' | 'brace' | 'look' |
  'point' | 'spark' | 'wave' | 'gather' | 'release' | 'stomp' | 'reach' | 'bow' | 'salute' | 'guard' | 'scan' | 'draw' | 'fan' | 'watch' | 'coil' | 'fly' | 'bank';
type Key = [time: number, gesture: Gesture, x: number, feet: number, size: number, yaw: number, cut?: boolean];
type Track = { keys: Key[]; accent: number; color: string };

const tracks: Record<string, Track> = {
  shade: {
    accent: 6.66, color: '#ffb559',
    keys: [
      [0,'run',-9,75,.63,1.05], [.91,'leap',21,75,.63,1.05], [1.39,'fall',36,52,.58,1.05],
      [1.92,'land',49,75,.61,1.05], [2.19,'draw',49,75,.61,-.22], [2.56,'fan',49,75,.61,.04],
      [3.1,'look',49,75,.61,.53], [3.22,'scan',42,131,1.72,.28,true],
      [3.57,'scan',43,133,1.75,.23], [3.92,'draw',47,129,1.72,-.86],
      [4.13,'draw',47,129,1.72,-.89], [4.42,'fan',50,129,1.66,-.32],
      [4.66,'fan',50,130,1.68,-.37], [4.84,'coil',48,121,1.66,.52],
      [4.99,'fan',61,122,1.64,.78],
      [5,'scan',38,76,.91,.18,true], [5.27,'look',38,76,.91,.56],
      [5.61,'salute',38,76,.91,.57], [5.8,'salute',38,76,.91,.57],
      [6.09,'look',38,76,.91,.63], [6.28,'coil',38,76,.91,1.05],
      [6.3,'run',38,76,.91,1.05], [6.75,'leap',65,75,.77,1.16],
      [7.24,'fall',98,53,.5,1.1], [7.5,'fall',120,53,.42,1.1],
      [8.06,'fall',20,85,1.02,2.37,true], [8.37,'coil',22,95,1.02,2.1],
      [8.67,'watch',23,94,1.04,1.96], [9.19,'watch',23,94,1.05,1.89],
      [9.62,'scan',24,94,1.06,.19], [9.79,'draw',24,94,1.06,.02],
      [10,'leap',41,38,1.16,.89],
    ],
  },
  volt: {
    accent: 5, color: '#5eefff',
    keys: [
      [0,'fall',27,-16,.81,1], [.84,'fall',27,-16,.81,1], [1.39,'land',27,75,.81,1], [1.65,'run',27,75,.81,1.1],
      [2.13,'look',46,75,.81,1.1], [2.37,'gather',46,75,.85,.16], [2.5,'gather',49,116,1.68,-.26,true], [3.67,'look',49,117,1.7,-.43],
      [3.75,'gather',34,73.4,.79,-.82,true], [4.02,'gather',34,75,.89,-.27],
      [4.16,'coil',34,75,.93,.83], [4.53,'spark',34,75,.93,1.12], [5.48,'spark',34,75,.93,1.12], [5.89,'bow',34,75,.93,.7],
      [6.2,'look',34,75,.93,.82], [6.94,'bow',33,75,.93,.76], [7.76,'wave',32,75,.93,.41],
      [9.04,'wave',32,75,.93,.35], [9.75,'look',32,75,.93,.24],
    ],
  },
  kaze: {
    accent: 7.92, color: '#bdff71',
    keys: [
      [0,'watch',26,75,.81,.87], [.9,'look',26,75,.81,1.04], [1.66,'reach',26,75,.81,.89],
      [2.46,'coil',26,75,.81,1.05], [2.84,'run',26,75,.81,1.12], [4.1,'leap',38,75,.72,1.1],
      [4.57,'fall',46,56,.65,1.14], [4.99,'land',52,75,.63,1.03],
      [5.12,'run',52,75,.63,1.12], [5.89,'run',40,91,1.18,.83],
      [6.72,'run',16,75,.53,1.07], [7.4,'leap',33,75,.53,.98], [7.92,'reach',51,48,.49,1.12], [8.12,'fall',53,47,.5,1.09],
      [8.58,'land',58,75,.66,.94], [8.98,'look',58,75,.66,1.04], [9.52,'bow',58,75,.66,.8],
    ],
  },
  grim: {
    accent: 5, color: '#ffc471',
    keys: [
      [0,'run',0,75,.88,1.05], [1.12,'listen',31,75,.88,.95], [1.44,'listen',31,75,.88,.82],
      [2.07,'look',37,94,1.13,.32], [2.59,'listen',37,94,1.13,.39], [3.02,'brace',37,94,1.13,.28],
      [3.67,'brace',35,75,.87,.73], [3.75,'brace',35,75,.87,.73], [3.98,'coil',35,75,.87,.46], [4.07,'leap',35,75,.87,.46],
      [4.56,'stomp',38,57,.62,.02], [5,'land',39,75,.89,.44], [5.69,'brace',39,75,.89,.44],
      [6.41,'look',39,75,.89,1.16], [7.1,'point',39,75,.89,.72], [7.86,'bow',39,75,.89,.35],
      [8.66,'lift',39,75,.89,-.22], [9.45,'brace',39,75,.89,-.15],
    ],
  },
  ace: {
    accent: 5, color: '#ffda72',
    keys: [
      [0,'listen',27,87,1.12,-.52], [.83,'look',27,87,1.12,.72], [1.22,'look',27,87,1.12,.82],
      [1.92,'run',19,74,.73,1.09], [3,'brace',45,74,.73,1], [3.36,'lift',45,74,.73,.29],
      [3.73,'gather',45,74,.73,-1.22], [3.75,'gather',35,74,.73,.65,true],
      [4.43,'reach',35,74,.73,.44], [4.92,'release',37,74,.73,1.05], [5.32,'brace',37,74,.73,1.04],
      [6.61,'coil',38,74,.69,1.05], [7.36,'gather',38,74,.69,.54], [8.12,'look',31,77,.95,-.14],
      [8.72,'point',31,77,.95,-.41], [9.46,'bow',31,77,.95,-.29],
    ],
  },
  blaze: {
    accent: 5.02, color: '#ff773c',
    keys: [
      [0,'gather',39,99,1.36,.24], [1.27,'listen',41,101,1.39,.29], [2.03,'brace',28,75,.92,-1.6],
      [2.74,'gather',28,75,.92,-.08], [3.62,'look',40,75,.78,.89], [3.75,'look',35,75,.78,-.95,true], [4.27,'coil',28,75,.92,.56],
      [4.77,'leap',28,75,.92,.8], [5.1,'release',37,59,.68,1.09], [5.57,'land',43,75,.78,1.1],
      [6.13,'look',43,75,.78,1.39], [6.84,'run',43,75,.78,-1.85], [7.53,'land',24,75,.78,-1.89],
      [7.91,'look',24,75,.78,.58], [8.78,'lift',24,75,.78,-.1], [9.53,'bow',24,75,.78,-.26],
    ],
  },
  nova: {
    accent: 7.5, color: '#fff5af',
    keys: [
      [0,'look',28,75,.83,.57], [.83,'point',28,75,.83,.94], [1.6,'reach',28,75,.83,.49],
      [2.33,'coil',28,75,.83,.51], [2.63,'leap',28,75,.83,.92], [2.98,'fall',30,62,.77,.86],
      [3.35,'land',32,75,.83,.84], [3.71,'coil',40,75,.76,-1.21], [3.75,'coil',40,75,.76,-1.21], [4.02,'leap',38,75,.76,.85], [4.24,'fall',36,52,.62,.96],
      [4.78,'land',39,75,.76,1], [5.3,'coil',39,75,.76,.49], [5.87,'leap',39,75,.76,.68],
      [6.87,'reach',56,45,.46,6.87], [7.48,'lift',66,46,.41,7.25], [7.95,'fall',62,41,.44,5.04],
      [8.94,'land',32,75,.79,4.56], [9.44,'look',32,75,.79,6.84],
    ],
  },
  titan: {
    accent: 5.04, color: '#ff923e',
    keys: [
      [0,'release',34,76,.9,.86], [.97,'bow',34,76,.9,.86], [1.65,'brace',34,76,.9,.02],
      [2.51,'look',42,98,1.32,-.84], [2.92,'listen',42,98,1.32,.48],
      [3.68,'brace',34,76,.72,.96], [3.75,'brace',34,76,.72,.96], [3.97,'run',34,76,.72,1.13],
      [4.5,'coil',48,76,.72,.83], [5,'lift',48,76,.72,.64], [6.3,'brace',48,76,.72,.54],
      [6.74,'lift',48,76,.72,.43], [7.48,'reach',48,76,.72,.64], [8.47,'lift',48,76,.72,.37],
      [9.19,'bow',48,76,.72,.64], [9.64,'point',48,76,.72,-.26],
    ],
  },
  comet: {
    accent: 5, color: '#ffb353',
    keys: [
      [0,'bow',33,75,.88,.74], [1.03,'gather',33,75,.88,.17], [1.93,'look',33,75,.88,.85],
      [2.51,'point',33,75,.88,1.17], [3.15,'brace',42,98,1.32,.15], [3.87,'coil',42,99,1.34,-.23],
      [4.65,'coil',32,75,.76,.77], [5,'leap',32,75,.76,.77], [5.45,'fall',40,50,.56,1.03],
      [5.8,'land',46,58,.54,.73], [6.08,'brace',46,58,.54,.89], [6.8,'point',55,51,.48,.79],
      [7.83,'reach',68,37,.39,1.11], [8.42,'release',70,36,.37,1.08],
      [8.98,'salute',70,36,.37,.15], [9.38,'brace',71,37,.37,1.22], [10,'point',115,14,.22,1.14],
    ],
  },
  rex: {
    accent: 5, color: '#cdff6b',
    keys: [
      [0,'run',-6,75,.75,1.13], [1.34,'listen',28,75,.75,.69], [2.07,'look',28,75,.75,-1.78],
      [2.71,'listen',28,75,.75,.78], [3.3,'bow',28,75,.75,.51], [3.72,'brace',41,75,.75,-1.2], [3.75,'brace',34,75,.75,.84,true], [4.28,'coil',28,75,.75,.91],
      [4.55,'leap',28,75,.75,1.08], [4.83,'fall',41,65,.73,1.13], [5,'bow',51,75,.75,1.1],
      [5.54,'brace',46,75,.75,.59], [6.46,'listen',46,75,.75,.92], [7.41,'stomp',46,75,.75,.12],
      [8.28,'look',32,99,1.48,.74], [8.84,'gather',32,99,1.48,-.15], [9.53,'bow',32,99,1.48,.41],
    ],
  },
  frost: {
    accent: 5, color: '#b1faff',
    keys: [
      [0,'run',-6,75,.75,1.05], [1.41,'land',33,75,.75,1.09], [1.88,'look',33,75,.75,1.24],
      [2.59,'gather',40,96,1.32,.11], [3.01,'lift',41,98,1.35,-.27],
      [3.69,'coil',32,75,.84,.69], [3.75,'coil',32,75,.84,.69],
      [4.91,'release',32,75,.84,1.07], [5.57,'bow',32,75,.84,1.09], [6.18,'look',32,75,.84,.91],
      [6.88,'run',32,75,.84,1.12], [7.88,'land',39,75,.69,.85], [8.34,'reach',39,75,.69,.37],
      [9.33,'gather',39,75,.69,-.17],
    ],
  },
  zapDrone: {
    accent: 5.7, color: '#8bfdff',
    keys: [
      [0,'fly',-9,45,.42,1], [1.38,'bank',32,35,.65,.86], [2.14,'fly',36,61,.65,.57],
      [2.92,'bank',26,56,.7,-.65], [3.32,'fly',31,36,.7,.81], [4.1,'bank',42,47,.58,1.15],
      [4.48,'fly',18,50,.51,.87], [5.08,'fly',31,56,.46,1], [5.74,'bank',58,37,.37,1.08],
      [6.4,'fly',62,56,.35,.77], [7.13,'bank',48,58,.54,-1.32], [7.84,'fly',35,43,.67,-1.76],
      [8.38,'bank',33,48,.71,-.48], [9.13,'fly',35,46,.73,5.89], [9.84,'fly',35,46,.85,5.97],
    ],
  },
  ghostBuddy: {
    accent: 4.41, color: '#ffc6ff',
    keys: [
      [0,'fly',32,97,.52,2.44], [1.41,'bank',32,44,.71,-.07], [2.1,'fly',31,52,.6,.42],
      [2.91,'bank',31,55,.58,.83], [3.41,'fly',37,44,.89,-.31], [4.17,'bank',30,56,.56,.81],
      [4.45,'fly',30,37,.86,.97], [5,'bank',26,48,.7,.77], [5.83,'fly',38,58,.52,1.19],
      [6.66,'bank',56,34,.39,3.78], [7.52,'fly',34,47,.62,4.65], [8.13,'bank',25,56,.7,6.51],
      [8.75,'fly',30,39,.77,6.29], [9.4,'bank',33,47,.7,6.67],
    ],
  },
};

// The relics come out of their story object, turn into the light and cut to
// their fighter. Keep the spin axis and travel different for each discovery.
const discoveries: Record<string, [x: number, y: number, roll: number, turns: number]> = {
  rustyPistol: [69,60,-.85,1], practiceSword: [69,52,1.3,-1],
  laserRifle: [53,32,.23,1], rocketLauncher: [82,10,-1.1,-1],
  energyKatana: [69,39,.84,1], thunderHammer: [65,54,-.86,-1],
  stickyBomb: [67,34,.92,-2], mineLayer: [70,63,-.58,1],
  lightningStaff: [70,24,.98,1], freezeWand: [74,29,.81,-1],
  fireWave: [67,62,-.41,-1], blackHoleOrb: [69,41,1.33,2],
  magmaCannon: [66,31,-1.23,-1], frostSaber: [62,55,.5,1],
};

const unit = (n: number) => Math.max(0, Math.min(1, n));
const ease = (p: number) => p * p * (3 - 2 * p);
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

function relic(id: string, t: number) {
  const [x,y,roll,turns] = discoveries[id]!;
  const rise = ease(unit((t - 1.48) / 2.02));
  const snap = ease(unit((t - 4.45) / .55));
  const spin = ease(unit((t - 5) / 1.47));
  const close = ease(unit((t - 7.6) / 1.7));
  return {
    x: mix(x, 29, rise) + 7 * snap - 6 * spin + 19 * close,
    y: mix(y, 46, rise) - 12 * Math.sin(rise * Math.PI) + close,
    size: .14 + .53 * rise - .24 * snap + .31 * spin + .085 * close,
    yaw: turns * Math.PI * (rise * 1.99 + 2 * spin) + .58 - rise * .91 + .73 * close,
    tilt: roll * (1 - rise + snap - spin) + .16 * (rise - 2 * spin) + .24 * close,
    alpha: unit((t - 1.48) / .37), cutIn: close, accent: 5, color: 'var(--light)',
  };
}

function segment(keys: Key[], t: number) {
  let i = 0;
  while (i + 1 < keys.length && t >= keys[i + 1]![0]) i++;
  const a = keys[i]!;
  const b = keys[i + 1] ?? a;
  const p = a === b || b[6] ? 0 : unit((t - a[0]) / (b[0] - a[0]));
  return { a, b, p };
}

export function storyFrame(id: string, t: number) {
  if (id === 'miniDragon') return dragonFrame(t);
  const track = tracks[id];
  if (!track) return relic(id, t);
  const { a, b, p } = segment(track.keys, t);
  const flight = a[1] === 'leap' || a[1] === 'fall';
  const travel = flight || a[1] === 'run' ? p : ease(p);
  const height = a[1] === 'leap' ? 1 - (1 - p) ** 2 : (a[1] === 'fall' || a[1] === 'stomp' && b[1] === 'land') ? p * p : travel;
  const size = mix(a[4], b[4], travel);
  const close = ease(unit((size - 1.48) / .16));
  const buddy = a[1] === 'bank' || a[1] === 'fly';
  return {
    x: mix(a[2], b[2], travel),
    y: mix(a[3], b[3], height) - (buddy ? 0 : 32 * size) + (id === 'shade' ? 0 : 17 * close),
    size, yaw: mix(a[5], b[5], ease(p)),
    tilt: buddy ? (b[2] - a[2]) * .015 * Math.sin(p * Math.PI) : 0,
    alpha: id === 'shade' ? unit((7.18 - t) / .28) + ease(unit((t - 8.06) / .21)) * unit((10 - t) / .12) : 1,
    cutIn: close, accent: track.accent, color: track.color,
  };
}

// Hands, gaze and weight have separate keys. Use local joint angles for acting
// and hand off to the live locomotion rig during a run, jump or landing.
type Acting = [lean: number, look: number, turn: number, left: number, right: number,
  elbowL: number, elbowR: number, spread: number, knees: number, step?: number];
const acting = {
  scan: [.03,.04,.18, -.39,.22,.47,.61,.48,.18],
  draw: [-.19,.15,-.17, -.56,.31,.75,.76,.71,.54],
  fan: [-.08,.12,-.1, -.21,.27,.19,.58,1.15,.37],
  watch: [-.04,.04,-.32, -.21,.2,.23,.34,.31,.21],
  listen: [-.19,-.12,.31, .22,1.41,.34,1.54,.58,.32],
  lift: [.09,.26,0, 1.95,2.08,.21,.17,-.36,.07],
  brace: [.22,-.4,-.27, .81,1.05,1.23,1.04,.59,.46],
  look: [.08,.24,.24, -.29,.21,.23,.4,.24,.12],
  spark: [-.23,.14,-.21, 1.97,-.35,-.72,.64,.19,.33],
  wave: [.06,.15,.28, -.21,.31,.52,.11,.43,.19],
  point: [.06,.19,.18, -.62,1.71,.75,.08,.33,.23],
  gather: [-.26,-.28,-.17, .61,.61,1.42,1.42,-.23,.54],
  release: [-.39,.31,.17, 1.72,1.88,.1,.09,.13,.39],
  stomp: [-.14,.1,.22, 2.27,-.74,.55,.47,.57,.19,1.45],
  reach: [-.16,.35,.15, -.32,2.36,.42,.1,.34,.22],
  bow: [-.35,-.13,.12, .62,.54,.3,.23,.18,.38],
  guard: [-.22,.19,-.28, 1.07,-.89,1.48,.95,.57,.47],
  salute: [-.48,-.14,.06, .48,-.36,1.65,.51,.29,.21],
  coil: [-.38,.24,-.35, -.51,-.72,.74,.61,.37,.89],
} satisfies Partial<Record<Gesture, Acting>>;

export type ActingGesture = keyof typeof acting;

export function storyPose(id: string, t: number): Pose {
  const { a, b, p } = segment(tracks[id]!.keys, t);
  const elapsed = t - a[0];
  if (id === 'volt' && a[1] === 'run') {
    // Two short powered steps, with the trailing knee folding under the heavy boot.
    const stride = Math.sin(2 * Math.PI * p);
    const lift = Math.cos(2 * Math.PI * p);
    return {
      dance: true, torso: { z: -.36, y: .16 * stride }, head: { z: .29, y: -.16 * stride },
      armL: { z: -.22 - .79 * stride, x: -.45 }, foreArmL: { z: .88 - .3 * stride },
      armR: { z: -.22 + .79 * stride, x: .45 }, foreArmR: { z: .88 + .3 * stride },
      legL: { z: .31 + .77 * stride }, shinL: { z: -.46 - .45 * lift },
      legR: { z: .31 - .77 * stride }, shinR: { z: -.46 + .45 * lift },
    };
  }
  // Shade normally levitates. Here the planted stride has to carry the
  // distance across the bridge, then load the last leg for the escape.
  if (id === 'shade' && a[1] === 'run') {
    const stride = Math.sin(2 * Math.PI * (elapsed / (t < 5 ? .5 : .39) - .14));
    return {
      dance: true, torso: { z: -.56, y: .21 * stride }, head: { z: .45, y: -.21 * stride },
      armL: { z: -.26 - 1.17 * stride, x: -.36 }, foreArmL: { z: .64 - .38 * stride },
      armR: { z: -.26 + 1.17 * stride, x: .36 }, foreArmR: { z: .64 + .38 * stride },
      legL: { z: .29 + stride * 1.02 }, shinL: { z: -.72 - .37 * stride },
      legR: { z: .29 - stride * 1.02 }, shinR: { z: -.72 + .37 * stride },
    };
  }
  if (id === 'shade' && a[1] === 'leap' && t > 5) {
    return {
      dance: true, torso: { z: -.76 }, head: { z: .73 },
      armL: { z: -1.05, x: -.23 }, armR: { z: 1.04, x: .72 },
      legL: { z: 1.64 }, shinL: { z: -1.82 }, legR: { z: -.63 }, shinR: { z: -.68 },
    };
  }
  if (a[1] === 'run') return poseRun(elapsed, 1.12);
  if (a[1] === 'leap') return poseJump(elapsed);
  if (a[1] === 'fall') return poseFall(elapsed);
  if (a[1] === 'land') return poseLanding(elapsed);
  return gesturePose(a[1] as ActingGesture, b[1], p, t);
}

export function gesturePose(from: ActingGesture, to: Gesture, p: number, t: number) {
  const start: Acting = acting[from];
  const target: Acting = acting[to as ActingGesture] ?? start;
  const v = (i: number, delay = 0) => mix(start[i] ?? 0, target[i] ?? 0, ease(unit((p - delay) / (1 - delay))));
  const step = v(9);
  const wave = from === 'wave' ? (to === 'wave' ? 1 : 1 - ease(p)) : to === 'wave' ? ease(p) : 0;
  return {
    dance: true, torso: { z: v(0), y: -.28 * v(2) }, head: { z: v(1), y: v(2) },
    armL: { z: v(3,.08), x: -v(7) },
    armR: { z: v(4,.04), x: v(7) + .88 * wave },
    foreArmL: { z: v(5,.17) }, foreArmR: { z: v(6,.13), x: wave * (.94 + .27 * Math.sin((t - 7.76) * 9)) },
    legL: { z: v(8) + step }, legR: { z: v(8) * .8 },
    shinL: { z: -1.61 * v(8) - .61 * step }, shinR: { z: -1.51 * v(8) },
  } satisfies Pose;
}
