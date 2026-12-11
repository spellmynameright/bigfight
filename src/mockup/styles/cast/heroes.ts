import { Sculpt, cream, gold, ice, ink, mirror, sides } from './sculpt';

// Recut the rectangular greaves and shoes into broad cuffs and rolled soles.
// Only the two rigid shoe shells are replaced. Toe claws and hand props remain on their pivots.
function outfit(m: Sculpt, leather: number, welt: number, trim: number, head: number, spread = 0.158) {
  m.resize(m.joint('head'), head);
  for (const s of sides) {
    const side = s < 0 ? 'left' : 'right';
    const shin = m.joint('knee-' + side),
      foot = m.joint('ankle-' + side),
      hand = m.joint('wrist-' + side);
    // Give the boots a wider base. Counter-rotate the ankle to keep both soles flat.
    const thigh = m.joint('hip-' + side);
    m.readyPose(() => {
      thigh.rotation.z = s * spread;
      foot.rotation.z = -thigh.rotation.z;
      foot.rotation.y = s * 0.135;
    });
    m.resize(foot, 1.14, 1.08, 1.1);
    m.resize(hand, 1.24, 1.12, 1.24);
    foot.remove(...foot.children.filter((n) => n.position.z === 0.1));
    shin.remove(...shin.children.filter((n) => n.position.z === 0.15));
    m.sweep(shin, leather, [
      [0, -0.037, 0.014, 0.16, 0.168],
      [0, -0.112, 0.012, 0.208, 0.218],
      [0, -0.344, 0.003, 0.176, 0.178],
      [0, -0.542, 0.012, 0.158, 0.17],
    ]);
    m.sweep(
      shin,
      trim,
      [
        [0, -0.069, 0.018, 0.197, 0.208],
        [0, -0.11, 0.018, 0.216, 0.227],
        [0, -0.146, 0.018, 0.204, 0.224],
      ],
      true,
    );
    m.plate(
      shin,
      trim,
      [0, -0.196, 0.207],
      [
        [-0.076, 0.067],
        [0.076, 0.067],
        [0.064, -0.026],
        [0, -0.098],
        [-0.064, -0.026],
      ],
      0.029,
      0.008,
      true,
    );
    m.sweep(
      foot,
      welt,
      [
        [0, -0.106, 0.106, 0.189, 0.316],
        [0, -0.089, 0.106, 0.215, 0.347],
        [0, -0.026, 0.106, 0.217, 0.345],
      ],
      false,
      20,
    );
    m.sweep(
      foot,
      leather,
      [
        [0, -0.019, 0.106, 0.214, 0.343],
        [0, 0.078, 0.112, 0.209, 0.317],
        [0, 0.133, 0.076, 0.167, 0.226],
        [0, 0.167, 0.021, 0.141, 0.154],
      ],
      false,
      20,
    );
    m.piping(
      foot,
      trim,
      [
        [-0.163, 0.04, 0.334],
        [-0.083, 0.051, 0.424],
        [0, 0.064, 0.443],
        [0.083, 0.051, 0.424],
        [0.163, 0.04, 0.334],
      ],
      0.017,
    );
  }
}

// Settle into a different guard on each side. Only change the rest pose so
// wind-ups, grabs, footfalls and recoveries keep their authored timing.
type Guard = [reach: number, opening: number, bend: number];
function guardPose(m: Sculpt, style: 'relic' | 'vanguard' | 'wildform', left: Guard, right: Guard, spread: number, tempo: number) {
  for (const s of sides) {
    const side = s < 0 ? 'L' : 'R';
    const bone = (relic: string, standard: string, wild: string) =>
      m.joint(
        style === 'relic'
          ? 'relic.' + relic + '.' + side + '.0'
          : style === 'vanguard'
            ? standard + '-' + (s < 0 ? 'left' : 'right')
            : wild,
      );
    const shoulder = bone('shoulder', 'shoulder', 'arm' + side + '-0');
    const elbow = bone('elbow', 'elbow', 'elbow' + side);
    const hip = bone('hip', 'hip', 'leg' + side + '-0');
    const ankle = bone('ankle', 'ankle', 'ankle' + side);
    const [reach, opening, bend] = s < 0 ? left : right;
    m.readyPose((time) => {
      const lift = Math.sin(time * tempo + s * 0.42);
      shoulder.rotation.x += reach - lift * 0.038;
      shoulder.rotation.z += s * opening;
      elbow.rotation.x -= bend + 0.046 * lift;
      if (spread) {
        hip.rotation.z = s * spread;
        ankle.rotation.z = -s * spread;
        ankle.rotation.y = s * 0.13;
      }
    });
  }
}

