import * as THREE from 'three';
import type { PlatformDef, StageDef } from '../data/types';
import { hash, MeshBucket, mix, rgb, type V2, type V3 } from './meshKit';
import type { ThemeKit } from './themes';

/** Platforms span z = -HALF_DEPTH..HALF_DEPTH; fighters move on z = 0. */
export const HALF_DEPTH = 1.5;
/** Solid platforms collide one unit deep (`buildColliders`); their front face matches it. */
export const SOLID_DEPTH = 1;
export const ONE_WAY_DEPTH = 0.38;
/**
 * Everything below a collider is set back behind the fighters, who reach about
 * 1.06 behind their plane at most, so a fighter under a platform is drawn whole
 * in front of it and never inside it.
 */
export const BACKDROP_Z = -1.15;
/**
 * Drop-through decks belong behind the fighters, even when viewed from
 * below. Keep projected x/y, lighting and the actual landing line intact.
 * Shift only depth, far enough to clear a model's back at BACKDROP_Z.
 */
export const DECK_DEPTH = /* glsl */ `
  vec4 behind = projectionMatrix * vec4(0.0, 0.0, -gl_Position.w - ${(2 * HALF_DEPTH + 0.2).toFixed(2)}, 1.0);
  gl_Position.z = behind.z * gl_Position.w / behind.w;
`;

/** The built slab and rim use the same depth rule as their painting. */
export function applyDeckDepth(material: THREE.Material): void {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.vertexShader = 'attribute float deck;\n' + shader.vertexShader.replace(
      '#include <logdepthbuf_vertex>',
      `if (deck > 0.5) { ${DECK_DEPTH} }\n#include <logdepthbuf_vertex>`,
    );
  };
  material.customProgramCacheKey = () => key + ':deck-depth';
}

/** Rims overhang the collider by this much, so the ledge reads as a lip. */
export const LIP_OVERHANG = 0.07;
const LIP_LIFT = 0.015;
const LIP_SHELF = 0.3;
/** Painted tops of solid ground sit a shade below one-way decks, which stay the lighter. */
const PAINTED_TOP = 0.9;
/** Glow details sit just in front of the face they belong to. */
const DETAIL_Z = HALF_DEPTH + 0.012;

export type BucketName = 'top' | 'face' | 'lip' | 'under' | 'glow';
export type PlatformArt = Record<BucketName, MeshBucket>;

interface Block {
  x0: number;
  x1: number;
  top: number;
  depth: number;
  oneWay: boolean;
  /** Index used to vary details between platforms. */
  seed: number;
}

/**
 * Builds every platform and wall of a stage, merged into one bucket per material.
 * When `painted`, the theme's painted kit draws each platform's front, the
 * mass below it and both ends of its slab (`buildPaintedPlatforms`); this
 * keeps the real top and the rim. Otherwise the whole platform is built here:
 * that is also the look when the painted kit cannot load.
 */
export function buildPlatformArt(def: StageDef, kit: ThemeKit, painted = false): PlatformArt {
  const art: PlatformArt = {
    top: new MeshBucket(), face: new MeshBucket(), lip: new MeshBucket(), under: new MeshBucket(), glow: new MeshBucket(),
  };
  const span = def.blast.right - def.blast.left;
  def.platforms.forEach((platform, index) => {
    const block = platformBlock(platform, index);
    if (platform.oneWay) {
      const buckets = Object.values(art);
      const starts = buckets.map((bucket) => bucket.vertexCount);
      addBlock(art, kit, block, painted);
      if (!painted) {
        addUnderside(art, kit, block, 0.55 + hash(index, 7) * 0.25);
        addFaceDetails(art, kit, block);
      }
      buckets.forEach((bucket, i) => bucket.markDeck(starts[i]!));
      return;
    }
    addBlock(art, kit, block, painted);
    if (painted) return;
    if (platform.w >= span * 0.9) {
      // Walk-off floors run past the camera bounds: a cliff body down out of view.
      addCliff(art, kit, block, def.blast.bottom - 4);
    } else {
      addUnderside(art, kit, block, THREE.MathUtils.clamp(platform.w * 0.13, 1.4, 3));
    }
    addFaceDetails(art, kit, block);
  });
  (def.walls ?? []).forEach((wall, index) => {
    addBlock(art, kit, {
      x0: wall.x - 0.4, x1: wall.x + 0.4, top: wall.y + wall.h, depth: wall.h, oneWay: false, seed: 100 + index,
    });
  });
  return art;
}

