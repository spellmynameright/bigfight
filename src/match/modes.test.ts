import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { WaveSpawner } from '../ai/WaveSpawner';
import { CHARACTERS } from '../data/characters';
import { ENEMIES, enemyById } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { MODE_TUNING, WILD_FIGHTS } from '../data/modes';
import { POWERUPS } from '../data/powerups';
import { STAGES } from '../data/stages';
import { WEAPONS } from '../data/weapons';
import type { WorldCtx } from '../entities/Entity';
import { Mob } from '../entities/Mob';
import { SimRegistry, StateIO } from '../net/snapshots';
import { batchWaveMobSurfaces, cacheWaveMobMatrices } from '../render/WaveMobSurfaces';
import { buildEnemyRig, simplifyEndlessEnemySurfaces } from '../rigs/enemyBuilders';
import { poseRun } from '../rigs/poses';
import { assertMatchConfig, assertOnlineConfig } from './MatchConfig';
import { createMatchState, digestMatchState, fightStats, syncMatchState } from './MatchState';
import {
  advanceBossRush, advanceRoad, beginBossRush, beginRoad, bossRushLegs, planBossRushLeg, planEndless,
  planQuick, planRoadLeg, planWild, wildUnlockLevel, type ModeRequest,
} from './modePlans';
import { bossVictory } from './bossVictory';
import { fightOutcome, runOutcome } from './outcome';
import { timedPlacements } from './rules';
import { buildIntentSources } from './sources';
import { endlessLaunchBonus, endlessProfile, endlessRosterThreat, endlessStockBonus, generateEndlessWave, generateWave, waveEnemyPool } from './waves';

const request: ModeRequest = {
  characterId: 'volt', weaponId: 'rustyPistol', seed: 13,
  access: {
    unlockedFighterIds: CHARACTERS.map(({ id }) => id),
    ownedWeaponIds: WEAPONS.map(({ id }) => id),
    unlockedStageIds: STAGES.map(({ id }) => id),
    highestLevelBeaten: 16,
    bossesBeaten: ['skeletonKing', 'giantGhost', 'giantEagle', 'lavaGolem'],
  },
};

const quick = () => planQuick({ ...request, stageId: 'rooftop', stocks: 3, crates: false, opponents: [5] });

test('match config rejects out-of-range rules, invalid levels and CPU levels', () => {
  const match = quick();
  for (const rules of [
    { startDamage: -1 }, { gravityScale: 0.59 }, { gravityScale: 1.21 }, { crateInterval: 0 },
    { startingStocks: [1] }, { startingStocks: [1, 0] }, { powerup: 'healOrb' }, { powerup: 'shieldBubble' }, { bossHealthScale: 1.51 }, { endless: true },
    { timeLimitFrames: 0 }, { timeLimitFrames: 2.5 },
  ] as const) {
    assert.throws(() => assertMatchConfig({ ...match, rules }));
  }
  assert.throws(() => assertMatchConfig({ ...match, players: [{ ...match.players[0]!, cpuLevel: 10 }] }));
  const endless = planEndless({ ...request, stageId: 'rooftop' });
  assert.throws(() => assertMatchConfig({ ...endless, levelId: 1 }));
  assert.doesNotThrow(() => assertMatchConfig(endless));
  assert.doesNotThrow(() => assertMatchConfig({ ...match, rules: { startingStocks: [2, 1] } }));
});

test('online config refuses each local-only field independently', () => {
  const match = quick();
  match.rules = undefined;
  match.players[1]!.cpuLevel = undefined;
  assert.doesNotThrow(() => assertOnlineConfig(match));
  for (const invalid of [
    { ...match, rules: {} },
    { ...match, level: planEndless({ ...request, stageId: 'rooftop' }).level },
    { ...match, players: [{ ...match.players[0]!, cpuLevel: 1 }] },
    { ...match, players: [{ ...match.players[0]!, skin: '' }] },
  ]) assert.throws(() => assertOnlineConfig(invalid), /cannot use local match settings/);
});

