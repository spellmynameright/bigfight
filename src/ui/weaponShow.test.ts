import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { TIMESTEP } from '../config';
import { events } from '../core/events';
import { WEAPONS } from '../data/weapons';
import { DEFAULT_FX_SETTINGS, fxSettings } from '../render/fx/viewSettings';
import { fxTime } from '../render/fx/fxClock';
import { Shape } from '../render/fx/FxField';

// Only the canvas-backed textures need a browser. Use the real rigs, attacks and collisions.
const gradient = () => ({ addColorStop() {} });
const paint = new Proxy({ createRadialGradient: gradient, createLinearGradient: gradient },
  { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) });
(globalThis as { document?: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => paint }),
};
const { ACTION_SECONDS, WeaponShow, takes } = await import('./weaponShow');

test('slow motion advances the strike and launch effects between simulation ticks', async () => {
  const { duels } = await import('./originDuels');
  for (const item of [...Object.keys(duels), ...WEAPONS]) {
    const id = typeof item === 'string' ? item : item.id;
    const camera = new THREE.PerspectiveCamera(26, 2, .1, 100);
    const show = new WeaponShow(item, camera, DEFAULT_FX_SETTINGS, false);
    try {
      let previous = -1;
      const duration = typeof item === 'string' ? 5 : takes[id]!.seconds ?? ACTION_SECONDS;
      for (let n = 0; n < duration * 60; n++) {
        show.update(TIMESTEP);
        const clock = fxTime();
        show.draw(() => {
          const time = show['fx'].material.uniforms.uTime!.value;
          assert.ok(time > previous, id + ' stalled at ' + n);
          assert.equal(show['fx'].edgeBack.material.uniforms.uTime!.value, time);
          previous = time;
        });
        assert.equal(show['fx'].material.uniforms.uTime!.value, clock);
      }
    } finally { show.dispose(); }
  }
});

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

test('Shade defends both ends of the bridge on the six beats of the fight', () => {
  const camera = new THREE.PerspectiveCamera(26, 844 / 390, .1, 100);
  camera.position.set(0, 1, 4);
  const settings = fxSettings();
  const hits: string[] = [];
  const launches: number[] = [];
  const beats: number[] = [];
  let time = 0;
  const off = events.on('hit', h => {
    hits.push(h.victimKind ?? 'player');
    beats.push(time * 2.4);
    if (h.launched) launches.push(Math.sign(h.dir.x));
  });
  try {
    for (const hz of [30, 60, 120]) {
      hits.length = launches.length = beats.length = 0;
      const still = new WeaponShow('shade', camera, DEFAULT_FX_SETTINGS, true);
      still.draw(() => still.scene.updateMatrixWorld());
      still.dispose();
      assert.deepEqual(hits, [], 'silent still');
      const show = new WeaponShow('shade', camera, DEFAULT_FX_SETTINGS, false);
      try {
        for (let n = 1; n <= hz * 5; n++) {
          time = n / hz;
          show.update(1 / hz);
          if (n % 4 === 0) show.draw(() => show.scene.updateMatrixWorld());
        }
        assert.deepEqual(hits, ['skeleton','skeleton','skeleton','captain','captain','captain']);
        assert.deepEqual(launches, [1, -1]);
        for (const [i, beat] of [1,2,3,6,7,8].entries()) {
          assert.ok(Math.abs(beats[i]! - beat) <= 2.4 / hz + .001, 'off beat at ' + hz);
        }
      } finally { show.dispose(); }
      assert.deepEqual(camera.position.toArray(), [0, 1, 4]);
      assert.equal(fxSettings(), settings);
    }
  } finally { off(); }
});

test('Shade clears the hood throughout the shrine shots and the duel', async () => {
  const { castLook } = await import('../mockup/styles/cast');
  const { subjectById } = await import('../mockup/styles/catalog');
  const { buildApprovedRig, setPlaytestLook } = await import('../rigs/ApprovedRig');
  const { IntroActing } = await import('./introActing');
  const { storyPose } = await import('./storyMotion');
  const rig = buildApprovedRig(subjectById('shade'), 1, { look: castLook('shade') });
  const acting = new IntroActing('shade', rig);
  const camera = new THREE.PerspectiveCamera(26, 1000 / 532, .1, 100);
  // Measure in head space. Allow for the thickness of each glove and
  // sample along each curved prop so a clear wrist alone cannot pass.
  const point = new THREE.Vector3(), center = new THREE.Vector3(0, .045, 0);
  function check(root: THREE.Object3D, shot: string, frame: number) {
    const head = root.getObjectByName('head')!;
    for (const [i, side] of ['left', 'right'].entries()) {
      const hand = root.getObjectByName('wrist-' + side)!;
      const shard = root.getObjectByName('shadow-shard-' + side)!;
      const label = `${shot} frame ${frame} ${side}`;
      head.worldToLocal(hand.localToWorld(point.set(0, -.04, 0)));
      assert.ok(point.distanceTo(center) > .51, label + ' glove overlaps hood');
      for (let n = 1; n <= 8; n++) {
        point.set((i ? 1 : -1) * .234, -.685, 0).multiplyScalar(n / 8);
        head.worldToLocal(shard.localToWorld(point));
        assert.ok(point.distanceTo(center) > .435, label + ' crosses face');
      }
    }
  }
  try {
    for (let n = 0; n < 600; n++) {
      rig.setPose(storyPose('shade', n / 60), 1);
      rig.update(1 / 60);
      acting.draw(n / 60, () => check(rig.root, 'story', n));
    }
    setPlaytestLook(castLook);
    const show = new WeaponShow('shade', camera, DEFAULT_FX_SETTINGS, false);
    try {
      const actor = show.scene.getObjectByName('approved-shade.cast')!;
      for (let n = 0; n < 300; n++) {
        show.update(1 / 60);
        show.draw(() => check(actor, 'duel', n));
      }
    } finally { show.dispose(); }
  } finally {
    setPlaytestLook(undefined);
    acting.dispose();
    rig.dispose();
  }
});