function volt(m: Sculpt) {
  guardPose(m, 'relic', [0.13, 0.12, 0.78], [-0.24, 0.08, 1.05], 0.17, 3.8);
  const h = m.joint('relic.head.0'),
    b = m.joint('relic.spine.0');
  m.resize(h, 1.16);
  for (const node of h.children)
    if (node.userData.eye) {
      m.resize(node, 1.16, 0.59, 1);
      node.rotation.z += Math.sign(node.position.x) * 0.19;
    }
  const cobalt = 0x1152c7,
    blue = 0x30bafe;
  // The visor, jointed fists and fins are the sculpt from the Blender study.
  // Echo its lightning cut in the outer shells, from the cheek to the instep.
  for (const s of sides) {
    const side = s < 0 ? 'L' : 'R';
    const knee = m.joint(`relic.knee.${side}.0`),
      boot = m.joint(`relic.ankle.${side}.0`);
    const guard = m.joint(`relic.elbow.${side}.0`);
    m.plate(
      h,
      cobalt,
      [s * 0.167, 0.234, 0.327],
      mirror(
        [
          [-0.131, -0.037],
          [0.187, 0.037],
          [0.18, 0.083],
          [-0.134, 0.015],
        ],
        s,
      ),
      0.056,
      0.009,
    );
    m.plate(
      h,
      blue,
      [s * 0.223, -0.104, 0.279],
      mirror(
        [
          [-0.067, 0.009],
          [0.112, 0.048],
          [0.084, -0.059],
          [-0.035, -0.137],
        ],
        s,
      ),
      0.074,
    );
    m.plate(
      h,
      cobalt,
      [s * 0.34, 0.06, -0.08],
      mirror(
        [
          [-0.07, 0.12],
          [0.25, 0.32],
          [0.12, 0.04],
          [0.23, 0.1],
          [0.04, -0.16],
          [-0.05, -0.15],
        ],
        s,
      ),
      0.15,
    );
    m.plate(
      b,
      cobalt,
      [s * 0.61, 0.98, 0.02],
      mirror(
        [
          [-0.26, 0.12],
          [0.21, 0.22],
          [0.48, 0.09],
          [0.59, -0.19],
          [0.26, -0.11],
          [0.12, -0.2],
          [-0.21, -0.13],
        ],
        s,
      ),
      0.48,
      0.026,
    );
    m.plate(
      b,
      blue,
      [s * 0.66, 1.02, 0.06],
      mirror(
        [
          [-0.26, 0.09],
          [0.18, 0.25],
          [0.37, 0.18],
          [0.53, -0.11],
          [0.14, -0.06],
          [-0.2, -0.13],
        ],
        s,
      ),
      0.51,
      0.018,
    );
    m.plate(
      b,
      ice,
      [s * 0.7, 1, 0.34],
      mirror(
        [
          [-0.19, -0.01],
          [0.06, 0.085],
          [0.23, 0.045],
          [0.04, 0.02],
        ],
        s,
      ),
      0.016,
      0.005,
      true,
    );
    m.plate(
      guard,
      cobalt,
      [s * 0.19, -0.19, -0.03],
      mirror(
        [
          [-0.09, 0.18],
          [0.14, 0.29],
          [0.08, -0.04],
          [-0.06, -0.24],
        ],
        s,
      ),
      0.28,
    );
    m.plate(
      knee,
      blue,
      [0, -0.19, 0.17],
      [
        [-0.16, 0.15],
        [0, 0.23],
        [0.16, 0.15],
        [0.115, -0.19],
        [0, -0.26],
        [-0.115, -0.19],
      ],
      0.105,
      0.025,
    );
    m.plate(
      knee,
      ice,
      [0, -0.1, 0.245],
      [
        [-0.105, 0.055],
        [0, 0],
        [0.105, 0.055],
        [0, -0.086],
      ],
      0.018,
      0.005,
      true,
    );
    boot.clear();
    m.sweep(
      boot,
      ink,
      [
        [0, -0.091, 0.104, 0.191, 0.341],
        [0, -0.044, 0.117, 0.236, 0.368],
        [0, 0.016, 0.118, 0.236, 0.37],
      ],
      false,
      10,
    );
    m.sweep(
      boot,
      cobalt,
      [
        [0, 0.012, 0.117, 0.231, 0.367],
        [0, 0.098, 0.129, 0.226, 0.339],
        [0, 0.148, 0.052, 0.201, 0.256],
      ],
      false,
      10,
    );
    m.plate(
      boot,
      blue,
      [0, 0.046, 0.397],
      [
        [-0.185, 0.059],
        [-0.12, 0.091],
        [0.12, 0.091],
        [0.185, 0.059],
        [0.16, -0.039],
        [-0.16, -0.039],
      ],
      0.136,
      0.017,
    );
    m.plate(
      boot,
      ice,
      [0, 0.053, 0.482],
      [
        [-0.119, 0.019],
        [0.119, 0.019],
        [0.097, -0.016],
        [-0.097, -0.016],
      ],
      0.014,
      0.003,
      true,
    );
    m.plate(
      guard,
      ink,
      [0, -0.616, 0.108],
      [
        [-0.216, 0.091],
        [0.204, 0.106],
        [0.202, -0.081],
        [0.115, -0.144],
        [-0.157, -0.139],
      ],
      0.23,
      0.039,
    );
    for (let i = -1; i <= 1; i++) m.oval(guard, blue, [i * 0.13, -0.609, 0.226], [0.064, 0.088, 0.061], true);
    m.plate(
      guard,
      ice,
      [0, -0.259, 0.267],
      [
        [0.04, 0.151],
        [-0.096, -0.017],
        [-0.013, -0.017],
        [-0.041, -0.156],
        [0.109, 0.037],
        [0.024, 0.037],
      ],
      0.028,
      0.008,
      true,
    );
  }
  // The rear induction coil follows the spine inside the moving halo.
  m.oval(b, ink, [0, 0.73, -0.36], [0.368, 0.364, 0.114]);
  m.rim(b, cobalt, [0, 0.73, -0.434], 0.29, 0.064);
  m.rim(b, ice, [0, 0.73, -0.491], 0.191, 0.022);
  m.plate(
    b,
    gold,
    [0, 0.73, -0.49],
    [
      [-0.04, 0.147],
      [0.102, -0.019],
      [0.011, -0.01],
      [0.031, -0.147],
      [-0.105, 0.024],
      [-0.03, 0.023],
    ],
    0.044,
    0.006,
    true,
  );
  for (const s of sides) {
    m.plate(
      h,
      cobalt,
      [s * 0.183, 0.051, -0.319],
      mirror(
        [
          [-0.157, 0.009],
          [0.135, 0.133],
          [0.107, 0.026],
          [-0.128, -0.068],
        ],
        s,
      ),
      0.036,
    );
  }
  m.plate(
    b,
    cobalt,
    [0, 0.3, 0.251],
    [
      [-0.3, 0.043],
      [0, -0.021],
      [0.3, 0.043],
      [0.221, -0.103],
      [0, -0.171],
      [-0.221, -0.103],
    ],
    0.101,
    0.015,
  );
  m.plate(
    b,
    gold,
    [0, 0.727, 0.345],
    [
      [0.042, 0.156],
      [-0.116, -0.013],
      [-0.018, 0.002],
      [-0.043, -0.165],
      [0.12, 0.041],
      [0.021, 0.029],
    ],
    0.033,
    0.009,
    true,
  );
  m.plate(
    h,
    gold,
    [0, 0.289, 0.378],
    [
      [0.025, 0.128],
      [-0.084, -0.004],
      [-0.011, 0.002],
      [-0.038, -0.106],
      [0.088, 0.036],
      [0.015, 0.026],
    ],
    0.026,
    0.006,
    true,
  );
}

function kaze(m: Sculpt) {
  guardPose(m, 'relic', [-0.19, 0.12, 0.81], [0.12, 0.06, 0.2], 0.23, 2.1);
  const h = m.joint('relic.head.0'),
    b = m.joint('relic.spine.0'),
    sash = m.joint('relic.tail.0');
  m.resize(h, 1.19);
  h.remove(...h.children.filter((n) => n.position.y === 0.58));
  for (const n of h.children) if (n.userData.eye) m.resize(n, 1.08, 1.95, 1);
  const jade = 0x008468,
    green = 0x40dd76,
    dark = 0x083f48;
  sash.clear();
  m.plate(
    b,
    jade,
    [0, 0.638, -0.198],
    [
      [-0.27, 0.374],
      [0.27, 0.374],
      [0.218, -0.389],
      [0, -0.587],
      [-0.218, -0.389],
    ],
    0.119,
    0.023,
  );
  m.piping(
    b,
    cream,
    [
      [-0.172, 0.742, -0.284],
      [0.014, 0.835, -0.284],
      [0.134, 0.727, -0.284],
      [0.067, 0.586, -0.284],
      [-0.067, 0.536, -0.284],
      [-0.101, 0.415, -0.284],
    ],
    0.028,
  );
  // A shallow, upturned kasa with a gold binding. The eye slits remain free to blink.
  m.sweep(
    h,
    jade,
    [
      [0, 0.224, 0, 0.64, 0.64],
      [0, 0.27, 0, 0.65, 0.65],
      [0, 0.3, 0, 0.5, 0.5],
      [0, 0.43, 0, 0.27, 0.27],
      [0, 0.49, 0, 0.14, 0.14],
    ],
    false,
    24,
  );
  m.rim(h, gold, [0, 0.244, 0], 0.637, 0.016).rotation.x = Math.PI / 2;
  for (const s of sides) {
    const eye = m.eye(h, s, [s * 0.233, 0.175, 0.303]);
    m.oval(eye, ink, [0, 0, 0], [0.106, 0.103, 0.084], true);
    m.oval(eye, cream, [0, -0.006, 0.028], [0.098, 0.093, 0.076], true);
    m.oval(eye, green, [-s * 0.011, -0.009, 0.086], [0.061, 0.077, 0.039], true);
    m.oval(eye, ink, [-s * 0.017, -0.006, 0.11], [0.039, 0.062, 0.023], true);
    m.oval(eye, 0xffffff, [-s * 0.022 - 0.009, 0.024, 0.133], [0.017, 0.02, 0.009], true);
    const fore = m.joint('relic.forearmAttachments.' + (s < 0 ? 'L' : 'R'));
    m.sweep(
      fore,
      jade,
      [
        [0, -0.525, 0.01, 0.131, 0.147],
        [0, -0.636, 0.015, 0.211, 0.214],
        [0, -0.922, 0.014, 0.167, 0.17],
      ],
      false,
      8,
    );
    m.plate(
      fore,
      gold,
      [0, -0.673, 0.216],
      [
        [-0.119, 0.029],
        [0, -0.009],
        [0.119, 0.029],
        [0, -0.076],
      ],
      0.025,
      0.006,
      true,
    );
    m.sweep(h, green, [
      [s * 0.08, 0.44, 0, 0.066, 0.095],
      [s * 0.21, 0.53, -0.06, 0.094, 0.074],
      [s * 0.36, 0.64, -0.17, 0.055, 0.035],
      [s * 0.43, 0.74, -0.25, 0.004, 0.004],
    ]);
    m.plate(
      b,
      dark,
      [s * 0.24, 0.63, 0.21],
      mirror(
        [
          [-0.23, -0.22],
          [0.07, 0.31],
          [0.22, 0.27],
          [-0.08, -0.22],
        ],
        s,
      ),
      0.065,
    );
    m.piping(
      b,
      gold,
      [
        [s * 0.35, 0.95, 0.21],
        [s * 0.21, 0.74, 0.272],
        [s * 0.08, 0.52, 0.28],
      ],
      0.018,
    );
    m.sweep(
      m.joint(`relic.knee.${s < 0 ? 'L' : 'R'}.0`),
      jade,
      [
        [0, 0.015, 0.02, 0.125, 0.145],
        [0, -0.06, 0.025, 0.161, 0.16],
        [0, -0.43, 0.01, 0.105, 0.12],
      ],
      false,
      8,
    );
  }
  m.sweep(h, jade, [
    [0, 0.373, 0.011, 0.206, 0.188],
    [0, 0.489, 0.007, 0.163, 0.162],
    [0, 0.534, 0.008, 0.085, 0.091],
  ]);
  m.plate(
    h,
    dark,
    [0, -0.123, 0.248],
    [
      [-0.246, 0.13],
      [0, 0.159],
      [0.246, 0.13],
      [0.188, -0.085],
      [0, -0.19],
      [-0.188, -0.085],
    ],
    0.096,
    0.014,
  );
  m.piping(
    h,
    jade,
    [
      [-0.22, -0.04, 0.289],
      [0, -0.081, 0.318],
      [0.22, -0.04, 0.289],
    ],
    0.026,
  );
  m.sweep(
    b,
    jade,
    [
      [0, 0.927, 0.01, 0.26, 0.266],
      [0, 1.019, 0, 0.38, 0.333],
      [0, 1.145, -0.03, 0.32, 0.31],
    ],
    false,
    16,
  );
  m.sweep(sash, green, [
    [0, -0.02, 0, 0.056, 0.08],
    [-0.51, -0.116, -0.169, 0.103, 0.077],
    [-0.996, -0.026, -0.238, 0.073, 0.055],
    [-1.36, -0.178, -0.401, 0.005, 0.006],
  ]);
  m.sweep(sash, jade, [
    [0, 0, 0, 0.076, 0.11],
    [-0.36, 0.07, -0.11, 0.116, 0.084],
    [-0.76, 0.12, -0.2, 0.095, 0.058],
    [-1.1, 0.33, -0.29, 0.004, 0.004],
  ]);
  m.plate(
    b,
    dark,
    [0, 0.634, 0.259],
    [
      [-0.178, 0.11],
      [0.178, 0.11],
      [0.152, -0.118],
      [0, -0.198],
      [-0.152, -0.118],
    ],
    0.114,
  );
  m.oval(b, gold, [0, 0.494, 0.334], [0.102, 0.102, 0.04]);
  m.star(b, dark, [0, 0.494, 0.382], 0.079);
}

