import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { events } from '../core/events';
import { STAGES, stageById } from '../data/stages';
import type { AttackDef, ProjectileDef } from '../data/types';
import { ProjectileManager } from '../entities/Projectile';
import type { WorldCtx } from '../entities/Entity';
import { LavaGolem } from '../entities/bosses/LavaGolem';
import { simPhase } from '../net/simPhase';
import { buildColliders } from '../physics/collision';
import { Fighter } from '../entities/Fighter';
import { CHARACTERS } from '../data/characters';
import { boxReach, DANGER, FIGHTER_HALF_W, FIGHTER_TALL, footings, INK_PX, markLook, PATCH_FLAT, POP, predictLanding, safeBadge, safeGaps, SAFE, SNAP_FROM, STREAK_SHARE, streakPhase, WarningList, type LandingStage } from './warningMarks';

const ATTACK: AttackDef = {
  id: 'test', damage: 1, baseKb: 1, kbGrowth: 0, angleDeg: 45, windup: 0, active: 0.1, recover: 0,
  hitbox: { x: 0, y: 0, w: 0, h: 0 }, sfx: 'hitLight', poseId: 'slam',
};

/** A world with only a stage in it: enough for shots to fly and land. */
function world(stage: LandingStage, manager: ProjectileManager): WorldCtx {
  // Anything else the world is asked for (particles, sounds, hit boxes) does nothing.
  const stub: object = new Proxy(() => stub, { get: () => stub, apply: () => stub });
  return new Proxy({
    stage: { ...stage, respawnPoint: { x: 0, y: 0 } },
    players: [],
    fireProjectile: (def: ProjectileDef, attack: AttackDef, x: number, y: number, facing: 1 | -1, faction: 'enemy', teamId: number, power: number) =>
      manager.fire(def, x, y, facing, faction, teamId, power, attack),
  }, { get: (target, key) => (key in target ? target[key as keyof typeof target] : stub) }) as unknown as WorldCtx;
}

/** Flies every shot the manager holds, as the fight does, and returns where each one burst. */
function flyAll(manager: ProjectileManager, ctx: WorldCtx, seconds: number): { x: number; y: number }[] {
  const bursts: { x: number; y: number }[] = [];
  const off = events.on('explosion', (e) => bursts.push({ x: e.pos.x, y: e.pos.y }));
  for (let i = 0; i < seconds * 60; i += 1) {
    manager.update(ctx, 1 / 60, []);
    manager.submitHitboxes(ctx);
  }
  off();
  return bursts;
}

function stageOf(id: string): LandingStage {
  const def = stageById(id);
  return { colliders: buildColliders(def), blast: def.blast };
}

test('a falling shot is marked where the fight really lands it, on every stage', () => {
  simPhase.resimulating = true;
  let checked = 0;
  try {
    for (const def of STAGES) {
      const stage = stageOf(def.id);
      for (const x of [-12, -6, -1.5, 0, 2.5, 7, 11]) {
        for (const [angleDeg, speed] of [[35, 9], [60, 13], [80, 17], [110, 15], [140, 11]] as const) {
          const manager = new ProjectileManager(new THREE.Scene());
          const ctx = world(stage, manager);
          const shot: ProjectileDef = { id: 'testRock', speed, angleDeg, gravityScale: 1, lifetime: 4, radius: 0.4, visual: 'orb', color: 0xffffff, explodeRadius: 2 };
          const y = 6;
          manager.fire(shot, x, y, 1, 'enemy', 0, 1, ATTACK);
          const real = flyAll(manager, ctx, 4.2);
          const angle = (angleDeg * Math.PI) / 180;
          const land = predictLanding(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, 1, 0.4, stage, shot.lifetime);
          if (!land) continue;
          checked += 1;
          assert.equal(real.length, 1, `${def.id} from ${x} at ${angleDeg} degrees: one burst`);
          assert.ok(Math.abs(real[0]!.x - land.x) < 0.01, `${def.id} from ${x} at ${angleDeg}: marked at x ${land.x.toFixed(2)}, lands at ${real[0]!.x.toFixed(2)}`);
          // The mark stands on the ground; the shot bursts at its own middle, one radius above it at most.
          assert.ok(real[0]!.y - land.y > -0.01 && real[0]!.y - land.y < 0.4 + 0.45, `${def.id} from ${x} at ${angleDeg}: mark at y ${land.y.toFixed(2)}, burst at ${real[0]!.y.toFixed(2)}`);
        }
      }
    }
  } finally {
    simPhase.resimulating = false;
  }
  assert.ok(checked > 150, `${checked} landings checked`);
});

