import assert from 'node:assert/strict';
import test from 'node:test';
import { MATCH_COUNTDOWN_FRAMES } from '../config';
import {
  bossLookWeight,
  bossPlateLook,
  BOSS_PLATE_SECONDS,
  BURST_SECONDS,
  COUNT_MARKS,
  countIndex,
  countLook,
  endWordLook,
  FRAME,
  livesLeftText,
  outNoticeText,
  lossLook,
  lossPanelLook,
  pickupLook,
  pickupTravel,
  PICKUP_SECONDS,
  readyPoseTime,
  SPLASH_GONE,
  waveLook,
  WAVE_SECONDS,
  wideShotWeight,
  WINNER_AT,
  END_ARRIVE_AT,
  END_TRAVEL_AT,
  endShotWeight,
  LOSS_WORDS_AT,
  PLATE_AT,
  winnerPanelLook,
  winnerPlateLook,
  WORD_GONE,
  type Look,
} from './timeline';
import { RAISE_TIME } from './poses';
import { splashOpacity } from './splash';

/** The fight's end beat after a win (GameplayScreen's CLEAR_BEAT_SECONDS). */
const END_BEAT = 2.2;
const look = (): Look => ({ opacity: 0, scale: 1, lift: 0 });

test('the countdown keeps its voice frames and ends on the frame the fight starts', () => {
  assert.deepEqual(COUNT_MARKS.map((m) => [m.at, m.text, m.voice]), [
    [6, '3', 'ann_3'],
    [60, '2', 'ann_2'],
    [114, '1', 'ann_1'],
    [MATCH_COUNTDOWN_FRAMES, 'GO!', 'ann_go'],
  ]);
  assert.equal(MATCH_COUNTDOWN_FRAMES, 168);
  assert.equal(countIndex(5), -1);
  assert.equal(countIndex(6), 0);
  assert.equal(countIndex(113), 1);
  assert.equal(countIndex(114), 2);
  assert.equal(countIndex(168), 3);
});

test('the opening is over by "1": splash gone, camera settled, ready moves done before GO!', () => {
  const one = COUNT_MARKS[2]!.at;
  assert.ok(SPLASH_GONE <= one, `splash gone at ${SPLASH_GONE}, "1" at ${one}`);
  for (const reduced of [false, true]) {
    assert.ok(splashOpacity(20, reduced) === 1, 'the splash is up while "3" is called');
    for (let f = SPLASH_GONE; f <= MATCH_COUNTDOWN_FRAMES + 600; f += 1) assert.equal(splashOpacity(f, reduced), 0, `splash at ${f}`);
  }
  assert.equal(wideShotWeight(0), 1);
  assert.equal(wideShotWeight(one), 0, 'the wide shot has given the camera back by "1"');
  for (let slot = 0; slot < 4; slot += 1) {
    const start = MATCH_COUNTDOWN_FRAMES - (RAISE_TIME + 0.25) / FRAME;
    assert.ok(readyPoseTime(Math.ceil(start), slot) >= 0, `slot ${slot} has started its ready move`);
  }
});

test('GO! lands bigger than the numbers and every count word is gone before the next', () => {
  let numberPeak = 0;
  let goPeak = 0;
  for (let f = 0; f < MATCH_COUNTDOWN_FRAMES + 60; f += 1) {
    const l = countLook(look(), f, false);
    if (l.opacity <= 0) continue;
    if (f >= MATCH_COUNTDOWN_FRAMES) goPeak = Math.max(goPeak, l.scale);
    else numberPeak = Math.max(numberPeak, l.scale);
  }
  assert.ok(goPeak > numberPeak, `GO! peak ${goPeak}, numbers ${numberPeak}`);
  for (const mark of COUNT_MARKS.slice(1)) assert.ok(countLook(look(), mark.at - 1, false).opacity < 0.2, `fading before ${mark.text}`);
});

test('the boss look is back on the fight within one second, the plate within its own time', () => {
  assert.ok(bossLookWeight(0.5) > 0.9);
  for (let t = 1; t < 5; t += FRAME) assert.equal(bossLookWeight(t), 0, `look at ${t.toFixed(2)} s`);
  assert.equal(bossPlateLook(look(), BOSS_PLATE_SECONDS, false).opacity, 0);
});