function platformBlock(platform: PlatformDef, seed: number): Block {
  return {
    x0: platform.x - platform.w / 2,
    x1: platform.x + platform.w / 2,
    top: platform.y,
    depth: platform.oneWay ? ONE_WAY_DEPTH : SOLID_DEPTH,
    oneWay: platform.oneWay,
    seed,
  };
}

/**
 * Top surface, rim, front face, ends and underside face of one platform or wall.
 * A painted platform keeps only its top and rim: the painting draws the rest.
 */
function addBlock(art: PlatformArt, kit: ThemeKit, b: Block, painted = false): void {
  const d = HALF_DEPTH;
  const { x0, x1, top } = b;
  const bottom = top - b.depth;

  // Top: lighter at the front edge, a touch of shade toward the back. A painted
  // top carries its own colour, so it is only shaded.
  const topColor = painted ? rgb(0xffffff, b.oneWay ? 1 : PAINTED_TOP) : rgb(b.oneWay ? kit.topLight : kit.topColor);
  const topBack = mix(topColor, rgb(kit.faceDark), painted ? 0.3 : 0.22);
  art.top.facing(
    [[x0, top, d], [x1, top, d], [x1, top, -d], [x0, top, -d]], [0, 1, 0],
    [[x0 * 0.5, d * 0.5], [x1 * 0.5, d * 0.5], [x1 * 0.5, -d * 0.5], [x0 * 0.5, -d * 0.5]],
    [topColor, topColor, topBack, topBack],
  );

  addRim(art, kit, b, painted);
  if (painted) return;

  // Front face: a dark band tucked under the rim, the face colour, darker toward the base.
  const lipHeight = b.oneWay ? Math.min(kit.lipHeight, 0.13) : kit.lipHeight;
  const faceColor = b.oneWay ? mix(rgb(kit.face), rgb(kit.lip), 0.22) : rgb(kit.face);
  const ink = mix(rgb(kit.faceDark), [0, 0, 0], 0.35);
  const base = mix(faceColor, rgb(kit.faceDark), b.oneWay ? 0.3 : 0.55);
  const chamfer = Math.min(0.16, b.depth * 0.3);
  const rows: [number, V3][] = [
    [top, ink],
    [Math.max(bottom + chamfer, top - lipHeight - 0.1), faceColor],
    [bottom + chamfer, base],
  ];
  for (let i = 0; i < rows.length - 1; i += 1) {
    const [ya, ca] = rows[i]!;
    const [yb, cb] = rows[i + 1]!;
    if (ya - yb < 1e-4) continue;
    art.face.facing(
      [[x0, yb, d], [x1, yb, d], [x1, ya, d], [x0, ya, d]], [0, 0, 1],
      [[x0 * 0.5, yb * 0.5], [x1 * 0.5, yb * 0.5], [x1 * 0.5, ya * 0.5], [x0 * 0.5, ya * 0.5]],
      [cb, cb, ca, ca],
    );
  }
  // Chamfered lower edge catches a little light and softens the slab.
  const dark = rgb(kit.faceDark);
  if (chamfer > 0) art.face.facing(
    [[x0, bottom, d - chamfer], [x1, bottom, d - chamfer], [x1, bottom + chamfer, d], [x0, bottom + chamfer, d]],
    [0, -0.7, 0.7],
    [[x0 * 0.5, 0], [x1 * 0.5, 0], [x1 * 0.5, chamfer * 0.5], [x0 * 0.5, chamfer * 0.5]],
    [dark, dark, base, base],
  );
  // Underside of the block (seen from below) and both ends (the ledges).
  const belly = mix(dark, [0, 0, 0], 0.3);
  art.face.facing(
    [[x0, bottom, -d], [x1, bottom, -d], [x1, bottom, d - chamfer], [x0, bottom, d - chamfer]], [0, -1, 0],
    [[x0 * 0.5, -d * 0.5], [x1 * 0.5, -d * 0.5], [x1 * 0.5, d * 0.5], [x0 * 0.5, d * 0.5]],
    [belly, belly, belly, belly],
  );
  const endTop = mix(faceColor, ink, 0.25);
  for (const [x, side] of [[x0, -1], [x1, 1]] as const) {
    art.face.facing(
      [[x, bottom, -d], [x, bottom, d - chamfer], [x, top, d], [x, top, -d]], [side, 0, 0],
      [[-d * 0.5, bottom * 0.5], [d * 0.5, bottom * 0.5], [d * 0.5, top * 0.5], [-d * 0.5, top * 0.5]],
      [base, base, endTop, endTop],
    );
  }
}

