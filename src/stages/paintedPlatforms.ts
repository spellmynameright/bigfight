import * as THREE from 'three';
import type { PlatformDef, StageDef } from '../data/types';
import type { PaintKit, PaintSet, PaintStrip } from './paintKits';
import { BACKDROP_Z, DECK_DEPTH, HALF_DEPTH, ONE_WAY_DEPTH, SOLID_DEPTH } from './platformArt';

/**
 * Painted platform masses.
 *
 * Each platform is one painting that lies in the plane of the platform's front
 * edge (z = HALF_DEPTH): its walking edge is the collider's top, it ends at the
 * collider's ends, and it hangs below as deep as the painting goes. The ground
 * is one long painting joined from several, each used once, so nothing in it
 * repeats; floating decks take the kit's deck paintings in turn. A painting is
 * scaled evenly (never on one axis alone) to its platform's width.
 *
 * Under the ground's painting hangs its underside: one deep painting of the
 * whole mass below it, as wide as the ground, drawn behind the ground's own
 * painting and showing wherever that one ends.
 *
 * Only the band down to the bottom of the collider is drawn in that front
 * plane. Everything lower is drawn on a card set back at BACKDROP_Z, behind
 * every fighter, and each pixel of the card shows the point of the painting
 * that lies on the same line of sight in the front plane. So from any camera
 * the painting looks flat and whole, its edges sit exactly on the collider, and
 * a fighter under a ledge is still drawn in front of it. Chains that hold a
 * deck up are drawn on the same card, above its walking edge, the same way.
 *
 * Fold the strip around both ends of the collider. Start inside its rounded
 * corners so the rim has a solid, textured support when seen from below.
 */

/** The painting's plane: the platforms' front edge. */
export const PAINT_Z = HALF_DEPTH;
/**
 * How far a card reaches past its painting. A point of the painting lands on
 * the card further from the middle of the view than it is, by up to 2.65 / 9
 * of its offset at the near camera (10.5 from the fighters' plane). Within a
 * 42 degree view that is at most 1.02 units up or down and 3.6 to either side
 * on a 32:9 screen. Above, the card reaches past the walking edge, because a
 * camera below a deck sees the painting under its band land higher.
 */
export const CARD_MARGIN = { side: 4, above: 1, below: 1.2 } as const;
/** How far chains run up from a deck's walking edge: past the top of every view. */
export const CHAIN_RISE = 26;
/** The most strips a kit has: the ground and three deck paintings. */
export const MAX_STRIPS = 4;
/** The side of a slab, turned from the light, is drawn this much darker than the painting's front. */
const END_SHADE = 0.8;

/**
 * Where the fade into the backdrop's haze starts (share of the depth below the
 * band) and how far it goes. The ground's underside only takes on some haze,
 * so its hanging outline still reads against the backdrop.
 */
const MIST: Record<'ground' | 'deck', readonly [number, number]> = { ground: [0.3, 0.5], deck: [0.55, 0.4] };

/** One platform's painting, in world units. */
export interface PaintedPlatform {
  x0: number;
  x1: number;
  top: number;
  /** Bottom of the band in the front plane: the collider's bottom. */
  bandBottom: number;
  /** Lowest point of the painting, its underside included. */
  bottom: number;
  /** 0 for the ground's painting, 1 + k for deck painting k. */
  strip: number;
  /** Atlas pixels per world unit as drawn. */
  unit: number;
  /** World x of each chain the platform hangs from. */
  chains: readonly number[];
}

/** The strip a set draws for strip index `strip`. */
export function setStrip(set: PaintSet, strip: number): PaintStrip {
  return strip === 0 ? set.ground : set.decks[strip - 1]!;
}

/**
 * The underside's atlas pixels per one of the ground painting's: both cover
 * the ground's whole width.
 */
export function underScale(set: PaintSet): number {
  return set.under ? set.under.span / set.ground.span : 0;
}

/**
 * A platform's painting. Solid ground takes the ground painting; the stage's
 * `deck`th floating deck takes the kit's deck paintings in turn.
 */
export function paintedPlatform(kit: PaintKit, set: PaintSet, platform: PlatformDef, deck: number): PaintedPlatform {
  const x0 = platform.x - platform.w / 2;
  const index = platform.oneWay ? deck % kit.decks.length : -1;
  const strip = index + 1;
  const source = setStrip(set, strip);
  const unit = source.span / platform.w;
  let depth = source.height / unit;
  if (strip === 0 && set.under) depth = Math.max(depth, set.under.drop + set.under.height / (unit * underScale(set)));
  return {
    x0,
    x1: x0 + platform.w,
    top: platform.y,
    bandBottom: platform.y - (platform.oneWay ? ONE_WAY_DEPTH : SOLID_DEPTH),
    bottom: platform.y - depth,
    strip,
    unit,
    chains: index >= 0 ? (kit.decks[index]!.chains ?? []).map((share) => x0 + share * platform.w) : [],
  };
}