function titan(m: Sculpt) {
  guardPose(m, 'relic', [-0.21, 0.03, 0.66], [0.14, 0.11, 0.49], 0.157, 1.91);
  const b = m.joint('relic.spine.0'),
    h = m.joint('relic.head.0');
  m.resize(h, 1.2);
  const steel = 0x536989,
    slate = 0x263958,
    bronze = 0xda7940,
    fire = 0xffb338;
  m.plate(
    h,
    slate,
    [0, -0.136, 0.24],
    [
      [-0.24, 0.133],
      [0, 0.085],
      [0.24, 0.133],
      [0.18, -0.104],
      [0, -0.18],
      [-0.18, -0.104],
    ],
    0.115,
  );
  for (const n of h.children) if (n.userData.eye) m.resize(n, 1, 1.83, 1);
  const wheel = m.joint('relic.orbit.0');
  m.rim(wheel, bronze, [0, 0, -0.051], 0.409, 0.047);
  for (let i = 0; i < 6; i++) {
    const t = (i * Math.PI) / 3;
    m.plate(
      wheel,
      steel,
      [0.244 * Math.sin(t), 0.244 * Math.cos(t), -0.056],
      [
        [-0.049, -0.217],
        [0.049, -0.217],
        [0.089, 0.202],
        [-0.089, 0.202],
      ],
      0.088,
    ).rotation.z = -t;
  }
  m.oval(wheel, fire, [0, 0, -0.093], [0.164, 0.164, 0.091]);
  for (let i = -1; i <= 1; i++) m.oval(h, bronze, [i * 0.092, -0.142, 0.306], [0.023, 0.087 - Math.abs(i) * 0.023, 0.013], true);
  for (const s of sides) {
    const side = s < 0 ? 'L' : 'R';
    m.plate(
      h,
      steel,
      [s * 0.167, 0.204, 0.25],
      mirror(
        [
          [-0.15, 0.055],
          [0.179, 0.097],
          [0.188, 0.006],
          [-0.104, -0.07],
        ],
        s,
      ),
      0.117,
    );
    m.plate(
      b,
      slate,
      [s * 0.91, 1.35, 0.24],
      mirror(
        [
          [-0.37, 0.236],
          [0.275, 0.271],
          [0.445, 0.038],
          [0.31, -0.32],
          [-0.28, -0.27],
        ],
        s,
      ),
      0.164,
      0.024,
    );
    for (let i = -1; i <= 1; i++) {
      const x = s * 0.91 + i * 0.196;
      m.plate(
        b,
        bronze,
        [x, 1.716, -0.088],
        [
          [-0.085, -0.08],
          [-0.085, 0.058],
          [0.085, 0.058],
          [0.085, -0.08],
        ],
        0.64,
      );
      m.plate(
        b,
        fire,
        [x, 1.36, 0.337],
        [
          [-0.037, -0.138],
          [-0.037, 0.07],
          [0, 0.136],
          [0.037, 0.07],
          [0.037, -0.138],
        ],
        0.028,
        0.007,
        true,
      );
    }
    m.plate(
      b,
      steel,
      [s * 0.416, 0.858, 0.454],
      mirror(
        [
          [-0.18, 0.078],
          [0.17, 0.263],
          [0.385, 0.187],
          [0.233, -0.04],
          [-0.092, -0.139],
        ],
        s,
      ),
      0.122,
      0.027,
    );
    m.plate(
      b,
      bronze,
      [s * 0.43, 0.89, 0.548],
      mirror(
        [
          [-0.12, 0.034],
          [0.232, 0.17],
          [0.139, 0.069],
          [-0.1, -0.047],
        ],
        s,
      ),
      0.053,
      0.008,
      true,
    );
    const knee = m.joint(`relic.knee.${side}.0`);
    m.plate(
      knee,
      steel,
      [0, -0.096, 0.267],
      [
        [-0.243, 0.127],
        [0, 0.237],
        [0.243, 0.127],
        [0.2, -0.19],
        [0, -0.285],
        [-0.2, -0.19],
      ],
      0.136,
      0.034,
    );
    const foot = m.joint('relic.ankle.' + side + '.0');
    m.plate(
      foot,
      steel,
      [0, 0.077, 0.489],
      [
        [-0.28, 0.07],
        [-0.125, 0.163],
        [0.125, 0.163],
        [0.28, 0.07],
        [0.225, -0.073],
        [-0.225, -0.073],
      ],
      0.331,
      0.028,
    );
    m.plate(
      foot,
      bronze,
      [0, 0.086, 0.695],
      [
        [-0.203, 0.035],
        [0, 0.066],
        [0.203, 0.035],
        [0, -0.022],
      ],
      0.025,
      0.006,
      true,
    );
    m.plate(
      knee,
      bronze,
      [0, -0.076, 0.363],
      [
        [-0.11, 0],
        [0, 0.111],
        [0.11, 0],
        [0, -0.111],
      ],
      0.025,
      0.011,
      true,
    );
  }
}

/** Eyes stay children of the game's expression controls, including on blink frames. */
function pilot(m: Sculpt, space: boolean) {
  outfit(m, space ? 0xf8f2e7 : 0x663637, space ? 0x274367 : ink, space ? 0x36caf0 : gold, 1.38);
  const h = m.joint('head'),
    chest = m.joint('spine');
  h.remove(...h.children.filter((n) => n.position.y === -0.13));
  for (const s of sides) {
    const side = s < 0 ? 'left' : 'right';
    const eye = m.joint('eye-' + side);
    eye.clear();
    m.oval(eye, ink, [0, 0.004, 0.012], [0.079, 0.067, 0.038], true);
    m.oval(eye, cream, [0, 0, 0.025], [0.074, 0.057, 0.036], true);
    m.oval(eye, space ? 0x1475a5 : 0x85411d, [-s * 0.012, 0.001, 0.053], [0.046, 0.054, 0.018], true);
    m.oval(eye, ink, [-s * 0.015, 0.005, 0.064], [0.03, 0.04, 0.011], true);
    m.oval(eye, 0xffffff, [-s * 0.015 - 0.009, 0.025, 0.077], [0.012, 0.012, 0.005], true);
    m.sweep(
      h,
      ink,
      [
        [s * 0.032, 0.125, 0.244, 0.008, 0.008],
        [s * 0.115, 0.155, 0.233, 0.031, 0.03],
        [s * 0.209, 0.174, 0.184, 0.008, 0.008],
      ],
      true,
    );

    const fore = m.joint('elbow-' + side);
    m.sweep(
      fore,
      space ? 0x2678b9 : 0x633939,
      [
        [0, -0.044, 0, 0.155, 0.155],
        [0, -0.086, 0, 0.184, 0.184],
        [0, -0.297, 0, 0.153, 0.16],
      ],
      false,
      10,
    );
    m.rim(fore, space ? ice : gold, [0, -0.096, 0], 0.178, 0.018).rotation.x = Math.PI / 2;
  }
  m.piping(
    h,
    ink,
    [
      [-0.066, -0.13, 0.203],
      [0.006, -0.136, 0.204],
      [0.079, -0.106, 0.2],
    ],
    0.012,
  );
  return { h, chest };
}

