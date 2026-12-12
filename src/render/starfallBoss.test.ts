import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Scene } from 'three';
import { framesFrozen, hitstopFor, HitResolver } from '../combat/HitResolver';
import type { ActiveHitbox, Rect } from '../combat/types';
import { TIMESTEP } from '../config';
import { events } from '../core/events';
import { createSimRngSet } from '../core/rng';
import { characterById, CHARACTERS } from '../data/characters';
import { bossById } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { powerupById } from '../data/powerups';
import { stageById } from '../data/stages';
import { weaponById } from '../data/weapons';
import type { WorldCtx } from '../entities/Entity';
import { Fighter } from '../entities/Fighter';
import { Player } from '../entities/Player';
import { ProjectileManager } from '../entities/Projectile';
import { bloomScore } from '../entities/bosses/BellBloom';
import { attack, Encounter, type Score } from '../entities/bosses/Encounter';
import { crabScore } from '../entities/bosses/GaleCrab';
import { LavaGolem } from '../entities/bosses/LavaGolem';
import { owlScore } from '../entities/bosses/OrbitOwl';
import { BOSS_CLASSES } from '../entities/bosses/roster';
import { NetIntentSource } from '../net/inputCodec';
import { simPhase } from '../net/simPhase';
import { SimRegistry, StateIO } from '../net/snapshots';
import { Body } from '../physics/Body';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { buildColliders, type StageColliders } from '../physics/collision';
import { FIELD_MAX, FIGHTER_HALF_W, FIGHTER_TALL, WarningList, type WarningShape } from './warningMarks';

const fights = [
  { id: 'galeCrab', score: crabScore, half: 13, bulk: 3.5 },
  { id: 'bellBloom', score: bloomScore, half: 14, bulk: 2.7 },
  { id: 'orbitOwl', score: owlScore, half: 13.5, bulk: 3.2 },
] as const;

const target = (x: number, y = 0) => ({ alive: true, body: { pos: { x, y } } });
const physics = new PhysicsWorld();
const list = new WarningList();
function marks(e: Encounter) {
  list.reset();
  e.warnings(list);
  assert.ok(list.count <= FIELD_MAX);
  return list.items.slice(0, list.count).map(s => ({ ...s }));
}

function contains(s: WarningShape, r: Rect) {
  return s.kind === 'zone' && r.minX >= s.x - s.w / 2 - 1e-6 && r.maxX <= s.x + s.w / 2 + 1e-6
    && r.minY >= s.y - s.h / 2 - 1e-6 && r.maxY <= s.y + s.h / 2 + 1e-6;
}

function floor(half: number): StageColliders {
  return {
    solids: [{ minX: -half, maxX: half, minY: -1, maxY: 0 }],
    oneWays: [{ minX: -5, maxX: 5, y: 3.4 }],
  };
}

test('each committed swing stays inside its first warning and leaves the green pads clear', () => {
  let previous = bossById('lavaGolem').defeatThreshold;
  for (const { id, score, half, bulk } of fights) {
    const def = bossById(id);
    assert.ok(def.defeatThreshold > previous);
    previous = def.defeatThreshold;
    for (const [tier, hp] of [1, 0.54, 0.24].entries()) {
      const moves = score(tier, 0);
      if (tier) assert.ok(moves.length > score(tier - 1, 0).length);
      for (const x of [-half, -6, 0, 6, half]) {
        const body = new Body(0.42 * bulk, def.scale * 1.8);
        body.pos.y = 9;
        const colliders = floor(half);
        const e = new Encounter(score);
        const player = target(x, x === 6 ? 5.9 : 0);
        let shown: WarningShape[] = [];
        let strikes = 0;
        let rests = 0;
        for (let f = 0; f < 1600 && strikes <= moves.length; f++) {
          e.step(body, colliders, [player], hp);
          physics.step([body], colliders, TIMESTEP);
          assert.ok(Math.abs(body.pos.x) <= half && body.pos.y >= -1e-6, id);
          const b = e.beat;
          if (!b) continue;
          const shapes = marks(e);
          if (e.phase === 'recover') {
            assert.equal(shapes.length, 0);
            rests++;
          } else if (e.phase === 'warn') {
            if (e.age === 0) {
              shown = shapes;
              player.body.pos.x *= -1;
              assert.ok(b.warn >= 30 && shapes.some(s => s.kind === 'zone'), b.attack.id);
              if (b.safePads) assert.ok(shapes.some(s => s.kind === 'safe'), b.attack.id);
            }
            assert.deepEqual(shapes.map(s => s.x), shown.map(s => s.x), 'running after lock cannot drag the warning');
          } else {
            if (e.age === 0) strikes++;
            for (const h of b.hits) {
              if (e.age < (h.delay ?? 0)) continue;
              const p = { x: 0, y: 0 };
              e.strikePosition(h, p);
              const r = { minX: p.x - h.w / 2, maxX: p.x + h.w / 2, minY: p.y - h.h / 2, maxY: p.y + h.h / 2 };
              assert.ok(shown.some(s => contains(s, r)), b.attack.id);
              assert.ok(shapes.some(s => contains(s, r)), b.attack.id);
              for (const s of shown.filter(s => s.kind === 'safe')) {
                assert.ok(Math.abs(s.x - p.x) + 1e-6 >= (s.w + h.w) / 2 + FIGHTER_HALF_W, b.attack.id);
              }
            }
          }
        }
        assert.equal(strikes, moves.length + 1, id);
        assert.ok(rests >= 35, id);
      }
    }
  }
});

