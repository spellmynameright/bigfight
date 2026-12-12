import { Group } from 'three';
import { irises, strip } from './tailoring';
import { Sculpt, ink, cream, gold, ice, mirror, sides } from './sculpt';

function bones(m: Sculpt, rank: 'crew' | 'captain' | 'king') {
  const h = m.joint('head-0'),
    b = m.joint('body');
  const crimson = 0xbe2846,
    ocean = 0x164964,
    wine = 0x562753;
  const cloth = rank === 'king' ? wine : rank === 'captain' ? ocean : 0x256d97;
  m.resize(h, 1.08);
  // A recessed grin keeps the individual teeth visible against pale bone.
  m.oval(h, 0x3d2c44, [0, -0.31, 0.442], [0.412, 0.093, 0.064], true);
  for (let i = -2; i <= 2; i++)
    m.oval(
      h,
      (rank === 'captain' ? i === -1 : i === 1) ? gold : cream,
      [i * 0.136, -0.327, 0.501 - 0.008 * Math.abs(i)],
      [0.061, 0.081, 0.034],
      true,
    );
  for (const s of sides) {
    const side = s < 0 ? 'L' : 'R',
      elbow = m.joint('elbow' + side),
      upper = m.joint('arm' + side + '-0');
    const socket = m.joint('eye-' + (s < 0 ? '0' : '1'));
    if (rank !== 'captain' || s > 0) {
      m.oval(socket, rank === 'crew' ? 0x19619c : 0xb74519, [-s * 0.019, 0.008, 0.073], [0.072, 0.106, 0.021], true);
      m.oval(socket, rank === 'crew' ? ice : gold, [-s * 0.023, 0.008, 0.092], [0.048, 0.078, 0.013], true);
      m.oval(socket, cream, [-s * 0.022 - 0.016, 0.046, 0.108], [0.019, 0.025, 0.006], true);
    }
    const wrist = m.joint('wrist' + side);
    wrist.remove(...wrist.children.filter((n) => n.position.y < 0));
    m.oval(wrist, cream, [-s * 0.05, -0.09, 0.067], [0.202, 0.146, 0.161]);
    m.oval(wrist, cream, [-s * 0.179, -0.075, 0.166], [0.083, 0.099, 0.088]);
    for (let i = -1; i <= 1; i++) m.oval(wrist, cream, [-s * 0.05 + i * 0.111, -0.15, 0.189], [0.067, 0.098, 0.086]);
    m.sweep(
      wrist,
      cloth,
      [
        [0, -0.063, 0, 0.179, 0.172],
        [0, 0.047, 0, 0.201, 0.198],
        [0, 0.118, 0, 0.166, 0.167],
      ],
      false,
      18,
    );
    m.rim(wrist, rank === 'crew' ? ice : gold, [0, 0.045, 0], 0.198, 0.016).rotation.x = Math.PI / 2;
    m.readyPose((t) => {
      upper.rotation.z += s * (rank === 'king' ? 0.15 : 0.086);
      upper.rotation.x += s < 0 ? -0.25 : 0.124;
      elbow.rotation.x -= (s < 0 ? 0.56 : 0.32) + 0.06 * Math.sin(t * 3 + s);
      h.rotation.z += s < 0 ? (rank === 'king' ? -0.045 : 0.053) : 0;
    });
  }
  // Chipped brow, cheekbones and a grin with a single gold tooth.
  m.piping(
    h,
    0x765445,
    [
      [0.142, 0.494, 0.172],
      [0.16, 0.409, 0.373],
      [0.076, 0.37, 0.395],
      [0.113, 0.283, 0.394],
    ],
    0.016,
  );
  for (const s of sides) {
    m.plate(
      h,
      cream,
      [s * 0.43, -0.252, 0.346],
      mirror(
        [
          [-0.09, 0.033],
          [0.026, 0.129],
          [0.124, 0.101],
          [0.084, -0.04],
          [-0.066, -0.1],
        ],
        s,
      ),
      0.114,
      0.025,
    );
    const foot = m.joint('ankle' + (s < 0 ? 'L' : 'R'));
    foot.clear();
    m.sweep(foot, rank === 'crew' ? cream : cloth, [
      [0, -0.126, 0.11, 0.199, 0.287],
      [0, -0.027, 0.137, 0.239, 0.333],
      [0, 0.066, 0.036, 0.206, 0.238],
      [0, 0.164, 0, 0.156, 0.177],
    ]);
    if (rank === 'crew') {
      for (let i = -1; i <= 1; i++) m.oval(foot, cream, [i * 0.124, -0.046, 0.384 - Math.abs(i) * 0.037], [0.076, 0.081, 0.117]);
    } else {
      m.rim(foot, gold, [0, 0.087, 0.022], 0.192, 0.024).rotation.x = Math.PI / 2;
      m.oval(foot, cloth, [0, -0.053, 0.202], [0.236, 0.153, 0.282]);
      m.sweep(
        foot,
        ink,
        [
          [0, -0.184, 0.093, 0.223, 0.357],
          [0, -0.134, 0.093, 0.246, 0.386],
          [0, -0.098, 0.093, 0.246, 0.386],
        ],
        false,
        20,
      );
      m.star(foot, gold, [0, -0.012, 0.48], 0.062);
    }
    const shoulder = m.joint('arm' + (s < 0 ? 'L' : 'R') + '-0');
    if (rank !== 'crew') {
      m.oval(shoulder, cloth, [s * 0.084, 0.008, 0.036], [0.364, 0.232, 0.344]);
      m.rim(shoulder, gold, [s * 0.084, -0.062, 0.036], 0.335, 0.024).rotation.x = Math.PI / 2;
      for (let i = 0; i < 3; i++)
        m.sweep(
          shoulder,
          gold,
          [
            [s * (0.119 + i * 0.092), -0.051, 0.36 - i * 0.051, 0.033, 0.033],
            [s * (0.146 + i * 0.099), -0.24 + i * 0.022, 0.363 - i * 0.05, 0.017, 0.024],
          ],
          true,
        );
    }
  }
  m.sweep(b, cloth, [
    [0, 0.812, 0, 0.385, 0.242],
    [0, 0.913, 0, 0.442, 0.291],
    [0, 1.008, 0, 0.404, 0.282],
  ]);
  m.oval(b, gold, [0, 0.913, 0.291], [0.122, 0.096, 0.044]);
  if (rank === 'crew') {
    m.sweep(b, cloth, [
      [0, 1.493, 0.13, 0.238, 0.242],
      [0, 1.605, 0.013, 0.491, 0.353],
      [0, 1.742, 0, 0.373, 0.237],
    ]);
    m.sweep(b, cloth, [
      [-0.328, 1.624, -0.093, 0.105, 0.065],
      [-0.594, 1.565, -0.198, 0.124, 0.093],
      [-0.937, 1.784, -0.338, 0.006, 0.007],
    ]);
    m.plate(
      b,
      cloth,
      [0, 1.511, 0.34],
      [
        [-0.224, 0.122],
        [0.21, 0.111],
        [0.06, -0.206],
      ],
      0.071,
    );
    m.star(b, ice, [0, 1.52, 0.388], 0.098);
    return;
  }
  const cape = m.joint('tail-0');
  m.plate(
    cape,
    cloth,
    [0, -0.576, -0.494],
    [
      [-0.365, 0.344],
      [0, 0.494],
      [0.365, 0.344],
      [0.315, -0.178],
      [0, -0.434],
      [-0.315, -0.178],
    ],
    0.098,
    0.032,
  );
  m.piping(
    cape,
    gold,
    [
      [-0.346, -0.248, -0.577],
      [0, -0.134, -0.577],
      [0.346, -0.248, -0.577],
    ],
    0.031,
  );
  m.star(cape, gold, [0, -0.534, -0.566], 0.227, rank === 'king' ? 4 : 5);
  for (const s of sides) {
    m.sweep(cape, cloth, [
      [s * 0.272, 0, 0.004, 0.203, 0.159],
      [s * 0.536, -0.394, -0.255, 0.245, 0.174],
      [s * 0.765, -0.959, -0.412, 0.225, 0.115],
      [s * 0.986, -1.28, -0.568, 0.019, 0.021],
    ]);
    m.piping(
      b,
      gold,
      [
        [s * 0.58, 1.699, 0.326],
        [s * 0.292, 1.486, 0.397],
        [0, 1.42, 0.425],
      ],
      0.03,
    );
  }
  m.oval(b, gold, [0, 1.423, 0.432], [0.163, 0.174, 0.062]);
  m.oval(b, crimson, [0, 1.423, 0.48], [0.117, 0.13, 0.052], true);
  if (rank === 'captain') {
    m.plate(
      h,
      ocean,
      [0, 0.682, 0.353],
      [
        [-0.835, -0.057],
        [-0.374, 0.041],
        [0, 0.35],
        [0.374, 0.041],
        [0.835, -0.057],
        [0.383, -0.159],
        [-0.383, -0.159],
      ],
      0.158,
      0.034,
    );
    m.piping(
      h,
      gold,
      [
        [-0.792, 0.644, 0.44],
        [-0.441, 0.747, 0.457],
        [0, 1.026, 0.458],
        [0.441, 0.747, 0.457],
        [0.792, 0.644, 0.44],
      ],
      0.026,
    );
    m.star(h, cream, [0, 0.764, 0.462], 0.174, 5);
    m.sweep(h, crimson, [
      [0.404, 0.728, -0.021, 0.081, 0.095],
      [0.62, 1.017, -0.067, 0.155, 0.102],
      [0.895, 1.153, -0.185, 0.123, 0.105],
      [1.174, 1.065, -0.275, 0.005, 0.005],
    ]);
    m.star(h, gold, [-0.281, 0.028, 0.557], 0.127);
  } else {
    m.sweep(h, crimson, [
      [0, 0.568, -0.049, 0.491, 0.363],
      [0, 0.824, -0.056, 0.47, 0.326],
      [0, 0.941, -0.054, 0.283, 0.257],
      [0, 1.021, -0.06, 0.081, 0.097],
    ]);
    m.plate(
      h,
      gold,
      [0, 0.777, 0.376],
      [
        [-0.275, -0.176],
        [0, 0.377],
        [0.275, -0.176],
      ],
      0.095,
    );
    m.plate(
      h,
      crimson,
      [0, 0.825, 0.443],
      [
        [0, 0.157],
        [0.095, 0],
        [0, -0.149],
        [-0.095, 0],
      ],
      0.061,
    );
    for (const s of sides)
      m.sweep(b, cream, [
        [s * 0.393, 1.536, 0.281, 0.101, 0.095],
        [s * 0.716, 1.763, 0.253, 0.162, 0.12],
        [s * 0.918, 1.951, 0.105, 0.047, 0.044],
      ]);
  }
}

