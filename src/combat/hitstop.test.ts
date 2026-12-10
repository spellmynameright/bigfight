import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HITSTOP_BASE_FRAMES,
  HITSTOP_LETHAL_FRAMES,
  HITSTOP_MAX_FRAMES,
  TIMESTEP,
} from '../config';
import { hitstopFrames, hitstopSeconds } from './HitResolver';
import { predictsRingOut } from './lethal';

const blast = { left: -20, right: 20, top: 16, bottom: -10 };
const body = (x: number, y: number, vx: number, vy: number) => ({
  pos: { x, y },
  vel: { x: vx, y: vy },
  halfW: 0.4,
  height: 1.8,
});

test('hitstop grows with damage, is longer for a launch, and stays inside its bounds', () => {
  assert.equal(hitstopFrames(0, false, false), HITSTOP_BASE_FRAMES);
  assert.ok(hitstopFrames(4, false, false) < hitstopFrames(12, false, false));
  assert.ok(hitstopFrames(8, true, false) > hitstopFrames(8, false, false));
  assert.equal(hitstopFrames(500, true, false), HITSTOP_MAX_FRAMES);
  assert.equal(hitstopFrames(1, false, true), HITSTOP_LETHAL_FRAMES);
});

test('a stored hitstop of N frames freezes exactly N updates', () => {
  for (let frames = HITSTOP_BASE_FRAMES; frames <= HITSTOP_LETHAL_FRAMES; frames += 1) {
    let timer = hitstopSeconds(frames);
    let frozen = 0;
    while (timer > 0) {
      timer = Math.max(0, timer - TIMESTEP);
      frozen += 1;
    }
    assert.equal(frozen, frames);
  }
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
