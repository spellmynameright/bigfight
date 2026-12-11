import assert from 'node:assert/strict';
import test from 'node:test';
import { LAUNCH_FIELD_Y, LAUNCH_LIMIT, LAUNCH_PAD_EDGE, STAGES, stageById } from '../data/stages';
import { Body } from '../physics/Body';
import { assertMatchConfig, assertOnlineConfig } from './MatchConfig';
import {
  advanceLesson, bounceOnField, createPractice, keepBagOnPad, launchDistanceAt, launchFinish,
  LESSON_CELEBRATION_FRAMES, practiceKnockback, WINDUP_FRAMES,
} from './practice';
import { planLaunch, planLesson } from './practicePlans';
import type { ModeRequest } from './modePlans';

const request: ModeRequest = {
  characterId: 'volt', weaponId: 'rustyPistol', seed: 173,
  access: {
    unlockedFighterIds: ['volt'], ownedWeaponIds: ['rustyPistol'], unlockedStageIds: ['rooftop'],
    highestLevelBeaten: 0, bossesBeaten: [],
  },
};

test('practice plans only accept one safe local fight, and do not enter the online stage list', () => {
  const launch = planLaunch(request);
  const lesson = planLesson(request);
  assert.equal(launch.level?.stageId, 'launchpad');
  const yard = stageById(lesson.level!.stageId);
  assert.equal(yard.theme, 'rooftop');
  assert.equal(yard.platforms.length, 1);
  assert.equal(yard.platforms[0]?.oneWay, false);
  assert.equal(STAGES.some(({ id }) => id === yard.id), false);
  for (const match of [launch, lesson]) {
    assertMatchConfig(match);
    assert.throws(() => assertOnlineConfig(match), /local/);
    assert.throws(() => assertMatchConfig({ ...match, crates: true }), /safe stage/);
  }
  assert.throws(() => assertMatchConfig({ ...launch, rules: {} }), /local launch/);
  assert.throws(() => assertOnlineConfig({ ...request, ...launch, rules: undefined, level: undefined, stageId: 'launchpad' }), /local/);
  assert.throws(() => planLesson({ ...request, weaponId: 'blackHoleOrb' }), /unlocked/);
});

test('the last wind-up step has exactly quarter knockback and the bag stays inside both pad edges', () => {
  const state = createPractice('launch');
  for (const base of [1, 6, 23, 69, 180]) {
    const warm = practiceKnockback(state, WINDUP_FRAMES, base);
    const flight = practiceKnockback(state, WINDUP_FRAMES + 1, base);
    assert.equal(warm * 4, flight);
  }
  const body = new Body(.73, 2.32);
  for (const direction of [-1, 1]) {
    body.pos.x = direction * (LAUNCH_PAD_EDGE + 1);
    body.vel.x = direction * 17;
    keepBagOnPad(body);
    assert.equal(Math.abs(body.pos.x) + body.halfW, LAUNCH_PAD_EDGE);
    assert.equal(body.vel.x, 0);
  }
});

test('launch measures the bag and finishes at rest, at the limit, or when time is up', () => {
  const state = createPractice('launch');
  const body = new Body(.73, 2.32);
  body.pos.x = LAUNCH_PAD_EDGE + 7.2;
  assert.ok(Math.abs(launchDistanceAt(body) - 7.2) < 1e-10);
  assert.equal(launchFinish(state, 1800, body), 3);
  state.launched = true;
  body.pos.x = LAUNCH_LIMIT;
  assert.equal(launchFinish(state, 601, body), 2);
  body.pos.x -= 12;
  body.grounded = true;
  body.pos.y = LAUNCH_FIELD_Y;
  body.vel.x = 7;
  bounceOnField(state, body, 22);
  assert.equal(state.landed, true);
  assert.equal(body.grounded, false);
  assert.ok(body.vel.x > 0 && body.vel.x < 7 && body.vel.y > 0);
  assert.equal(launchFinish(state, 602, body), 0);
  body.grounded = true;
  body.vel.y = 0;
  bounceOnField(state, body, 15);
  assert.equal(body.grounded, true);
  assert.equal(body.vel.y, 0);
  body.vel.x = 0.14;
  assert.equal(launchFinish(state, 603, body), 1);
});

test('lesson requires each real action, in order, and gives the player time to see each step', () => {
  const state = createPractice('lesson');
  const quiet = { moved: false, doubleJumped: false, attackedBag: false, usedWeapon: false, launchedBag: false };
  const actions = ['moved', 'doubleJumped', 'attackedBag', 'usedWeapon', 'launchedBag'] as const;
  let frame = 1;
  for (const [step, action] of actions.entries()) {
    const other = { ...quiet, [actions[(step + 1) % actions.length]!]: true };
    assert.equal(advanceLesson(state, frame, other), false);
    assert.equal(state.lessonStep, step);
    assert.equal(advanceLesson(state, frame, { ...quiet, [action]: true }), step === 4);
    assert.equal(state.lessonStep, step + 1);
    assert.equal(advanceLesson(state, frame, { ...quiet, [actions[(step + 1) % actions.length]!]: true }), false);
    assert.equal(state.lessonStep, step + 1);
    frame += LESSON_CELEBRATION_FRAMES + 1;
  }
});