function jelly(m: Sculpt, small: boolean) {
  const b = m.joint('gel-body'),
    face = m.joint('face');
  const green = 0x049579,
    mint = 0x65edba;
  m.resize(face, 1.13, 1.11, 1);
  face.remove(...face.children.filter((n) => n.position.y > 0 && n.position.y < 0.2));
  for (const s of sides) {
    const eye = m.eye(face, s, [s * 0.233, 0.04, 0.008]);
    eye.rotation.z = small ? 0 : s * 0.122;
    m.oval(eye, cream, [0, 0, 0], [0.167, 0.189, 0.064]);
    m.oval(eye, green, [-s * 0.025, -0.017, 0.044], [0.111, 0.144, 0.046], true);
    m.oval(eye, 0x122940, [-s * 0.029, -0.001, 0.071], [0.079, 0.109, 0.033], true);
    m.oval(eye, cream, [-s * 0.03 - 0.033, 0.048, 0.098], [0.034, 0.042, 0.011], true);
    m.oval(eye, mint, [-s * 0.017, -0.058, 0.101], [0.016, 0.018, 0.008], true);
  }
  // A little pool of colour at the end of each sprout, carried by the bouncing body.
  if (!small)
    for (const s of sides)
      m.sweep(b, 0x20b38b, [
        [s * 0.154, 1.802, 0.019, 0.067, 0.058],
        [s * 0.377, 1.967, 0.031, 0.086, 0.06],
        [s * 0.644, 1.988, -0.084, 0.004, 0.004],
      ]);

  for (const s of sides) {
    m.oval(face, small ? 0xff988b : 0x55e2a5, [s * 0.353, -0.134, -0.009], [0.107, 0.049, 0.04], true);

    m.sweep(b, mint, [
      [s * 0.493, 0.168, 0.156, 0.197, 0.214],
      [s * 0.679, 0.283, 0.129, 0.173, 0.173],
      [s * 0.769, 0.42, 0.07, 0.082, 0.111],
      [s * 0.752, 0.499, 0.018, 0.009, 0.008],
    ]);
    if (!small)
      m.sweep(b, green, [
        [s * 0.146, 1.763, -0.08, 0.108, 0.119],
        [s * 0.318, 1.967, -0.065, 0.147, 0.116],
        [s * 0.548, 2.021, -0.111, 0.102, 0.081],
        [s * 0.74, 1.929, -0.204, 0.004, 0.004],
      ]);
  }
  for (const s of sides)
    for (let i = 0; i < 3; i++) {
      const x = s * (0.14 + i * 0.189);
      m.oval(b, mint, [x, (small ? 0.586 : 0.766) + i * 0.107, -0.591 + i * i * 0.04], [0.098 - i * 0.013, 0.093 - i * 0.013, 0.042], true);
    }
  if (small) {
    m.oval(b, mint, [0.209, 1.879, 0.013], [0.224, 0.224, 0.224]);
    m.oval(b, cream, [0.146, 1.976, 0.199], [0.045, 0.063, 0.022], true);
    m.sweep(b, green, [
      [0.161, 1.789, 0.045, 0.061, 0.082],
      [-0.107, 1.861, -0.038, 0.135, 0.076],
      [-0.266, 2.034, -0.096, 0.006, 0.004],
    ]);
  } else {
    m.sweep(b, green, [
      [0.193, 2.036, -0.071, 0.073, 0.084],
      [0.243, 2.194, -0.1, 0.146, 0.088],
      [0.176, 2.373, -0.132, 0.074, 0.05],
      [0.049, 2.495, -0.188, 0.006, 0.005],
    ]);
    m.oval(face, 0xe57777, [0, -0.319, 0.072], [0.115, 0.042, 0.019], true);
  }
}

