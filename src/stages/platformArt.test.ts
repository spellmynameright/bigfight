import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { STAGES } from '../data/stages';
import type { StageDef } from '../data/types';
import { buildColliders } from '../physics/collision';
import { buildPaintedPlatforms, onCard, PAINT_Z, paintedPlatform, planStrip } from './paintedPlatforms';
import { PAINT_KITS, type PaintKit } from './paintKits';
import { buildPlatformArt, HALF_DEPTH, ONE_WAY_DEPTH, PAINTED_END, SOLID_DEPTH, type BucketName } from './platformArt';
import { THEME_KITS } from './themes';

/** Art may overhang a collider by this much; one-way decks may hang this far below their line. */
const SIDE_TOLERANCE = 0.1;
const TOP_TOLERANCE = 0.05;
const ONE_WAY_BELOW = 0.45;
/**
 * Art hung below a collider must sit behind every fighter. The deepest part of
 * any fighter or mob (a forearm) was measured at 1.06 behind the fighters' plane.
 */
const FIGHTER_BACK_Z = -1.07;

interface Triangle {
  min: THREE.Vector3;
  max: THREE.Vector3;
  normal: THREE.Vector3;
}

function triangles(geometry: THREE.BufferGeometry): Triangle[] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const out: Triangle[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1));
    c.fromBufferAttribute(position, index.getX(i + 2));
    const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
    out.push({ min: a.clone().min(b).min(c), max: a.clone().max(b).max(c), normal });
  }
  return out;
}

const BUCKETS: BucketName[] = ['top', 'face', 'lip', 'under', 'glow'];

/** A stage with walls, so wall art is held to the same rules as platforms. */
const WALLED: StageDef = {
  ...STAGES[0]!,
  id: 'walled-test',
  enclosed: true,
  walls: [{ x: -14, y: -1, h: 9 }, { x: 14, y: -1, h: 9 }],
};

const CASES: StageDef[] = [...STAGES, WALLED];

/** The built platforms alone, and the slab that stays under a painting. */
const LOOKS = [false, true] as const;

test('every collider has a walking surface drawn along its whole top', () => {
  for (const def of CASES) for (const painted of LOOKS) {
    const art = buildPlatformArt(def, THEME_KITS[def.theme], painted ? PAINT_KITS[def.theme] : undefined);
    const up = triangles(art.top.toGeometry()).filter((t) => t.normal.y > 0.9);
    const colliders = buildColliders(def);
    const tops = [
      ...colliders.solids.map((s) => ({ minX: s.minX, maxX: s.maxX, y: s.maxY })),
      ...colliders.oneWays.map((o) => ({ minX: o.minX, maxX: o.maxX, y: o.y })),
    ];
    for (const top of tops) {
      const spans = up
        .filter((t) => Math.abs(t.max.y - top.y) <= TOP_TOLERANCE && t.max.x > top.minX && t.min.x < top.maxX)
        .map((t) => [t.min.x, t.max.x] as const)
        .sort((p, q) => p[0] - q[0]);
      let reach = top.minX;
      for (const [x0, x1] of spans) if (x0 <= reach + 1e-3) reach = Math.max(reach, x1);
      assert.ok(reach >= top.maxX - 1e-3, `${def.id}: the surface at y=${top.y} from ${top.minX} to ${top.maxX} is drawn only to x=${reach.toFixed(2)}`);
    }
  }
});

