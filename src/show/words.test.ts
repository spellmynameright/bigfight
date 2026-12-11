import assert from 'node:assert/strict';
import test from 'node:test';
import { endlessWaveSub, endWord, lossLine, PICKUP_WORDS, winnerLine, type WinnerLine } from './copy';
import { GLIDE, held, holdBox, overlaps, placeBox, rect, RectList, setRect, type Placement } from './layout';
import { circleHitsRect } from './thumbs';
import { ALL_POWERUP_IDS } from '../match/MatchConfig';

const line = (): WinnerLine => ({ text: '', sub: '', color: '' });

test('the winner plate says who won in plain words', () => {
  assert.equal(winnerLine(line(), { name: 'VOLT', color: '#28c7fa', you: false, team: null, solo: false }).text, 'VOLT WINS!');
  assert.equal(winnerLine(line(), { name: 'VOLT', color: '#28c7fa', you: true, team: null, solo: false }).text, 'YOU WIN!');
  assert.equal(winnerLine(line(), { name: 'VOLT', color: '#ff4d5e', you: false, team: 1, solo: false }).text, 'RED TEAM WINS!');
  assert.equal(winnerLine(line(), { name: 'VOLT', color: '#3d8bff', you: true, team: 2, solo: false }).text, 'YOUR TEAM WINS!');
  assert.equal(winnerLine(line(), { name: 'VOLT', color: '#ffd84d', you: true, team: null, solo: true }).text, 'YOU WIN!');
  assert.equal(winnerLine(line(), { name: 'VOLT', color: '#28c7fa', you: false, team: null, solo: false }).color, '#28c7fa');
});

test('a lost fight is kind and says the loot is kept', () => {
  for (const kind of ['campaign', 'wild', 'endless', 'time'] as const) {
    const l = lossLine(line(), kind, 7);
    assert.equal(l.sub, 'YOU KEEP YOUR LOOT');
    assert.ok(!/\b(LOSE|LOST|FAIL|DEAD)\b/.test(l.text), `${kind}: ${l.text}`);
  }
  assert.equal(lossLine(line(), 'endless', 7).text, 'YOU BEAT 7 WAVES!');
  assert.equal(lossLine(line(), 'endless', 1).text, 'YOU BEAT 1 WAVE!');
  assert.equal(lossLine(line(), 'endless', 0).text, 'GOOD TRY!', 'never a zero to read');
  assert.notEqual(lossLine(line(), 'campaign', 0).text, lossLine(line(), 'wild', 0).text);
});

test('every end word and pickup has its words, in capitals', () => {
  for (const kind of ['game', 'time', 'boss', 'victory'] as const) assert.match(endWord(kind), /^[A-Z !]+$/);
  for (const id of ALL_POWERUP_IDS) assert.match(PICKUP_WORDS[id], /^[A-Z !]+$/, id);
  assert.equal(endlessWaveSub(true, true), '+1 LIFE!');
  assert.equal(endlessWaveSub(true, false), 'BIG GROUP!');
  assert.equal(endlessWaveSub(false, false), '');
  assert.equal(endlessWaveSub(false, false, true), 'TOUGHER ENEMIES!');
  assert.equal(endlessWaveSub(true, false, true), 'BIG GROUP!');
});

test('a word is placed clear of what it must not cover, nearest the height it wants', () => {
  const avoid = new RectList();
  const out: Placement = { x: 0, y: 0, scale: 1, clear: false };
  // Nothing in the way: it sits where it wants.
  placeBox(out, 500, 200, 100, 300, 0, 1000, avoid);
  assert.deepEqual(out, { x: 500, y: 300, scale: 1, clear: true });
  // A fighter right there: it moves up (first) to the nearest free height.
  avoid.push(400, 250, 600, 420);
  placeBox(out, 500, 200, 100, 300, 0, 1000, avoid);
  assert.ok(out.clear && out.scale === 1 && out.y + 50 <= 250, `y ${out.y}`);
  const box = setRect(rect(), 400, out.y - 50, 600, out.y + 50);
  assert.equal(avoid.hits(box), false);
  // No room at full size: it shrinks.
  avoid.clear();
  avoid.push(0, 0, 1000, 450);
  avoid.push(0, 540, 1000, 1000);
  placeBox(out, 500, 200, 100, 300, 0, 1000, avoid);
  assert.ok(out.clear && out.scale < 1, `scale ${out.scale}`);
  // No room at all: it says so, and stays on screen.
  avoid.clear();
  avoid.push(0, 0, 1000, 1000);
  placeBox(out, 500, 200, 100, 300, 0, 1000, avoid);
  assert.equal(out.clear, false);
  assert.ok(out.y >= 0 && out.y <= 1000);
  assert.ok(overlaps(setRect(rect(), 0, 0, 10, 10), setRect(rect(), 9, 9, 20, 20)));
  assert.ok(!overlaps(setRect(rect(), 0, 0, 10, 10), setRect(rect(), 10, 0, 20, 10)), 'touching edges do not overlap');
});

