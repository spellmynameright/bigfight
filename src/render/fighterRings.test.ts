import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FighterRings, RING_BAND_OTHER, RING_BAND_YOU, RING_FADE_HEIGHT, RING_LIFT, RING_TILT, ringLook, type RingLook } from './fighterRings';
import type { LandingStage } from './warningMarks';

const look = (): RingLook => ({ visible: false, x: 0, y: 0, z: 0, radius: 0, alpha: 0 });

test('a ring sits with its front edge on the ground under the fighter', () => {
  const out = ringLook(2, 1, 0.42, 1, look());
  assert.equal(out.visible, true);
  assert.equal(out.x, 2);
  assert.ok(Math.abs(out.y - out.radius * Math.cos(RING_TILT) - (1 + RING_LIFT)) < 1e-9, 'front edge on the ground');
  assert.equal(out.alpha, 1);
  assert.ok(Math.abs(out.radius - 0.42) < 1e-9, 'as wide as the fighter\'s feet');
});

test('two fighters one unit apart stand in two separate rings, each a thin line', () => {
  const a = ringLook(0, 0, 0.42, 0, look());
  const b = ringLook(1, 0, 0.42, 0, look());
  const gap = (b.x - b.radius) - (a.x + a.radius);
  assert.ok(gap >= 0.1, `the rings meet: ${gap.toFixed(2)} units apart`);
  assert.ok(RING_BAND_YOU * a.radius <= 0.1 && RING_BAND_OTHER * a.radius <= 0.1, 'a ring\'s line is a tenth of a unit or less');
});

test('a ring lies behind the plane the fighters stand in, so anyone standing in it draws over it', () => {
  const scene = new THREE.Scene();
  const rings = new FighterRings(scene, [{ color: '#28c7fa', you: true }]);
  const stage = { colliders: { solids: [{ minX: -10, maxX: 10, minY: -2, maxY: 0 }], oneWays: [] }, blast: { left: -20, right: 20, top: 20, bottom: -10 } } as unknown as LandingStage;
  rings.update([{ alive: true, body: { pos: { x: 1, y: 0 }, halfW: 0.42 } }], stage);
  const mesh = rings.group.children[0] as THREE.Mesh;
  mesh.updateMatrixWorld();
  const box = new THREE.Box3().setFromObject(mesh);
  assert.ok(box.max.z <= 1e-6, `the nearest edge is at depth 0, never in front of a body (${box.max.z})`);
  assert.ok(box.min.y >= RING_LIFT - 1e-6, 'and nowhere under the ground');
  rings.dispose();
});

test('in the air the ring stays on the ground, smaller and fainter the higher the fighter, and goes over a gap', () => {
  const ground = ringLook(0, 0, 0.42, 0, look());
  const r0 = ground.radius;
  const mid = ringLook(0, RING_FADE_HEIGHT / 2, 0.42, 0, look());
  const high = ringLook(0, RING_FADE_HEIGHT * 3, 0.42, 0, look());
  assert.ok(mid.radius < r0 && mid.alpha < 1);
  assert.ok(high.radius < mid.radius && high.alpha < mid.alpha && high.alpha > 0, 'never quite gone while there is ground below');
  assert.ok(Math.abs(mid.y - mid.radius * Math.cos(RING_TILT) - RING_LIFT) < 1e-9, 'still on the ground');
  assert.equal(ringLook(0, 3, 0.42, null, look()).visible, false, 'nothing below: no ring');
});

test('one ring per fighter in its card colour: the player\'s bold and filled, the others thin; gone while knocked out', () => {
  const scene = new THREE.Scene();
  const rings = new FighterRings(scene, [{ color: '#28c7fa', you: true }, { color: '#ff5a8a', you: false }]);
  const meshes = rings.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  assert.equal(meshes.length, 2);
  const u = meshes.map((m) => m.material.uniforms);
  assert.equal(u[0]!.uColor!.value.getHexString(), new THREE.Color('#28c7fa').getHexString());
  assert.equal(u[1]!.uColor!.value.getHexString(), new THREE.Color('#ff5a8a').getHexString());
  assert.equal(u[0]!.uBand!.value, RING_BAND_YOU);
  assert.equal(u[1]!.uBand!.value, RING_BAND_OTHER);
  assert.ok(RING_BAND_YOU > RING_BAND_OTHER);
  assert.ok(u[0]!.uFill!.value > 0 && u[1]!.uFill!.value === 0);
  const stage = { colliders: { solids: [{ minX: -10, maxX: 10, minY: -2, maxY: 0 }], oneWays: [] }, blast: { left: -20, right: 20, top: 20, bottom: -10 } } as unknown as LandingStage;
  const body = (x: number) => ({ pos: { x, y: 0 }, halfW: 0.42 });
  rings.update([{ alive: true, body: body(-3) }, { alive: false, body: body(3) }], stage);
  assert.equal(meshes[0]!.visible, true);
  assert.equal(meshes[0]!.position.x, -3);
  assert.equal(meshes[1]!.visible, false, 'no ring while knocked out');
  rings.dispose();
  assert.equal(scene.children.length, 0);
});
