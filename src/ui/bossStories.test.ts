import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Group, Vector3 } from 'three';
import { BOSSES } from '../data/enemies';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { BossStoryProps } from './bossStoryProps';
import { actingAt, bossStories, panelAt } from './bossStories';

for (const { id } of BOSSES) {
  test(id + ' follows its own score through the last line and every seek', () => {
    const story = bossStories[id];
    assert.ok(story.seconds > 35, 'story ends before the repair');
    assert.ok(story.lines.length >= 11);
    const track = readFileSync(new URL('../../public/music/intros/' + id + '.mp3', import.meta.url));
    // MPEG-1 Layer III at 44.1 kHz. Count frames independently of bitrate.
    const info = track.indexOf('Info');
    assert.ok(info > 0);
    const duration = (track.readUInt32BE(info + 8) * 1152) / 44100;
    assert.ok(Math.abs(duration - story.seconds) < 0.06, 'score length');
    assert.equal(story.lines[0]![0], 0);
    for (const [index, [start, speaker, text]] of story.lines.entries()) {
      const end = story.lines[index + 1]?.[0] ?? story.seconds;
      assert.ok(end - start >= 2.3 && text.length <= 66, text);
      assert.ok(speaker !== 'guest' || story.guest);
      assert.equal(panelAt(story, start), index);
      assert.equal(panelAt(story, end - 1 / 120), index);
      assert.ok(Number.isFinite(actingAt(id, start).amount));
    }
    assert.ok(story.sounds.every(([t]) => t > 0 && t < story.seconds));
    assert.ok(story.actions.every(([t], i) => t >= 0 && t < story.seconds && (!i || t > story.actions[i - 1]![0])));
    assert.equal(panelAt(story, story.seconds), story.lines.length - 1);
    assert.ok(Number.isFinite(actingAt(id, story.seconds).amount));
  });
}

test('popcorn bursts one kernel per sound, lands and resets on replay', () => {
  const { seconds, lines, sounds } = bossStories.lavaGolem;
  const start = lines[lines.length - 1]![0];
  const pops = sounds.filter(([at, cue]) => at >= start && cue === 'pop');
  assert.ok(pops.length > 1, 'expected a burst of popcorn at supper');
  const hero = buildApprovedRig(subjectById('volt'), 1.8);
  const props = new BossStoryProps('lavaGolem', hero, new Group());
  try {
    const heights = (time: number) => {
      props.draw(time);
      const result: number[] = [];
      props.root.traverseVisible(node => {
        if (node.name === 'popcorn') result.push(node.getWorldPosition(new Vector3()).y);
      });
      return result;
    };
    const field = lines.find(([, , , shot]) => shot === 'then')![0];
    const stomps = sounds.filter(([at, cue]) => at < field && cue === 'pop');
    assert.ok(stomps.length > 1, 'the hot footprints should pop before the flashback');
    for (const [i, [at]] of stomps.entries()) {
      assert.equal(heights(at - 1 / 60).length, i);
      assert.equal(heights(at + 1 / 60).length, i + 1);
    }
    assert.deepEqual(heights(field), []);
    // Advancing at 60 Hz can leave the clock just short of the cut back from the field.
    let t = 0;
    while (panelAt(bossStories.lavaGolem, t) < lines.length - 2) t += 1 / 60;
    props.draw(t);
    assert.ok(props.root.getObjectByName('picnic-corn')?.visible, 'the cob must be visible on the first picnic frame');
    for (const [i, [at]] of pops.entries()) {
      assert.equal(heights(at - 1 / 60).length, i);
      const justPopped = heights(at + 1 / 60);
      assert.equal(justPopped.length, i + 1);
      assert.ok(justPopped[i]! > 1);
    }
    const settled = heights(seconds - 0.2);
    assert.equal(settled.length, pops.length);
    assert.ok(settled.every(y => y > 0 && y < 0.2));
    assert.deepEqual(heights(start), []);
    assert.deepEqual(heights(seconds - 0.2), settled);
  } finally {
    props.dispose();
    hero.dispose();
  }
});