function ghostBelt(m: Sculpt, purple: number, velvet: number) {
  // The entire shroud tilts with the head, independently of the arms and body.
  const belt = new Group();
  belt.name = 'ghost-belt';
  belt.position.y = -0.5;
  m.joint('head-0').add(belt);
  m.sweep(
    belt,
    purple,
    [
      [0, -0.112, 0, 0.652, 0.526],
      [0, -0.093, 0, 0.71, 0.59],
      [0, -0.063, 0, 0.739, 0.61],
      [0, 0.067, 0, 0.761, 0.63],
      [0, 0.098, 0, 0.746, 0.611],
      [0, 0.108, 0, 0.696, 0.564],
    ],
    false,
    48,
  );
  m.oval(belt, velvet, [0, 0, 0.621], [0.153, 0.142, 0.065]);
  m.star(belt, gold, [0, 0, 0.689], 0.122).name = 'ghost-buckle';

  // Share the original sway, but pivot each fold under the belt instead of
  // swinging the entire hem around a point in the middle of the body.
  const driver = m.joint('tail-0');
  strip(driver);
  const folds = 7;
  for (let i = 0; i < folds; i++) {
    const angle = (i / folds) * Math.PI * 2;
    const x = Math.cos(angle),
      z = Math.sin(angle);
    const fold = i === 0 ? driver : new Group();
    fold.name = 'tail-' + i;
    belt.add(fold);
    fold.position.set(0.49 * x, -0.073, 0.39 * z);
    if (fold === driver) {
      const anchor = fold.position.clone();
      m.fit(() => {
        driver.position.copy(anchor);
        driver.rotation.x *= 0.68;
      });
    } else m.fit(() => fold.quaternion.copy(driver.quaternion));
    m.sweep(
      fold,
      0xc6b8e1,
      [
        [0, 0, 0, 0.127, 0.115],
        [0.068 * x, -0.142, 0.042 * z, 0.211, 0.195],
        [0.161 * x, -0.3, 0.132 * z, 0.207, 0.189],
        [0.218 * x, -0.426 + (i % 2) * 0.04, 0.173 * z, 0.149, 0.141],
        [0.258 * x, -0.57 + (i % 2) * 0.08, 0.19 * z, 0.07, 0.068],
        [0.338 * x, -0.694 + (i % 2) * 0.11, 0.239 * z, 0.004, 0.004],
      ],
      false,
      16,
    );
  }
}

