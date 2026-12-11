import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { applyFight } from './apply';
import { wonOnline } from './onlineWin';
import type { FightReport } from './types';

function untyped(value: unknown): FightReport {
  return value as FightReport;
}

test('a report that is not a fight changes nothing', () => {
  const save = freshSave();
  const before = JSON.stringify(save);
  for (const bad of [null, undefined, 7, 'quick', [], { mode: 'typo', characterId: 'volt', won: true, gold: 7 }]) {
    assert.deepEqual(applyFight(save, untyped(bad)), []);
  }
  assert.equal(JSON.stringify(save), before);
});

test('only a real true is a win', () => {
  const save = freshSave();
  applyFight(save, untyped({ mode: 'quick', characterId: 'volt', won: 'false', gold: 7 }));
  applyFight(save, untyped({ mode: 'quick', characterId: 'volt', won: 1 }));
  assert.equal(save.stats.wins, 0);
  assert.equal(save.stats.fights, 2);
  assert.equal(save.gold, 7);
  assert.equal(save.mastery.volt, 40);
});

test('the same report handed over twice is banked once, and an equal new fight still pays', () => {
  const save = freshSave();
  const report: FightReport = { mode: 'quick', characterId: 'volt', won: true, gold: 25, materials: { boneShard: 2 } };
  assert.ok(applyFight(save, report).length > 0);
  assert.deepEqual(applyFight(save, report), []);
  assert.equal(save.gold, 25);
  assert.equal(save.materials.boneShard, 2);
  assert.equal(save.stats.fights, 1);
  // A second fight with the same numbers pays again, and its experience reaches level 2 (50 gold).
  applyFight(save, { ...report });
  assert.equal(save.gold, 25 + 25 + 50);
  assert.equal(save.stats.fights, 2);
});

test('a level that is not open yet cannot be cleared, and neither can a wild fight', () => {
  const save = freshSave();
  const payouts = applyFight(save, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 16,
    stats: { stocksLost: 0, frames: 60 },
  });
  assert.equal(save.levelsBeaten, 0);
  assert.deepEqual(save.medals, {});
  assert.equal(payouts.some((payout) => payout.kind === 'clear' || payout.kind === 'stars'), false);

  applyFight(save, { mode: 'wild', characterId: 'volt', won: true, wildId: 'eagleStorm' });
  assert.deepEqual(save.wild, []);
  save.levelsBeaten = 16;
  applyFight(save, { mode: 'wild', characterId: 'volt', won: true, wildId: 'eagleStorm' });
  assert.deepEqual(save.wild, ['eagleStorm']);
});

test('one fight cannot report more than a fight can hold', () => {
  const save = freshSave();
  const payouts = applyFight(save, {
    mode: 'quick',
    characterId: 'volt',
    won: false,
    stats: { kos: 1e100, damageDealt: 1e100, mobKos: 1e100 },
  });
  // 20 for the fight, 30 mob KOs at most, 99 KOs at most at 2 each.
  assert.equal(save.mastery.volt, 20 + 30 + 198);
  assert.equal(save.stats.kos, 999);
  assert.equal(save.stats.damageDealt, 99_999);
  assert.deepEqual(
    payouts.filter((payout) => payout.kind === 'mastery').map((payout) => payout.level),
    [2, 3],
  );
});

test('experience that was never paid for is paid on the next fight, once', () => {
  const save = freshSave();
  save.mastery.volt = 1900;
  const first = applyFight(save, { mode: 'quick', characterId: 'volt', won: false });
  assert.deepEqual(
    first.filter((payout) => payout.kind === 'mastery').map((payout) => payout.level),
    [2, 3, 4, 5, 6, 7, 8, 9, 10],
  );
  assert.equal(save.gold, 350);
  assert.equal(save.claimed.includes('mastery:volt:10'), true);
  const second = applyFight(save, { mode: 'quick', characterId: 'volt', won: false });
  assert.equal(second.some((payout) => payout.kind === 'mastery'), false);
  assert.equal(save.gold, 350);
});