/**
 * The ledge rim: a pale shelf along the front edge, both ends and the back,
 * with a rounded nose that overhangs the face. It is the lightest value on the
 * platform so the walking line reads against any backdrop.
 *
 * Over a painting the end rims have no underside. It sits behind the painted
 * front, and from a camera below the platform it would cross the painting.
 */
function addRim(art: PlatformArt, kit: ThemeKit, b: Block, painted: boolean): void {
  const d = HALF_DEPTH;
  const { x0, x1, top } = b;
  const lift = top + LIP_LIFT;
  const o = LIP_OVERHANG;
  const height = b.oneWay ? Math.min(kit.lipHeight, 0.13) : kit.lipHeight;
  const wave = b.oneWay ? kit.lipWave * 0.5 : kit.lipWave;
  const light = rgb(kit.lip);
  const lower = mix(light, rgb(kit.face), 0.25);
  const under = mix(light, rgb(kit.faceDark), 0.55);
  const shelf = b.oneWay ? 0.22 : LIP_SHELF;

  // Front shelf and nose, split along x so drifts and moss can sag.
  const segments = Math.max(1, Math.round((x1 - x0 + 2 * o) / 0.6));
  for (let i = 0; i < segments; i += 1) {
    const xa = x0 - o + ((x1 - x0 + 2 * o) * i) / segments;
    const xb = x0 - o + ((x1 - x0 + 2 * o) * (i + 1)) / segments;
    const sag = (x: number): number => {
      if (wave === 0) return 0;
      const edge = Math.min(x - (x0 - o), x1 + o - x);
      return edge < 0.05 ? 0 : wave * (0.5 + 0.5 * Math.sin(x * 2.7 + b.seed * 1.3) * 0.6 + hash(Math.round(x * 10), b.seed) * 0.4);
    };
    const la = lift - height - sag(xa);
    const lb = lift - height - sag(xb);
    const nose = lift - 0.05;
    art.lip.facing(
      [[xa, lift, d - shelf], [xa, lift, d], [xb, lift, d], [xb, lift, d - shelf]], [0, 1, 0],
      [[0, 0], [0, 1], [1, 1], [1, 0]], [light, light, light, light],
    );
    art.lip.facing(
      [[xa, lift, d], [xa, nose, d + o], [xb, nose, d + o], [xb, lift, d]], [0, 0.6, 0.8],
      [[0, 0], [0, 1], [1, 1], [1, 0]], [light, light, light, light],
    );
    art.lip.facing(
      [[xa, la, d + o], [xb, lb, d + o], [xb, nose, d + o], [xa, nose, d + o]], [0, 0, 1],
      [[0, 0], [1, 0], [1, 1], [0, 1]], [lower, lower, light, light],
    );
    art.lip.facing(
      [[xa, la, d - 0.04], [xb, lb, d - 0.04], [xb, lb, d + o], [xa, la, d + o]], [0, -1, 0],
      [[0, 0], [1, 0], [1, 1], [0, 1]], [under, under, under, under],
    );
  }

  // Inlaid pairs on each landing mark the true end of the walkable top.
  // The dark bevel reads against snow, the inner strip against basalt.
  if (x1 - x0 >= 2) {
    const dark = mix(rgb(kit.faceDark), rgb(0x12142b), 0.58);
    const core = mix(rgb(kit.glow), light, 0.32);
    for (const side of [-1, 1]) {
      const end = side < 0 ? x0 : x1;
      for (const offset of [0.12, 0.36]) {
        const a = end - side * offset;
        const z = d + o + 0.005;
        const stripe = (lo: number, hi: number, front: number, color: V3) => {
          const l = a - side * lo, r = a - side * hi, lean = side * 0.071;
          art.lip.facing(
            [[l, lift - height, front], [r, lift - height, front], [r - lean, lift, front], [l - lean, lift, front]],
            [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [color, color, color, color],
          );
        };
        stripe(0, 0.19, z, dark);
        stripe(0.043, 0.147, z + 0.004, core);
      }
    }
  }

  // End rims: the ledges themselves, running front to back.
  for (const [x, side] of [[x0, -1], [x1, 1]] as const) {
    const inner = x - side * shelf;
    const outer = x + side * o;
    const low = lift - height;
    art.lip.facing(
      [[inner, lift, -d], [inner, lift, d], [x, lift, d], [x, lift, -d]], [0, 1, 0],
      [[0, 0], [0, 1], [1, 1], [1, 0]], [light, light, light, light],
    );
    art.lip.facing(
      [[x, lift, -d], [x, lift, d], [outer, lift - 0.05, d + o], [outer, lift - 0.05, -d]], [side * 0.8, 0.6, 0],
      [[0, 0], [0, 1], [1, 1], [1, 0]], [light, light, light, light],
    );
    art.lip.facing(
      [[outer, low, -d], [outer, low, d + o], [outer, lift - 0.05, d + o], [outer, lift - 0.05, -d]], [side, 0, 0],
      [[0, 0], [1, 0], [1, 1], [0, 1]], [lower, lower, light, light],
    );
    if (!painted) art.lip.facing(
      [[x - side * 0.04, low, -d], [x - side * 0.04, low, d + o], [outer, low, d + o], [outer, low, -d]], [0, -1, 0],
      [[0, 0], [1, 0], [1, 1], [0, 1]], [under, under, under, under],
    );
  }

  // Back rim: a thin pale strip so the far edge of the top reads against the sky.
  const back = mix(light, rgb(kit.topColor), 0.35);
  art.lip.facing(
    [[x0, lift, -d], [x1, lift, -d], [x1, lift, -d + 0.16], [x0, lift, -d + 0.16]], [0, 1, 0],
    [[0, 0], [1, 0], [1, 1], [0, 1]], [back, back, back, back],
  );
}

/** Depth of the hanging profile at `t` (0..1 across the platform). */
function profileDepth(style: ThemeKit['underside'], t: number, depth: number, seed: number, i: number): number {
  const arch = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.75);
  switch (style) {
    case 'struts': {
      // A stepped crown, narrowing in flat tiers.
      const tier = Math.floor(Math.min(t, 1 - t) * 8);
      return Math.min(depth, 0.35 + tier * depth * 0.24);
    }
    case 'hull':
      return depth * Math.pow(Math.max(0, 1 - Math.pow(2 * t - 1, 2)), 0.55);
    case 'spire':
      return depth * Math.pow(Math.max(0, 1 - Math.abs(2 * t - 1)), 1.6) + depth * 0.12 * arch;
    case 'basalt':
      return depth * arch * (0.86 + 0.14 * hash(i, seed + 3));
    case 'roots':
      return depth * Math.pow(arch, 1.3) * (0.82 + 0.18 * hash(i, seed + 5));
    default:
      return depth * arch * (0.6 + 0.4 * hash(i, seed + 11));
  }
}

