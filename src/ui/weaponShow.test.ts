import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { TIMESTEP } from '../config';
import { events } from '../core/events';
import { WEAPONS } from '../data/weapons';
import { DEFAULT_FX_SETTINGS, fxSettings } from '../render/fx/viewSettings';

// Only the canvas-backed textures need a browser. Use the real rigs, attacks and collisions.
const gradient = () => ({ addColorStop() {} });
const paint = new Proxy({ createRadialGradient: gradient, createLinearGradient: gradient },
  { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) });
(globalThis as { document?: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => paint }),
};
const { ACTION_SECONDS, WeaponShow, takes } = await import('./weaponShow');

for (const weapon of WEAPONS) {
  test(weapon.name + ' hits its cast before the reveal and restores the menu on exit', () => {
    const take = takes[weapon.id];
    assert.ok(take);
    const camera = new THREE.PerspectiveCamera(26, 844 / 390, .1, 100);
    camera.position.set(0, 0, 4);
    const settings = fxSettings();
    const landed = new Set<string>();
    let shots = 0;
    let blasts = 0;
    const off = [
      events.on('hit', h => { if (h.victimKind && h.damage > 0) landed.add(h.victimKind); }),
      events.on('shoot', s => { if (s.kind !== 'freeze') shots++; }),
      events.on('explosion', () => { blasts++; }),
    ];
    try {
      for (const calm of [true, false]) {
        const show = new WeaponShow(weapon, camera, DEFAULT_FX_SETTINGS, calm);
        try {
          assert.ok(show.scene.getObjectByName('weapon:' + weapon.id));
          if (calm) {
            assert.equal(shots + blasts + landed.size, 0, 'a still must not play sounds while seeking');
          } else {
            for (let t = 0; t < (take.seconds ?? ACTION_SECONDS) - TIMESTEP; t += TIMESTEP) {
              show.update(TIMESTEP);
              // Drawing between ticks must preserve the facing and grip for the next tick.
              const before: number[] = [];
              show.scene.traverse(n => before.push(n.rotation.x, n.rotation.y, n.rotation.z));
              show.draw(() => show.scene.updateMatrixWorld());
              const after: number[] = [];
              show.scene.traverse(n => after.push(n.rotation.x, n.rotation.y, n.rotation.z));
              assert.deepEqual(after, before);
            }
            assert.deepEqual(landed, new Set(take.foes.map(([id]) => id)));
            assert.equal(shots, weapon.slashWave?.bothDirections ? 2 : 1);
            assert.equal(blasts, weapon.ability.projectile?.explodeRadius ? 1 : 0);
          }
        } finally { show.dispose(); }
        assert.deepEqual(camera.position.toArray(), [0, 0, 4]);
        assert.equal(fxSettings(), settings);
      }
    } finally { for (const stop of off) stop(); }
  });
}
