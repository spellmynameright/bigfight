import assert from 'node:assert/strict';
import test from 'node:test';
import { STICK_CONFIG, StickModel, stickTilt } from './stick';

const R = STICK_CONFIG.radius;
const ZONE = { left: 0, top: 0, right: 1000, bottom: 1000 };

function stick(mode: 'floating' | 'fixed', home = { x: 150, y: 300 }): StickModel {
  const s = new StickModel();
  s.configure(mode, STICK_CONFIG, home.x, home.y, ZONE);
  return s;
}

test('a thumb resting inside the dead zone reads nothing', () => {
  const s = stick('floating');
  s.press(400, 400);
  const dead = R * STICK_CONFIG.deadZone;
  s.move(400 + dead - 0.5, 400);
  assert.equal(s.moveX, 0);
  assert.equal(s.moveY, 0);
  s.move(400 + dead + 2, 400);
  assert.ok(s.moveX > 0 && s.moveX < 0.2, `just past the dead zone reads a little (${s.moveX})`);
});

test('full tilt comes well before the rim', () => {
  const full = R * STICK_CONFIG.fullTilt;
  assert.ok(full < R * 0.8, 'full tilt sits inside the rim');
  assert.equal(stickTilt(full, STICK_CONFIG), 1);
  assert.ok(stickTilt(full - 4, STICK_CONFIG) < 1);
  const s = stick('floating');
  s.press(400, 400);
  s.move(400, 400 - full);
  assert.equal(s.moveX, 0);
  assert.ok(Math.abs(s.moveY - 1) < 1e-9, `up is positive and full (${s.moveY})`);
  assert.equal(s.baseY, 400, 'the base stays put inside the rim');
});

test('a floating base appears under the thumb and is dragged along past the rim', () => {
  const s = stick('floating');
  s.press(420, 380);
  assert.deepEqual([s.baseX, s.baseY], [420, 380], 'base under the thumb');
  s.move(420 + R + 100, 380);
  assert.equal(s.baseX, 420 + 100, 'base followed the thumb');
  assert.equal(s.knobX, 420 + R + 100, 'knob under the thumb, on the rim');
  assert.equal(s.moveX, 1);
  // Coming back the other way, the dragged base is the new centre.
  s.move(520 - 30, 380);
  const back: number = s.moveX;
  assert.ok(back < 0, `reads from where the base now is (${back})`);
  assert.equal(s.baseX, 520);
});

test('a floating base keeps inside its zone', () => {
  const s = new StickModel();
  s.configure('floating', STICK_CONFIG, 150, 300, { left: 60, top: 120, right: 300, bottom: 330 });
  s.press(10, 20);
  assert.deepEqual([s.baseX, s.baseY], [60, 120]);
});

test('a fixed base never moves', () => {
  const s = stick('fixed', { x: 150, y: 300 });
  s.press(160, 300);
  assert.deepEqual([s.baseX, s.baseY], [150, 300], 'base stays at its spot');
  assert.ok(s.moveX === 0, 'a thumb 10px off centre is in the dead zone');
  s.move(150 + R * 3, 300);
  assert.deepEqual([s.baseX, s.baseY], [150, 300], 'still at its spot after a long drag');
  assert.equal(s.knobX, 150 + R, 'knob stops at the rim');
  assert.equal(s.moveX, 1);
});

test('letting go reads nothing and puts the stick home', () => {
  const s = stick('floating', { x: 150, y: 300 });
  s.press(400, 400);
  s.move(470, 400);
  s.release();
  assert.equal(s.moveX, 0);
  assert.equal(s.moveY, 0);
  assert.equal(s.active, false);
  assert.deepEqual([s.baseX, s.baseY], [150, 300]);
});
