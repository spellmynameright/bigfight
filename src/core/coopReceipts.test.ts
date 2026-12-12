import assert from 'node:assert/strict';
import test from 'node:test';
import { SAVE_KEY } from '../config';
import { exportSave, importSave } from './backup';
import { adoptStoredSave, bankCoopFight, coopPayouts, freshSave, keepMost, loadSave, normalizeSave, resetSave, writeSave } from './save';
import type { FightReport } from '../progress/types';

const storage = new Map<string, string>();
let refuseWrites = false;
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (refuseWrites) throw new Error('QuotaExceededError');
      storage.set(key, value);
    },
  },
});

const receipt = { matchId: 'coop-match-001', startAt: 1000 };
const report: FightReport = {
  mode: 'campaign', characterId: 'volt', won: true, levelId: 1, gold: 25, materials: { boneShard: 2 },
};

test('old saves with no co-op receipt field load unchanged', () => {
  const before = { ...freshSave(), gold: 21, levelsBeaten: 1 };
  assert.deepEqual(normalizeSave(before), before);
  assert.equal(normalizeSave(before).coopReceipts, undefined);
});

test('normalization keeps only the newest 48 distinct, valid match receipts', () => {
  const receipts = Array.from({ length: 60 }, (_, i) => ({ matchId: `match-${i}`, startAt: i }));
  const save = normalizeSave({
    ...freshSave(),
    coopReceipts: [
      ...receipts.slice().reverse(),
      { matchId: 'match-56', startAt: 5 },
      { matchId: 'bad', startAt: -1 },
      { matchId: '<invalid>', startAt: 70 },
    ],
  });
  assert.deepEqual(save.coopReceipts, receipts.slice(-48));
});

test('a backup restores the loot and receipt together, on either side of a payout', () => {
  const before = freshSave();
  before.gold = 8;
  writeSave(before);
  const oldBackup = exportSave(before);

  assert.equal(bankCoopFight(before, receipt, report), true);
  const banked = loadSave();
  assert.equal(banked.gold, 33);
  assert.equal(banked.materials.boneShard, 2);
  assert.equal(banked.levelsBeaten, 1);
  assert.deepEqual(banked.coopReceipts, [receipt]);
  const paidBackup = exportSave(banked);
  assert.equal(bankCoopFight(banked, receipt, report), false);

  const restoredBefore = importSave(oldBackup)!;
  writeSave(restoredBefore);
  assert.equal(bankCoopFight(restoredBefore, receipt, report), true);
  assert.equal(restoredBefore.gold, 33);

  const restoredAfter = importSave(paidBackup)!;
  writeSave(restoredAfter);
  assert.equal(bankCoopFight(restoredAfter, receipt, report), false);
  assert.equal(restoredAfter.gold, 33);
  assert.equal(restoredAfter.materials.boneShard, 2);
});

test('the regular save merge keeps receipts from either side without adding gold twice', () => {
  const later = { matchId: 'coop-match-002', startAt: 2000 };
  const mine = { ...freshSave(), gold: 25, levelsBeaten: 1, coopReceipts: [receipt, later] };
  const theirs = { ...freshSave(), gold: 25, materials: { ...freshSave().materials, boneShard: 2 }, coopReceipts: [receipt] };
  const merged = keepMost(theirs, mine);
  assert.deepEqual(merged.coopReceipts, [receipt, later]);
  assert.equal(merged.gold, 25);
  assert.equal(merged.materials.boneShard, 2);
  assert.equal(merged.levelsBeaten, 1);
  writeSave(merged);
  assert.equal(bankCoopFight(merged, receipt, report), false);
});

test('an older tab writing a save without receipts cannot remove a payment already made', () => {
  const mine = { ...freshSave(), gold: 25, coopReceipts: [receipt] };
  assert.equal(adoptStoredSave(mine, JSON.stringify({ ...freshSave(), gold: 25 })), 'merged');
  assert.deepEqual(mine.coopReceipts, [receipt]);
  assert.equal(mine.gold, 25);
  assert.equal(adoptStoredSave(mine, JSON.stringify({ ...freshSave(), coopReceipts: [] })), 'adopted');
  assert.equal(mine.coopReceipts, undefined);
  assert.equal(mine.gold, 0);
});

