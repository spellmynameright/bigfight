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
import { loseTip } from './resultsLayout';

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

test('the longest payout is eight beats, YOU GOT first, the points and two levels as one', () => {
  const all = payoutBeats(longestPayout(), () => true);
  const beats = all.map((beat) => beat.type);
  assert.deepEqual(beats, ['loot', 'mastery', 'stars', 'record', 'trophy', 'trophy', 'unlock', 'unlock']);
  const level = all.find((beat) => beat.type === 'mastery');
  assert.ok(level?.type === 'mastery');
  assert.deepEqual(level.steps.map((step) => step.level), [5, 6]);
  assert.equal(level.level, 6);
  assert.ok(level.xp && level.xp.amount > 0, 'the level up fills the bar with the fight\'s points first');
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

test('each island loss teaches a distinct move, including the bosses', () => {
  const tips = LEVELS.slice(16).map(({ id }) => loseTip({ mode: 'campaign', levelId: id }).text);
  assert.equal(new Set(tips).size, 9);
  assert.match(tips[0]!, /wind/i);
  assert.match(tips[3]!, /duck/i);
  assert.match(tips[6]!, /slow/i);
});