function spectre(m: Sculpt, royal: boolean) {
  const h = m.joint('head-0'),
    b = m.joint('body');
  const purple = 0x613ab4,
    lilac = 0xbbaaff,
    velvet = 0x402373;
  irises(m, royal ? 0xe79c28 : 0x834ccc, 0.093);
  for (const s of sides) {
    const elbow = m.joint(s < 0 ? 'elbowL' : 'elbowR');
    const arm = m.joint(s < 0 ? 'armL-0' : 'armR-0');
    if (royal) {
      const hand = m.joint(s < 0 ? 'wristL' : 'wristR');
      strip(hand);
      m.oval(hand, 0xe5d9ef, [s * 0.067, 0.074, 0.015], [0.222, 0.19, 0.202]);
      m.oval(hand, 0xbbaaff, [-s * 0.068, 0.162, 0.131], [0.104, 0.116, 0.109]);
      for (let i = -1; i <= 1; i++) {
        const x = s * (0.082 + i * 0.127);
        m.oval(hand, 0xf6eaff, [x, 0.048, 0.165 - 0.023 * Math.abs(i)], [0.086, 0.114, 0.106]);
      }
    } else {
      strip(elbow);
      m.oval(elbow, velvet, [s * 0.341, -0.124, 0.145], [0.216, 0.223, 0.212]);
      for (let i = -1; i <= 1; i++)
        m.oval(elbow, 0x9a77d7, [s * 0.332 + 0.116 * i, -0.137, 0.29 - 0.024 * Math.abs(i)], [0.091, 0.123, 0.085]);
      m.star(elbow, cream, [s * 0.339, -0.053, 0.364], 0.057);
    }
    // The king hovers in a partial cast. Keep one hand forward through the spell.
    if (royal)
      m.fit(() => {
        arm.rotation.z -= s * (1.04 + 0.21 * s);
        arm.rotation.y -= s * 1.014;
        elbow.rotation.x += 0.371 + 0.15 * s;
      });
    else
      m.readyPose((t) => {
        arm.rotation.z -= s * 0.118;
        arm.rotation.y -= s * (0.32 + 0.081 * Math.sin(t * 2 + s));
        elbow.rotation.x -= 0.16;
      });
  }
  if (royal) {
    for (let i = -1; i <= 1; i++)
      m.sweep(b, velvet, [
        [i * 0.324, 2.26, -0.227, 0.309, 0.217],
        [i * 0.465, 1.712, -0.394, 0.33, 0.245],
        [i * 0.528, 1.036, -0.566, 0.211, 0.142],
        [i * 0.787, 0.537 + Math.abs(i) * 0.14, -0.644, 0.008, 0.006],
      ]);
    for (const s of sides) {
      const mantle = m.joint('tail-' + (s < 0 ? 0 : 1));
      m.sweep(mantle, velvet, [
        [0, 0.027, 0.073, 0.24, 0.203],
        [s * 0.479, 0.271, 0.005, 0.292, 0.24],
        [s * 0.741, 0.481, -0.085, 0.189, 0.146],
        [s * 0.729, 0.792, -0.211, 0.008, 0.008],
      ]);
      m.piping(
        mantle,
        gold,
        [
          [s * 0.006, 0.018, 0.26],
          [s * 0.428, 0.151, 0.249],
          [s * 0.693, 0.349, 0.16],
          [s * 0.784, 0.607, -0.022],
        ],
        0.034,
      );
      m.sweep(h, lilac, [
        [s * 0.272, -0.247, 0.44, 0.075, 0.053],
        [s * 0.483, -0.231, 0.362, 0.106, 0.077],
        [s * 0.665, -0.126, 0.295, 0.055, 0.047],
        [s * 0.709, 0.053, 0.218, 0.006, 0.007],
      ]);
    }
    m.oval(h, velvet, [0, 0.536, 0.379], [0.178, 0.189, 0.104]);
    m.star(h, ice, [0, 0.55, 0.492], 0.147);
    m.plate(
      b,
      gold,
      [0, 1.9, 0.696],
      [
        [0, 0.216],
        [0.201, 0],
        [0, -0.299],
        [-0.201, 0],
      ],
      0.087,
    );
    m.plate(
      b,
      purple,
      [0, 1.899, 0.756],
      [
        [0, 0.135],
        [0.122, 0],
        [0, -0.197],
        [-0.122, 0],
      ],
      0.073,
    );
  } else {
    for (const s of sides) {
      m.oval(h, 0xed96bf, [s * 0.356, 0.112, 0.698], [0.086, 0.047, 0.025], true);
      m.sweep(h, lilac, [
        [s * 0.387, 0.486, 0.037, 0.16, 0.164],
        [s * 0.597, 0.678, 0.021, 0.132, 0.113],
        [s * 0.711, 0.93, -0.157, 0.005, 0.004],
      ]);
    }
    ghostBelt(m, purple, velvet);
    m.sweep(h, purple, [
      [0, 0.655, 0.029, 0.102, 0.071],
      [0.088, 0.878, -0.086, 0.134, 0.103],
      [0.283, 1.016, -0.088, 0.068, 0.047],
      [0.364, 1.204, -0.169, 0.008, 0.008],
    ]);
  }
}

function frostGhost(m: Sculpt) {
  const b = m.joint('spectral-body');
  b.remove(...b.children.filter((c) => c.position.z > 0.6 && c.position.y > 1.4));
  for (const s of sides) {
    const eye = m.eye(b, s, [s * 0.184, 1.609, 0.651]);
    eye.rotation.z = s * 0.19;
    m.oval(eye, ice, [0, 0, 0], [0.116, 0.189, 0.05]);
    m.oval(eye, 0x1153b7, [-s * 0.009, 0, 0.043], [0.063, 0.125, 0.031], true);
    m.oval(eye, ink, [-s * 0.014, 0.004, 0.064], [0.038, 0.089, 0.019], true);
    m.oval(eye, cream, [-s * 0.009 - 0.017, 0.069, 0.079], [0.026, 0.038, 0.01], true);
    m.sweep(b, 0x467bbb, [
      [s * 0.033, 1.749, 0.666, 0.016, 0.021],
      [s * 0.214, 1.821, 0.617, 0.056, 0.056],
      [s * 0.425, 1.891, 0.431, 0.006, 0.004],
    ]);
  }
  for (const s of sides) {
    m.sweep(
      b,
      0x579cdd,
      [
        [s * 0.355, 1.855, 0.015, 0.163, 0.218],
        [s * 0.536, 2.02, 0.004, 0.117, 0.155],
        [s * 0.761, 2.223, -0.119, 0.005, 0.009],
      ],
      false,
      6,
    );
    m.sweep(
      b,
      ice,
      [
        [s * 0.232, 1.139, 0.486, 0.142, 0.112],
        [s * 0.357, 0.974, 0.568, 0.138, 0.105],
        [s * 0.485, 0.622, 0.596, 0.003, 0.007],
      ],
      false,
      6,
    );
    m.sweep(
      b,
      0xa2d4ff,
      [
        [s * 0.178, 1.097, 0.532, 0.152, 0.143],
        [s * 0.128, 0.862, 0.624, 0.101, 0.069],
        [s * 0.19, 0.465, 0.596, 0.005, 0.007],
      ],
      false,
      6,
    );
    m.piping(
      b,
      0x2762a2,
      [
        [s * 0.458, 1.346, 0.451],
        [s * 0.251, 1.186, 0.637],
        [0, 1.11, 0.692],
      ],
      0.033,
    );
  }
  m.oval(b, 0x2d5797, [0, 1.025, 0.716], [0.154, 0.161, 0.063]);
  m.star(b, ice, [0, 1.025, 0.789], 0.126, 6);
  for (let i = 0; i < 6; i++) {
    const trail = m.joint('robe-tendril-' + i);
    const x = Math.cos((i * Math.PI) / 3),
      z = Math.sin((i * Math.PI) / 3);
    trail.clear();
    m.sweep(
      trail,
      0x91daf8,
      [
        [0, 0.06, 0, 0.148, 0.149],
        [x * 0.094, -0.223, z * 0.082, 0.136, 0.119],
        [x * 0.239, -0.415 - (i % 2) * 0.117, z * 0.173, 0.039, 0.044],
        [x * 0.256, -0.477 - (i % 2) * 0.119, z * 0.209, 0.004, 0.006],
      ],
      false,
      7,
    );
  }
}