test('crossing the final threshold preserves the last warning and brings the eclipse on the next beat', () => {
  const e = new Encounter(owlScore);
  const body = new Body(1.34, 5.22);
  const stage = floor(13.5);
  const players = [target(-5)];
  for (let i = 0; i < 100; i++) {
    e.step(body, stage, players, 1);
    physics.step([body], stage, TIMESTEP);
  }
  assert.equal(e.beat?.attack.id, 'orbitOwlDive');
  const first = e.beat;
  for (let i = 0; i < 150 && e.beat === first; i++) {
    e.step(body, stage, players, 0.24);
    physics.step([body], stage, TIMESTEP);
  }
  assert.equal(e.beat?.attack.id, 'orbitOwlEclipse');
});

test('direct attacks reach every co-op slot even when the combo length divides evenly by party size', () => {
  for (const { score, id } of fights) {
    for (const size of [2, 3, 4]) {
      const party = [-7, 6, -4, 3].slice(0, size).map(x => target(x));
      const stage = floor(13);
      const body = new Body(1.3, 5);
      const e = new Encounter(score);
      const aimed: number[] = [];
      for (let i = 0; i < 2000 && aimed.length < size; i++) {
        e.step(body, stage, party, 0.5);
        physics.step([body], stage, TIMESTEP);
        if (e.phase === 'warn' && e.age === 0 && /Slam|Toll|Dive/.test(e.beat!.attack.id)) {
          aimed.push(Math.round(e.beat!.hits[0]!.x));
        }
      }
      assert.deepEqual(aimed, party.map(p => p.body.pos.x), id);
    }
  }
});

test('every fighter can run clear of the fastest directed hits after twelve frames of reaction', () => {
  const previous = simPhase.resimulating;
  simPhase.resimulating = true;
  const manager = new ProjectileManager(new Scene());
  try {
    for (const def of CHARACTERS) {
      const p = new Fighter(def, 'player');
      try {
        for (const { score, half, bulk } of fights) {
          const e = new Encounter(score);
          const body = new Body(0.42 * bulk, 5);
          const stage = floor(half);
          const ctx = world(stage, [], manager, [p]);
          p.koReset({ x: 5, y: 0 });
          p.intents.moveX = 0;
          let dodged = false;
          for (let f = 0; f < 400; f++) {
            e.step(body, stage, [p], 0.2);
            const b = e.beat;
            const aimed = b && /Slam|Toll|Dive/.test(b.attack.id);
            if (aimed && e.phase === 'warn' && e.age === 12) p.intents.moveX = 1;
            if (p.body.pos.x > 9) p.intents.moveX = 0;
            p.update(ctx, TIMESTEP);
            physics.step([body, p.body], stage, TIMESTEP);
            p.afterPhysics(ctx);
            if (!aimed || e.phase !== 'strike') continue;
            for (const h of b.hits) {
              if (e.age < (h.delay ?? 0)) continue;
              const point = { x: 0, y: 0 };
              e.strikePosition(h, point);
              const rect = p.hurtbox.rect();
              assert.ok(rect.minX >= point.x + h.w / 2 || rect.maxY <= point.y - h.h / 2,
                def.name + ' could not clear ' + b.attack.id);
            }
            if (e.age === b.live - 1) {
              dodged = true;
              break;
            }
          }
          assert.ok(dodged && p.body.maxX < half);
        }
      } finally {
        p.dispose();
      }
    }
  } finally {
    manager.dispose();
    simPhase.resimulating = previous;
  }
});