/** The shaped mass under a platform, set back behind the fighters, plus hanging details. */
function addUnderside(art: PlatformArt, kit: ThemeKit, b: Block, depth: number): void {
  const inset = Math.min(0.25, (b.x1 - b.x0) * 0.04);
  const x0 = b.x0 + inset;
  const x1 = b.x1 - inset;
  const top = b.top - b.depth + 0.02;
  const steps = Math.max(4, Math.round((x1 - x0) / (kit.underside === 'basalt' ? 0.45 : 0.55)));
  const outline: V2[] = [[x0, top]];
  const bottoms: V2[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = top - Math.max(0.12, profileDepth(kit.underside, t, depth, b.seed, i));
    if (kit.underside === 'basalt' && i > 0) {
      // Square column ends: step down at each column.
      outline.push([x, outline[outline.length - 1]![1]]);
    }
    outline.push([x, y]);
    bottoms.push([x, y]);
  }
  outline.push([x1, top]);
  // The contour runs from the top left, along the hanging bottom, to the top right.
  const loop = outline;
  const deepest = Math.min(...bottoms.map((p) => p[1]));
  const upper = rgb(kit.under);
  const lowerColor = mix(rgb(kit.under), rgb(kit.faceDark), 0.6);
  const shade = (_x: number, y: number): V3 => mix(upper, lowerColor, THREE.MathUtils.clamp((top - y) / Math.max(0.5, top - deepest), 0, 1));
  art.under.polygonXY(loop, BACKDROP_Z, shade);
  art.under.polygonWalls(loop, BACKDROP_Z, -HALF_DEPTH, shade);
  addHangers(art, kit, b, bottoms, depth);
}

