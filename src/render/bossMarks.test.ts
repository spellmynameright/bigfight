import assert from 'node:assert/strict';
import test from 'node:test';
import { stageById } from '../data/stages';
import type { ActiveHitbox, Rect } from '../combat/types';
import type { Boss } from '../entities/Boss';
import type { WorldCtx } from '../entities/Entity';
import { GiantEagle } from '../entities/bosses/GiantEagle';
import { GiantGhost } from '../entities/bosses/GiantGhost';
import { ProjectileManager } from '../entities/Projectile';
import type { AttackDef, ProjectileDef } from '../data/types';
import * as THREE from 'three';
import { LavaGolem } from '../entities/bosses/LavaGolem';
import { SkeletonKing } from '../entities/bosses/SkeletonKing';
import { simPhase } from '../net/simPhase';
import { buildColliders } from '../physics/collision';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { FIELD_MAX, inField, WarningList, type LandingStage, type WarningShape } from './warningMarks';

/** A shot that runs along a lane its warning drew (a ground wave, a beam), with the marks shown when it was fired. */
type LaneShot = { lane?: WarningShape[]; name?: string };

/**
 * A fight with only a stage, a player standing still at `x` and the boss: every hit box the boss
 * puts out is kept in `hits`, and every hit box of a shot along a drawn lane in `laneHits`.
 */
function world(stageId: string, x: number, y: number, hits: Rect[], laneHits: { rect: Rect; marks: WarningShape[]; name: string }[], marks: () => { shown: WarningShape[]; warned: string }, manager: ProjectileManager): { ctx: WorldCtx; stage: LandingStage; player: { body: { pos: { x: number; y: number } } } } {
  const def = stageById(stageId);
  const stage: LandingStage = { colliders: buildColliders(def), blast: def.blast };
  const player = {
    alive: true, slot: 0, teamId: 1, damage: 0, facing: 1,
    body: { pos: { x, y }, vel: { x: 0, y: 0 }, halfW: 0.4, height: 1.8, grounded: true },
  };
  const stub: object = new Proxy(() => stub, { get: () => stub, apply: () => stub });
  const ctx = new Proxy({
    stage: { ...def, ...stage, respawnPoint: { x: 0, y: 0 } },
    players: [player],
    nearestAlivePlayer: () => player,
    requestHitbox: (box: ActiveHitbox) => {
      const shot = box.attacker as unknown as LaneShot;
      if (shot.lane) laneHits.push({ rect: { ...box.worldRect() }, marks: shot.lane, name: shot.name! });
      else if (!('lane' in shot)) hits.push({ ...box.worldRect() });
    },
    fireProjectile: (def: ProjectileDef, attack: AttackDef, sx: number, sy: number, facing: 1 | -1, faction: 'enemy', teamId: number, power: number) => {
      manager.fire(def, sx, sy, facing, faction, teamId, power, attack);
      const active = (manager as unknown as { active: LaneShot[] }).active;
      const slot = active[active.length - 1]!;
      const now = marks();
      slot.lane = /Shockwave|SweepingBeam/.test(def.id) ? now.shown : undefined;
      slot.name = `${def.id} after ${now.warned}`;
    },
  }, { get: (target, key) => (key in target ? target[key as keyof typeof target] : stub) }) as unknown as WorldCtx;
  return { ctx, stage, player };
}

type Inner = { phase: string; damage: number; collectWarnings(list: WarningList, stage: LandingStage): void };

const covered = (x: number, y: number, marks: readonly WarningShape[]) =>
  marks.some((s) => Math.abs(x - s.x) <= s.w / 2 + 1e-6 && Math.abs(y - s.y) <= s.h / 2 + 1e-6);

const BOSSES: [string, string, () => Boss][] = [
  ['skeletonKing', 'graveyard', () => new SkeletonKing(() => {}, () => null, () => {})],
  ['giantGhost', 'ghostship', () => new GiantGhost(() => {}, () => null, () => {})],
  ['giantEagle', 'finale', () => new GiantEagle(() => {}, () => null, () => {})],
  ['lavaGolem', 'volcano', () => new LavaGolem(() => {}, () => null, () => {})],
];

