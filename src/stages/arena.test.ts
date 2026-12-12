import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GRAVITY, TIMESTEP } from '../config';
import { CHARACTERS, characterById } from '../data/characters';
import { LEVELS } from '../data/levels';
import { STAGES, stageById } from '../data/stages';
import type { WorldCtx } from '../entities/Entity';
import { Player } from '../entities/Player';
import { NetIntentSource } from '../net/inputCodec';
import { simPhase } from '../net/simPhase';
import { buildColliders } from '../physics/collision';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { arenaFor, flowerIn, rideArena, sideOn, type Arena } from '../physics/starfall';
import { ArenaMarks } from '../render/arenaMarks';

const sides = [-1, 1] as const;
const ids = ['kiteport', 'clockgarden', 'moonspire'];
const levels = LEVELS.filter(l => ids.includes(l.stageId));

function rider(id = 'volt', slot = 0) {
  const input = new NetIntentSource();
  const player = new Player(characterById(id), input);
  player.slotIndex = slot;
  return { player, input };
}

test('only the three islands have effects, with steady pairs in versus, custom and boss fights', () => {
  assert.deepEqual(STAGES.filter(s => arenaFor(s.id)).map(s => s.id), ids);
  assert.equal(levels.length, 9);
  for (const level of levels) {
    const arena = arenaFor(level.stageId, level.id)!;
    assert.equal(arena.alternate, [18, 21, 24].includes(level.id));
    if (level.bossId || !arena.alternate) {
      assert.deepEqual(arena, arenaFor(level.stageId));
      assert.deepEqual(arena, arenaFor(level.stageId, 0));
    }
    for (let f = 1; f <= 1200; f++) {
      const active = sides.filter(side => sideOn(arena, side, f));
      if (level.id === 21) assert.deepEqual(active, f % 90 ? [] : [f % 180 ? -1 : 1]);
      else if (arena.kind === 'spring') assert.deepEqual(active, f % 240 ? [] : sides);
      else if (arena.alternate) assert.deepEqual(active, [Math.floor(f / (level.id === 18 ? 300 : 240)) % 2 ? 1 : -1]);
      else assert.deepEqual(active, sides);
    }
  }
});

test('each slot rides only inside the marked span, with no lift during a freeze, a hit or a deliberate drop', () => {
  for (let i = 0; i < 4; i++) {
    const { player: p } = rider('volt', i);
    const b = p.body;
    for (const level of levels) for (const side of sides) {
      const a = arenaFor(level.stageId, level.id)!;
      const frame = a.kind === 'spring' ? a.period * (a.alternate && side === 1 ? 2 : 1)
        : a.alternate && side === 1 ? a.period : 1;
      for (const edge of sides) for (const delta of [0, 0.01]) {
        b.pos.x = side * (a.x + edge * (a.halfWidth + delta));
        b.grounded = a.kind === 'spring';
        b.pos.y = b.grounded ? 0 : 1;
        const before = b.grounded ? 0 : -10;
        const step = (f = frame) => {
          b.vel.y = before;
          const mask = rideArena(a, f, p, b.grounded, 1, 0);
          return { change: b.vel.y - before, mask };
        };
        assert.equal(step(0).change, 0);
        p.alive = false;
        assert.equal(step().change, 0);
        p.alive = true;
        p.hitstopTimer = 0.01;
        assert.equal(step().change, 0);
        p.hitstopTimer = 0;
        for (const state of ['launched', 'hitstun', 'landing', 'respawning', 'ko'] as const) {
          p.state = state;
          assert.equal(step().change, 0);
        }
        p.state = b.grounded ? 'idle' : 'fall';
        b.dropThroughTimer = 0.1;
        assert.equal(step().change, 0);
        b.dropThroughTimer = 0;
        p.intents.moveY = -1;
        assert.equal(step().change, 0);
        p.intents.moveY = 0;
        const { change, mask } = step();
        assert.equal(change > 0, delta === 0, level.name);
        assert.equal(mask, a.kind === 'wind' && delta === 0 ? 1 << i : 0);
      }
    }
    p.dispose();
  }
});

