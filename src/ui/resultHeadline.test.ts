import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import type { Payout } from '../progress/types';
import { modeResultsHeader } from './modePages';
import { resultHeadline, type HeadlineInput } from './resultHeadline';

const records = () => freshSave().records;
const base = (over: Partial<HeadlineInput>): HeadlineInput => ({ won: false, mode: 'endless', characterId: 'volt', records: records(), payouts: [], ...over });
const record = (name: 'endless' | 'bossRush' | 'road' | 'launch', value: number): Payout => ({ kind: 'record', name, value });

test('a score mode names what was reached and a new best is never a failure', () => {
  const fell = resultHeadline(base({ outcome: { wave: 7 }, payouts: [record('endless', 8)] }));
  assert.equal(fell.title, 'NEW BEST!');
  assert.equal(fell.score, 'You reached wave 8');
  assert.equal(fell.best, 'Best wave: 8');
  assert.ok(fell.celebrate && fell.newBest);
  const run = resultHeadline(base({ outcome: { wave: 1 } }));
  assert.equal(run.title, 'GREAT RUN!');
  assert.equal(run.score, 'You reached wave 2');
  assert.ok(run.celebrate);
  const none = resultHeadline(base({ outcome: { wave: 0 } }));
  assert.equal(none.title, 'SO CLOSE!');
  assert.ok(!none.celebrate);
});

test('Boss Rush counts bosses, Rumble Road gives its score, and neither reads as a loss after a record', () => {
  const rush = resultHeadline(base({ mode: 'bossRush', outcome: { bossesBeaten: 2 }, payouts: [record('bossRush', 2)] }));
  assert.deepEqual([rush.title, rush.score, rush.celebrate], ['NEW BEST!', '2 bosses beaten', true]);
  assert.equal(resultHeadline(base({ mode: 'bossRush', won: true, outcome: { bossesBeaten: 4 } })).title, 'BOSS RUSH DONE!');
  const road = resultHeadline(base({ mode: 'road', won: true, outcome: { skillX10: 55 } }));
  assert.deepEqual([road.title, road.score, road.best], ['ROAD DONE!', 'Road score: 5.5', 'Your best: 5.5']);
  assert.equal(resultHeadline(base({ mode: 'road', won: true, outcome: { skillX10: 61 }, payouts: [record('road', 61)] })).title, 'NEW BEST!');
});

test('Big Launch draws the pages summary; a miss says SO CLOSE! with the kind line and no metres', () => {
  const save = freshSave();
  const hit = modeResultsHeader('launch', { won: true, characterId: 'volt', distanceX10: 123 }, { records: save.records, payouts: [], oldQuickBest: 0 });
  const shown = resultHeadline(base({ mode: 'launch', won: hit.won, summary: hit.summary }));
  assert.equal(shown.title, 'BIG LAUNCH!');
  assert.equal(shown.score, '12.3 m');
  assert.ok(shown.best?.startsWith('Best throw'));
  const miss = modeResultsHeader('launch', { won: true, characterId: 'volt', distanceX10: 0 }, { records: save.records, payouts: [], oldQuickBest: 0 });
  const missed = resultHeadline(base({ mode: 'launch', won: miss.won, summary: miss.summary }));
  assert.equal(missed.title, 'SO CLOSE!');
  assert.equal(missed.score, undefined);
  assert.ok(!JSON.stringify(missed).includes(' m"'), 'no metres on a first miss');
  save.records.launch.volt = 88;
  const later = resultHeadline(base({ mode: 'launch', won: false, records: save.records, summary: modeResultsHeader('launch', { won: true, characterId: 'volt', distanceX10: 0 }, { records: save.records, payouts: [], oldQuickBest: 0 }).summary }));
  assert.deepEqual([later.title, later.score, later.best], ['SO CLOSE!', undefined, 'Best throw: 8.8 m']);
  assert.equal(missed.note, miss.summary?.note);
  assert.ok(!missed.celebrate);
});

test('Quick Battle shows wins in a row and its best under the headline', () => {
  const save = freshSave();
  save.records.quickStreak = 3;
  save.records.quickBest = 3;
  const header = modeResultsHeader('quick', { won: true, characterId: 'volt' }, { records: save.records, payouts: [], oldQuickBest: 2 });
  const shown = resultHeadline(base({ mode: 'quick', won: true, summary: header.summary }));
  assert.deepEqual([shown.title, shown.score, shown.best, shown.newBest], ['YOU WIN!', '3 wins in a row', 'Best: 3 wins in a row', true]);
});

test('the campaign keeps its words', () => {
  assert.equal(resultHeadline(base({ mode: 'campaign', won: true, levelId: 3, levelName: 'Bone Yard' })).sub, 'Level 3: Bone Yard');
  assert.equal(resultHeadline(base({ mode: 'campaign', won: false, levelId: 3 })).title, 'SO CLOSE!');
});

test('World 1 opens the Isles once and the finale restores the star chart', () => {
  const win = (levelId: number, first: boolean, won = true) => resultHeadline(base({
    mode: 'campaign', levelId, won, payouts: first ? [{ kind: 'clear', levelId }] : [],
  }));
  assert.equal(win(16, true).title, 'WORLD 1 CLEAR!');
  assert.match(win(16, true).sub!, /Starfall Isles/);
  assert.doesNotMatch(win(16, false).sub!, /open/i);
  assert.equal(win(25, true).title, 'YOU DID IT!');
  assert.match(win(25, true).sub!, /stars/i);
  assert.equal(win(25, false, false).title, 'SO CLOSE!');
});
