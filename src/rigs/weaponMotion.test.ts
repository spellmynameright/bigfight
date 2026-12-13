import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { TIMESTEP } from '../config';
import { CHARACTERS } from '../data/characters';
import { POWERUPS } from '../data/powerups';
import { poseAttack } from './poses';
import { events } from '../core/events';
import { WEAPONS } from '../data/weapons';
import type { WorldCtx } from '../entities/Entity';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { NetIntentSource } from '../net/inputCodec';

// Glow maps use a canvas. All transforms below are the live player's, including the pose blend.
const paint = { createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }),
  fillRect() {}, beginPath() {}, arc() {}, fill() {}, fillStyle: '' };
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, getContext: () => paint }),
};
const { Player } = await import('../entities/Player');
const { buildWeaponModel } = await import('./weaponBuilders');

test('held effects follow the move through contact and recovery on both sides of each rig', async () => {
  exerciseRoster();
  const { setVoltModelled, VOLT_MODELLED_URL } = await import('../mockup/styles/voltModelled');
  const bytes = readFileSync(new URL(VOLT_MODELLED_URL));
  await setVoltModelled(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const { castLook } = await import('../mockup/styles/cast');
  const { setPlaytestLook } = await import('./ApprovedRig');
  setPlaytestLook(castLook);
  try { exerciseRoster(); } finally { setPlaytestLook(undefined); }
});

function exerciseRoster(): void {
  const misses: string[] = [];
  for (const def of CHARACTERS) {
    const input = new NetIntentSource();
    const actor = new Player(def, input);
    let released = false;
    const physics = new PhysicsWorld();
    const bodies = [actor.body];
    const colliders = { solids: [{ minX: -30, maxX: 30, minY: -1, maxY: 0 }], oneWays: [] };
    const world = { stage: { colliders },
      requestHitbox() { released = true; }, fireProjectile() { released = true; } } as unknown as WorldCtx;
    const vertex = new THREE.Vector3();
    const tick = () => {
      actor.update(world, TIMESTEP);
      if (actor.hitstopTimer <= 0) physics.step(bodies, colliders, TIMESTEP);
      actor.afterPhysics(world);
      actor.group.updateMatrixWorld(true);
      const art = actor.rig.weaponSocket.children[0];
      if (art && actor.state !== 'weaponAbility' && !actor.autoSwingMove) {
        assert.equal(actor.rig.weaponSocket.visible, false, [def.id, art.name, actor.state].join('/'));
      }
      if (!art?.visible || !actor.rig.weaponSocket.visible) return;
      // The merged outline stores points in bone space. Measure the solid parts.
      art.traverseVisible(node => {
        if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh || node.userData.weaponEffect || node.name === 'swing-ribbon') return;
        const positions = node.geometry.getAttribute('position');
        for (let i = 0; i < positions.count; i++) {
          vertex.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
          if (vertex.y < -0.001) {
            const label = [def.id, art.name, actor.facing, actor.currentAttack?.poseId].join('/');
            assert.fail(label + ' below floor at ' + vertex.y.toFixed(3));
            break;
          }
        }
      });
    };
    try {
      actor.body.grounded = true;
      for (const weapon of WEAPONS) {
        const art = buildWeaponModel(weapon);
        actor.equipWeapon(weapon, art);
        assert.equal(actor.rig.weaponSocket.visible, false, 'hidden on equip ' + weapon.id);
        for (const facing of [-1, 1] as const) {
          actor.facing = facing;
          actor.weaponCooldown = 0;
          for (let i = 0; i < 5; i++) tick();
          const tag = def.id + '/' + weapon.id + '/' + facing;
          const axis = () => new THREE.Vector3(0, -1, 0).transformDirection(art.matrixWorld);
          const angle = () => Math.atan2(axis().y, facing * axis().x);
          released = false;
          input.state.weaponPressed = true;
          tick();
          input.state.weaponPressed = false;
          assert.ok(actor.rig.weaponSocket.visible && art.visible, tag + ' draw');
          let peak = angle();
          for (let i = 0; !released && i < 40; i++) {
            tick();
            peak = Math.max(peak, angle());
          }
          assert.ok(released, tag);
          const contact = angle();
          if (weapon.id === 'magmaCannon') {
            const mouth = art.localToWorld(new THREE.Vector3(.16, -.8, 0));
            const shot = weapon.ability.projectile!;
            const height = actor.body.pos.y + actor.body.height * .62 + shot.speed * TIMESTEP * Math.sin(shot.angleDeg * Math.PI / 180);
            if (Math.abs(mouth.y - height) > .18) misses.push(tag + ' detached lava ball');
          }
          assert.equal(art.visible, !['stickyBomb', 'blackHoleOrb'].includes(weapon.id), tag);
          const ribbon = art.getObjectByName('swing-ribbon');
          if (ribbon) assert.ok(ribbon.visible, tag);
          if (Math.abs(axis().z) > 0.24 || Math.abs(contact) > 0.8) misses.push(tag + ' off line');
          if (weapon.ability.poseId === 'slash') {
            actor.hitstopTimer = 3 * TIMESTEP;
            const held = art.matrixWorld.clone();
            for (let i = 0; i < 5 && actor.hitstopTimer > 0; i++) {
              tick();
              assert.ok(art.matrixWorld.equals(held), tag);
            }
            assert.equal(actor.hitstopTimer, 0, tag);
            for (let i = 0; i < 3; i++) tick();
            if (peak - contact < 0.55 || contact - angle() < 0.32) misses.push(tag + ' no sweep');
          }
          for (let i = 0; actor.currentAttack && i < 70; i++) tick();
          assert.ok(!actor.currentAttack && !actor.rig.weaponSocket.visible && !ribbon?.visible, tag);

          // The entire combo and all directional routes use the fighter's own moves.
          const routes = def.routes!;
          for (const end of [def.combo[2], ...Object.values(routes)]) {
            const y = end === routes.low || end === routes.dive ? -1 : end === routes.rise || end === routes.sky ? 1 : 0;
            if (end === routes.air || end === routes.sky || end === routes.dive) {
              input.state.jumpPressed = true;
              tick();
              input.state.jumpPressed = false;
              for (let i = 0; i < 12; i++) tick();
            }
            input.state.moveY = y;
            input.state.attackPressed = true;
            for (let i = 0; i < 100 && actor.currentAttack !== end; i++) tick();
            input.state.attackPressed = false;
            input.state.moveY = 0;
            assert.equal(actor.currentAttack, end, tag);
            released = false;
            for (let i = 0; !released && i < 40; i++) {
              tick();
            }
            assert.ok(released, tag);
            assert.equal(actor.rig.weaponSocket.visible, false, tag);
            assert.ok(!ribbon?.visible, tag + ' ' + end.id);
            for (let i = 0; actor.currentAttack && i < 80; i++) tick();
            for (let i = 0; !actor.body.grounded && i < 60; i++) tick();
            assert.ok(!actor.currentAttack && !actor.rig.weaponSocket.visible && !ribbon?.visible, tag);
          }
          assert.ok(art.getWorldPosition(new THREE.Vector3()).distanceTo(actor.rig.weaponSocket.getWorldPosition(new THREE.Vector3())) < 0.14, tag);
        }
      }
      for (const power of POWERUPS.filter(p => p.id === 'giantHammer' || p.id === 'freezeRay')) {
        for (const facing of [-1, 1] as const) {
          actor.facing = facing;
          actor.applyPowerup({ ...power, duration: 0.51 });
          const art = actor.rig.weaponSocket.children[0]!;
          const tag = def.id + '/' + power.id + '/' + facing;
          assert.ok(art.name.includes('powerup'), tag);
          released = false;
          actor.weaponCooldown = 0;
          input.state.weaponPressed = true;
          tick();
          input.state.weaponPressed = false;
          for (let i = 0; !released && i < 30; i++) tick();
          assert.ok(released && actor.rig.weaponSocket.visible && art.visible, tag);
          assert.ok(new THREE.Vector3(0, -1, 0).transformDirection(art.matrixWorld).x * facing > 0.88, tag);
          for (let i = 0; i < 55; i++) tick();
          assert.equal(actor.rig.weaponSocket.visible, false, tag);
          assert.equal(actor.rig.weaponSocket.children.length, 1, tag);
          assert.equal(actor.rig.weaponSocket.children[0]!.name, 'weapon:' + WEAPONS[WEAPONS.length - 1]!.id, tag);
        }
      }
    } finally { actor.dispose(); }
  }
  assert.equal(misses.length, 0, misses.slice(0, 10).join(', '));
}

