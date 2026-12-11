import assert from 'node:assert/strict';
import test from 'node:test';
import { exportSave, fnv1a32, importSave, packSaveCode } from './backup';
import { freshSave, loadSave, normalizeSave, writeSave } from './save';

test('export then import is the same save, and a one-character change is null', () => {
  const save = freshSave();
  save.gold = 42;
  save.materials.boneShard = 3;
  save.levelsBeaten = 4;
  save.mastery.volt = 80;
  save.wild.push('moonJump');
  save.title = 'title_volt_5';
  const code = exportSave(save);
  assert.match(code, /^BF2\.[A-Za-z0-9_-]+\.[0-9a-f]{8}$/);
  assert.equal(code.includes(' '), false);
  assert.equal(code.includes('\n'), false);
  assert.equal(code.includes('+'), false);
  assert.equal(code.includes('/'), false);
  assert.deepEqual(importSave(code), normalizeSave(save));

  const parts = code.split('.');
  const payload = parts[1]!;
  const sum = parts[2]!;
  const flipped = payload.slice(0, -1) + (payload.endsWith('a') ? 'b' : 'a');
  assert.equal(importSave(`BF2.${flipped}.${sum}`), null);
  const badSum = (sum.startsWith('0') ? '1' : '0') + sum.slice(1);
  assert.equal(importSave(`BF2.${payload}.${badSum}`), null);
});

test('a foreign code is null and does not replace the stored save', () => {
  const save = freshSave();
  save.gold = 19;
  writeSave(save);
  const before = loadSave();
  for (const foreign of ['nope', '', 'BF2..', 'BF1.aaaa.00000000', 'BF2.!!!!.00000000']) {
    assert.equal(importSave(foreign), null);
  }
  assert.deepEqual(loadSave(), before);
});

test('a valid code around dirty fields is cleaned, not rejected', () => {
  const packed = packSaveCode(JSON.stringify({ version: 2, gold: 7, mastery: { nope: 5, volt: -3 }, title: 'nope' }));
  const imported = importSave(packed);
  assert.ok(imported);
  assert.equal(imported.gold, 7);
  assert.deepEqual(imported.mastery, { volt: 0 });
  assert.equal(imported.title, null);
  assert.equal(imported.version, 2);
});

test('a code that checks out but does not hold a save of this game is refused', () => {
  for (const json of ['null', '[]', '42', '{}', '{"version":73,"gold":17}', '{"version":1,"gold":17}', '"text"']) {
    assert.equal(importSave(packSaveCode(json)), null, json);
  }
  // Bytes that are not text: 0xff inside a string.
  const payload = btoa('{"version":2,"craftedWeapons":["\xff"]}').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(importSave(`BF2.${payload}.${fnv1a32(payload)}`), null);
  assert.equal(importSave(packSaveCode('{"version":2,"gold":17}'))?.gold, 17);
});
