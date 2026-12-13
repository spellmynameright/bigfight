import assert from 'node:assert/strict';
import test from 'node:test';
import { Group } from 'three';
import { WEAPONS, weaponById } from '../data/weapons';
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

function weaponFight(run: (actor: Player, step: (button?: 'attack' | 'weapon', aim?: -1 | 0 | 1) => void) => void): void {
  const input = new NetIntentSource();
  const actor = new Player(CHARACTERS.find(f => f.id === 'volt')!, input);
  simPhase.resimulating = true;
  try {
    actor.body.grounded = true;
    actor.equipWeapon(weaponById('magmaCannon'), new Group());
    run(actor, (button, aim = 0) => {
      input.state.attackPressed = button === 'attack';
      input.state.weaponPressed = button === 'weapon';
      input.state.aimX = aim;
      actor.update(world, TIMESTEP);
    });
  } finally {
    simPhase.resimulating = false;
    actor.dispose();
  }
}

test('a weapon tap seven frames into a jab waits for full recovery and survives rollback', () => {
  weaponFight((actor, step) => {
    const jab = actor.def.combo[0]!;
    const frames = Math.round((jab.windup + jab.active + jab.recover) / TIMESTEP);
    step('attack');
    for (let i = 1; i < 7; i++) step();
    step('weapon', -1);
    const io = new StateIO(), registry = new SimRegistry();
    io.beginWrite();
    actor.syncState(io, registry);
    for (const replay of [false, true]) {
      if (replay) {
        io.beginRead();
        actor.syncState(io, registry);
      }
      for (let i = 8; i < frames; i++) {
        step(undefined, 1);
        assert.equal(actor.currentAttack, jab);
        assert.equal(actor.weaponCooldown, 0);
      }
      step();
      assert.equal(actor.currentAttack, actor.weaponDef!.ability);
      assert.equal(actor.facing, -1);
      assert.equal(actor.weaponCooldown, actor.weaponDef!.cooldown);
    }
  });
});

test('a weapon tap in contact freeze cannot cancel the jab or start a combo', () => {
  weaponFight((actor, step) => {
    const jab = actor.def.combo[0]!;
    step('attack');
    for (let i = 0; i < 5; i++) step();
    actor.hitstopTimer = 2 * TIMESTEP;
    actor.onDealtHit({ damage: 3, kb: 2, hitstun: .15, launched: false, angleRad: 0 });
    step('weapon');
    step();
    assert.ok(Math.abs(actor.attackPhaseTime - jab.windup) < 1e-9);
    for (let i = 0; i < 10; i++) {
      step();
      assert.equal(actor.currentAttack, jab);
    }
    step();
    assert.equal(actor.currentAttack, actor.weaponDef!.ability);
  });
});

test('only a late tap survives hitstun, and an interruption cancels a queued weapon', () => {
  weaponFight((actor, step) => {
    const hit = () => actor.onHit({ damage: 3, kb: 2, hitstun: 12 * TIMESTEP, launched: false, angleRad: 0 });
    for (const tap of [0, 9, 11]) {
      step('attack');
      for (let i = 0; i < 6; i++) step();
      step('weapon');
      hit();
      for (let i = 0; i < 12; i++) {
        step(i === tap ? 'weapon' : undefined);
        if (i < 11) assert.equal(actor.state, 'hitstun');
      }
      assert.equal(actor.currentAttack, tap === 0 ? null : actor.weaponDef!.ability);
      actor.koReset({ x: 0, y: 0 });
      actor.body.grounded = true;
      actor.weaponCooldown = 0;
    }
  });
});

test('each weapon rejects early presses and fires on the exact cooldown boundary', () => {
  weaponFight((actor, step) => {
    for (const weapon of WEAPONS) {
      actor.koReset({ x: 0, y: 0 });
      actor.body.grounded = true;
      actor.equipWeapon(weapon, new Group());
      actor.weaponCooldown = 0;
      step('weapon');
      const frames = Math.round(weapon.cooldown / TIMESTEP);
      for (let i = 1; i < frames; i++) step(i === frames - 2 ? 'weapon' : undefined);
      assert.equal(actor.currentAttack, null, weapon.id);
      step('weapon');
      assert.equal(actor.currentAttack, weapon.ability, weapon.id);
      assert.equal(actor.weaponCooldown, weapon.cooldown, weapon.id);
    }
  });
});

test('a queued weapon belongs to its original loadout and never replaces a reserved combo', () => {
  weaponFight((actor, step) => {
    for (const combo of [false, true]) {
      step('attack');
      for (let i = 0; i < 5; i++) step();
      step(combo ? 'attack' : 'weapon');
      if (!combo) actor.equipWeapon(weaponById('frostSaber'), new Group());
      step(combo ? 'weapon' : undefined);
      for (let i = 0; i < 9; i++) step();
      assert.equal(actor.currentAttack, combo ? actor.def.combo[1] : null);
      assert.equal(actor.weaponCooldown, 0);
    }
  });
});
