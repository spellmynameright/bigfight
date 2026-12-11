import assert from 'node:assert/strict';
import test from 'node:test';
import { COVER_HEIGHT, COVER_PLATFORM_SHARE, coverOf, coverShows, type CoverBox } from './cover';

// A fighter 0.8 wide and 1.8 tall, standing at the middle.
const FIGHTER: CoverBox = { minX: -0.4, maxX: 0.4, minY: 0, maxY: 1.8 };
const around = (x: number, y: number, halfW: number, height: number): CoverBox =>
  ({ minX: x - halfW, maxX: x + halfW, minY: y, maxY: y + height });

test('a boss over the fighter switches its silhouette on, wherever the two boxes overlap', () => {
  const boss = { box: around(0.9, 0, 1, 4), boss: true, height: 4 };
  assert.deepEqual(coverShows(coverOf(FIGHTER, [boss], [])), { shown: true, throughPlatforms: false });
  const far = { box: around(5, 0, 1, 4), boss: true, height: 4 };
  assert.deepEqual(coverShows(coverOf(FIGHTER, [far], [])), { shown: false, throughPlatforms: false }, 'a boss across the stage');
});

test('an enemy counts only when it is a good deal taller than the fighter', () => {
  const small = 1.8 * COVER_HEIGHT - 0.01;
  const big = 1.8 * COVER_HEIGHT;
  assert.equal(coverOf(FIGHTER, [{ box: around(0, 0, 1, small), boss: false, height: small }], []).body, false, 'a slime is never in the way');
  assert.equal(coverOf(FIGHTER, [{ box: around(0, 0, 1, big), boss: false, height: big }], []).body, true, 'a big enemy is');
  // Its drawn box may be grown; the rule reads its own height, so a grown box does not make a small enemy big.
  assert.equal(coverOf(FIGHTER, [{ box: around(0, 0, 2, 4), boss: false, height: 1.2 }], []).body, false);
});

test('platforms show it only when they hide more than half of the fighter', () => {
  const below = (share: number) => [{ minX: -1, maxX: 1, minY: -0.4, maxY: 1.8 * share }];
  const some = coverOf(FIGHTER, [], below(COVER_PLATFORM_SHARE - 0.05));
  assert.ok(Math.abs(some.platform - (COVER_PLATFORM_SHARE - 0.05)) < 1e-9, `share ${some.platform}`);
  assert.deepEqual(coverShows(some), { shown: false, throughPlatforms: false }, 'passing behind a ledge');
  assert.deepEqual(coverShows(coverOf(FIGHTER, [], below(COVER_PLATFORM_SHARE + 0.05))), { shown: true, throughPlatforms: true });
  // Two ledges add up, and the share never passes 1.
  const two = coverOf(FIGHTER, [], [{ minX: -1, maxX: 0, minY: -1, maxY: 3 }, { minX: 0, maxX: 1, minY: -1, maxY: 3 }]);
  assert.equal(two.platform, 1);
  // A boss over a fighter half behind a ledge: on, but not through the ledge.
  const both = coverShows(coverOf(FIGHTER, [{ box: around(0, 0, 1, 4), boss: true, height: 4 }], below(0.3)));
  assert.deepEqual(both, { shown: true, throughPlatforms: false });
});

test('a fighter with no size is never covered', () => {
  assert.deepEqual(coverOf({ minX: 0, maxX: 0, minY: 0, maxY: 1 }, [{ box: around(0, 0, 1, 4), boss: true, height: 4 }], []), { body: false, platform: 0 });
});
