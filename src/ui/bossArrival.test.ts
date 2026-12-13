import assert from 'node:assert/strict';
import test from 'node:test';
import { LEVELS, WORLD_ONE_END } from '../data/levels';
import { bossArrival } from './bossArrival';
import { mapFor } from './campaignMap';

for (const { bossId, id } of LEVELS) {
  if (!bossId) continue;
  test(bossId + ' opens only its own new road, on both map layouts', () => {
    const opened = bossArrival(bossId, [{ kind: 'clear', levelId: id }]);
    const next = LEVELS.find(level => level.id === id + 1);
    assert.equal(opened.destination, next?.id ?? id);
    assert.equal(opened.reward, id === WORLD_ONE_END ? 'world' : next ? 'level' : 'complete');
    for (const phone of [true, false]) {
      const map = mapFor(opened.destination, phone);
      assert.ok(map.islands.some(i => i.levels.includes(opened.destination)));
      assert.equal(mapFor(id, phone) !== map, id === WORLD_ONE_END);
    }
    for (const previous of [[], [{ kind: 'clear' as const, levelId: id - 1 }]]) {
      const replay = bossArrival(bossId, previous);
      assert.equal(replay.reward, 'replay');
      assert.equal(replay.destination, id);
      assert.equal(replay.next, undefined);
    }
    const run = bossArrival(bossId);
    assert.equal(run.reward, 'run');
    assert.equal(run.next, undefined);
  });
}