/** Every platform's painting, in the stage's order. */
export function paintedPlatforms(def: StageDef, kit: PaintKit, set: PaintSet): PaintedPlatform[] {
  let decks = 0;
  return def.platforms.map((platform) => paintedPlatform(kit, set, platform, platform.oneWay ? decks++ : 0));
}

/** Where a point of the front plane is seen on the card plane from a camera. */
export function onCard(camera: { x: number; y: number; z: number }, x: number, y: number): [number, number] {
  const k = (camera.z - BACKDROP_Z) / (camera.z - PAINT_Z);
  return [camera.x + (x - camera.x) * k, camera.y + (y - camera.y) * k];
}

/** What a painted quad draws. */
export const enum PaintPart {
  /** The front band, or the set-back card. */
  Front = 0,
  /** The slab's left end. */
  LeftEnd = 1,
  /** The slab's right end. */
  RightEnd = 2,
  /** Shadowed return behind the lower contour of a deck. */
  Bottom = 3,
}

/** No chain: further than any view reaches. */
const NO_CHAIN = 1e5;

/** Collects the painted quads with each platform's painting parameters on every corner. */
export class PaintBucket {
  readonly positions: number[] = [];
  /** x0, top, atlas pixels per world unit, strip. */
  readonly frames: number[] = [];
  /** World x of up to two chains. */
  readonly chains: number[] = [];
  readonly parts: number[] = [];
  readonly indices: number[] = [];

  get triangleCount(): number {
    return this.indices.length / 3;
  }

