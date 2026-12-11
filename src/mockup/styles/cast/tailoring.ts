import * as THREE from 'three';
import { type Point, Sculpt, cream, ink, sides } from './sculpt';

// Retain the rig's named joints, which carry the blink, turn and equipment animations.
export function strip(node: THREE.Object3D) {
  node.remove(...node.children.filter((child) => child instanceof THREE.Mesh));
}

export function portrait(m: Sculpt, nova: boolean) {
  const h = m.joint('head');
  strip(h);
  const skin = nova ? 0xe09a70 : 0xd38351,
    hair = nova ? 0x15224b : 0x301f2b;
  const width = nova ? 0.292 : 0.31;
  m.resize(h, nova ? 1.49 : 1.57);
  // Cut back at the temples, then turn over the cheekbone and into the chin.
  m.sweep(
    h,
    skin,
    [
      [0, -0.254, 0.067, 0.056, 0.088],
      [0, -0.233, 0.051, nova ? 0.112 : 0.14, 0.153],
      [0, -0.179, 0.029, nova ? 0.192 : 0.218, 0.201],
      [0, -0.089, 0.016, width * 0.926, 0.237],
      [0, -0.025, 0.009, width, 0.252],
      [0, 0.082, 0, width, 0.251],
      [0, 0.17, -0.012, width * 0.98, 0.252],
      [0, 0.269, -0.033, width * 0.87, 0.213],
      [0, 0.354, -0.036, 0.15, 0.132],
      [0, 0.378, -0.039, 0.041, 0.055],
    ],
    false,
    32,
  );
  m.oval(h, hair, [0, 0.093, -0.115], [width * 1.07, 0.302, 0.222]);
  const browShade = nova ? ink : 0x351a22;
  for (const s of sides) {
    const ear = m.oval(h, skin, [s * width, -0.038, 0], [0.058, 0.089, 0.059]);
    ear.rotation.z = -s * 0.3;
    m.oval(h, 0xae5131, [s * (width + 0.012), -0.038, 0.042], [0.033, 0.049, 0.019], true);
    const eye = m.joint(s < 0 ? 'eye-left' : 'eye-right');
    eye.clear();
    m.fit(() => {
      eye.position.set(s * 0.123, 0.019, 0.231);
      eye.rotation.y = s * 0.335;
      eye.rotation.z = s * (nova ? 0.086 : 0.16);
    });
    const height = nova ? 0.074 : 0.052;
    m.oval(eye, browShade, [0, 0.005, 0.004], [0.099, height + 0.007, 0.024], true);
    m.oval(eye, cream, [0, -0.002, 0.009], [0.093, height, 0.024], true);
    m.oval(eye, nova ? 0x096698 : 0x884320, [-s * 0.012, 0, 0.022], [0.055, height * 0.97, 0.018], true);
    m.oval(eye, nova ? 0x131936 : 0x281a23, [-s * 0.013, 0.008, 0.035], [0.037, height * 0.73, 0.011], true);
    m.oval(eye, 0xfffeef, [-s * 0.011 - 0.015, 0.024, 0.048], [0.014, 0.014, 0.005], true);
    m.oval(eye, nova ? 0x70dcff : 0xffbd5c, [0.006, -height * 0.54, 0.042], [0.008, 0.007, 0.003], true);
    if (!nova) {
      m.sweep(
        eye,
        skin,
        [
          [-s * 0.091, 0.036, 0.014, 0.004, 0.006],
          [-s * 0.04, 0.054, 0.019, 0.029, 0.025],
          [s * 0.033, 0.058, 0.018, 0.029, 0.027],
          [s * 0.095, 0.038, 0.006, 0.005, 0.006],
        ],
        true,
      );
      m.piping(
        eye,
        browShade,
        [
          [-s * 0.089, 0.016, 0.014],
          [-s * 0.042, 0.026, 0.042],
          [s * 0.027, 0.032, 0.044],
          [s * 0.082, 0.035, 0.021],
        ],
        0.008,
      );
    }
    const brow = new THREE.Group();
    brow.name = s < 0 ? 'browL' : 'browR';
    brow.position.set(s * 0.127, (nova ? 0.102 : 0.076) + (s > 0 ? 0.002 : 0.023), 0.235);
    h.add(brow);
    m.sweep(
      brow,
      browShade,
      [
        [-s * 0.102, -0.023, 0.024, 0.012, 0.012],
        [-s * 0.058, -0.005, 0.02, 0.028, 0.026],
        [s * 0.05, 0.032, -0.022, nova ? 0.021 : 0.029, 0.021],
        [s * 0.12, 0.013, -0.075, 0.003, 0.004],
      ],
      true,
    );
    m.sweep(h, hair, [
      [s * 0.203, 0.239, 0.051, 0.105, 0.122],
      [s * 0.276, 0.123, 0.042, 0.072, 0.11],
      [s * 0.267, -0.068, 0.105, 0.011, 0.012],
    ]);
    if (nova) {
      for (let i = 0; i < 3; i++)
        m.oval(h, 0xab5c48, [s * (0.134 + i * 0.028), -0.068 + 0.012 * (i % 2), 0.228 - 0.013 * i], [0.008, 0.007, 0.006], true);
    } else {
      m.sweep(h, 0x432332, [
        [s * 0.237, 0.076, -0.115, 0.118, 0.125],
        [s * 0.251, -0.061, -0.181, 0.081, 0.079],
        [s * 0.335, -0.128, -0.177, 0.004, 0.008],
      ]);
    }
  }
  m.oval(h, skin, [0, -0.049, 0.251], [0.041, 0.027, 0.033], true);
  m.oval(h, 0xa34831, [0, -0.067, 0.264], [0.027, 0.009, 0.014], true);
  const mouth = new THREE.Group();
  mouth.name = 'mouth';
  mouth.position.set(0, -0.128, 0.238);
  h.add(mouth);
  const smirk: Point[] = [
    [-0.075, -0.004, -0.014],
    [-0.047, -0.002, -0.001],
    [0.022, 0.001, 0.003],
    [0.067, 0.011, -0.007],
    [0.105, 0.031, -0.017],
  ];
  m.piping(mouth, 0x4c2223, smirk, 0.009);
  m.oval(mouth, 0x4c2223, [0.104, 0.03, -0.018], [0.011, 0.013, 0.009], true);
  if (!nova) {
    m.sweep(h, 0x482531, [
      [-0.19, 0.174, 0.076, 0.075, 0.091],
      [-0.145, 0.172, 0.174, 0.055, 0.062],
      [-0.072, 0.143, 0.249, 0.032, 0.031],
      [-0.018, 0.105, 0.265, 0.003, 0.006],
    ]);
    for (let i = 0; i < 3; i++)
      m.oval(h, 0x9b4b35, [-0.139 - i * 0.026, -0.06 + (i % 2) * 0.018, 0.228 - i * 0.013], [0.007, 0.007, 0.006], true);
  }
  if (!nova)
    m.sweep(h, hair, [
      [-0.245, 0.152, 0.089, 0.052, 0.055],
      [-0.21, 0.124, 0.154, 0.042, 0.033],
      [-0.229, 0.059, 0.188, 0.004, 0.005],
    ]);
  return h;
}

