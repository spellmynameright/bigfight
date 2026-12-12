import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { STAGES } from '../data/stages';
import type { StageDef } from '../data/types';
import { buildColliders } from '../physics/collision';
import { CAM_NEAR, CAM_STEADY_FAR, steadyTarget, viewHeight } from '../render/CameraRig';
import { CAM_FOV } from '../config';
import { buildPaintedPlatforms, CHAIN_RISE, MAX_STRIPS, onCard, PAINT_Z, PaintPart, paintedPlatforms, setStrip, underScale } from './paintedPlatforms';
import { PAINT_KITS, type PaintKit, type PaintSet } from './paintKits';
import { paintSetFor } from './plates';
import { buildPlatformArt, HALF_DEPTH, ONE_WAY_DEPTH, SOLID_DEPTH, type BucketName } from './platformArt';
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
    const art = buildPlatformArt(def, THEME_KITS[def.theme], painted);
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
    const art = buildPlatformArt(def, THEME_KITS[def.theme], painted);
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
    assert.ok(luminance(kit.lip) - luminance(kit.face) >= 0.2, `${theme}: rim too close to the face`);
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

/** Every stage whose theme has a painted kit, with that kit and each of its two sets. */
const PAINTED = STAGES.flatMap((def) => {
  const kit = PAINT_KITS[def.theme];
  return kit ? (['desktop', 'phone'] as const).map((name) => ({ def, kit, set: kit[name], name })) : [];
});

/** Equal once `want` is stored as a 32-bit float, as every vertex position is. */
function same32(got: number, want: number): boolean {
  return Math.abs(got - want) <= 2.5e-7 * Math.max(1, Math.abs(want));
}

interface Quad { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; part: number; normal: THREE.Vector3 }

function quads(def: StageDef, kit: PaintKit, set: PaintSet): Quad[] {
  const geometry = buildPaintedPlatforms(def, kit, set).toGeometry();
  const out: Quad[] = [];
  const parts = geometry.getAttribute('part');
  const index = geometry.getIndex()!;
  triangles(geometry).forEach((t, i) => {
    if (i % 2) return;
    out.push({ x0: t.min.x, x1: t.max.x, y0: t.min.y, y1: t.max.y, z0: t.min.z, z1: t.max.z, part: parts.getX(index.getX(i * 3)), normal: t.normal });
  });
  return out;
}

/** The pixels per world unit a set must reach at the near camera on a 1080 pixel tall screen: one texel per screen pixel. */
const SHARP_UNIT = 1080 / (2 * (CAM_NEAR - PAINT_Z) * Math.tan((CAM_FOV / 2) * Math.PI / 180));

