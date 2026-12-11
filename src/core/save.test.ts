import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave, keepMost, loadSave, normalizeSave, saveFromJson, writeSave } from './save';
import type { SaveSettings } from '../data/types';

const settings: SaveSettings = {
  muted: true,
  quality: 'high',
  shake: true,
  controlsSeen: true,
  shakeAmount: 0.4,
  flashes: false,
  reducedMotion: true,
  volMusic: 0.2,
  volSfx: 0.5,
  volVoice: 0.3,
  monoAudio: true,
  camera: 'steady',
  haptics: false,
  stick: 'fixed',
  touchScale: 1.2,
  damageNumbers: false,
};

/** A version 1 save shaped like the old defaults(), with real progress filled in. */
function version1Fixture() {
  return {
    version: 1,
    gold: 1234,
    materials: { boneShard: 3, slimeGoo: 1, ghostEssence: 4, feather: 2, energyCore: 6 },
    purchasedCharacters: ['shade', 'titan'],
    craftedWeapons: ['rustyPistol', 'practiceSword', 'laserRifle'],
    ownedSidekicks: ['zapDrone', 'miniDragon'],
    equippedSidekick: 'miniDragon',
    levelsBeaten: 7,
    settings,
  };
}

test('a version 1 save keeps its progress and fills version 2 defaults', () => {
  const fixture = version1Fixture();
  const loaded = normalizeSave(fixture);
  assert.equal(loaded.version, 2);
  assert.equal(loaded.gold, fixture.gold);
  assert.deepEqual(loaded.materials, fixture.materials);
  assert.deepEqual(loaded.purchasedCharacters, fixture.purchasedCharacters);
  assert.deepEqual(loaded.craftedWeapons, fixture.craftedWeapons);
  assert.deepEqual(loaded.ownedSidekicks, fixture.ownedSidekicks);
  assert.equal(loaded.equippedSidekick, fixture.equippedSidekick);
  assert.equal(loaded.levelsBeaten, fixture.levelsBeaten);
  assert.deepEqual(loaded.settings, settings);
  assert.deepEqual(loaded.medals, {});
  assert.deepEqual(loaded.mastery, {});
  assert.deepEqual(loaded.skins, {});
  assert.equal(loaded.title, null);
  assert.deepEqual(loaded.records, {
    road: {},
    endless: {},
    launch: {},
    bossRushBest: 0,
    bossRushFrames: 0,
    bossRushCourse: 0,
    quickFights: 0,
    quickStreak: 0,
    quickBest: 0,
  });
  assert.deepEqual(loaded.wild, []);
  assert.deepEqual(loaded.stats, freshSave().stats);
  assert.deepEqual(loaded.claimed, []);
  assert.equal(loaded.lessonDone, false);
});

test('a version 1 shake switch with no slider amount turns shake off', () => {
  const loaded = normalizeSave({ version: 1, gold: 10, settings: { shake: false } });
  assert.equal(loaded.gold, 10);
  assert.equal(loaded.settings.shakeAmount, 0);
  assert.equal(loaded.settings.shake, false);
  assert.equal(loaded.settings.muted, false);
});

