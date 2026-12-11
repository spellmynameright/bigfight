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
  const modes = Object.keys(MODES).filter((id): id is OfflineMode => id !== 'campaign' && id !== 'online' && id !== 'launch');
  for (const mode of modes) {
    for (const won of [true, false]) {
      assert.deepEqual(modeResultsHeader(mode, { characterId: 'ace', won }), { characterId: 'ace', mode, won });
    }
  }
});


test('Big Launch always reports metres and a zero throw is a miss', () => {
  const save = freshSave();
  save.records.launch.volt = 640;
  const result = { records: save.records, payouts: [], oldQuickBest: 0 };
  const missed = modeResultsHeader('launch', { characterId: 'volt', won: true, distanceX10: 0 }, result);
  assert.equal(missed.won, false);
  assert.equal(missed.summary?.score, '0.0 m');
  assert.match(missed.summary?.note ?? '', /The bag did not fly/);
  assert.equal(missed.summary?.best, 'Best throw: 64.0 m');
  const good = modeResultsHeader('launch', { characterId: 'volt', won: true, distanceX10: 325 }, result);
  assert.equal(good.summary?.score, '32.5 m');
  assert.equal(good.summary?.newBest, false);
  const best = modeResultsHeader('launch', { characterId: 'volt', won: true, distanceX10: 640 }, {
    ...result, payouts: [{ kind: 'record', name: 'launch', value: 640 }],
  });
  assert.equal(best.summary?.newBest, true);
});

test('Quick Battle shows both the current streak and saved best', () => {
  const save = freshSave();
  save.records.quickStreak = 2;
  save.records.quickBest = 3;
  const header = modeResultsHeader('quick', { characterId: 'volt', won: true }, {
    records: save.records, payouts: [], oldQuickBest: 3,
  });
  assert.equal(header.summary?.score, '2 wins in a row');
  assert.equal(header.summary?.best, 'Best: 3 wins in a row');
  assert.equal(header.summary?.newBest, false);
});
