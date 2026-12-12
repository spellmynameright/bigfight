import assert from 'node:assert/strict';
import test from 'node:test';
import { WaveSpawner } from '../ai/WaveSpawner';
import { exportSave, importSave } from '../core/backup';
import { adoptStoredSave, freshSave, normalizeSave } from '../core/save';
import { ENEMIES } from '../data/enemies';
import { LEVELS, levelById } from '../data/levels';
import { TROPHIES } from '../data/trophies';
import { bossRushLegs } from '../match/modePlans';
import { isCampaignLevelOpen } from '../progression';
import { modeAccess } from '../ui/modePages';
import { applyFight } from './apply';
import { bossesForFullRush, parFramesForLevel, starTotals } from './medals';
import { claimBoard, claimRow } from './trophies';

test('Starfall spans three islands with distinct mixed waves, short boss warmups and stage prizes', () => {
  const islands = ['kiteport', 'clockgarden', 'moonspire'];
  const bosses = ['galeCrab', 'bellBloom', 'orbitOwl'];
  assert.equal(LEVELS.length, 25);
  const mixes = new Set<string>();
  for (const [index, level] of LEVELS.slice(16).entries()) {
    const island = Math.floor(index / 3);
    assert.equal(level.id, index + 17);
    assert.equal(level.stageId, islands[island]);
    assert.equal(level.unlocks?.stageId, index % 3 === 0 ? islands[island] : undefined);
    assert.equal(level.bossId, index % 3 === 2 ? bosses[island] : undefined);
    assert.equal(level.waves.length, level.bossId ? 1 : 3);
    assert.ok(level.goldReward > 0);
    for (const { enemies, delay } of level.waves) {
      assert.ok(delay >= 1.2 && delay <= 2);
      assert.ok(enemies.length >= 2);
      let peak = 0;
      for (const { enemyId, count } of enemies) {
        const enemy = ENEMIES.find(({ id }) => id === enemyId);
        assert.ok(enemy && Number.isInteger(count) && count > 0, enemyId);
        peak += count * (enemy.splitsInto ?? 1);
      }
      assert.ok(peak <= 7, level.name);
      const mix = enemies.map(({ enemyId, count }) => enemyId + count).sort().join(',');
      assert.ok(!mixes.has(mix), mix);
      mixes.add(mix);
    }
  }
});

test('old saves stop at World 1, even with a bad count, and keep earned prizes and rush records', () => {
  for (const version of [1, 2]) {
    for (const levelsBeaten of [16, 17, 25, 999]) {
      const save = normalizeSave({ version, levelsBeaten, medals: { 16: { clear: true }, 25: { clear: true } },
        records: { bossRushFrames: 2300, bossRushCourse: 5 }, claimed: ['row:story', 'trophy:board'],
        title: 'title_row_story', skins: { volt: 'grandChamp' } });
      assert.equal(save.levelsBeaten, 16);
      assert.equal(save.medals[16]?.clear, true);
      assert.equal(save.medals[25], undefined);
      assert.equal(save.title, 'title_row_story');
      assert.equal(save.skins.volt, 'grandChamp');
      for (const id of ['story_end', 'score_rush']) assert.ok(TROPHIES.find((tile) => tile.id === id)?.done(save));
      assert.equal(save.records.bossRushCourse, 5);
      assert.deepEqual(claimBoard(save), []);
    }
  }
  for (const old of [{ version: 1 }, { version: 2 }, freshSave()]) {
    assert.equal(normalizeSave({ ...old, levelsBeaten: 16 }).levelsBeaten, 16);
    for (const levelsBeaten of [16.5, 25.9, 999]) {
      const damaged = normalizeSave({ ...old, levelsBeaten, medals: { 15: { clear: true }, 17: { clear: true } } });
      assert.equal(damaged.levelsBeaten, 15);
      assert.equal(isCampaignLevelOpen(17, damaged), false);
      assert.equal(damaged.medals[17], undefined);
      assert.equal(normalizeSave({ ...old, levelsBeaten }).levelsBeaten, 0);
    }
  }
  assert.equal(normalizeSave({ ...freshSave(), levelsBeaten: 999, medals: {
    16: { clear: true }, 17: { clear: true }, 18: { clear: true }, 20: { clear: true },
  } }).levelsBeaten, 18);
  const original = freshSave();
  original.claimed = ['story', 'fighters', 'gear', 'road', 'score', 'wild'].map((id) => 'row:' + id);
  assert.equal(claimBoard(original).length, 1);
});

