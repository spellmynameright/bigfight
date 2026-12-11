import assert from 'node:assert/strict';
import test from 'node:test';
import { AIR_CONTROL, FRICTION_GROUND } from '../config';
import { STAGES, stageById } from '../data/stages';
import type { Rect } from '../combat/types';
import type { ActiveHitbox } from '../combat/types';
import type { WorldCtx } from '../entities/Entity';
import { LavaGolem } from '../entities/bosses/LavaGolem';
import { simPhase } from '../net/simPhase';
import { buildColliders } from '../physics/collision';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { FIELD_MAX, footings, WarningList, windUp, type LandingStage, type WarningShape } from './warningMarks';

function stageOf(id: string): LandingStage {
  const def = stageById(id);
  return { colliders: buildColliders(def), blast: def.blast };
}

/** A world with only a stage in it; every hit box the boss puts out is kept. */
function world(stage: LandingStage, hits: Rect[]): WorldCtx {
  const stub: object = new Proxy(() => stub, { get: () => stub, apply: () => stub });
  return new Proxy({
    stage: { ...stage, respawnPoint: { x: 0, y: 0 } },
    players: [],
    nearestAlivePlayer: () => null,
    requestHitbox: (box: ActiveHitbox) => { hits.push({ ...box.worldRect() }); },
  }, { get: (target, key) => (key in target ? target[key as keyof typeof target] : stub) }) as unknown as WorldCtx;
}

const inside = (x: number, y: number, s: WarningShape) =>
  Math.abs(x - s.x) <= s.w / 2 + 1e-6 && Math.abs(y - s.y) <= s.h / 2 + 1e-6;

type Charging = {
  phase: string;
  rampageDir: 1 | -1;
  facing: 1 | -1;
  collectWarnings(list: WarningList, stage: LandingStage): void;
  enterRampageTelegraph(): void;
};

/**
 * Runs the golem's rampage from where he stands, as the fight runs it (his own update, then the
 * physics), and returns the marks shown at its start and every hit box it put out.
 */
function rampage(stage: LandingStage, x: number, y: number, dir: 1 | -1): { marks: WarningShape[]; hits: Rect[]; fell: boolean } {
  const golem = new LavaGolem(() => {}, () => null, () => {});
  // Below 40% health the rampage is in his rotation; the test starts it by hand.
  (golem as unknown as { damage: number }).damage = golem.defeatThreshold * 0.7;
  golem.body.pos.x = x;
  golem.body.pos.y = y;
  const g = golem as unknown as Charging;
  g.facing = dir;
  g.enterRampageTelegraph();
  const list = new WarningList();
  g.collectWarnings(list, stage);
  const marks = list.items.slice(0, list.count).map((s) => ({ ...s }));
  const hits: Rect[] = [];
  const ctx = world(stage, hits);
  const physics = new PhysicsWorld();
  let fell = false;
  for (let i = 0; i < 240 && (g.phase === 'rampageTelegraph' || g.phase === 'rampageActive'); i += 1) {
    golem.update(ctx, 1 / 60);
    physics.step([golem.body], stage.colliders, 1 / 60);
    if (golem.body.pos.y < y - 0.5) fell = true;
  }
  golem.dispose();
  return { marks, hits, fell };
}