test('Shade plants his boots on the reward card without changing his hovering game pose', async () => {
  const { castLook } = await import('../mockup/styles/cast');
  const { subjectById } = await import('../mockup/styles/catalog');
  const { buildApprovedRig } = await import('../rigs/ApprovedRig');
  const { poseFightStance } = await import('../rigs/poses');
  const { IntroActing } = await import('./introActing');
  for (const look of [undefined, castLook('shade')]) {
    const rig = buildApprovedRig(subjectById('shade'), 1.8, { look });
    const acting = new IntroActing('shade', rig);
    const parent = new THREE.Group();
    parent.scale.setScalar(1.03);
    parent.add(rig.root);
    rig.root.scale.setScalar(.94);
    const feet = ['left', 'right'].map(side => rig.root.getObjectByName('ankle-' + side)!);
    const box = new THREE.Box3();
    let highest = 0;
    try {
      for (let frame = 0; frame < 360; frame++) {
        const t = frame / 60;
        rig.setPose(poseFightStance(t), 1);
        rig.update(1 / 60);
        parent.updateMatrixWorld(true);
        highest = Math.max(highest, box.setFromObject(feet[0]!, true).min.y);
        const before = rig.root.position.clone();
        acting.draw(14 + t, () => {
          parent.updateMatrixWorld(true);
          const lows = feet.map(foot => box.setFromObject(foot, true).min.y);
          assert.ok(Math.abs(Math.min(...lows)) < .0001, 'floating at frame ' + frame + ' ' + lows);
          assert.ok(Math.max(...lows) < .02, 'raised idle boot at frame ' + frame + ' ' + lows);
        });
        assert.deepEqual(rig.root.position, before);
      }
      assert.ok(highest > .05);
    } finally {
      acting.dispose();
      rig.dispose();
    }
  }
});

test('every rescue stops each attacker on the scored contacts without taking a hit', async () => {
  const { duels } = await import('./originDuels');
  for (const [id, duel] of Object.entries(duels)) {
    if (id === 'shade') continue; // The bridge also has camera cues between contacts.
    const camera = new THREE.PerspectiveCamera(26, 844 / 390, .1, 100);
    const contacts: number[] = [];
    const cleared: string[] = [];
    let time = 0;
    const off = events.on('hit', h => {
      assert.ok(h.victimKind, id + ' took a hit');
      contacts.push(time);
      if (h.launched) cleared.push(h.victimKind);
    });
    try {
      const still = new WeaponShow(id, camera, DEFAULT_FX_SETTINGS, true);
      still.dispose();
      assert.deepEqual(contacts, [], id + ' must be silent in reduced motion');
      for (const hz of [30, 60, 120]) {
        const fight = new WeaponShow(id, camera, DEFAULT_FX_SETTINGS, false);
        contacts.length = cleared.length = 0;
        try {
          for (let n = 1; n <= 5 * hz; n++) {
            time = n / hz;
            fight.update(1 / hz);
            if (n % 5 === 0) fight.draw(() => fight.scene.updateMatrixWorld());
            if (n === 5 * hz - 1) {
              // Large shards must finish dissolving before the story takes over.
              const geometry = fight['fx'].back.mesh.geometry;
              const times = geometry.getAttribute('iTime');
              const sizes = geometry.getAttribute('iSize');
              for (let k = 0; k < times.count; k++) {
                if (times.getZ(k) !== Shape.Debris || sizes.getW(k) < 1) continue;
                assert.ok(times.getX(k) + times.getY(k) <= fxTime(), id + ' cuts off debris at ' + hz);
              }
            }
          }
          assert.deepEqual(cleared, duel.rushes.map(r => r[0]), id);
          assert.equal(contacts.length, duel.pulses.length - 1, id);
          for (const [i, at] of contacts.entries()) {
            const beat = 5 * duel.pulses[i]! / duel.pulses[contacts.length]!;
            assert.ok(Math.abs(at - beat) <= 1 / hz + .001, id + ' missed beat ' + i + ' at ' + hz);
          }
        } finally { fight.dispose(); }
      }
    } finally { off(); }
  }
});