test('local builders use fresh CPU sources, reject locked stages and seat partners together', () => {
  const match = planQuick({ ...request, stageId: 'rooftop', stocks: 1, crates: true, opponents: [2, 6], teams: { partner: 8 } });
  assert.deepEqual(match.players.map(({ teamId, cpuLevel }) => [teamId, cpuLevel]), [[1, undefined], [1, 8], [2, 2], [2, 6]]);
  assert.throws(() => planQuick({ ...request, stageId: 'locked', stocks: 1, crates: false, opponents: [2] }));
  const source = {} as Parameters<typeof buildIntentSources>[1];
  const first = buildIntentSources(match, source);
  const second = buildIntentSources(match, source);
  assert.equal(first[0], source);
  assert.notEqual(first[1], second[1]);
  assert.notEqual(first[1], first[2]);
});

test('time ties use remaining stocks, then lower damage, then slot', () => {
  assert.deepEqual(timedPlacements([
    { stocks: 1, damage: 0 }, { stocks: 2, damage: 45 }, { stocks: 2, damage: 15 }, { stocks: 2, damage: 15 },
  ]), [2, 3, 1, 0]);
});

test('match stats survive a snapshot and affect the state digest', () => {
  const state = createMatchState(2, 5, 600);
  Object.assign(state, { fightFrames: 76, wavesCleared: 4, bossDefeated: true, timeLeft: 524 });
  Object.assign(state.slots[1]!, { damageDealt: 13.7, damageTaken: 8, stocksLost: 1, kos: 2, mobKos: 3, ringOutsTop: 1 });
  const io = new StateIO();
  syncMatchState(state, io);
  io.beginRead();
  const restored = createMatchState(2, 5);
  syncMatchState(restored, io);
  assert.deepEqual(restored, state);
  const digests = [state, restored].map((entry) => {
    const out: number[] = [];
    digestMatchState(entry, out);
    return out;
  });
  assert.deepEqual(digests[0], digests[1]);
  assert.equal(fightStats(restored).slots[1]!.damageDealt, 13.7);
});

test('road repeats losses, keeps its draw and clamps skill in tenths', () => {
  const road = { ...request, difficulty: 'hard' } as const;
  const initial = beginRoad(road);
  const first = planRoadLeg(road, initial);
  const lost = advanceRoad(initial, false, 2, ['grim']);
  assert.deepEqual(lost, { leg: 1, attempt: 1, skillX10: 55, previousOpponents: [] });
  assert.deepEqual(planRoadLeg(road, lost).players, first.players);
  assert.equal(advanceRoad(initial, true, 0, ['grim']).skillX10, 65);
  assert.equal(advanceRoad(initial, true, 1, []).skillX10, 62);
  assert.equal(advanceRoad({ ...initial, skillX10: 89 }, true, 0, []).skillX10, 90);
  assert.equal(advanceRoad({ ...initial, skillX10: 11 }, false, 2, []).skillX10, 10);
  assert.equal(planRoadLeg(road, { ...initial, leg: 6 }).level?.bossId, 'lavaGolem');
});

test('road fallback selects an unlocked fighter and consecutive duels draw different opponents', () => {
  const road = { ...request, difficulty: 'easy', access: { ...request.access,
    unlockedFighterIds: ['volt', 'grim', 'shade'], bossesBeaten: [] } } as const;
  const initial = beginRoad(road);
  const first = planRoadLeg(road, initial).players[1]!.characterId;
  const second = planRoadLeg(road, advanceRoad(initial, true, 0, [first])).players[1]!.characterId;
  assert.notEqual(first, second);
  assert.equal(planRoadLeg(road, { ...initial, leg: 5 }).players[1]!.characterId, 'grim');
  assert.equal(planRoadLeg(road, { ...initial, leg: 6 }).players[1]!.cpuLevel, 4);
});