test('every weapon has its own body motion through windup, contact and recovery', () => {
  const motions = new Set<string>();
  for (const { id, ability } of WEAPONS) {
    const { windup, active, recover } = ability;
    const samples = [windup * .55, windup, windup + active, windup + active + recover * .4].map(t => {
      const pose = poseAttack(ability.poseId, t / (windup + active + recover), ability);
      return JSON.stringify([pose.armR, pose.foreArmR, pose.armL, pose.torso, pose.legR]);
    });
    assert.equal(new Set(samples).size, samples.length, id + ' holds the same pose');
    const track = samples.join('/');
    assert.ok(!motions.has(track), id + ' repeats another weapon');
    motions.add(track);
  }
});

test('equipped blades leave normal combo strokes alone and disappear immediately on interruption', () => {
  const input = new NetIntentSource();
  const actor = new Player(CHARACTERS[0]!, input);
  const room = { stage: { colliders: { solids: [], oneWays: [] } }, requestHitbox() {}, fireProjectile() {} } as unknown as WorldCtx;
  const strokes: boolean[] = [];
  const off = events.on('attackStart', e => { if (!e.weapon) strokes.push(!!e.heldSweep); });
  try {
    const sword = WEAPONS.find(w => w.id === 'practiceSword')!;
    actor.equipWeapon(sword, buildWeaponModel(sword));
    actor.body.grounded = true;
    input.state.attackPressed = true;
    for (let i = 0; i < 120 && strokes.length < 3; i++) actor.update(room, TIMESTEP);
    assert.deepEqual(strokes, [false, false, false]);
    input.state.attackPressed = false;
    for (const interrupt of [
      () => actor.applyFreeze(.6),
      () => actor.onHit({ damage: 4, kb: 1, hitstun: .16, launched: false, angleRad: 0 }),
      () => actor.koReset({ x: 0, y: 0 }),
    ]) {
      actor.koReset({ x: 0, y: 0 });
      actor.weaponCooldown = 0;
      input.state.weaponPressed = true;
      actor.update(room, TIMESTEP);
      assert.ok(actor.rig.weaponSocket.visible);
      interrupt();
      assert.ok(!actor.rig.weaponSocket.visible);
    }
  } finally { off(); actor.dispose(); }
});

