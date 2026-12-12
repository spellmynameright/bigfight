import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { ROW_CLAIM_GOLD, TROPHIES, TROPHY_ROWS } from '../data/trophies';
import type { SaveData } from '../data/types';
import { WEAPONS } from '../data/weapons';
import { TITLES } from '../data/skins';
import { claimBoard, claimRow } from './trophies';
import { TROPHY_ROW_IDS, WILD_FIGHT_IDS } from './types';

const NON_STARTERS = WEAPONS.filter((weapon) => !weapon.starter).map((weapon) => weapon.id);

test('the board is 42 tiles, six to a row, all still to do on a new save', () => {
  assert.equal(TROPHIES.length, 42);
  assert.equal(TROPHY_ROWS.length, 7);
  for (const rowId of TROPHY_ROW_IDS) {
    assert.equal(TROPHIES.filter((tile) => tile.rowId === rowId).length, 6);
  }
  const fresh = freshSave();
  for (const tile of TROPHIES) {
    assert.equal(tile.done(fresh), false, tile.id);
    assert.ok(tile.source.length > 0, tile.id);
  }
});

test('each tile can be earned from a save fact, and the step before does not earn it', () => {
  for (const tile of TROPHIES) {
    const earned = freshSave();
    reach(tile.id, earned);
    assert.equal(tile.done(earned), true, tile.id);
    const missed = freshSave();
    miss(tile.id, missed);
    assert.equal(tile.done(missed), false, tile.id);
  }
});

test('tile names and how-to lines stay short', () => {
  const names = new Set<string>();
  for (const tile of TROPHIES) {
    plainWords(tile.name, 8, 18);
    plainWords(tile.howTo, 8, 48);
    assert.equal(names.has(tile.name), false, tile.name);
    names.add(tile.name);
  }
  for (const row of TROPHY_ROWS) plainWords(row.titleName, 8, 18);
  for (const title of TITLES) {
    assert.equal(names.has(title.name), false, title.name);
  }
});

test('spending gold does not un-earn the gold tile', () => {
  const save = freshSave();
  save.stats.goldEarned = 500;
  save.gold = 0;
  const tile = TROPHIES.find((entry) => entry.id === 'gear_gold');
  assert.ok(tile);
  assert.equal(tile.done(save), true);
});

test('a row pays once, and the board pays only after every row is claimed', () => {
  const save = storyDone();
  assert.equal(claimRow(save, 'nope').length, 0);
  assert.equal(claimRow(freshSave(), 'story').length, 0);

  const paid = claimRow(save, 'story');
  assert.equal(paid.length, 1);
  assert.deepEqual(paid[0], { kind: 'rowReward', rowId: 'story', gold: ROW_CLAIM_GOLD, titleId: 'title_row_story' });
  assert.equal(save.gold, 75);
  assert.equal(save.stats.goldEarned, 75);
  assert.equal(save.claimed.includes('row:story'), true);
  assert.equal(claimRow(save, 'story').length, 0);
  assert.equal(save.gold, 75);

  const five = freshSave();
  for (const rowId of TROPHY_ROW_IDS.slice(0, 5)) five.claimed.push(`row:${rowId}`);
  assert.equal(claimBoard(five).length, 0);
  assert.equal(five.claimed.includes('trophy:board'), false);

  const board = freshSave();
  for (const rowId of TROPHY_ROW_IDS) board.claimed.push(`row:${rowId}`);
  const reward = claimBoard(board);
  assert.deepEqual(reward, [{ kind: 'board', skinId: 'grandChamp' }]);
  assert.equal(claimBoard(board).length, 0);
  assert.equal(board.claimed.filter((id) => id === 'trophy:board').length, 1);
});

