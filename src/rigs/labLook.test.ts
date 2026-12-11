import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { characterById } from '../data/characters';
import { subjectById } from '../mockup/styles/catalog';
import { LAB_LOOKS } from '../mockup/styles/labLooks';
import { buildRelic } from '../mockup/styles/relic';
import { VOLT_NEW_EYE, VOLT_NEW_INK, VOLT_NEW_LOOK, buildVoltNew } from '../mockup/styles/voltLook';
import { VOLT_MODELLED_LOOK, VOLT_MODELLED_PIECES, VOLT_MODELLED_URL, buildVoltModelled, setVoltModelled, voltModelledLoaded } from '../mockup/styles/voltModelled';
import { OutlineHull } from '../render/outline';
import { approvedStyleFor } from './approvedStyles';
import { buildApprovedRig } from './ApprovedRig';
import { buildCharacterRig } from './characterBuilders';

/** Every drawn part of a model, in order: its shape, colours and place, so two builds compare part for part. */
function partSignature(root: THREE.Object3D): string[] {
  root.updateMatrixWorld(true);
  const parts: string[] = [];
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || node.userData.outlineHull || node.userData.outlineEdge) return;
    if (node.name === 'approved-ground-shadow') return;
    const material = node.material as THREE.MeshStandardMaterial;
    const at = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
    parts.push([
      node.geometry.type, material.color.getHexString(), material.emissive?.getHexString() ?? '-',
      at.x.toFixed(3), at.y.toFixed(3), at.z.toFixed(3),
    ].join(' '));
  });
  return parts;
}

function hullOf(root: THREE.Object3D): OutlineHull {
  const hull = root.children.find((child): child is OutlineHull => child instanceof OutlineHull);
  assert.ok(hull, 'the model has an ink hull');
  return hull;
}

const volt = characterById('volt');
const subject = { ...subjectById('volt'), palette: volt.palette };

test('the game still builds today\'s Volt: the approved Relic sentinel, never the Lab\'s NEW look', () => {
  assert.equal(approvedStyleFor('volt'), 'relic');
  const game = buildCharacterRig(volt);
  const today = buildApprovedRig(subject, volt.proportions.height);
  const fresh = new THREE.Group().add(buildRelic(subject).root);
  const next = buildApprovedRig(subject, volt.proportions.height, { look: VOLT_NEW_LOOK });
  try {
    assert.equal(game.root.name, 'approved-volt');
    game.root.traverse((node) => assert.ok(!node.name.startsWith('volt-modelled'), `the game's Volt has no modelled part (${node.name})`));
    assert.deepEqual(partSignature(game.root), partSignature(today.root), 'the game\'s Volt is the approved rig as the Lab builds it');
    assert.equal(partSignature(game.root).length, partSignature(fresh).length, 'part for part the Relic sentinel');
    assert.notDeepEqual(partSignature(game.root), partSignature(next.root), 'the NEW look is a different model');
    const glows = new Set<string>();
    game.root.traverse((node) => {
      if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial) glows.add(node.material.emissive.getHexString());
    });
    assert.ok(!glows.has(new THREE.Color(VOLT_NEW_EYE).getHexString()), 'no part of the game\'s Volt has the NEW cyan eyes');
    assert.equal(hullOf(game.root).inkScale, 1, 'the game\'s Volt keeps the cast\'s ink');
  } finally {
    game.dispose();
    today.dispose();
    next.dispose();
  }
});

test('the NEW look keeps today\'s skeleton: the same joints at the same places, so every pose is the same', () => {
  const today = buildRelic(subject);
  const next = buildVoltNew(subject);
  const joints = (root: THREE.Object3D) => {
    const found: string[] = [];
    root.updateMatrixWorld(true);
    root.traverse((node) => {
      if (!node.name.startsWith('relic.')) return;
      const at = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
      found.push(`${node.name} ${at.x.toFixed(4)} ${at.y.toFixed(4)} ${at.z.toFixed(4)} ${node.rotation.x.toFixed(4)} ${node.rotation.z.toFixed(4)}`);
    });
    return found;
  };
  try {
    assert.ok(joints(today.root).length >= 12);
    assert.deepEqual(joints(next.root), joints(today.root));
    // Posed through a move, the joints still agree.
    for (const time of [0.2, 0.55, 0.9]) {
      today.animate(time, 'attack');
      next.animate(time, 'attack');
      assert.deepEqual(joints(next.root), joints(today.root), `attack at ${time} s`);
    }
  } finally {
    today.dispose();
    next.dispose();
  }
});

