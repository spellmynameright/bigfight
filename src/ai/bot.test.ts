import assert from 'node:assert/strict';
import { test } from 'node:test';
import { characterById } from '../data/characters';
import { stageById } from '../data/stages';
import { weaponById } from '../data/weapons';
import type { Player } from '../entities/Player';
import { FighterBot } from './FighterBot';
import type { SimView } from './SimView';
import { dodgeProjectile, usesWeapon } from './botCombat';
import { movementToward, recover, safeX, stageFloor, type BotBody } from './botStage';
import { nearestFighter, observe, ReactionBuffer, type SeenFighter } from './botView';

const rooftop = stageById('rooftop');
const body: BotBody = {
  pos: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, halfW: 0.42, height: 1.8,
  grounded: true, gravityScale: 1,
};
const target: SeenFighter = {
  x: 5, y: 0, vx: 0, vy: 0, halfW: 0.42, height: 1.8,
  grounded: true, gravityScale: 1, facing: -1,
  attack: null, attackTime: 0, invulnerableFor: 0, hitstop: 0,
};

test('reaction buffer returns old sightings, including after wrapping', () => {
  const history = new ReactionBuffer<number>(3);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((frame) => history.push(frame)), [
    undefined, undefined, undefined, 0, 1, 2, 3,
  ]);
});

test('walking stays inside a ledge and uses the extra floor on a walk-off stage', () => {
  const cavern = stageById('cavern');
  assert.equal(safeX(rooftop, stageFloor(rooftop), body, 50), 12 - 0.67);
  assert.equal(safeX(cavern, stageFloor(cavern), body, 50), 22 - 0.67);
  assert.equal(safeX(rooftop, stageFloor(rooftop), body, -50), -12 + 0.67);
  assert.equal(movementToward({ ...body, vel: { x: 10, y: 0 } }, 0.5, 55), -1);
  assert.equal(movementToward(body, -0.02, 55), 0);
});

test('recovery drifts inward, saves an air jump until needed and steers a launch inward', () => {
  const offstage = { ...body, grounded: false, pos: { x: 13, y: -0.25 }, vel: { x: 2, y: -3 } };
  const floor = stageFloor(rooftop);
  assert.deepEqual(recover(offstage, floor, rooftop, false, true, 13, 0), { moveX: -1, jump: true });
  assert.deepEqual(recover({ ...offstage, pos: { x: -13, y: 3 } }, floor, rooftop, false, true, 13, 0),
    { moveX: 1, jump: false });
  assert.deepEqual(recover(offstage, floor, rooftop, true, true, 13, 0), { moveX: -1, jump: false });
  assert.deepEqual(recover(offstage, floor, rooftop, false, false, 13, 0), { moveX: -1, jump: false });
  const nearLedge = { ...offstage, pos: { x: 9, y: 1.5 }, vel: { x: 10, y: 0 } };
  assert.deepEqual(recover(nearLedge, floor, rooftop, false, true, 13, 0), { moveX: -1, jump: false });
  assert.equal(recover(body, floor, rooftop, false, true, 13, 0), undefined);
});

test('nearest foe uses both axes and keeps slot order on ties', () => {
  const overhead = { x: 0, y: 6 };
  const near = { x: 3, y: 1 };
  const tied = { x: -3, y: 1 };
  assert.equal(nearestFighter(0, 0, [overhead, near, tied]), near);
  assert.equal(nearestFighter(0, 0, []), undefined);
});

function fakePlayer(slotIndex: number, teamId: number, x: number): Player {
  return {
    slotIndex, teamId, body: { ...body, pos: { x, y: 0 } }, alive: true,
    state: 'idle', facing: 1, currentAttack: null, invulnTimer: 0, hitstopTimer: 0,
    jumpsUsed: 0, def: characterById('volt'), weaponDef: null,
  } as Player;
}