test('a full gold purse still claims the row', () => {
  const save = storyDone();
  save.gold = 9_999_999;
  const paid = claimRow(save, 'story');
  assert.equal(paid[0]?.kind, 'rowReward');
  if (paid[0]?.kind === 'rowReward') assert.equal(paid[0].gold, 0);
  assert.equal(save.gold, 9_999_999);
  assert.equal(save.claimed.includes('row:story'), true);
});

function storyDone(): SaveData {
  const save = freshSave();
  save.levelsBeaten = 16;
  save.medals['1'] = { clear: true, noKo: true, fast: true, bestFrames: 100 };
  return save;
}

function reach(id: string, save: SaveData): void {
  if (id.startsWith('isles_')) {
    save.levelsBeaten = Number(id.slice(6));
    return;
  }
  const ids = CHARACTERS.map((character) => character.id);
  switch (id) {
    case 'story_1':
      save.levelsBeaten = 1;
      return;
    case 'story_3':
      save.levelsBeaten = 3;
      return;
    case 'story_8':
      save.levelsBeaten = 8;
      return;
    case 'story_end':
      save.levelsBeaten = 16;
      return;
    case 'story_nofall':
      save.medals['1'] = { clear: true, noKo: true, fast: false, bestFrames: 0 };
      return;
    case 'story_ontime':
      save.medals['1'] = { clear: true, noKo: false, fast: true, bestFrames: 0 };
      return;
    case 'fight_3':
      giveXp(save, ids.slice(0, 3), 20);
      return;
    case 'fight_colour':
      save.mastery.volt = 150;
      return;
    case 'fight_title':
      save.mastery.volt = 450;
      return;
    case 'fight_top':
      save.mastery.volt = 1900;
      return;
    case 'fight_all':
      giveXp(save, ids, 20);
      return;
    case 'fight_shop':
      save.purchasedCharacters = ['shade', 'titan'];
      return;
    case 'gear_1':
      save.craftedWeapons.push(NON_STARTERS[0]!);
      return;
    case 'gear_5':
      save.craftedWeapons.push(...NON_STARTERS.slice(0, 5));
      return;
    case 'gear_all':
      save.craftedWeapons.push(...NON_STARTERS);
      return;
    case 'gear_buddy':
      save.ownedSidekicks = [SIDEKICKS[0]!.id];
      return;
    case 'gear_buddies':
      save.ownedSidekicks = SIDEKICKS.map((sidekick) => sidekick.id);
      return;
    case 'gear_gold':
      save.stats.goldEarned = 500;
      return;
    case 'road_clear':
      save.records.road.volt = 1;
      return;
    case 'road_5':
      save.records.road.volt = 50;
      return;
    case 'road_7':
      save.records.road.volt = 70;
      return;
    case 'road_3':
      save.records.road.volt = 1;
      save.records.road.kaze = 1;
      save.records.road.grim = 1;
      return;
    case 'road_wins':
      save.stats.wins = 10;
      return;
    case 'road_kos':
      save.stats.kos = 20;
      return;
    case 'score_wave5':
      save.records.endless.volt = 5;
      return;
    case 'score_wave15':
      save.records.endless.volt = 15;
      return;
    case 'score_boss':
      save.records.bossRushBest = 1;
      return;
    case 'score_rush':
      save.records.bossRushFrames = 1;
      return;
    case 'score_launch_1':
      save.records.launch.volt = 250;
      return;
    case 'score_launch_2':
      save.records.launch.volt = 600;
      return;
    case 'wild_1':
      save.wild = WILD_FIGHT_IDS.slice(0, 1);
      return;
    case 'wild_3':
      save.wild = WILD_FIGHT_IDS.slice(0, 3);
      return;
    case 'wild_6':
      save.wild = WILD_FIGHT_IDS.slice(0, 6);
      return;
    case 'wild_9':
      save.wild = WILD_FIGHT_IDS.slice(0, 9);
      return;
    case 'wild_all':
      save.wild = [...WILD_FIGHT_IDS];
      return;
    case 'wild_last':
      save.wild = ['freezeTag'];
      return;
    default:
      throw new Error(`no reach save for ${id}`);
  }
}

