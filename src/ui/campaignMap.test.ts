import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { LEVELS } from '../data/levels';
import { stageById } from '../data/stages';
import type { SaveData } from '../data/types';
import { ISLAND_SPOTS, islandForLevel, mapNodes, nodePositions, openingLevel, pathStep, WIDE_WORLD, WORLD } from './campaignMap';

const WORLDS = [['computer', WORLD], ['phone', WIDE_WORLD]] as const;

function saveWith(beaten: number): SaveData {
  const save = freshSave();
  save.levelsBeaten = beaten;
  return save;
}

test('both worlds hold the eight islands in the order the campaign first visits each place', () => {
  const visits: string[] = [];
  for (const level of LEVELS) {
    const theme = stageById(level.stageId).theme;
    if (!visits.includes(theme)) visits.push(theme);
  }
  for (const [name, world] of WORLDS) assert.deepEqual(world.islands.map((island) => island.theme), visits, name);
  assert.equal(visits.length, 8);
});

test('every level sits on the island painted as its stage', () => {
  for (const [name, world] of WORLDS) {
    for (const level of LEVELS) {
      assert.equal(islandForLevel(level, world).theme, stageById(level.stageId).theme, `${name} level ${level.id}`);
    }
  }
});

test('every level gets its own spot on its own island, and every island is inside its world', () => {
  for (const [name, world] of WORLDS) {
    const positions = nodePositions(LEVELS, world);
    assert.equal(positions.size, LEVELS.length);
    for (const island of world.islands) {
      const half = island.size / 2;
      assert.ok(island.x - half >= 0 && island.x + half <= world.width && island.y - half >= 0 && island.y + half <= world.height, `${name} ${island.theme} leaves the world`);
    }
    for (const level of LEVELS) {
      const spot = positions.get(level.id)!;
      assert.equal(spot.island, islandForLevel(level, world));
      const half = spot.island.size / 2;
      assert.ok(Math.abs(spot.x - spot.island.x) < half && Math.abs(spot.y - spot.island.y) < half, `${name} level ${level.id} off its island`);
    }
  }
});

test('levels on one island stand far enough apart that their nodes never touch', () => {
  // On the smallest phone an island is about 150px wide and a node 44px, so
  // nodes 0.3 of an island apart never touch.
  for (const [theme, spots] of Object.entries(ISLAND_SPOTS)) {
    for (let a = 0; a < spots.length; a += 1) {
      for (let b = a + 1; b < spots.length; b += 1) {
        const gap = Math.hypot(spots[a]![0] - spots[b]![0], spots[a]![1] - spots[b]![1]);
        assert.ok(gap >= 0.3, `${theme} spots ${a} and ${b} are ${gap.toFixed(2)} apart`);
      }
    }
  }
});

test('islands in one world do not sit on top of each other', () => {
  // World units are square: a world is as many units wide as its shape says.
  for (const [name, world] of WORLDS) {
    for (let a = 0; a < world.islands.length; a += 1) {
      for (let b = a + 1; b < world.islands.length; b += 1) {
        const one = world.islands[a]!;
        const two = world.islands[b]!;
        const gap = Math.hypot(one.x - two.x, one.y - two.y);
        assert.ok(gap >= one.size * 0.85, `${name}: ${one.theme} and ${two.theme} overlap`);
      }
    }
  }
});

test('a fresh save: level 1 is next and every other level is locked', () => {
  const nodes = mapNodes(freshSave());
  assert.equal(nodes[0]!.state, 'next');
  assert.ok(nodes.slice(1).every((node) => node.state === 'locked'));
});

test('beaten levels, then the one next, then the locked ones, with stars from the save', () => {
  const save = saveWith(9);
  save.medals['4'] = { clear: true, noKo: false, fast: true, bestFrames: 2000 };
  const nodes = mapNodes(save);
  assert.deepEqual(nodes.map((node) => node.state), [
    ...Array(9).fill('beaten'),
    'next',
    ...Array(LEVELS.length - 10).fill('locked'),
  ]);
  assert.deepEqual(nodes[3]!.stars, [true, false, true]);
  assert.deepEqual(nodes[4]!.stars, [false, false, false]);
  for (const node of nodes) assert.equal(node.boss, Boolean(LEVELS[node.levelId - 1]!.bossId));
});

test('all levels beaten: nothing is next and nothing is locked', () => {
  const nodes = mapNodes(saveWith(LEVELS.length));
  assert.ok(nodes.every((node) => node.state === 'beaten'));
});

test('the map opens on the next level, or the last when all are beaten', () => {
  assert.equal(openingLevel(freshSave()), 1);
  assert.equal(openingLevel(saveWith(9)), 10);
  assert.equal(openingLevel(saveWith(LEVELS.length)), LEVELS.length);
});

test('arrows walk the path one level at a time and never onto a locked level', () => {
  const save = saveWith(9);
  assert.equal(pathStep(save, 5, 'right'), 6);
  assert.equal(pathStep(save, 5, 'down'), 6);
  assert.equal(pathStep(save, 5, 'left'), 4);
  assert.equal(pathStep(save, 5, 'up'), 4);
  assert.equal(pathStep(save, 9, 'right'), 10);
  assert.equal(pathStep(save, 10, 'right'), null);
  assert.equal(pathStep(save, 1, 'left'), null);
  assert.equal(pathStep(saveWith(LEVELS.length), LEVELS.length, 'right'), null);
  assert.equal(pathStep(freshSave(), 1, 'right'), null);
});
