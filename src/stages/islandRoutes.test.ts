import assert from 'node:assert/strict';
import test from 'node:test';
import { TIMESTEP } from '../config';
import { characterById } from '../data/characters';
import { ISLAND_ROUTES } from '../data/islandRoutes';
import { Player } from '../entities/Player';
import { NetIntentSource } from '../net/inputCodec';
import { StateIO } from '../net/snapshots';
import { buildColliders } from '../physics/collision';
import { FERRY_HEIGHT, GATE_X, IslandEvents } from '../physics/islandEvents';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { LEVELS, WORLD_ONE_END } from '../data/levels';
import { stageById } from '../data/stages';
import { stageHint } from '../ui/campaignMap';

test('every Starfall visit has a distinct route, an actionable tip and isolated stage data', () => {
  const layouts = new Set<string>();
  const tips = new Set<string>();
  for (const level of LEVELS.slice(WORLD_ONE_END)) {
    const base = stageById(level.stageId);
    const stage = stageById(level.stageId, level.id);
    const hint = stageHint(stage.id, level.id)!;
    assert.notEqual(stage, base, level.name);
    assert.equal(stage.theme, base.theme);
    assert.ok(hint && hint.length <= 34, level.name);
    assert.ok(!tips.has(hint), hint);
    tips.add(hint);
    const key = JSON.stringify(stage.platforms);
    assert.ok(!layouts.has(key), level.name);
    layouts.add(key);
    assert.deepEqual(stageById(stage.id, level.id), stage);
    assert.notEqual(stageById(stage.id, level.id).platforms, stage.platforms);
    assert.equal(stageById(stage.id), base);
  }
  assert.equal(layouts.size, 9);
});

function setup(id: keyof typeof ISLAND_ROUTES, frame: number) {
  const route = ISLAND_ROUTES[id];
  const stage = stageById(route.theme, id);
  const colliders = buildColliders(stage);
  const event = new IslandEvents(route.event, colliders, stage.platforms);
  event.seek(frame);
  const player = new Player(characterById('volt'), new NetIntentSource());
  player.slotIndex = 0;
  player.body.grounded = true;
  player.body.pos.x = event.x;
  player.body.pos.y = 0;
  return { event, player, body: player.body, colliders, stage };
}

test('the ferry carries a passenger for a full crossing and restores both deck and collider on rewind', () => {
  const { event, body, colliders, stage } = setup(17, 0);
  const world = new PhysicsWorld();
  const io = new StateIO();
  body.pos.y = FERRY_HEIGHT;
  const start = body.pos.x;
  event.sync(io, 0);
  for (let frame = 1; frame <= 158; frame++) {
    event.seek(frame);
    event.carry([body]);
    world.step([body], colliders, TIMESTEP);
    assert.equal(body.grounded, true);
    assert.ok(Math.abs(body.pos.x - event.x) < 0.00001);
  }
  assert.ok(body.pos.x > start + 8);
  body.dropThroughTimer = 0.25;
  event.seek(159);
  const x = body.pos.x;
  event.carry([body]);
  assert.equal(body.pos.x, x);
  world.step([body], colliders, TIMESTEP);
  assert.ok(body.pos.y < FERRY_HEIGHT);
  io.beginRead();
  event.sync(io, 0);
  assert.equal(stage.platforms[stage.platforms.length - 1]!.x, start);
  const span = colliders.oneWays[colliders.oneWays.length - 1]!;
  assert.equal((span.minX + span.maxX) / 2, start);
});

test('the wave changes direction, and bracing or clearing the crest avoids its push', () => {
  for (const frame of [183, 549]) {
    const { player, body, event } = setup(18, frame);
    player.intents.moveY = -1;
    event.affect(player);
    assert.equal(body.vel.x, 0);
    player.intents.moveY = 0;
    body.pos.y = 2.5;
    event.affect(player);
    assert.equal(body.vel.x, 0);
    body.pos.y = 0;
    event.affect(player);
    assert.ok(body.vel.x * (frame === 183 ? 1 : -1) > 0 && body.vel.y > 0);
    // A crest gives one shove. It cannot recapture the rider all the way off the edge.
    body.vel.x = 0;
    event.seek(frame + 1);
    event.affect(player);
    assert.equal(body.vel.x, 0);
  }
});

test('storm warns before striking and only launches on the first flash', () => {
  const { player, body, event } = setup(19, 107);
  assert.ok(event.warning > 0.9);
  event.affect(player);
  assert.equal(body.vel.y, 0);
  event.seek(108);
  event.affect(player);
  assert.ok(body.vel.y > 0);
  body.vel.y = 0;
  event.seek(109);
  event.affect(player);
  assert.equal(body.vel.y, 0);
});

test('the pendulum and falling stars push once per pass and never take over hitstun', () => {
  for (const [id, frame] of [[20, 73], [24, 104]] as const) {
    const { event, player, body } = setup(id, frame);
    player.state = 'hitstun';
    event.affect(player);
    assert.equal(body.vel.x, 0);
    player.state = 'idle';
    event.affect(player);
    assert.ok(body.vel.x > 0 && body.vel.y > 0);
    body.vel.x = 0;
    event.seek(frame + 1);
    event.affect(player);
    assert.equal(body.vel.x, 0);
  }
});

test('a rising jet lifts fighters over the adjacent deck and respects deliberate drops', () => {
  const { event, player, body, colliders } = setup(21, 99);
  body.dropThroughTimer = 0.2;
  event.affect(player);
  assert.equal(body.vel.y, 0);
  body.dropThroughTimer = 0;
  event.affect(player);
  const world = new PhysicsWorld();
  for (let i = 0; i < 25; i++) world.step([body], colliders, TIMESTEP);
  assert.ok(body.pos.y > 4.5);
});

test('a bee delivery heals just one injured player, including across a snapshot restore', () => {
  const { event, player, body } = setup(22, 190);
  body.pos.x = event.target;
  event.affect(player);
  assert.ok(event.hasHeart);
  player.damage = 12;
  event.affect(player);
  assert.equal(player.damage, 4);
  const io = new StateIO();
  event.sync(io, 190);
  event.seek(730);
  assert.ok(event.hasHeart);
  io.beginRead();
  event.sync(io, 190);
  assert.ok(!event.hasHeart);
  player.slotIndex = 1;
  event.affect(player);
  assert.equal(player.damage, 4);
});

test('both gates require Down and leave the arrival clear of a return warp', () => {
  for (const side of [-1, 1]) {
    const { event, player, body } = setup(23, 11);
    body.pos.x = side * GATE_X;
    event.affect(player);
    assert.equal(body.pos.x, side * GATE_X);
    player.intents.moveY = -1;
    event.affect(player);
    assert.ok(side * body.pos.x < 0 && Math.abs(body.pos.x) < GATE_X - 1.2);
    event.seek(90);
    event.affect(player);
    assert.ok(side * body.pos.x < 0);
  }
});

test('eclipse alternates sides, pulls toward the active well and respects Down', () => {
  for (const frame of [180, 594]) {
    const { event, player, body } = setup(25, frame);
    body.pos.x = 0;
    player.intents.moveY = -1;
    event.affect(player);
    assert.equal(body.vel.x, 0);
    player.intents.moveY = 0;
    event.affect(player);
    assert.ok(frame === 180 ? body.vel.x < 0 : body.vel.x > 0);
  }
});