test('a failed co-op save write retries the payment and receipt together', () => {
  const save = resetSave();
  save.gold = 2;
  writeSave(save);
  refuseWrites = true;
  try {
    assert.equal(bankCoopFight(save, receipt, report), true);
    assert.equal(save.gold, 27);
    assert.equal(JSON.parse(storage.get(SAVE_KEY)!).gold, 2);
  } finally {
    refuseWrites = false;
  }
  assert.equal(bankCoopFight(save, receipt, report), false);
  assert.equal(loadSave().gold, 27);
  assert.deepEqual(loadSave().coopReceipts, [receipt]);
});

test('co-op results use only newly banked rewards, including the first clear', () => {
  const save = freshSave();
  writeSave(save);
  const paid = coopPayouts(save, receipt, report);
  assert.ok(paid?.some(p => p.kind === 'clear' && p.levelId === 1));
  assert.ok(paid?.some(p => p.kind === 'gold' && p.amount === 25));
  const before = structuredClone(save);
  assert.equal(coopPayouts(save, receipt, report), null);
  assert.deepEqual(save, before);
  const replay = coopPayouts(save, { ...receipt, matchId: 'coop-match-002' }, report);
  assert.ok(replay && !replay.some(p => p.kind === 'clear'));
});

test('co-op takes a returning team through both endings, once per match even after reload', () => {
  let save = resetSave();
  save.levelsBeaten = 15;
  writeSave(save);
  for (let levelId = 16; levelId <= 25; levelId++) {
    const match = { matchId: 'isles-' + levelId, startAt: 1000 + levelId };
    const win = { ...report, levelId, stats: { stocksLost: 0, frames: 3500 } };
    assert.ok(bankCoopFight(save, match, win));
    const gold = save.gold;
    save = loadSave();
    assert.equal(save.levelsBeaten, levelId);
    assert.deepEqual(save.medals[levelId], { clear: true, fast: true, noKo: true, bestFrames: 3500 });
    assert.equal(bankCoopFight(save, match, win), false);
    assert.equal(save.gold, gold);
  }
});

test('a Starfall result cannot pay a restored save while the storage event is still pending', () => {
  for (const won of [true, false]) {
    const current = resetSave();
    current.levelsBeaten = 25;
    writeSave(current);
    const restored = { ...freshSave(), levelsBeaten: 15, gold: 71 };
    storage.set(SAVE_KEY, JSON.stringify({ ...restored, coopReceipts: [] }));
    assert.equal(bankCoopFight(current, receipt, { ...report, levelId: 25, won, gold: 550 }), false);
    assert.deepEqual(current, restored);
    assert.deepEqual(loadSave(), restored);
  }
});

test('an earlier Starfall save can only bank open levels, including drops on a loss', () => {
  for (let levelId = 17; levelId <= 25; levelId++) {
    const save = resetSave();
    save.levelsBeaten = levelId - 2;
    const loss = { ...report, levelId, won: false };
    assert.equal(bankCoopFight(save, receipt, loss), false);
    assert.equal(save.gold, 0);
    assert.equal(save.coopReceipts, undefined);
    save.levelsBeaten++;
    assert.equal(bankCoopFight(save, receipt, loss), true);
    assert.equal(save.gold, 25);
    assert.equal(save.materials.boneShard, 2);
    assert.equal(save.levelsBeaten, levelId - 1);
    assert.equal(bankCoopFight(loadSave(), receipt, loss), false);
  }
});

test('a World 1 helper keeps the loot without skipping ahead', () => {
  const save = resetSave();
  save.levelsBeaten = 14;
  assert.equal(bankCoopFight(save, receipt, { ...report, levelId: 16 }), true);
  assert.equal(save.gold, 25);
  assert.equal(save.materials.boneShard, 2);
  assert.equal(save.levelsBeaten, 14);
  assert.equal(save.medals[16], undefined);
});
