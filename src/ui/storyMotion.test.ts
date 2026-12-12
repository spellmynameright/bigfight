import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { WEAPONS } from '../data/weapons';
import { storyFrame, storyPose } from './storyMotion';
import { origins } from './origins';
import { stageOrigin } from './originSets';

const frames = Array.from({ length: 600 }, (_, i) => i / 60);

test('every origin moves through a distinct shot sequence and can rewind', () => {
  const sequences = new Set<string>();
  for (const { id } of [...CHARACTERS, ...SIDEKICKS, ...WEAPONS]) {
    const first = storyFrame(id, 0);
    const shots = frames.map(t => storyFrame(id, t));
    assert.deepEqual(storyFrame(id, 0), first, id);
    for (const { x, y, yaw, size, tilt, alpha } of shots) {
      assert.ok([x, y, yaw, size, tilt, alpha].every(Number.isFinite), id);
      assert.ok(size > 0 && alpha >= 0 && alpha <= 1, id);
    }
    const sequence = JSON.stringify(shots.filter((_, i) => i % 15 === 0).map(s => [s.x, s.y, s.size, s.yaw, s.tilt]));
    assert.ok(!sequences.has(sequence), id + ' repeats another story');
    sequences.add(sequence);
    for (const turn of [true, false]) {
      const drawing = stageOrigin(id, origins[id]!.paint(turn), turn);
      assert.doesNotMatch(drawing, /undefined|NaN|Infinity/, id);
    }
  }
});

test('fighters act with their joints and change their footing before the reward', () => {
  for (const { id } of CHARACTERS) {
    const gestures = new Set<string>();
    const motion = new Set<string>();
    for (const t of frames) {
      const pose = storyPose(id, t);
      if (pose.motion) motion.add(pose.motion.kind);
      else gestures.add(JSON.stringify([pose.head, pose.armL, pose.armR, pose.legL]));
    }
    assert.ok(gestures.size > 20, id + ' has no acted gestures');
    assert.ok(motion.has('run') || motion.has('jump'), id + ' never leaves its mark');
  }
});

test('Shade crosses the bridge and disappears before the pair climb to the shrine', () => {
  assert.ok(storyFrame('shade', .4).x < 15);
  assert.ok(storyFrame('shade', 1.4).y < storyFrame('shade', 2).y - 15);
  assert.ok(storyFrame('shade', 4).size > 1.5);
  assert.equal(storyFrame('shade', 5.4).alpha, 1);
  assert.ok(storyFrame('shade', 6.1).alpha === 1);
  assert.ok(storyFrame('shade', 5.6).x === storyFrame('shade', 5.1).x);
  assert.ok(storyPose('shade', 5.6).torso!.z! < storyPose('shade', 5.1).torso!.z! - .3);
  for (const t of frames.filter(t => t >= 7.2)) assert.equal(storyFrame('shade', t).alpha, 0);
  assert.doesNotMatch(origins.shade!.paint(false), /bf-hikers/);
  assert.match(origins.shade!.paint(true), /bf-hikers/);
});

test('Shade takes opposing strides before the exit jump', () => {
  const strides = frames.filter(t => t >= 6.3 && t < 6.75).map(t => {
    const { legL, legR, motion } = storyPose('shade', t);
    // The approved rig uses its hover cycle instead of leg angles when motion is set.
    assert.equal(motion, undefined);
    return (legL?.z ?? 0) - (legR?.z ?? 0);
  });
  assert.ok(Math.max(...strides) > 1.5 && Math.min(...strides) < -1.5, 'missing push-off');
});

test('Mini Dragon hatches, dives after the balloon, pulls level and glides past', () => {
  const frame = (t: number) => storyFrame('miniDragon', t);
  assert.equal(frame(.75).alpha, 0);
  assert.equal(frame(1.4).alpha, 1);
  assert.ok(frame(4.6).y > frame(3).y + 20);
  assert.ok(frame(4).tilt < -1.35);
  assert.ok(frame(6).tilt > -.7);
  assert.ok(frame(7.61).y < frame(6).y - 10);
  assert.ok(frame(9.98).x > frame(7.68).x + 40);
  assert.ok(frames.every(t => Math.abs(frame(t).yaw) < Math.PI / 2));
});