function view(players: Player[], observed: {
  threats?: SimView['projectiles']['threats']; crates?: SimView['crates']['visibleCrates'];
} = {}): SimView {
  return {
    slot: 0, frame: 1, dt: 1 / 60, mode: 'teams', stage: rooftop, players, mobs: [], boss: null,
    projectiles: { threats: observed.threats ?? [] }, crates: { visibleCrates: observed.crates ?? [] },
  } as unknown as SimView;
}

test('team observations keep allies separate and copy the visible position', () => {
  const ally = fakePlayer(1, 1, 0.5);
  const enemy = fakePlayer(2, 2, 4);
  const seen = observe(view([fakePlayer(0, 1, 0), ally, enemy]), 1, true);
  enemy.body.pos.x = 9;
  assert.deepEqual(seen.foes.map(({ x }) => x), [4]);
  assert.deepEqual(seen.allies.map(({ x }) => x), [0.5]);
});

test('a weapon shot needs a crossing trajectory, facing and enough range', () => {
  const rifle = weaponById('laserRifle');
  assert.equal(usesWeapon(body, rifle, target, 1, 0, 1, 0), true);
  assert.equal(usesWeapon(body, rifle, target, -1, 0, 1, 0), false);
  assert.equal(usesWeapon(body, rifle, { ...target, y: 6 }, 1, 0, 1, 0), false);
  assert.equal(usesWeapon(body, weaponById('practiceSword'), { ...target, x: 1 }, 1, 0, 1, 0), true);
});

test('projectile defense reads the delayed trajectory and ignores a receding shot', () => {
  const shot = { teamId: 2, x: -5, y: 1, vx: 20, vy: 0, gravityScale: 0, radius: 0.2 };
  assert.equal(dodgeProjectile(body, [shot], 0.08, 0.2), shot);
  assert.equal(dodgeProjectile(body, [{ ...shot, vx: -20 }], 0.08, 0.2), undefined);
  assert.equal(dodgeProjectile(body, [{ ...shot, y: 3 }], 0.08, 0.2), undefined);
});

test('level endpoints wait for their own reaction delay and pulse attack for one step', () => {
  for (const [level, delay] of [[1, 24], [9, 5]] as const) {
    const cpu = new FighterBot(level, 734);
    const sight = view([fakePlayer(0, 1, 0), fakePlayer(1, 2, 0.5), fakePlayer(2, 2, -1)]);
    sight.players[1]!.alive = false;
    for (let frame = 1; frame <= delay; frame++) {
      cpu.think({ ...sight, frame });
      assert.equal(cpu.state.attackPressed, false);
    }
    cpu.think({ ...sight, frame: delay + 1 });
    assert.equal(cpu.state.aimX, -1);
    assert.equal(cpu.state.attackPressed, true);
    assert.equal(cpu.state.attackHeld, true);
    cpu.think({ ...sight, frame: delay + 2 });
    assert.equal(cpu.state.attackPressed, false);
    assert.equal(cpu.state.attackHeld, false);
  }
});

test('a bot takes the safe crate but passes up one the opponent can reach first', () => {
  for (const [crateX, direction] of [[-2, -1], [5, 1]] as const) {
    const cpu = new FighterBot(5, 42);
    const sight = view([fakePlayer(0, 1, 0), fakePlayer(1, 2, 8)], { crates: [{ x: crateX, y: 0.38 }] });
    for (let frame = 1; frame <= 15; frame++) cpu.think({ ...sight, frame });
    assert.equal(cpu.state.moveX, direction);
  }
});

test('strong bots jump away from hostile shots and leave allied shots alone', () => {
  for (const [level, teamId, jump] of [[9, 2, true], [9, 1, false], [1, 2, false]] as const) {
    const cpu = new FighterBot(level, 42);
    const sight = view([fakePlayer(0, 1, 0), fakePlayer(1, 2, 8)], {
      threats: [{ teamId, x: -4, y: 1, vx: 20, vy: 0, gravityScale: 0, radius: 0.2 }],
    });
    const frame = level === 9 ? 6 : 25;
    for (let step = 1; step <= frame; step++) cpu.think({ ...sight, frame: step });
    assert.equal(cpu.state.jumpPressed, jump);
  }
});
