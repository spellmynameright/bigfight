import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { Trails } from '../render/Trails';
import { FRICTION_GROUND, TIMESTEP } from '../config';
import { CHARACTERS, characterById } from '../data/characters';
import type { WorldCtx } from '../entities/Entity';
import { Player } from '../entities/Player';
import { NetIntentSource } from '../net/inputCodec';
import { SimRegistry, StateIO } from '../net/snapshots';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { HitResolver } from './HitResolver';

const trails = new Trails(new Scene());

function duel(id: string, target = 'volt', facing: 1 | -1 = 1) {
  const pad = new NetIntentSource();
  const actor = new Player(characterById(id), pad);
  const rival = new Player(characterById(target), new NetIntentSource());
  const players = [actor, rival];
  const registry = new SimRegistry();
  for (const p of players) {
    p.body.grounded = true;
    registry.register(p.id, p);
  }
  rival.setTeam(2);
  actor.facing = facing;
  rival.body.pos.x = facing * 1.18;
  const resolver = new HitResolver();
  const physics = new PhysicsWorld();
  const colliders = { solids: [{ minX: -30, maxX: 30, minY: -2, maxY: 0 }], oneWays: [] };
  const world = { players, trails, stage: { colliders }, requestHitbox: resolver.submit.bind(resolver) } as unknown as WorldCtx;
  const step = (buttons = 0, y = 0, x = 0) => {
    pad.applyFrame(new Uint8Array([buttons, x, y]), 0);
    resolver.beginStep();
    for (const p of players) p.update(world, TIMESTEP);
    physics.step(players.filter(p => p.hitstopTimer <= 0).map(p => p.body), colliders, TIMESTEP);
    for (const p of players) p.afterPhysics(world);
    resolver.resolve(players);
  };
  const sync = (io: StateIO) => players.forEach(p => p.syncState(io, registry));
  const save = () => {
    const io = new StateIO();
    io.beginWrite();
    sync(io);
    return io;
  };
  return { actor, rival, step, save, sync, colliders, dispose: () => players.forEach(p => p.dispose()) };
}

for (const def of CHARACTERS) {
  test(def.id + ' connects all three taps against a resting opponent', () => {
    for (const { id: target } of CHARACTERS) {
      const { actor, rival, step, dispose } = duel(def.id, target);
      try {
        const hits: string[] = [];
        for (let i = 0; i < 105; i++) {
          const before = rival.damage;
          step(!i || actor.hitstopTimer > 0 && !actor.comboQueued && actor.comboIndex < 2 ? 2 : 0);
          if (rival.damage > before) hits.push(actor.currentAttack!.id);
          if (hits.length === 3 && !actor.currentAttack) break;
        }
        assert.deepEqual(hits, def.combo.map(a => a.id), def.id + ' vs ' + target + ': ' + hits);
        assert.equal(actor.currentAttack, null);
        step(2);
        assert.equal(actor.currentAttack, def.combo[0]);
      } finally { dispose(); }
    }
  });

  test(def.id + ' banks the direction on contact and restores the move in flight', () => {
    for (const y of [-127, 127]) {
      const { actor, rival, step, save, sync, dispose } = duel(def.id, 'volt', -1);
      try {
        step(2);
        for (let i = 0; i < 20 && !actor.hitstopTimer; i++) step();
        assert.ok(actor.hitstopTimer > 0);
        step(2 | 8, y);
        step();
        const banked = save();
        const advance = () => {
          for (let i = 0; i < 40 && actor.currentAttack === def.combo[0]; i++) step();
          assert.equal(actor.facing, -1);
          assert.equal(actor.currentAttack?.id, def.id + (y < 0 ? 'Break' : 'Air'));
          assert.equal(actor.body.grounded, y < 0);
          return save();
        };
        const start = advance();
        banked.beginRead();
        sync(banked);
        assert.deepEqual(advance().toBytes(), start.toBytes());
        const finish = () => {
          for (let i = 0; i < 45; i++) step();
          assert.ok(rival.damage > def.combo[0].damage);
          assert.equal(actor.currentAttack, null);
          return save().toBytes();
        };
        const expected = finish();
        start.beginRead();
        sync(start);
        assert.deepEqual(finish(), expected);
      } finally { dispose(); }
    }
  });

  test(def.id + ' can branch on the third tap and cannot redirect a banked swing', () => {
    for (const y of [-127, 127]) {
      const { actor, rival, step, dispose } = duel(def.id);
      try {
        const hits: string[] = [];
        for (let i = 0; i < 100; i++) {
          const before = rival.damage;
          const press = !i || actor.hitstopTimer > 0 && !actor.comboQueued && actor.comboIndex < 2;
          // Aim back during recovery, after committing to the forward strike.
          step(press ? 2 | 8 | 16 : 8, press && hits.length === 2 ? y : 0);
          if (rival.damage > before) hits.push(actor.currentAttack!.id);
        }
        assert.deepEqual(hits, [def.combo[0].id, def.combo[1].id, (y < 0 ? def.routes!.low : def.routes!.air).id]);
      } finally { dispose(); }
    }
  });

  test(def.id + ' can jump and attack together without a second lift', () => {
    const { actor, step, dispose } = duel(def.id);
    try {
      step(3, 127);
      assert.equal(actor.currentAttack, def.routes!.air);
      assert.ok(actor.body.vel.y > def.jumpVel - 1);
      assert.equal(actor.jumpsUsed, 1);
    } finally { dispose(); }
  });

  test(def.id + ' must finish recovery on a miss or a shield', () => {
    for (const block of [false, true]) {
      const { actor, rival, step, dispose } = duel(def.id);
      try {
        if (block) rival.shieldHits = 1;
        else rival.body.pos.x = 10;
        const opener = def.combo[0];
        const frames = Math.round((opener.windup + opener.active + opener.recover) / TIMESTEP);
        step(2);
        for (let i = 1; i < frames; i++) {
          step(i === Math.round(opener.windup / TIMESTEP) ? 2 : 0);
          assert.equal(actor.currentAttack, opener);
        }
        assert.equal(rival.damage, 0);
        assert.equal(rival.shieldHits, 0);
        for (let i = 0; i < 10 && actor.currentAttack === opener; i++) step();
        assert.equal(actor.currentAttack, def.combo[1]);
      } finally { dispose(); }
    }
  });
}

test('an unsteered opening step brakes at a ledge, but the player can commit to moving past it', () => {
  for (const def of CHARACTERS) {
    const first = def.combo[0];
    if (!first.stride || first.stride <= FRICTION_GROUND * 2.4 * TIMESTEP) continue;
    const edge = first.stride * first.windup + .001;
    for (const steer of [0, 127]) {
      const { actor, rival, step, colliders, dispose } = duel(def.id);
      try {
        colliders.solids[0]!.maxX = edge;
        rival.body.pos.x = -5;
        step(2, 0, steer);
        for (let i = 0; i < 15; i++) step(0, 0, steer);
        assert.equal(actor.body.pos.x > edge, !!steer, def.id);
      } finally { dispose(); }
    }
  }
});