test('endless waves spend their full budget and group every fifth wave', () => {
  const pool = waveEnemyPool(16);
  const costs = new Map(pool.map(({ enemyId, cost }) => [enemyId, cost]));
  assert.equal(costs.get('skeleton'), 1);
  assert.equal(costs.get('ghost'), 2);
  assert.equal(costs.get('miniEagle'), 3);
  assert.equal(costs.get('magmaSlime'), 4);
  for (let wave = 1; wave <= 30; wave++) {
    const first = generateWave(42, wave, pool);
    assert.deepEqual(first, generateWave(42, wave, pool));
    const budget = first.enemies.reduce((sum, { enemyId, count }) => sum + costs.get(enemyId)! * count, 0);
    assert.equal(budget, 4 + 2 * wave);
    if (wave % 5 === 0) assert.equal(first.enemies.length, 1);
  }
  assert.deepEqual(Array.from({ length: 30 }, (_, i) => i + 1).filter(endlessStockBonus), [10, 20, 30]);
});

test('Endless keeps the opening waves and increases pressure', () => {
  const tuning = MODE_TUNING.endless;
  const early = endlessProfile(3);
  const late = endlessProfile(25);
  const pool = waveEnemyPool(16);
  for (let wave = 1; wave <= 3; wave++) {
    assert.deepEqual(generateEndlessWave(42, wave, pool), generateWave(42, wave, pool));
    const profile = endlessProfile(wave);
    assert.equal(profile.damage, 1);
    assert.equal(profile.weight, 1);
    assert.equal(profile.speed, 1);
  }
  assert.ok(late.damage > early.damage && late.weight > early.weight && late.speed > early.speed);
  assert.ok(late.activeLimit > early.activeLimit && late.activeLimit <= tuning.activeLimit);
  assert.ok(late.stagger < early.stagger && late.recovery < early.recovery);
  assert.equal(endlessProfile(200).speed, tuning.maxSpeedScale);
  assert.deepEqual([1, 4, 11, 100].map((wave) => endlessProfile(wave).tier), [1, 2, 3, 3]);
});

test('Endless budgets level off and event waves bring one large group of unlocked enemies', () => {
  const tuning = MODE_TUNING.endless;
  for (const level of [2, 5, 9, 16]) {
    const pool = waveEnemyPool(level);
    const costs = new Map(pool.map(({ enemyId, cost }) => [enemyId, cost]));
    for (let wave = 4; wave <= 40; wave++) {
      const draw = generateEndlessWave(42, wave, pool);
      assert.deepEqual(draw, generateEndlessWave(42, wave, pool));
      assert.ok(draw.enemies.every(({ enemyId, count }) => costs.has(enemyId) && Number.isInteger(count) && count > 0));
      if (wave % tuning.groupEvery === 0) {
        assert.equal(draw.enemies.length, 1);
        assert.ok(draw.enemies[0]!.count >= tuning.event.minGroup && draw.enemies[0]!.count <= tuning.event.maxGroup);
      } else {
        const cost = draw.enemies.reduce((sum, entry) => sum + costs.get(entry.enemyId)! * entry.count, 0);
        assert.ok(cost <= tuning.maxBudget);
      }
    }
  }
});

test('walk-off launches grow after the opening and late waves keep gaining damage', () => {
  for (const wave of [1, 2, 3]) {
    assert.equal(endlessLaunchBonus(wave, 'ghostship'), 0);
    assert.equal(endlessLaunchBonus(wave, 'finale'), 0);
  }
  const walkOff = endlessProfile(8, endlessLaunchBonus(8, 'ghostship'));
  const normal = endlessProfile(8);
  assert.ok(walkOff.launch > normal.launch);
  assert.equal(walkOff.damage, normal.damage);
  assert.ok(endlessLaunchBonus(19, 'finale') > 0);
  assert.equal(endlessLaunchBonus(19, 'peak'), 0);
  const late = endlessProfile(MODE_TUNING.endless.finalThreatWave);
  const later = endlessProfile(MODE_TUNING.endless.finalThreatWave + 20);
  assert.ok(later.damage > late.damage && later.launch > late.launch);
  assert.equal(later.speed, late.speed);
  assert.equal(later.recovery, late.recovery);
});

