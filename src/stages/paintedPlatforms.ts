import * as THREE from 'three';
import type { PlatformDef, StageDef } from '../data/types';
import type { PaintKit, PaintStrip } from './paintKits';
import { BACKDROP_Z, HALF_DEPTH, ONE_WAY_DEPTH, SOLID_DEPTH } from './platformArt';

/**
 * Painted platform masses.
 *
 * Each platform is one painting that lies in the plane of the platform's front
 * edge (z = HALF_DEPTH): its walking edge is the collider's top, it ends at the
 * collider's ends, and it hangs below as deep as the painting goes. It comes
 * from one strip of the theme's atlas: a left end, a middle repeated as often
 * as the width needs, and a right end. A platform's strip is scaled evenly
 * (never on one axis alone) so a whole number of middles fits its width.
 *
 * Only the band down to the bottom of the collider is drawn in that front
 * plane. Everything lower is drawn on a card set back at BACKDROP_Z, behind
 * every fighter, and each pixel of the card shows the point of the painting
 * that lies on the same line of sight in the front plane. So from any camera
 * the painting looks flat and whole, its edges sit exactly on the collider, and
 * a fighter under a ledge is still drawn in front of it.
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

/** Where the fade into the backdrop's haze starts (share of the depth below the band) and how far it goes. */
const MIST: Record<'ground' | 'deck', readonly [number, number]> = { ground: [0.42, 1], deck: [0.55, 0.4] };

export interface StripPlan {
  /** Uniform scale of the strip, 1 at its painted size. */
  scale: number;
  /** Copies of the middle between the two ends. */
  tiles: number;
}

/** The number of middles, and the even scale, that make a strip exactly `width` long with the least scaling. */
export function planStrip(strip: PaintStrip, width: number): StripPlan {
  const ends = (strip.capLeft + strip.capRight) / strip.pxPerUnit;
  const tile = strip.tile / strip.pxPerUnit;
  let best: StripPlan = { scale: width / ends, tiles: 0 };
  // A strip with no middle is one piece, scaled as a whole.
  for (let tiles = 1; strip.tile > 0 && tiles <= 64; tiles += 1) {
    const scale = width / (ends + tiles * tile);
    if (Math.abs(Math.log(scale)) < Math.abs(Math.log(best.scale))) best = { scale, tiles };
    if (scale < 0.5) break;
  }
  return best;
}

/** One platform's painting, in world units. */
export interface PaintedPlatform {
  x0: number;
  x1: number;
  top: number;
  /** Bottom of the band in the front plane: the collider's bottom. */
  bandBottom: number;
  /** Lowest point of the painting. */
  bottom: number;
  strip: 'ground' | 'deck';
  plan: StripPlan;
}

export function paintedPlatform(kit: PaintKit, platform: PlatformDef): PaintedPlatform {
  const strip = platform.oneWay ? 'deck' : 'ground';
  const plan = planStrip(kit[strip], platform.w);
  return {
    x0: platform.x - platform.w / 2,
    x1: platform.x + platform.w / 2,
    top: platform.y,
    bandBottom: platform.y - (platform.oneWay ? ONE_WAY_DEPTH : SOLID_DEPTH),
    bottom: platform.y - (kit[strip].height / kit[strip].pxPerUnit) * plan.scale,
    strip,
    plan,
  };
}

/** Where a point of the front plane is seen on the card plane from a camera. */
export function onCard(camera: { x: number; y: number; z: number }, x: number, y: number): [number, number] {
  const k = (camera.z - BACKDROP_Z) / (camera.z - PAINT_Z);
  return [camera.x + (x - camera.x) * k, camera.y + (y - camera.y) * k];
}

/** Collects the painted quads with each platform's painting parameters on every corner. */
export class PaintBucket {
  readonly positions: number[] = [];
  /** x0, top, atlas pixels per world unit, copies of the middle. */
  readonly frames: number[] = [];
  /** 0 ground strip, 1 deck strip. */
  readonly strips: number[] = [];
  readonly indices: number[] = [];

  get triangleCount(): number {
    return this.indices.length / 3;
  }

