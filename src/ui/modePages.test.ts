import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { LEVELS } from '../data/levels';
import { MODES, WILD_FIGHTS } from '../data/modes';
import { STAGES } from '../data/stages';
import { bossRushLegs, planWild } from '../match/modePlans';
import { isModeUnlocked } from '../progression';
import { HUB_MODES } from './hubModes';
import { modeAccess, modeResultsHeader, stageChoices, wildChoices, type OfflineMode } from './modePages';
import { wildFightName } from './resultBeats';

test('hub and Wild Fight result names come from the mode tables', () => {
  assert.deepEqual(HUB_MODES.map(({ id }) => id).sort(), Object.keys(MODES).sort());
  for (const { id, name, line } of HUB_MODES) {
    assert.equal(name, MODES[id].name.toUpperCase(), id);
    assert.equal(line, MODES[id].description, id);
  }
  for (const fight of WILD_FIGHTS) assert.equal(wildFightName(fight.id), fight.name);
});

test('every campaign clear gives setup and match plans the same stage and Wild Fight access', () => {
  for (let cleared = 0; cleared <= LEVELS.length; cleared++) {
    const save = freshSave();
    save.levelsBeaten = cleared;
    const access = modeAccess(save);
    const request = { access, characterId: 'volt', weaponId: 'rustyPistol', seed: 1 };
    assert.deepEqual(stageChoices(save).map(({ stage }) => stage.id), STAGES.map(({ id }) => id));
    for (const { stage, open, hint } of stageChoices(save)) {
      const level = LEVELS.find(({ unlocks }) => unlocks?.stageId === stage.id)?.id ?? Infinity;
      assert.equal(open, stage.unlockedAtStart || cleared >= level, stage.id);
      assert.equal(hint, open ? '' : `Beat level ${level}.`, stage.id);
      assert.equal(access.unlockedStageIds.includes(stage.id), open);
    }
    const choices = wildChoices(save);
    assert.equal(choices.length, WILD_FIGHTS.length);
    for (const { fight, open, hint } of choices) {
      const plan = () => planWild({ ...request, wildId: fight.id });
      if (open) assert.doesNotThrow(plan);
      else {
        assert.match(hint, /Beat level \d+/);
        assert.throws(plan, /Wild fight is locked/);
      }
    }
    if (isModeUnlocked('bossRush', save)) {
      const bosses = bossRushLegs(request);
      const distinct = [...new Set(bosses.map(({ bossId }) => bossId))];
      assert.deepEqual(distinct, access.bossesBeaten);
    }
  }
});

test('all offline result headers keep the fighter, mode and win or loss', () => {
  const modes = Object.keys(MODES).filter((id): id is OfflineMode => id !== 'campaign' && id !== 'online');
  for (const mode of modes) {
    for (const won of [true, false]) {
      assert.deepEqual(modeResultsHeader(mode, { characterId: 'ace', won }), { characterId: 'ace', mode, won });
    }
  }
});
