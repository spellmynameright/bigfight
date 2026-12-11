import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { hasNameplate, isSkinUnlocked, isTitleUnlocked, masteryGrant, masteryLevel, masteryProgress, masteryXpGain } from './mastery';

test('mastery levels follow the ten thresholds', () => {
  assert.equal(masteryLevel(0), 1);
  assert.equal(masteryLevel(59), 1);
  assert.equal(masteryLevel(60), 2);
  assert.equal(masteryLevel(149), 2);
  assert.equal(masteryLevel(150), 3);
  assert.equal(masteryLevel(1899), 9);
  assert.equal(masteryLevel(1900), 10);
  assert.equal(masteryLevel(99999), 10);
  const atStart = masteryProgress(0);
  assert.deepEqual(atStart, { level: 1, earned: 0, need: 60, next: 60 });
  const atTwo = masteryProgress(60);
  assert.equal(atTwo.level, 2);
  assert.equal(atTwo.earned, 0);
  assert.equal(atTwo.need, 90);
  assert.equal(atTwo.next, 150);
  const atTop = masteryProgress(1900);
  assert.equal(atTop.level, 10);
  assert.equal(atTop.need, null);
  assert.equal(atTop.next, null);
});

test('fight experience follows the caps', () => {
  assert.equal(masteryXpGain(false, undefined, 0), 20);
  assert.equal(masteryXpGain(true, undefined, 0), 30);
  assert.equal(masteryXpGain(true, { mobKos: 40, kos: -2 }, 5), 90);
  assert.equal(masteryXpGain(false, { mobKos: 2, kos: 1 }, 1), 34);
});

test('the reward table pays gold, colours, titles, materials and a name plate', () => {
  assert.equal(masteryGrant('volt', 2).gold, 50);
  assert.equal(masteryGrant('volt', 3).skinId, 'volt_lime');
  assert.equal(masteryGrant('volt', 4).gold, 100);
  assert.equal(masteryGrant('volt', 5).titleId, 'title_volt_5');
  assert.equal(masteryGrant('volt', 6).skinId, 'volt_pink');
  assert.equal(masteryGrant('volt', 7).gold, 200);
  assert.deepEqual(masteryGrant('volt', 8).materials, {
    boneShard: 2,
    slimeGoo: 2,
    ghostEssence: 2,
    feather: 2,
    energyCore: 2,
  });
  assert.equal(masteryGrant('volt', 9).skinId, 'volt_leaf');
  assert.equal(masteryGrant('volt', 10).titleId, 'title_volt_10');
  assert.equal(masteryGrant('volt', 10).nameplate, true);

  const save = freshSave();
  save.mastery.volt = 150;
  assert.equal(isSkinUnlocked(save, 'volt', 'volt_lime'), true);
  assert.equal(isSkinUnlocked(save, 'volt', 'volt_pink'), false);
  assert.equal(isSkinUnlocked(save, 'kaze', 'volt_lime'), false);
  assert.equal(isTitleUnlocked(save, 'title_volt_5'), false);
  save.mastery.volt = 450;
  assert.equal(isTitleUnlocked(save, 'title_volt_5'), true);
  assert.equal(isTitleUnlocked(save, 'title_row_story'), false);
  save.claimed.push('row:story');
  assert.equal(isTitleUnlocked(save, 'title_row_story'), true);
  assert.equal(hasNameplate(save, 'volt'), false);
  save.claimed.push('mastery:volt:10');
  assert.equal(hasNameplate(save, 'volt'), true);
  assert.equal(isSkinUnlocked(save, 'volt', 'grandChamp'), false);
  save.claimed.push('trophy:board');
  assert.equal(isSkinUnlocked(save, 'volt', 'grandChamp'), true);
});