test('the golem\'s eruption marks every meteor where it lands, and green only where none reaches', () => {
  simPhase.resimulating = true;
  try {
    const stage = stageOf('volcano');
    const floor = footings(stage, 4).sort((a, b) => (b.maxX - b.minX) - (a.maxX - a.minX))[0]!;
    let meteors = 0;
    const spots = Array.from({ length: 9 }, (_, i) => floor.minX + 2 + ((floor.maxX - floor.minX - 4) * i) / 8);
    for (const [x, hurt] of spots.flatMap((x) => [[x, 0], [x, 0.6]] as const)) {
      const golem = new LavaGolem(() => {}, () => null, () => {});
      // Past half health he throws one more meteor.
      (golem as unknown as { damage: number }).damage = golem.defeatThreshold * hurt;
      golem.body.pos.x = x;
      golem.body.pos.y = floor.y;
      const g = golem as unknown as { phase: string; collectWarnings(list: WarningList, stage: LandingStage): void; fireEruption(ctx: WorldCtx): void };
      g.phase = 'eruptTelegraph';
      const list = new WarningList();
      g.collectWarnings(list, stage);
      const shapes = list.items.slice(0, list.count);
      const domes = shapes.filter((s) => s.kind === 'dome');
      const safe = shapes.filter((s) => s.kind === 'safe');
      const manager = new ProjectileManager(new THREE.Scene());
      const ctx = world(stage, manager);
      g.fireEruption(ctx);
      const bursts = flyAll(manager, ctx, 4.2).filter((b) => b.y > floor.y - 5);
      assert.equal(domes.length, bursts.length, `golem at ${x}: ${domes.length} marks for ${bursts.length} meteor bursts`);
      for (const b of bursts) {
        assert.ok(domes.some((d) => Math.abs(d.x - b.x) < 0.01), `golem at ${x}: the meteor that burst at ${b.x.toFixed(2)} had a mark`);
      }
      assert.ok(safe.length > 0, `golem at ${x}: somewhere is shown safe`);
      meteors += bursts.length;
      // A fighter standing anywhere in a green box is out of every burst's hit box, as the fight tests it.
      for (const box of safe) {
        for (const b of bursts) {
          const reach = boxReach(b.y, 2.3, box.y);
          assert.ok(reach === 0 || Math.abs(b.x - box.x) >= reach + box.w / 2 - 1e-6,
            `golem at ${x}: the green box at ${box.x.toFixed(2)} (${box.w.toFixed(2)} wide) is in the burst at ${b.x.toFixed(2)}`);
        }
      }
      golem.dispose();
    }
    // Some meteors fly off the edge and never burst; they get no mark, which the count above checks.
    assert.ok(meteors > spots.length * (5 + 6) * 0.75, `${meteors} of ${spots.length * (5 + 6)} meteors landed and were checked`);
  } finally {
    simPhase.resimulating = false;
  }
});