test('over a painting only the slab\'s top and rim are built, and they never cross the painting', () => {
  for (const { def } of PAINTED) {
    const art = buildPlatformArt(def, THEME_KITS[def.theme], true);
    const rights = def.platforms.map((p) => p.x + p.w / 2);
    const lefts = def.platforms.map((p) => p.x - p.w / 2);
    assert.equal(art.face.triangleCount + art.glow.triangleCount, 0, `${def.id}: a built face beside the painting`);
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

test('every theme has a painted platform kit, with its ground and at most three deck paintings', () => {
  for (const theme of Object.keys(THEME_KITS)) {
    const kit = PAINT_KITS[theme as keyof typeof THEME_KITS];
    assert.ok(kit, `${theme}: no painted kit`);
    assert.ok(kit.decks.length >= 1 && 1 + kit.decks.length <= MAX_STRIPS, `${theme}: ${kit.decks.length} deck paintings`);
    for (const set of [kit.desktop, kit.phone]) assert.equal(set.decks.length, kit.decks.length, `${theme}: a set is missing a deck painting`);
  }
});

test('each painting\'s front band is exactly its collider\'s front: top, ends and depth', () => {
  for (const { def, kit, set } of PAINTED) {
    const colliders = buildColliders(def);
    const expected = [
      ...colliders.solids.map((s) => ({ x0: s.minX, x1: s.maxX, y0: s.minY, y1: s.maxY })),
      ...colliders.oneWays.map((o) => ({ x0: o.minX, x1: o.maxX, y0: o.y - ONE_WAY_DEPTH, y1: o.y })),
    ].sort((a, b) => a.x0 - b.x0 || a.y1 - b.y1);
    const bands = quads(def, kit, set).filter((q) => q.part === PaintPart.Front && q.z0 === PAINT_Z).sort((a, b) => a.x0 - b.x0 || a.y1 - b.y1);
    assert.equal(bands.length, def.platforms.length, `${def.id}: one band per platform`);
    bands.forEach((band, i) => {
      const want = expected[i]!;
      for (const key of ['x0', 'x1', 'y0', 'y1'] as const) {
        assert.ok(same32(band[key], want[key]), `${def.id}: band ${key} ${band[key]} is not the collider's ${want[key]}`);
      }
    });
  }
});

test('the painting draws both ends of every slab: its band, front to back, facing out', () => {
  for (const { def, kit, set } of PAINTED) {
    const ends = quads(def, kit, set).filter((q) => q.part === PaintPart.LeftEnd || q.part === PaintPart.RightEnd);
    assert.equal(ends.length, def.platforms.length * 2, `${def.id}: two ends per platform`);
    for (const platform of def.platforms) {
      const bottom = platform.y - (platform.oneWay ? ONE_WAY_DEPTH : SOLID_DEPTH);
      for (const [x, part, side] of [[platform.x - platform.w / 2, PaintPart.LeftEnd, -1], [platform.x + platform.w / 2, PaintPart.RightEnd, 1]] as const) {
        const end = ends.find((q) => q.part === part && same32(q.x0, x) && same32(q.y1, platform.y));
        assert.ok(end, `${def.id}: no end at x=${x}`);
        assert.equal(end.x1, end.x0, `${def.id}: an end is not flat`);
        assert.ok(same32(end.y0, bottom), `${def.id}: an end stops at ${end.y0}, not the collider's bottom ${bottom}`);
        assert.ok(end.z0 === -HALF_DEPTH && end.z1 === HALF_DEPTH, `${def.id}: an end does not run front to back`);
        assert.ok(end.normal.x * side > 0.99, `${def.id}: the end at x=${x} faces in`);
      }
    }
  }
});

test('everything of a painting below its band is set back behind every fighter', () => {
  for (const { def, kit, set } of PAINTED) {
    for (const q of quads(def, kit, set)) {
      if (q.part !== PaintPart.Front || q.z0 === PAINT_Z) continue;
      assert.ok(q.z1 <= FIGHTER_BACK_Z, `${def.id}: a card at z ${q.z1} is not behind the fighters`);
    }
  }
});

test('a painting is never stretched: it fits its platform with one even scale', () => {
  for (const { def, kit, set } of PAINTED) {
    paintedPlatforms(def, kit, set).forEach((p, i) => {
      const platform = def.platforms[i]!;
      const strip = setStrip(set, p.strip);
      assert.ok(Math.abs(strip.span / p.unit - platform.w) < 1e-9, `${def.id}: painting ${strip.span / p.unit} wide on a ${platform.w} platform`);
      let depth = strip.height / p.unit;
      if (p.strip === 0 && set.under) {
        const unit = p.unit * underScale(set);
        assert.ok(Math.abs(set.under.span / unit - platform.w) < 1e-9, `${def.id}: underside ${set.under.span / unit} wide on a ${platform.w} ground`);
        const scale = set.under.pxPerUnit / unit;
        assert.ok(scale > 0.6 && scale < 1.7, `${def.id}: the ground scales its underside by ${scale.toFixed(2)}`);
        depth = Math.max(depth, set.under.drop + set.under.height / unit);
      }
      assert.ok(Math.abs(p.top - p.bottom - depth) < 1e-9, `${def.id}: depth scaled apart from width`);
      const scale = strip.pxPerUnit / p.unit;
      assert.ok(scale > 0.6 && scale < 1.7, `${def.id}: a ${platform.w} wide platform scales its painting by ${scale.toFixed(2)}`);
      assert.ok(p.bottom < p.bandBottom, `${def.id}: the painting ends inside its band`);
      assert.equal(p.bandBottom, platform.y - (platform.oneWay ? ONE_WAY_DEPTH : SOLID_DEPTH));
    });
  }
});

test('the sharp set draws every platform at a texel or more per screen pixel at the near camera; phones keep the small set', () => {
  assert.ok(SHARP_UNIT > 120 && SHARP_UNIT < 121);
  for (const { def, kit, set, name } of PAINTED) {
    for (const p of paintedPlatforms(def, kit, set)) {
      if (name === 'desktop') assert.ok(p.unit >= SHARP_UNIT, `${def.id}: drawn at ${p.unit.toFixed(1)} pixels per unit, under ${SHARP_UNIT.toFixed(1)}`);
      else assert.ok(p.unit <= 130, `${def.id}: the phone set draws ${p.unit.toFixed(1)} pixels per unit`);
      if (p.strip !== 0 || !set.under) continue;
      // The underside starts under the band and, deeper than the band reaches, may be as coarse as six tenths.
      const unit = p.unit * underScale(set);
      assert.ok(set.under.drop >= SOLID_DEPTH, `${def.id}: the underside starts inside the band`);
      if (name === 'desktop') assert.ok(unit >= 0.6 * SHARP_UNIT, `${def.id}: the underside is drawn at ${unit.toFixed(1)} pixels per unit`);
      else assert.ok(unit <= p.unit, `${def.id}: the phone set draws the underside at ${unit.toFixed(1)} pixels per unit`);
    }
    assert.ok(set.width <= 4096 && set.height <= 4096, `${def.id}: a ${set.width} by ${set.height} atlas`);
  }
});

test('large screens load the sharp set and phones the small one', () => {
  assert.equal(paintSetFor(390), 'phone');
  assert.equal(paintSetFor(599), 'phone');
  assert.equal(paintSetFor(600), 'desktop');
  assert.equal(paintSetFor(1080), 'desktop');
});

test('a stage\'s decks take the kit\'s deck paintings in turn', () => {
  for (const { def, kit, set } of PAINTED) {
    const decks = paintedPlatforms(def, kit, set).filter((p) => p.strip > 0);
    decks.forEach((p, k) => assert.equal(p.strip, 1 + (k % kit.decks.length), `${def.id}: deck ${k} takes painting ${p.strip - 1}`));
    for (const p of paintedPlatforms(def, kit, set)) if (p.strip === 0) assert.equal(p.chains.length, 0);
  }
});

test('the ground is joined from different paintings, each once, at least four between its ends', () => {
  for (const [theme, kit] of Object.entries(PAINT_KITS)) {
    const files = kit.pieces.map((piece) => piece.file);
    assert.equal(new Set(files).size, files.length, `${theme}: a ground painting is used twice`);
    assert.ok(files.length - 2 >= 4, `${theme}: only ${files.length - 2} paintings between the ground's ends`);
    kit.pieces.forEach((piece, i) => {
      assert.ok(piece.to > piece.from, `${theme}: ${piece.file} covers nothing`);
      if (i > 0) assert.equal(piece.from, kit.pieces[i - 1]!.to, `${theme}: a gap or overlap before ${piece.file}`);
    });
    assert.equal(kit.pieces[0]!.from, 0);
    assert.equal(kit.pieces[kit.pieces.length - 1]!.to, 1);
  }
});

/**
 * World units painted under the middle of each stage's ground when its ground
 * was one painting (commit 63e4b14), or at its debut in Starfall. Every ground stays at least this deep.
 */
const FIRST_DEPTH: Readonly<Record<string, number>> = {
  kiteport: 5.662, clockgarden: 6.004, moonspire: 5.949,
  rooftop: 5.9, cavern: 4.15, graveyard: 9.88, ghostship: 4.33, peak: 7.41, finale: 8.95, volcano: 7.98, ice: 7.14,
};
/** The ship's side when first joined from several paintings (commit c9bc7a0): its hull is twice as deep. */
const FIRST_JOINED_SHIP = 3.92;

test('every ground is at least as deep as it first was, and hangs in an uneven shape, never one straight line', () => {
  for (const def of STAGES) {
    const kit = PAINT_KITS[def.theme]!;
    const first = FIRST_DEPTH[def.theme]!;
    assert.ok(kit.depth >= first, `${def.theme}: ${kit.depth} deep under its middle, under ${first}`);
    if (def.theme === 'ghostship') {
      assert.ok(kit.depth >= 2 * FIRST_JOINED_SHIP, `ghostship: the hull is ${kit.depth} deep, under twice ${FIRST_JOINED_SHIP}`);
    } else {
      // An island's bottom rises and falls by a quarter of its depth; the cave's long band by an eighth.
      const share = def.theme === 'cavern' ? 8 : 4;
      assert.ok(kit.outline >= kit.depth / share, `${def.theme}: its bottom rises and falls by ${kit.outline}, under ${(kit.depth / share).toFixed(2)}`);
    }
    for (const set of [kit.desktop, kit.phone]) {
      const ground = paintedPlatforms(def, kit, set).find((p) => p.strip === 0)!;
      assert.ok(ground.top - ground.bottom >= kit.depth, `${def.theme}: the painting is drawn ${(ground.top - ground.bottom).toFixed(2)} deep, under ${kit.depth}`);
    }
  }
});

test('in the steady desktop view no painted feature shows more than twice', () => {
  for (const def of STAGES) {
    const kit = PAINT_KITS[def.theme];
    if (!kit) continue;
    for (const aspect of [16 / 9, 21 / 9]) {
      const view = steadyTarget(def, CAM_FOV, aspect, false);
      const half = Math.tan((CAM_FOV / 2) * Math.PI / 180) * (view.dist - PAINT_Z);
      const left = view.x - half * aspect;
      const right = view.x + half * aspect;
      const shown = new Map<string, number>();
      const count = (file: string): void => { shown.set(file, (shown.get(file) ?? 0) + 1); };
      for (const p of paintedPlatforms(def, kit, kit.desktop)) {
        if (p.top < view.y - half || p.bottom > view.y + half) continue;
        if (p.strip > 0) {
          if (p.x1 > left && p.x0 < right) count(kit.decks[p.strip - 1]!.file);
          continue;
        }
        const width = p.x1 - p.x0;
        for (const piece of [...kit.pieces, ...kit.under]) {
          if (p.x0 + piece.to * width > left && p.x0 + piece.from * width < right) count(piece.file);
        }
      }
      for (const [file, times] of shown) assert.ok(times <= 2, `${def.id}: ${file} shows ${times} times at ${aspect.toFixed(2)}`);
    }
  }
});

test('chains rise from their deck past the top of every view and pass no other platform', () => {
  let chains = 0;
  for (const { def, kit, set } of PAINTED) {
    const platforms = paintedPlatforms(def, kit, set);
    const cards = quads(def, kit, set).filter((q) => q.part === PaintPart.Front && q.z0 !== PAINT_Z);
    platforms.forEach((p, i) => {
      for (const x of p.chains) {
        chains += 1;
        assert.ok(x > p.x0 && x < p.x1, `${def.id}: a chain at x=${x} is off its deck`);
        assert.ok(set.chain && kit.chainWidth, `${def.id}: a chained deck with no chain painting`);
        assert.ok(cards[i]!.y1 >= p.top + CHAIN_RISE, `${def.id}: the card stops before the chain's top`);
        // The camera never looks higher than a quarter of its widest view above the blast line.
        const top = def.blast.top + viewHeight(CAM_STEADY_FAR, CAM_FOV) / 4;
        assert.ok(p.top + CHAIN_RISE > top, `${def.id}: the chain stops in view`);
        for (const other of platforms) {
          if (other === p || other.top <= p.top) continue;
          assert.ok(x < other.x0 - 0.5 || x > other.x1 + 0.5, `${def.id}: a chain at x=${x} runs through the platform above it`);
        }
      }
    });
  }
  assert.ok(chains > 0, 'no stage hangs a deck on chains');
});

test('the set-back card holds every point of its painting the camera can see', () => {
  // The fight camera: src/render/Renderer.ts and CameraRig.ts (10.5 to 32 from the fighters' plane).
  const halfTan = Math.tan((CAM_FOV / 2) * Math.PI / 180);
  let checked = 0;
  for (const { def, kit, set } of PAINTED) {
    const cards = quads(def, kit, set).filter((q) => q.part === PaintPart.Front && q.z0 !== PAINT_Z);
    paintedPlatforms(def, kit, set).forEach((p, i) => {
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

test('each floating slab is closed underneath, exactly within its collision footprint', () => {
  for (const { def, kit, set } of PAINTED) {
    const caps = quads(def, kit, set).filter((q) => q.part === PaintPart.Bottom);
    const decks = def.platforms.filter((p) => p.oneWay);
    assert.equal(caps.length, decks.length, def.id);
    decks.forEach((p, i) => {
      const cap = caps[i]!;
      assert.ok(same32(cap.x0, p.x - p.w / 2) && same32(cap.x1, p.x + p.w / 2));
      assert.ok(same32(cap.y0, p.y - ONE_WAY_DEPTH) && cap.y0 === cap.y1);
      assert.ok(cap.z0 === -HALF_DEPTH && cap.z1 === HALF_DEPTH && cap.normal.y < -0.99);
    });
  }
});

test('only drop-through surfaces move behind the actors when drawn, including their rims', () => {
  for (const def of CASES) for (const painted of LOOKS) {
    for (const platform of def.platforms) {
      const art = buildPlatformArt({ ...def, platforms: [platform], walls: [] }, THEME_KITS[def.theme], painted);
      for (const name of BUCKETS) {
        if (!art[name].vertexCount) continue;
        const geometry = art[name].toGeometry();
        const deck = geometry.getAttribute('deck');
        for (let i = 0; i < art[name].vertexCount; i++) {
          assert.equal(Boolean(deck?.getX(i)), Boolean(platform.oneWay), def.id + ' ' + name);
        }
        geometry.dispose();
      }
    }
  }
});