test('every hit a boss puts out lands inside the marks it showed on every frame of its warning', (t) => {
  simPhase.resimulating = true;
  const attacks = new Map<string, number>();
  try {
    for (const [id, stageId, make] of BOSSES) {
      // The player on the floor at five places, and on the middle of every platform.
      const def = stageById(stageId);
      const spots: [number, number][] = [-9, -4, 0, 4, 9].map((x) => [x, Math.max(0, ...buildColliders(def).solids.filter((r) => x > r.minX && x < r.maxX).map((r) => r.maxY))]);
      for (const p of buildColliders(def).oneWays) spots.push([(p.minX + p.maxX) / 2, p.y]);
      // The boss from the floor, from each platform (a jump from a platform can land on another), and
      // dropping from high over the stage as it does when it comes back after a fall (it may wind up on the way down).
      const starts: [number, number][] = [[5, 3], [-5, 3], [2, 11], [-3, 14], ...buildColliders(def).oneWays.map((p): [number, number] => [(p.minX + p.maxX) / 2, p.y])];
      for (const [px, py] of spots) {
        for (const [hurt, [bx, by]] of [0, 0.7].flatMap((h) => starts.map((st) => [h, st] as const))) {
          if (bx === px && by === py) continue;
          const hits: Rect[] = [];
          const laneHits: { rect: Rect; marks: WarningShape[]; name: string }[] = [];
          const manager = new ProjectileManager(new THREE.Scene());
          let shown: WarningShape[] = [];
          // Every frame's marks through the warning: a mark is drawn every frame, so it must be right on every frame.
          let frames: { f: number; marks: WarningShape[] }[] = [];
          let warned = '';
          let lastWarned = '';
          const { ctx, stage } = world(stageId, px, py, hits, laneHits, () => ({ shown, warned: lastWarned }), manager);
          const boss = make();
          const inner = boss as unknown as Inner;
          inner.damage = boss.defeatThreshold * hurt;
          boss.body.pos.x = bx;
          boss.body.pos.y = by;
          const physics = new PhysicsWorld();
          const list = new WarningList();
          // Each hit after a warning is checked against the marks shown on every frame of it.
          for (let f = 0; f < 1800; f += 1) {
            const before = inner.phase;
            hits.length = 0;
            laneHits.length = 0;
            boss.update(ctx, 1 / 60);
            manager.update(ctx, 1 / 60, []);
            manager.submitHitboxes(ctx);
            physics.step([boss.body], stage.colliders, 1 / 60);
            boss.afterPhysics(ctx);
            // Past the blast line the fight takes him back to the sky; this world has no one to do it.
            if (boss.body.pos.y < stage.blast.bottom) break;
            list.reset();
            inner.collectWarnings(list, stage);
            const now = list.items.slice(0, list.count).map((s) => ({ ...s }));
            const where = `${id} on ${stageId}, player at ${px.toFixed(1)}, ${py.toFixed(1)}, boss from ${bx.toFixed(1)}, ${by.toFixed(1)}${hurt ? ', angry' : ''}, frame ${f}, ${before}`;
            assert.ok(list.count <= FIELD_MAX, `${where}: ${list.count} marks`);
            if (/Telegraph|Warn/.test(inner.phase)) {
              // A new warning (not the same one going on): a chained swoop's second warning starts afresh.
              if (!/Telegraph|Warn/.test(before) || warned !== inner.phase) frames = [];
              shown = now.filter((s) => inField(s.kind));
              frames.push({ f, marks: shown });
              warned = inner.phase;
              lastWarned = inner.phase;
              continue;
            }
            for (const { rect: whole, marks, name } of laneHits) {
              // Only what is inside the blast lines can reach anyone: a shot flying on past them has left the fight.
              const b = stage.blast;
              const r = { minX: Math.max(whole.minX, b.left), maxX: Math.min(whole.maxX, b.right), minY: Math.max(whole.minY, b.bottom), maxY: Math.min(whole.maxY, b.top) };
              if (r.minX >= r.maxX || r.minY >= r.maxY) continue;
              attacks.set(name, (attacks.get(name) ?? 0) + 1);
              for (let u = 0; u <= 1; u += 0.125) {
                for (const v of [0, 0.25, 0.5, 0.75, 1]) {
                  const x = r.minX + (r.maxX - r.minX) * u;
                  const y = r.minY + (r.maxY - r.minY) * v;
                  assert.ok(covered(x, y, marks), `${where}: ${name} reaches ${x.toFixed(2)}, ${y.toFixed(2)}, outside its lane: ${JSON.stringify(r)}; lane ${JSON.stringify(marks.map((m) => [+(m.x - m.w / 2).toFixed(2), +(m.x + m.w / 2).toFixed(2), +(m.y - m.h / 2).toFixed(2), +(m.y + m.h / 2).toFixed(2)]))}`);
                }
              }
            }
            for (const r of hits) {
              if (!warned) continue;
              attacks.set(`${id} ${warned}`, (attacks.get(`${id} ${warned}`) ?? 0) + 1);
              for (const { f: at, marks: seen } of frames) {
                for (let u = 0; u <= 1; u += 0.125) {
                  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
                    const x = r.minX + (r.maxX - r.minX) * u;
                    const y = r.minY + (r.maxY - r.minY) * v;
                    assert.ok(covered(x, y, seen), `${where}: its hit reaches ${x.toFixed(2)}, ${y.toFixed(2)}, outside the marks ${warned} showed on frame ${at}: hit ${JSON.stringify(r)}, marks ${JSON.stringify(seen.map((s) => [s.kind, +(s.x - s.w / 2).toFixed(2), +(s.x + s.w / 2).toFixed(2), +(s.y - s.h / 2).toFixed(2), +(s.y + s.h / 2).toFixed(2)]))}`);
                  }
                }
              }
            }
            if (!/Active|swoop$|jumpAir|jumpLand/.test(inner.phase)) warned = '';
          }
          boss.dispose();
          manager.dispose?.();
        }
      }
    }
  } finally {
    simPhase.resimulating = false;
  }
  t.diagnostic([...attacks].map(([k, n]) => `${k}: ${n} hit frames`).join('; '));
  for (const k of ['skeletonKingShockwaveProjectile after jumpTelegraph', 'lavaGolemShockwaveProjectile after eruptTelegraph', 'giantGhostSweepingBeamProjectile after beamWarn', 'skeletonKing slamTelegraph', 'skeletonKing sweepTelegraph', 'skeletonKing jumpTelegraph', 'giantEagle swoopWarn', 'lavaGolem punchTelegraph', 'lavaGolem rampageTelegraph']) {
    assert.ok((attacks.get(k) ?? 0) > 20, `${k} was seen and checked (${attacks.get(k) ?? 0} hit frames)`);
  }
});