test('no art stands where there is no collider', () => {
  for (const def of CASES) for (const painted of LOOKS) {
    const art = buildPlatformArt(def, THEME_KITS[def.theme], painted ? PAINT_KITS[def.theme] : undefined);
    const colliders = buildColliders(def);
    const solids = [
      ...colliders.solids.map((s) => ({ minX: s.minX, maxX: s.maxX, minY: s.minY, maxY: s.maxY })),
      ...colliders.oneWays.map((o) => ({ minX: o.minX, maxX: o.maxX, minY: o.y - ONE_WAY_BELOW, maxY: o.y })),
    ];
    for (const name of BUCKETS) {
      for (const t of triangles(art[name].toGeometry())) {
        const setBack = t.max.z <= FIGHTER_BACK_Z;
        // Nothing rises above a collider's top or strays past its ends. In the fighters' plane art
        // also stays inside the collider's thickness; set-back art may hang below it.
        const ok = solids.some((r) => t.min.x >= r.minX - SIDE_TOLERANCE && t.max.x <= r.maxX + SIDE_TOLERANCE
          && t.max.y <= r.maxY + TOP_TOLERANCE && (setBack || t.min.y >= r.minY - TOP_TOLERANCE));
        assert.ok(ok, `${def.id} ${name}: a ${setBack ? 'set-back' : 'front'} triangle x ${t.min.x.toFixed(2)}..${t.max.x.toFixed(2)} y ${t.min.y.toFixed(2)}..${t.max.y.toFixed(2)} z ${t.min.z.toFixed(2)}..${t.max.z.toFixed(2)} has no collider`);
      }
    }
  }
});

const luminance = (hex: number): number => {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
};

test('the rim is the lightest value, one-way tops are lighter than ground, faces sit below both', () => {
  for (const [theme, kit] of Object.entries(THEME_KITS)) {
    assert.ok(luminance(kit.lip) >= luminance(kit.topColor), `${theme}: rim darker than the top`);
    assert.ok(luminance(kit.lip) - luminance(kit.face) >= 0.25, `${theme}: rim too close to the face`);
    assert.ok(luminance(kit.topLight) >= luminance(kit.topColor), `${theme}: one-way top darker than ground`);
    assert.ok(luminance(kit.faceDark) < luminance(kit.face), `${theme}: face shading inverted`);
  }
});

test('one-way platforms are drawn thinner than solid ground', () => {
  for (const def of STAGES) {
    const art = buildPlatformArt(def, THEME_KITS[def.theme]);
    const faces = triangles(art.face.toGeometry()).filter((t) => t.normal.z > 0.5);
    for (const platform of def.platforms) {
      const x0 = platform.x - platform.w / 2;
      const x1 = platform.x + platform.w / 2;
      const own = faces.filter((t) => t.min.x >= x0 - 1e-3 && t.max.x <= x1 + 1e-3 && t.max.y <= platform.y + 1e-3 && t.min.y >= platform.y - 1.5);
      const depth = platform.y - Math.min(...own.map((t) => t.min.y));
      if (platform.oneWay) assert.ok(depth < 0.5, `${def.id}: one-way at y=${platform.y} is ${depth.toFixed(2)} thick`);
      else assert.ok(depth >= 0.95, `${def.id}: ground at y=${platform.y} is only ${depth.toFixed(2)} thick`);
    }
  }
});

test('each stage adds at most 12k triangles of platform art', () => {
  for (const def of STAGES) {
    const art = buildPlatformArt(def, THEME_KITS[def.theme]);
    const total = BUCKETS.reduce((sum, name) => sum + art[name].triangleCount, 0);
    assert.ok(total <= 12000, `${def.id}: ${total} triangles`);
  }
});

/** Every stage whose theme has a painted kit, with that kit. */
const PAINTED = STAGES.flatMap((def) => {
  const kit = PAINT_KITS[def.theme];
  return kit ? [{ def, kit }] : [];
});

interface Quad { x0: number; x1: number; y0: number; y1: number; z: number }

function quads(def: StageDef, kit: PaintKit): Quad[] {
  const { positions, indices } = buildPaintedPlatforms(def, kit);
  const out: Quad[] = [];
  for (let i = 0; i < indices.length; i += 6) {
    const corners = indices.slice(i, i + 6).map((v) => positions.slice(v * 3, v * 3 + 3));
    const xs = corners.map((c) => c[0]!);
    const ys = corners.map((c) => c[1]!);
    out.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), z: corners[0]![2]! });
  }
  return out;
}

