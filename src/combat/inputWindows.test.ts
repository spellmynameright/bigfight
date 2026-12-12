import assert from 'node:assert/strict';
import test from 'node:test';
import { TIMESTEP } from '../config';
import { CHARACTERS } from '../data/characters';
import type { WorldCtx } from '../entities/Entity';
import { Player } from '../entities/Player';
import { NetIntentSource } from '../net/inputCodec';
import { simPhase } from '../net/simPhase';
import { SimRegistry, StateIO } from '../net/snapshots';

const world = { requestHitbox() {}, fireProjectile() {} } as unknown as WorldCtx;

for (const def of CHARACTERS) {
  test(def.id + ' takes a combo tap on impact without shortening the freeze or skipping a swing', () => {
    const input = new NetIntentSource();
    const player = new Player(def, input);
    simPhase.resimulating = true;
    try {
      player.body.grounded = true;
      input.state.attackPressed = true;
      player.update(world, TIMESTEP);
      input.state.attackPressed = false;
      const first = def.combo[0]!;
      for (let i = 0; i < 90 && player.attackPhaseTime < first.windup; i++) player.update(world, TIMESTEP);
      const frozen = player.attackPhaseTime;
      player.hitstopTimer = 3 * TIMESTEP;
      for (let i = 0; i < 3; i++) {
        input.state.attackPressed = i === 1;
        player.update(world, TIMESTEP);
        assert.equal(player.attackPhaseTime, frozen);
        assert.equal(player.currentAttack, first);
      }
      for (let i = 0; i < 90 && player.currentAttack === first; i++) player.update(world, TIMESTEP);
      assert.equal(player.currentAttack?.id, def.combo[1]!.id);
      for (let i = 0; i < 90; i++) player.update(world, TIMESTEP);
      assert.equal(player.currentAttack, null);
    } finally {
      simPhase.resimulating = false;
      player.dispose();
    }
  });
}

test('a jump just before touchdown survives rollback, expires in air and never repeats', () => {
  const input = new NetIntentSource();
  const player = new Player(CHARACTERS[0]!, input);
  const io = new StateIO();
  const registry = new SimRegistry();
  simPhase.resimulating = true;
  try {
    player.state = 'fall';
    player.jumpsUsed = player.def.jumps;
    player.body.grounded = false;
    player.body.vel.y = -3;
    input.state.jumpPressed = true;
    player.update(world, TIMESTEP);
    input.state.jumpPressed = false;
    io.beginWrite();
    player.syncState(io, registry);
    const land = () => {
      player.body.grounded = true;
      player.afterPhysics(world);
      player.update(world, TIMESTEP);
    };
    for (let i = 0; i < 6; i++) player.update(world, TIMESTEP);
    land();
    assert.equal(player.body.grounded, true);
    io.beginRead();
    player.syncState(io, registry);
    player.update(world, TIMESTEP);
    land();
    assert.equal(player.body.vel.y, player.def.jumpVel);
    player.update(world, TIMESTEP);
    assert.equal(player.jumpsUsed, 1);
  } finally {
    simPhase.resimulating = false;
    player.dispose();
  }
});

test('a dance leaves rollback bytes untouched and gives up the pose immediately on hit', () => {
  const input = new NetIntentSource();
  const actor = new Player(CHARACTERS[0]!, input);
  const room = { ...world, stage: { colliders: { solids: [], oneWays: [] } } } as unknown as WorldCtx;
  const registry = new SimRegistry();
  const capture = () => {
    const io = new StateIO();
    io.beginWrite();
    actor.syncState(io, registry);
    return io;
  };
  try {
    actor.body.grounded = true;
    const initial = capture();
    for (let n = 0; n < 26; n++) actor.update(room, TIMESTEP);
    const idle = capture();
    initial.beginRead();
    actor.syncState(initial, registry);
    assert.ok(actor.playEmote('orbit', false));
    for (let n = 0; n < 26; n++) actor.update(room, TIMESTEP);
    const dancing = capture();
    assert.deepEqual(dancing.buffer.slice(0, dancing.length), idle.buffer.slice(0, idle.length));
    assert.equal(actor.rig.weaponSocket.visible, false);
    actor.onHit({ damage: 3, kb: 1, hitstun: 0.2, launched: false, angleRad: 0 });
    assert.equal(actor.rig.weaponSocket.visible, true);
    assert.equal(actor.playEmote('wave', false), false);
  } finally {
    actor.dispose();
  }
});
