import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { WEAPONS } from '../data/weapons';
import { rescueFrame } from './cloudPeak';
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
    if (id === 'volt') {
      // This sprint uses keyed joints so both steps finish before the camera cuts.
      const steps = frames.filter(t => t >= 1.65 && t < 2.13).map(t => {
        const { legL, legR } = storyPose(id, t);
        return legL!.z! - legR!.z!;
      });
      assert.ok(Math.min(...steps) < -1.5 && Math.max(...steps) > 1.5);
      assert.ok(storyFrame(id, 2.13).x - storyFrame(id, 1.65).x > 18);
    } else assert.ok(motion.has('run') || motion.has('jump'), id + ' never leaves its mark');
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
  for (const t of frames.filter(t => t >= 7.2 && t < 8)) assert.equal(storyFrame('shade', t).alpha, 0);
  const lookout = storyFrame('shade', 8.8);
  assert.equal(lookout.alpha, 1);
  assert.ok(lookout.x < 30 && lookout.yaw > 1.6, 'watching from the foreground');
  assert.ok(storyFrame('shade', 9.67).yaw < .5, 'turns back to the viewer');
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

test('Mini Dragon tumbles on his first dive, then rolls under control after the rescue', () => {
  for (const [start, end] of [[2.5, 4.4], [7.7, 9.6]] as const) {
    const turns = frames.filter(t => t > start && t < end).map(t => storyFrame('miniDragon', t).tilt);
    assert.ok(Math.max(...turns) - Math.min(...turns) > 6, 'missing roll at ' + start);
    assert.ok(turns.every((n, i) => !i || Math.abs(n - turns[i-1]!) < .35));
  }
});

test('Comet stays in view from launch through the Moon delivery', () => {
  for (const t of frames.filter(t => t >= 5 && t <= 9.1)) {
    const { x, y, size } = storyFrame('comet', t);
    assert.ok(x >= 12 && x <= 86 && y - size * 32 > 2, 'Comet leaves the shot at ' + t);
  }
});

test('Kaze reaches the falling chick before the updraft carries it home', () => {
  const nest = rescueFrame(0);
  const gust = rescueFrame(2.1);
  assert.ok(gust.x < nest.x - 300 && gust.y < nest.y);
  assert.ok(rescueFrame(4.9).y > gust.y + 300);
  // Keep the brim clear on the first pass, including the forward lean.
  for (const t of frames.filter(t => t >= 2.8 && t < 5)) {
    const bird = rescueFrame(t);
    assert.ok(bird.x - storyFrame('kaze', t).x * 16 > 290 && bird.y < 585);
  }
  const contact = rescueFrame(7.92);
  const runner = storyFrame('kaze', 7.92);
  assert.ok(contact.x - runner.x * 16 > 80 && contact.x - runner.x * 16 < 165);
  assert.ok(Math.abs(contact.y - runner.y * 9) < 40);
  assert.ok(contact.y > rescueFrame(7.55).y && contact.y > rescueFrame(8.35).y);
  const home = rescueFrame(9.73);
  assert.ok(Math.abs(nest.x - home.x) < 60 && Math.abs(nest.y - home.y) < 15);
  assert.equal(home.hug, 1);
  assert.equal(home.flutter, 0);
});

test('the rooftop goes dark before Volt enters and he holds his reach through the recharge', () => {
  for (const t of frames.filter(t => t <= .75)) {
    const shot = storyFrame('volt', t);
    assert.ok(shot.y + 32 * shot.size < 0, 'Volt was already visible during the outage');
  }
  for (const t of frames.filter(t => t >= 4.65 && t <= 5.4)) {
    const shot = storyFrame('volt', t);
    assert.ok(shot.yaw > 1 && shot.x < 50, 'Volt turned away from the battery');
    const pose = storyPose('volt', t);
    assert.ok(pose.armL!.z! > 1.5 && pose.foreArmL!.z! < 0, 'the charging arm folded back in');
  }
});

test('continuous story shots have no single-frame position or lens jumps', () => {
  const jumps = [];
  for (const { id } of [...CHARACTERS, ...SIDEKICKS, ...WEAPONS]) {
    // These storyboards change camera angle or location on a hard cut.
    const cuts: Record<string, number[]> = {
      ace: [3.75], blaze: [3.75], rex: [3.75],
      shade: [3.22, 5, 8.06], volt: [2.5, 3.75], miniDragon: [2.35, 5, 7.65],
    };
    for (const t of frames.slice(1)) {
      if (cuts[id]?.some(cut => cut > t - 1/60 + 1e-6 && cut <= t + 1e-6)) continue;
      const a = storyFrame(id, t - 1/60), b = storyFrame(id, t);
      if (Math.abs(a.x - b.x) > 4 || Math.abs(a.y - b.y) > 8 || Math.abs(a.size - b.size) > .065) {
        jumps.push([id, t]);
      }
    }
  }
  assert.deepEqual(jumps, []);
});