test('a painted slab\'s ends wear the painting\'s own colours at its ends', () => {
  const expect = new THREE.Color();
  for (const { def, kit } of PAINTED) {
    const geometry = buildPlatformArt(def, THEME_KITS[def.theme], kit).glow.toGeometry();
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const color = geometry.getAttribute('color');
    for (const platform of def.platforms) {
      const [upper, lower] = platform.oneWay ? kit.deck.edge : kit.ground.edge;
      const top = platform.y;
      const bottom = top - (platform.oneWay ? ONE_WAY_DEPTH : SOLID_DEPTH);
      for (const [x, side] of [[platform.x - platform.w / 2, -1], [platform.x + platform.w / 2, 1]] as const) {
        let seen = 0;
        for (let i = 0; i < position.count; i += 1) {
          const y = position.getY(i);
          if (Math.abs(position.getX(i) - x) > 1e-6 || normal.getX(i) * side < 0.99 || y < bottom - 1e-6 || y > top + 1e-6) continue;
          expect.setHex(Math.abs(y - top) < 1e-6 ? upper : lower).multiplyScalar(PAINTED_END);
          const got = [color.getX(i), color.getY(i), color.getZ(i)];
          assert.ok(got.every((v, k) => Math.abs(v - expect.toArray()[k]!) < 1e-6), `${def.id}: the end at x=${x} y=${y} is not the painting's colour`);
          seen += 1;
        }
        assert.ok(seen >= 4, `${def.id}: no slab end at x=${x}`);
      }
    }
  }
});

test('over a painting, the slab behind its front faces up, or outward past its ends, so it never crosses the painting', () => {
  for (const { def, kit } of PAINTED) {
    const art = buildPlatformArt(def, THEME_KITS[def.theme], kit);
    const rights = def.platforms.map((p) => p.x + p.w / 2);
    const lefts = def.platforms.map((p) => p.x - p.w / 2);
    for (const name of BUCKETS) {
      for (const t of triangles(art[name].toGeometry())) {
        if (t.min.z >= HALF_DEPTH - 0.05) continue;
        const ok = t.normal.y > 0.5
          || (t.normal.x > 0.5 && rights.some((x) => t.min.x >= x - 1e-6))
          || (t.normal.x < -0.5 && lefts.some((x) => t.max.x <= x + 1e-6));
        assert.ok(ok, `${def.id} ${name}: a triangle behind the painted front at x ${t.min.x.toFixed(2)}..${t.max.x.toFixed(2)} y ${t.min.y.toFixed(2)}..${t.max.y.toFixed(2)} faces ${t.normal.toArray().map((v) => v.toFixed(2)).join(',')}`);
      }
    }
  }
});

test('every theme has a painted platform kit', () => {
  for (const theme of Object.keys(THEME_KITS)) assert.ok(PAINT_KITS[theme as keyof typeof THEME_KITS], `${theme}: no painted kit`);
});

test('each painting\'s front band is exactly its collider\'s front: top, ends and depth', () => {
  for (const { def, kit } of PAINTED) {
    const colliders = buildColliders(def);
    const expected = [
      ...colliders.solids.map((s) => ({ x0: s.minX, x1: s.maxX, y0: s.minY, y1: s.maxY })),
      ...colliders.oneWays.map((o) => ({ x0: o.minX, x1: o.maxX, y0: o.y - ONE_WAY_DEPTH, y1: o.y })),
    ].sort((a, b) => a.x0 - b.x0 || a.y1 - b.y1);
    const bands = quads(def, kit).filter((q) => q.z === PAINT_Z).sort((a, b) => a.x0 - b.x0 || a.y1 - b.y1);
    assert.equal(bands.length, def.platforms.length, `${def.id}: one band per platform`);
    bands.forEach((band, i) => {
      const want = expected[i]!;
      for (const key of ['x0', 'x1', 'y0', 'y1'] as const) {
        assert.ok(Math.abs(band[key] - want[key]) < 1e-9, `${def.id}: band ${key} ${band[key]} is not the collider's ${want[key]}`);
      }
    });
  }
});

