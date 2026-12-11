import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { LEVELS } from '../data/levels';
import type { LevelDef } from '../data/types';
import { bossesForFullRush, parFramesForLevel, parSecondsForLevel, parSecondsFromRule, starTotals, starsForReport } from './medals';

test('every level par matches the wave rule, and a listed par wins', () => {
  assert.equal(parSecondsForLevel(LEVELS[0]!), 55);
  assert.equal(parSecondsForLevel(LEVELS[3]!), 100);
  assert.equal(parSecondsForLevel(LEVELS[5]!), 90);
  assert.equal(parSecondsForLevel(LEVELS[11]!), 105);
  assert.equal(parSecondsForLevel(LEVELS[14]!), 95);
  assert.equal(parSecondsForLevel(LEVELS[15]!), 105);
  for (const level of LEVELS) {
    const rule = parSecondsFromRule(level);
    assert.equal(parSecondsForLevel(level), rule);
    const listed = (level as LevelDef & { parSeconds?: number }).parSeconds;
    if (listed !== undefined) assert.equal(listed, rule);
  }
  const listed = {
    id: 99,
    name: 'x',
    stageId: 'y',
    waves: [{ enemies: [{ enemyId: 'skeleton', count: 1 }], delay: 1 }],
    goldReward: 1,
    parSeconds: 40,
  } as LevelDef;
  assert.equal(parSecondsForLevel(listed), 40);
  const bare = { ...listed } as LevelDef & { parSeconds?: number };
  delete bare.parSeconds;
  assert.equal(parSecondsForLevel(bare), 25);
});

test('campaign stars are clear, no stock lost, and inside the par', () => {
  const level = LEVELS[0]!;
  const par = parFramesForLevel(level);
  const win = starsForReport(
    { mode: 'campaign', characterId: 'volt', won: true, levelId: 1, stats: { stocksLost: 0, frames: par - 1 } },
    level,
  );
  assert.deepEqual(win, { clear: true, noKo: true, fast: true });
  const late = starsForReport(
    { mode: 'campaign', characterId: 'volt', won: true, levelId: 1, stats: { stocksLost: 1, frames: par } },
    level,
  );
  assert.deepEqual(late, { clear: true, noKo: false, fast: false });
  const omitted = starsForReport({ mode: 'campaign', characterId: 'volt', won: true, levelId: 1 }, level);
  assert.deepEqual(omitted, { clear: true, noKo: true, fast: true });
  const loss = starsForReport({ mode: 'campaign', characterId: 'volt', won: false, levelId: 1 }, level);
  assert.deepEqual(loss, { clear: false, noKo: false, fast: false });

  const save = freshSave();
  save.medals['1'] = { clear: true, noKo: true, fast: false, bestFrames: 10 };
  assert.deepEqual(starTotals(save), { earned: 2, possible: LEVELS.length * 3 });
});

test('a full boss rush is one leg per beaten boss, then 5 after all four', () => {
  assert.equal(bossesForFullRush(0), 0);
  assert.equal(bossesForFullRush(3), 0);
  assert.equal(bossesForFullRush(4), 1);
  assert.equal(bossesForFullRush(8), 2);
  assert.equal(bossesForFullRush(15), 3);
  assert.equal(bossesForFullRush(16), 5);
});