test('short rosters escalate after the opening and only on their affected stages', () => {
  const starter = waveEnemyPool(2);
  const compact = waveEnemyPool(8);
  const full = waveEnemyPool(16);
  for (const wave of [1, 2, 3, 4, 5]) assert.equal(endlessRosterThreat(wave, starter), 0);
  assert.equal(endlessRosterThreat(16, compact), 0);
  assert.equal(endlessRosterThreat(16, full), 0);
  assert.ok(endlessRosterThreat(16, starter) > endlessRosterThreat(8, starter));
  assert.ok(endlessLaunchBonus(16, 'graveyard', starter) > endlessLaunchBonus(16, 'graveyard', full));
  assert.ok(endlessLaunchBonus(16, 'cavern', compact) > endlessLaunchBonus(16, 'cavern', full));
  assert.equal(endlessLaunchBonus(16, 'rooftop', compact), endlessLaunchBonus(16, 'rooftop', full));
});

test('the starter Cavern weariness weight survives a snapshot and still resets on reuse', () => {
  const mob = new Mob(enemyById('skeleton'));
  const registry = new SimRegistry();
  const io = new StateIO();
  try {
    mob.setEndlessWave(8);
    const fresh = mob.weight;
    const scale = MODE_TUNING.endless.starterRoster.cavernWeightScale;
    mob.tireFromLongWave(scale);
    const expected = fresh * scale;
    assert.equal(mob.weight, expected);
    mob.syncState(io, registry);
    mob.setEndlessWave(8);
    assert.equal(mob.weight, fresh);
    io.beginRead();
    mob.syncState(io, registry);
    assert.equal(mob.weight, expected);
  } finally {
    mob.dispose();
  }
});

test('ten skeletons fill all six opening slots and resume spawning after a KO', () => {
  const level = planEndless({ ...request, stageId: 'rooftop' }).level!;
  const mobs: Mob[] = [];
  const spawner = new WaveSpawner(level, [{ x: 0, y: 0 }], (id) => mobs.push(new Mob(enemyById(id))),
    undefined, () => ({ delay: 0, enemies: [{ enemyId: 'skeleton', count: 10 }] }));
  const ctx = {} as WorldCtx;
  const step = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      spawner.stepMobs(mobs, ctx);
      spawner.update(1 / 60);
    }
  };
  try {
    step(500);
    assert.equal(mobs.filter(({ alive }) => alive).length, 6);
    assert.equal(spawner.pendingSpawns, 4);
    mobs[0]!.alive = false;
    step(90);
    assert.equal(mobs.filter(({ alive }) => alive).length, 6);
    assert.equal(spawner.pendingSpawns, 3);
  } finally {
    for (const mob of mobs) mob.dispose();
  }
});

test('each wave enemy reduces draw calls while preserving its posed bounds and ink', () => {
  for (const enemy of ENEMIES) {
    const rig = buildEnemyRig(enemy);
    const read = (batched: boolean) => {
      let calls = 0;
      let triangles = 0;
      const bounds = new THREE.Box3();
      const point = new THREE.Vector3();
      rig.root.updateMatrixWorld(true);
      rig.root.traverseVisible((node) => {
        if (!(node instanceof THREE.Mesh) || node.userData.outlineHull) return;
        if (batched ? node.layers.mask === 0 : node.name === 'wave-surface-batch') return;
        const positions = node.geometry.getAttribute('position');
        calls++;
        triangles += (node.geometry.index?.count ?? positions.count) / 3;
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i);
          if (node instanceof THREE.SkinnedMesh) node.applyBoneTransform(i, point);
          bounds.expandByPoint(point.applyMatrix4(node.matrixWorld));
        }
      });
      return { calls, triangles, bounds };
    };
    const readInk = () => rig.root.children.find((node) => node.userData.outlineHull) as THREE.SkinnedMesh;
    const ink = readInk();
    const triangles = ink.geometry.index!.count;
    const disposeBatches = batchWaveMobSurfaces(rig.root);
    try {
      for (const facing of [1, -1] as const) {
        rig.setPose(poseRun(facing === 1 ? 0.16 : 0.42, 1), 1);
        rig.setFacing(facing);
        rig.update(0.4);
        const before = read(false);
        const after = read(true);
        assert.ok(after.calls < before.calls, enemy.id);
        assert.equal(after.triangles, before.triangles, enemy.id);
        assert.ok(after.bounds.min.distanceTo(before.bounds.min) < 0.00001, enemy.id);
        assert.ok(after.bounds.max.distanceTo(before.bounds.max) < 0.00001, enemy.id);
        assert.equal(readInk(), ink, enemy.id);
        assert.equal(ink.geometry.index!.count, triangles, enemy.id);
      }
      if (['skeleton', 'captain', 'ghost'].includes(enemy.id)) {
        let separateSkins = 0;
        rig.root.traverse((node) => {
          if (node instanceof THREE.SkinnedMesh && node !== ink && node.name !== 'wave-surface-batch' && node.layers.mask) separateSkins++;
        });
        assert.equal(separateSkins, 0, enemy.id);
      }
    } finally {
      disposeBatches();
      rig.dispose();
    }
  }
});

