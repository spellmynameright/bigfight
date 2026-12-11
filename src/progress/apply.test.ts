import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import type { SaveData } from '../data/types';
import { versusGoldFor } from '../match/rules';
import { applyFight } from './apply';
import type { FightReport, GameModeId, Payout } from './types';

const MODES: readonly GameModeId[] = [
  'campaign',
  'quick',
  'road',
  'endless',
  'bossRush',
  'launch',
  'wild',
  'online',
];

function masteryGold(payouts: Payout[]): number {
  return payouts.reduce((sum, payout) => (payout.kind === 'mastery' ? sum + (payout.gold ?? 0) : sum), 0);
}

function fightGold(payouts: Payout[]): number {
  return payouts.reduce((sum, payout) => (payout.kind === 'gold' ? sum + payout.amount : sum), 0);
}

test('a reward and a new star pay once, and the next fight still banks its gold', () => {
  const save = freshSave();
  save.mastery.volt = 40;
  const first = applyFight(save, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 1,
    gold: 12,
    stats: { stocksLost: 0, frames: 60 },
  });
  assert.equal(save.mastery.volt, 100);
  assert.equal(masteryGold(first), 50);
  assert.equal(fightGold(first), 12);
  assert.equal(first.some((payout) => payout.kind === 'stars'), true);
  assert.equal(first.some((payout) => payout.kind === 'mastery'), true);
  assert.deepEqual(
    first.filter((payout) => payout.kind === 'mastery').map((payout) => payout.level),
    [2],
  );

  const second = applyFight(save, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 1,
    gold: 8,
    stats: { stocksLost: 1, frames: 999_999 },
  });
  assert.equal(save.mastery.volt, 130);
  assert.equal(masteryGold(second), 0);
  assert.equal(second.some((payout) => payout.kind === 'mastery'), false);
  assert.equal(second.some((payout) => payout.kind === 'stars'), false);
  assert.equal(fightGold(second), 8);
  assert.equal(masteryGold(first) + masteryGold(second), 50);
  assert.equal(save.gold, 12 + 50 + 8);
  assert.deepEqual(save.claimed, ['mastery:volt:2']);
});

test('one fight that jumps level 1 to level 4 pays 2, 3 and 4', () => {
  const save = freshSave();
  save.mastery.volt = 22;
  const payouts = applyFight(save, {
    mode: 'quick',
    characterId: 'volt',
    won: true,
    stats: { mobKos: 30, kos: 99 },
  });
  assert.equal(save.mastery.volt, 280);
  assert.deepEqual(
    payouts.filter((payout) => payout.kind === 'mastery').map((payout) => payout.level),
    [2, 3, 4],
  );
  assert.equal(masteryGold(payouts), 150);
  const colour = payouts.find((payout) => payout.kind === 'mastery' && payout.level === 3);
  assert.ok(colour && colour.kind === 'mastery');
  assert.equal(colour.skinId, 'volt_lime');
});

test('campaign and online fight gold matches the old bank', () => {
  const clearOnly = freshSave();
  const clearPayouts = applyFight(clearOnly, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 1,
    gold: 25,
    materials: { boneShard: 4 },
    stats: { stocksLost: 1, frames: 999_999 },
  });
  assert.equal(fightGold(clearPayouts), 25);
  assert.equal(clearOnly.gold, 25);
  assert.equal(clearOnly.materials.boneShard, 4);
  assert.equal(clearOnly.mastery.volt, 40);
  assert.equal(masteryGold(clearPayouts), 0);
  const materials = clearPayouts.find((payout) => payout.kind === 'materials');
  assert.ok(materials && materials.kind === 'materials');
  assert.deepEqual(materials.materials, { boneShard: 4 });

  const replay = freshSave();
  replay.levelsBeaten = 4;
  applyFight(replay, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 2,
    gold: 10,
    stats: { stocksLost: 1, frames: 999_999 },
  });
  assert.equal(replay.levelsBeaten, 4);
  assert.equal(replay.gold, 10);

  const skipped = freshSave();
  skipped.levelsBeaten = 2;
  const skipPayouts = applyFight(skipped, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 5,
    gold: 7,
    stats: { stocksLost: 1, frames: 999_999 },
  });
  // Level 5 cannot be fought with only two levels beaten: the gold is banked, nothing is cleared.
  assert.equal(skipped.levelsBeaten, 2);
  assert.equal(skipped.gold, 7);
  assert.equal(skipPayouts.some((payout) => payout.kind === 'clear' || payout.kind === 'stars'), false);

  const onlineWin = freshSave();
  const winGold = versusGoldFor(0, 0);
  const winPayouts = applyFight(onlineWin, {
    mode: 'online',
    characterId: 'volt',
    won: true,
    gold: winGold,
    stats: { kos: 0 },
  });
  assert.equal(winGold, 55);
  assert.equal(fightGold(winPayouts), 55);
  assert.equal(onlineWin.gold, 55);
  assert.equal(masteryGold(winPayouts), 0);

  const onlineKos = freshSave();
  const kosGold = versusGoldFor(0, 30);
  const kosPayouts = applyFight(onlineKos, {
    mode: 'online',
    characterId: 'volt',
    won: true,
    gold: kosGold,
    stats: { kos: 30 },
  });
  assert.equal(kosGold, 355);
  assert.equal(fightGold(kosPayouts), 355);
  assert.equal(masteryGold(kosPayouts), 50);
  assert.equal(onlineKos.gold, 405);

  const onlineLoss = freshSave();
  const lossGold = versusGoldFor(3, 1);
  applyFight(onlineLoss, {
    mode: 'online',
    characterId: 'volt',
    won: false,
    gold: lossGold,
    stats: { kos: 1 },
  });
  assert.equal(lossGold, 35);
  assert.equal(onlineLoss.gold, 35);
  assert.equal(onlineLoss.mastery.volt, 22);
});