function eagle(m: Sculpt, giant: boolean) {
  const h = m.joint('raptor-head');
  // Hook the tip of the beak below the lower bill. The cheeks frame the eyes.
  h.remove(...h.children.filter((n) => n.position.z > 0.19));
  const scale = giant ? 1.1 : 0.91,
    amber = 0xff952a;
  m.sweep(h, 0xb55622, [
    [0, -0.095, 0.338, 0.182, 0.146],
    [0, -0.18, 0.338, 0.144, 0.139],
    [0, -0.267, 0.338, 0.048, 0.076],
  ]);
  m.sweep(
    h,
    gold,
    [
      [0, 0.033, 0.179, 0.144, 0.095],
      [0, 0.011, 0.34, 0.199, 0.139],
      [0, -0.036, 0.493, 0.158, 0.113],
      [0, -0.105, 0.576, 0.091, 0.078],
      [0, -0.214, 0.566, 0.032, 0.034],
      [0, -0.29, 0.516, 0.004, 0.006],
    ],
    false,
    20,
  );
  for (const s of sides) {
    m.oval(h, 0x9d5022, [s * 0.109, 0.036, 0.509], [0.027, 0.014, 0.011], true);
    const eye = m.eye(h, s, [s * 0.222 * scale, 0.106, 0.278 * scale]);
    eye.rotation.y = s * 0.37;
    eye.rotation.z = s * (giant ? 0.27 : 0.127);
    m.oval(eye, ink, [0, 0, 0], [0.158, 0.128, 0.066]);
    m.oval(eye, cream, [0, -0.003, 0.015], [0.141, 0.109, 0.066]);
    m.oval(eye, amber, [-s * 0.026, -0.005, 0.052], [0.093, 0.106, 0.052], true);
    m.oval(eye, ink, [-s * 0.032, 0, 0.084], [0.048, 0.074, 0.033], true);
    m.oval(eye, cream, [-s * 0.043 - 0.008, 0.035, 0.118], [0.019, 0.024, 0.011], true);
    m.sweep(h, cream, [
      [s * 0.045, 0.154, 0.35 * scale, 0.029, 0.03],
      [s * 0.225, 0.231, 0.311 * scale, 0.072, 0.091],
      [s * 0.433, 0.277, 0.217, 0.047, 0.052],
      [s * 0.541, 0.333, 0.13, 0.004, 0.006],
    ]);
  }
  m.resize(h, giant ? 1.26 : 1.43);
  const chest = m.joint('raptor-breast');
  for (let i = -2; i <= 2; i++) {
    const x = i * (giant ? 0.188 : 0.108),
      z = giant ? -0.489 : -0.315;
    m.sweep(chest, giant ? (i % 2 ? 0x6386ad : 0x34466c) : i % 2 ? 0xff9a27 : 0xce5929, [
      [x, 0.746, z * 0.48, 0.143, 0.102],
      [x, 0.54, z, 0.147, 0.113],
      [x * 1.12, 0.312, z - 0.063, 0.111, 0.066],
      [x * 1.36, 0.018 + i * i * 0.058, z - 0.056, 0.006, 0.006],
    ]);
  }
  for (const s of sides) {
    const wing = m.joint('wing-' + (s < 0 ? 'left' : 'right'));
    m.sweep(h, cream, [
      [s * 0.141, 0.176, 0.131, 0.075, 0.089],
      [s * 0.308, 0.235, 0.178, 0.108, 0.081],
      [s * 0.496, 0.354, 0.121, 0.056, 0.049],
      [s * 0.643, 0.496, -0.069, 0.006, 0.006],
    ]);
    m.sweep(h, 0xf5e6cb, [
      [s * 0.218, -0.026, 0.154, 0.105, 0.105],
      [s * 0.358, -0.16, 0.151, 0.126, 0.097],
      [s * 0.535, -0.319, 0.023, 0.004, 0.005],
    ]);

    for (let i = 0; i < 4; i++) {
      const x = 0.133 + i * 0.174;
      m.sweep(wing, giant ? (i % 2 ? 0x6386ad : 0x34466c) : i % 2 ? 0xff9a27 : 0xce5929, [
        [s * x, 0.053, 0.11, 0.095, 0.052],
        [s * (x + 0.122), -0.094, 0.193, 0.129, 0.06],
        [s * (x + 0.221), -0.212, 0.217, 0.083, 0.042],
        [s * (x + 0.32), -0.362, 0.177, 0.005, 0.007],
      ]);
    }
    if (giant)
      m.sweep(h, 0x263860, [
        [s * 0.262, 0.151, -0.121, 0.197, 0.112],
        [s * 0.333, 0.364, -0.177, 0.146, 0.095],
        [s * 0.321, 0.597, -0.333, 0.005, 0.005],
      ]);
  }
  if (!giant)
    m.sweep(h, 0xf6ac34, [
      [0, 0.238, -0.011, 0.128, 0.112],
      [0, 0.433, -0.071, 0.104, 0.073],
      [0.155, 0.627, -0.243, 0.004, 0.004],
    ]);
}

