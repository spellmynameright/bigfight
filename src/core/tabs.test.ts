import assert from 'node:assert/strict';
import test from 'node:test';
import { SAVE_KEY } from '../config';

const store = new Map<string, string>();
let refuseWrites = false;
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (refuseWrites) throw new Error('QuotaExceededError');
    store.set(key, value);
  },
  removeItem: (key: string) => void store.delete(key),
};

function stored(): { gold: number; levelsBeaten: number; settings: { muted: boolean }; version: number } {
  return JSON.parse(store.get(SAVE_KEY) ?? '{}');
}

test('a tab left open cannot store an old copy over a newer save', async () => {
  const { loadSave, writeSave, freshSave } = await import('./save');
  store.set(SAVE_KEY, JSON.stringify({ version: 1, gold: 500, levelsBeaten: 4 }));
  const tabB = loadSave();

  // Another tab wins level 5 and stores it.
  const tabA = { ...freshSave(), gold: 630, levelsBeaten: 5 };
  tabA.materials.ghostEssence = 2;
  tabA.medals['5'] = { clear: true, noKo: false, fast: false, bestFrames: 3000 };
  tabA.mastery.volt = 60;
  store.set(SAVE_KEY, JSON.stringify(tabA));

  // This tab only turns the sound off.
  tabB.settings.muted = true;
  writeSave(tabB);
  assert.equal(stored().gold, 630);
  assert.equal(stored().levelsBeaten, 5);
  assert.equal(stored().settings.muted, true);
  assert.equal(tabB.levelsBeaten, 5);
  assert.equal(tabB.medals['5']?.clear, true);
  assert.equal(tabB.materials.ghostEssence, 2);
  assert.equal(tabB.mastery.volt, 60);
});

test('a save stored by another tab is taken as it is, and one from an old copy of the game is combined', async () => {
  const { loadSave, adoptStoredSave, freshSave } = await import('./save');
  store.set(SAVE_KEY, JSON.stringify({ ...freshSave(), gold: 900, levelsBeaten: 6 }));
  const mine = loadSave();
  const held = mine;

  // The other tab crafted something: less gold, one more weapon.
  const spent = JSON.stringify({ ...freshSave(), gold: 100, levelsBeaten: 6, craftedWeapons: ['rustyPistol', 'practiceSword', 'laserRifle'] });
  assert.equal(adoptStoredSave(mine, spent), 'adopted');
  assert.equal(held.gold, 100);
  assert.equal(held.craftedWeapons.includes('laserRifle'), true);
  assert.equal(adoptStoredSave(mine, spent), 'ignored');
  assert.equal(adoptStoredSave(mine, null), 'ignored');
  assert.equal(adoptStoredSave(mine, '{"gold":'), 'ignored');
  assert.equal(held.gold, 100);

  // A tab still running the old game stores what it knows: fewer levels, no stars.
  mine.levelsBeaten = 7;
  mine.medals['7'] = { clear: true, noKo: true, fast: false, bestFrames: 2000 };
  const old = JSON.stringify({ version: 1, gold: 140, levelsBeaten: 6, craftedWeapons: ['rustyPistol', 'practiceSword'] });
  assert.equal(adoptStoredSave(mine, old), 'merged');
  assert.equal(held.gold, 140);
  assert.equal(held.levelsBeaten, 7);
  assert.equal(held.medals['7']?.noKo, true);
  assert.equal(held.craftedWeapons.includes('laserRifle'), true);
});

test('storage that refuses one write takes the next', async () => {
  const { loadSave, writeSave } = await import('./save');
  store.set(SAVE_KEY, JSON.stringify({ version: 2, gold: 500 }));
  const save = loadSave();
  save.gold = 600;
  refuseWrites = true;
  writeSave(save);
  assert.equal(stored().gold, 500);
  refuseWrites = false;
  // The stored copy is behind this tab, not ahead of it: nothing of it is folded back in.
  save.gold = 550;
  save.settings.muted = true;
  writeSave(save);
  assert.equal(stored().gold, 550);
  assert.equal(stored().settings.muted, true);
});

test('resetting the save is not undone by what was stored before', async () => {
  const { loadSave, resetSave } = await import('./save');
  store.set(SAVE_KEY, JSON.stringify({ version: 2, gold: 500, levelsBeaten: 9 }));
  loadSave();
  store.set(SAVE_KEY, JSON.stringify({ version: 2, gold: 800, levelsBeaten: 9 }));
  const fresh = resetSave();
  assert.equal(fresh.gold, 0);
  assert.equal(stored().gold, 0);
  assert.equal(stored().levelsBeaten, 0);
});

test('nothing is worn that the save has not unlocked', async () => {
  const { normalizeSave } = await import('./save');
  const locked = normalizeSave({ version: 2, mastery: { volt: 59 }, title: 'title_volt_10', skins: { volt: 'volt_lime' } });
  assert.equal(locked.title, null);
  assert.deepEqual(locked.skins, {});
  const earned = normalizeSave({ version: 2, mastery: { volt: 1900 }, title: 'title_volt_10', skins: { volt: 'volt_lime' } });
  assert.equal(earned.title, 'title_volt_10');
  assert.deepEqual(earned.skins, { volt: 'volt_lime' });
  assert.deepEqual(
    normalizeSave({ version: 2, claimed: ['mastery:volt:02', 'mastery:volt:2', 'mastery:volt:2\n', 'row:__proto__'] }).claimed,
    ['mastery:volt:2'],
  );
});