test('payouts stay in display order', () => {
  const save = freshSave();
  const payouts = applyFight(save, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 1,
    gold: 10,
    materials: { feather: 2 },
    stats: { stocksLost: 1, frames: 120 },
  });
  assert.deepEqual(
    payouts.map((payout) => payout.kind),
    ['gold', 'materials', 'clear', 'stars', 'record', 'xp', 'trophy', 'trophy'],
  );
  const time = payouts.find((payout) => payout.kind === 'record');
  assert.ok(time && time.kind === 'record');
  assert.equal(time.name, 'time');
  assert.equal(time.value, 120);
  assert.equal(time.levelId, 1);
  assert.deepEqual(save.medals['1'], { clear: true, noKo: false, fast: true, bestFrames: 120 });
});

test('records move forward, and a boss rush time needs a full clear', () => {
  const road = freshSave();
  applyFight(road, { mode: 'road', characterId: 'volt', won: false, skill: 9 });
  assert.deepEqual(road.records.road, {});
  applyFight(road, { mode: 'road', characterId: 'volt', won: true, skill: 5.5 });
  assert.equal(road.records.road.volt, 55);
  applyFight(road, { mode: 'road', characterId: 'volt', won: true, skill: 4 });
  assert.equal(road.records.road.volt, 55);
  applyFight(road, { mode: 'road', characterId: 'volt', won: true, skill: 6 });
  assert.equal(road.records.road.volt, 60);

  const endless = freshSave();
  const raised = applyFight(endless, { mode: 'endless', characterId: 'volt', won: false, wave: 9 });
  assert.equal(endless.records.endless.volt, 9);
  assert.equal(raised.some((payout) => payout.kind === 'record' && payout.name === 'endless'), true);
  applyFight(endless, { mode: 'endless', characterId: 'volt', won: false, wave: 4 });
  assert.equal(endless.records.endless.volt, 9);

  const launch = freshSave();
  applyFight(launch, { mode: 'launch', characterId: 'volt', won: false, distance: 10.2 });
  assert.equal(launch.records.launch.volt, 102);
  applyFight(launch, { mode: 'launch', characterId: 'volt', won: false, distance: 9 });
  assert.equal(launch.records.launch.volt, 102);

  const rush = freshSave();
  rush.levelsBeaten = 16;
  applyFight(rush, { mode: 'bossRush', characterId: 'volt', won: false, bosses: 5, stats: { frames: 100 } });
  assert.equal(rush.records.bossRushBest, 5);
  assert.equal(rush.records.bossRushFrames, 0);
  applyFight(rush, { mode: 'bossRush', characterId: 'volt', won: true, bosses: 4, stats: { frames: 80 } });
  assert.equal(rush.records.bossRushFrames, 0);
  applyFight(rush, { mode: 'bossRush', characterId: 'volt', won: true, bosses: 5, stats: { frames: 1000 } });
  assert.equal(rush.records.bossRushFrames, 1000);
  applyFight(rush, { mode: 'bossRush', characterId: 'volt', won: true, bosses: 5, stats: { frames: 900 } });
  assert.equal(rush.records.bossRushFrames, 900);
  applyFight(rush, { mode: 'bossRush', characterId: 'volt', won: true, bosses: 5, stats: { frames: 1200 } });
  assert.equal(rush.records.bossRushFrames, 900);

  const timed = freshSave();
  applyFight(timed, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 1,
    stats: { stocksLost: 0, frames: 0 },
  });
  assert.equal(timed.medals['1']?.bestFrames, 0);
  assert.equal(timed.medals['1']?.fast, false);
  applyFight(timed, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 1,
    stats: { stocksLost: 0, frames: 400 },
  });
  assert.equal(timed.medals['1']?.bestFrames, 400);
  assert.equal(timed.medals['1']?.fast, true);
  applyFight(timed, {
    mode: 'campaign',
    characterId: 'volt',
    won: false,
    levelId: 1,
    stats: { frames: 10 },
  });
  assert.equal(timed.medals['1']?.bestFrames, 400);
});

