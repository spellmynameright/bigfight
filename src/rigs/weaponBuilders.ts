import * as THREE from 'three';
import type { WeaponDef } from '../data/types';
import { dressWeapon } from '../render/dress';
import { attachGlow } from '../render/GlowSprites';
import { makeToonMaterial } from '../render/toon';
import { applyPresentation } from '../render/presentation';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const SPHERE = new THREE.SphereGeometry(1, 20, 14);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 24);
const CONE = new THREE.ConeGeometry(1, 1, 20);
const TORUS = new THREE.TorusGeometry(1, 0.07, 8, 28);

type Mats = {
  body: THREE.MeshToonMaterial;
  accent: THREE.MeshToonMaterial;
  dark: THREE.MeshToonMaterial;
  white: THREE.MeshToonMaterial;
  glow: THREE.MeshToonMaterial;
};

export function buildWeaponModel(weapon: WeaponDef): THREE.Group {
  const group = new THREE.Group();
  group.name = `weapon:${weapon.id}`;
  group.userData.heldId = weapon.id;
  group.position.set(0, -0.08, 0);

  const mats: Mats = {
    body: makeToonMaterial(0x586173),
    accent: makeToonMaterial(weapon.color),
    dark: makeToonMaterial(0x262936),
    white: makeToonMaterial(0xffffff),
    glow: makeToonMaterial(weapon.color),
  };
  mats.glow.emissive.setHex(weapon.color);
  mats.glow.emissiveIntensity = 0.35;
  group.userData.weaponMaterials = [mats.body, mats.accent, mats.dark, mats.white, mats.glow];

  switch (weapon.model) {
    case 'rustyPistol':
      buildRustyPistol(group, mats);
      break;
    case 'practiceSword':
      buildPracticeSword(group, mats);
      break;
    case 'laserRifle':
      buildLaserRifle(group, mats);
      break;
    case 'rocketLauncher':
      buildRocketLauncher(group, mats);
      break;
    case 'energyKatana':
      buildEnergyKatana(group, mats, weapon.color);
      break;
    case 'thunderHammer':
      buildThunderHammer(group, mats);
      break;
    case 'stickyBomb':
      buildStickyBomb(group, mats);
      break;
    case 'mineLayer':
      buildMineLayer(group, mats);
      break;
    case 'lightningStaff':
      buildLightningStaff(group, mats, weapon.color);
      break;
    case 'freezeWand':
      buildFreezeWand(group, mats, weapon.color);
      break;
    case 'fireWave':
      buildFireWave(group, mats);
      break;
    case 'blackHoleOrb':
      buildBlackHoleOrb(group, mats, weapon.color);
      break;
    case 'magmaCannon':
      buildMagmaCannon(group, mats, weapon.color);
      break;
    case 'frostSaber':
      buildFrostSaber(group, mats, weapon.color);
      break;
    default:
      buildRustyPistol(group, mats);
      break;
  }

  applyPresentation(group, 'weapon');
  dressWeapon(group);
  return group;
}

function buildRustyPistol(root: THREE.Group, mats: Mats): void {
  // A round brass comet with a pair of bright wings on the dark housing.
  addBox(root, mats.dark, 0.33, 0.15, 0.14, 0.025, 0.005, 0, -0.18);
  addCylinder(root, mats.body, 0.129, 0.55, 0.12, -0.24, 0);
  addCylinder(root, mats.accent, 0.153, 0.14, 0.12, -0.48, 0);
  addCylinder(root, mats.dark, 0.112, 0.06, 0.12, -0.58, 0);
  addSphere(root, mats.accent, 0.155, 0.165, 0.164, 0.12, -0.144, 0);
  addSphere(root, mats.dark, 0.092, 0.092, 0.184, 0.12, -0.144, 0);
  addSphere(root, mats.white, 0.044, 0.044, 0.192, 0.12, -0.144, 0);
  addBox(root, mats.accent, 0.117, 0.17, 0.092, 0.237, 0.011, 0, 0.58);
}