function ace(m: Sculpt) {
  guardPose(m, 'vanguard', [0.21, 0.11, 0.53], [-0.38, 0.09, 0.95], 0, 3.48);
  const { h, chest } = pilot(m, false);
  chest.remove(...chest.children.filter((n) => n.position.z === 0.29 || n.position.z === 0.31 || n.position.z === 0.315));
  const leather = 0x613336,
    red = 0xe63d37;
  // A curled brim, a pinched crown and a five-point marshal's badge.
  const hat = h.children.find((n) => n.isObject3D && !n.name && n.children.length === 3 && n.position.y === 0.34);
  if (!hat) throw new Error('Ace lost his hat');
  hat.clear();
  m.oval(h, ink, [0, 0.068, -0.103], [0.28, 0.246, 0.212]);
  for (const s of sides) {
    const panel = m.joint('coat-' + (s < 0 ? 'left' : 'right'));
    m.piping(
      panel,
      leather,
      [
        [s * 0.133, 0.164, -0.046],
        [s * 0.151, -0.303, -0.055],
        [s * 0.147, -0.874, -0.064],
      ],
      0.036,
    );
    m.sweep(h, ink, [
      [s * 0.115, 0.14, -0.101, 0.11, 0.109],
      [s * 0.163, 0.003, -0.179, 0.105, 0.094],
      [s * 0.224, -0.112, -0.162, 0.007, 0.008],
    ]);
  }
  m.plate(
    chest,
    leather,
    [0, 0.618, -0.242],
    [
      [-0.418, 0.136],
      [0, 0.241],
      [0.418, 0.136],
      [0.34, 0.012],
      [0, -0.182],
      [-0.34, 0.012],
    ],
    0.078,
  );
  m.star(chest, gold, [0, 0.67, -0.307], 0.119, 5);
  m.sweep(chest, red, [
    [0, 0.868, -0.153, 0.191, 0.084],
    [0.288, 0.802, -0.275, 0.117, 0.081],
    [0.601, 0.871, -0.43, 0.006, 0.008],
  ]);
  m.sweep(
    hat,
    leather,
    [
      [-0.576, 0.188, 0, 0.009, 0.11],
      [-0.503, 0.076, 0, 0.035, 0.242],
      [-0.36, 0.011, 0, 0.043, 0.368],
      [0, -0.028, 0, 0.044, 0.465],
      [0.36, 0.011, 0, 0.043, 0.368],
      [0.503, 0.076, 0, 0.035, 0.242],
      [0.576, 0.188, 0, 0.009, 0.11],
    ],
    false,
    24,
  );
  m.sweep(
    hat,
    0xf19438,
    [
      [0, 0.001, 0, 0.354, 0.32],
      [0, 0.236, 0, 0.288, 0.244],
      [0, 0.286, -0.02, 0.268, 0.225],
    ],
    false,
    16,
  );
  m.sweep(
    hat,
    leather,
    [
      [0, 0.046, 0, 0.362, 0.332],
      [0, 0.137, 0, 0.331, 0.304],
    ],
    true,
    16,
  );
  m.star(hat, gold, [0, 0.135, 0.332], 0.116, 5);
  m.sweep(chest, red, [
    [0, 0.738, 0.065, 0.244, 0.21],
    [0, 0.848, 0.02, 0.372, 0.32],
    [0, 0.932, -0.033, 0.303, 0.276],
  ]);
  m.plate(
    chest,
    red,
    [0, 0.738, 0.326],
    [
      [-0.225, 0.14],
      [0.21, 0.128],
      [0.067, -0.164],
      [-0.109, -0.065],
    ],
    0.039,
  );
  for (const s of sides) {
    m.plate(
      chest,
      0x4ec9ce,
      [s * 0.271, 0.594, 0.226],
      mirror(
        [
          [-0.164, 0.2],
          [0.007, 0.273],
          [0.139, 0.183],
          [0.009, -0.14],
        ],
        s,
      ),
      0.09,
      0.018,
    );
    m.sweep(chest, leather, [
      [s * 0.268, 0.068, 0.078, 0.1, 0.21],
      [s * 0.306, 0.315, 0.052, 0.126, 0.246],
      [s * 0.361, 0.691, 0.011, 0.128, 0.26],
      [s * 0.285, 0.845, -0.01, 0.095, 0.214],
    ]);
  }
  m.star(chest, gold, [0.286, 0.639, 0.324], 0.124, 5);
  m.piping(
    chest,
    leather,
    [
      [-0.304, 0.146, 0.286],
      [-0.067, 0.303, 0.331],
      [0.164, 0.496, 0.323],
    ],
    0.063,
    false,
  );
  for (let i = 0; i < 4; i++)
    m.oval(chest, gold, [-0.246 + i * 0.096, 0.181 + i * 0.073, 0.367 + (i ? 0.02 : 0)], [0.022, 0.035, 0.02], true);
  for (const s of sides) m.oval(m.joint('shoulder-' + (s < 0 ? 'left' : 'right')), leather, [0, 0.008, 0], [0.214, 0.155, 0.217]);
}

function nova(m: Sculpt) {
  guardPose(m, 'vanguard', [-0.27, 0.14, 0.87], [0.26, 0.19, 0.67], 0, 3.78);
  const { h, chest } = pilot(m, true);
  h.remove(...h.children.filter((n) => n.position.y === 0.135 || n.position.y === 0.255));
  m.sweep(h, ink, [
    [-0.231, 0.047, 0.041, 0.069, 0.073],
    [-0.211, 0.212, 0.06, 0.121, 0.145],
    [-0.116, 0.293, 0.091, 0.147, 0.176],
    [0.121, 0.248, 0.116, 0.097, 0.117],
    [0.263, 0.15, 0.18, 0.008, 0.008],
  ]);
  const navy = 0x17335d,
    cyan = 0x37dafe;
  m.sweep(h, navy, [
    [-0.19, 0.208, 0.095, 0.11, 0.086],
    [-0.049, 0.33, 0.063, 0.17, 0.141],
    [0.15, 0.415, -0.096, 0.131, 0.085],
    [0.31, 0.436, -0.298, 0.003, 0.003],
  ]);
  m.sweep(
    h,
    0x38457a,
    [
      [-0.176, 0.245, 0.144, 0.045, 0.049],
      [-0.017, 0.34, 0.177, 0.058, 0.048],
      [0.12, 0.439, 0.067, 0.022, 0.033],
      [0.241, 0.485, -0.091, 0.004, 0.004],
    ],
    true,
  );
  for (const s of sides) {
    const side = s < 0 ? 'left' : 'right';
    m.rim(h, cream, [s * 0.378, 0.043, -0.029], 0.11, 0.029).rotation.y = Math.PI / 2;
    m.sweep(h, cyan, [
      [s * 0.329, 0.08, -0.084, 0.056, 0.071],
      [s * 0.361, 0.164, -0.222, 0.056, 0.055],
      [s * 0.35, 0.268, -0.419, 0.003, 0.003],
    ]);
    const pod = m.joint('shoulder-' + side);
    m.sweep(pod, navy, [
      [0, -0.174, 0, 0.173, 0.181],
      [0, -0.085, 0, 0.23, 0.232],
      [0, 0.053, 0, 0.196, 0.208],
    ]);
    m.oval(pod, cream, [0, 0.07, 0], [0.24, 0.186, 0.244]);
    m.rim(pod, cyan, [0, 0.006, 0], 0.227, 0.025).rotation.x = Math.PI / 2;
    m.plate(
      chest,
      navy,
      [s * 0.274, 0.603, 0.206],
      mirror(
        [
          [-0.059, -0.115],
          [0.029, 0.204],
          [0.123, 0.246],
          [0.057, -0.097],
          [0.003, -0.227],
        ],
        s,
      ),
      0.099,
    );
  }
  for (const s of sides) {
    m.sweep(chest, navy, [
      [s * 0.206, 0.71, -0.298, 0.149, 0.164],
      [s * 0.342, 0.452, -0.399, 0.157, 0.167],
      [s * 0.387, 0.181, -0.44, 0.105, 0.106],
    ]);
    m.rim(chest, cyan, [s * 0.384, 0.182, -0.44], 0.097, 0.026).rotation.x = Math.PI / 2;
  }
  m.oval(chest, navy, [0, 0.599, 0.343], [0.121, 0.121, 0.053]);
  m.star(chest, cyan, [0, 0.599, 0.402], 0.099);
}

