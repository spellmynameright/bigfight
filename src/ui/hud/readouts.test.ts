import assert from 'node:assert/strict';
import test from 'node:test';
import { damageTone, fighterColor, shownDamage, SLOT_COLORS, TEAM_COLORS, waveBanner, waveReadout } from './readouts';

test('damage colour steps from white through yellow and orange to red', () => {
  const cases: [number, number][] = [
    [0, 0],
    [39, 0],
    [40, 1],
    [79, 1],
    [80, 2],
    [119, 2],
    [120, 3],
    [999, 3],
  ];
  for (const [damage, tone] of cases) assert.equal(damageTone(damage), tone, `${damage}%`);
});

test('the damage shown is a whole number and never below zero', () => {
  assert.equal(shownDamage(47.6), 48);
  assert.equal(shownDamage(-3), 0);
  assert.equal(shownDamage(Number.NaN), 0);
});

test('waves with a last wave: a pip each and "2 OF 3"', () => {
  assert.deepEqual(waveReadout(1, 3, 0), { pips: ['now', 'next', 'next'], text: '1 OF 3' });
  assert.deepEqual(waveReadout(2, 3, 1), { pips: ['done', 'now', 'next'], text: '2 OF 3' });
  assert.deepEqual(waveReadout(3, 3, 2), { pips: ['done', 'done', 'now'], text: '3 OF 3' });
  // The last wave beaten: every pip done, the count stays on the last wave.
  assert.deepEqual(waveReadout(3, 3, 3), { pips: ['done', 'done', 'done'], text: '3 OF 3' });
});

test('waves with no last wave: a plain count, no pips', () => {
  assert.deepEqual(waveReadout(1, null, 0), { pips: null, text: '1' });
  assert.deepEqual(waveReadout(12, null, 11), { pips: null, text: '12' });
  assert.deepEqual(waveReadout(4, Number.POSITIVE_INFINITY, 3), { pips: null, text: '4' });
  assert.deepEqual(waveReadout(4, 0, 3), { pips: null, text: '4' });
});

test('wave banners name the last wave and never claim one that does not exist', () => {
  assert.equal(waveBanner(2, 3), 'WAVE 2 OF 3');
  assert.equal(waveBanner(3, 3), 'LAST WAVE!');
  assert.equal(waveBanner(9, null), 'WAVE 9');
});

test('team fights colour by team, other fights by slot', () => {
  assert.equal(fighterColor(false, 2, 1), SLOT_COLORS[2]);
  assert.equal(fighterColor(true, 2, 1), TEAM_COLORS[1]);
  assert.equal(fighterColor(true, 0, 2), TEAM_COLORS[2]);
  assert.notEqual(TEAM_COLORS[1], TEAM_COLORS[2]);
});
