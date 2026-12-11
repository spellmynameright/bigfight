import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BOSSES } from '../data/enemies';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { castUniformsOf, LIGHT_ROLES } from './castFinish';

// Some builders paint on a 2D canvas; the test runner has no DOM.
const fakeContext: object = new Proxy({}, { get: () => () => fakeContext, set: () => true });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }) };

/** The light strength and halo shield of every finished part of a rig. */
function marks(root: THREE.Object3D): { gains: number[]; shields: number[] } {
  const gains = new Set<number>();
  const shields = new Set<number>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      const uniforms = castUniformsOf(material);
      if (!uniforms) continue;
      gains.add(uniforms.castLampGain.value);
      shields.add(uniforms.castShield.value);
    }
  });
  return { gains: [...gains], shields: [...shields] };
}

test('every rig is built with its family\'s light: the boss strongest, fighters, sidekicks, and enemies quiet', () => {
  const golem = BOSSES.find((boss) => boss.id === 'lavaGolem')!;
  assert.deepEqual(marks(buildApprovedRig(subjectById('lavaGolem'), 1.8 * golem.scale).root), { gains: [LIGHT_ROLES.boss], shields: [0] });
  assert.deepEqual(marks(buildApprovedRig(subjectById('blaze'), 1.8).root), { gains: [LIGHT_ROLES.fighter], shields: [1] });
  assert.deepEqual(marks(buildApprovedRig(subjectById('volt'), 1.8).root), { gains: [LIGHT_ROLES.fighter], shields: [1] });
  assert.deepEqual(marks(buildApprovedRig(subjectById('magmaSlimeSmall'), 1.8).root), { gains: [LIGHT_ROLES.enemy], shields: [0] });
  assert.deepEqual(marks(buildApprovedRig(subjectById('magmaSlime'), 1.8).root), { gains: [LIGHT_ROLES.enemy], shields: [0] });
});