function shade(m: Sculpt) {
  guardPose(m, 'vanguard', [0.28, 0.33, 0.37], [-0.4, 0.11, 0.5], 0, 2.25);
  const h = m.joint('head'),
    b = m.joint('spine'),
    cape = m.joint('cloak-follow');
  outfit(m, 0x362254, ink, 0xff4aab, 1.21);
  h.remove(...h.children.filter((n) => n.position.z === 0.3));
  const plum = 0x392065,
    violet = 0x7142cb,
    rose = 0xff419e;
  m.plate(
    cape,
    plum,
    [0, -0.594, -0.041],
    [
      [-0.377, 0.493],
      [0, 0.383],
      [0.377, 0.493],
      [0.202, -0.018],
      [0, -0.659],
      [-0.202, -0.018],
    ],
    0.081,
  );
  m.star(cape, rose, [0, -0.493, -0.109], 0.172);
  m.sweep(h, violet, [
    [0, -0.11, -0.096, 0.316, 0.245],
    [0, 0.133, -0.077, 0.394, 0.34],
    [0, 0.327, -0.085, 0.326, 0.31],
    [0, 0.483, -0.2, 0.16, 0.196],
    [0, 0.544, -0.45, 0.047, 0.06],
    [0, 0.458, -0.563, 0.005, 0.005],
  ]);
  for (const s of sides) {
    m.sweep(h, plum, [
      [s * 0.06, 0.302, 0.233, 0.044, 0.06],
      [s * 0.246, 0.209, 0.216, 0.108, 0.1],
      [s * 0.308, 0.023, 0.169, 0.102, 0.121],
      [s * 0.215, -0.242, 0.094, 0.046, 0.053],
    ]);
    m.sweep(cape, plum, [
      [s * 0.231, 0.041, 0.01, 0.19, 0.114],
      [s * 0.429, -0.426, -0.084, 0.238, 0.15],
      [s * 0.661, -0.906, -0.202, 0.19, 0.086],
      [s * 0.883, -1.247, -0.129, 0.006, 0.008],
    ]);
    const eye = m.eye(h, s, [s * 0.098, 0.034, 0.324]);
    m.plate(
      eye,
      0xff89eb,
      [0, 0, 0],
      mirror(
        [
          [-0.063, -0.006],
          [0.089, 0.042],
          [0.063, -0.02],
          [-0.028, -0.035],
        ],
        s,
      ),
      0.016,
      0.003,
      true,
    );
    m.sweep(b, plum, [
      [s * 0.129, 0.214, 0.216, 0.07, 0.044],
      [s * 0.267, 0.483, 0.204, 0.115, 0.085],
      [s * 0.361, 0.772, 0.142, 0.153, 0.098],
    ]);
    m.plate(
      b,
      violet,
      [s * 0.42, 0.727, 0.067],
      mirror(
        [
          [-0.122, 0.119],
          [0.337, 0.221],
          [0.222, -0.009],
          [0.016, -0.126],
        ],
        s,
      ),
      0.291,
      0.023,
    );
  }
  m.sweep(b, rose, [
    [0, 0.795, 0.03, 0.26, 0.28],
    [0, 0.917, 0.003, 0.433, 0.326],
    [0, 1.092, -0.035, 0.366, 0.32],
  ]);
  m.sweep(cape, rose, [
    [0.21, -0.02, 0, 0.104, 0.097],
    [0.532, 0.033, -0.064, 0.144, 0.069],
    [0.856, 0.249, -0.081, 0.095, 0.056],
    [1.173, 0.188, -0.203, 0.005, 0.005],
  ]);
  m.plate(
    h,
    plum,
    [0, -0.14, 0.265],
    [
      [-0.219, 0.097],
      [0, 0.11],
      [0.219, 0.097],
      [0.125, -0.08],
      [0, -0.142],
      [-0.125, -0.08],
    ],
    0.093,
  );
  m.star(b, cream, [0.226, 0.668, 0.334], 0.103);
}

function rex(m: Sculpt) {
  guardPose(m, 'vanguard', [-0.34, 0.17, 0.79], [-0.21, 0.16, 1.24], 0, 4.4);
  const h = m.joint('head'),
    b = m.joint('spine'),
    tail = m.joint('tail');
  outfit(m, 0x0c765b, ink, 0xff8b34, 1.43);
  h.remove(...h.children.filter((n) => [0.28, 0.343, 0.29].includes(n.position.z)));
  const mint = 0x38cc90,
    green = 0x08705b,
    orange = 0xff7834;
  for (const s of sides) {
    const eye = m.eye(h, s, [s * 0.233, 0.175, 0.303]);
    m.oval(eye, ink, [0, 0, 0], [0.106, 0.103, 0.084], true);
    m.oval(eye, cream, [0, -0.006, 0.028], [0.098, 0.093, 0.076], true);
    m.oval(eye, green, [-s * 0.011, -0.009, 0.086], [0.061, 0.077, 0.039], true);
    m.oval(eye, ink, [-s * 0.017, -0.006, 0.11], [0.039, 0.062, 0.023], true);
    m.oval(eye, 0xffffff, [-s * 0.022 - 0.009, 0.024, 0.133], [0.017, 0.02, 0.009], true);
    m.sweep(h, green, [
      [s * 0.081, 0.199, 0.303, 0.014, 0.01],
      [s * 0.254, 0.266, 0.282, 0.071, 0.092],
      [s * 0.369, 0.302, 0.099, 0.004, 0.004],
    ]);
    m.piping(
      h,
      ink,
      [
        [s * 0.285, -0.105, 0.198],
        [s * 0.312, -0.125, 0.372],
        [s * 0.275, -0.132, 0.519],
        [s * 0.209, -0.139, 0.575],
        [0, -0.145, 0.595],
      ],
      0.027,
    );
    for (let i = 0; i < 3; i++) {
      const x = s * (0.068 + i * 0.095),
        z = 0.6 - i * i * 0.014;
      m.sweep(
        h,
        cream,
        [
          [x, -0.131, z, 0.039, 0.024],
          [x, -0.166, z, 0.033, 0.024],
          [x, -0.219 + (i % 2) * 0.031, z - 0.006, 0.002, 0.002],
        ],
        true,
      );
      m.oval(h, green, [s * 0.299, -0.024 + i * 0.017, 0.221 + i * 0.077], [0.016, 0.019 + i * 0.007, 0.023 + i * 0.007], true);
    }
    m.sweep(m.joint('shoulder-' + (s < 0 ? 'left' : 'right')), mint, [
      [0, -0.27, 0, 0.132, 0.127],
      [0, -0.011, 0, 0.233, 0.221],
      [0, 0.134, 0, 0.146, 0.15],
    ]);
  }
  for (let i = 0; i < 3; i++) {
    const z = 0.142 - i * 0.185;
    m.sweep(h, orange, [
      [0, 0.211, z, 0.091, 0.118],
      [0, 0.36, z - 0.046, 0.075, 0.103],
      [0, 0.523 - i * 0.033, z - 0.14, 0.006, 0.009],
    ]);
    m.piping(
      b,
      0xffbf54,
      [
        [-0.22, 0.297 - i * 0.142, 0.36],
        [0, 0.264 - i * 0.142, 0.381],
        [0.22, 0.297 - i * 0.142, 0.36],
      ],
      0.019,
    );
    m.sweep(tail, orange, [
      [0.223 + i * 0.253, -0.243 - i * 0.082, -0.517 - i * 0.151, 0.075, 0.094],
      [0.216 + i * 0.252, -0.019 - i * 0.098, -0.613 - i * 0.151, 0.006, 0.006],
    ]);
  }
}

