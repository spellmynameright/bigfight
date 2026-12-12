import * as THREE from 'three';
import { lerp, smoothstep } from '../core/math';
import { fxSettings, motionReduced } from '../render/fx/viewSettings';
import type { PoseMotion } from './poses';

/** Angles in the fighter's profile, measured up from forward. The attack clock
 * reaches contact at .3 and leaves it at .65, including on a shortened move. */
type Keys = readonly [rest: number, load: number, contact: number, follow: number, settle: number];
const poses: Record<string, Keys> = {
  practiceSword: [0.52, 1.4, 0.31, -0.43, -0.51],
  energyKatana: [0.36, 1.53, 0.25, -0.36, -0.49],
  frostSaber: [0.65, 1.45, 0.34, -0.38, -0.46],
  thunderHammer: [0.68, 1.97, -0.16, -0.28, -0.25],
  powerupGiantHammer: [0.78, 2.04, 0.03, -0.09, -0.07],
  rustyPistol: [-0.24, 0.08, 0, 0.16, 0.03],
  laserRifle: [-0.15, 0.06, 0, 0.045, 0],
  rocketLauncher: [-0.12, -0.16, 0, 0.16, 0.02],
  magmaCannon: [-0.17, 0.1, Math.PI / 6, 0.67, 0.18],
  stickyBomb: [0.14, 1.87, 0.61, -0.14, -0.3],
  mineLayer: [-0.23, 0.34, -0.26, -0.41, -0.31],
  lightningStaff: [0.81, 1.36, 0, 0.12, 0.06],
  freezeWand: [0.64, 1.12, 0, 0.19, 0.13],
  powerupFreezeRay: [0.38, 0.66, 0, 0.09, 0.06],
  fireWave: [0.13, 0.86, 0, -0.14, -0.17],
  blackHoleOrb: [0.31, 0.52, 0.42, 0.26, 0.22],
};

function heading(keys: Keys, v: number): number {
  const [rest, load, contact, follow, settle] = keys;
  if (v < 0.16) return lerp(rest, load, smoothstep(v / 0.16));
  if (v < 0.3) return lerp(load, contact, smoothstep((v - 0.16) / 0.14));
  if (v < 0.65) return lerp(contact, follow, (v - 0.3) / 0.35);
  if (v < 0.73) return lerp(follow, settle, smoothstep((v - 0.65) / 0.08));
  return lerp(settle, rest, smoothstep((v - 0.73) / 0.27));
}

// The regular combo can also end in an overhead. Keep its own attack clock,
// and leave kicks, spins and the opposite hand's jab with their original arc.
type Ribbon = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
const ribbons = new WeakMap<THREE.Group, Ribbon>();

export function hasHeldSweep(model: THREE.Group | null, poseId?: string): boolean {
  return !!model && ribbons.has(model) && (poseId === 'slam' || poseId === 'finisher' || poseId === 'slash');
}

const z = new THREE.Vector3(0, 0, 1);
const parent = new THREE.Quaternion();
const mount = new THREE.Matrix4();
const local = new THREE.Matrix4();
const vertical = new THREE.Vector3();

/** Keep the grip on the animated hand. Cancel only the inherited rotation,
 * including the wrist flourish, in the fighter's own frame so either facing
 * works and a paused swing needs neither a wall clock nor position history. */