function miss(id: string, save: SaveData): void {
  if (id.startsWith('isles_')) {
    save.levelsBeaten = Number(id.slice(6)) - 1;
    return;
  }
  const ids = CHARACTERS.map((character) => character.id);
  switch (id) {
    case 'story_1':
      return;
    case 'story_3':
      save.levelsBeaten = 2;
      return;
    case 'story_8':
      save.levelsBeaten = 7;
      return;
    case 'story_end':
      save.levelsBeaten = 15;
      return;
    case 'story_nofall':
      save.medals['1'] = { clear: true, noKo: false, fast: true, bestFrames: 0 };
      return;
    case 'story_ontime':
      save.medals['1'] = { clear: true, noKo: true, fast: false, bestFrames: 0 };
      return;
    case 'fight_3':
      giveXp(save, ids.slice(0, 2), 20);
      return;
    case 'fight_colour':
      save.mastery.volt = 149;
      return;
    case 'fight_title':
      save.mastery.volt = 449;
      return;
    case 'fight_top':
      save.mastery.volt = 1899;
      return;
    case 'fight_all':
      giveXp(save, ids.slice(0, ids.length - 1), 20);
      return;
    case 'fight_shop':
      save.purchasedCharacters = ['shade'];
      return;
    case 'gear_1':
      return;
    case 'gear_5':
      save.craftedWeapons.push(...NON_STARTERS.slice(0, 4));
      return;
    case 'gear_all':
      save.craftedWeapons.push(...NON_STARTERS.slice(0, NON_STARTERS.length - 1));
      return;
    case 'gear_buddy':
      return;
    case 'gear_buddies':
      save.ownedSidekicks = SIDEKICKS.slice(0, 2).map((sidekick) => sidekick.id);
      return;
    case 'gear_gold':
      save.stats.goldEarned = 499;
      return;
    case 'road_clear':
      save.records.road.volt = 0;
      return;
    case 'road_5':
      save.records.road.volt = 49;
      return;
    case 'road_7':
      save.records.road.volt = 69;
      return;
    case 'road_3':
      save.records.road.volt = 1;
      save.records.road.kaze = 1;
      return;
    case 'road_wins':
      save.stats.wins = 9;
      return;
    case 'road_kos':
      save.stats.kos = 19;
      return;
    case 'score_wave5':
      save.records.endless.volt = 4;
      return;
    case 'score_wave15':
      save.records.endless.volt = 14;
      return;
    case 'score_boss':
      return;
    case 'score_rush':
      return;
    case 'score_launch_1':
      save.records.launch.volt = 249;
      return;
    case 'score_launch_2':
      save.records.launch.volt = 599;
      return;
    case 'wild_1':
      return;
    case 'wild_3':
      save.wild = WILD_FIGHT_IDS.slice(0, 2);
      return;
    case 'wild_6':
      save.wild = WILD_FIGHT_IDS.slice(0, 5);
      return;
    case 'wild_9':
      save.wild = WILD_FIGHT_IDS.slice(0, 8);
      return;
    case 'wild_all':
      save.wild = WILD_FIGHT_IDS.slice(0, 11);
      return;
    case 'wild_last':
      save.wild = ['moonWaves'];
      return;
    default:
      throw new Error(`no miss save for ${id}`);
  }
}

function giveXp(save: SaveData, ids: string[], xp: number): void {
  for (const id of ids) save.mastery[id] = xp;
}

function plainWords(text: string, maxWord: number, maxLen: number): void {
  assert.equal(text.includes('\u2014'), false, text);
  assert.ok(text.length <= maxLen, text);
  for (const word of text.split(/\s+/)) {
    const bare = word.replace(/[^A-Za-z0-9]/g, '');
    assert.ok(bare.length > 0 && bare.length <= maxWord, `${text} / ${word}`);
  }
}