function blaze(m: Sculpt) {
  const h = m.joint('head'),
    b = m.joint('spine'),
    tail = m.joint('tail');
  outfit(m, 0x732539, ink, 0xffad39, 1.55, 0.245);
  h.clear();
  tail.clear();
  // Keep the hips, neck and moving joints. Replace the entire coat, including the
  // old flat mane panels and buckle, so no second skin breaks through on a turn.
  b.remove(...b.children.filter((part) => part.type === 'Mesh' && part.position.y >= 0 && part.position.y < 0.9));
  m.sweep(
    b,
    0xf14928,
    [
      [0, 0.015, 0, 0.324, 0.229],
      [0, 0.198, 0, 0.351, 0.246],
      [0, 0.381, 0.006, 0.407, 0.26],
      [0, 0.593, 0.009, 0.485, 0.281],
      [0, 0.737, 0, 0.528, 0.271],
      [0, 0.863, 0, 0.417, 0.216],
      [0, 0.97, 0, 0.192, 0.148],
    ],
    false,
    28,
  );
  const lead = m.joint('shoulder-left'),
    guard = m.joint('shoulder-right');
  const leadElbow = m.joint('elbow-left'),
    guardElbow = m.joint('elbow-right');
  const guardPaw = m.joint('wrist-right');
  const legs = ['left', 'right'].map((side) => ({
    hip: m.joint('hip-' + side),
    knee: m.joint('knee-' + side),
    boot: m.joint('ankle-' + side),
  }));
  m.readyPose((time) => {
    const bounce = Math.sin(time * 3.6);
    lead.rotation.x = 0.18 + 0.05 * bounce;
    lead.rotation.z = -0.35;
    guard.rotation.x = -0.12;
    guard.rotation.z = 0.34;
    leadElbow.rotation.x = -0.74 - 0.07 * bounce;
    guardElbow.rotation.x = -1.66 + 0.08 * bounce;
    guardPaw.rotation.x = 1.13;
    guardPaw.rotation.y = -0.32;
    guardPaw.rotation.z = 0.38;
    for (const [i, leg] of legs.entries()) {
      const step = i ? 0.095 : -0.095;
      leg.boot.rotation.y = i ? 0.16 : -0.23;
      leg.hip.rotation.x -= 0.145 + step;
      leg.knee.rotation.x += 0.29;
      leg.boot.rotation.x -= 0.145 - step;
    }
    b.rotation.y -= 0.14;
    h.rotation.y -= 0.092;
    h.rotation.z -= 0.055;
    tail.rotation.x -= 0.14 + 0.07 * bounce;
  });
  const rufous = 0xf14c27;
  m.oval(h, rufous, [0, 0.028, -0.008], [0.357, 0.313, 0.303]);
  m.oval(h, cream, [0, -0.113, 0.18], [0.251, 0.14, 0.153]);
  m.oval(h, ink, [0, -0.144, 0.315], [0.111, 0.046, 0.016], true);
  m.oval(h, 0xff7562, [0.017, -0.165, 0.327], [0.053, 0.017, 0.009], true);
  for (const s of sides) {
    m.oval(h, cream, [s * 0.076, -0.079, 0.271], [0.115, 0.079, 0.09], true);
    m.oval(h, 0x953e25, [s * 0.154, -0.071, 0.333], [0.008, 0.008, 0.006], true);
    m.oval(h, 0x953e25, [s * 0.121, -0.097, 0.35], [0.006, 0.006, 0.005], true);
  }
  m.oval(h, 0x291d31, [0, -0.026, 0.362], [0.069, 0.049, 0.041], true);
  m.oval(h, 0x846674, [-0.01, -0.008, 0.397], [0.029, 0.009, 0.005], true);
  const red = 0xe03724,
    amber = 0xff912b;
  for (const s of sides) {
    const eye = m.eye(h, s, [s * 0.137, 0.068, 0.251]);
    eye.rotation.z = s * 0.18;
    eye.rotation.y = s * 0.36;
    m.oval(eye, ink, [0, 0, 0.002], [0.113, 0.097, 0.04], true);
    m.oval(eye, cream, [0, -0.002, 0.009], [0.105, 0.088, 0.04], true);
    m.oval(eye, 0xd95913, [-s * 0.012, -0.005, 0.033], [0.063, 0.077, 0.021], true);
    m.oval(eye, ink, [-s * 0.017, 0.003, 0.046], [0.046, 0.061, 0.014], true);
    m.oval(eye, cream, [-s * 0.014 - 0.013, 0.031, 0.059], [0.02, 0.022, 0.009], true);
    m.sweep(h, ink, [
      [s * 0.023, 0.113, 0.296, 0.014, 0.014],
      [s * 0.139, 0.154, 0.272, 0.031, 0.033],
      [s * 0.264, 0.175, 0.179, 0.004, 0.005],
    ]);
    m.sweep(h, red, [
      [s * 0.144, 0.122, 0.006, 0.155, 0.113],
      [s * 0.26, 0.306, -0.028, 0.149, 0.105],
      [s * 0.395, 0.513, -0.082, 0.063, 0.055],
      [s * 0.438, 0.601, -0.125, 0.003, 0.003],
    ]);
    m.sweep(
      h,
      0x412038,
      [
        [s * 0.236, 0.223, 0.071, 0.077, 0.04],
        [s * 0.291, 0.329, 0.059, 0.089, 0.042],
        [s * 0.383, 0.499, -0.012, 0.011, 0.007],
      ],
      true,
    );
    m.sweep(
      h,
      0xff9970,
      [
        [s * 0.255, 0.246, 0.104, 0.042, 0.02],
        [s * 0.288, 0.305, 0.103, 0.046, 0.021],
        [s * 0.353, 0.429, 0.042, 0.002, 0.002],
      ],
      true,
    );
    m.sweep(h, red, [
      [s * 0.198, 0.042, 0.083, 0.154, 0.125],
      [s * 0.33, 0.071, 0.102, 0.081, 0.071],
      [s * 0.438, 0.138, 0.041, 0.004, 0.003],
    ]);
    m.sweep(h, cream, [
      [s * 0.093, -0.139, 0.202, 0.111, 0.074],
      [s * 0.245, -0.103, 0.168, 0.135, 0.085],
      [s * 0.381, -0.045, 0.126, 0.073, 0.06],
      [s * 0.47, 0.047, 0.034, 0.004, 0.004],
    ]);
    m.sweep(h, amber, [
      [s * 0.208, -0.159, 0.12, 0.071, 0.094],
      [s * 0.295, -0.18, 0.128, 0.067, 0.067],
      [s * 0.431, -0.145, 0.041, 0.005, 0.005],
    ]);
    m.sweep(b, amber, [
      [s * 0.084, 0.625, 0.235, 0.137, 0.059],
      [s * 0.282, 0.815, 0.184, 0.149, 0.093],
      [s * 0.546, 1.029, -0.071, 0.01, 0.01],
    ]);
  }
  for (const s of sides) {
    m.sweep(b, amber, [
      [s * 0.046, 0.888, -0.133, 0.169, 0.147],
      [s * 0.258, 0.805, -0.232, 0.163, 0.126],
      [s * 0.569, 0.927, -0.235, 0.008, 0.006],
    ]);
    m.sweep(b, cream, [
      [s * 0.015, 0.797, -0.211, 0.116, 0.089],
      [s * 0.116, 0.664, -0.254, 0.112, 0.091],
      [s * 0.009, 0.495, -0.322, 0.007, 0.007],
    ]);
  }
  for (const s of sides) {
    m.sweep(b, cream, [
      [s * 0.125, 0.87, 0.18, 0.134, 0.092],
      [s * 0.158, 0.783, 0.225, 0.125, 0.105],
      [s * 0.172, 0.693, 0.257, 0.074, 0.072],
      [s * 0.196, 0.596, 0.3, 0.002, 0.003],
    ]);
  }
  m.sweep(
    b,
    cream,
    [
      [0, 0.892, 0.216, 0.203, 0.086],
      [0, 0.739, 0.258, 0.188, 0.121],
      [0, 0.583, 0.28, 0.132, 0.071],
      [0.04, 0.434, 0.319, 0.003, 0.004],
    ],
    false,
    20,
  );
  m.sweep(tail, red, [
    [0, 0, -0.04, 0.094, 0.092],
    [-0.16, -0.162, -0.217, 0.125, 0.11],
    [-0.339, -0.228, -0.32, 0.09, 0.103],
    [-0.636, -0.223, -0.346, 0.237, 0.206],
    [-0.877, -0.052, -0.29, 0.282, 0.213],
    [-1.021, 0.235, -0.291, 0.184, 0.134],
    [-0.891, 0.591, -0.293, 0.005, 0.008],
  ]);
  m.sweep(tail, amber, [
    [-0.94, 0.008, -0.214, 0.168, 0.101],
    [-1.071, 0.173, -0.183, 0.153, 0.097],
    [-1.128, 0.414, -0.214, 0.03, 0.04],
    [-1.055, 0.55, -0.235, 0.004, 0.004],
  ]);
  for (const s of sides) {
    const side = s < 0 ? 'left' : 'right';
    const thigh = m.joint('hip-' + side);
    const shin = m.joint('knee-' + side);
    thigh.remove(...thigh.children.filter((part) => part.type === 'Mesh' && part.position.y > -0.4));
    m.sweep(
      thigh,
      red,
      [
        [0, 0.037, 0, 0.159, 0.17],
        [0, -0.163, 0.016, 0.208, 0.2],
        [0, -0.31, 0.013, 0.185, 0.164],
        [0, -0.427, 0, 0.159, 0.145],
        [0, -0.485, 0, 0.129, 0.12],
      ],
      false,
      20,
    );
    m.sweep(
      thigh,
      0x562638,
      [
        [0, -0.361, 0.009, 0.18, 0.171],
        [0, -0.421, 0, 0.176, 0.163],
        [0, -0.495, 0, 0.159, 0.153],
      ],
      false,
      20,
    );
    m.oval(shin, 0x572339, [0, -0.025, 0.127], [0.183, 0.174, 0.112]);
    m.plate(
      shin,
      amber,
      [0, -0.029, 0.239],
      [
        [-0.124, 0.066],
        [0, 0.119],
        [0.124, 0.066],
        [0.092, -0.046],
        [0, -0.111],
        [-0.092, -0.046],
      ],
      0.026,
      0.013,
      true,
    );
    const paw = m.joint('wrist-' + side);
    const sleeve = m.joint('elbow-' + side);
    paw.clear();
    sleeve.remove(...sleeve.children.filter((n) => n !== paw));
    m.sweep(sleeve, 0x352536, [
      [0, 0.033, 0, 0.141, 0.146],
      [0, -0.118, 0, 0.203, 0.213],
      [0, -0.28, 0, 0.219, 0.221],
      [0, -0.396, 0.011, 0.169, 0.165],
    ]);
    m.sweep(sleeve, amber, [
      [0, -0.053, 0, 0.202, 0.21],
      [0, -0.077, 0, 0.222, 0.227],
      [0, -0.134, 0, 0.218, 0.225],
    ]);
    m.oval(paw, ink, [0, -0.071, 0.041], [0.199, 0.171, 0.19]);
    m.oval(paw, 0x392738, [-s * 0.151, -0.083, 0.109], [0.085, 0.119, 0.085]);
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.109;
      m.oval(paw, 0x552839, [x, -0.117, 0.165], [0.074, 0.086, 0.081]);
      m.sweep(
        paw,
        amber,
        [
          [x, -0.097, 0.201, 0.049, 0.053],
          [x, -0.153, 0.243, 0.047, 0.05],
          [x * 1.03, -0.237, 0.263, 0.031, 0.035],
          [x * 1.04, -0.329 + Math.abs(i) * 0.035, 0.245, 0.002, 0.002],
        ],
        true,
      );
    }
  }
  // A flame swept back from the brow. Its outer curl breaks the silhouette.
  m.sweep(
    h,
    amber,
    [
      [-0.066, 0.187, 0.18, 0.026, 0.035],
      [-0.042, 0.251, 0.163, 0.079, 0.064],
      [-0.051, 0.331, 0.11, 0.126, 0.103],
      [0.001, 0.407, 0.072, 0.132, 0.098],
      [0.085, 0.472, 0.022, 0.095, 0.077],
      [0.16, 0.548, -0.046, 0.041, 0.039],
      [0.175, 0.632, -0.101, 0.003, 0.004],
    ],
    false,
    20,
  );
  m.sweep(h, 0xffc644, [
    [-0.108, 0.27, 0.14, 0.052, 0.04],
    [-0.149, 0.367, 0.107, 0.077, 0.071],
    [-0.151, 0.454, 0.037, 0.049, 0.047],
    [-0.095, 0.509, -0.033, 0.003, 0.003],
  ]);
  // The sash and its buckle follow the waist, clear of the turning shoulders.
  m.sweep(
    b,
    0x501f30,
    [
      [0, -0.046, 0, 0.34, 0.252],
      [0, 0.03, 0, 0.411, 0.292],
      [0, 0.135, 0, 0.38, 0.268],
      [0, 0.15, 0, 0.34, 0.252],
    ],
    false,
    24,
  );
  m.sweep(
    b,
    gold,
    [
      [0, 0.041, 0, 0.407, 0.289],
      [0, 0.066, 0, 0.409, 0.291],
      [0, 0.098, 0, 0.4, 0.288],
    ],
    true,
    28,
  );
  m.oval(b, ink, [0, 0.055, 0.286], [0.144, 0.144, 0.037]);
  m.rim(b, gold, [0, 0.055, 0.317], 0.119, 0.02);
  m.plate(
    b,
    amber,
    [0, 0.062, 0.336],
    [
      [-0.075, -0.008],
      [-0.052, 0.036],
      [-0.027, 0.003],
      [0.022, 0.091],
      [0.048, 0.017],
      [0.067, 0.039],
      [0.07, -0.028],
      [0.029, -0.081],
      [-0.027, -0.081],
    ],
    0.009,
    0.004,
    true,
  );
  for (const s of sides) {
    const upper = m.joint('shoulder-' + (s < 0 ? 'left' : 'right'));
    upper.remove(...upper.children.filter((part) => part.type === 'Mesh'));
    m.sweep(
      upper,
      0xf45130,
      [
        [0, 0.122, 0, 0.051, 0.049],
        [0, 0.087, 0, 0.141, 0.144],
        [0, 0.022, 0, 0.187, 0.186],
        [0, -0.073, 0, 0.193, 0.196],
        [0, -0.188, 0, 0.163, 0.167],
        [0, -0.334, 0, 0.148, 0.146],
        [0, -0.482, 0, 0.119, 0.122],
      ],
      false,
      20,
    );
    m.sweep(upper, 0x8f2833, [
      [0, -0.09, 0, 0.198, 0.208],
      [0, -0.155, 0, 0.205, 0.211],
      [0, -0.257, 0, 0.18, 0.18],
    ]);
    m.sweep(upper, amber, [
      [0, -0.14, 0, 0.208, 0.213],
      [0, -0.175, 0, 0.211, 0.216],
      [0, -0.192, 0, 0.202, 0.208],
    ]);
    m.sweep(b, 0xad2429, [
      [s * 0.302, 0.125, 0.088, 0.069, 0.097],
      [s * 0.325, 0.282, 0.129, 0.082, 0.105],
      [s * 0.374, 0.418, 0.179, 0.052, 0.072],
      [s * 0.406, 0.563, 0.168, 0.004, 0.005],
    ]);
  }
  m.sweep(tail, 0xffca45, [
    [-0.885, 0.011, -0.114, 0.085, 0.058],
    [-0.921, 0.177, -0.14, 0.111, 0.085],
    [-0.906, 0.292, -0.188, 0.062, 0.052],
    [-0.806, 0.443, -0.211, 0.004, 0.005],
  ]);
}