test('a boss rush time belongs to the length of its run', () => {
  const save = freshSave();
  const rush = (level: number, bosses: number, frames: number, won = true) => {
    save.levelsBeaten = level;
    return applyFight(save, { mode: 'bossRush', characterId: 'volt', won, bosses, stats: { frames } });
  };
  rush(8, 2, 1200);
  assert.deepEqual([save.records.bossRushBest, save.records.bossRushFrames, save.records.bossRushCourse], [2, 1200, 2]);
  // A slower run of the same length changes nothing. A quicker one is the new time.
  assert.equal(rush(8, 2, 1500).some((payout) => payout.kind === 'record'), false);
  rush(8, 2, 1100);
  assert.equal(save.records.bossRushFrames, 1100);
  // A longer run always replaces the shorter run's time, though it took longer.
  const longer = rush(12, 3, 1500);
  assert.deepEqual([save.records.bossRushBest, save.records.bossRushFrames, save.records.bossRushCourse], [3, 1500, 3]);
  assert.equal(longer.some((payout) => payout.kind === 'record' && payout.name === 'bossRushTime'), true);
  // A run that ended early raises the boss count and leaves the time alone.
  rush(16, 4, 900, false);
  assert.deepEqual([save.records.bossRushBest, save.records.bossRushFrames, save.records.bossRushCourse], [4, 1500, 3]);
  rush(16, 5, 2500);
  assert.deepEqual([save.records.bossRushBest, save.records.bossRushFrames, save.records.bossRushCourse], [5, 2500, 5]);
});

test('a record is announced only when the stored number moves', () => {
  const save = freshSave();
  const first = applyFight(save, { mode: 'endless', characterId: 'volt', won: false, wave: 100_000 });
  const second = applyFight(save, { mode: 'endless', characterId: 'volt', won: false, wave: 100_000 });
  assert.equal(first.some((payout) => payout.kind === 'record'), true);
  assert.equal(second.some((payout) => payout.kind === 'record'), false);
  assert.equal(save.records.endless.volt, 99_999);

  const slow = freshSave();
  applyFight(slow, { mode: 'campaign', characterId: 'volt', won: true, levelId: 1, stats: { frames: 10_000_000 } });
  assert.equal(slow.medals['1']?.bestFrames, 9_999_999);
});

test('who won online', () => {
  const ffa = (slot: number) => slot + 1;
  const coop = () => 1;
  const teams = (slot: number) => (slot % 2) + 1;
  // Fought to the end.
  assert.equal(wonOnline({ placements: [1, 0], localSlot: 1, teamOf: ffa, winnerTeam: undefined, foughtToEnd: true }), true);
  assert.equal(wonOnline({ placements: [1, 0], localSlot: 0, teamOf: ffa, winnerTeam: undefined, foughtToEnd: true }), false);
  assert.equal(wonOnline({ placements: [0, 2, 1, 3], localSlot: 2, teamOf: teams, winnerTeam: 1, foughtToEnd: true }), true);
  assert.equal(wonOnline({ placements: [0, 2, 1, 3], localSlot: 3, teamOf: teams, winnerTeam: 1, foughtToEnd: true }), false);
  // Ended from the pause menu: the player who ended it is last.
  assert.equal(wonOnline({ placements: [1, 0], localSlot: 0, teamOf: coop, winnerTeam: undefined, foughtToEnd: false }), false);
  assert.equal(wonOnline({ placements: [1, 0], localSlot: 1, teamOf: coop, winnerTeam: undefined, foughtToEnd: false }), false);
  assert.equal(wonOnline({ placements: [1, 0], localSlot: 0, teamOf: ffa, winnerTeam: undefined, foughtToEnd: false }), false);
  assert.equal(wonOnline({ placements: [1, 0], localSlot: 1, teamOf: ffa, winnerTeam: undefined, foughtToEnd: false }), true);
  assert.equal(wonOnline({ placements: [1, 3, 2, 0], localSlot: 2, teamOf: teams, winnerTeam: undefined, foughtToEnd: false }), false);
  assert.equal(wonOnline({ placements: [1, 3, 2, 0], localSlot: 3, teamOf: teams, winnerTeam: undefined, foughtToEnd: false }), true);
  assert.equal(wonOnline({ placements: [], localSlot: 0, teamOf: ffa, winnerTeam: undefined, foughtToEnd: false }), false);
});