test('an unknown level, an unknown fighter and a repeat wild id change nothing they should not', () => {
  const unknownLevel = freshSave();
  unknownLevel.levelsBeaten = 3;
  applyFight(unknownLevel, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 99,
    gold: 5,
  });
  assert.equal(unknownLevel.levelsBeaten, 3);
  assert.deepEqual(unknownLevel.medals, {});
  assert.equal(unknownLevel.gold, 5);

  const unknownFighter = freshSave();
  const payouts = applyFight(unknownFighter, { mode: 'quick', characterId: 'nope', won: true, gold: 6 });
  assert.equal(unknownFighter.gold, 6);
  assert.deepEqual(unknownFighter.mastery, {});
  assert.equal(payouts.some((payout) => payout.kind === 'xp'), false);

  const emptyFighter = freshSave();
  applyFight(emptyFighter, { mode: 'quick', characterId: '', won: true, gold: 9 });
  assert.equal(emptyFighter.gold, 9);
  assert.deepEqual(emptyFighter.mastery, {});

  const wild = freshSave();
  const first = applyFight(wild, { mode: 'wild', characterId: 'volt', won: true, wildId: 'moonJump' });
  const second = applyFight(wild, { mode: 'wild', characterId: 'volt', won: true, wildId: 'moonJump' });
  assert.deepEqual(wild.wild, ['moonJump']);
  assert.equal(first.some((payout) => payout.kind === 'wild'), true);
  assert.equal(second.some((payout) => payout.kind === 'wild'), false);
  applyFight(wild, { mode: 'wild', characterId: 'volt', won: true, wildId: 'wild_99' });
  applyFight(wild, { mode: 'quick', characterId: 'volt', won: true, wildId: 'smashHour' });
  assert.deepEqual(wild.wild, ['moonJump']);
});

test('a finished row is announced once and is not claimed by the fight', () => {
  const save = freshSave();
  save.levelsBeaten = 15;
  const first = applyFight(save, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 16,
    stats: { stocksLost: 0, frames: 60 },
  });
  assert.equal(save.levelsBeaten, 16);
  assert.equal(first.filter((payout) => payout.kind === 'row').length, 1);
  assert.equal(first.some((payout) => payout.kind === 'row' && payout.rowId === 'story'), true);
  assert.equal(save.claimed.includes('row:story'), false);
  const second = applyFight(save, {
    mode: 'campaign',
    characterId: 'volt',
    won: true,
    levelId: 16,
    stats: { stocksLost: 1, frames: 999_999 },
  });
  assert.equal(second.some((payout) => payout.kind === 'row'), false);
});

test('a loss never takes a number, a flag or a list entry away', () => {
  const seeded = richSave();
  for (const mode of MODES) {
    const save = structuredClone(seeded);
    const beforeNumbers = new Map<string, number>();
    const trueFlags: string[] = [];
    const lists = new Map<string, string[]>();
    collect(seeded, '', beforeNumbers, trueFlags, lists);
    const payouts = applyFight(save, lossReport(mode));
    for (const [path, value] of beforeNumbers) {
      const after = readPath(save, path);
      assert.equal(typeof after, 'number', `${mode} lost ${path}`);
      assert.ok((after as number) >= value, `${mode} lowered ${path} from ${value} to ${String(after)}`);
    }
    for (const path of trueFlags) {
      assert.equal(readPath(save, path), true, `${mode} cleared ${path}`);
    }
    for (const [path, entries] of lists) {
      const after = readPath(save, path);
      assert.ok(Array.isArray(after), `${mode} lost list ${path}`);
      for (const entry of entries) assert.ok(after.includes(entry), `${mode} dropped ${entry} from ${path}`);
    }
    assert.equal(save.gold, seeded.gold, mode);
    assert.deepEqual(save.materials, seeded.materials, mode);
    assert.equal(save.stats.wins, seeded.stats.wins, mode);
    assert.equal(save.records.bossRushBest, seeded.records.bossRushBest, mode);
    assert.equal(save.records.bossRushFrames, seeded.records.bossRushFrames, mode);
    assert.equal(save.medals['1']?.bestFrames, 1000, mode);
    assert.equal(payouts.some((payout) => payout.kind === 'gold'), false, mode);
  }
});