test('everything of a painting below its band is set back behind every fighter', () => {
  for (const { def, kit } of PAINTED) {
    for (const q of quads(def, kit)) {
      if (q.z === PAINT_Z) continue;
      assert.ok(q.z <= FIGHTER_BACK_Z, `${def.id}: a card at z ${q.z} is not behind the fighters`);
    }
  }
});

test('a painting is never stretched: it fits its platform with one even scale', () => {
  for (const { def, kit } of PAINTED) {
    for (const platform of def.platforms) {
      const p = paintedPlatform(kit, platform);
      const strip = kit[p.strip];
      const drawn = (strip.capLeft + p.plan.tiles * strip.tile + strip.capRight) / strip.pxPerUnit * p.plan.scale;
      assert.ok(Math.abs(drawn - platform.w) < 1e-9, `${def.id}: painting ${drawn} wide on a ${platform.w} platform`);
      assert.ok(Math.abs(p.bottom - (platform.y - strip.height / strip.pxPerUnit * p.plan.scale)) < 1e-9, `${def.id}: depth scaled apart from width`);
      assert.ok(p.plan.scale > 0.6 && p.plan.scale < 1.7, `${def.id}: a ${platform.w} wide platform scales its painting by ${p.plan.scale.toFixed(2)}`);
      assert.ok(p.bottom < p.bandBottom, `${def.id}: the painting ends inside its band`);
      assert.equal(p.bandBottom, platform.y - (platform.oneWay ? ONE_WAY_DEPTH : SOLID_DEPTH));
    }
  }
});

test('a strip with a middle repeats it rather than scaling far from its painted size', () => {
  const strip = { y: 0, height: 100, capLeft: 100, tile: 200, capRight: 100, pxPerUnit: 100, edge: [0, 0] as const };
  for (let width = 2.5; width <= 60; width += 0.25) {
    const plan = planStrip(strip, width);
    assert.ok(plan.tiles >= 1 || width < 4, `width ${width}: no middle`);
    if (width >= 4) assert.ok(plan.scale >= 0.8 && plan.scale <= 1.25, `width ${width}: scale ${plan.scale.toFixed(3)}`);
  }
  assert.deepEqual(planStrip({ ...strip, tile: 0 }, 6), { scale: 3, tiles: 0 });
});

test('the set-back card holds every point of its painting the camera can see', () => {
  // The fight camera: src/render/Renderer.ts and CameraRig.ts (10.5 to 32 from the fighters' plane).
  const halfTan = Math.tan((42 / 2) * Math.PI / 180);
  let checked = 0;
  for (const { def, kit } of PAINTED) {
    const cards = quads(def, kit).filter((q) => q.z !== PAINT_Z);
    def.platforms.forEach((platform, i) => {
      const p = paintedPlatform(kit, platform);
      const card = cards[i]!;
      for (const z of [10.5, 16, 24, 32]) {
        for (const aspect of [4 / 3, 16 / 9, 21 / 9, 32 / 9]) {
          for (let cx = p.x0 - 12; cx <= p.x1 + 12; cx += 2) {
            for (let cy = p.bottom - 8; cy <= p.top + 10; cy += 2) {
              const camera = { x: cx, y: cy, z };
              // The painting below its band, sampled along its edges and through its middle.
              for (let u = 0; u <= 1; u += 0.125) {
                for (let v = 0; v <= 1; v += 0.125) {
                  const x = p.x0 + (p.x1 - p.x0) * u;
                  const y = p.bandBottom + (p.bottom - p.bandBottom) * v;
                  const depth = z - PAINT_Z;
                  if (Math.abs(y - cy) > halfTan * depth || Math.abs(x - cx) > halfTan * aspect * depth) continue;
                  const [px, py] = onCard(camera, x, y);
                  assert.ok(px >= card.x0 && px <= card.x1 && py >= card.y0 && py <= card.y1,
                    `${def.id}: painting point (${x.toFixed(2)}, ${y.toFixed(2)}) seen from (${cx}, ${cy}, ${z}) lands off its card at (${px.toFixed(2)}, ${py.toFixed(2)})`);
                  checked += 1;
                }
              }
            }
          }
        }
      }
    });
  }
  assert.ok(checked > 0);
});
