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