function grim(m: Sculpt) {
  guardPose(m, 'wildform', [0.11, 0.18, 0.44], [-0.21, 0.11, 0.84], 0.13, 2.84);
  const h = m.joint('head-0'),
    b = m.joint('body');
  m.resize(h, 1.12);
  const violet = 0x562c87;
  for (const s of sides) {
    m.oval(h, violet, [s * 0.159, -0.219, 0.708], [0.081, 0.055, 0.034], true).rotation.z = s * 0.37;
    m.sweep(
      h,
      gold,
      [
        [s * 0.576, 0.41, -0.067, 0.252, 0.248],
        [s * 0.704, 0.488, -0.077, 0.229, 0.233],
      ],
      true,
    );
    m.sweep(h, violet, [
      [s * 0.521, 0.061, 0.117, 0.132, 0.159],
      [s * 0.787, 0.019, 0.116, 0.163, 0.115],
      [s * 1.018, 0.166, 0.007, 0.006, 0.006],
    ]);
    m.sweep(b, violet, [
      [s * 0.737, 1.867, 0.178, 0.212, 0.12],
      [s * 0.504, 1.711, 0.514, 0.157, 0.131],
      [s * 0.073, 1.47, 0.63, 0.11, 0.065],
    ]);
    const foot = m.joint('ankle' + (s < 0 ? 'L' : 'R'));
    foot.clear();
    m.sweep(foot, 0x372254, [
      [0, -0.232, 0.104, 0.28, 0.347],
      [0, -0.077, 0.09, 0.302, 0.361],
      [0, 0.112, 0.012, 0.19, 0.21],
    ]);
    for (const toe of sides) m.oval(foot, 0x49286b, [toe * 0.125, -0.107, 0.333], [0.147, 0.147, 0.169]);
  }
  for (const s of sides)
    m.sweep(b, violet, [
      [s * 0.668, 1.748, -0.248, 0.203, 0.144],
      [s * 0.392, 1.561, -0.56, 0.136, 0.112],
      [0, 1.399, -0.671, 0.104, 0.087],
    ]);
  m.rim(h, gold, [0, -0.365, 0.733], 0.124, 0.032);
  m.sweep(h, violet, [
    [-0.086, 0.505, 0.062, 0.234, 0.192],
    [0.026, 0.694, 0.089, 0.21, 0.154],
    [0.211, 0.804, 0.017, 0.077, 0.084],
    [0.372, 0.886, -0.138, 0.005, 0.005],
  ]);
  m.plate(
    b,
    gold,
    [0, 1.48, 0.698],
    [
      [0, 0.179],
      [0.166, 0.012],
      [0, -0.192],
      [-0.166, 0.012],
    ],
    0.072,
  );
  m.oval(b, violet, [0, 1.486, 0.747], [0.078, 0.111, 0.028], true);
}