test('the last KO and the winner fit inside the end beat, in order, with no dead second', () => {
  assert.ok(WORD_GONE < END_BEAT && BURST_SECONDS < END_BEAT);
  assert.ok(endWordLook(look(), 0, false).opacity > 0, 'the word arrives on the last hit');
  assert.ok(endWordLook(look(), 0.1, false).opacity > 0.9);
  assert.equal(endWordLook(look(), WORD_GONE, false).opacity, 0);
  assert.ok(WORD_GONE <= PLATE_AT, 'the word is gone before the winner\'s line lands');
  // The camera is moving by a quarter second and there, eased, by 0.8 s: never a cut.
  assert.ok(END_TRAVEL_AT <= 0.25 && END_ARRIVE_AT <= 0.8);
  assert.ok(endShotWeight(0.25) > 0, 'on its way within a quarter second');
  assert.equal(endShotWeight(END_ARRIVE_AT), 1, 'there by 0.8 s');
  let biggest = 0;
  for (let t = 0; t <= END_BEAT; t += FRAME) biggest = Math.max(biggest, endShotWeight(t + FRAME) - endShotWeight(t));
  assert.ok(biggest < 0.05, `eased, never a cut (largest step ${biggest.toFixed(3)})`);
  for (const t of [0.3, 0.5, 0.79]) assert.ok([0, 1].includes(endShotWeight(t, true)), 'with reduced motion it does not travel');
  assert.ok(WINNER_AT < END_BEAT - 0.5, 'the victory pose plays for at least half a second');
  assert.equal(winnerPlateLook(look(), PLATE_AT - FRAME, false).opacity, 0);
  assert.equal(winnerPlateLook(look(), END_BEAT, false).opacity, 1);
  assert.equal(winnerPanelLook(look(), PLATE_AT, false).opacity, 0, 'the card comes after the line');
  assert.equal(winnerPanelLook(look(), END_BEAT, false).opacity, 1, 'and is up when the beat ends');
  assert.equal(lossLook(look(), LOSS_WORDS_AT - FRAME, false).opacity, 0, 'a lost fight\'s kind words wait for the fall');
  assert.equal(lossPanelLook(look(), 0, false).opacity, 0);
  assert.equal(lossPanelLook(look(), END_BEAT, false).opacity, 1, 'a lost fight shows the player\'s card too');
});

test('wave words and pickup names are big for a beat, then out of the way', () => {
  assert.ok(waveLook(look(), 0.3, false).opacity === 1);
  assert.equal(waveLook(look(), WAVE_SECONDS, false).opacity, 0);
  assert.equal(pickupTravel(0.1, false), 0, 'a pickup name starts in the middle');
  assert.equal(pickupTravel(1, false), 1, 'and ends by the fighter');
  assert.equal(pickupLook(look(), PICKUP_SECONDS, false).opacity, 0);
});

test('with reduced motion every moment only fades: no growing, shrinking or drifting', () => {
  const ages = Array.from({ length: 200 }, (_, i) => i * 0.02 - 0.1);
  const fns: [string, (l: Look, t: number) => Look][] = [
    ['count', (l, t) => countLook(l, Math.round(t * 60), true)],
    ['boss', (l, t) => bossPlateLook(l, t, true)],
    ['wave', (l, t) => waveLook(l, t, true)],
    ['pickup', (l, t) => pickupLook(l, t, true)],
    ['end', (l, t) => endWordLook(l, t, true)],
    ['plate', (l, t) => winnerPlateLook(l, t, true)],
    ['loss', (l, t) => lossLook(l, t, true)],
    ['winner card', (l, t) => winnerPanelLook(l, t, true)],
    ['loss card', (l, t) => lossPanelLook(l, t, true)],
  ];
  for (const [name, fn] of fns) {
    for (const t of ages) {
      const l = fn(look(), t);
      assert.equal(l.scale, 1, `${name} scale at ${t}`);
      assert.equal(l.lift, 0, `${name} lift at ${t}`);
    }
  }
  for (const t of ages) {
    const travel = pickupTravel(t, true);
    assert.ok(travel === 0 || travel === 1, `a pickup name does not fly (${travel} at ${t})`);
  }
  assert.equal(pickupTravel(0.1, true), 0, 'a pickup name is read big in the middle first');
  assert.equal(pickupTravel(1, true), 1, 'then shows by the fighter');
});

test('a lost stock reads in plain words', () => {
  assert.equal(livesLeftText(1), 'LAST LIFE!');
  assert.equal(livesLeftText(2), '2 LIVES LEFT');
  assert.equal(livesLeftText(5), '5 LIVES LEFT');
});

test('the out line names who still fights, in words a seven year old can read', () => {
  assert.deepEqual(outNoticeText(['KAZE']), { text: "YOU'RE OUT!", sub: 'KAZE IS STILL FIGHTING. WATCH, OR PAUSE TO LEAVE.' });
  assert.equal(outNoticeText(['KAZE', 'BLAZE']).sub, 'KAZE AND BLAZE ARE STILL FIGHTING. WATCH, OR PAUSE TO LEAVE.');
  assert.equal(outNoticeText(['A', 'B', 'C']).sub, '3 FIGHTERS ARE STILL FIGHTING. WATCH, OR PAUSE TO LEAVE.');
  assert.equal(outNoticeText(['KAZE', 'KAZE']).sub, '2 FIGHTERS ARE STILL FIGHTING. WATCH, OR PAUSE TO LEAVE.', 'never "KAZE AND KAZE"');
});
