import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { CHARACTERS } from '../data/characters';
import { BOSSES } from '../data/enemies';
import { freshSave } from '../core/save';
import { isModeUnlocked, modeUnlockHint } from '../progression';
import type { GameModeId } from '../progress/types';
import { LEVELS } from '../data/levels';
import { campaignPoster, HUB_MODES } from './hubModes';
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

test('the hub shows a boss, a pair of real rivals and a distinct drawing for each other mode', () => {
  const emblems = new Set<string>();
  for (const { id, art } of HUB_MODES) {
    if (id === 'campaign') assert.equal(art.kind, 'campaign');
    else if (id === 'online') {
      assert.ok(art.kind === 'matchup');
      assert.equal(new Set(art.fighters).size, 2);
      for (const fighter of art.fighters) assert.ok(CHARACTERS.some((entry) => entry.id === fighter), fighter);
    } else {
      assert.ok(art.kind === 'emblem');
      assert.ok(!emblems.has(art.file), `${id} reuses ${art.file}`);
      emblems.add(art.file);
      const drawing = readFileSync(new URL(`../../public/menus/modes/${art.file}`, import.meta.url), 'utf8');
      assert.match(drawing, /<svg .*viewBox=/);
      assert.match(drawing, /<path /);
    }
  }
});

test('the hub points to the next level and keeps its boss until that fight is won', () => {
  const save = freshSave();
  for (const beaten of [0, ...LEVELS.map(({ id }) => id)]) {
    save.levelsBeaten = beaten;
    const { level, show, cleared } = campaignPoster(save);
    assert.equal(level, LEVELS[Math.min(beaten, LEVELS.length - 1)]);
    assert.equal(cleared, beaten === LEVELS.length);
    assert.ok(show?.bossId && BOSSES.some((boss) => boss.id === show.bossId));
    assert.ok(show.id >= level.id);
    assert.ok(!LEVELS.some((stop) => stop.id >= level.id && stop.id < show.id && stop.bossId));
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