/** Real player input, physics and landing response, with the view suppressed as during rollback. */
function flight(arena: Arena, id: string, side: number, gravity: number, x = arena.x) {
  const { player, input } = rider(id);
  const def = stageById(arena.kind === 'wind' ? 'kiteport' : arena.kind === 'spring' ? 'clockgarden' : 'moonspire');
  const ctx = { stage: { colliders: buildColliders(def), blast: def.blast, respawnPoint: def.respawnPoint } } as WorldCtx;
  const world = new PhysicsWorld();
  const b = player.body;
  b.grounded = true;
  b.pos.x = side * x;
  let spent = 0;
  function tick(frame: number, jump = false, down = false) {
    input.applyFrame(Uint8Array.of(+jump, 0, down ? 129 : 0), 0);
    const grounded = b.grounded;
    player.update(ctx, TIMESTEP);
    spent = rideArena(arena, frame, player, grounded, gravity, spent);
    b.gravityScale *= gravity;
    world.step([b], ctx.stage.colliders, TIMESTEP);
    b.gravityScale /= gravity;
    player.afterPhysics(ctx);
  }
  return { player, b, tick };
}

test('all fighters ride either gust once, land, drop through the deck, then ride again', () => {
  simPhase.resimulating = true;
  try {
    const a = arenaFor('kiteport')!;
    for (const def of CHARACTERS) for (const side of sides) for (const gravity of [0.6, 1, 1.2]) {
      const { player, b, tick } = flight(a, def.id, side, gravity);
      tick(1);
      assert.equal(b.pos.y, 0);
      tick(2, true);
      assert.equal(player.jumpsUsed, 1);
      let peak = b.pos.y;
      for (let f = 3; f < 100 && !b.grounded; f++) {
        tick(f);
        peak = Math.max(peak, b.pos.y);
      }
      assert.ok(Math.abs(peak - a.height) < 0.003, def.id);
      assert.equal(b.pos.y, 3);
      assert.equal(player.jumpsUsed, 0);
      tick(100, true, true);
      for (let f = 101; f <= 145; f++) tick(f);
      assert.equal(b.pos.y, 0);
      tick(146, true);
      assert.ok(b.vel.y > def.jumpVel + GRAVITY * gravity * TIMESTEP, def.id);
      player.dispose();
    }
  } finally { simPhase.resimulating = false; }
});

test('on the flower beat Down stays planted, a normal jump wins, and a free bounce leaves air jumps available', () => {
  simPhase.resimulating = true;
  try {
    for (const level of levels.filter(l => l.stageId === 'clockgarden')) for (const side of sides) {
      const a = arenaFor(level.stageId, level.id)!;
      const { player, b, tick } = flight(a, 'titan', side, 1);
      const first = flowerIn(a, side, 0);
      const period = a.period * (a.alternate ? 2 : 1);
      for (let f = 1; f <= first; f++) tick(f, false, f === first);
      assert.ok(b.grounded);
      tick(first + period, true);
      assert.equal(b.vel.y, player.def.jumpVel + GRAVITY * TIMESTEP);
      for (let f = first + period + 1; f < first + 2 * period; f++) tick(f);
      assert.ok(b.grounded);
      tick(first + 2 * period);
      assert.equal(player.state, 'jump');
      assert.equal(player.jumpsUsed, 0);
      assert.ok(b.vel.y > 20);
      tick(first + 2 * period + 1, true);
      assert.equal(player.jumpsUsed, 1);
      player.dispose();
    }
  } finally { simPhase.resimulating = false; }
});

test('a moon ring slows descent only, keeps landings solid and allows fast falls', () => {
  simPhase.resimulating = true;
  try {
    const a = arenaFor('moonspire')!;
    for (const side of sides) {
      const normal = flight(a, 'volt', side, 1, 11);
      const drift = flight(a, 'volt', side, 1);
      for (let f = 1; f < 120; f++) {
        normal.tick(f, f === 1);
        drift.tick(f, f === 1);
        if (normal.b.vel.y >= 0 && !normal.b.grounded) assert.equal(normal.b.pos.y, drift.b.pos.y);
        if (f === 50) assert.ok(normal.b.grounded && drift.b.pos.y > 1);
        assert.ok(drift.b.vel.y >= -4.5);
      }
      assert.ok(drift.b.grounded);
      drift.b.pos.y = 9.1;
      drift.b.grounded = false;
      drift.b.vel.y = -11;
      drift.player.state = 'fall';
      drift.tick(120);
      assert.ok(drift.b.vel.y < -11);
      drift.tick(121);
      assert.equal(drift.b.vel.y, -4.5);
      drift.tick(122, false, true);
      assert.ok(drift.b.vel.y < -5);
      for (let f = 123; f <= 150; f++) drift.tick(f);
      assert.equal(drift.b.pos.y, 5.9);
      normal.player.dispose();
      drift.player.dispose();
    }
  } finally { simPhase.resimulating = false; }
});