test('the bells rotate by living slot, keep time, skip a KO and wait an extra half beat before the peal', () => {
  const body = new Body(1.1, 4.86);
  const players = [-8, 1, 8].map(x => target(x));
  const e = new Encounter(bloomScore);
  const strikes: number[] = [];
  const xs: number[] = [];
  const stage = floor(14);
  for (let f = 0; f < 600 && strikes.length < 4; f++) {
    e.step(body, stage, players, 1);
    physics.step([body], stage, TIMESTEP);
    if (e.phase !== 'strike' || e.age !== 0) continue;
    strikes.push(f);
    xs.push(e.beat!.hits[0]!.x);
    if (strikes.length === 1) players[1]!.alive = false;
    if (strikes.length === 2) players[1]!.alive = true;
  }
  assert.equal(strikes[1]! - strikes[0]!, 54);
  assert.equal(strikes[2]! - strikes[1]!, 81);
  assert.deepEqual(xs, [-8, -3.5, -8, 1]);
  e.reset();
  assert.deepEqual(marks(e), []);
  for (const p of players) p.alive = false;
  for (let f = 0; f < 200; f++) e.step(body, stage, players, 1);
  assert.equal(e.beat, null);
});

function sim(score: Score) {
  const e = new Encounter(score);
  const body = new Body(1.3, 5);
  body.pos.y = 8;
  const colliders = floor(13);
  const players = [target(-8), target(6, 3.4)];
  function step() {
    e.step(body, colliders, players, 0.23);
    physics.step([body], colliders, TIMESTEP);
    const values: number[] = [];
    e.digestInto(values);
    return { values, pos: { ...body.pos }, marks: marks(e), attack: e.beat?.attack.id };
  }
  function sync(io: StateIO) {
    body.syncState(io);
    e.syncState(io);
  }
  return { e, step, sync };
}

test('rollback in every phase restores the locked target, path, follow-up, marks and digest', () => {
  for (const { score } of fights) {
    const first = sim(score);
    const replay = sim(score);
    const io = new StateIO();
    const seen = new Set<string>();
    for (let i = 0; i < 900; i++) {
      first.step();
      const key = first.e.beat?.attack.id + first.e.phase;
      if (seen.has(key) || (first.e.beat && first.e.age !== 3)) continue;
      seen.add(key);
      io.beginWrite();
      first.sync(io);
      io.beginRead();
      replay.sync(io);
      assert.deepEqual(marks(replay.e), marks(first.e), key);
      const expected = Array.from({ length: 150 }, first.step);
      assert.deepEqual(Array.from({ length: 150 }, replay.step), expected, key);
      io.beginRead();
      first.sync(io);
    }
    assert.ok(seen.size >= 9);
  }
});

function world(colliders: StageColliders, hits: ActiveHitbox[], manager: ProjectileManager, players: Fighter[] = []): WorldCtx {
  return {
    stage: { colliders, blast: { left: -25, right: 25, top: 18, bottom: -10 }, respawnPoint: { x: 0, y: 8 } },
    players, rng: createSimRngSet(42), nearestAlivePlayer: () => players[0] ?? null,
    requestHitbox: box => hits.push(box),
    fireProjectile: (def, move, x, y, facing, faction, team, power) => manager.fire(def, x, y, facing, faction, team, power, move),
    get particles(): never { throw new Error('rollback emitted particles'); },
    get trails(): never { throw new Error('rollback drew trails'); },
  };
}