test('small rounds use fewer surface triangles at tier three', () => {
  for (const id of ['skeleton', 'captain', 'slime', 'ghost']) {
    const rig = buildEnemyRig(enemyById(id));
    const triangles = () => {
      let count = 0;
      rig.root.traverse((node) => {
        if (node instanceof THREE.Mesh && !node.userData.outlineHull) count += node.geometry.index?.count ?? node.geometry.getAttribute('position').count;
      });
      return count;
    };
    try {
      const before = triangles();
      const restore = simplifyEndlessEnemySurfaces(rig.root, MODE_TUNING.endless.tiers[2].scale);
      try {
        assert.ok(triangles() < before, id);
      } finally {
        restore();
      }
    } finally {
      rig.dispose();
    }
  }
});

test('wave view keeps unchanged matrices steady and refreshes moving parents and parts', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const joint = new THREE.Group();
  const surface = new THREE.Object3D();
  scene.add(root);
  root.add(joint);
  joint.add(surface);
  surface.position.x = 2;
  let refreshes = 0;
  const update = surface.updateMatrix.bind(surface);
  surface.updateMatrix = () => { refreshes++; update(); };
  cacheWaveMobMatrices(root);
  scene.updateMatrixWorld(true);
  assert.equal(refreshes, 1);
  scene.updateMatrixWorld(true);
  assert.equal(refreshes, 1);
  joint.position.x = 3;
  scene.updateMatrixWorld(true);
  assert.equal(surface.matrixWorld.elements[12], 5);
  scene.position.x = 4;
  scene.updateMatrixWorld(true);
  assert.equal(surface.matrixWorld.elements[12], 9);
  surface.position.x = 7;
  scene.updateMatrixWorld(true);
  assert.equal(surface.matrixWorld.elements[12], 14);
  assert.equal(refreshes, 2);
});

test('generated wave queue resumes after a snapshot and offers the next wave', () => {
  const level = planEndless({ ...request, stageId: 'rooftop' }).level!;
  const spawns: string[] = [];
  const spawner = new WaveSpawner(level, [{ x: 0, y: 0 }], (id) => spawns.push(id), undefined,
    (wave) => generateEndlessWave(13, wave, level.endlessEnemies!));
  let cleared = 0;
  spawner.onWaveCleared = () => { cleared++; };
  for (let frame = 0; frame < 120; frame++) spawner.update(1 / 60);
  const io = new StateIO();
  spawner.syncState(io);
  const run = () => {
    cleared = 0;
    spawns.length = 0;
    while (cleared === 0 && spawns.length < 25) spawner.update(1 / 60);
    return [...spawns];
  };
  const first = run();
  io.beginRead();
  spawner.syncState(io);
  assert.deepEqual(run(), first);
  assert.equal(spawner.currentWaveNumber, 2);
  assert.equal(spawner.totalWaves, 0);
});

