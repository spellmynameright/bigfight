import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProjectileThreat } from '../../entities/Projectile';
import { HARD_TURN_SPEED, isHardTurn, matchShots, MotionFx, SHOT_TRAIL_SPEED, TURN_DUST_GAP, type MovingFighter, type MotionFxSink, type ShotPoint } from './motionFx';

const DT = 1 / 60;

function recorder() {
  const log: string[] = [];
  const sink: MotionFxSink = {
    turnDust: (_x, _y, dir) => log.push(`dust ${dir}`),
    shotTrail: (_x0, _y0, _x1, _y1, team) => log.push(`trail ${team}`),
    shotEnd: (x, _y, team) => log.push(`end ${team} ${x.toFixed(1)}`),
  };
  return { log, sink };
}

function runner(vx: number, facing: number, grounded = true): MovingFighter {
  return { alive: true, facing, body: { pos: { x: 0, y: 0 }, vel: { x: vx }, grounded } };
}

function shot(x: number, vx: number, teamId = 0): ProjectileThreat {
  return { teamId, x, y: 1, vx, vy: 0, gravityScale: 0, radius: 0.2 };
}

test('a hard turn is a skid on the ground from a run, not a slow turn or one in the air', () => {
  const run = { alive: true, grounded: true, facing: 1, vx: HARD_TURN_SPEED + 1 };
  assert.equal(isHardTurn(run, { ...run, facing: -1 }), true);
  assert.equal(isHardTurn({ ...run, vx: HARD_TURN_SPEED - 1 }, { ...run, facing: -1 }), false, 'walking');
  assert.equal(isHardTurn({ ...run, grounded: false }, { ...run, facing: -1 }), false, 'in the air');
  assert.equal(isHardTurn(run, { ...run, facing: -1, grounded: false }), false, 'jumping out of it');
  assert.equal(isHardTurn(run, run), false, 'no turn');
});

test('a skid kicks dust the way the fighter was running, once per skid', () => {
  const { log, sink } = recorder();
  const fx = new MotionFx(sink);
  const f = runner(8, 1);
  fx.update([f], [], DT);
  f.facing = -1;
  fx.update([f], [], DT);
  assert.deepEqual(log, ['dust 1']);
  // Turning straight back within the gap: no second puff.
  f.facing = 1;
  f.body.vel.x = -8;
  fx.update([f], [], DT);
  assert.deepEqual(log, ['dust 1']);
  for (let t = 0; t < TURN_DUST_GAP; t += DT) fx.update([f], [], DT);
  f.facing = -1;
  fx.update([f], [], DT);
  f.facing = 1;
  fx.update([f], [], DT);
  assert.deepEqual(log, ['dust 1', 'dust -1'], 'after the gap, the next skid');
});

test('shots are followed frame to frame: a trail while they fly, a mark where each ends', () => {
  const { log, sink } = recorder();
  const fx = new MotionFx(sink);
  let a = shot(0, 20, 1);
  let b = shot(5, -20, 0);
  fx.update([], [a, b], DT);
  assert.equal(log.length, 0, 'nothing on the first frame');
  for (let i = 0; i < 3; i += 1) {
    a = shot(a.x + 20 * DT, 20, 1);
    b = shot(b.x - 20 * DT, -20, 0);
    // The list's order is not the shots' identity.
    fx.update([], i % 2 ? [a, b] : [b, a], DT);
  }
  assert.equal(log.filter((l) => l === 'trail 1').length, 3);
  assert.equal(log.filter((l) => l === 'trail 0').length, 3);
  assert.equal(log.filter((l) => l.startsWith('end')).length, 0, 'none ended yet');
  // b hits something.
  a = shot(a.x + 20 * DT, 20, 1);
  fx.update([], [a], DT);
  assert.deepEqual(log.filter((l) => l.startsWith('end')), ['end 0 3.8']);
});

test('slow shots (mines, fields, stuck ones) leave no trail and no end mark', () => {
  const { log, sink } = recorder();
  const fx = new MotionFx(sink);
  for (let i = 0; i < 5; i += 1) fx.update([], [shot(i * 0.01, SHOT_TRAIL_SPEED - 1)], DT);
  fx.update([], [], DT);
  assert.equal(log.length, 0);
});

test('a new shot fired where an old one ended is not taken for it', () => {
  const out: number[] = [];
  const taken: boolean[] = [];
  const prev: ShotPoint[] = [{ x: 0, y: 0, vx: 20, vy: 0, teamId: 1, radius: 0.2 }];
  matchShots(prev, 1, [{ x: -6, y: 0, vx: 20, vy: 0, teamId: 1, radius: 0.2 }], 1, DT, out, taken);
  assert.deepEqual(out, [-1], 'too far from where the old one should be');
  matchShots(prev, 1, [{ x: 20 * DT, y: 0, vx: 20, vy: 0, teamId: 2, radius: 0.2 }], 1, DT, out, taken);
  assert.deepEqual(out, [-1], 'another side\'s shot');
});

test('a flying spark leaves a narrow trail even when its area effect will cover a whole platform', () => {
  const { sink } = recorder();
  let width = 0;
  sink.shotTrail = (_a, _b, _c, _d, _team, w) => { width = w; };
  const fx = new MotionFx(sink);
  const spark = { ...shot(0, 12), radius: 4.5, flightRadius: 0.24 };
  fx.update([], [spark], DT);
  fx.update([], [{ ...spark, x: 12 * DT }], DT);
  assert.ok(width > 0 && width <= spark.flightRadius * 2, String(width));
});

test('crescents and lava balls do not leave a second trail and star over the hit', () => {
  const { sink, log } = recorder();
  const fx = new MotionFx(sink);
  for (const visual of ['slash', 'magma'] as const) {
    const wave = { ...shot(0, 9), visual };
    fx.update([], [wave], DT);
    fx.update([], [{ ...wave, x: 9 * DT }], DT);
    fx.update([], [], DT);
    assert.deepEqual(log, [], visual);
  }
});