test('a word with no room in the middle column moves beside it before it shrinks past one step', () => {
  const avoid = new RectList();
  const out: Placement = { x: 0, y: 0, scale: 1, clear: false };
  // A tall fighter fills the middle column from top to bottom.
  avoid.push(420, 0, 580, 1000);
  placeBox(out, 500, 200, 100, 300, 0, 1000, avoid, 0, 1000);
  assert.ok(out.clear && out.scale === 1, `full size (${out.scale})`);
  assert.equal(out.y, 300, 'at the height it wants');
  assert.ok(out.x + 100 <= 420 || out.x - 100 >= 580, `beside the fighter (x ${out.x})`);
  assert.ok(out.x - 100 >= 0 && out.x + 100 <= 1000, 'and on screen');
  // The nearest side column wins over one further out.
  const near = Math.abs(out.x - 500);
  for (let x = 100; x <= 900; x += 1) {
    if (x + 100 <= 420 || x - 100 >= 580) assert.ok(Math.abs(x - 500) >= near - 62.5, `no clear column much nearer than ${near} (${x})`);
  }
  // A word already up in the middle goes beside the fighter in one step: gliding across would cross it.
  const side = out.x;
  const hold = held();
  const clearRoom = new RectList();
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, clearRoom, false, 0, 1000);
  assert.equal(out.x, 500);
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false, 0, 1000);
  assert.equal(out.x, side, `straight to the side (${out.x}, not on the way to ${side})`);
  // When the middle column has room one size down, the word stays in the middle at that size.
  avoid.clear();
  avoid.push(420, 0, 580, 440);
  avoid.push(420, 545, 580, 1000);
  const middle: Placement = placeBox({ x: 0, y: 0, scale: 1, clear: false }, 500, 200, 100, 300, 0, 1000, avoid, 0, 1000);
  assert.ok(middle.clear && middle.x === 500 && middle.scale === 0.86, `in the middle at 0.86 (${middle.x}, ${middle.scale})`);
  avoid.clear();
  avoid.push(420, 0, 580, 1000);
  // Without room to the sides it keeps to its column and shrinks.
  placeBox(out, 500, 200, 100, 300, 0, 1000, avoid);
  assert.equal(out.x, 500);
  assert.equal(out.clear, false);
});

test('a word glides to its new spot when the way there is clear, and jumps when it is not', () => {
  const out: Placement = { x: 0, y: 0, scale: 1, clear: true };
  const avoid = new RectList();
  const hold = held();
  // Something fills the top of the view, so the word is up lower down.
  avoid.push(0, 0, 1000, 400);
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  const low = out.y;
  assert.ok(low - 50 >= 400, `below it (${low})`);
  // That leaves, and a thin bar clips the bottom of the word: the way up is clear, so it glides.
  avoid.clear();
  avoid.push(0, low + 45, 1000, low + 60);
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  assert.ok(Math.abs(out.y - (low + (300 - low) * GLIDE)) < 1e-9, `first frame moves ${GLIDE} of the way (${out.y} from ${low} toward 300)`);
  // A bar between the word and its new spot: it jumps rather than cross the bar.
  const from = out.y;
  avoid.clear();
  avoid.push(0, from - 60, 1000, from - 40);
  avoid.push(0, from + 45, 1000, from + 60);
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  const target = placeBox({ x: 0, y: 0, scale: 1, clear: true }, 500, 200, 100, 300, 0, 1000, avoid).y;
  assert.equal(out.y, target, `straight to ${target} (${out.y})`);
  // Sideways too: a word beside a fighter that has gone glides back to the middle when the way is clear.
  const beside = held();
  avoid.clear();
  avoid.push(420, 0, 580, 1000);
  holdBox(out, beside, 500, 200, 100, 300, 0, 1000, avoid, false, 0, 1000);
  const sx = out.x;
  assert.ok(sx + 100 <= 420 || sx - 100 >= 580, `beside the fighter (${sx})`);
  avoid.clear();
  const edge = sx < 500 ? sx - 100 : sx + 100;
  avoid.push(edge - 5, 0, edge + 5, 1000);
  holdBox(out, beside, 500, 200, 100, 300, 0, 1000, avoid, false, 0, 1000);
  assert.ok(Math.abs(out.x - (sx + (500 - sx) * GLIDE)) < 1e-9, `first frame moves ${GLIDE} of the way (${out.x} from ${sx} toward 500)`);
});