test('garbage in every new field is cleaned and the old progress survives', () => {
  const loaded = normalizeSave({
    version: 99,
    gold: 40,
    materials: { boneShard: 2, slimeGoo: 'x', ghostEssence: -3, feather: 5.8, energyCore: 1, junk: 9 },
    purchasedCharacters: ['shade', 3, 'titan'],
    craftedWeapons: ['practiceSword'],
    ownedSidekicks: ['zapDrone', 2],
    equippedSidekick: 'ghostBuddy',
    levelsBeaten: 4,
    settings,
    medals: {
      '1': { clear: 'yes', noKo: 1, fast: true, bestFrames: -5 },
      '2': { clear: true, noKo: false, fast: false, bestFrames: 12.8 },
      '99': { clear: true },
      nope: true,
      '3': 'bad',
    },
    mastery: { volt: -4, nope: 10, kaze: 'hi', grim: 1.9, ace: 100_000_000 },
    skins: { volt: 'not-a-skin', kaze: 3, grim: 'volt_lime', ace: 'ace_lime', blaze: 'grandChamp', nova: '' },
    title: 'nope',
    records: {
      road: { volt: -2, nope: 10, kaze: 10000 },
      endless: 'x',
      launch: { volt: 12.6 },
      bossRushBest: -1,
      bossRushFrames: 'a',
      extra: 1,
    },
    wild: ['moonJump', 'wild_99', 'moonJump', 4, 'smashHour'],
    stats: { fights: -1, wins: 'a', kos: 3.2, mobKos: 1, bossKos: null, goldEarned: 5, damageDealt: Infinity, ringOutsTop: 2 },
    claimed: ['mastery:volt:2', 'mastery:volt:1', 'row:nope', 'trophy:board', 'mastery:nope:5', 3, 'row:story', 'mastery:volt:2'],
    lessonDone: 'yes',
    extraJunk: 1,
  });

  assert.equal(loaded.version, 2);
  assert.equal(loaded.gold, 40);
  assert.deepEqual(loaded.materials, { boneShard: 2, slimeGoo: 0, ghostEssence: 0, feather: 5, energyCore: 1 });
  assert.deepEqual(loaded.purchasedCharacters, ['shade', 'titan']);
  assert.deepEqual(loaded.craftedWeapons, ['practiceSword', 'rustyPistol']);
  assert.deepEqual(loaded.ownedSidekicks, ['zapDrone']);
  assert.equal(loaded.equippedSidekick, null);
  assert.equal(loaded.levelsBeaten, 4);
  assert.equal(loaded.settings.muted, true);
  assert.equal(loaded.settings.quality, 'high');
  assert.deepEqual(loaded.medals['1'], { clear: false, noKo: false, fast: true, bestFrames: 0 });
  assert.deepEqual(loaded.medals['2'], { clear: true, noKo: false, fast: false, bestFrames: 12 });
  assert.deepEqual(loaded.medals['3'], { clear: false, noKo: false, fast: false, bestFrames: 0 });
  assert.equal(loaded.medals['99'], undefined);
  assert.equal(loaded.medals.nope, undefined);
  assert.deepEqual(loaded.mastery, { volt: 0, grim: 1, ace: 9_999_999 });
  assert.deepEqual(loaded.skins, { ace: 'ace_lime', blaze: 'grandChamp' });
  assert.equal(loaded.title, null);
  assert.deepEqual(loaded.records.road, { volt: 0, kaze: 999 });
  assert.deepEqual(loaded.records.endless, {});
  assert.deepEqual(loaded.records.launch, { volt: 13 });
  assert.equal(loaded.records.bossRushBest, 0);
  assert.equal(loaded.records.bossRushFrames, 0);
  assert.deepEqual(loaded.wild, ['moonJump', 'smashHour']);
  assert.deepEqual(loaded.stats, {
    fights: 0,
    wins: 0,
    kos: 3,
    mobKos: 1,
    bossKos: 0,
    goldEarned: 5,
    damageDealt: 0,
    ringOutsTop: 2,
  });
  assert.deepEqual(loaded.claimed, ['mastery:volt:2', 'trophy:board', 'row:story']);
  assert.equal(loaded.lessonDone, false);
  assert.equal('extraJunk' in loaded, false);
  assert.deepEqual(normalizeSave(loaded), loaded);
});

test('a save that is not an object is replaced, and bad JSON does not throw', () => {
  for (const value of [null, [], 'hi', 4]) {
    const loaded = normalizeSave(value);
    assert.equal(loaded.version, 2);
    assert.equal(loaded.gold, 0);
  }
  assert.equal(saveFromJson('not json').gold, 0);
  assert.equal(saveFromJson('{"gold":8}').gold, 8);
});

test('writing and loading a save keeps it', () => {
  const save = freshSave();
  save.gold = 77;
  save.mastery.volt = 80;
  writeSave(save);
  assert.deepEqual(loadSave(), normalizeSave(save));
});


test('old saves start Quick Battle at zero and an older streak cannot replace a newer loss', () => {
  const old = normalizeSave({ version: 2, records: { launch: { volt: 58 } } });
  assert.deepEqual([old.records.quickFights, old.records.quickStreak, old.records.quickBest], [0, 0, 0]);
  assert.equal(old.records.launch.volt, 58);
  const newer = freshSave();
  newer.records.quickFights = 5;
  newer.records.quickBest = 3;
  const earlier = freshSave();
  earlier.records.quickFights = 4;
  earlier.records.quickStreak = 4;
  earlier.records.quickBest = 4;
  for (const combined of [keepMost(earlier, newer), keepMost(newer, earlier)]) {
    assert.deepEqual([combined.records.quickFights, combined.records.quickStreak, combined.records.quickBest], [5, 0, 4]);
  }
});
