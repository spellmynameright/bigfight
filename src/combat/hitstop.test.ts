import assert from 'node:assert/strict';
import test from 'node:test';
import { HITSTOP_SHOWCASE_FRAMES, TIMESTEP } from '../config';
import { events } from '../core/events';
import type { AttackDef } from '../data/types';
import { framesFrozen, hitstopFor, hitstopFrames, hitstopSeconds, HitResolver } from './HitResolver';
import { predictsRingOut } from './lethal';
import type { ActiveHitbox, FighterLike, HitResult } from './types';

const blast = { left: -20, right: 20, top: 16, bottom: -10 };
const body = (x: number, y: number, vx: number, vy: number) => ({
  pos: { x, y },
  vel: { x: vx, y: vy },
  halfW: 0.4,
  height: 1.8,
});

/** The live game's hitstop: 0.02 s + 0.006 s per damage, at most 0.12 s, counted down one update at a time. */
function liveFrames(damage: number): number {
  let timer = Math.min(0.12, Math.max(0, 0.02 + damage * 0.006));
  let frames = 0;
  while (timer > 0) {
    timer = Math.max(0, timer - 1 / 60);
    frames += 1;
  }
  return frames;
}

test('every damage from 1 to 40 freezes the frames the live game freezes', () => {
  for (let damage = 1; damage <= 40; damage += 1) {
    assert.equal(hitstopFrames(damage), liveFrames(damage), `damage ${damage}`);
  }
  assert.equal(hitstopFrames(3), 3);
  assert.equal(hitstopFrames(6), 4);
  assert.equal(hitstopFrames(500), 8);
});

test('a stored hitstop of N frames freezes exactly N updates', () => {
  for (let frames = 1; frames <= HITSTOP_SHOWCASE_FRAMES; frames += 1) {
    assert.equal(framesFrozen(hitstopSeconds(frames)), frames);
    let timer = hitstopSeconds(frames);
    let frozen = 0;
    while (timer > 0) {
      timer = Math.max(0, timer - TIMESTEP);
      frozen += 1;
    }
    assert.equal(frozen, frames);
  }
});

const strike: AttackDef = {
  id: 'test-smash', damage: 12, baseKb: 16, kbGrowth: 0.4, angleDeg: 30,
  windup: 0.1, active: 0.1, recover: 0.1, hitbox: { x: 0, y: 0, w: 1, h: 1 },
} as unknown as AttackDef;

function party(x: number, teamId: number, slotIndex: number): FighterLike & { slotIndex: number } {
  const b = { pos: { x, y: 0 }, vel: { x: 0, y: 0 }, halfW: 0.4, height: 1.8 };
  return {
    body: b,
    hurtbox: { owner: null, faction: 'player', enabled: true, rect: () => ({ minX: b.pos.x - 0.4, maxX: b.pos.x + 0.4, minY: b.pos.y, maxY: b.pos.y + 1.8 }) },
    faction: 'player',
    teamId,
    facing: 1,
    power: 1,
    weight: 100,
    isInvulnerable: false,
    diY: 0,
    damage: 0,
    hitstopTimer: 0,
    slotIndex,
    onHit(_result: HitResult) {},
    onDealtHit(_result: HitResult) {},
  };
}

/** One hit from fighter 0 to fighter 1 at `victimDamage`, the victim standing at `x`. */
function landHit(victimDamage: number, x: number) {
  const attacker = party(x - 1, 1, 0);
  const victim = party(x, 2, 1);
  victim.damage = victimDamage;
  const hitbox: ActiveHitbox = {
    attacker, def: strike, faction: 'player', teamId: 1, alreadyHit: new Set(),
    worldRect: () => ({ minX: x - 0.5, maxX: x + 0.5, minY: 0.5, maxY: 1.5 }),
  };
  const seen: { stopFrames: number; lethal: boolean; tier: number; x: number; top: number | undefined }[] = [];
  const off = events.on('hit', (h) => seen.push({ stopFrames: h.stopFrames, lethal: h.lethal, tier: h.tier, x: h.pos.x, top: h.victimTop }));
  const resolver = new HitResolver();
  resolver.beginStep();
  resolver.submit(hitbox);
  resolver.resolve([attacker, victim], blast);
  off();
  return { attacker, victim, hit: seen[0]! };
}

test('a ring-out hit holds exactly as long as any hit of its damage, on both fighters', () => {
  const finish = landHit(150, 18);
  assert.equal(finish.hit.lethal, true, 'the case is a ring-out');
  assert.equal(finish.hit.tier, 3);
  assert.equal(finish.hit.stopFrames, liveFrames(12));
  assert.equal(framesFrozen(finish.victim.hitstopTimer), liveFrames(12));
  assert.equal(framesFrozen(finish.attacker.hitstopTimer), liveFrames(12));
  assert.equal(finish.victim.hitstopTimer, hitstopFor(12));
  const stays = landHit(0, -6);
  assert.equal(stays.hit.lethal, false, 'the same hit mid-stage stays on');
  assert.equal(stays.hit.tier, 2, 'and still launches');
  assert.equal(stays.hit.stopFrames, finish.hit.stopFrames, 'a launch or a ring-out adds no frames');
});

test('a hard launch near the edge is a ring-out and a soft one is not', () => {
  assert.equal(predictsRingOut(body(14, 2, 30, 12), 0.9, blast, 1), true);
  assert.equal(predictsRingOut(body(0, 2, 10, 8), 0.4, blast, 1), false);
});

test('a launch straight up rings out only when it clears the top line in time', () => {
  assert.equal(predictsRingOut(body(0, 2, 0, 40), 1.0, blast, 1), true);
  assert.equal(predictsRingOut(body(0, 2, 0, 18), 1.0, blast, 1), false);
});

test('hitstun ending before the line is reached means the victim can still act', () => {
  const launch = body(0, 2, 26, 6);
  assert.equal(predictsRingOut(launch, 1.0, blast, 1), true);
  assert.equal(predictsRingOut(launch, 0.3, blast, 1), false);
});

test('a downward launch is never called a ring-out', () => {
  assert.equal(predictsRingOut(body(0, 8, 2, -40), 1.1, blast, 1), false);
});

test('a hit lands on the victim\'s edge facing the attacker, and says where the victim\'s head is', () => {
  const { hit, victim } = landHit(0, -6);
  assert.equal(hit.x, victim.body.pos.x - 0.4, 'the attacker stands to the left: the hit lands on the victim\'s left edge');
  assert.equal(hit.top, victim.body.pos.y + 1.8);
});