function comet(m: Sculpt) {
  guardPose(m, 'wildform', [-0.24, 0.12, 1.28], [0.1, 0.23, 0.56], 0.174, 4.8);
  const h = m.joint('head-0'),
    b = m.joint('body');
  m.resize(h, 1.13);
  const navy = 0x213755,
    coral = 0xff614a;
  for (const s of sides) {
    m.oval(h, navy, [s * 0.496, 0.375, -0.021], [0.205, 0.221, 0.16]);
    m.oval(h, coral, [s * 0.5, 0.39, 0.073], [0.132, 0.127, 0.089], true);
    m.oval(h, 0xffb69b, [s * 0.34, -0.151, 0.49], [0.091, 0.045, 0.023], true);
    const ankle = m.joint('ankle' + (s < 0 ? 'L' : 'R'));
    ankle.clear();
    m.oval(ankle, navy, [0, -0.046, 0.126], [0.261, 0.177, 0.334]);
    m.oval(ankle, coral, [0, -0.076, 0.232], [0.275, 0.166, 0.322]);
    m.sweep(
      ankle,
      cream,
      [
        [0, -0.234, 0.169, 0.252, 0.37],
        [0, -0.174, 0.167, 0.294, 0.41],
      ],
      false,
      20,
    );
    m.piping(
      ankle,
      cream,
      [
        [-0.196, -0.026, 0.393],
        [0, 0.03, 0.484],
        [0.196, -0.026, 0.393],
      ],
      0.031,
    );
    m.sweep(b, navy, [
      [s * 0.342, 1.527, -0.441, 0.183, 0.153],
      [s * 0.595, 1.328, -0.61, 0.113, 0.096],
      [s * 0.747, 1.494, -0.683, 0.007, 0.007],
    ]);
  }
  m.rim(b, navy, [0, 1.455, -0.906], 0.177, 0.034);
  m.oval(b, 0x399edb, [0, 1.455, -0.91], [0.151, 0.151, 0.041], true);
  m.star(b, cream, [0, 1.46, -0.953], 0.083);
  m.sweep(b, coral, [
    [0, 1.714, 0.06, 0.347, 0.393],
    [0, 1.829, 0.042, 0.49, 0.428],
    [0, 1.914, 0.01, 0.443, 0.372],
  ]);
  m.oval(b, navy, [0, 1.406, 0.429], [0.227, 0.227, 0.067]);
  m.rim(b, cream, [0, 1.406, 0.468], 0.21, 0.022);
  m.star(b, gold, [0, 1.411, 0.507], 0.163, 5);
  m.sweep(h, coral, [
    [0.291, 0.632, -0.169, 0.155, 0.148],
    [0.584, 0.795, -0.32, 0.109, 0.103],
    [0.845, 0.932, -0.536, 0.007, 0.007],
  ]);
}

function frost(m: Sculpt) {
  guardPose(m, 'wildform', [0.09, 0.14, 0.43], [-0.27, 0.2, 1.1], 0.18, 2.35);
  const h = m.joint('head-0'),
    b = m.joint('body');
  m.resize(h, 1.12);
  const snow = 0xf2fcff,
    blue = 0x3d9ad4;
  for (const s of sides) {
    m.sweep(h, snow, [
      [s * 0.408, 0.029, 0.379, 0.148, 0.11],
      [s * 0.594, -0.095, 0.423, 0.185, 0.157],
      [s * 0.782, -0.167, 0.383, 0.116, 0.105],
      [s * 0.954, -0.049, 0.262, 0.005, 0.005],
    ]);
    m.sweep(h, snow, [
      [s * 0.431, -0.141, 0.337, 0.139, 0.113],
      [s * 0.526, -0.314, 0.419, 0.148, 0.113],
      [s * 0.732, -0.432, 0.344, 0.005, 0.005],
    ]);
    const hand = m.joint('wrist' + (s < 0 ? 'L' : 'R'));
    const foot = m.joint('ankle' + (s < 0 ? 'L' : 'R'));
    foot.clear();
    m.oval(foot, 0x98cbdd, [0, -0.067, 0.121], [0.321, 0.199, 0.39]);
    for (let i = -1; i <= 1; i++) {
      m.oval(foot, snow, [i * 0.163, -0.066, 0.376 - Math.abs(i) * 0.045], [0.101, 0.107, 0.119]);
      m.sweep(
        hand,
        ice,
        [
          [i * 0.159, -0.025, 0.271, 0.094, 0.093],
          [i * 0.166, 0.023, 0.363, 0.076, 0.083],
          [i * 0.167, 0.103, 0.478, 0.004, 0.005],
        ],
        false,
        6,
      );
    }
    m.sweep(
      b,
      blue,
      [
        [s * 0.35, 1.841, 0.422, 0.118, 0.112],
        [s * 0.428, 1.542, 0.516, 0.128, 0.114],
        [s * 0.546, 1.342, 0.507, 0.006, 0.006],
      ],
      false,
      6,
    );
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.239;
    m.sweep(b, i % 2 === 0 ? snow : 0xb8e7f9, [
      [x, 1.857, -0.254, 0.192, 0.154],
      [x * 1.08, 1.637, -0.513 + 0.033 * i * i, 0.179, 0.143],
      [x * 1.146, 1.227 + 0.053 * i * i, -0.689 + 0.036 * i * i, 0.009, 0.008],
    ]);
  }
  m.oval(b, blue, [0, 1.384, 0.586], [0.177, 0.181, 0.053]);
  for (let i = 0; i < 3; i++)
    m.plate(
      b,
      ice,
      [0, 1.386, 0.646],
      [
        [-0.014, -0.131],
        [0.014, -0.131],
        [0.014, 0.131],
        [-0.014, 0.131],
      ],
      0.019,
      0.005,
      true,
    ).rotation.z = (i * Math.PI) / 3;
}

export const heroes: Record<string, (model: Sculpt) => void> = {
  volt,
  kaze,
  grim,
  ace,
  blaze,
  nova,
  shade,
  titan,
  comet,
  rex,
  frost,
};