// Wrapped gloves with a rolled cuff and a separate thumb curled over the forefinger.
export function gloves(m: Sculpt, s: number, leather: number, cuff: number, trim: number) {
  const side = s < 0 ? 'left' : 'right',
    wrist = m.joint('wrist-' + side),
    lower = m.joint('elbow-' + side);
  strip(lower);
  strip(wrist);
  m.sweep(
    lower,
    cuff,
    [
      [0, 0.046, 0, 0.128, 0.128],
      [0, -0.085, 0, 0.192, 0.19],
      [0, -0.28, 0.019, 0.176, 0.177],
      [0, -0.379, 0.035, 0.143, 0.145],
    ],
    false,
    20,
  );
  m.sweep(
    lower,
    leather,
    [
      [0, -0.051, 0, 0.188, 0.188],
      [0, -0.083, 0, 0.207, 0.208],
      [0, -0.146, 0, 0.203, 0.204],
      [0, -0.17, 0, 0.191, 0.191],
    ],
    false,
    20,
  );
  m.rim(lower, trim, [0, -0.114, 0], 0.205, 0.012).rotation.x = Math.PI / 2;
  m.oval(wrist, leather, [0, -0.051, 0.031], [0.159, 0.169, 0.15]);
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.093;
    m.oval(wrist, leather, [x, -0.091 + 0.012 * Math.abs(i), 0.134 - 0.014 * Math.abs(i)], [0.067, 0.11, 0.074]);
  }
  m.oval(wrist, cuff, [-s * 0.134, -0.017, 0.116], [0.069, 0.107, 0.077]).rotation.z = s * 0.54;
}

// Eyes follow the original expression rig. The coloured ring, pupil and both
// highlights close together even during a one-frame hit reaction.
export function irises(m: Sculpt, tone: number, radius = 0.076) {
  for (const i of [0, 1]) {
    const eye = m.joint('eye-' + i);
    const x = i === 0 ? 0.014 : -0.014;
    eye.remove(...eye.children.filter((o) => o.position.z > 0.08));
    m.oval(eye, tone, [x, -0.003, 0.092], [radius, radius * 1.27, 0.047], true);
    m.oval(eye, 0x1a152e, [x, 0.004, 0.115], [radius * 0.72, radius * 0.89, 0.034], true);
    m.oval(eye, 0xfffdf5, [x - 0.018, 0.041, 0.148], [0.022, 0.026, 0.01], true);
    m.oval(eye, cream, [x + 0.026, -0.032, 0.144], [0.011, 0.012, 0.007], true);
  }
}

export function mitts(m: Sculpt, scale: number, shell: number, palm: number, band: number) {
  for (const s of sides) {
    const hand = m.joint(s < 0 ? 'wristL' : 'wristR');
    strip(hand);
    const glove = new THREE.Group();
    hand.add(glove);
    glove.scale.setScalar(scale);
    m.oval(glove, palm, [0, -0.094, 0.041], [0.3, 0.263, 0.277]);
    m.sweep(
      glove,
      shell,
      [
        [0, 0.064, 0, 0.252, 0.242],
        [0, 0.022, 0, 0.328, 0.298],
        [0, -0.076, 0.02, 0.337, 0.319],
        [0, -0.137, 0.026, 0.307, 0.289],
      ],
      false,
      20,
    );
    m.rim(glove, band, [0, -0.026, 0.012], 0.321, 0.021).rotation.x = Math.PI / 2;
    for (let i = -1; i <= 1; i++) {
      m.oval(glove, shell, [i * 0.183, -0.189 + Math.abs(i) * 0.023, 0.227 - Math.abs(i) * 0.051], [0.119, 0.163, 0.131]);
    }
    m.oval(glove, palm, [-s * 0.237, -0.099, 0.14], [0.136, 0.201, 0.142]).rotation.z = s * 0.69;
  }
}