/** Draw the two faces of a folded, tapering silhouette from a row of cross
 * sections. The raised centre ridge catches the light from either side. */
type Section = [distance: number, centre: number, halfWidth: number, ridge: number];

function facets(rows: Section[], edge: number): THREE.BufferGeometry {
  const xyz: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const [y, x, w, h] = rows[i - 1]!;
    const [ny, nx, nw, nh] = rows[i]!;
    for (const side of [1, -1]) {
      const a = [x, -y, h * side], b = [x + w * edge, -y, 0];
      const c = [nx, -ny, nh * side], d = [nx + nw * edge, -ny, 0];
      if (side === edge) xyz.push(...a, ...c, ...b, ...b, ...c, ...d);
      else xyz.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.computeVertexNormals();
  return g;
}

function folded(rows: Section[]) {
  return [facets(rows, -1), facets(rows, 1)] as const;
}

const STEEL = folded([[0.14, 0, 0.086, 0.035], [0.24, 0, 0.105, 0.052], [0.83, 0, 0.074, 0.036], [1.05, 0, 0, 0]]);
const LIGHT = folded([[0.12, 0, 0.068, 0.04], [0.68, 0.018, 0.064, 0.04], [1, 0.085, 0.057, 0.03], [1.17, 0.21, 0, 0]]);
const ICE = folded([[0.13, 0, 0.098, 0.046], [0.39, 0, 0.14, 0.07], [0.61, 0, 0.085, 0.05],
  [0.66, 0, 0.13, 0.06], [0.92, 0, 0.084, 0.04], [1.15, 0, 0, 0]]);
const GEM = new THREE.OctahedronGeometry(1);

function jewel(root: THREE.Group, mat: THREE.Material, y: number, size: number): THREE.Mesh {
  const gem = new THREE.Mesh(GEM, mat);
  gem.scale.set(size, size * 1.24, size);
  gem.position.y = y;
  root.add(gem);
  return gem;
}

function buildPracticeSword(root: THREE.Group, mats: Mats): void {
  root.add(new THREE.Mesh(STEEL[0], mats.accent), new THREE.Mesh(STEEL[1], mats.white));
  const gold = makeToonMaterial(0xffb84a);
  root.userData.weaponMaterials.push(gold);
  addCylinder(root, mats.dark, 0.067, 0.4, 0, 0.038, 0);
  addBox(root, gold, 0.51, 0.09, 0.105, 0, -0.15, 0);
  for (const side of [-1, 1]) addBox(root, gold, 0.12, 0.09, 0.105, side * 0.236, -0.175, 0, -side * 0.53);
  jewel(root, mats.dark, -0.155, 0.126);
  addSphere(root, mats.accent, 0.06, 0.068, 0.14, 0, -0.155, 0);
  jewel(root, gold, 0.26, 0.084);
}

function buildLaserRifle(root: THREE.Group, mats: Mats): void {
  addBox(root, mats.dark, 0.29, 0.65, 0.23, 0, -0.3, 0);
  addBox(root, mats.glow, 0.15, 0.71, 0.13, 0, -0.76, 0);
  for (const side of [-1, 1]) {
    addBox(root, mats.white, 0.08, 0.52, 0.18, side * 0.117, -0.55, 0, side * 0.12);
    addBox(root, mats.body, 0.1, 0.33, 0.21, side * 0.142, -0.24, 0, side * 0.26);
  }
  addBox(root, mats.glow, 0.111, 0.111, 0.245, 0, -0.265, 0, Math.PI / 4);
  addBox(root, mats.dark, 0.212, 0.077, 0.172, 0, -0.96, 0);
  attachGlow(root, mats.accent.color.getHex(), 0.5, 0.55).position.set(0, -1, 0);
}

/**
 * The long guns lie along the arm (-y, which points at the target in the shooting
 * pose) and sit just over the hand (+x, which is up when the arm points ahead): a
 * grip from the hand to the barrel, then one straight barrel with its muzzle at the
 * far end, so the gun reads as a gun from any side and at any size.
 */
const BARREL_X = 0.16;

function buildRocketLauncher(root: THREE.Group, mats: Mats): void {
  // One long tube, a little of it behind the hand like a launcher on the shoulder.
  addCylinder(root, mats.body, 0.15, 0.98, BARREL_X, -0.36, 0);
  addCylinder(root, mats.dark, 0.17, 0.07, BARREL_X, 0.14, 0);
  addCylinder(root, mats.accent, 0.155, 0.05, BARREL_X, -0.16, 0);
  addCylinder(root, mats.accent, 0.155, 0.05, BARREL_X, -0.58, 0);
  for (const side of [-1, 1]) {
    addBox(root, mats.white, 0.154, 0.075, 0.311, BARREL_X + side * 0.048, -0.36, 0, -side * 0.64);
  }
  // The flared muzzle with a rocket's red nose looking out of it.
  addCone(root, mats.dark, 0.22, 0.16, BARREL_X, -0.86, 0);
  addCone(root, mats.accent, 0.1, 0.2, BARREL_X, -0.9, 0, Math.PI);
  // Pistol grip under the hand, a fore grip, and a sight on top.
  addBox(root, mats.dark, 0.2, 0.12, 0.11, BARREL_X * 0.45, 0, 0);
  addBox(root, mats.dark, 0.18, 0.1, 0.1, BARREL_X * 0.5, -0.38, 0);
  addBox(root, mats.accent, 0.08, 0.16, 0.06, BARREL_X + 0.18, -0.46, 0);
}

function buildEnergyKatana(root: THREE.Group, mats: Mats, color: number): void {
  root.add(new THREE.Mesh(LIGHT[0], mats.white), new THREE.Mesh(LIGHT[1], mats.glow));
  addCylinder(root, mats.dark, 0.055, 0.43, 0, 0.07, 0);
  for (const y of [0.2, 0.26, -0.155]) addCylinder(root, mats.glow, 0.062, 0.024, 0, y, 0);
  addCylinder(root, mats.dark, 0.187, 0.064, 0, -0.127, 0);
  addCylinder(root, mats.glow, 0.19, 0.018, 0, -0.127, 0);
  attachGlow(root, color, 0.68, 0.42).position.set(0.04, -0.78, 0);
}

function buildThunderHammer(root: THREE.Group, mats: Mats): void {
  addCylinder(root, mats.dark, 0.075, 0.85, 0, -0.226, 0);
  addCylinder(root, mats.accent, 0.091, 0.079, 0, 0.173, 0);
  addBox(root, mats.body, 0.68, 0.37, 0.35, 0, -0.75, 0);
  for (const side of [-1, 1]) {
    addCylinder(root, mats.dark, 0.264, 0.121, side * 0.334, -0.75, 0).rotation.z = Math.PI / 2;
    addCylinder(root, mats.glow, 0.246, 0.055, side * 0.354, -0.75, 0).rotation.z = Math.PI / 2;
  }
  addBox(root, mats.dark, 0.332, 0.332, 0.372, 0, -0.75, 0, Math.PI / 4);
  addBox(root, mats.accent, 0.235, 0.235, 0.384, 0, -0.75, 0, Math.PI / 4);
  addBox(root, mats.white, 0.109, 0.109, 0.396, 0, -0.75, 0, Math.PI / 4);
}

function buildStickyBomb(root: THREE.Group, mats: Mats): void {
  addSphere(root, mats.accent, 0.28, 0.28, 0.28, 0, -0.22, 0);
  addCylinder(root, mats.white, 0.288, 0.038, 0, -0.22, 0).rotation.z = Math.PI / 2;
  addSphere(root, mats.dark, 0.14, 0.14, 0.297, 0, -0.22, 0);
  addBox(root, mats.glow, 0.11, 0.11, 0.607, 0, -0.22, 0, Math.PI / 4);
  addSphere(root, mats.white, 0.044, 0.077, 0.173, 0.148, -0.392, 0);
  addBox(root, mats.dark, 0.1, 0.16, 0.1, 0, 0.02, 0);
}

function buildMineLayer(root: THREE.Group, mats: Mats): void {
  addCylinder(root, mats.dark, 0.19, 0.51, 0, -0.208, 0);
  addCylinder(root, mats.body, 0.233, 0.28, 0, -0.23, 0);
  addCylinder(root, mats.accent, 0.217, 0.06, 0, -0.41, 0);
  for (const sign of [-1, 1]) {
    addBox(root, mats.dark, 0.125, 0.35, 0.186, sign * 0.181, -0.326, 0, -sign * 0.25);
  }
  addSphere(root, mats.glow, 0.088, 0.088, 0.267, 0, -0.22, 0);
}

function buildLightningStaff(root: THREE.Group, mats: Mats, color: number): void {
  addCylinder(root, mats.dark, 0.05, 1, 0, -0.32, 0);
  for (const y of [-0.62, -0.51, 0.145]) addCylinder(root, mats.accent, 0.075, 0.052, 0, y, 0);
  const halo = new THREE.Mesh(TORUS, mats.accent);
  halo.scale.set(0.205, 0.205, 0.42);
  halo.position.y = -0.89;
  root.add(halo);
  jewel(root, mats.glow, -0.89, 0.142);
  jewel(root, mats.white, -0.89, 0.087).scale.z = 0.175;
  for (const side of [-1, 1]) addCone(root, mats.glow, 0.078, 0.295, side * 0.212, -0.872, 0, -side * 2.48);
  attachGlow(root, color, 0.68, 0.53).position.set(0, -0.89, 0);
}

function buildFreezeWand(root: THREE.Group, mats: Mats, color: number): void {
  addCylinder(root, mats.body, 0.058, 0.8, 0, -0.23, 0);
  addCylinder(root, mats.dark, 0.084, 0.16, 0, -0.48, 0);
  for (const y of [-0.55, -0.41, 0.166]) addCylinder(root, mats.glow, 0.092, 0.044, 0, y, 0);
  for (const side of [-1, 1]) {
    const shard = jewel(root, mats.accent, -0.7, 0.091);
    shard.position.x = 0.148 * side;
    shard.scale.y = 0.236;
    shard.rotation.z = side * 0.73;
  }
  jewel(root, mats.glow, -0.783, 0.151).scale.y = 0.332;
  jewel(root, mats.white, -0.783, 0.08).scale.z = 0.189;
  attachGlow(root, color, 0.58, 0.45).position.set(0, -0.75, 0);
}

function buildFireWave(root: THREE.Group, mats: Mats): void {
  addCylinder(root, mats.dark, 0.194, 0.2, 0, 0.044, 0);
  addCylinder(root, mats.accent, 0.219, 0.067, 0, 0.111, 0);
  addSphere(root, mats.accent, 0.277, 0.245, 0.246, 0, -0.226, 0);
  for (const i of [-1, 0, 1]) {
    const y = i === 0 ? -0.455 : -0.394;
    addSphere(root, mats.glow, 0.114, 0.138, 0.186, 0.166 * i, y, 0);
    addCone(root, mats.white, 0.064, 0.144, 0.183 * i, y - 0.119, 0, Math.PI + i * 0.24);
  }
  addBox(root, mats.white, 0.127, 0.127, 0.503, 0, -0.186, 0, Math.PI / 4);
}

function buildBlackHoleOrb(root: THREE.Group, mats: Mats, color: number): void {
  addSphere(root, mats.dark, 0.26, 0.26, 0.26, 0, -0.22, 0);
  const ring = new THREE.Mesh(TORUS, mats.accent);
  ring.scale.set(0.377, 0.344, 0.344);
  ring.rotation.set(1.14, 0.2, -0.46);
  addSphere(root, mats.glow, 0.129, 0.129, 0.275, 0, -0.22, 0);
  addSphere(root, mats.dark, 0.073, 0.073, 0.298, 0, -0.22, 0);
  addSphere(root, mats.white, 0.045, 0.045, 0.045, -0.314, -0.313, 0);
  ring.position.y = -0.22;
  root.add(ring);
  attachGlow(root, color, 0.72, 0.62).position.set(0, -0.22, 0);
}

function buildMagmaCannon(root: THREE.Group, mats: Mats, color: number): void {
  // A round breech behind the hand, a short fat barrel banded in molten orange.
  addSphere(root, mats.body, 0.21, 0.21, 0.21, BARREL_X, 0.02, 0);
  addCylinder(root, mats.body, 0.19, 0.66, BARREL_X, -0.33, 0);
  addCylinder(root, mats.accent, 0.2, 0.06, BARREL_X, -0.18, 0);
  addCylinder(root, mats.accent, 0.2, 0.06, BARREL_X, -0.46, 0);
  // The wide mouth with a lava ball glowing in it.
  addCylinder(root, mats.dark, 0.27, 0.12, BARREL_X, -0.7, 0);
  addSphere(root, mats.glow, 0.18, 0.18, 0.18, BARREL_X, -0.76, 0);
  for (const side of [-1, 1]) {
    addBox(root, mats.glow, 0.153, 0.06, 0.389, BARREL_X + side * 0.046, -0.321, 0, side * 0.58);
  }
  // Grip under the hand and two vents glowing on top.
  addBox(root, mats.dark, 0.2, 0.12, 0.11, BARREL_X * 0.45, -0.02, 0);
  addSphere(root, mats.glow, 0.055, 0.055, 0.055, BARREL_X + 0.18, -0.3, 0);
  addSphere(root, mats.glow, 0.055, 0.055, 0.055, BARREL_X + 0.18, -0.52, 0);
  attachGlow(root, color, 0.55, 0.5).position.set(BARREL_X, -0.8, 0);
}

function buildFrostSaber(root: THREE.Group, mats: Mats, color: number): void {
  root.add(new THREE.Mesh(ICE[0], mats.glow), new THREE.Mesh(ICE[1], mats.white));
  for (const side of [-1, 1]) {
    addCone(root, mats.accent, 0.082, 0.36, side * 0.148, -0.195, 0, side * 2.27);
    addCone(root, mats.white, 0.051, 0.26, side * 0.116, -0.33, 0, side * 2.68);
  }
  addCylinder(root, mats.dark, 0.066, 0.4, 0, 0.04, 0);
  jewel(root, mats.body, -0.16, 0.14);
  addSphere(root, mats.glow, 0.068, 0.09, 0.15, 0, -0.16, 0);
  jewel(root, mats.accent, 0.26, 0.091);
  attachGlow(root, color, 0.6, 0.4).position.set(0, -0.72, 0);
}

function addBox(
  parent: THREE.Object3D,
  material: THREE.Material,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  rotZ = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(BOX, material);
  mesh.scale.set(sx, sy, sz);
  mesh.position.set(x, y, z);
  mesh.rotation.z = rotZ;
  parent.add(mesh);
  return mesh;
}

function addSphere(
  parent: THREE.Object3D,
  material: THREE.Material,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(SPHERE, material);
  mesh.scale.set(sx, sy, sz);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addCylinder(
  parent: THREE.Object3D,
  material: THREE.Material,
  radius: number,
  height: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(CYLINDER, material);
  mesh.scale.set(radius, height, radius);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addCone(
  parent: THREE.Object3D,
  material: THREE.Material,
  radius: number,
  height: number,
  x: number,
  y: number,
  z: number,
  rotZ = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(CONE, material);
  mesh.scale.set(radius, height, radius);
  mesh.position.set(x, y, z);
  mesh.rotation.z = rotZ;
  parent.add(mesh);
  return mesh;
}
