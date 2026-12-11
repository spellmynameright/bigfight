import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { isModeUnlocked, isWildFightOpen, modeUnlockHint, openWildFights } from '../progression';
import { WILD_FIGHT_IDS } from './types';

test('modes open on the campaign table', () => {
  const fresh = freshSave();
  assert.equal(isModeUnlocked('quick', fresh), true);
  assert.equal(isModeUnlocked('launch', fresh), true);
  assert.equal(isModeUnlocked('wild', fresh), true);
  assert.equal(isModeUnlocked('endless', fresh), false);
  assert.equal(isModeUnlocked('road', fresh), false);
  assert.equal(isModeUnlocked('bossRush', fresh), false);
  assert.equal(isModeUnlocked('online', fresh), true);
  assert.equal(isModeUnlocked('campaign', fresh), true);
  assert.equal(isModeUnlocked('nope', fresh), false);
  assert.equal(modeUnlockHint('endless'), 'Beat level 2.');
  assert.equal(modeUnlockHint('road'), 'Beat level 3.');
  assert.equal(modeUnlockHint('bossRush'), 'Beat level 8.');
  assert.equal(modeUnlockHint('quick'), 'Play any time.');
  assert.equal(modeUnlockHint('online'), '');

  fresh.levelsBeaten = 2;
  assert.equal(isModeUnlocked('endless', fresh), true);
  assert.equal(isModeUnlocked('road', fresh), false);
  fresh.levelsBeaten = 3;
  assert.equal(isModeUnlocked('road', fresh), true);
  fresh.levelsBeaten = 7;
  assert.equal(isModeUnlocked('bossRush', fresh), false);
  fresh.levelsBeaten = 8;
  assert.equal(isModeUnlocked('bossRush', fresh), true);
});

test('wild fights open two at a time', () => {
  const save = freshSave();
  assert.deepEqual(openWildFights(save), ['moonJump', 'smashHour']);
  assert.equal(isWildFightOpen('crateStorm', save), false);
  assert.equal(isWildFightOpen('nope', save), false);
  const opened = [0, 3, 6, 9, 12, 15];
  for (let step = 0; step < opened.length; step += 1) {
    save.levelsBeaten = opened[step]!;
    assert.equal(openWildFights(save).length, (step + 1) * 2);
  }
  save.levelsBeaten = 14;
  assert.equal(openWildFights(save).length, 10);
  save.levelsBeaten = 15;
  assert.deepEqual(openWildFights(save), [...WILD_FIGHT_IDS]);
});
