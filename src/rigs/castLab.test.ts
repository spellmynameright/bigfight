import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { PedestalRoom } from '../mockup/PedestalRoom';
import { ALL_CHARS, LabRig, LAB_HEIGHT } from '../mockup/rigs';
import { castLook } from '../mockup/styles/cast';
import { SUBJECTS } from '../mockup/styles/catalog';
import { setVoltModelled, VOLT_MODELLED_URL, voltModelledLoaded } from '../mockup/styles/voltModelled';
import { buildApprovedRig } from './ApprovedRig';
import { poseHit, poseIdle, poseRun } from './poses';

async function loadVolt() {
  if (voltModelledLoaded()) return;
  const bytes = readFileSync(new URL(VOLT_MODELLED_URL));
  await setVoltModelled(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

test('the cast comparison has a complete, independently disposable model for every character', async () => {
  await loadVolt();
  for (const subject of SUBJECTS) {
    const look = castLook(subject.id);
    const original = buildApprovedRig(subject, 2);
    const candidate = buildApprovedRig(subject, 2, { look });
    const remaining = new Set<THREE.BufferGeometry>();
    try {
      assert.equal(original.root.name, 'approved-' + subject.id);
      assert.equal(candidate.root.name, original.root.name + '.cast');
      const parts = (root: THREE.Object3D) => {
        const shapes = new Set<THREE.BufferGeometry>();
        root.traverse((node) => {
          if (node instanceof THREE.Mesh && !node.userData.outlineHull && !node.userData.outlineEdge) shapes.add(node.geometry);
        });
        return shapes;
      };
      const shapes = parts(candidate.root);
      for (const g of shapes)
        if (g.userData.castSculpture) {
          remaining.add(g);
          g.addEventListener('dispose', () => remaining.delete(g));
          g.computeBoundingBox();
          const bounds = g.boundingBox!;
          assert.ok([...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite), subject.id);
        }
      assert.ok(remaining.size > 0, subject.id + ' has no new sculpture');
      for (const pose of [poseIdle, (t: number) => poseRun(t, 1), poseHit, poseIdle]) {
        for (let f = 0; f < 6; f++) {
          candidate.setPose(pose(f / 60), 1);
          candidate.update(1 / 60);
        }
        candidate.root.updateMatrixWorld(true);
        candidate.root.traverse((n) => assert.ok(n.matrixWorld.elements.every(Number.isFinite), subject.id + ' ' + n.name));
      }
      const live = parts(original.root);
      for (const g of live) assert.ok(!g.userData.castSculpture, subject.id + ' altered the approved model');
      for (const g of shapes) assert.ok(!live.has(g), subject.id + ' shares a disposable surface');
    } finally {
      candidate.dispose();
      original.dispose();
    }
    assert.equal(remaining.size, 0, subject.id + ' left geometry behind');
  }
});

test('reworked masks and faces keep the blink controls on the visible eyes', () => {
  for (const id of ['shade', 'blaze', 'rex']) {
    const rig = castLook(id).build(SUBJECTS.find((s) => s.id === id)!);
    try {
      for (const side of ['left', 'right']) {
        const eye = rig.root.getObjectByName('eye-' + side);
        assert.ok(eye?.children.length, id + ' ' + side);
      }
    } finally {
      rig.dispose();
    }
  }
});

function sculpture(root: THREE.Object3D) {
  const shapes = new Set<THREE.BufferGeometry>();
  root.traverse((node) => {
    if (node instanceof THREE.Mesh && node.geometry.userData.castSculpture && !node.userData.outlineHull && !node.userData.outlineEdge) {
      shapes.add(node.geometry);
    }
  });
  return Array.from(shapes, (geometry) => {
    const vertices = geometry.getAttribute('position').array;
    return createHash('sha256')
      .update(Buffer.from(vertices.buffer, vertices.byteOffset, vertices.byteLength))
      .digest('hex');
  }).sort();
}

test('the solo stage and lobby show the same sculptures as New Models for every fighter', async () => {
  await loadVolt();
  const fighters = SUBJECTS.filter((subject) => subject.family === 'fighter');
  assert.deepEqual([...ALL_CHARS].sort(), fighters.map((subject) => subject.id).sort());
  const scene = new THREE.Scene();
  const lobby = new PedestalRoom(scene, []);
  lobby.setVisible(true);
  for (const id of ALL_CHARS) {
    const subject = fighters.find((fighter) => fighter.id === id)!;
    const comparison = buildApprovedRig(subject, LAB_HEIGHT, { look: castLook(id) });
    const solo = new LabRig(id);
    try {
      lobby.setFighter(0, id);
      const expected = sculpture(comparison.root);
      assert.ok(expected.length > 0, id);
      assert.deepEqual(sculpture(solo.root), expected, id + ' differs from the comparison');
      assert.deepEqual(sculpture(scene), expected, id + ' differs in the lobby');
    } finally {
      lobby.setFighter(0, null);
      solo.dispose();
      comparison.dispose();
    }
  }
});