test('Bell Bloom warns and strikes through Giant Hammer swings with Frost Saber waves', t => {
  const previous = simPhase.resimulating;
  simPhase.resimulating = true;
  const boss = new BOSS_CLASSES.bellBloom(() => {}, () => null, () => {});
  const player = new Player(characterById('kaze'), new NetIntentSource());
  const manager = new ProjectileManager(new Scene());
  const hits: ActiveHitbox[] = [];
  const ctx = world(buildColliders(stageById('clockgarden')), hits, manager, [player]);
  const resolver = new HitResolver();
  let frame = 0;
  let active = 0;
  const moves: { phase: string; frame: number; active: number; steps: number }[] = [];
  const off = events.on('bossMove', m => {
    moves.push({ phase: m.phase, frame, active, steps: Math.round(m.seconds / TIMESTEP) });
  });
  try {
    const saber = weaponById('frostSaber');
    player.equipWeapon(saber, new Group());
    player.koReset({ x: -1.8, y: 0 });
    boss.koReset(ctx.stage.respawnPoint);
    const fighters = [player, boss];
    for (frame = 1; frame <= 375 && player.damage === 0; frame++) {
      // The L22 capture shows the powerup swinging every 24 steps, each with a freezing wave.
      if (frame === 49) player.applyPowerup(powerupById('giantHammer'));
      hits.length = 0;
      const stopped = boss.hitstopTimer > 0;
      if (!stopped && boss.state !== 'hitstun') active++;
      for (const fighter of fighters) fighter.update(ctx, TIMESTEP);
      manager.update(ctx, TIMESTEP, fighters);
      physics.step(fighters.filter(f => f.hitstopTimer <= 0).map(f => f.body), ctx.stage.colliders, TIMESTEP);
      for (const fighter of fighters) fighter.afterPhysics(ctx);
      manager.submitHitboxes(ctx);
      if (stopped) assert.ok(!hits.some(h => h.attacker === boss));
      resolver.beginStep();
      for (const box of hits) resolver.submit(box);
      const before = boss.damage;
      resolver.resolve(fighters);
      if (boss.damage !== before) {
        assert.equal(boss.damage - before, 20, 'hammer and wave both deal full damage');
        assert.equal(boss.hitstopTimer, hitstopFor(15));
        assert.equal(boss.state, 'hitstun');
        if (before === 0) assert.equal(boss.stateTime, -saber.slashWave!.attack.freezeTime!);
      }
    }
    assert.ok(boss.damage >= 100, 'sustained point-blank pressure');
    assert.deepEqual(moves.map(m => m.phase), ['warn', 'strike'], 'still waiting after ' + boss.damage + ' damage');
    assert.equal(moves[1]!.active - moves[0]!.active, moves[0]!.steps, 'full warning outside hitstop and stun');
    assert.equal(player.damage, 24, 'the first toll lands on the stationary attacker');
    t.diagnostic(`Warning at ${moves[0]!.frame}, toll at ${moves[1]!.frame}, ${boss.damage} damage taken`);
  } finally {
    off();
    boss.dispose();
    player.dispose();
    manager.dispose();
    simPhase.resimulating = previous;
  }
});

