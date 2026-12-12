import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { introThemes } from './introThemes';
import { WEAPONS } from '../data/weapons';
import { origins } from './origins';

test('each fighter, buddy and item tells a distinct two-part story with its own music', () => {
  const pictures = new Set<string>();
  const scores = new Set<string>();
  for (const { id, name } of [...CHARACTERS, ...SIDEKICKS, ...WEAPONS]) {
    assert.ok(introThemes[id]);
    const story = origins[id];
    assert.ok(story, name + ' needs an origin');
    assert.ok(story.before && story.after && story.before !== story.after);
    for (const after of [false, true]) {
      const scene = story.paint(after);
      assert.ok(scene && !pictures.has(scene), name + ' needs a distinct illustration');
      assert.doesNotMatch(scene, /undefined|NaN/);
      pictures.add(scene);
    }
    const clip = readFileSync(new URL(`../../public/music/intros/${id}.mp3`, import.meta.url));
    const hash = createHash('sha256').update(clip).digest('hex');
    assert.ok(clip.length && !scores.has(hash), name + ' needs a distinct score');
    scores.add(hash);
  }
});

test('every unlock has an individual entrance and scene', () => {
  const art = new Set<string>();
  const entrances = new Set<string>();
  for (const def of [...CHARACTERS, ...SIDEKICKS, ...WEAPONS]) {
    const theme = introThemes[def.id];
    assert.ok(theme, def.name + ' needs an intro');
    assert.ok(theme.scenery);
    const scene = theme.scenery();
    assert.match(scene, /<path/);
    assert.ok(!art.has(scene), def.name + ' repeats an existing scene');
    art.add(scene);
    if (!('combo' in def)) continue;
    assert.ok(theme.arrive);
    const samples = [0, .25, .5, .75, 1].map(p => {
      const { pose, yaw } = theme.arrive!(p);
      assert.ok(Number.isFinite(yaw));
      if (p === 1) assert.ok(Math.abs(yaw) < .001, def.name + ' must face front before attacking');
      return [pose.motion?.kind, yaw];
    });
    const path = JSON.stringify(samples);
    assert.ok(!entrances.has(path), def.name + ' repeats an existing move');
    entrances.add(path);
  }
});
