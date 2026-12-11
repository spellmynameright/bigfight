import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { MODES, WILD_FIGHTS as WILD_TABLE } from '../data/modes';
import { LEVELS } from '../data/levels';
import { createMatchState, fightStats } from '../match/MatchState';
import { wildUnlockLevel } from '../match/modePlans';
import { fightOutcome, runOutcome, type FightOutcome } from '../match/outcome';
import type { PlayerSetup } from '../match/MatchConfig';
import { isModeUnlocked, isWildFightOpen } from '../progression';
import { applyFight } from './apply';
import { parFramesForLevel } from './medals';
import { reportFromOutcome } from './report';
import { WILD_FIGHT_IDS } from './types';

/**
 * These tests run what a fight really hands over (the match state's own
 * counts, through the fight's own outcome functions) into the real payout.
 * Nothing here is a hand-written report.
 */

const me: PlayerSetup = { slot: 0, characterId: 'volt', weaponId: 'practiceSword', sidekickId: null, teamId: 1, nickname: 'P1' };

function levelEnd(won: boolean, levelId: number, counts: { stocksLost?: number; frames?: number; mobKos?: number; waves?: number; boss?: boolean }) {
  const state = createMatchState(1, 3);
  const slot = state.slots[0]!;
  slot.stocksLost = counts.stocksLost ?? 0;
  slot.mobKos = counts.mobKos ?? 0;
  state.fightFrames = counts.frames ?? 0;
  state.wavesCleared = counts.waves ?? 0;
  state.bossDefeated = counts.boss ?? false;
  return { won, goldEarned: 25, materialsEarned: { boneShard: 2 }, levelId, stats: fightStats(state) };
}

function versusEnd(placements: number[], kos: number) {
  const state = createMatchState(2, 2);
  state.fightFrames = 1800;
  state.slots[0]!.kos = kos;
  state.slots[0]!.damageDealt = 140;
  return { placements, kosBySlot: [kos, 0], goldBySlot: [65, 40], stats: fightStats(state) };
}

function bank(save: ReturnType<typeof freshSave>, outcome: FightOutcome) {
  return applyFight(save, reportFromOutcome(outcome));
}

test('a campaign fight earns the stars its own counts show', () => {
  const level = LEVELS[0]!;
  const par = parFramesForLevel(level);

  const clean = freshSave();
  const payouts = bank(clean, fightOutcome('campaign', me, levelEnd(true, level.id, { frames: par - 1, mobKos: 6 })));
  assert.deepEqual(clean.medals[String(level.id)], { clear: true, noKo: true, fast: true, bestFrames: par - 1 });
  assert.equal(clean.levelsBeaten, 1);
  assert.equal(clean.gold >= 25, true);
  assert.equal(clean.materials.boneShard, 2);
  assert.equal(clean.stats.mobKos, 6);
  assert.equal(payouts.some((payout) => payout.kind === 'stars' && payout.kinds.length === 3), true);

  const rough = freshSave();
  bank(rough, fightOutcome('campaign', me, levelEnd(true, level.id, { frames: par + 500, stocksLost: 1 })));
  assert.deepEqual(rough.medals[String(level.id)], { clear: true, noKo: false, fast: false, bestFrames: par + 500 });

  const lost = freshSave();
  bank(lost, fightOutcome('campaign', me, levelEnd(false, level.id, { frames: 900, stocksLost: 3 })));
  assert.equal(lost.levelsBeaten, 0);
  assert.equal(lost.gold, 25);
  assert.deepEqual(lost.medals, {});
});

test('both sides list the same twelve wild fights and open each at the same level', () => {
  assert.deepEqual(WILD_TABLE.map((fight) => fight.id), [...WILD_FIGHT_IDS]);
  for (const fight of WILD_TABLE) {
    const level = wildUnlockLevel(fight);
    assert.equal(level, fight.opensAfter, `${fight.id}: the table is the whole gate`);
    const win = (): FightOutcome => ({ ...fightOutcome('wild', me, versusEnd([0, 1], 2)), wildId: fight.id });

    if (level > 0) {
      const early = freshSave();
      early.levelsBeaten = level - 1;
      assert.equal(isWildFightOpen(fight.id, early), false, fight.id);
      bank(early, win());
      assert.deepEqual(early.wild, [], fight.id);
    }
    const open = freshSave();
    open.levelsBeaten = level;
    assert.equal(isWildFightOpen(fight.id, open), true, fight.id);
    const payouts = bank(open, win());
    assert.deepEqual(open.wild, [fight.id]);
    assert.equal(payouts.some((payout) => payout.kind === 'wild' && payout.wildId === fight.id), true);
  }
});

test('every mode a fight can name is a mode the save banks, and opens when the mode table says', () => {
  for (const mode of Object.keys(MODES) as (keyof typeof MODES)[]) {
    const save = freshSave();
    bank(save, fightOutcome(mode, me, versusEnd([1, 0], 0)));
    assert.equal(save.stats.fights, 1, mode);
    const gate = MODES[mode].opensAfter;
    save.levelsBeaten = gate;
    assert.equal(isModeUnlocked(mode, save), true, mode);
    if (gate > 0) {
      save.levelsBeaten = gate - 1;
      assert.equal(isModeUnlocked(mode, save), false, mode);
    }
  }
});

test('an endless run records the wave it ended on', () => {
  const save = freshSave();
  save.levelsBeaten = 2;
  const payouts = bank(save, fightOutcome('endless', me, levelEnd(false, 0, { waves: 14, mobKos: 60, frames: 20_000 })));
  assert.equal(save.records.endless.volt, 15);
  assert.equal(payouts.some((payout) => payout.kind === 'record' && payout.name === 'endless' && payout.value === 15), true);
  assert.equal(save.levelsBeaten, 2);
});

test('a road run records its finishing skill and a boss rush its bosses and whole clock', () => {
  const save = freshSave();
  save.levelsBeaten = 8;
  const legs: [FightOutcome, ...FightOutcome[]] = [
    fightOutcome('road', me, versusEnd([0, 1], 2)),
    fightOutcome('road', me, versusEnd([1, 0], 0)),
    fightOutcome('road', me, versusEnd([0, 1], 2)),
  ];
  bank(save, { ...runOutcome(legs, true), skillX10: 55 });
  assert.equal(save.records.road.volt, 55);
  assert.equal(save.stats.kos, 4);
  assert.equal(save.gold >= 65 * 3, true);

  const rush: [FightOutcome, ...FightOutcome[]] = [
    fightOutcome('bossRush', me, levelEnd(true, 0, { frames: 2400, boss: true })),
    fightOutcome('bossRush', me, levelEnd(true, 0, { frames: 2600, boss: true })),
  ];
  bank(save, { ...runOutcome(rush, true), bossesBeaten: 2, runFrames: 5000 });
  assert.deepEqual(
    [save.records.bossRushBest, save.records.bossRushFrames, save.records.bossRushCourse, save.stats.bossKos],
    [2, 5000, 2, 2],
  );
});