  quad(p: PaintedPlatform, kit: PaintKit, x0: number, x1: number, y0: number, y1: number, z: number): void {
    const base = this.positions.length / 3;
    const unit = kit[p.strip].pxPerUnit / p.plan.scale;
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const) {
      this.positions.push(x, y, z);
      this.frames.push(p.x0, p.top, unit, p.plan.tiles);
      this.strips.push(p.strip === 'ground' ? 0 : 1);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  toGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('frame', new THREE.Float32BufferAttribute(this.frames, 4));
    geometry.setAttribute('strip', new THREE.Float32BufferAttribute(this.strips, 1));
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

/**
 * The front band of every platform, exactly over its collider's front, and the
 * set-back card that carries the rest of its painting. Cards come first: they
 * sit behind the bands, so soft edges blend over what is already drawn.
 */
export function buildPaintedPlatforms(def: StageDef, kit: PaintKit): PaintBucket {
  const bucket = new PaintBucket();
  const platforms = def.platforms.map((platform) => paintedPlatform(kit, platform));
  for (const p of platforms) {
    bucket.quad(p, kit, p.x0 - CARD_MARGIN.side, p.x1 + CARD_MARGIN.side, p.bottom - CARD_MARGIN.below, p.top + CARD_MARGIN.above, BACKDROP_Z);
  }
  for (const p of platforms) bucket.quad(p, kit, p.x0, p.x1, p.bandBottom, p.top, PAINT_Z);
  return bucket;
}

const VERTEX = /* glsl */ `
attribute vec4 frame;
attribute float strip;
varying vec3 vWorld;
varying vec4 vFrame;
varying float vStrip;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vFrame = frame;
  vStrip = strip;
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec2 atlasSize;
uniform vec3 mistColor;
// Per strip: atlas row of the walking edge, height, left end, middle.
uniform vec4 stripA[2];
// Per strip: right end, band depth in world units, fade start, fade amount.
uniform vec4 stripB[2];
varying vec3 vWorld;
varying vec4 vFrame;
varying float vStrip;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  int s = vStrip > 0.5 ? 1 : 0;
  vec4 a = stripA[s];
  vec4 b = stripB[s];
  // The point of the front plane on this line of sight (itself, on the band).
  float k = (cameraPosition.z - ${PAINT_Z.toFixed(3)}) / (cameraPosition.z - vWorld.z);
  vec2 p = cameraPosition.xy + (vWorld.xy - cameraPosition.xy) * k;
  float unit = vFrame.z;
  float tiles = vFrame.w;
  // Painting pixels from its left end and down from its walking edge.
  float along = (p.x - vFrame.x) * unit;
  float down = (vFrame.y - p.y) * unit;
  // Gradients of the unwrapped position, so the jump back to the start of the middle picks no blurry mip.
  vec2 unwrapped = vec2(along, a.x + down) / atlasSize;
  vec2 gradX = dFdx(unwrapped) * vec2(1.0, -1.0);
  vec2 gradY = dFdy(unwrapped) * vec2(1.0, -1.0);
  float pixel = fwidth(down);
  float span = a.z + tiles * a.w + b.x;
  if (along < 0.0 || along > span || down < 0.0 || down > a.y) discard;
  // The band in front draws the painting down to the collider's bottom. The
  // card starts a pixel and a half under it, so no gap shows at the join.
  if (vWorld.z < ${PAINT_Z.toFixed(3)} - 0.01 && down < b.y * unit - 1.5 * pixel) discard;
  float column = along < a.z ? along
    : along < a.z + tiles * a.w ? a.z + mod(along - a.z, a.w)
    : along - (tiles - 1.0) * a.w;
  vec2 uv = vec2(column, a.x + down) / atlasSize;
  uv.y = 1.0 - uv.y;
  vec4 paint = textureGrad(map, uv, gradX, gradY);
  // The bottom of a mass sinks into the backdrop's haze, then fades out.
  float below = (down - b.y * unit) / max(1.0, a.y - b.y * unit);
  float mist = clamp((below - b.z) / max(0.001, 1.0 - b.z), 0.0, 1.0) * b.w;
  vec3 color = mix(paint.rgb, mistColor, mist * 0.8);
  float alpha = paint.a * (1.0 - smoothstep(0.72, 1.0, mist));
  if (alpha < 0.04) discard;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`;

/**
 * Unlit, like the backdrop plates, so the painting keeps its own light and
 * colours. One material for every painted quad of a stage: one draw call.
 */
export function makePaintMaterial(map: THREE.Texture, kit: PaintKit): THREE.ShaderMaterial {
  const strips = [kit.ground, kit.deck] as const;
  const bands = [SOLID_DEPTH, ONE_WAY_DEPTH] as const;
  const mists = [MIST.ground, MIST.deck] as const;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map },
      atlasSize: { value: new THREE.Vector2(kit.width, kit.height) },
      mistColor: { value: new THREE.Color(kit.mist) },
      stripA: { value: strips.map((s) => new THREE.Vector4(s.y, s.height, s.capLeft, s.tile)) },
      stripB: { value: strips.map((s, i) => new THREE.Vector4(s.capRight, bands[i]!, mists[i]![0], mists[i]![1])) },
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
