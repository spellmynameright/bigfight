import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { LEVELS, levelById } from '../data/levels';
import { applyFight } from '../progress/apply';
import { MASTERY_THRESHOLDS, masteryClaimId } from '../progress/mastery';
import { parFramesForLevel } from '../progress/medals';
import type { Payout } from '../progress/types';
import { hasIcon } from './icons';
import { payoutBeats } from './resultBeats';
import { feedGrid, feedGrids, loseTip } from './resultsLayout';

/** The longest real payout: a first clear with three stars, two level-ups, a record, two trophies and two unlocks. */
function longestPayout(): Payout[] {
  const save = freshSave();
  save.levelsBeaten = 8;
  save.mastery.kaze = MASTERY_THRESHOLDS[5]! - 5;
  for (let level = 2; level <= 4; level += 1) save.claimed.push(masteryClaimId('kaze', level));
  const level = levelById(9);
  return applyFight(save, {
    mode: 'campaign',
    characterId: 'kaze',
    won: true,
    levelId: 9,
    gold: level.goldReward,
    materials: { boneShard: 2 },
    stats: { stocksLost: 0, frames: parFramesForLevel(level) - 600, mobKos: 12 },
  });
}

/** Fits when every card keeps its least size inside the box. */
function fits(count: number, width: number, height: number, minWidth: number, minHeight: number, gap: number): boolean {
  const grid = feedGrid(count, width, height, minWidth, minHeight, gap);
  return grid.columns * grid.rows >= count
    && grid.columns * minWidth + (grid.columns - 1) * gap <= width
    && grid.rows * minHeight + (grid.rows - 1) * gap <= height;
}

test('the longest payout is ten beats, YOU GOT first', () => {
  const beats = payoutBeats(longestPayout(), () => true).map((beat) => beat.type);
  assert.deepEqual(beats, ['loot', 'xp', 'mastery', 'mastery', 'stars', 'record', 'trophy', 'trophy', 'unlock', 'unlock']);
});

test('a short payout stays one column', () => {
  assert.deepEqual(feedGrid(3, 600, 600, 208, 58, 10), { columns: 1, rows: 3, compact: false });
});

test('the fewest columns that fit, filled down each column first', () => {
  // Ten cards of 58 px with 10 px gaps need 670 px in one column.
  assert.deepEqual(feedGrid(10, 900, 670, 208, 58, 10), { columns: 1, rows: 10, compact: false });
  assert.deepEqual(feedGrid(10, 900, 669, 208, 58, 10), { columns: 2, rows: 5, compact: false });
  assert.deepEqual(feedGrid(10, 900, 200, 208, 58, 10), { columns: 4, rows: 3, compact: false });
});

test('when nothing fits, the widest grid the box allows, marked compact', () => {
  assert.deepEqual(feedGrid(10, 430, 120, 208, 58, 10), { columns: 2, rows: 5, compact: true });
  assert.deepEqual(feedGrid(10, 100, 120, 208, 58, 10), { columns: 1, rows: 10, compact: true });
});

test('every count from one to the longest payout fits whole wherever the box has room', () => {
  // A spread of feed boxes at 16px text, from a big screen down to a small phone.
  const boxes = [[1050, 760], [700, 470], [520, 250], [420, 230]];
  for (const [width, height] of boxes) {
    for (let count = 1; count <= 10; count += 1) {
      const grid = feedGrid(count, width!, height!, 13 * 16, 3.6 * 16, 0.6 * 16);
      if (!grid.compact) assert.ok(fits(count, width!, height!, 13 * 16, 3.6 * 16, 0.6 * 16), `${count} in ${width}x${height}`);
      assert.ok(grid.columns * grid.rows >= count);
    }
  }
});

test('the grids to try go roomiest first: full size before small cards, fewer columns first', () => {
  const grids = feedGrids(10, 1000, 200, 10);
  const firstSmall = grids.findIndex((grid) => grid.compact);
  assert.ok(firstSmall > 0, 'full size grids come first');
  assert.ok(grids.slice(firstSmall).every((grid) => grid.compact), 'then only small cards');
  for (const part of [grids.slice(0, firstSmall), grids.slice(firstSmall)]) {
    for (let i = 1; i < part.length; i += 1) assert.ok(part[i]!.columns > part[i - 1]!.columns);
  }
});

test('small cards may be narrower, so they may take more columns', () => {
  const grids = feedGrids(9, 430, 169, 8, 136);
  assert.equal(Math.max(...grids.filter((grid) => !grid.compact).map((grid) => grid.columns)), 2);
  assert.equal(Math.max(...grids.filter((grid) => grid.compact).map((grid) => grid.columns)), 3);
  assert.deepEqual(feedGrids(1, 2000, 100, 10), [{ columns: 1, rows: 1, compact: false }, { columns: 1, rows: 1, compact: true }]);
});

test('every grid holds every card and never leaves a column empty', () => {
  for (let count = 1; count <= 12; count += 1) {
    for (const width of [300, 430, 700, 1050]) {
      for (const grid of [...feedGrids(count, width, 120, 8, 90), feedGrid(count, width, 40, 120, 60, 8)]) {
        assert.ok(grid.columns * grid.rows >= count, `${count} cards in ${grid.columns}x${grid.rows}`);
        assert.ok((grid.columns - 1) * grid.rows < count, `${count} cards leave a column of ${grid.columns}x${grid.rows} empty`);
      }
    }
  }
});

test('a lost boss fight tips how to beat a boss', () => {
  for (const level of LEVELS.filter((entry) => entry.bossId)) {
    assert.equal(loseTip({ mode: 'campaign', levelId: level.id }).iconName, 'skull', `level ${level.id}`);
  }
  assert.equal(loseTip({ mode: 'bossRush' }).iconName, 'skull');
});

test('waves and Rumble Road get tips for their own mode', () => {
  assert.equal(loseTip({ mode: 'endless' }).iconName, 'flag');
  assert.equal(loseTip({ mode: 'endless' }, [{ kind: 'record', mode: 'endless' } as unknown as Payout]).iconName, 'trophy');
  assert.equal(loseTip({ mode: 'road' }).iconName, 'heart');
});

test('other levels get a general tip that changes from one level to the next', () => {
  const plain = LEVELS.filter((level) => !level.bossId);
  for (let index = 1; index < plain.length; index += 1) {
    const a = plain[index - 1]!;
    const b = plain[index]!;
    if (b.id === a.id + 1) assert.notEqual(loseTip({ mode: 'campaign', levelId: a.id }).text, loseTip({ mode: 'campaign', levelId: b.id }).text);
  }
  assert.ok(loseTip({ mode: 'quick' }).text.length > 0);
  assert.ok(loseTip({ mode: 'campaign', levelId: 999 }).text.length > 0);
});

test('every tip has a drawn icon and short, plain words', () => {
  const fights = [
    ...LEVELS.map((level) => ({ mode: 'campaign' as const, levelId: level.id })),
    { mode: 'endless' as const },
    { mode: 'road' as const },
    { mode: 'bossRush' as const },
    { mode: 'quick' as const },
  ];
  for (const fight of fights) {
    const tip = loseTip(fight);
    assert.ok(hasIcon(tip.iconName), tip.iconName);
    assert.ok(tip.text.split(' ').length <= 14, tip.text);
    assert.ok(!/[\u2013\u2014]/.test(tip.text), tip.text);
  }
});
