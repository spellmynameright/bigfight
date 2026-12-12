import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { levelById } from '../data/levels';
import { applyFight } from '../progress/apply';
import { masteryClaimId, masteryLevel } from '../progress/mastery';
import { parFramesForLevel } from '../progress/medals';
import type { GameModeId, Payout } from '../progress/types';
import { hasIcon } from './icons';
import { beatCall, beatSeconds, beatSound, clearUnlockBeats, payoutBeat, payoutBeats, type Beat } from './resultBeats';

const everyRoute = (): boolean => true;
const noRoutes = (): boolean => false;

/**
 * One sample of every payout kind. The mapped type makes a new kind of
 * payout a compile error here until it has a sample, and the test below
 * fails until the sample turns into a beat the results screen draws.
 */
const SAMPLES: { [K in Payout['kind']]: Extract<Payout, { kind: K }> } = {
  gold: { kind: 'gold', amount: 120 },
  materials: { kind: 'materials', materials: { boneShard: 2, feather: 1 } },
  clear: { kind: 'clear', levelId: 3 },
  stars: { kind: 'stars', levelId: 3, kinds: ['clear', 'noKo'] },
  wild: { kind: 'wild', wildId: 'moonJump' },
  record: { kind: 'record', name: 'time', value: 3125, levelId: 3 },
  xp: { kind: 'xp', characterId: 'volt', amount: 40, total: 300 },
  mastery: { kind: 'mastery', characterId: 'volt', level: 3, gold: 50, skinId: undefined },
  trophy: { kind: 'trophy', id: 'story_1' },
  row: { kind: 'row', rowId: 'story' },
  rowReward: { kind: 'rowReward', rowId: 'story', gold: 75, titleId: 'title_row_story' },
  board: { kind: 'board', skinId: 'grandChamp' },
};

const BEAT_TYPES: readonly Beat['type'][] = ['loot', 'xp', 'mastery', 'stars', 'record', 'trophy', 'unlock'];

test('every payout kind becomes a beat the screen draws', () => {
  for (const [kind, payout] of Object.entries(SAMPLES)) {
    const beat = payoutBeat(payout);
    assert.ok(BEAT_TYPES.includes(beat.type), `${kind} has no beat`);
    assert.ok(beatSeconds(beat) > 0, `${kind} beat has no time on screen`);
    beatSound(beat);
  }
  const beats = payoutBeats(Object.values(SAMPLES), everyRoute);
  assert.ok(beats.length >= Object.keys(SAMPLES).length - 3, 'gold, materials, clear and stars fold together');
});

test('words come from the game data, not ids', () => {
  const trophy = payoutBeat(SAMPLES.trophy);
  assert.equal(trophy.type, 'trophy');
  if (trophy.type === 'trophy') assert.equal(trophy.text, 'First Win');
  const record = payoutBeat(SAMPLES.record);
  if (record.type === 'record') assert.equal(record.value, '0:52');
  const wild = payoutBeat(SAMPLES.wild);
  if (wild.type === 'trophy') assert.match(wild.text, /Moon Jump/);
});

test('a first clear with three stars and a level up plays in order, from a real applyFight', () => {
  const save = freshSave();
  save.levelsBeaten = 9;
  save.mastery.kaze = 270;
  // A fighter with this much experience was already paid for the levels behind it.
  for (let paid = 2; paid <= masteryLevel(270); paid += 1) save.claimed.push(masteryClaimId('kaze', paid));
  const level = levelById(10);
  const payouts = applyFight(save, {
    mode: 'campaign',
    characterId: 'kaze',
    won: true,
    levelId: 10,
    gold: level.goldReward,
    materials: { boneShard: 2 },
    stats: { stocksLost: 0, frames: parFramesForLevel(level) - 600, mobKos: 12 },
  });
  const beats = payoutBeats(payouts, everyRoute);
  const types = beats.map((beat) => beat.type);
  assert.equal(types[0], 'loot');
  assert.ok(!types.includes('xp'), 'the points that reached the level are part of the level up, not a card of their own');
  assert.ok(types.indexOf('mastery') < types.indexOf('stars'), 'the level up lands before the stars');
  const stars = beats.find((beat) => beat.type === 'stars');
  assert.ok(stars && stars.type === 'stars');
  assert.deepEqual([...stars.kinds].sort(), ['clear', 'fast', 'noKo']);
  assert.equal(stars.firstClear, true);
  const mastery = beats.find((beat) => beat.type === 'mastery');
  assert.ok(mastery && mastery.type === 'mastery' && mastery.level >= 4, 'kaze reaches fighter level 4');
  const paidXp = payouts.find((payout) => payout.kind === 'xp');
  assert.ok(paidXp && paidXp.kind === 'xp');
  assert.deepEqual(mastery.xp, { amount: paidXp.amount, total: paidXp.total }, 'the level up fills the bar with the fight\'s points first');
  assert.ok(types.includes('record'), 'the first timed clear is a record');
  const order = beats.map((beat) => BEAT_TYPES.indexOf(beat.type));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'beats play in the fixed order');
  assert.equal(beatSound(beats.find((beat) => beat.type === 'loot')!), 'reward');
  // The level up sounds when its bar is full, so it plays nothing as its card lands.
  assert.equal(beatSound(mastery), null);
});

test('fighter points that reach no new level stay a beat of their own', () => {
  const beats = payoutBeats([SAMPLES.xp], everyRoute);
  assert.deepEqual(beats.map((beat) => beat.type), ['xp']);
  assert.equal(beatSound(beats[0]!), null);
});