test('the NEW look draws its own ink width, and only its own', () => {
  const next = buildApprovedRig(subject, volt.proportions.height, { look: VOLT_NEW_LOOK });
  const kaze = buildCharacterRig(characterById('kaze'));
  try {
    assert.equal(next.root.name, 'approved-volt.new', 'named apart, so the ink hull cache never mixes it with today\'s');
    assert.equal(hullOf(next.root).inkScale, VOLT_NEW_INK);
    assert.ok(VOLT_NEW_INK > 1);
    assert.equal(hullOf(kaze.root).inkScale, 1);
  } finally {
    next.dispose();
    kaze.dispose();
  }
});

/** The modelled look's file, read as the Lab reads it. */
async function readModelled(): Promise<void> {
  const bytes = readFileSync(new URL(VOLT_MODELLED_URL));
  await setVoltModelled(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

/** Every drawn part under `root` that is not ink. */
function drawn(root: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh && !node.userData.outlineHull && !node.userData.outlineEdge && node.name !== 'approved-ground-shadow') found.push(node);
  });
  return found;
}

test('the modelled look hangs its Blender pieces on today\'s skeleton, each on its own joint', async () => {
  if (!voltModelledLoaded()) assert.throws(() => buildVoltModelled(subject), /not loaded/);
  await readModelled();
  const today = buildRelic(subject);
  const next = buildVoltModelled(subject);
  const joints = (root: THREE.Object3D) => {
    const found: string[] = [];
    root.updateMatrixWorld(true);
    root.traverse((node) => {
      if (!node.name.startsWith('relic.')) return;
      const at = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
      found.push(`${node.name} ${at.x.toFixed(4)} ${at.y.toFixed(4)} ${at.z.toFixed(4)} ${node.rotation.x.toFixed(4)} ${node.rotation.z.toFixed(4)}`);
    });
    return found;
  };
  try {
    assert.deepEqual(joints(next.root), joints(today.root), 'the same joints at the same places');
    for (const time of [0.2, 0.55, 0.9]) {
      today.animate(time, 'attack');
      next.animate(time, 'attack');
      assert.deepEqual(joints(next.root), joints(today.root), `attack at ${time} s`);
    }
    const parts = drawn(next.root);
    for (const part of parts) assert.match(part.name, /^volt-modelled\./, `only modelled parts are drawn (${part.name})`);
    for (const piece of Object.keys(VOLT_MODELLED_PIECES)) {
      assert.ok(parts.some((part) => `m${part.name.split('.')[1]}` === piece), `${piece} is drawn`);
    }
    // Each joint carries the modelled parts that stand where today's Volt draws that joint's parts, so every
    // pose moves the same limb (a forearm hung on the shoulder would swing stiff, a hand left on the hip would trail).
    // The joints are read from today's rig, never from the modelled look's own map, so a piece mapped wrong is caught.
    const pivots = new Set<string>();
    today.root.traverse((node) => { if (/^relic\.[a-z]+(\.[LR])?\.\d+$/i.test(node.name)) pivots.add(node.name); });
    assert.equal(pivots.size, 14, 'today\'s Volt has fourteen joints');
    const carried = (root: THREE.Object3D, joint: string) => {
      const box = new THREE.Box3();
      for (const part of drawn(root)) {
        let at = part.parent;
        while (at && !pivots.has(at.name)) at = at.parent;
        if (at?.name === joint) box.expandByObject(part);
      }
      return box;
    };
    for (const joint of pivots) {
      const was = carried(today.root, joint);
      if (was.isEmpty()) continue;
      const now = carried(next.root, joint);
      assert.ok(!now.isEmpty(), `${joint} carries a modelled part`);
      const off = now.getCenter(new THREE.Vector3()).distanceTo(was.getCenter(new THREE.Vector3()));
      assert.ok(off < 0.15, `${joint}'s parts stand where today's do (${off.toFixed(3)} off)`);
    }
    const triangles = parts.reduce((sum, part) => sum + (part.geometry.index?.count ?? part.geometry.getAttribute('position').count) / 3, 0);
    assert.ok(triangles < 6000, `under 6,000 triangles (${triangles})`);
    // Two round eyes that blink on their own, one each side of the face; the chest light never blinks.
    const eyes = parts.filter((part) => part.userData.eye);
    assert.equal(eyes.length, 2);
    assert.ok(eyes.every((eye) => eye.parent?.name === 'relic.head.0' && eye.userData.noOutline));
    assert.deepEqual(eyes.map((eye) => Math.sign(eye.position.x)).sort(), [-1, 1]);
    // Same height and footing as today's, so it stands as big as the fighter it replaces.
    today.animate(0, 'ready');
    next.animate(0, 'ready');
    const was = new THREE.Box3().setFromObject(today.root);
    const now = new THREE.Box3().setFromObject(next.root);
    assert.ok(Math.abs(now.min.y - was.min.y) < 0.02, `feet on today's floor (${now.min.y.toFixed(3)} against ${was.min.y.toFixed(3)})`);
    assert.ok(Math.abs((now.max.y - now.min.y) / (was.max.y - was.min.y) - 1) < 0.02, 'within 2% of today\'s height');
  } finally {
    today.dispose();
    next.dispose();
  }
});

