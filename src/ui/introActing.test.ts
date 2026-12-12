import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { castLook } from '../mockup/styles/cast';
import { subjectById } from '../mockup/styles/catalog';
import { setVoltModelled, VOLT_MODELLED_URL } from '../mockup/styles/voltModelled';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { IntroActing } from './introActing';

test('each character acts on the story clock, rewinds and leaves the original joints intact', async () => {
  const bytes = readFileSync(new URL(VOLT_MODELLED_URL));
  await setVoltModelled(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  for (const { id } of [...CHARACTERS, ...SIDEKICKS]) {
    const rig = buildApprovedRig(subjectById(id), 2, { look: castLook(id) });
    const joints = new Set<THREE.Object3D>(Object.values(rig.joints));
    rig.root.traverse(n => { if (n.name.startsWith('eye-') || n.userData.eye) joints.add(n); });
    const state = () => Array.from(joints, n => [...n.position.toArray(), ...n.scale.toArray(), ...n.quaternion.toArray()]);
    const before = state();
    const acting = new IntroActing(id, rig);
    const sample = (t: number) => {
      let key = '';
      acting.draw(t, () => {
        const pose = state();
        assert.ok(pose.flat().every(Number.isFinite), id);
        key = JSON.stringify(pose);
      });
      assert.deepEqual(state(), before, id);
      return key;
    };
    try {
      const first = sample(1.35);
      assert.ok(new Set([first, sample(3.37), sample(5.6), sample(9.61)]).size >= 3, id);
      assert.equal(sample(1.35), first, id);
      assert.throws(() => acting.draw(4.12, () => { throw Error('interrupted draw'); }, id === 'shade'), /interrupted draw/);
      assert.deepEqual(state(), before, id);
    } finally {
      acting.dispose();
      rig.dispose();
    }
  }
});

test('the hatchling smiles after the rescue and clears the snout for the flame', () => {
  const rig = buildApprovedRig(subjectById('miniDragon'), 1, { look: castLook('miniDragon') });
  const head = rig.joints.head;
  const original = [...head.children];
  const acting = new IntroActing('miniDragon', rig);
  const width = (time: number) => {
    const box = new THREE.Box3();
    acting.draw(time, () => {
      for (const mesh of head.children) {
        if (mesh instanceof THREE.Mesh && !original.includes(mesh) && mesh.visible) {
          mesh.geometry.computeBoundingBox();
          box.union(mesh.geometry.boundingBox!);
        }
      }
    });
    return box.getSize(new THREE.Vector3()).x;
  };
  try {
    assert.ok(width(1.4) > 0 && width(1.4) < .3);
    assert.equal(width(6), 0);
    assert.ok(width(9.8) > .7 && width(13) > .7);
  } finally {
    acting.dispose();
    assert.deepEqual(head.children, original);
    rig.dispose();
  }
});

test('every grounded fighter has a supporting foot during the card hold and restores its root', async () => {
  const { poseFightStance } = await import('../rigs/poses');
  for (const { id } of CHARACTERS) {
    if (id === 'nova') continue;
    const rig = buildApprovedRig(subjectById(id), 1.8, { look: castLook(id) });
    const feet: THREE.Object3D[] = [];
    rig.root.traverse(node => { if (/ankle/i.test(node.name) && !(node instanceof THREE.Mesh)) feet.push(node); });
    const acting = new IntroActing(id, rig);
    const box = new THREE.Box3();
    try {
      assert.equal(feet.length, 2, id);
      const root = rig.root.position.clone();
      for (let n = 0; n < 120; n++) {
        rig.setPose(poseFightStance(n / 20), 1);
        rig.update(.05);
        acting.draw(16 + n / 20, () => {
          rig.root.updateMatrixWorld(true);
          const low = Math.min(...feet.map(f => box.setFromObject(f, true).min.y));
          assert.ok(Math.abs(low) < .0001, id + ' at ' + n + ' rose ' + low);
        });
        assert.deepEqual(rig.root.position, root, id);
      }
    } finally { acting.dispose(); rig.dispose(); }
  }
});
