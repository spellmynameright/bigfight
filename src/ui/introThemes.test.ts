import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { introThemes } from './introThemes';

test('every fighter and buddy has an individual entrance and scene', () => {
  const art = new Set<string>();
  const entrances = new Set<string>();
  for (const def of [...CHARACTERS, ...SIDEKICKS]) {
    const theme = introThemes[def.id];
    assert.ok(theme, def.name + ' needs an intro');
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