test('boss rush carries stocks and frames and only a full roster gets the last boss twice', () => {
  assert.deepEqual(bossRushLegs(request).map(({ bossId }) => bossId),
    ['skeletonKing', 'giantGhost', 'giantEagle', 'lavaGolem', 'lavaGolem']);
  assert.equal(bossRushLegs({ ...request, access: { ...request.access, highestLevelBeaten: 12 } }).length, 3);
  const start = beginBossRush();
  const won = advanceBossRush(start, true, 2, 450, 5);
  assert.deepEqual(won, { bossesBeaten: 1, frames: 450, stocks: 3, ended: false });
  assert.deepEqual(advanceBossRush(won, false, 0, 100, 5), { bossesBeaten: 1, frames: 550, stocks: 0, ended: true });
  assert.equal(advanceBossRush(won, true, 5, 100, 5).stocks, 5);
  assert.equal(planBossRushLeg(request, { ...won, bossesBeaten: 4 }).rules?.bossHealthScale, 1.3);
});

test('wild fights use campaign stages, bosses and powerups already available at their unlock', () => {
  assert.equal(WILD_FIGHTS.length, 12);
  for (const wild of WILD_FIGHTS) {
    const unlock = wildUnlockLevel(wild);
    const stage = STAGES.find(({ id }) => id === wild.stageId)!;
    assert.ok(stage.unlockedAtStart || LEVELS.some(({ id, unlocks }) => id <= unlock && unlocks?.stageId === stage.id));
    if ('boss' in wild) assert.ok(LEVELS.some(({ id, bossId }) => id <= unlock && bossId === wild.boss));
    if ('powerup' in wild.rules) {
      const rules = wild.rules;
      // A fight may show a powerup before crates drop it (Rage Room is a first taste of Rage Mode).
      assert.ok(POWERUPS.some(({ id }) => id === rules.powerup));
    }
    assert.doesNotThrow(() => planWild({ ...request, wildId: wild.id, access: { ...request.access, highestLevelBeaten: unlock } }));
    if (unlock > 0) assert.throws(() => planWild({ ...request, wildId: wild.id,
      access: { ...request.access, highestLevelBeaten: unlock - 1 } }));
  }
});

test('run outcomes retain losing-leg rewards and total the stats from every fight', () => {
  const match = quick();
  const stats = fightStats(createMatchState(2, 3));
  const first = fightOutcome('road', match.players[0]!, { placements: [1, 0], goldBySlot: [27, 40], kosBySlot: [0, 0], stats });
  const second = { ...first, won: true, stats: { ...first.stats, frames: 90, damageDealt: 12, bossDefeated: true },
    goldEarned: 51, materialsEarned: { boneShard: 2 } };
  const end = runOutcome([first, second], true);
  assert.equal(first.won, false);
  assert.equal(end.goldEarned, 78);
  assert.deepEqual(end.materialsEarned, { boneShard: 2 });
  assert.equal(end.stats.frames, 90);
  assert.equal(end.stats.bossDefeated, true);
  assert.deepEqual(end.legs, [first, second]);
});

test('only the last won boss fight supplies a story, with the look from that fight', () => {
  const player = { ...quick().players[0]!, characterId: 'kaze', skin: 'kaze_leaf' };
  const victory = bossVictory('giantEagle', true, true, player);
  assert.equal(bossVictory(undefined, true, true, player), undefined);
  assert.equal(bossVictory('giantEagle', false, true, player), undefined);
  assert.equal(bossVictory('giantEagle', true, false, player), undefined);
  player.characterId = 'volt';
  player.skin = 'volt_pink';
  assert.deepEqual(victory, { bossId: 'giantEagle', characterId: 'kaze', skin: 'kaze_leaf' });
  const stats = fightStats(createMatchState(2, 3));
  const result = { levelId: 12, goldEarned: 50, materialsEarned: {}, stats };
  const win = fightOutcome('bossRush', player, { ...result, won: true, victory });
  const loss = fightOutcome('bossRush', player, { ...result, won: false });
  assert.deepEqual(runOutcome([loss, win], true).victory, victory);
  assert.equal(runOutcome([win, loss], false).victory, undefined);
});
