import test from 'node:test';
import assert from 'node:assert/strict';
import { DANCE_BOOK, equippedDance } from '../../shared/dances';
import { normalizeSave, freshSave } from '../core/save';
import { CHARACTERS } from '../data/characters';
import { LEVELS } from '../data/levels';
import { danceFor } from './dances';

test('campaign gates survive a save round trip and ignore locked or unknown choices', () => {
  const base = freshSave();
  assert.equal(equippedDance(base), 'bounce');
  for (const { id, level } of DANCE_BOOK) {
    assert.ok(!level || LEVELS.some(entry => entry.id === level));
    const pick = { ...base, levelsBeaten: level, equippedDance: id };
    assert.equal(normalizeSave(pick).equippedDance, id);
    if (level) assert.equal(normalizeSave({ ...pick, levelsBeaten: level - 1 }).equippedDance, undefined);
  }
  assert.equal(normalizeSave({ ...base, equippedDance: '__proto__' }).equippedDance, undefined);
});

test('each new routine has its own full-body score and closes on its first frame', () => {
  const scores = new Set<string>();
  for (const { id } of DANCE_BOOK.slice(1)) {
    const dance = danceFor(CHARACTERS[0]!.id, id);
    const sample = (t: number) => structuredClone([dance.pose(t), dance.sway?.(t), dance.bob?.(t), dance.spin?.(t)]);
    const start = sample(0);
    assert.deepEqual(sample(dance.seconds!), start, id);
    const frames = Array.from({ length: 96 }, (_, i) => sample(i * dance.seconds! / 96));
    assert.ok(!JSON.stringify(frames).includes('null'), id);
    for (const joint of ['armL', 'armR', 'legL', 'legR', 'torso', 'head'] as const) {
      assert.ok(new Set(frames.map(frame => JSON.stringify((frame[0] as ReturnType<typeof dance.pose>)[joint]))).size > 10, id + joint);
    }
    scores.add(JSON.stringify(frames));
  }
  assert.equal(scores.size, DANCE_BOOK.length - 1);
});