test('arena cues follow the fight tick both ways, stay readable in reduced motion and leave the scene on exit', () => {
  for (const level of levels) {
    const a = arenaFor(level.stageId, level.id)!;
    const scene = new THREE.Scene();
    const marks = new ArenaMarks(scene, a, 4);
    marks.draw(0, [], 0, true);
    assert.equal(marks.group.visible, false);
    for (const motion of [true, false]) {
      for (const f of [1, a.period - 91, a.period - 90, a.period - 1, a.period, a.period + 40, a.period * 2, 1]) {
        if (f < 1) continue;
        marks.draw(f, [], 0, motion);
        assert.ok(marks.group.visible);
        for (const side of sides) {
          const lane = marks.group.children[side === -1 ? 0 : 1]!;
          assert.equal(lane.position.x, a.x * side);
          if (a.kind === 'spring') {
            const left = flowerIn(a, side, f);
            const bar = lane.getObjectByName('spring-charge')!;
            if (left === 0) assert.equal(bar.scale.x, 1);
            if (left <= 90) assert.ok(lane.getObjectByName('flower-warning')!.visible);
            if (left === 91) assert.equal(lane.getObjectByName('flower-warning')!.visible, false);
          } else {
            const column = lane.getObjectByName('air-column') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
            assert.equal(column.visible, sideOn(a, side, f));
            const size = column.geometry.boundingBox!.getSize(new THREE.Vector3());
            assert.ok(Math.abs(size.x - 2 * a.halfWidth) < 1e-6 && size.y === a.height);
            assert.ok(column.material.depthTest && !column.material.depthWrite);
          }
        }
      }
    }
    marks.dispose();
    assert.equal(scene.children.length, 0);
  }
});

test('a ride or brace is marked on its own fighter and clears on a rollback, a KO or a fast fall', () => {
  const players = Array.from({ length: 4 }, (_, i) => rider('volt', i).player);
  for (const id of ids) {
    const a = arenaFor(id)!;
    const marks = new ArenaMarks(new THREE.Scene(), a, 4);
    const feedback = marks.group.children.filter(c => c.name === 'rider');
    for (const p of players) {
      const b = p.body;
      p.alive = true;
      b.grounded = a.kind === 'spring';
      b.pos.x = -a.x;
      b.pos.y = b.grounded ? 0 : 2;
      b.vel.y = a.kind === 'moon' ? -2 : 5;
      p.intents.moveY = b.grounded ? -1 : 0;
      b.fastFalling = false;
    }
    const visible = () => feedback.map(m => m.visible);
    marks.draw(10, players, 15, true);
    assert.deepEqual(visible(), [true, true, true, true]);
    players[1]!.alive = false;
    players[2]!.body.pos.x = 0;
    players[3]!.intents.moveY = a.kind === 'spring' ? 0 : -1;
    marks.draw(5, players, 1, false);
    assert.deepEqual(visible(), [true, false, false, false]);
    if (a.kind === 'wind') {
      marks.draw(4, players, 0, false);
      assert.deepEqual(visible(), [false, false, false, false]);
    }
    marks.dispose();
  }
  for (const p of players) p.dispose();
});

test('the next air lane signals the switch without offering an early ride', () => {
  for (const level of levels) {
    const a = arenaFor(level.stageId, level.id)!;
    if (a.kind === 'spring' || !a.alternate) continue;
    const marks = new ArenaMarks(new THREE.Scene(), a, 1);
    const lanes = marks.group.children.slice(0, 2);
    for (const motion of [true, false]) {
      for (const f of [1, a.period - 61, a.period - 60, a.period - 1, a.period, a.period * 2 - 16, a.period - 1]) {
        marks.draw(f, [], 0, motion);
        for (const [index, lane] of lanes.entries()) {
          const active = sideOn(a, sides[index]!, f);
          assert.equal(lane.getObjectByName('incoming')?.visible, !active && a.period - f % a.period <= 60);
          assert.equal(lane.getObjectByName('current')?.visible, active);
        }
      }
    }
    marks.dispose();
  }
});
