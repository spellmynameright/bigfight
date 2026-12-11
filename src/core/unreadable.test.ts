import assert from 'node:assert/strict';
import test from 'node:test';
import { SAVE_KEY } from '../config';

const store = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
};

test('a stored save that cannot be read is kept before a fresh one replaces it', async () => {
  const { loadSave, writeSave } = await import('./save');
  const broken = '{"version":1,"gold":4200,"levelsBeaten":9';
  store.set(SAVE_KEY, broken);
  const loaded = loadSave();
  assert.equal(loaded.gold, 0);
  assert.equal(store.get(SAVE_KEY + '_unreadable'), broken);
  writeSave(loaded);
  assert.equal(store.get(SAVE_KEY + '_unreadable'), broken);

  store.delete(SAVE_KEY + '_unreadable');
  store.set(SAVE_KEY, JSON.stringify({ version: 1, gold: 77 }));
  assert.equal(loadSave().gold, 77);
  assert.equal(store.has(SAVE_KEY + '_unreadable'), false);
});
