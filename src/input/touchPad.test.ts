import assert from 'node:assert/strict';
import test from 'node:test';
import { STICK_CONFIG } from './stick';
import { emptySnapshot, TouchPadModel, type ButtonCircle } from './touchPad';

// A 844x390 phone: attack and jump at the bottom right, weapon above, pause in the corner.
const CIRCLES: ButtonCircle[] = [
  { id: 'attack', x: 640, y: 318, r: 52 },
  { id: 'jump', x: 760, y: 326, r: 42 },
  { id: 'weapon', x: 700, y: 210, r: 39 },
  { id: 'pause', x: 797, y: 45, r: 39 },
];

function pad(): TouchPadModel {
  const model = new TouchPadModel();
  model.setLayout(CIRCLES, (x) => x < 422);
  model.stick.configure('floating', STICK_CONFIG, 120, 290, { left: 60, top: 80, right: 380, bottom: 330 });
  return model;
}

function snap(model: TouchPadModel) {
  return model.snapshot(emptySnapshot());
}

test('a held button stays held every step until the finger lifts', () => {
  const model = pad();
  assert.equal(model.down(1, 640, 318), 'attack');
  for (let i = 0; i < 5; i += 1) assert.equal(snap(model).attack, true, `step ${i}`);
  model.up(1);
  assert.equal(snap(model).attack, false);
});

test('a tap shorter than a step still counts once', () => {
  for (const c of CIRCLES) {
    const model = pad();
    model.down(1, c.x, c.y);
    model.up(1);
    assert.equal(snap(model)[c.id], true, `${c.id}: seen on the next step`);
    assert.equal(snap(model)[c.id], false, `${c.id}: and only that step`);
  }
});

test('the last finger lifting releases ghost holds but preserves unread taps until a step or cancellation', () => {
  for (const c of CIRCLES) {
    const model = pad();
    model.down(1, 120, 290);
    model.move(1, 190, 290);
    model.down(2, c.x, c.y);
    model.releaseContacts();
    assert.equal(model.stickOwner, null);
    assert.equal(model.held(c.id), false);
    assert.deepEqual(snap(model), { ...emptySnapshot(), [c.id]: true });
    assert.deepEqual(snap(model), emptySnapshot());
    model.down(3, c.x, c.y);
    model.releaseAll();
    assert.deepEqual(snap(model), emptySnapshot());
  }
});

test('two buttons at once', () => {
  const model = pad();
  model.down(1, 640, 318);
  snap(model);
  model.down(2, 760, 326);
  const s = snap(model);
  assert.equal(s.attack, true);
  assert.equal(s.jump, true);
  model.up(1);
  const t = snap(model);
  assert.equal(t.attack, false);
  assert.equal(t.jump, true, 'lifting one finger keeps the other button');
});

test('a finger sliding from one button onto another moves the press', () => {
  const model = pad();
  model.down(1, 640, 318);
  snap(model);
  model.move(1, 700, 322); // the gap between attack and jump: keep holding attack
  assert.equal(snap(model).attack, true, 'a wobble into the gap keeps the hold');
  model.move(1, 755, 326); // onto jump
  const s = snap(model);
  assert.equal(s.attack, false, 'attack let go');
  assert.equal(s.jump, true, 'jump pressed');
  model.move(1, 700, 215); // onto weapon
  const t = snap(model);
  assert.equal(t.jump, false);
  assert.equal(t.weapon, true);
});

test('pause only answers a finger that lands on it', () => {
  const model = pad();
  model.down(1, 700, 210);
  model.move(1, 797, 45);
  assert.equal(snap(model).pause, false);
  assert.equal(snap(model).weapon, true);
  model.down(2, 797, 45);
  assert.equal(snap(model).pause, true);
});

test('the stick takes a finger on its side and a fresh finger takes it over', () => {
  const model = pad();
  assert.equal(model.down(1, 200, 250), 'stick');
  model.move(1, 280, 250);
  assert.equal(snap(model).moveX, 1);
  // A second finger on the stick side wins; the lost first finger no longer drives it.
  assert.equal(model.down(2, 150, 260), 'stick');
  model.up(1);
  model.move(2, 150, 260 - 60);
  const s = snap(model);
  assert.ok(s.moveY > 0.9, `the new finger drives (${s.moveY})`);
  model.up(2);
  assert.equal(snap(model).moveY, 0);
  // The empty right side does nothing.
  assert.equal(model.down(3, 560, 120), null);
});

test('a quick attack remembers the stick even when both thumbs lift before the step', () => {
  for (const sign of [-1, 1]) {
    const model = pad();
    model.down(1, 120, 210);
    model.move(1, 120, 210 - sign * 80);
    model.down(2, 640, 318);
    model.up(1);
    model.up(2);
    const first = snap(model);
    assert.equal(first.attack, true);
    assert.ok(first.moveY * sign > .5);
    assert.equal(snap(model).moveY, 0);
  }
});
