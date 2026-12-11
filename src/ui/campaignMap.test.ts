import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { LEVELS } from '../data/levels';
import { stageById } from '../data/stages';
import type { SaveData } from '../data/types';
import { ISLAND_SPOTS, islandForLevel, mapNodes, nodePositions, openingLevel, pathStep, pointOnPiece, roadPathData, roadPieces, WIDE_WORLD, WORLD, type Point, type World } from './campaignMap';

const WORLDS = [['computer', WORLD], ['phone', WIDE_WORLD]] as const;

function saveWith(beaten: number): SaveData {
  const save = freshSave();
  save.levelsBeaten = beaten;
  return save;
}

/** The road as a line of short straight steps, each tagged with the piece (level to level + 1) it belongs to. */
function walkRoad(world: World, steps = 32): { at: Point; piece: number }[] {
  const out: { at: Point; piece: number }[] = [];
  roadPieces(world).forEach((piece, index) => {
    for (let k = 0; k < steps; k += 1) out.push({ at: pointOnPiece(piece, k / steps), piece: index });
  });
  const pieces = roadPieces(world);
  out.push({ at: pieces[pieces.length - 1]!.to, piece: pieces.length - 1 });
  return out;
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

test('every level stands on exactly one island, and each island is one visit: its levels in a row, all on its own stage', () => {
  for (const [name, world] of WORLDS) {
    const order = world.islands.flatMap((island) => island.levels);
    assert.deepEqual(order, LEVELS.map((level) => level.id), `${name}: the islands hold the levels in road order`);
    for (const island of world.islands) {
      for (const id of island.levels) assert.equal(stageById(LEVELS[id - 1]!.stageId).theme, island.theme, `${name} level ${id}`);
      assert.equal(ISLAND_SPOTS[island.picture].length, island.levels.length, `${name} ${island.picture} has a spot for each of its levels`);
    }
    for (const level of LEVELS) assert.equal(islandForLevel(level, world).theme, stageById(level.stageId).theme);
  }
});

test('a place visited twice gets two different islands, never the same picture twice', () => {
  for (const [name, world] of WORLDS) {
    const pictures = world.islands.map((island) => island.picture);
    assert.equal(new Set(pictures).size, pictures.length, `${name}: ${pictures.join(', ')}`);
    // And the visits really are separate: the road leaves the place between them.
    const themes = world.islands.map((island) => island.theme);
    for (let i = 1; i < themes.length; i += 1) assert.notEqual(themes[i], themes[i - 1], `${name}: two islands in a row for ${themes[i]}`);
  }
});

test('every island is inside its world and every stop is on its own island', () => {
  for (const [name, world] of WORLDS) {
    const positions = nodePositions(LEVELS, world);
    assert.equal(positions.size, LEVELS.length);
    for (const island of world.islands) {
      const half = island.size / 2;
      assert.ok(island.x - half >= 0 && island.x + half <= world.width && island.y - half >= 0 && island.y + half <= world.height, `${name} ${island.picture} leaves the world`);
    }
    for (const level of LEVELS) {
      const spot = positions.get(level.id)!;
      assert.equal(spot.island, islandForLevel(level, world));
      const half = spot.island.size / 2;
      assert.ok(Math.abs(spot.x - spot.island.x) < half * 0.6 && Math.abs(spot.y - spot.island.y) < half * 0.6, `${name} level ${level.id} off its island top`);
    }
  }
});

test('the road never crosses itself', () => {
  for (const [name, world] of WORLDS) {
    const road = walkRoad(world);
    for (let a = 0; a + 1 < road.length; a += 1) {
      for (let b = a + 2; b + 1 < road.length; b += 1) {
        assert.ok(!segmentsCross(road[a]!.at, road[a + 1]!.at, road[b]!.at, road[b + 1]!.at), `${name}: the road from level ${road[a]!.piece + 1} crosses the road from level ${road[b]!.piece + 1}`);
      }
    }
  }
});

test('the road never jumps over an island: between two levels it only crosses their own islands', () => {
  for (const [name, world] of WORLDS) {
    const stops = nodePositions(LEVELS, world);
    for (const { at, piece } of walkRoad(world)) {
      const own = new Set([stops.get(piece + 1)!.island, stops.get(piece + 2)!.island]);
      for (const island of world.islands) {
        if (own.has(island)) continue;
        // The middle of an island picture is its painted top.
        const gap = Math.hypot(at.x - island.x, at.y - island.y);
        assert.ok(gap >= island.size * 0.3, `${name}: the road from level ${piece + 1} to ${piece + 2} runs over ${island.picture}`);
      }
    }
  }
});

test('the next level is always the nearest stop (only the level just before may be nearer)', () => {
  for (const [name, world] of WORLDS) {
    const stops = nodePositions(LEVELS, world);
    for (let id = 1; id < LEVELS.length; id += 1) {
      const here = stops.get(id)!;
      const next = Math.hypot(stops.get(id + 1)!.x - here.x, stops.get(id + 1)!.y - here.y);
      for (const [other, stop] of stops) {
        if (other === id || other === id + 1 || other === id - 1) continue;
        const gap = Math.hypot(stop.x - here.x, stop.y - here.y);
        assert.ok(gap > next, `${name}: from level ${id}, level ${other} (${gap.toFixed(1)}) is nearer than level ${id + 1} (${next.toFixed(1)})`);
      }
    }
  }
});

test('stops never touch: on the computer world at 1920x1080 and on the smallest phone', () => {
  // The computer world is about 880px tall there and a stop 74px (a boss
  // 114px); a phone world is about 300px tall with 44px stops (bosses 62px).
  const sizes = [['computer', WORLD, 8.8, 74, 114], ['phone', WIDE_WORLD, 3, 44, 62]] as const;
  for (const [name, world, pxPerUnit, stop, boss] of sizes) {
    const stops = [...nodePositions(LEVELS, world).values()];
    const across = (id: number): number => (LEVELS[id - 1]!.bossId ? boss : stop);
    for (let a = 0; a < stops.length; a += 1) {
      for (let b = a + 1; b < stops.length; b += 1) {
        const gap = Math.hypot(stops[a]!.x - stops[b]!.x, stops[a]!.y - stops[b]!.y) * pxPerUnit;
        const touch = (across(stops[a]!.levelId) + across(stops[b]!.levelId)) / 2;
        assert.ok(gap >= touch, `${name}: levels ${stops[a]!.levelId} and ${stops[b]!.levelId} are ${gap.toFixed(0)}px apart, need ${touch}px`);
      }
    }
  }
});

test('the road starts at level 1, ends at the last level and visits every level once', () => {
  for (const [name, world] of WORLDS) {
    const pieces = roadPieces(world);
    const stops = nodePositions(LEVELS, world);
    assert.equal(pieces.length, LEVELS.length - 1, name);
    pieces.forEach((piece, index) => {
      assert.deepEqual(piece.from, { x: stops.get(index + 1)!.x, y: stops.get(index + 1)!.y });
      assert.deepEqual(piece.to, { x: stops.get(index + 2)!.x, y: stops.get(index + 2)!.y });
    });
    assert.match(roadPathData(pieces), /^M [\d.]+ [\d.]+( C [\d. ]+){15}$/);
    assert.equal(roadPathData(pieces, 3).split(' C ').length, 4);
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