test('gaps between bursts are kept only where a fighter fits', () => {
  assert.deepEqual(safeGaps([[2, 4], [5, 9]], 0, 12, 1.2), [[0, 2], [9, 12]]);
  assert.deepEqual(safeGaps([[-1, 13]], 0, 12, 1.2), []);
  assert.deepEqual(safeGaps([], 0, 12, 1.2), [[0, 12]]);
  assert.equal(boxReach(0, 2, 5), 0, 'a burst far below does not reach');
  assert.equal(boxReach(5 + FIGHTER_TALL + 2.5, 2, 5), 0, 'a burst high overhead does not reach');
  assert.equal(boxReach(5.5, 2, 5), 2 + FIGHTER_HALF_W, 'a burst at head height reaches its half width and a fighter\'s');
});

test('no safe gap ever lies inside a burst, however the bursts overlap', () => {
  assert.deepEqual(safeGaps([[0, 10], [2, 4]], 0, 14, 1.2), [[10, 14]], 'a small burst inside a big one');
  assert.deepEqual(safeGaps([[5, 9], [2, 6]], 0, 12, 1.2), [[0, 2], [9, 12]], 'bursts given out of order');
  const spans: [number, number][] = [[0, 10], [2, 4], [3, 12], [6, 7], [11, 13], [-2, 1]];
  for (const a of spans) {
    for (const b of spans) {
      for (const c of spans) {
        const danger = [a, b, c];
        for (const [from, to] of safeGaps(danger, -3, 15, 0.5)) {
          for (const [lo, hi] of danger) {
            assert.ok(to <= lo || from >= hi, `gap ${from}..${to} overlaps burst ${lo}..${hi} of ${JSON.stringify(danger)}`);
          }
        }
      }
    }
  }
});

test('the safe ground is worked out for the widest and tallest fighter', () => {
  let wide = 0;
  let tall = 0;
  for (const def of CHARACTERS) {
    const fighter = new Fighter(def, 'player');
    fighter.body.pos.x = 0;
    fighter.body.pos.y = 0;
    const rect = fighter.hurtbox.rect();
    wide = Math.max(wide, rect.maxX);
    tall = Math.max(tall, rect.maxY);
  }
  assert.ok(Math.abs(wide - FIGHTER_HALF_W) < 1e-9, `widest hurt box reaches ${wide}, marks use ${FIGHTER_HALF_W}`);
  assert.ok(Math.abs(tall - FIGHTER_TALL) < 1e-9, `tallest hurt box is ${tall}, marks use ${FIGHTER_TALL}`);
});

test('a landing is a flat patch lying on its floor, never a dome standing over it', () => {
  const list = new WarningList();
  for (const w of [0.8, 2, 4.5]) {
    list.reset();
    const look = markLook(list.add('dome', 3, 1.5, w, w / 2), true);
    assert.ok(look.shapeH <= w * PATCH_FLAT + 1e-9, `${w} wide: ${look.shapeH} deep`);
    // The patch's top edge is no higher above the floor than its own depth.
    assert.ok(look.y + look.shapeH / 2 - 1.5 <= look.shapeH, `its top ${look.y + look.shapeH / 2} over the floor at 1.5`);
    assert.ok(look.y - look.shapeH / 2 <= 1.5, 'and its bottom edge is at or below the floor line');
    assert.ok(look.w > w && look.h > look.shapeH, 'with room for the ring that closes on it');
  }
});

test('a warning snaps solid in its last moment and pops only then, never with reduced motion', () => {
  const list = new WarningList();
  for (const kind of ['zone', 'spot', 'charge', 'dome'] as const) {
    for (const progress of [0, 0.5, SNAP_FROM - 0.01]) {
      list.reset();
      const look = markLook(list.add(kind, 0, 0, 2, 1, 1, progress), true);
      assert.equal(look.snap, 0, `${kind} at ${progress}: no snap yet`);
      assert.equal(look.pop, 1, `${kind} at ${progress}: no pop yet`);
    }
    list.reset();
    const mid = markLook(list.add(kind, 0, 0, 2, 1, 1, (SNAP_FROM + 1) / 2), true);
    assert.ok(mid.snap > 0.3 && mid.snap < 0.7, `${kind}: half way through its snap (${mid.snap})`);
    assert.ok(mid.pop > 1 && mid.pop <= 1 + POP, `${kind}: popping (${mid.pop})`);
    list.reset();
    assert.equal(markLook(list.add(kind, 0, 0, 2, 1, 1, (SNAP_FROM + 1) / 2), false).pop, 1, `${kind}: no pop with reduced motion`);
    list.reset();
    const live = markLook(list.add(kind, 0, 0, 2, 1, 1, 1), true);
    assert.equal(live.snap, 1, `${kind}: solid as it goes live`);
    assert.equal(live.pop, 1, `${kind}: the pop is over`);
  }
});

