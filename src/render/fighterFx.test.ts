import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FighterFx, SQUASH_TIME } from './fx/fighterFx';
import { FlashGate, MAX_FLASHES_PER_SECOND, SOFT_TINT } from './fx/flashGate';

const DT = 1 / 60;
/** Freeze timer for `frames` frozen updates, as the hit resolver sets it. */
const hitstopSeconds = (frames: number): number => (frames - 0.5) / 60;

function target(x = 2, y = 0) {
  const group = new THREE.Group();
  group.position.set(x, y, 0);
  return { group, body: { pos: { x, y }, height: 1.8 }, hitstopTimer: 0, rigUpdates: 0, rig: { update() {} } };
}

/** Steps a frozen fighter the way the sim does: the freeze counts down, effects tick after it. */
function freeze(fx: FighterFx, t: ReturnType<typeof target>, frames: number, onFrame: (i: number) => void): void {
  for (let i = 0; i < frames + 2; i += 1) {
    t.hitstopTimer = Math.max(0, t.hitstopTimer - DT);
    fx.update(DT);
    onFrame(i);
  }
}

test('the hit shake moves only the drawn group, side to side on the ground, and dies out by the last frozen frame', () => {
  const fx = new FighterFx();
  const t = target();
  t.hitstopTimer = hitstopSeconds(12);
  fx.hitShake(t, true, 1);
  const offsets: number[] = [];
  freeze(fx, t, 12, () => {
    assert.equal(t.group.position.y, 0, 'a grounded shake moved the fighter up or down');
    offsets.push(t.group.position.x - t.body.pos.x);
  });
  assert.ok(Math.abs(offsets[0]!) > 0.03, `first frame offset ${offsets[0]}`);
  assert.ok(offsets[0]! * offsets[1]! < 0, 'the shake does not alternate sides');
  const frozen = offsets.slice(0, 11);
  for (let i = 1; i < frozen.length; i += 1) {
    assert.ok(Math.abs(frozen[i]!) <= Math.abs(frozen[i - 1]!) + 1e-9, `the shake grew at frame ${i}`);
  }
  assert.ok(Math.abs(frozen[frozen.length - 1]!) < Math.abs(offsets[0]!) * 0.15, 'still shaking hard on the last frozen frame');
  assert.equal(t.group.position.x, t.body.pos.x, 'an offset was left behind after the freeze');
  assert.equal(fx.isActive(t), false);
});

test('in the air the hit shake is up and down; the attacker shakes a third as much', () => {
  const fx = new FighterFx();
  const victim = target(0, 3);
  const attacker = target(1, 0);
  victim.hitstopTimer = attacker.hitstopTimer = hitstopSeconds(10);
  fx.hitShake(victim, false, 1);
  fx.hitShake(attacker, true, 1 / 3);
  victim.hitstopTimer -= DT;
  attacker.hitstopTimer -= DT;
  fx.update(DT);
  assert.equal(victim.group.position.x, 0);
  const v = Math.abs(victim.group.position.y - 3);
  const a = Math.abs(attacker.group.position.x - 1);
  assert.ok(v > 0, 'the airborne victim did not move');
  assert.ok(Math.abs(a / v - 1 / 3) < 1e-6, `attacker share ${a / v}`);
});

test('the fighter keeps animating its flash while the freeze pauses its own visual update', () => {
  const fx = new FighterFx();
  const t = target();
  let updates = 0;
  t.rig = { update: () => { updates += 1; } };
  t.hitstopTimer = hitstopSeconds(6);
  fx.hitShake(t, true, 1);
  freeze(fx, t, 6, () => {});
  assert.equal(updates, 5);
});

test('squash and stretch is about the feet, waits for its delay and settles back within 8 frames', () => {
  const fx = new FighterFx();
  const t = target();
  t.group.scale.set(1.1, 1.1, 1.1);
  fx.squash(t, 'land', -0.2);
  fx.update(DT);
  assert.ok(t.group.scale.y < 1.1 && t.group.scale.x > 1.1, 'a landing does not squash');
  const volume = t.group.scale.x * t.group.scale.y * t.group.scale.z;
  assert.ok(Math.abs(volume - 1.1 ** 3) / 1.1 ** 3 < 0.03, 'a landing squash changed the volume');
  for (let i = 1; i < Math.round(SQUASH_TIME / DT); i += 1) fx.update(DT);
  assert.deepEqual(t.group.scale.toArray(), [1.1, 1.1, 1.1]);
  assert.equal(t.group.position.y, 0, 'squash moved the feet');

  fx.squash(t, 'swing', 0.12, 5 * DT);
  for (let i = 0; i < 4; i += 1) {
    fx.update(DT);
    assert.deepEqual(t.group.scale.toArray(), [1.1, 1.1, 1.1], `the swing snapped ${i + 1} frames early`);
  }
  fx.update(DT);
  fx.update(DT);
  assert.ok(t.group.scale.x > 1.1, 'the swing did not snap forward');
  for (let i = 0; i < 9; i += 1) fx.update(DT);
  assert.deepEqual(t.group.scale.toArray(), [1.1, 1.1, 1.1]);
});

test('clear puts every fighter back on its body at its own scale', () => {
  const fx = new FighterFx();
  const t = target();
  t.hitstopTimer = hitstopSeconds(8);
  fx.hitShake(t, true, 1);
  fx.squash(t, 'jump', 0.16);
  fx.update(DT);
  fx.clear();
  assert.equal(t.group.position.x, t.body.pos.x);
  assert.deepEqual(t.group.scale.toArray(), [1, 1, 1]);
});

test('no fighter flashes more than three times in any second, and flashes off gives a soft tint', () => {
  const gate = new FlashGate();
  let shown = 0;
  const starts: number[] = [];
  for (let frame = 0; frame < 240; frame += 1) {
    const now = frame / 60;
    if (gate.admit(now, true) > 0) {
      shown += 1;
      starts.push(now);
    }
  }
  assert.ok(shown >= 9, `only ${shown} flashes in four seconds of hits`);
  for (let i = MAX_FLASHES_PER_SECOND; i < starts.length; i += 1) {
    assert.ok(starts[i]! - starts[i - MAX_FLASHES_PER_SECOND]! >= 1 - 1e-9, `four flashes within a second at ${starts[i]}`);
  }
  const soft = new FlashGate();
  assert.equal(soft.admit(0, false), SOFT_TINT);
});

test('the hit shake grows when the camera is far, so it still reads on small fighters', () => {
  const offset = (viewScale: number): number => {
    const fx = new FighterFx();
    fx.viewScale = viewScale;
    const t = target(0, 0);
    t.hitstopTimer = hitstopSeconds(8);
    fx.hitShake(t, true, 1);
    t.hitstopTimer -= DT;
    fx.update(DT);
    return Math.abs(t.group.position.x);
  };
  assert.ok(Math.abs(offset(2) / offset(1) - 2) < 1e-9, `far shake is ${offset(2) / offset(1)}x the near one`);
});