test('several fighter levels gained in one fight are one beat that adds up what each level gave', () => {
  const beats = payoutBeats([
    { kind: 'xp', characterId: 'volt', amount: 300, total: 600 },
    { kind: 'mastery', characterId: 'volt', level: 3, gold: 50, materials: { boneShard: 1 } },
    { kind: 'mastery', characterId: 'volt', level: 2, gold: 30 },
    { kind: 'mastery', characterId: 'volt', level: 4, gold: 100, materials: { boneShard: 2, feather: 1 } },
  ], everyRoute);
  const levels = beats.filter((beat) => beat.type === 'mastery');
  assert.equal(levels.length, 1, 'three levels are one beat');
  const level = levels[0]!;
  assert.ok(level.type === 'mastery');
  assert.equal(level.level, 4, 'the beat ends on the highest level');
  assert.equal(level.gold, 180, 'the gold shown is the gold of every level');
  assert.deepEqual(level.materials, { boneShard: 3, feather: 1 }, 'so are the materials');
  assert.deepEqual(level.steps.map((step) => [step.level, step.gold]), [[2, 30], [3, 50], [4, 100]], 'each level keeps its own prize, lowest first');
  assert.deepEqual(level.xp, { amount: 300, total: 600 }, 'the points that reached them fill the bar first');
  assert.equal(beats.filter((beat) => beat.type === 'xp').length, 0, 'and are not shown a second time');
});

test('a loss shows what you keep and nothing it did not earn', () => {
  const save = freshSave();
  save.levelsBeaten = 4;
  const payouts = applyFight(save, {
    mode: 'campaign',
    characterId: 'volt',
    won: false,
    levelId: 5,
    gold: 30,
    materials: { slimeGoo: 1 },
    stats: { stocksLost: 3, frames: 2000 },
  });
  const beats = payoutBeats(payouts, everyRoute);
  assert.equal(beats[0]?.type, 'loot');
  const loot = beats[0];
  if (loot?.type === 'loot') {
    assert.equal(loot.gold, 30);
    assert.equal(loot.materials.slimeGoo, 1);
  }
  assert.ok(!beats.some((beat) => beat.type === 'stars' || beat.type === 'unlock'), 'a loss clears nothing');
});

test('a first clear names what it opens, and only modes with a route', () => {
  const withRoutes = clearUnlockBeats(3, everyRoute).map((beat) => (beat.type === 'unlock' ? beat.text : ''));
  assert.ok(withRoutes.some((text) => text.includes('RUMBLE ROAD')), 'Rumble Road opens after level 3');
  assert.ok(withRoutes.some((text) => text.includes('Crate Storm')), 'two wild fights open after level 3');
  const without = clearUnlockBeats(3, noRoutes).map((beat) => (beat.type === 'unlock' ? beat.text : ''));
  assert.ok(!without.some((text) => text.includes('RUMBLE ROAD') || text.includes('Crate Storm')), 'no card, no news');
  const hasRoute = (mode: GameModeId) => mode === 'campaign';
  const nova = clearUnlockBeats(levelWithFighter(), hasRoute);
  assert.ok(nova.some((beat) => beat.type === 'unlock' && beat.picture.kind === 'fighter'), 'a fighter unlock shows the fighter');
});

function levelWithFighter(): number {
  for (let id = 1; id <= 16; id += 1) if (levelById(id).unlocks?.characterId) return id;
  throw new Error('No level unlocks a fighter');
}

test('every icon a results beat draws exists', () => {
  const beats = [...Object.values(SAMPLES).map((payout) => payoutBeat(payout)), ...clearUnlockBeats(3, () => true), ...clearUnlockBeats(10, () => true)];
  const names = beats.flatMap((beat) => {
    if (beat.type === 'trophy') return [beat.iconName];
    if (beat.type === 'unlock' && beat.picture.kind === 'icon') return [beat.picture.name];
    return [];
  });
  assert.ok(names.length > 0);
  for (const name of names) assert.ok(hasIcon(name), `a beat draws the missing icon ${name}`);
});

test('Perfect and New record are each called once, and never the launch record the fight already called', () => {
  const perfect: Beat = { type: 'stars', levelId: 3, kinds: ['clear', 'noKo'], firstClear: true };
  const stars: Beat = { type: 'stars', levelId: 3, kinds: ['clear'], firstClear: true };
  const time = payoutBeat({ kind: 'record', name: 'time', value: 3600 });
  const launch = payoutBeat({ kind: 'record', name: 'launch', value: 412 });
  // A run of beats as the screen lands them, carrying what has been called.
  const calls = (beats: Beat[]): string[] => {
    const said: string[] = [];
    let called = false;
    beats.forEach((beat, index) => {
      const call = beatCall(beat, beats.slice(index + 1), called);
      if (!call) return;
      called = call.recordCalled;
      said.push(call.follow ? `${call.id}+${call.follow}` : call.id);
    });
    return said;
  };
  assert.deepEqual(calls([perfect, time]), ['ann_perfect+ann_new-record']);
  assert.deepEqual(calls([stars, time]), ['ann_new-record']);
  assert.deepEqual(calls([perfect]), ['ann_perfect']);
  assert.deepEqual(calls([time, time]), ['ann_new-record']);
  assert.deepEqual(calls([launch]), []);
  assert.deepEqual(calls([perfect, launch]), ['ann_perfect']);
});

test('the first win over Lava Golem announces Starfall once', () => {
  const save = freshSave();
  save.levelsBeaten = 15;
  const unlocks = () => payoutBeats(applyFight(save, {
    mode: 'campaign', characterId: 'volt', won: true, levelId: 16,
  }), everyRoute).filter((beat) => beat.type === 'unlock');
  assert.deepEqual(unlocks(), [{
    type: 'unlock', title: 'WORLD 2 OPEN!', text: 'Starfall Isles', picture: { kind: 'icon', name: 'star' },
  }]);
  assert.deepEqual(unlocks(), []);
});