function magma(m: Sculpt, small: boolean) {
  const b = m.joint('relic.body.0'),
    coal = 0x412a3a,
    hot = 0xff5631;
  b.remove(...b.children.filter((n) => Math.abs(n.position.z - (small ? 0.361 : 0.791)) < 0.002));
  for (const s of sides) {
    const eye = m.eye(b, s, [s * (small ? 0.148 : 0.316), small ? 0.716 : 0.682, small ? 0.371 : 0.826]);
    if (small) eye.scale.setScalar(0.659);
    eye.rotation.z = s * 0.194;
    m.plate(
      eye,
      0xff662a,
      [0, 0, 0],
      mirror(
        [
          [-0.123, 0.058],
          [0.142, 0.084],
          [0.089, -0.053],
          [-0.067, -0.062],
        ],
        s,
      ),
      0.042,
      0.012,
      true,
    );
    m.oval(eye, 0xffe890, [0, 0.003, 0.023], [0.074, 0.067, 0.027], true);
    m.oval(eye, cream, [0, 0.008, 0.039], [0.031, 0.058, 0.021], true);
    if (small) {
      m.sweep(b, 0xffb129, [
        [s * 0.088, 0.913, 0.118, 0.068, 0.049],
        [s * 0.158, 1.122, 0.136, 0.076, 0.044],
        [s * 0.19, 1.302, 0.071, 0.035, 0.028],
        [s * 0.087, 1.446, 0.024, 0.004, 0.004],
      ]);
    } else {
      m.piping(
        b,
        0xff9828,
        [
          [s * 0.571, 0.782, 0.459],
          [s * 0.647, 0.701, 0.521],
          [s * 0.572, 0.615, 0.592],
          [s * 0.689, 0.522, 0.549],
        ],
        0.027,
      );
    }
  }
  for (const s of sides) {
    if (small) {
      m.sweep(b, hot, [
        [s * 0.189, 0.893, -0.024, 0.116, 0.11],
        [s * 0.342, 1.007, -0.066, 0.095, 0.072],
        [s * 0.365, 1.233, -0.089, 0.003, 0.005],
      ]);
      m.plate(
        b,
        coal,
        [s * 0.15, 0.584, 0.311],
        mirror(
          [
            [-0.065, 0.019],
            [0.101, 0.093],
            [0.153, -0.018],
            [0.031, -0.144],
          ],
          s,
        ),
        0.065,
      );
      m.oval(b, gold, [s * 0.174, 0.534, 0.37], [0.03, 0.021, 0.011], true);
    } else {
      m.plate(
        b,
        coal,
        [s * 0.324, 0.852, 0.8],
        mirror(
          [
            [-0.229, -0.021],
            [0.029, 0.085],
            [0.283, 0.084],
            [0.209, -0.029],
            [-0.18, -0.114],
          ],
          s,
        ),
        0.127,
        0.021,
      );
      m.sweep(
        b,
        coal,
        [
          [s * 0.668, 0.428, 0.041, 0.26, 0.336],
          [s * 0.847, 0.654, 0.051, 0.192, 0.261],
          [s * 1.112, 0.902, -0.061, 0.007, 0.006],
        ],
        false,
        6,
      );
      m.plate(
        b,
        cream,
        [s * 0.267, 0.439, 0.918],
        [
          [0.061, 0.038],
          [-0.063, 0.045],
          [-0.017, -0.108],
        ],
        0.058,
      );
    }
  }
  if (!small)
    for (let i = 0; i < 3; i++) {
      const v = m.joint('relic.vent.' + i);
      const y = 0.34 + 0.17 * i;
      m.sweep(
        v,
        hot,
        [
          [0, y, 0, 0.104, 0.09],
          [0.021, y + 0.147, -0.033, 0.075, 0.08],
          [-0.041, y + 0.331, -0.12, 0.003, 0.003],
        ],
        false,
        7,
      );
    }
}

function golem(m: Sculpt) {
  const b = m.joint('spine'),
    h = m.joint('head');
  m.resize(h, 1.41);
  h.remove(...h.children.filter((n) => n.position.z === 0.345));
  for (const s of sides) {
    const eye = m.eye(h, s, [s * 0.196, 0.096, 0.366]);
    eye.rotation.z = s * 0.215;
    m.plate(
      eye,
      0xff4e1e,
      [0, 0, 0],
      [
        [-0.137, 0.062],
        [0.137, 0.066],
        [0.098, -0.062],
        [-0.103, -0.062],
      ],
      0.058,
      0.014,
      true,
    );
    m.oval(eye, 0xffea85, [0, 0, 0.036], [0.093, 0.058, 0.025], true);
    m.piping(
      h,
      0xf76228,
      [
        [s * 0.081, 0.442, 0.249],
        [s * 0.042, 0.347, 0.332],
        [s * 0.136, 0.3, 0.36],
        [s * 0.108, 0.244, 0.389],
      ],
      0.017,
    );
    const arm = m.joint('shoulder-' + (s < 0 ? 'left' : 'right')),
      fore = m.joint('elbow-' + (s < 0 ? 'left' : 'right'));
    fore.remove(...fore.children.filter((n) => n.position.z === 0.48));
    for (let i = -1; i <= 1; i++) {
      const x = s * 0.071 + i * 0.229;
      m.sweep(
        fore,
        0x562940,
        [
          [x, -0.584, 0.387, 0.131, 0.134],
          [x, -0.72, 0.483, 0.145, 0.156],
          [x, -0.967, 0.482, 0.123, 0.119],
          [x, -1.022, 0.311, 0.097, 0.094],
        ],
        false,
        7,
      );
      m.piping(
        fore,
        0xff7c27,
        [
          [x - 0.036, -0.712, 0.622],
          [x + 0.017, -0.788, 0.631],
          [x - 0.009, -0.882, 0.604],
        ],
        0.016,
      );
    }
    m.readyPose((t) => {
      arm.rotation.z += s * 0.087;
      fore.rotation.x -= 0.418 + 0.185 * s + 0.032 * Math.sin(t * 2.06);
    });
  }
  const stone = 0x382640,
    ruby = 0xae3030,
    glow = 0xff9232;
  for (const s of sides) {
    const arm = m.joint('shoulder-' + (s < 0 ? 'left' : 'right'));
    const foot = m.joint('ankle-' + (s < 0 ? 'left' : 'right'));
    foot.clear();
    m.sweep(
      foot,
      stone,
      [
        [0, -0.118, 0.17, 0.443, 0.554],
        [0, 0.107, 0.17, 0.46, 0.539],
        [0, 0.233, 0.074, 0.365, 0.351],
      ],
      false,
      8,
    );
    for (let i = -1; i <= 1; i++)
      m.sweep(
        foot,
        ruby,
        [
          [i * 0.24, 0.054, 0.421, 0.144, 0.148],
          [i * 0.26, -0.078, 0.674, 0.132, 0.137],
          [i * 0.285, -0.114, 0.797, 0.051, 0.055],
        ],
        false,
        6,
      );
    m.plate(
      h,
      stone,
      [s * 0.203, 0.241, 0.36],
      mirror(
        [
          [-0.19, -0.034],
          [0.203, 0.129],
          [0.224, 0.028],
          [0.106, -0.074],
          [-0.154, -0.101],
        ],
        s,
      ),
      0.141,
    );
    m.sweep(
      h,
      ruby,
      [
        [s * 0.231, 0.448, -0.126, 0.147, 0.163],
        [s * 0.319, 0.768, -0.168, 0.079, 0.103],
        [s * 0.217, 1.016, -0.22, 0.005, 0.006],
      ],
      false,
      6,
    );
    m.sweep(
      arm,
      ruby,
      [
        [s * 0.28, 0.193, -0.06, 0.318, 0.27],
        [s * 0.539, 0.554, -0.151, 0.183, 0.16],
        [s * 0.714, 0.971, -0.324, 0.003, 0.004],
      ],
      false,
      5,
    );
    m.piping(
      arm,
      glow,
      [
        [s * 0.066, 0.441, 0.392],
        [s * 0.287, 0.194, 0.539],
        [s * 0.14, 0.097, 0.591],
        [s * 0.368, -0.16, 0.478],
      ],
      0.041,
    );
    m.plate(
      b,
      stone,
      [s * 0.527, 1.157, 0.638],
      mirror(
        [
          [-0.269, 0.282],
          [0.26, 0.38],
          [0.511, 0.135],
          [0.302, -0.175],
          [-0.109, -0.279],
          [-0.272, -0.072],
        ],
        s,
      ),
      0.214,
      0.038,
    );
    m.piping(
      b,
      ruby,
      [
        [s * 0.263, 1.176, 0.78],
        [s * 0.438, 1.331, 0.799],
        [s * 0.709, 1.334, 0.802],
        [s * 0.934, 1.2, 0.759],
      ],
      0.048,
    );
  }
  for (let i = 0; i < 3; i++) {
    const y = 1.355 - i * 0.414;
    m.plate(
      b,
      stone,
      [0, y, -0.562],
      [
        [0, 0.221],
        [0.674, 0.061],
        [0.621, -0.127],
        [0, -0.243],
        [-0.621, -0.127],
        [-0.674, 0.061],
      ],
      0.279,
      0.034,
    );
    m.piping(
      b,
      glow,
      [
        [-0.419, y, -0.739],
        [0, y - 0.097, -0.745],
        [0.419, y, -0.739],
      ],
      0.028,
    );
  }
  m.rim(b, stone, [0, 1.135, 0.722], 0.29, 0.056);
}

