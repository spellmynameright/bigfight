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
      if (/from\s+['"][^'"]*(voltLook|labLooks)['"]/.test(readFileSync(path, 'utf8'))) offenders.push(file);
    }
  };
  walk(src);
  assert.deepEqual(offenders, []);
});