test('a safe place stands on its floor with its tick badge above it, and never snaps red', () => {
  const list = new WarningList();
  for (const w of [1, 3, 6]) {
    list.reset();
    const look = markLook(list.add('safe', 2, 0.5, w, 1.6, 0, 1), true);
    assert.equal(look.snap, 0);
    assert.equal(look.pop, 1);
    assert.ok(Math.abs(look.y - look.h / 2 - 0.5) < 1e-9, 'its quad starts at the floor');
    assert.ok(look.h >= 1.6 + safeBadge(w), `room for the badge over the box (${look.h})`);
    assert.ok(look.w >= safeBadge(w), 'and as wide as the badge');
    // A tick a fighter's width or so: big enough to read on a phone, never wider than a small pad's box.
    assert.ok(safeBadge(w) >= 0.8 && safeBadge(w) <= 1.3, `a badge you can read (${safeBadge(w)})`);
  }
});

test("a hit's speed lines run the way the hit goes, their bright head leading", () => {
  const period = 1.6;
  const seed = 0.37;
  // Which way the pattern runs: the spot a whole run-step on matches the spot before it.
  const step = 0.1;
  const ahead = Math.abs(streakPhase(0.4 + step * period, period, 0.2 + step, seed) - streakPhase(0.4, period, 0.2, seed)) < 1e-9;
  const behind = Math.abs(streakPhase(0.4 - step * period, period, 0.2 + step, seed) - streakPhase(0.4, period, 0.2, seed)) < 1e-9;
  assert.ok(ahead && !behind, 'the lines run toward the way the hit goes');
  // Along one line the phase grows toward +along, and the shader's brightness grows with it: the head is the leading end.
  let line = -1;
  for (let a = 0; a < period; a += 0.001) if (streakPhase(a, period, 0, seed) < 1e-3) { line = a; break; }
  assert.ok(line >= 0, 'a line starts in one period');
  const tail = streakPhase(line + 0.05, period, 0, seed);
  const head = streakPhase(line + STREAK_SHARE * period - 0.05, period, 0, seed);
  assert.ok(head > tail && head < STREAK_SHARE, `brighter toward +along (${tail.toFixed(3)} then ${head.toFixed(3)})`);
});

test('the ink is thick enough to read on the brightest sky', () => {
  assert.ok(INK_PX >= 5, `${INK_PX} px at 1080 rows`);
});

test('the ink of every mark holds 4.5 against a mid-tone backdrop, as on the Volcano sky behind a safe place', () => {
  // WCAG relative luminance and contrast; 0.19 is the lightness of the Volcano sky behind the Golem's safe places.
  const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (hex: number) => 0.2126 * channel(((hex >> 16) & 255) / 255) + 0.7152 * channel(((hex >> 8) & 255) / 255) + 0.0722 * channel((hex & 255) / 255);
  for (const [name, ink] of [['danger', DANGER.ink], ['safe', SAFE.ink]] as const) {
    const ratio = (0.19 + 0.05) / (lum(ink) + 0.05);
    assert.ok(ratio >= 4.5, `the ${name} ink reads ${ratio.toFixed(2)} against a backdrop of lightness 0.19`);
  }
});