/** A walk-off floor's body: the full width, straight down out of view. */
function addCliff(art: PlatformArt, kit: ThemeKit, b: Block, floor: number): void {
  const top = b.top - b.depth + 0.02;
  const loop: V2[] = [[b.x0, top], [b.x0, floor], [b.x1, floor], [b.x1, top]];
  const upper = rgb(kit.under);
  const lowerColor = mix(rgb(kit.under), rgb(kit.faceDark), 0.7);
  const shade = (_x: number, y: number): V3 => mix(upper, lowerColor, THREE.MathUtils.clamp((top - y) / 6, 0, 1));
  art.under.polygonXY(loop, BACKDROP_Z, shade);
  art.under.polygonWalls(loop, BACKDROP_Z, -HALF_DEPTH, shade);
  // Ribs, strata or hull planks running along the cliff, as long low bands.
  const band = mix(lowerColor, rgb(kit.faceDark), 0.5);
  for (let i = 0; i < 4; i += 1) {
    const y = top - 0.9 - i * 1.4 - hash(i, b.seed) * 0.4;
    art.under.facing(
      [[b.x0, y - 0.08, BACKDROP_Z + 0.01], [b.x1, y - 0.08, BACKDROP_Z + 0.01], [b.x1, y, BACKDROP_Z + 0.01], [b.x0, y, BACKDROP_Z + 0.01]],
      [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [band, band, band, band],
    );
  }
  if (kit.underside === 'stalactites') {
    // Boulders in the cliff, and crystal clusters growing out of it.
    const rock = rgb(kit.under);
    const deep = rgb(kit.faceDark);
    for (let i = 0; i < 12; i += 1) {
      const cx = b.x0 + ((b.x1 - b.x0) * (i + 0.5)) / 12 + (hash(i, 51) - 0.5) * 1.5;
      const cy = top - 1.1 - hash(i, 52) * 4.5;
      const r = 0.9 + hash(i, 53) * 1.1;
      const points: V2[] = [];
      for (let k = 0; k < 7; k += 1) {
        const a = (k / 7) * Math.PI * 2;
        const rr = r * (0.75 + hash(i * 7 + k, 54) * 0.35);
        // Held inside the cliff so no rock juts past the floor's open end.
        points.push([THREE.MathUtils.clamp(cx + Math.cos(a) * rr * 1.3, b.x0, b.x1), Math.min(top - 0.15, cy + Math.sin(a) * rr)]);
      }
      const tone = mix(rock, deep, 0.15 + hash(i, 55) * 0.45);
      const lit = mix(tone, rgb(kit.face), 0.35);
      art.under.polygonXY(points, BACKDROP_Z + 0.01 + i * 0.002, (_x, y) => (y > cy ? lit : tone));
    }
    const glow = rgb(kit.glow, 0.9);
    for (let i = 0; i < 6; i += 1) {
      const x = b.x0 + 2.5 + ((b.x1 - b.x0 - 5) * (i + hash(i, 31) * 0.6)) / 6;
      const y = top - 1 - hash(i, 33) * 3.4;
      const size = 0.35 + hash(i, 35) * 0.3;
      const z = BACKDROP_Z + 0.04;
      addCrystal(art.glow, x, y, z, size, glow);
      addCrystal(art.glow, x - size * 0.7, y - size * 0.2, z, size * 0.65, mix(glow, rgb(kit.lip), 0.3));
      addCrystal(art.glow, x + size * 0.65, y - size * 0.3, z, size * 0.5, glow);
    }
  }
  if (kit.underside === 'hull') {
    const glow = rgb(kit.glow, 0.8);
    for (let x = b.x0 + 3; x < b.x1 - 2; x += 4.2) addDisc(art.glow, x, top - 1.05, BACKDROP_Z + 0.02, 0.2, glow);
  }
}

/** Things that hang from an underside: spikes, roots, struts, gold rings, lava drips. */
function addHangers(art: PlatformArt, kit: ThemeKit, b: Block, bottoms: V2[], depth: number): void {
  const z = (BACKDROP_Z - HALF_DEPTH) / 2;
  const under = rgb(kit.under);
  const dark = rgb(kit.faceDark);
  const count = bottoms.length;
  switch (kit.underside) {
    case 'stalactites':
    case 'rock': {
      for (let i = 1; i < count - 1; i += 2) {
        const [x, y] = bottoms[i]!;
        const length = (kit.underside === 'stalactites' ? 0.45 : 0.25) + hash(i, b.seed + 17) * depth * 0.28;
        art.under.spike(x, y + 0.05, z, 0.14 + hash(i, b.seed) * 0.12, length, 6, mix(under, dark, 0.35), dark);
      }
      if (kit.underside === 'stalactites') {
        const glow = rgb(kit.glow, 0.85);
        for (let i = 2; i < count - 1; i += 4) {
          const [x, y] = bottoms[i]!;
          addCrystal(art.glow, x + 0.2, y + 0.3, BACKDROP_Z + 0.02, 0.16, glow);
        }
      }
      break;
    }
    case 'icicles': {
      const ice = mix(rgb(kit.lip), rgb(kit.face), 0.35);
      const tip = rgb(kit.lip);
      for (let x = b.x0 + 0.3; x < b.x1 - 0.2; x += 0.42) {
        const i = Math.round(x * 10);
        const length = 0.25 + hash(i, b.seed + 23) * (b.oneWay ? 0.45 : 0.75);
        art.under.spike(x, b.top - b.depth + 0.02, BACKDROP_Z - 0.15, 0.07 + hash(i, b.seed) * 0.05, length, 5, ice, tip);
      }
      for (let i = 1; i < count - 1; i += 2) {
        const [x, y] = bottoms[i]!;
        art.under.spike(x, y + 0.05, z, 0.12, 0.35 + hash(i, b.seed + 2) * depth * 0.3, 5, mix(under, rgb(kit.lip), 0.2), tip);
      }
      break;
    }
    case 'roots': {
      const root = mix(dark, [0, 0, 0], 0.15);
      for (let i = 1; i < count - 1; i += 2) {
        const [x, y] = bottoms[i]!;
        let px = x;
        let py = y + 0.05;
        const length = 0.4 + hash(i, b.seed + 41) * (b.oneWay ? 0.5 : 1.1);
        for (let s = 0; s < 3; s += 1) {
          const nx = px + (hash(i * 3 + s, b.seed + 43) - 0.5) * 0.35;
          const ny = py - length / 3;
          art.under.rod([px, py, z], [nx, ny, z], 0.07 - s * 0.015, root);
          px = nx;
          py = ny;
        }
      }
      break;
    }
    case 'hull': {
      // A keel along the bottom and, on the small decks, hanging chains.
      const keel = mix(dark, [0, 0, 0], 0.2);
      for (let i = 0; i < count - 1; i += 1) {
        const [xa, ya] = bottoms[i]!;
        const [xb, yb] = bottoms[i + 1]!;
        art.under.rod([xa, ya + 0.03, z], [xb, yb + 0.03, z], 0.09, keel);
      }
      if (b.oneWay) {
        const metal = mix(rgb(kit.lip), dark, 0.55);
        for (const x of [b.x0 + 0.6, b.x1 - 0.6]) {
          for (let s = 0; s < 4; s += 1) {
            const y = b.top - b.depth - s * 0.22;
            art.under.rod([x, y, BACKDROP_Z - 0.05], [x + (s % 2 ? 0.05 : -0.05), y - 0.18, BACKDROP_Z - 0.05], 0.05, metal);
          }
        }
      }
      break;
    }
    case 'struts': {
      const strut = mix(under, rgb(kit.lip), 0.15);
      const bottom = b.top - b.depth;
      const mid = (b.x0 + b.x1) / 2;
      const deepest = Math.min(...bottoms.map((p) => p[1]));
      for (const side of [-1, 1]) {
        const xEdge = side < 0 ? b.x0 + 0.45 : b.x1 - 0.45;
        art.under.rod([xEdge, bottom, z], [mid + side * (b.x1 - b.x0) * 0.12, deepest + 0.3, z], 0.1, strut);
      }
      const glow = rgb(kit.glow, 0.9);
      // A lit strip under each hovering deck.
      art.glow.facing(
        [[b.x0 + 0.5, bottom - 0.06, BACKDROP_Z + 0.02], [b.x1 - 0.5, bottom - 0.06, BACKDROP_Z + 0.02],
          [b.x1 - 0.5, bottom - 0.02, BACKDROP_Z + 0.02], [b.x0 + 0.5, bottom - 0.02, BACKDROP_Z + 0.02]],
        [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [glow, glow, glow, glow],
      );
      if (!b.oneWay) {
        for (let i = 2; i < count - 2; i += 2) {
          const [x, y] = bottoms[i]!;
          if (b.top - b.depth - y < 0.7) continue;
          addWindow(art.glow, x, y + 0.35, BACKDROP_Z + 0.02, 0.16, 0.1, glow);
        }
      }
      break;
    }
    case 'spire': {
      const gold = rgb(kit.glow, 0.95);
      const mid = (b.x0 + b.x1) / 2;
      const deepest = Math.min(...bottoms.map((p) => p[1]));
      art.under.spike(mid, deepest + 0.4, z, 0.22, b.oneWay ? 0.45 : 0.9, 6, rgb(kit.lip), gold);
      for (const f of [0.35, 0.7]) {
        const y = b.top - b.depth - (b.top - b.depth - deepest) * f;
        // Half-width of the spire at this height, from the profile.
        let half = 0;
        for (const [x, by] of bottoms) if (by <= y) half = Math.max(half, Math.abs(x - mid));
        if (half < 0.2) continue;
        art.glow.facing(
          [[mid - half, y - 0.05, BACKDROP_Z + 0.02], [mid + half, y - 0.05, BACKDROP_Z + 0.02],
            [mid + half, y + 0.05, BACKDROP_Z + 0.02], [mid - half, y + 0.05, BACKDROP_Z + 0.02]],
          [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [gold, gold, gold, gold],
        );
      }
      break;
    }
    case 'basalt': {
      const lava = rgb(kit.glow);
      const cool = mix(lava, dark, 0.45);
      for (let i = 1; i < count - 1; i += 3) {
        const [x, y] = bottoms[i]!;
        art.glow.spike(x, y + 0.04, z, 0.06, 0.28 + hash(i, b.seed + 9) * 0.3, 5, lava, cool);
      }
      break;
    }
  }
}

/** Lit details on the front face: windows, crystals, portholes, a gold band, lava seams. */
function addFaceDetails(art: PlatformArt, kit: ThemeKit, b: Block): void {
  const z = DETAIL_Z;
  const glow = rgb(kit.glow);
  const width = b.x1 - b.x0;
  const top = b.top;
  const bottom = b.top - b.depth;
  const faceTop = top - (b.oneWay ? Math.min(kit.lipHeight, 0.13) : kit.lipHeight) - 0.06;
  const mid = (faceTop + bottom) / 2;
  switch (kit.glowDetail) {
    case 'windows': {
      if (b.oneWay) {
        art.glow.facing(
          [[b.x0 + 0.25, bottom + 0.07, z], [b.x1 - 0.25, bottom + 0.07, z], [b.x1 - 0.25, bottom + 0.11, z], [b.x0 + 0.25, bottom + 0.11, z]],
          [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [glow, glow, glow, glow],
        );
        break;
      }
      for (let x = b.x0 + 0.9; x < b.x1 - 0.6; x += 1.05) {
        if (hash(Math.round(x * 10), b.seed + 1) < 0.25) continue;
        addWindow(art.glow, x, mid, z, 0.2, 0.12, mix(glow, rgb(kit.lip), hash(Math.round(x * 7), 2) * 0.4));
      }
      break;
    }
    case 'crystals': {
      const n = Math.max(1, Math.floor(width / 3.2));
      for (let i = 0; i < n; i += 1) {
        const x = b.x0 + ((i + 0.3 + hash(i, b.seed) * 0.4) * width) / n;
        const size = (b.oneWay ? 0.11 : 0.16) + hash(i, b.seed + 4) * 0.08;
        const y = bottom + size * 0.8 + (b.oneWay ? 0 : hash(i, b.seed + 6) * (b.depth * 0.25));
        if (y + size > faceTop) continue;
        addCrystal(art.glow, x, y, z, size, glow);
        addCrystal(art.glow, x + size * 0.9, y - size * 0.25, z, size * 0.6, mix(glow, rgb(kit.lip), 0.3));
      }
      break;
    }
    case 'portholes': {
      if (b.oneWay) break;
      for (let x = b.x0 + 1.4; x < b.x1 - 1; x += 3.1) addDisc(art.glow, x, mid, z, 0.14, glow);
      break;
    }
    case 'band': {
      const h = b.oneWay ? 0.035 : 0.06;
      const y = b.oneWay ? (faceTop + bottom) / 2 : faceTop - 0.22;
      art.glow.facing(
        [[b.x0, y - h, z], [b.x1, y - h, z], [b.x1, y + h, z], [b.x0, y + h, z]],
        [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [glow, glow, glow, glow],
      );
      if (!b.oneWay) {
        for (let x = b.x0 + 1.2; x < b.x1 - 1; x += 2.4) addDiamond(art.glow, x, y - 0.34, z, 0.09, glow);
      }
      break;
    }
    case 'seams': {
      const n = Math.max(1, Math.round(width / 2.6));
      for (let i = 0; i < n; i += 1) {
        const x = b.x0 + ((i + 0.5) * width) / n + (hash(i, b.seed) - 0.5) * 0.8;
        const path: V2[] = [];
        let px = x;
        const span = faceTop - bottom - 0.08;
        for (let s = 0; s <= 3; s += 1) {
          path.push([px, faceTop - 0.02 - (span * s) / 3]);
          px += (hash(i * 5 + s, b.seed + 13) - 0.5) * 0.45;
        }
        addRibbon(art.glow, path, b.oneWay ? 0.035 : 0.05, z, glow, mix(glow, rgb(kit.faceDark), 0.3));
      }
      break;
    }
    case 'none':
      break;
  }
}

function addWindow(bucket: MeshBucket, x: number, y: number, z: number, w: number, h: number, color: V3): void {
  bucket.facing(
    [[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]],
    [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [color, color, color, color],
  );
}

function addDiamond(bucket: MeshBucket, x: number, y: number, z: number, r: number, color: V3): void {
  bucket.polygonXY([[x, y - r], [x + r * 0.7, y], [x, y + r], [x - r * 0.7, y]], z, () => color);
}

function addCrystal(bucket: MeshBucket, x: number, y: number, z: number, size: number, color: V3): void {
  const lit = mix(color, [1, 1, 1], 0.35);
  bucket.polygonXY([[x - size * 0.32, y - size * 0.5], [x + size * 0.32, y - size * 0.5], [x + size * 0.3, y + size * 0.55], [x, y + size], [x - size * 0.3, y + size * 0.55]], z,
    (_px, py) => (py > y + size * 0.5 ? lit : color));
}

function addDisc(bucket: MeshBucket, x: number, y: number, z: number, r: number, color: V3): void {
  const points: V2[] = [];
  for (let i = 0; i < 8; i += 1) points.push([x + Math.cos((i / 8) * Math.PI * 2) * r, y + Math.sin((i / 8) * Math.PI * 2) * r]);
  bucket.polygonXY(points, z, () => color);
}

/** A flat strip along a polyline, facing the camera. */
function addRibbon(bucket: MeshBucket, path: readonly V2[], width: number, z: number, color: V3, end: V3): void {
  for (let i = 0; i < path.length - 1; i += 1) {
    const [ax, ay] = path[i]!;
    const [bx, by] = path[i + 1]!;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (-(by - ay) / len) * width * 0.5;
    const ny = ((bx - ax) / len) * width * 0.5;
    const ca = mix(color, end, i / (path.length - 1));
    const cb = mix(color, end, (i + 1) / (path.length - 1));
    bucket.facing(
      [[ax - nx, ay - ny, z], [ax + nx, ay + ny, z], [bx + nx, by + ny, z], [bx - nx, by - ny, z]],
      [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [ca, ca, cb, cb],
    );
  }
}