test('every Starfall win survives backup, pays once and never skips a level', () => {
  const save = normalizeSave({ version: 2, levelsBeaten: 16 });
  assert.equal(isCampaignLevelOpen(17, { ...save, levelsBeaten: 15 }), false);
  const fight = (levelId: number, won = true) => applyFight(save, {
    mode: 'campaign', characterId: 'volt', levelId, won, gold: 3,
    stats: { frames: parFramesForLevel(levelById(levelId)) - 1, stocksLost: 0 },
  });
  for (let id = 17; id <= 25; id++) {
    assert.equal(isCampaignLevelOpen(id, save), true);
    assert.equal(isCampaignLevelOpen(id + 1, save), false);
    if (id < 25) fight(id + 1);
    const before = save.gold;
    fight(id, false);
    assert.ok(save.gold >= before + 3);
    assert.equal(save.levelsBeaten, id - 1);
    assert.equal(save.medals[id], undefined);
    const paid = fight(id);
    assert.equal(save.levelsBeaten, id);
    assert.equal(paid.filter((item) => item.kind === 'clear').length, 1);
    assert.equal(paid.filter((item) => item.kind === 'trophy' && item.id === 'isles_' + id).length,
      levelById(id).bossId || levelById(id).unlocks ? 1 : 0);
    assert.deepEqual(starTotals(save), { earned: (id - 16) * 3, possible: 75 });
    assert.ok(!fight(id).some((item) => ['clear', 'trophy', 'stars'].includes(item.kind)));
    assert.deepEqual(importSave(exportSave(save)), save);
  }
  assert.equal(isCampaignLevelOpen(26, save), false);
  assert.equal(claimRow(save, 'isles').length, 1);
  assert.deepEqual(claimRow(save, 'isles'), []);
  save.title = 'title_row_isles';
  assert.deepEqual(importSave(exportSave(save)), save);
  assert.equal(adoptStoredSave(save, JSON.stringify({ version: 2, levelsBeaten: 16, coopReceipts: [] })), 'merged');
  assert.equal(save.levelsBeaten, 25);
  assert.equal(save.medals['25']?.clear, true);
  assert.equal(adoptStoredSave(save, JSON.stringify({ ...freshSave(), coopReceipts: [] })), 'adopted');
  assert.equal(save.levelsBeaten, 0);
});

test('each new boss extends the rush, with one stronger rematch and a separate course time', () => {
  const save = normalizeSave({ version: 2, levelsBeaten: 16, records: { bossRushFrames: 1000, bossRushCourse: 5 } });
  for (let cleared = 16; cleared <= 25; cleared++) {
    save.levelsBeaten = cleared;
    const access = modeAccess(save);
    const legs = bossRushLegs({ access, characterId: 'volt', weaponId: 'rustyPistol', seed: 1 });
    const count = 5 + Math.floor((cleared - 16) / 3);
    assert.equal(legs.length, count);
    assert.equal(bossesForFullRush(cleared), count);
    assert.deepEqual(legs.map(({ bossId }) => bossId), [...access.bossesBeaten, access.bossesBeaten[access.bossesBeaten.length - 1]]);
    const run = (bosses: number, frames: number) => applyFight(save, {
      mode: 'bossRush', characterId: 'volt', won: true, bosses, stats: { frames },
    });
    const previous = save.records.bossRushFrames;
    run(count - 1, 100);
    assert.equal(save.records.bossRushFrames, previous);
    run(count, count * 200);
    assert.equal(save.records.bossRushCourse, count);
    assert.equal(save.records.bossRushFrames, count * 200);
  }
});

test('every scripted wave really spawns in order and hands off once', () => {
  for (const level of LEVELS.slice(16)) {
    const actual: string[] = [];
    const spawner = new WaveSpawner(level, [{ x: 0, y: 0 }], (id) => actual.push(id));
    let clears = 0;
    spawner.onAllWavesCleared = () => { clears++; };
    // With no live mobs left after each spawn, each delay must expire within par.
    for (let step = 0; step < parFramesForLevel(level); step++) spawner.update(1 / 60);
    assert.equal(clears, 1, level.name);
    assert.deepEqual(actual, level.waves.flatMap((wave) =>
      wave.enemies.flatMap(({ enemyId, count }) => Array<string>(count).fill(enemyId))), level.name);
  }
});