test('Starfall stagger resistance survives rollback and clears on a break or a boss recovery', () => {
  const previous = simPhase.resimulating;
  simPhase.resimulating = true;
  const players = [-4, 4].map(x => {
    const p = new Fighter(CHARACTERS[0]!, 'player');
    p.body.pos.x = x;
    return p;
  });
  const manager = new ProjectileManager(new Scene());
  const registry = new SimRegistry();
  const impact = { damage: 15, kb: 14, angleRad: 0, hitstun: 0.35, launched: false };
  try {
    for (const { id, half } of fights) {
      const boss = new BOSS_CLASSES[id](() => {}, () => null, () => {});
      const hits: ActiveHitbox[] = [];
      const ctx = world(floor(half), hits, manager, players);
      let recovering = false;
      const off = events.on('bossMove', m => { recovering = m.phase === 'recover'; });
      function step() {
        hits.length = 0;
        boss.update(ctx, TIMESTEP);
        if (boss.hitstopTimer <= 0) physics.step([boss.body], ctx.stage.colliders, TIMESTEP);
        boss.afterPhysics(ctx);
      }
      function hit() {
        boss.hitstopTimer = hitstopFor(impact.damage);
        boss.onHit(impact);
        return -boss.stateTime;
      }
      try {
        assert.equal(hit(), impact.hitstun, id);
        for (let i = 0; i < 24; i++) step();
        const io = new StateIO();
        boss.syncState(io, registry);
        for (let i = 0; i < 80; i++) step();
        assert.equal(hit(), impact.hitstun, id + ' takes full stun after a break');
        io.beginRead();
        boss.syncState(io, registry);
        function untilRecovery() {
          recovering = false;
          const trace: number[] = [];
          for (let i = 0; i < 900 && !recovering; i++) {
            if (i % 24 === 0) trace.push(hit());
            step();
            boss.digestInto(trace);
          }
          assert.ok(recovering && boss.hurtbox.enabled, id + ' must leave an opening');
          assert.equal(hit(), impact.hitstun, id + ' takes full stun at recovery');
          return trace;
        }
        const first = untilRecovery();
        // Seven frames of hitstop plus seventeen stunned leaves seven of the 24-step allowance.
        assert.equal(framesFrozen(first[0]!), 7, id);
        io.beginRead();
        boss.syncState(io, registry);
        assert.deepEqual(untilRecovery(), first, id);
      } finally {
        off();
        boss.dispose();
      }
    }
  } finally {
    for (const p of players) p.dispose();
    manager.dispose();
    simPhase.resimulating = previous;
  }
});

test('a chord keeps all rectangles through delayed resolution but hits each fighter only once, including after rollback', () => {
  const move = attack('chord', 'slam', 14, 10, 74);
  class Chord extends LavaGolem {
    protected override pattern(ctx: WorldCtx): void {
      for (const x of [-5, 5, 5.5]) this.submitBossHitbox(ctx, move, x, 1, 2, 2);
    }
  }
  const previous = simPhase.resimulating;
  simPhase.resimulating = true;
  const boss = new Chord(() => {}, () => null, () => {});
  const players = [-5, 5].map(x => {
    const p = new Fighter(CHARACTERS[0]!, 'player');
    p.body.pos.x = x;
    return p;
  });
  const manager = new ProjectileManager(new Scene());
  try {
    const hits: ActiveHitbox[] = [];
    const ctx = world(floor(13), hits, manager, players);
    const resolver = new HitResolver();
    const registry = new SimRegistry();
    for (const p of players) registry.register(p.id, p);
    boss.update(ctx, TIMESTEP);
    resolver.beginStep();
    for (const box of hits) resolver.submit(box);
    resolver.resolve(players);
    assert.deepEqual(players.map(p => p.damage), [14, 14]);
    const io = new StateIO(new ArrayBuffer(1024));
    const before: number[] = [];
    boss.syncState(io, registry);
    boss.digestInto(before);
    hits[0]!.alreadyHit.clear();
    const after: number[] = [];
    boss.digestInto(after);
    assert.notDeepEqual(before, after);
    io.beginRead();
    boss.syncState(io, registry);
    resolver.resolve(players);
    assert.deepEqual(players.map(p => p.damage), [14, 14]);
  } finally {
    boss.dispose();
    for (const p of players) p.dispose();
    manager.dispose();
    simPhase.resimulating = previous;
  }
});

test('both stellar volleys leave room for the tallest fighter and match the actual projectile boxes', () => {
  const previous = simPhase.resimulating;
  simPhase.resimulating = true;
  const manager = new ProjectileManager(new Scene());
  try {
    const { e, step } = sim(owlScore);
    let shown: WarningShape[] = [];
    let volleys = 0;
    let boxes = 0;
    const hits: ActiveHitbox[] = [];
    const ctx = world(floor(13), hits, manager);
    for (let f = 0; f < 1100; f++) {
      step();
      const b = e.beat;
      if (b?.shots && e.age === 0 && e.phase === 'warn') {
        shown = marks(e);
        const lanes = shown.filter(s => s.kind === 'zone');
        assert.equal(lanes.length, 3);
        for (let i = 1; i < lanes.length; i++) {
          assert.ok(lanes[i]!.y - lanes[i - 1]!.y - lanes[i]!.h > FIGHTER_TALL);
        }
      }
      if (b?.shots && e.phase === 'strike' && e.age === 0) {
        volleys++;
        for (const s of b.shots) manager.fire(s.def, s.x, s.y, s.dir, 'enemy', 0, 1, b.attack);
      }
      manager.update(ctx, TIMESTEP, []);
      hits.length = 0;
      manager.submitHitboxes(ctx);
      for (const box of hits) {
        boxes++;
        assert.ok(shown.some(s => contains(s, box.worldRect())));
        assert.equal(e.phase, 'strike');
      }
    }
    assert.ok(volleys >= 2 && boxes > 350);
  } finally {
    manager.dispose();
    simPhase.resimulating = previous;
  }
});

