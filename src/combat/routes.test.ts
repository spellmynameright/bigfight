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
          assert.equal(actor.currentAttack?.id, def.id + (y < 0 ? 'Break' : 'Rise'));
          assert.equal(actor.body.grounded, true);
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
        assert.deepEqual(hits, [def.combo[0].id, def.combo[1].id, (y < 0 ? def.routes!.low : def.routes!.rise).id]);
      } finally { dispose(); }
    }
  });

  test(def.id + ' can jump and attack together without a second lift', () => {
    const { actor, step, dispose } = duel(def.id);
    try {
      step(3, 127);
      assert.equal(actor.currentAttack, def.routes!.sky);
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

for (const def of CHARACTERS) {
  test(def.id + ' aims on the first tap and launches straight overhead from either side', () => {
    for (const facing of [1, -1] as const) {
      for (const y of [-127, 127]) {
        const { actor, rival, step, dispose } = duel(def.id, 'volt', facing);
        try {
          step(2, y);
          assert.equal(actor.currentAttack?.id, def.id + (y < 0 ? 'Break' : 'Rise'));
          for (let i = 0; i < 20 && !rival.damage; i++) step();
          assert.ok(rival.damage > 0);
          assert.ok(actor.body.grounded);
          if (y > 0) {
            assert.ok(rival.body.vel.y > Math.abs(rival.body.vel.x) * 2);
            step(1);
            for (let i = 0; i < 17 && actor.currentAttack; i++) step();
            assert.equal(actor.state, 'jump');
            assert.equal(actor.jumpsUsed, 1);
          }
        } finally { dispose(); }
      }
    }
  });

  test(def.id + ' strikes above and below, once per aerial, and replays from windup', () => {
    for (const y of [-127, 0, 127]) {
      const { actor, rival, step, save, sync, dispose } = duel(def.id);
      try {
        for (const f of [actor, rival]) {
          f.body.grounded = false;
          f.body.pos.y = 9;
          f.state = 'fall';
          f.jumpsUsed = 1;
        }
        if (y) {
          rival.body.pos.y += y > 0 ? 1.84 : -1.84;
          rival.body.pos.x = 0;
        }
        step(2, y);
        const move = actor.currentAttack!;
        assert.equal(move.id, def.id + (y < 0 ? 'Dive' : y > 0 ? 'Sky' : 'Air'));
        const start = save();
        const run = () => {
          for (let i = 0; i < 20 && !rival.damage; i++) step();
          assert.equal(rival.damage, move.damage);
          if (y) assert.ok(y * rival.body.vel.y > 0, move.id);
          assert.equal(actor.jumpsUsed, 1);
          for (let i = 0; i < 45; i++) step();
          assert.equal(rival.damage, move.damage);
          return save().toBytes();
        };
        const expected = run();
        start.beginRead();
        sync(start);
        assert.deepEqual(run(), expected);
      } finally { dispose(); }
    }
  });
}

for (const def of CHARACTERS) {
  test(def.id + ' ducks during a low strike and stands back up in recovery', () => {
    const { actor, rival, step, dispose } = duel(def.id);
    try {
      rival.body.pos.x = 8;
      const standing = actor.hurtbox.rect().maxY;
      step(2, -127);
      const low = def.routes!.low;
      for (let i = 0; i < Math.round(low.windup / TIMESTEP); i++) step();
      assert.ok(actor.hurtbox.rect().maxY < standing);
      assert.equal(actor.hurtbox.rect().minY, 0);
      for (let i = 0; i < Math.round((low.active + low.recover * .75) / TIMESTEP); i++) step();
      assert.equal(actor.currentAttack, low);
      assert.equal(actor.hurtbox.rect().maxY, standing);
    } finally { dispose(); }
  });

  test(def.id + ' buffers a jump and aerial through a clean launch only', () => {
    for (const mode of ['hit', 'shield', 'miss']) {
      const { actor, rival, step, save, sync, dispose } = duel(def.id);
      try {
        rival.body.pos.x = mode === 'miss' ? 8 : .95;
        if (mode === 'shield') rival.shieldHits = 1;
        step(2, 127);
        const rise = def.routes!.rise;
        for (let i = 0; i < Math.round(rise.windup / TIMESTEP); i++) step();
        step(1, 0, 127);
        step(2, 127, 127);
        const banked = save();
        const follow = () => {
          for (let i = 0; i < 40 && actor.currentAttack === rise; i++) step(0, 0, 127);
          if (mode === 'hit') {
            assert.equal(actor.currentAttack, def.routes!.sky);
            for (let i = 0; i < 15 && rival.damage === rise.damage; i++) step(0, 0, 127);
            assert.equal(rival.damage, rise.damage + def.routes!.sky.damage);
            assert.ok(rival.body.pos.y - actor.body.pos.y > 1.1, def.id + ' chased past the opponent');
          } else {
            assert.equal(actor.currentAttack, null);
            assert.ok(actor.body.grounded);
            assert.equal(rival.damage, 0);
          }
          return save().toBytes();
        };
        const expected = follow();
        banked.beginRead();
        sync(banked);
        assert.deepEqual(follow(), expected);
      } finally { dispose(); }
    }
  });

  test(def.id + ' only spikes early airborne hits and never gains a jump on rebound', () => {
    for (const mode of ['early', 'late', 'ground', 'shield']) {
      const { actor, rival, step, dispose } = duel(def.id);
      try {
        const dive = def.routes!.dive;
        actor.body.grounded = false;
        actor.body.pos.y = mode === 'ground' ? 1.6 : 8;
        actor.state = 'fall';
        actor.jumpsUsed = def.jumps;
        rival.body.pos.x = 0;
        if (mode !== 'ground') {
          rival.body.grounded = false;
          rival.body.pos.y = 6.2;
          rival.state = 'fall';
        }
        if (mode === 'shield') rival.shieldHits = 1;
        if (mode === 'late') rival.body.pos.x = 5;
        step(2, -127);
        const contact = Math.round(dive.windup / TIMESTEP);
        for (let i = 0; i < contact + (mode === 'late' ? dive.spikeFrames! : 0); i++) step();
        if (mode === 'late') {
          rival.body.pos.x = 0;
          step();
        }
        assert.equal(actor.jumpsUsed, def.jumps);
        if (mode === 'shield') {
          assert.equal(rival.damage, 0);
          assert.equal(rival.shieldHits, 0);
          assert.ok(actor.body.vel.y < 0);
        } else {
          assert.equal(rival.damage, dive.damage);
          assert.equal(rival.body.vel.y < 0, mode === 'early');
          assert.equal(actor.body.vel.y > 0, !!dive.rebound);
        }
      } finally { dispose(); }
    }
  });
}

test('on contact the striker absorbs the hit while the attack and physics clocks hold', () => {
  for (const def of CHARACTERS) {
    for (const y of [127, -127]) {
      const { actor, rival, step, dispose } = duel(def.id);
      try {
        step(2, y);
        for (let i = 0; i < 20 && !rival.damage; i++) step();
        assert.ok(actor.hitstopTimer > 0);
        const pos = { ...actor.body.pos };
        const phase = actor.stateTime;
        const torso = actor.rig.joints.torso;
        const before = torso.quaternion.clone();
        step();
        assert.equal(actor.stateTime, phase);
        assert.deepEqual({ ...actor.body.pos }, pos);
        assert.ok(before.angleTo(torso.quaternion) > .002, actor.currentAttack?.id + ' froze on impact');
      } finally { dispose(); }
    }
  }
});

test('a jump tapped during the drive leads into an overhead hit against every fighter', () => {
  for (const def of CHARACTERS) {
    const { rise, sky } = def.routes!;
    for (const target of CHARACTERS) {
      const { actor, rival, step, dispose } = duel(def.id, target.id);
      const matchup = def.id + ' vs ' + target.id;
      try {
        rival.body.pos.x = .95;
        step(2, 127);
        for (let i = 0; i < Math.round(rise.windup / TIMESTEP) - 6; i++) step();
        step(1, 0, 127);
        step(2, 127, 127);
        for (let i = 0; i < 40 && rival.damage <= rise.damage; i++) step(0, 0, 127);
        assert.equal(rival.damage, rise.damage + sky.damage, matchup);
        assert.equal(actor.currentAttack, sky, matchup);
        assert.ok(rival.body.pos.y - actor.body.pos.y > 1.1, matchup);
      } finally { dispose(); }
    }
  }
});