function dragon(m: Sculpt) {
  const h = m.joint('head-0'),
    b = m.joint('body');
  m.resize(h, 1.085);
  irises(m, 0x218897, 0.093);
  for (const s of sides) {
    const hand = m.joint(s < 0 ? 'wristL' : 'wristR');
    const ankle = m.joint(s < 0 ? 'ankleL' : 'ankleR');
    const brow = m.joint(s < 0 ? 'browL-0' : 'browR-0');
    m.oval(h, 0xc97063, [s * 0.223, 0.293, 0.289], [0.249, 0.245, 0.193]);
    m.fit(() => {
      brow.position.z -= 0.124;
      brow.position.y -= 0.079;
    });
    const thigh = m.joint(s < 0 ? 'legL-0' : 'legR-0');
    const knee = m.joint(s < 0 ? 'kneeL' : 'kneeR');
    // The haunch overlaps the belly at the hip and folds over the moving ankle.
    strip(thigh);
    m.oval(thigh, 0xc97063, [-s * 0.067, 0.159, -0.032], [0.276, 0.335, 0.281]);
    m.oval(knee, 0xc97063, [-s * 0.018, 0.028, 0.037], [0.205, 0.231, 0.218]);
    strip(hand);
    m.oval(hand, 0xcc5344, [-s * 0.117, -0.058, 0.042], [0.164, 0.139, 0.135]);
    for (let i = -1; i <= 1; i++) {
      m.oval(hand, 0xf48261, [-s * 0.097 + i * 0.088, -0.086, 0.123], [0.062, 0.078, 0.085]);
      m.sweep(
        ankle,
        cream,
        [
          [i * 0.137, -0.049, 0.315, 0.063, 0.068],
          [i * 0.137, -0.083, 0.438 - 0.031 * Math.abs(i), 0.074, 0.078],
          [i * 0.136, -0.166, 0.536 - 0.044 * Math.abs(i), 0.004, 0.004],
        ],
        true,
      );
      m.oval(h, 0x90344c, [s * (0.323 + i * 0.054), -0.164 + 0.032 * (i % 2), 0.773 - 0.029 * i], [0.019, 0.015, 0.018], true);
    }
    const arm = m.joint(s < 0 ? 'armL-0' : 'armR-0');
    m.readyPose((t) => {
      arm.rotation.x -= 0.33 + 0.14 * s + 0.067 * Math.sin(4 * t);
    });
  }
  m.sweep(
    b,
    0xb32e40,
    [
      [0, 1.637, 0, 0.47, 0.493],
      [0, 1.752, 0, 0.526, 0.523],
      [0, 1.841, 0, 0.472, 0.461],
    ],
    false,
    22,
  );
  m.rim(b, gold, [0, 1.633, 0.536], 0.102, 0.021);
  m.star(b, gold, [0, 1.633, 0.552], 0.078);
  for (const s of sides) {
    m.sweep(h, cream, [
      [s * 0.317, 0.321, -0.144, 0.153, 0.136],
      [s * 0.441, 0.565, -0.213, 0.102, 0.113],
      [s * 0.415, 0.768, -0.292, 0.043, 0.048],
      [s * 0.337, 0.834, -0.34, 0.005, 0.005],
    ]);
    m.sweep(h, 0xce3e2e, [
      [s * 0.403, 0.081, 0.07, 0.162, 0.167],
      [s * 0.661, 0.18, 0.045, 0.138, 0.156],
      [s * 0.886, 0.32, -0.027, 0.005, 0.005],
    ]);
    m.oval(h, 0xff9160, [s * 0.356, -0.084, 0.714], [0.073, 0.043, 0.055], true);
    m.sweep(
      h,
      cream,
      [
        [s * 0.26, -0.285, 0.712, 0.069, 0.066],
        [s * 0.26, -0.434, 0.728, 0.008, 0.008],
      ],
      true,
    );
  }
  for (let i = 0; i < 3; i++)
    m.sweep(b, gold, [
      [0, 1.447 - i * 0.249, -0.31, 0.111, 0.184],
      [0, 1.424 - i * 0.241, -0.492, 0.102, 0.12],
      [0, 1.53 - i * 0.239, -0.687, 0.005, 0.005],
    ]);
  m.sweep(h, gold, [
    [0, 0.369, 0.228, 0.144, 0.115],
    [0, 0.568, 0.118, 0.13, 0.112],
    [0.048, 0.717, -0.126, 0.009, 0.008],
  ]);
  for (let i = 0; i < 3; i++)
    m.piping(
      b,
      0xef8946,
      [
        [-0.21, 0.871 + i * 0.16, 0.536],
        [0, 0.806 + i * 0.16, 0.587],
        [0.21, 0.871 + i * 0.16, 0.536],
      ],
      0.019,
    );
}

