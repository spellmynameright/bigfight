import * as THREE from 'three';
import { smoothstep } from '../core/math';
import { fxSettings } from '../render/fx/viewSettings';

// Printed shapes in the plane of the swing. One shared geometry per motif,
// with a coloured edge and a bright spine, regardless of the number of rays.
function rays(count: number, inner: number, width: number, bend = 0, alternate = 1) {
  const xyz: number[] = [], colors: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = 2 * Math.PI * i / count;
    const c = Math.cos(a), s = Math.sin(a);
    const length = i % 2 ? alternate : 1;
    const point = (r: number, x: number, light: number) => {
      xyz.push(c * x + s * r, s * x - c * r, 0);
      colors.push(light, light, light);
    };
    for (const side of [-1, 1]) {
      point(inner, 0, .45);
      point(inner + (length - inner) * .33, side * width, .24);
      point(length, bend, 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

const star = rays(8, 0, .13, 0, .56);
const ice = rays(6, .37, .115);
const spiral = rays(9, .52, .078, .51);
const sparks = rays(12, .58, .045, .09, .82);
const halo = new THREE.RingGeometry(.89, 1, 44);
const fork = new THREE.ShapeGeometry(new THREE.Shape([
  [0, 0], [-.48, -.32], [-.21, -.32], [-.62, -.93], [.05, -.21], [-.23, -.21],
].map(([x, y]) => new THREE.Vector2(x, y))));

type Accent = (phase: number, reduced: boolean) => void;

export function weaponAccent(model: THREE.Group): Accent {
  const id = model.userData.heldId;
  const layers: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  function layer(geometry: THREE.BufferGeometry, color: number, x: number, y: number) {
    const paint = new THREE.MeshBasicMaterial({ color, vertexColors: !!geometry.getAttribute('color'),
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    paint.forceSinglePass = true;
    const mesh = new THREE.Mesh(geometry, paint);
    mesh.position.set(x, -y, 0);
    mesh.name = 'weapon-accent';
    mesh.userData.weaponEffect = true;
    mesh.visible = false;
    model.add(mesh);
    layers.push(mesh);
    return mesh;
  }

  // All motion is sampled, including on hitstop, a replay seek or a
  // second floor correction in the same tick. No particles accumulate.
  let draw: (charge: number, blast: number, fade: number, phase: number) => void;
  switch (id) {
    case 'magmaCannon': {
      const corona = layer(spiral, 0xff4a12, .16, .8);
      const core = layer(star, 0xffed66, .16, .85);
      const shock = layer(halo, 0xff9429, .16, .82);
      const vents = layer(sparks, 0xff8b13, .16, .45);
      draw = (charge, blast, fade, v) => {
        corona.rotation.z = -v * 4;
        corona.scale.setScalar(.44 * charge + .43 * blast);
        core.scale.set(.27 * charge + blast * .32, .4 * charge + .68 * blast, 1);
        shock.position.y = -.82 - blast * .4;
        shock.scale.set(.18 * charge + .66 * blast, .09 * charge + .21 * blast, 1);
        vents.rotation.z = v;
        vents.scale.setScalar(.47 * charge + .56 * blast);
        core.material.opacity = fade * (1 - blast);
      };
      break;
    }
    case 'lightningStaff':
    case 'powerupGiantHammer':
    case 'thunderHammer': {
      const y = id === 'lightningStaff' ? .89 : .75;
      const left = layer(fork, 0xffd213, 0, y);
      const right = layer(fork, 0xffed76, 0, y);
      const pulse = layer(star, 0xfff37a, 0, y);
      draw = (charge, blast, _fade, v) => {
        const size = .53 * charge + .46 * blast;
        left.rotation.z = v * 3;
        right.rotation.z = left.rotation.z + Math.PI;
        left.scale.setScalar(size);
        right.scale.setScalar(size);
        pulse.scale.setScalar(size * .7);
      };
      break;
    }
    case 'freezeWand':
    case 'powerupFreezeRay':
    case 'frostSaber': {
      const y = id === 'frostSaber' ? 1.05 : .82;
      const crystal = layer(ice, 0x62dcff, 0, y);
      const glint = layer(ice, 0xeaffff, 0, y);
      draw = (charge, blast, _fade, v) => {
        crystal.scale.setScalar(.35 * charge + .41 * blast);
        glint.scale.setScalar(.29 * charge + .28 * blast);
        crystal.rotation.z = v * 2;
        glint.rotation.z = Math.PI / 6 - v;
      };
      break;
    }
    case 'fireWave':
    case 'blackHoleOrb': {
      const fire = id === 'fireWave';
      const swirl = layer(spiral, fire ? 0xff4417 : 0x9b53ff, 0, fire ? .46 : .22);
      const ring = layer(halo, fire ? 0xffc72d : 0xf774ff, 0, fire ? .43 : .22);
      draw = (charge, blast, _fade, v) => {
        swirl.rotation.z = (fire ? -5 : 9) * v;
        swirl.scale.setScalar(fire ? charge * .55 + blast * .38 : .95 - .48 * charge);
        ring.rotation.z = v * 5;
        ring.scale.set(.56 * charge + .38 * blast, .29 * charge, 1);
      };
      break;
    }
    case 'laserRifle':
    case 'energyKatana': {
      const laser = id === 'laserRifle';
      const focus = layer(halo, 0x00dcff, 0, .2);
      const edge = layer(star, 0xc9ffff, laser ? 0 : .21, 1.1);
      draw = (charge, blast) => {
        focus.position.y = -.2 - .87 * charge;
        focus.scale.set(.22 + .24 * blast, .07 + .06 * blast, 1);
        edge.scale.set(.23 * charge, charge * (1 - blast) * (laser ? .94 : .44), 1);
      };
      break;
    }
    case 'mineLayer':
    case 'rocketLauncher': {
      const mine = id === 'mineLayer';
      const x = mine ? 0 : .16, y = mine ? .5 : .98;
      const wave = layer(halo, mine ? 0xffb12b : 0xff662b, x, y);
      const flash = layer(star, 0xffde63, x, y);
      draw = (charge, blast) => {
        wave.scale.set(.26 * charge + blast * (mine ? .17 : .48), .1 * charge + blast * .1, 1);
        wave.position.y = -y - blast * .37;
        flash.scale.setScalar(charge * (1 - blast) * (mine ? .28 : .61));
      };
      break;
    }
    case 'rustyPistol':
    case 'stickyBomb':
    case 'practiceSword': {
      const bomb = id === 'stickyBomb', sword = id === 'practiceSword';
      const glint = layer(star, bomb ? 0xff61b7 : 0xffd550, bomb ? .18 : sword ? 0 : .12, bomb ? .44 : sword ? .91 : .65);
      draw = (charge, blast, _fade, v) => {
        glint.rotation.z = v * 2.3;
        glint.scale.setScalar(charge * (1 - blast) * (bomb ? .23 : sword ? .32 : .42));
        if (sword) glint.position.y = -.2 - charge * .84;
      };
      break;
    }
    default: return () => {};
  }
  return (v, reduced) => {
    const fade = reduced ? 0 : smoothstep(v / .13) * (1 - smoothstep((v - .47) / .29)) * (fxSettings().flashes ? 1 : .3);
    for (const mesh of layers) {
      mesh.visible = fade > 0;
      mesh.material.opacity = fade;
    }
    if (fade) draw(smoothstep(v / .3), smoothstep((v - .3) / .4), fade, v);
  };
}