test('a pinned word leaves a free spot for the one it asks for, gliding there', () => {
  const out: Placement = { x: 0, y: 0, scale: 1, clear: true };
  const avoid = new RectList();
  const hold = held();
  // Up low, as it was before the camera made room over the fighter.
  avoid.push(0, 0, 1000, 400);
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  const low = out.y;
  assert.ok(low - 50 >= 400, `below it (${low})`);
  avoid.clear();
  // Unpinned, the free spot is kept.
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  assert.equal(out.y, low);
  // Pinned, it glides to the spot it asks for and stays there.
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false, 500, 500, true);
  assert.ok(Math.abs(out.y - (low + (300 - low) * GLIDE)) < 1e-9, `first frame moves ${GLIDE} of the way (${out.y})`);
  for (let i = 0; i < 60; i += 1) holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false, 500, 500, true);
  assert.equal(out.y, 300);
  // Snapped (reduced motion), it goes in one step.
  const snapped = held();
  avoid.push(0, 0, 1000, 400);
  holdBox(out, snapped, 500, 200, 100, 300, 0, 1000, avoid, false);
  avoid.clear();
  holdBox(out, snapped, 500, 200, 100, 300, 0, 1000, avoid, true, 500, 500, true);
  assert.equal(out.y, 300);
});

test('a button counts a body behind it only when they really overlap', () => {
  const body = setRect(rect(), 100, 100, 140, 200);
  assert.equal(circleHitsRect(120, 150, 30, body), true, 'centre on the body');
  assert.equal(circleHitsRect(175, 150, 30, body), false, 'a gap of 5');
  assert.equal(circleHitsRect(165, 150, 30, body), true, 'overlapping the side');
  assert.equal(circleHitsRect(165, 225, 30, body), false, 'corner gap');
});

test('a word keeps its spot while it is free and moves off a spot that gets taken', () => {
  const out: Placement = { x: 0, y: 0, scale: 1, clear: true };
  const avoid = new RectList();
  const hold = held();
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  assert.equal(out.y, 300);
  // Something moves in nearby, but not onto the word: it stays put.
  avoid.push(0, 360, 1000, 420);
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  assert.equal(out.y, 300);
  // A fighter walks onto the word: gliding off would keep it on the fighter, so it jumps clear at once.
  avoid.clear();
  avoid.push(0, 260, 1000, 340);
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  const free = placeBox({ x: 0, y: 0, scale: 1, clear: true }, 500, 200, 100, 300, 0, 1000, avoid).y;
  assert.equal(out.y, free, `straight to ${free} (${out.y})`);
  const settled = out.y;
  assert.ok(!avoid.hits(setRect(rect(), 400, settled - 50, 600, settled + 50)), `the word ended clear (${settled})`);
  holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  assert.equal(out.y, settled);
  // The fighter walks away again: the word does not hop back.
  avoid.clear();
  for (let i = 0; i < 10; i += 1) holdBox(out, hold, 500, 200, 100, 300, 0, 1000, avoid, false);
  assert.equal(out.y, settled);
  // With reduced motion it goes there at once.
  const still = held();
  avoid.clear();
  holdBox(out, still, 500, 200, 100, 300, 0, 1000, avoid, true);
  avoid.push(0, 260, 1000, 340);
  holdBox(out, still, 500, 200, 100, 300, 0, 1000, avoid, true);
  assert.equal(out.y, free);
});