/** The signed volume of each separate piece of `geometry` (welded by position), about the piece's own middle. */
function pieceVolumes(geometry: THREE.BufferGeometry): number[] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index ? index.count : position.count;
  const vertex = (i: number) => (index ? index.getX(i) : i);
  const key = (v: number) => `${position.getX(v).toFixed(4)},${position.getY(v).toFixed(4)},${position.getZ(v).toFixed(4)}`;
  const root = new Map<string, string>();
  const find = (k: string): string => {
    let at = k;
    while (root.get(at) !== at) at = root.get(at)!;
    root.set(k, at);
    return at;
  };
  for (let i = 0; i < count; i += 3) {
    const keys = [key(vertex(i)), key(vertex(i + 1)), key(vertex(i + 2))];
    for (const k of keys) if (!root.has(k)) root.set(k, k);
    root.set(find(keys[0]!), find(keys[1]!));
    root.set(find(keys[0]!), find(keys[2]!));
  }
  const pieces = new Map<string, number[]>();
  for (let i = 0; i < count; i += 3) {
    const k = find(key(vertex(i)));
    pieces.set(k, [...(pieces.get(k) ?? []), i]);
  }
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(position, vertex(i));
  return [...pieces.values()].map((triangles) => {
    const middle = new THREE.Vector3();
    for (const i of triangles) middle.add(at(i)).add(at(i + 1)).add(at(i + 2));
    middle.divideScalar(triangles.length * 3);
    return triangles.reduce((sum, i) => {
      const [a, b, c] = [at(i).sub(middle), at(i + 1).sub(middle), at(i + 2).sub(middle)];
      return sum + a.dot(b.cross(c)) / 6;
    }, 0);
  });
}

test('every piece of the modelled look faces outward, so none is culled away (an eye drawn inside out vanishes)', async () => {
  await readModelled();
  const rig = buildVoltModelled(subject);
  try {
    for (const part of drawn(rig.root)) {
      pieceVolumes(part.geometry).forEach((volume, i) => assert.ok(volume > 0, `${part.name} piece ${i} faces outward (${volume.toFixed(5)})`));
    }
  } finally {
    rig.dispose();
  }
});

test('the modelled look moves as today\'s does: every joint turns the same way', async () => {
  await readModelled();
  const today = buildApprovedRig(subject, volt.proportions.height);
  const next = buildApprovedRig(subject, volt.proportions.height, { look: VOLT_MODELLED_LOOK });
  try {
    assert.equal(next.root.name, 'approved-volt.modelled');
    assert.equal(hullOf(next.root).inkScale, VOLT_NEW_INK);
    const calibration = (rig: object) => (rig as unknown as { calibration: unknown }).calibration;
    assert.ok(calibration(today), 'today\'s rig has measured its turns');
    assert.deepEqual(calibration(next), calibration(today));
  } finally {
    today.dispose();
    next.dispose();
  }
});

test('nothing outside the Character Lab reads the looks awaiting sign-off', () => {
  assert.deepEqual(Object.keys(LAB_LOOKS), ['volt']);
  const src = join(import.meta.dirname, '..');
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      const file = relative(src, path);
      if (!/\.ts$/.test(name) || /\.test\.ts$/.test(name) || file.startsWith('mockup/') || file === 'mockup.ts') continue;
      if (/from\s+['"][^'"]*(voltLook|voltModelled|labLooks)['"]/.test(readFileSync(path, 'utf8'))) offenders.push(file);
    }
  };
  walk(src);
  assert.deepEqual(offenders, []);
});