test('gold already at the cap is not raised and not lowered', () => {
  const save = freshSave();
  save.gold = 9_999_999;
  save.mastery.volt = 50;
  const payouts = applyFight(save, { mode: 'quick', characterId: 'volt', won: true, gold: 100 });
  assert.equal(save.gold, 9_999_999);
  assert.equal(save.claimed.includes('mastery:volt:2'), true);
  assert.equal(payouts.some((payout) => payout.kind === 'gold'), false);
  const mastery = payouts.find((payout) => payout.kind === 'mastery');
  assert.ok(mastery && mastery.kind === 'mastery');
  assert.equal(mastery.gold, undefined);
});

function lossReport(mode: GameModeId): FightReport {
  return {
    mode,
    characterId: 'volt',
    won: false,
    levelId: 1,
    gold: -20,
    materials: { boneShard: -3, slimeGoo: -1 },
    stats: {
      stocksLost: -1,
      frames: 1,
      kos: -4,
      mobKos: -2,
      bossKos: -1,
      damageDealt: -9,
      ringOutsTop: -1,
    },
    wave: 1,
    skill: 0.1,
    distance: 0.1,
    wildId: 'crateStorm',
    bosses: 0,
  };
}

function richSave(): SaveData {
  const save = freshSave();
  save.gold = 400;
  save.materials = { boneShard: 5, slimeGoo: 5, ghostEssence: 5, feather: 5, energyCore: 5 };
  save.purchasedCharacters = ['shade', 'titan'];
  save.craftedWeapons = ['rustyPistol', 'practiceSword', 'laserRifle'];
  save.ownedSidekicks = ['zapDrone'];
  save.equippedSidekick = 'zapDrone';
  save.levelsBeaten = 16;
  save.settings.muted = true;
  save.lessonDone = true;
  save.medals['1'] = { clear: true, noKo: true, fast: true, bestFrames: 1000 };
  save.mastery.volt = 1900;
  save.claimed = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((level) => `mastery:volt:${level}`);
  save.records.road.volt = 80;
  save.records.endless.volt = 20;
  save.records.launch.volt = 5000;
  save.records.bossRushBest = 5;
  save.records.bossRushFrames = 4000;
  save.wild = ['moonJump', 'smashHour'];
  save.stats = {
    fights: 4,
    wins: 3,
    kos: 2,
    mobKos: 1,
    bossKos: 1,
    goldEarned: 100,
    damageDealt: 50,
    ringOutsTop: 1,
  };
  save.title = 'title_volt_10';
  save.skins.volt = 'volt_lime';
  return save;
}

function collect(
  value: unknown,
  path: string,
  numbers: Map<string, number>,
  trues: string[],
  lists: Map<string, string[]>,
): void {
  if (typeof value === 'number') {
    numbers.set(path, value);
    return;
  }
  if (value === true) {
    trues.push(path);
    return;
  }
  if (typeof value === 'boolean') return;
  if (Array.isArray(value)) {
    if (value.every((entry) => typeof entry === 'string')) lists.set(path, [...value]);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      collect(child, path ? `${path}.${key}` : key, numbers, trues, lists);
    }
  }
}

function readPath(root: unknown, path: string): unknown {
  let current = root;
  if (!path) return current;
  for (const part of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}


test('Quick Battle counts consecutive wins and keeps its best after a loss', () => {
  const save = freshSave();
  const fight = (won: boolean) => applyFight(save, { mode: 'quick', characterId: 'volt', won });
  fight(true);
  applyFight(save, { mode: 'campaign', characterId: 'volt', won: false });
  fight(true);
  assert.deepEqual([save.records.quickFights, save.records.quickStreak, save.records.quickBest], [2, 2, 2]);
  fight(false);
  assert.deepEqual([save.records.quickFights, save.records.quickStreak, save.records.quickBest], [3, 0, 2]);
  fight(true);
  assert.deepEqual([save.records.quickFights, save.records.quickStreak, save.records.quickBest], [4, 1, 2]);
});