function wisp(m: Sculpt) {
  const b = m.joint('relic.body.0');
  b.remove(...b.children.filter((c) => c.position.y === 1.34 || c.position.y === 1.355));
  for (const s of sides) {
    const eye = m.eye(b, s, [s * 0.15, 1.337, 0.402]);
    m.oval(eye, ink, [0, 0, 0], [0.069, 0.103, 0.031], true);
    m.oval(eye, 0x6b40ae, [0, -0.044, 0.023], [0.043, 0.043, 0.012], true);
    m.star(eye, cream, [-0.011, 0.034, 0.031], 0.036);
    m.sweep(b, 0xfff5de, [
      [s * 0.15, 1.623, -0.053, 0.131, 0.099],
      [s * 0.291, 1.693, -0.096, 0.128, 0.111],
      [s * 0.379, 1.851, -0.169, 0.059, 0.064],
      [s * 0.335, 1.998, -0.24, 0.004, 0.004],
    ]);
  }
  for (const s of sides) {
    m.sweep(b, 0xdcc9ff, [
      [s * 0.25, 1.158, 0.002, 0.163, 0.144],
      [s * 0.393, 0.904, -0.054, 0.141, 0.122],
      [s * 0.594, 0.766, -0.179, 0.096, 0.104],
      [s * 0.717, 0.825, -0.298, 0.007, 0.007],
    ]);
    m.oval(b, 0xff89b0, [s * 0.23, 1.236, 0.406], [0.06, 0.026, 0.009], true);
  }
  m.oval(b, 0x8369cb, [0, 1.316, -0.309], [0.235, 0.209, 0.096]);
  m.star(b, cream, [0, 1.332, -0.412], 0.144);
  m.star(b, gold, [0, 1.553, 0.414], 0.108);
  m.sweep(b, 0x9361d4, [
    [0, 0.88, 0.018, 0.282, 0.277],
    [0, 0.992, 0.022, 0.346, 0.289],
    [0, 1.039, 0.016, 0.297, 0.267],
  ]);
  m.star(b, cream, [0, 0.952, 0.328], 0.102);
}

function drone(m: Sculpt) {
  const b = m.joint('companion-spine');
  b.remove(...b.children.filter((n) => n.position.z === 0.45));
  // Keep the pulsing charge ring on the rear housing, clear of the face.
  const core = m.joint('charge-ring');
  m.fit(() => core.position.set(0, -0.156, -0.427));
  m.oval(b, 0x113968, [0, -0.153, -0.314], [0.202, 0.176, 0.105]);
  m.star(core, cream, [0, 0, -0.013], 0.064);
  m.piping(
    b,
    ice,
    [
      [-0.116, -0.092, 0.4],
      [-0.07, -0.147, 0.395],
      [0, -0.168, 0.396],
      [0.07, -0.147, 0.395],
      [0.116, -0.092, 0.4],
    ],
    0.019,
  );
  m.sweep(
    b,
    0x204ab2,
    [
      [0, 0.102, 0, 0.583, 0.443],
      [0, 0.159, 0, 0.606, 0.458],
      [0, 0.191, 0, 0.58, 0.431],
    ],
    false,
    32,
  );
  for (const s of sides) {
    const eye = m.eye(b, s, [s * 0.167, 0.046, 0.441]);
    eye.rotation.z = -s * 0.09;
    m.oval(eye, 0x1784cc, [0, 0, 0], [0.082, 0.096, 0.019], true);
    m.oval(eye, 0x5ef6ff, [0, 0.001, 0.012], [0.061, 0.081, 0.016], true);
    m.oval(eye, 0x13234a, [-s * 0.007, -0.004, 0.025], [0.039, 0.056, 0.009], true);
    m.oval(eye, cream, [-0.017, 0.024, 0.035], [0.02, 0.023, 0.005], true);
    const gear = m.joint('landing-gear-' + (s < 0 ? 'left' : 'right'));
    m.oval(gear, 0x173479, [0, -0.188, 0.019], [0.09, 0.135, 0.113]);
    m.oval(gear, ice, [0, -0.189, 0.126], [0.041, 0.041, 0.023], true);
  }
  for (const s of sides) {
    const fan = m.joint('fan-' + (s < 0 ? 'left' : 'right'));
    m.rim(fan, 0x304ab6, [0, -0.044, 0], 0.306, 0.059).rotation.x = Math.PI / 2;
    m.rim(fan, ice, [0, -0.084, 0], 0.295, 0.022).rotation.x = Math.PI / 2;
    m.plate(
      fan,
      0x4265db,
      [s * 0.275, 0.045, -0.09],
      mirror(
        [
          [-0.063, -0.058],
          [0.146, -0.034],
          [0.217, 0.161],
          [0.024, 0.107],
        ],
        s,
      ),
      0.19,
    );
    m.oval(b, 0xfd526d, [s * 0.291, -0.015, 0.436], [0.052, 0.023, 0.041], true);
  }
  m.sweep(b, 0x2655bb, [
    [0, 0.396, -0.116, 0.146, 0.127],
    [0, 0.526, -0.173, 0.102, 0.102],
    [0, 0.651, -0.387, 0.009, 0.005],
  ]);
  m.oval(b, 0x263960, [0, 0.089, -0.372], [0.301, 0.133, 0.082]);
  for (let i = -1; i <= 1; i++) m.oval(b, ice, [i * 0.108, 0.094, -0.451], [0.027, 0.057, 0.014], true);
  m.star(b, 0x1acde5, [0, 0.314, 0.389], 0.077);
}

export const creatures: Record<string, (model: Sculpt) => void> = {
  skeleton: (m) => bones(m, 'crew'),
  captain: (m) => bones(m, 'captain'),
  skeletonKing: (m) => bones(m, 'king'),
  slime: (m) => jelly(m, false),
  slimeSmall: (m) => jelly(m, true),
  ghost: (m) => spectre(m, false),
  giantGhost: (m) => spectre(m, true),
  miniEagle: (m) => eagle(m, false),
  giantEagle: (m) => eagle(m, true),
  magmaSlime: (m) => magma(m, false),
  magmaSlimeSmall: (m) => magma(m, true),
  frostGhost,
  lavaGolem: golem,
  miniDragon: dragon,
  ghostBuddy: wisp,
  zapDrone: drone,
};
