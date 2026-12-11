import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTERS } from '../data/characters';
import { BOSSES, ENEMIES } from '../data/enemies';
import { freshSave } from '../core/save';
import { isModeUnlocked, modeUnlockHint } from '../progression';
import type { GameModeId } from '../progress/types';
import { HUB_SCENES } from './hubScenes';
import { HUB_MODES } from './hubModes';
import { hasIcon, MATERIAL_IDS, MATERIAL_NAMES } from './icons';

/** Every mode a fight can be banked under. A new mode fails to compile here until it is listed. */
const EVERY_MODE: Record<GameModeId, true> = {
  campaign: true,
  quick: true,
  road: true,
  endless: true,
  bossRush: true,
  launch: true,
  wild: true,
  online: true,
};

test('the hub has one card for every mode, campaign first', () => {
  const ids = HUB_MODES.map((mode) => mode.id);
  assert.equal(new Set(ids).size, ids.length, 'a mode has two cards');
  assert.deepEqual([...ids].sort(), Object.keys(EVERY_MODE).sort());
  assert.equal(ids[0], 'campaign');
  for (const mode of HUB_MODES) {
    assert.ok(mode.name.trim() && mode.line.trim() && mode.players.trim(), `${mode.id} has empty words`);
    assert.equal(mode.name, mode.name.toUpperCase(), `${mode.id} name is not in capitals`);
    assert.match(mode.color, /^#[0-9a-f]{6}$/i);
  }
  assert.equal(HUB_MODES.find((mode) => mode.id === 'online')?.name, 'ONLINE', 'the online test finds the card by the word ONLINE');
});

test('every hub picture names a real fighter, boss or creature, or its own mode\'s scene', () => {
  for (const mode of HUB_MODES) {
    assert.ok(mode.art.length > 0, `${mode.id} has no picture`);
    for (const piece of mode.art) {
      if (piece.kind === 'scene') {
        assert.ok((HUB_SCENES as readonly string[]).includes(piece.id) && piece.id === mode.id, `${mode.id} pictures a missing scene ${piece.id}`);
        continue;
      }
      const table = piece.kind === 'fighter' ? CHARACTERS : piece.kind === 'boss' ? BOSSES : ENEMIES;
      assert.ok(table.some((entry) => entry.id === piece.id), `${mode.id} pictures a missing ${piece.kind} ${piece.id}`);
    }
  }
});

test('a mode locked on a fresh save says how to open it', () => {
  const save = freshSave();
  const locked = HUB_MODES.filter((mode) => !isModeUnlocked(mode.id, save));
  assert.ok(locked.length > 0);
  for (const mode of locked) assert.ok(modeUnlockHint(mode.id).trim(), `${mode.id} is locked with no hint`);
  assert.ok(isModeUnlocked('campaign', save) && isModeUnlocked('online', save));
});

test('every material has an icon and a name', () => {
  assert.equal(MATERIAL_IDS.length, Object.keys(MATERIAL_NAMES).length);
  for (const id of MATERIAL_IDS) {
    assert.ok(hasIcon(id), `no icon for ${id}`);
    assert.ok(MATERIAL_NAMES[id].trim());
  }
});
