import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Trails } from './Trails';

test('the launch trail tapers at the fighter and never joins two different launches', () => {
  const scene = new THREE.Scene();
  const trails = new Trails(scene);
  const handle = trails.acquire(0xffffff, 0.5);
  const visible = () => scene.children.filter(node => node.visible);
  for (let i = 0; i < 9; i++) handle.push(i * 0.12, 1, -0.5);
  trails.update(1 / 60);
  assert.equal(visible().length, 1);
  const geometry = (visible()[0] as THREE.Mesh).geometry;
  const pos = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  assert.ok(pos.getY(8) - pos.getY(9) > 0.1 && color.getW(8) > 0.1);
  assert.equal(pos.getY(16), pos.getY(17));
  assert.equal(color.getW(16), 0);
  handle.setActive(false);
  trails.update(0.1);
  handle.setActive(true);
  handle.push(-10, 3, -0.5);
  trails.update(1 / 60);
  assert.equal(visible().length, 0);
  handle.release();
});