test("the golem's rampage is marked over every box it hits, falling off a platform with him too", (t) => {
  simPhase.resimulating = true;
  let runs = 0;
  let falls = 0;
  let worst = 0;
  try {
    for (const def of STAGES) {
      const stage = stageOf(def.id);
      for (const floor of footings(stage, 3)) {
        for (const at of [0.2, 0.5, 0.8]) {
          for (const dir of [-1, 1] as const) {
            const x = floor.minX + (floor.maxX - floor.minX) * at;
            const { marks, hits, fell } = rampage(stage, x, floor.y, dir);
            const where = `${def.id}, floor at ${floor.y.toFixed(1)}, from ${x.toFixed(1)} going ${dir}`;
            assert.ok(marks.length > 0 && marks.length <= FIELD_MAX, `${where}: ${marks.length} marks`);
            if (hits.length === 0) continue;
            runs += 1;
            if (fell) falls += 1;
            // Every point of every hit box is inside a mark.
            for (const r of hits) {
              for (let u = 0; u <= 1; u += 0.125) {
                for (const v of [0, 0.25, 0.5, 0.75, 1]) {
                  const px = r.minX + (r.maxX - r.minX) * u;
                  const py = r.minY + (r.maxY - r.minY) * v;
                  assert.ok(marks.some((s) => inside(px, py, s)), `${where}: the hit at ${px.toFixed(2)}, ${py.toFixed(2)} is outside every mark`);
                }
              }
            }
            // And the marks are the hit: almost nothing marked is never hit.
            let marked = 0;
            let missed = 0;
            for (const s of marks) {
              for (let u = 0.02; u < 1; u += 0.04) {
                for (let v = 0.02; v < 1; v += 0.04) {
                  const px = s.x - s.w / 2 + s.w * u;
                  const py = s.y - s.h / 2 + s.h * v;
                  marked += 1;
                  if (!hits.some((r) => px >= r.minX - 1e-6 && px <= r.maxX + 1e-6 && py >= r.minY - 1e-6 && py <= r.maxY + 1e-6)) missed += 1;
                }
              }
            }
            // (A few steps in the air share one mark, whose corners reach a little past the boxes.)
            assert.ok(missed / marked < 0.1, `${where}: ${((missed / marked) * 100).toFixed(1)}% of the marked ground is never hit`);
            worst = Math.max(worst, missed / marked);
          }
        }
      }
    }
  } finally {
    simPhase.resimulating = false;
  }
  assert.ok(runs > 40, `${runs} rampages checked`);
  assert.ok(falls > 5, `${falls} of them ran off a platform and fell`);
  t.diagnostic(`${runs} rampages, ${falls} falling; at most ${(worst * 100).toFixed(1)}% of a mark is never hit`);
});

test('a boss winding up slows sideways as a fighter does: on the ground until it is falling, in the air from then, on the ground again once it lands', () => {
  const stage = stageOf('rooftop');
  const step = 1 / 60;
  const floor = footings(stage, 3).reduce((a, b) => (b.maxX - b.minX > a.maxX - a.minX ? b : a));
  // Far past the stage's side: nothing under it, so it falls the whole time.
  const off = windUp(floor.maxX + 40, floor.y + 30, 10, -1, false, 1, 1, 0.8, 3, 20, stage.colliders);
  // Its first step is in its ground state (it was not jumping or falling), every step after in its fall.
  const airborne = 10 - FRICTION_GROUND * step - 19 * AIR_CONTROL * step;
  assert.ok(Math.abs(off.vx - airborne) < 1e-9, `falling: ${off.vx.toFixed(4)}, as a fighter ${airborne.toFixed(4)}`);
  // Already in its jump, rising: the air's slowing from the first step.
  const up = windUp(floor.maxX + 40, floor.y + 30, 10, 12, true, 1, 1, 0.8, 3, 10, stage.colliders);
  assert.ok(Math.abs(up.vx - (10 - 10 * AIR_CONTROL * step)) < 1e-9, `rising: ${up.vx.toFixed(4)}`);
  // Falling onto the floor: once it is down, the ground's slowing stops it far sooner than the air's would.
  const mid = (floor.minX + floor.maxX) / 2;
  const down = windUp(mid, floor.y + 0.5, 12, -1, true, 1, 1, 0.8, 3, 40, stage.colliders);
  assert.ok(Math.abs(down.y - floor.y) < 1e-6, `landed on the floor (${down.y.toFixed(3)})`);
  assert.equal(down.vx, 0, 'stopped by the ground');
  const inAir = 12 - 40 * AIR_CONTROL * step;
  assert.ok(inAir > 0, 'the air alone would not have stopped it');
});