// Exercise the campaign's own factories, rigs, stages and snapshot wiring for every Starfall boss level.
for (const level of LEVELS) {
  const id = level.bossId;
  if (!id || !fights.some(f => f.id === id)) continue;
  test(level.name + ' replays the full fight from an active attack and pays 8% on ring-out', () => {
    const previous = simPhase.resimulating;
    simPhase.resimulating = true;
    const boss = new BOSS_CLASSES[id](() => {}, () => null, () => {});
    const player = new Fighter(CHARACTERS[0]!, 'player');
    const registry = new SimRegistry();
    registry.register(player.id, player);
    const manager = new ProjectileManager(new Scene());
    manager.registerNetIds(registry);
    try {
      const stage = stageById(level.stageId);
      const colliders = buildColliders(stage);
      const hits: ActiveHitbox[] = [];
      const ctx = world(colliders, hits, manager, [player]);
      ctx.stage = { ...stage, colliders };
      boss.koReset(stage.respawnPoint);
      boss.damage = boss.defeatThreshold * 0.8;
      function step() {
        hits.length = 0;
        boss.update(ctx, TIMESTEP);
        manager.update(ctx, TIMESTEP, []);
        physics.step([boss.body], colliders, TIMESTEP);
        boss.afterPhysics(ctx);
        manager.submitHitboxes(ctx);
        const digest: number[] = [];
        boss.digestInto(digest);
        manager.digestInto(digest);
        return { digest, rects: hits.map(h => ({ ...h.worldRect() })) };
      }
      for (let f = 0; f < 300 && !hits.length; f++) step();
      assert.ok(hits.length);
      hits[0]!.alreadyHit.add(player);
      const io = new StateIO(new ArrayBuffer(1024));
      boss.syncState(io, registry);
      manager.syncState(io, registry);
      const original = Array.from({ length: 700 }, step);
      io.beginRead();
      boss.syncState(io, registry);
      manager.syncState(io, registry);
      assert.deepEqual(Array.from({ length: 700 }, step), original);
      // Interrupt a melee attack. Shots already in flight can finish independently.
      for (let i = 0; i < 400 && !hits.some(h => h.attacker === boss); i++) step();
      assert.ok(hits.some(h => h.attacker === boss));
      boss.ringOutPenalty(0, stage.blast.top - 3);
      assert.ok(Math.abs(boss.hpFrac - 0.12) < 1e-6 && boss.alive);
      for (let i = 0; i < 60; i++) assert.equal(step().rects.length, 0);
    } finally {
      boss.dispose();
      player.dispose();
      manager.dispose();
      simPhase.resimulating = previous;
    }
  });
}

test('each Starfall boss enters on a rendered frame with the live fighter visuals enabled', () => {
  assert.equal(simPhase.resimulating, false);
  for (const { id, half } of fights) {
    const player = new Fighter(CHARACTERS[0]!, 'player');
    const boss = new BOSS_CLASSES[id](() => {}, () => null, () => {});
    const manager = new ProjectileManager(new Scene());
    try {
      const ctx = world(floor(half), [], manager, [player]);
      boss.body.pos.x = 3;
      boss.update(ctx, TIMESTEP);
      physics.step([boss.body], ctx.stage.colliders, TIMESTEP);
      boss.afterPhysics(ctx);
      assert.equal(boss.group.visible, true, id);
      assert.equal(boss.group.position.x, boss.body.pos.x, id);
    } finally {
      boss.dispose();
      manager.dispose();
      player.dispose();
    }
  }
});