test('weapon explosions open at the impact point, including after view repair', async () => {
  const { ProjectileManager } = await import('../entities/Projectile');
  const scene = new THREE.Scene();
  const shots = new ProjectileManager(scene, 1);
  const room = { particles: { burst() {} }, requestHitbox() {} } as unknown as WorldCtx;
  try {
    for (const { id, ability } of WEAPONS) {
      const shot = ability.projectile;
      if (!shot?.explodeRadius) continue;
      shots.fire({ ...shot, lifetime: TIMESTEP }, 3, 2, 1, 'player', 1, 1, ability);
      shots.update(room, TIMESTEP, []);
      for (const repair of [false, true]) {
        if (repair) shots.reconcileView();
        scene.updateMatrixWorld(true);
        const bounds = new THREE.Box3();
        scene.traverseVisible(node => {
          if (node instanceof THREE.Mesh) bounds.expandByObject(node, true);
        });
        const size = bounds.getSize(new THREE.Vector3());
        assert.ok(size.x > 0 && size.x < shot.explodeRadius && size.y > size.x * .85, id + ' impact ' + size.toArray());
        assert.ok(bounds.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(3, 2, .32)) < .01, id);
      }
      shots.submitHitboxes(room);
      shots.update(room, TIMESTEP, []);
    }
  } finally { shots.dispose(); }
});