  /** A quad from its four corners, counter-clockwise as seen from the side it faces. */
  quad(p: PaintedPlatform, part: PaintPart, corners: readonly (readonly [number, number, number])[]): void {
    const base = this.positions.length / 3;
    for (const corner of corners) {
      this.positions.push(...corner);
      this.frames.push(p.x0, p.top, p.unit, p.strip);
      this.chains.push(p.chains[0] ?? NO_CHAIN, p.chains[1] ?? NO_CHAIN);
      this.parts.push(part);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** A quad facing the viewer in the plane z. */
  front(p: PaintedPlatform, x0: number, x1: number, y0: number, y1: number, z: number): void {
    this.quad(p, PaintPart.Front, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);
  }

  toGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('frame', new THREE.Float32BufferAttribute(this.frames, 4));
    geometry.setAttribute('chains', new THREE.Float32BufferAttribute(this.chains, 2));
    geometry.setAttribute('part', new THREE.Float32BufferAttribute(this.parts, 1));
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

/**
 * The set-back card that carries each platform's painting below its band and
 * its chains, then the front band of every platform exactly over its
 * collider's front, then both ends of each slab. Cards come first: they sit
 * behind the bands, so soft edges blend over what is already drawn.
 */
export function buildPaintedPlatforms(def: StageDef, kit: PaintKit, set: PaintSet): PaintBucket {
  const bucket = new PaintBucket();
  const platforms = paintedPlatforms(def, kit, set);
  for (const p of platforms) {
    const above = p.chains.length ? CHAIN_RISE * 1.5 : CARD_MARGIN.above;
    bucket.front(p, p.x0 - CARD_MARGIN.side, p.x1 + CARD_MARGIN.side, p.bottom - CARD_MARGIN.below, p.top + above, BACKDROP_Z);
  }
  for (const p of platforms) bucket.front(p, p.x0, p.x1, p.bandBottom, p.top, PAINT_Z);
  const d = HALF_DEPTH;
  for (const p of platforms) {
    const { x0, x1, bandBottom: b, top: t } = p;
    if (p.strip > 0) bucket.quad(p, PaintPart.Bottom, [[x0, b, -d], [x1, b, -d], [x1, b, d], [x0, b, d]]);
    bucket.quad(p, PaintPart.LeftEnd, [[x0, b, -d], [x0, b, d], [x0, t, d], [x0, t, -d]]);
    bucket.quad(p, PaintPart.RightEnd, [[x1, b, d], [x1, b, -d], [x1, t, -d], [x1, t, d]]);
  }
  return bucket;
}

const VERTEX = /* glsl */ `
attribute vec4 frame;
attribute vec2 chains;
attribute float part;
varying vec3 vWorld;
varying vec4 vFrame;
varying vec2 vChains;
varying float vPart;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vFrame = frame;
  vChains = chains;
  vPart = part;
  gl_Position = projectionMatrix * viewMatrix * world;
  if (frame.w > 0.5) { ${DECK_DEPTH} }
  #include <logdepthbuf_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec2 atlasSize;
uniform vec3 mistColor;
// Per strip: atlas x and row of its walking edge, length, height.
uniform vec4 stripA[${MAX_STRIPS}];
// Per strip: pixels per atlas row, rows between them, band depth in world units, fade start.
uniform vec4 stripB[${MAX_STRIPS}];
// Per strip: fade amount.
uniform float stripMist[${MAX_STRIPS}];
// The ground's underside, in its own atlas: x and row of its first row, length, height (length 0
// when it has none), then pixels per atlas row, rows between them, how far under the walking edge it
// starts in world units, and its atlas pixels per one of the ground painting's.
uniform sampler2D underMap;
uniform vec2 underSize;
uniform vec4 underA;
uniform vec4 underB;
// One repeat of the chain's links: atlas x, y, width, height. Width 0 when the kit has none.
uniform vec4 chainRect;
uniform float chainWidth;
varying vec3 vWorld;
varying vec4 vFrame;
varying vec2 vChains;
varying float vPart;
#include <common>
#include <logdepthbuf_pars_fragment>

// The atlas point of a strip's pixel: a long strip carries on a row lower past each chunk.
vec2 atlasAt(vec4 a, vec4 b, float along, float down) {
  float row = clamp(floor(along / b.x), 0.0, floor((a.z - 1.0) / b.x));
  return vec2(a.x + along - row * b.x, a.y + row * b.y + down);
}

vec4 sampleAt(vec2 pixel, vec2 gradX, vec2 gradY) {
  vec2 uv = pixel / atlasSize;
  uv.y = 1.0 - uv.y;
  return textureGrad(map, uv, gradX, gradY);
}

// The same in the underside's atlas, from gradients in its pixels.
vec4 sampleUnder(vec2 pixel, vec2 gradX, vec2 gradY) {
  vec2 uv = pixel / underSize;
  uv.y = 1.0 - uv.y;
  return textureGrad(underMap, uv, gradX / underSize * vec2(1.0, -1.0), gradY / underSize * vec2(1.0, -1.0));
}

void main() {
  #include <logdepthbuf_fragment>
  int s = int(vFrame.w + 0.5);
  vec4 a = stripA[s];
  vec4 b = stripB[s];
  float unit = vFrame.z;
  bool bottom = vPart > 2.5;
  bool end = vPart > 0.5 && !bottom;
  bool card = vPart < 0.5 && vWorld.z < ${PAINT_Z.toFixed(3)} - 0.01;
  // The point of the front plane on this line of sight (itself, on the band and the ends).
  vec2 p = vWorld.xy;
  if (!end) {
    float k = (cameraPosition.z - ${PAINT_Z.toFixed(3)}) / (cameraPosition.z - vWorld.z);
    p = cameraPosition.xy + (vWorld.xy - cameraPosition.xy) * k;
  }
  // The outermost pixels of a rounded slab are transparent. Wrap the solid
  // section down each side instead of stretching a single column into a gap.
  float inset = min(a.z * 0.45, (0.32 + ${PAINT_Z.toFixed(2)} - vWorld.z) * unit);
  float along = end ? (vPart < 1.5 ? inset : a.z - inset) : (p.x - vFrame.x) * unit;
  float down = (vFrame.y - p.y) * unit;
  // Gradients of the unwrapped position, so a jump to the next atlas row picks no blurry mip.
  vec2 pixelX = dFdx(vec2(along, down));
  vec2 pixelY = dFdy(vec2(along, down));
  vec2 gradX = pixelX / atlasSize * vec2(1.0, -1.0);
  vec2 gradY = pixelY / atlasSize * vec2(1.0, -1.0);
  if (down < 0.0) {
    // Above a deck's walking edge only its chains are drawn, on the card.
    if (!card || chainRect.z <= 0.0) discard;
    float dx = abs(p.x - vChains.x) < abs(p.x - vChains.y) ? p.x - vChains.x : p.x - vChains.y;
    if (abs(dx) > chainWidth * 0.5 || -down > ${CHAIN_RISE.toFixed(1)} * unit) discard;
    float links = chainRect.z / chainWidth;
    vec2 chain = vec2((dx / chainWidth + 0.5) * chainRect.z, -down / unit * links);
    vec2 cx = dFdx(chain) / atlasSize * vec2(1.0, -1.0);
    vec2 cy = dFdy(chain) / atlasSize * vec2(1.0, -1.0);
    // Kept half a pixel inside the repeat, so filtering never reaches the gutter around it.
    float row = clamp(chainRect.w - mod(chain.y, chainRect.w), 0.5, chainRect.w - 0.5);
    vec4 link = sampleAt(chainRect.xy + vec2(chain.x, row), cx, cy);
    if (link.a < 0.04) discard;
    gl_FragColor = vec4(link.rgb, link.a);
    #include <colorspace_fragment>
    return;
  }
  // The band in front draws the painting down to the collider's bottom. The
  // card starts a pixel and a half under it, so no gap shows at the join.
  float pixel = fwidth(down);
  if (card && down < b.z * unit - 1.5 * pixel) discard;
  vec4 paint = along < 0.0 || along > a.z || down > a.w ? vec4(0.0) : sampleAt(atlasAt(a, b, along, down), gradX, gradY);
  if (bottom) {
    // Only the part outside the painted silhouette needs a return. Keep
    // the rest of the mass behind fighters crossing underneath this deck.
    float depth = ${PAINT_Z.toFixed(2)} - vWorld.z;
    vec2 uv = vec2(clamp((vWorld.x - vFrame.x) * unit, a.z * 0.08, a.z * 0.92),
                   (0.12 + depth * 0.07) * unit);
    vec4 stone = sampleAt(atlasAt(a, b, uv.x, uv.y), gradX, gradY);
    if (paint.a > 0.5) discard;
    gl_FragColor = vec4(stone.rgb * (0.28 + 0.1 * depth), 1.0);
    #include <colorspace_fragment>
    return;
  }
  // The mass's depth in this painting's pixels.
  float mass = a.w;
  if (s == 0 && card && underA.z > 0.0) {
    // The underside, behind the ground's painting.
    float scale = underB.w;
    float uAlong = along * scale;
    float uDown = (down - underB.z * unit) * scale;
    mass = max(mass, underB.z * unit + underA.w / scale);
    if (uAlong >= 0.0 && uAlong <= underA.z && uDown >= 0.0 && uDown <= underA.w) {
      vec4 under = sampleUnder(atlasAt(underA, underB, uAlong, uDown), pixelX * scale, pixelY * scale);
      float alpha = paint.a + under.a * (1.0 - paint.a);
      paint = vec4((paint.rgb * paint.a + under.rgb * under.a * (1.0 - paint.a)) / max(alpha, 1e-4), alpha);
    }
  }
  if (paint.a <= 0.0) discard;
  // The bottom of a mass sinks into the backdrop's haze, then fades out.
  float below = (down - b.z * unit) / max(1.0, mass - b.z * unit);
  float mist = clamp((below - b.w) / max(0.001, 1.0 - b.w), 0.0, 1.0) * stripMist[s];
  vec3 color = mix(paint.rgb, mistColor, mist * 0.8) * (end ? ${END_SHADE.toFixed(2)} : 1.0);
  float alpha = paint.a * (1.0 - smoothstep(0.72, 1.0, mist));
  if (alpha < (end ? 0.5 : 0.04)) discard;
  gl_FragColor = vec4(color, end ? 1.0 : alpha);
  #include <colorspace_fragment>
}
`;

/**
 * Unlit, like the backdrop plates, so the painting keeps its own light and
 * colours. One material for every painted quad of a stage: one draw call.
 */
export function makePaintMaterial(map: THREE.Texture, kit: PaintKit, set: PaintSet, underMap: THREE.Texture | null): THREE.ShaderMaterial {
  const strips = [set.ground, ...set.decks];
  const pad = <T>(values: T[], fill: T): T[] => [...values, ...Array<T>(MAX_STRIPS - values.length).fill(fill)];
  const band = (i: number): number => (i === 0 ? SOLID_DEPTH : ONE_WAY_DEPTH);
  const mist = (i: number): readonly [number, number] => (i === 0 ? MIST.ground : MIST.deck);
  const chain = set.chain;
  const under = set.under;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map },
      atlasSize: { value: new THREE.Vector2(set.width, set.height) },
      mistColor: { value: new THREE.Color(kit.mist) },
      stripA: { value: pad(strips.map((s) => new THREE.Vector4(s.x, s.y, s.span, s.height)), new THREE.Vector4()) },
      stripB: { value: pad(strips.map((s, i) => new THREE.Vector4(s.chunk, s.stride, band(i), mist(i)[0])), new THREE.Vector4(1, 0, 0, 0)) },
      stripMist: { value: pad(strips.map((_, i) => mist(i)[1]), 0) },
      chainRect: { value: chain ? new THREE.Vector4(chain.x, chain.y, chain.width, chain.height) : new THREE.Vector4() },
      chainWidth: { value: kit.chainWidth ?? 1 },
      // Without an underside the atlas stands in, never sampled.
      underMap: { value: under && underMap ? underMap : map },
      underSize: { value: under ? new THREE.Vector2(under.atlasWidth, under.atlasHeight) : new THREE.Vector2(1, 1) },
      underA: { value: under && underMap ? new THREE.Vector4(under.x, under.y, under.span, under.height) : new THREE.Vector4() },
      underB: { value: under ? new THREE.Vector4(under.chunk, under.stride, under.drop, underScale(set)) : new THREE.Vector4(1, 0, 0, 0) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: true,
    fog: false,
    toneMapped: false,
  });
  material.name = 'stage-paint';
  return material;
}
