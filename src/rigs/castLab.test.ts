import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { ENEMIES } from '../data/enemies';
import { PedestalRoom } from '../mockup/PedestalRoom';
import { ALL_CHARS, LabRig, LAB_HEIGHT } from '../mockup/rigs';
import { castLook, prepareCast } from '../mockup/styles/cast';
import { SUBJECTS } from '../mockup/styles/catalog';
import { setVoltModelled, VOLT_MODELLED_URL, voltModelledLoaded } from '../mockup/styles/voltModelled';
import { buildApprovedRig, setPlaytestLook } from './ApprovedRig';
import { approvedStyleFor } from './approvedStyles';
import { BLEND, ENEMY_MOVES, FRAME, enemyStretches } from './motionScript';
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

test('the new eyes blink together and reopen while the cast stands on the stage', () => {
  // Volt and Titan retain their original helmet lights. The captain wears a patch.
  for (const subject of SUBJECTS.filter(({ id }) => id !== 'volt' && id !== 'titan')) {
    const rig = buildApprovedRig(subject, 2, { look: castLook(subject.id) });
    try {
      const eyes: THREE.Object3D[] = [];
      rig.root.traverse((node) => {
        if (node.name.startsWith('eye-') && node.children.some((c) => c instanceof THREE.Mesh && c.geometry.userData.castSculpture))
          eyes.push(node);
      });
      assert.equal(eyes.length, subject.id === 'captain' ? 1 : 2, subject.id + ' visible eyes');
      const open = eyes.map((eye) => eye.scale.y);
      let blink = false,
        reopened = false;
      for (let frame = 0; frame < 120; frame++) {
        rig.setPose(poseIdle(frame / 20), 1);
        rig.update(1 / 20);
        if (eyes.every((eye, i) => eye.scale.y < open[i]! * 0.4)) blink = true;
        if (blink && eyes.every((eye, i) => eye.scale.y > open[i]! * 0.9)) {
          reopened = true;
          break;
        }
      }
      assert.ok(blink && reopened, subject.id + ' blink');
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

test('the new boots return to a planted, wide stance after a run', () => {
  for (const subject of SUBJECTS.filter((s) => s.family === 'fighter' && approvedStyleFor(s.id) === 'vanguard')) {
    const model = castLook(subject.id).build(subject);
    try {
      for (const motion of ['ready', 'run', 'ready'] as const) {
        model.animate(0.23, motion);
        if (motion !== 'ready') continue;
        model.root.updateMatrixWorld(true);
        for (const side of ['left', 'right']) {
          const hip = model.root.getObjectByName('hip-' + side)!;
          const ankle = model.root.getObjectByName('ankle-' + side)!;
          const spread = ankle.getWorldPosition(new THREE.Vector3()).x - hip.getWorldPosition(new THREE.Vector3()).x;
          assert.ok((side === 'left' ? -spread : spread) > 0.09, subject.id + ' has no room between its boots');
          const up = new THREE.Vector3(0, 1, 0).transformDirection(ankle.matrixWorld);
          assert.ok(up.y > 0.99, subject.id + ' is standing on a boot edge');
        }
      }
    } finally {
      model.dispose();
    }
  }
});

test('Ghost keeps the star and the roots of the moving hem attached to the shroud', () => {
  const ghost = ENEMIES.find((e) => e.id === 'ghost')!;
  const subject = SUBJECTS.find((s) => s.id === ghost.id)!;
  const rig = buildApprovedRig(subject, 2, { look: castLook(ghost.id) });
  try {
    const shroud = rig.root.getObjectByName('head-0')!;
    const star = rig.root.getObjectByName('ghost-buckle')!;
    const wisps: THREE.Object3D[] = [];
    rig.root.traverse((node) => {
      if (/^tail-\d+$/.test(node.name)) wisps.push(node);
    });
    const local = (node: THREE.Object3D, y = 0) => shroud.worldToLocal(node.localToWorld(new THREE.Vector3(0, y, 0)));
    const fixed = [star, ...wisps].map((node) => ({ node, rest: local(node) }));
    const tips = wisps.map((node) => local(node, -0.5));
    const travel = wisps.map(() => 0);
    for (const move of ENEMY_MOVES) {
      for (const stretch of enemyStretches(ghost, move.id)) {
        for (let frame = 0; frame < Math.round(stretch.seconds / FRAME); frame++) {
          const pose = stretch.pose(frame * FRAME);
          rig.setPose(pose, stretch.blend?.(frame, pose) ?? BLEND);
          rig.update(FRAME);
          for (const { node, rest } of fixed) assert.ok(local(node).distanceTo(rest) < 1e-5, move.id + ' detached ' + node.name);
          wisps.forEach((node, i) => {
            travel[i] = Math.max(travel[i]!, local(node, -0.5).distanceTo(tips[i]!));
          });
        }
      }
    }
    assert.equal(wisps.length, 7);
    assert.ok(
      travel.every((d) => d > 0.03),
      'the hem must still sway',
    );
  } finally {
    rig.dispose();
  }
});

test('the family playtest uses the new cast in the regular match builder for every subject', async () => {
  await loadVolt();
  await prepareCast();
  try {
    for (const subject of SUBJECTS) {
      const rig = buildApprovedRig(subject, 2);
      try {
        assert.equal(rig.root.name, 'approved-' + subject.id + '.cast');
        rig.setPose(poseRun(0.3, 1), 1);
      } finally {
        rig.dispose();
      }
    }
  } finally {
    setPlaytestLook(undefined);
  }
  const original = buildApprovedRig(SUBJECTS[0]!, 2);
  assert.equal(original.root.name, 'approved-' + SUBJECTS[0]!.id);
  original.dispose();
});
