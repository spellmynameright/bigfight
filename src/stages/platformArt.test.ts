import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { STAGES } from '../data/stages';
import type { StageDef } from '../data/types';
import { buildColliders } from '../physics/collision';
import { buildPlatformArt, type BucketName } from './platformArt';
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

test('every collider has a walking surface drawn along its whole top', () => {
  for (const def of CASES) {
    const art = buildPlatformArt(def, THEME_KITS[def.theme]);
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
  for (const def of CASES) {
    const art = buildPlatformArt(def, THEME_KITS[def.theme]);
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