export function poseHeldArt(root: THREE.Object3D, model: THREE.Group, motion: PoseMotion | undefined, ability: boolean, clearance = 0): void {
  const id = model.userData.heldId as string | undefined;
  const keys = id && poses[id];
  if (!keys) return;
  const attacking = motion?.kind === 'attack';
  const sweep = attacking && hasHeldSweep(model, motion.poseId);
  const phase = attacking ? motion.phase ?? 0 : 0;
  // A combo recovers sooner into guard, holding it through the final beat.
  const v = sweep && !ability && phase > 0.65 ? Math.min(1, 0.65 + (phase - 0.65) * 1.48) : phase;
  let angle = ability || sweep ? heading(keys, v) : keys[0];
  let roll = 0;
  if (attacking && !ability && !sweep) {
    // Let a carried item rock with the jab without playing its special move.
    const extension = smoothstep(v / 0.3) * smoothstep((1 - v) / 0.35);
    if (motion.poseId === 'uppercut') {
      angle = lerp(angle, .38 + 1.13 * smoothstep((v - .12) / .42), extension);
    } else if (motion.poseId === 'spin') {
      // Turn the guard edge-on through the low part of the somersault.
      angle = lerp(angle, 0.235, extension);
      roll = Math.PI * 0.5 * extension;
    } else {
      angle += (motion.poseId === 'jab1' ? Math.max(-0.29, -0.25 - angle) : 0.16) * extension;
    }
  }
  const hammer = (id === 'thunderHammer' || id === 'powerupGiantHammer') && clearance < 1;
  const blade = !hammer && attacking && !ability && ribbons.has(model) && clearance < 1;
  parent.identity();
  if (hammer || blade) mount.identity();
  for (let node = model.parent; node && node !== root; node = node.parent) {
    parent.premultiply(node.quaternion);
    if (hammer || blade) mount.premultiply(local.compose(node.position, node.quaternion, node.scale));
  }
  if (hammer || blade) {
    // The same arc lands at different heights on short and tall fighters. Stop
    // when the bottom corner meets the floor, including the oversized pickup.
    // Project the floor normal into the untwisted hand. This includes the
    // character's squash and stretch, which a world-space angle alone misses.
    const m = mount.elements;
    vertical.set(m[1]!, m[5]!, m[9]!).applyQuaternion(parent);
    const pitch = Math.atan2(vertical.x, vertical.y);
    const depth = hammer ? .264 : .08;
    const room = (m[13]! + clearance - .024 - Math.abs(vertical.z) * model.scale.z * depth)
      / Math.max(.001, Math.hypot(vertical.x, vertical.y));
    const width = hammer ? .395 : .14;
    const drop = model.scale.x * (width * Math.cos(roll) + depth * Math.sin(roll));
    const reach = .08 + model.scale.y * (hammer ? (room > drop ? 1.014 : .486) : 1.17);
    const floorAngle = Math.atan2(drop, reach) - Math.asin(THREE.MathUtils.clamp(room / Math.hypot(drop, reach), -1, 1));
    angle = Math.max(angle, floorAngle - pitch);
    if (blade && room < .55) {
      // At the end of a low cut it can be the wide guard, not the point,
      // that touches first. Roll that guard edge-on as the wrist descends.
      roll = Math.max(roll, Math.PI * .5 * smoothstep((.55 - room) / .28));
    }
  }
  model.quaternion.setFromAxisAngle(z, Math.PI / 2 + angle).premultiply(parent.invert());
  if (roll) model.rotateY(roll);
  model.position.set(0, -0.08, 0).applyQuaternion(model.quaternion);

  // A thrown item leaves the hand and is replaced as the recovery ends.
  const thrown = ability && id === 'stickyBomb' && v >= 0.3 && v < 0.91;
  model.visible = !thrown;
  const ribbon = ribbons.get(model);
  if (ribbon) {
    ribbon.visible = sweep && v > 0.21 && v < 0.73 && !motionReduced(fxSettings());
    if (ribbon.visible) {
      ribbon.material.opacity = Math.min(smoothstep((v - 0.21) / 0.09), smoothstep((0.73 - v) / 0.19));
    }
  }
}

/** One tapered stroke with a hot edge and a second fine brush line. The
 * leading edge runs along the prop itself. The geometry is shared by all
 * fighters, and the mesh is added after the solid ink pass. */
function stroke(): THREE.BufferGeometry {
  const xyz: number[] = [], rgba: number[] = [], indices: number[] = [];
  const count = 24;
  for (const [radius, width, length] of [[1, 0.41, 1.43], [0.5, 0.06, 0.99]] as const) {
    const base = xyz.length / 3;
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const angle = t * length;
      const r = radius * (1 - 0.15 * t);
      for (const k of [0, 0.095, 0.26, 1]) {
        const edge = r - width * k * Math.pow(1 - t, 0.78);
        xyz.push(Math.sin(angle) * edge, -Math.cos(angle) * edge, 0);
        const light = k === 0 ? 0.16 : k === 0.095 ? 1 : 0.82;
        rgba.push(light, light, light, (k === 1 ? 0 : 1) * (1 - t * t));
      }
      if (i === count) continue;
      for (let j = 0; j < 3; j++) {
        const a = base + i * 4 + j;
        indices.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
  geometry.setIndex(indices);
  return geometry;
}

const brush = stroke();
const sweeps: Record<string, [number, number]> = {
  practiceSword: [1.05, 0xffbc33],
  frostSaber: [1.15, 0xbfefff],
  energyKatana: [1.17, 0x68ffff],
  thunderHammer: [0.91, 0xffdf44],
  powerupGiantHammer: [0.91, 0xffdf44],
};

export function addSweep(model: THREE.Group): void {
  const spec = sweeps[model.userData.heldId];
  if (!spec || ribbons.has(model)) return;
  const [length, tint] = spec;
  const paint = new THREE.MeshBasicMaterial({ color: tint, vertexColors: true, transparent: true,
    toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
  paint.forceSinglePass = true;
  const ribbon = new THREE.Mesh(brush, paint);
  ribbon.scale.setScalar(length);
  ribbon.name = 'swing-ribbon';
  ribbon.visible = false;
  model.add(ribbon);
  ribbons.set(model, ribbon);
}
