import * as THREE from 'three';
import type { PlateTheme } from './plates';

/**
 * Slow living things in the painted backdrops: each stage's plates carry two,
 * drawn by the plates' own shader from the paintings themselves, so they add
 * no draw call and no texture. They follow render time only (nothing in the
 * fight reads them), move no faster than a slow breath, never flash, and hold
 * still when reduced motion is on.
 *
 * Places are given in the painting's own coordinates: x from its left edge,
 * y from its top edge, both 0 to 1. Colours pick painted parts by hue (degrees),
 * least saturation and least brightness, read in the painting's sRGB values.
 */
export type LivingEffect =
  /** A lit part brightens and dims; with `phase`, parts further right follow later, so they glow in turn. */
  | { kind: 'glow'; hue: [number, number]; saturation: number; value: number; area?: Area; amount: number; period: number; phase?: number }
  /** A lit part's light moves along it as a soft pattern: lava running down, an aurora rippling. */
  | { kind: 'flow'; hue: [number, number]; saturation: number; value: number; area?: Area; amount: number; scale: [number, number]; velocity: [number, number] }
  /** Turn the circular dial inside its bezel. The two share a plain border. */
  | { kind: 'spin'; area: Area; period: number }
  /** One part of the painting rocks or slides a little, and back. */
  | { kind: 'sway'; area: Area; feather: number; offset: [number, number]; period: number }
  /** A soft drifting veil of the given colour over a band: fog rolling, mist over the sea, snow on the wind. */
  | { kind: 'mist'; area: Area; feather: number; colour: number; amount: number; scale: [number, number]; velocity: [number, number] };

/** [left, top, right, bottom], 0 to 1 across the painting. */
type Area = [number, number, number, number];

/** At most this many living things on one plate. */
export const LIVING_PER_PLATE = 2;
/** The fastest any of them may repeat, in seconds: a slow breath. */
export const SLOWEST_BREATH = 5;

const EVERYWHERE: Area = [0, 0, 1, 1];

// Bounding box in the source illustrations' 1600 by 900 coordinates.
function dial(x: number, y: number, radius: number): Area {
  return [(x - radius) / 1600, (y - radius) / 900, (x + radius) / 1600, (y + radius) / 900];
}

/** Each theme's living things, by plate layer name. */
export const LIVING: Readonly<Record<PlateTheme, Readonly<Record<string, readonly LivingEffect[]>>>> = {
  kiteport: {
    far: [
      { kind: 'sway', area: [0.67, 0.135, 0.9, 0.38], feather: 0.045, offset: [0.002, -0.0044], period: 5.6 },
      { kind: 'mist', area: [0, 0.58, 1, 0.96], feather: 0.09, colour: 0xfff9f0, amount: 0.24, scale: [6, 16], velocity: [0.025, 0] },
    ],
  },
  clockgarden: {
    far: [{ kind: 'spin', area: dial(445, 302, 49 * 1.63), period: 24 }],
    near: [{ kind: 'glow', hue: [158, 195], saturation: 0.24, value: 0.64, amount: 0.19, period: 7, phase: 1.5 }],
  },
  moonspire: {
    far: [{ kind: 'flow', hue: [140, 202], saturation: 0.21, value: 0.5, area: [0, 0, 1, 0.42], amount: 0.28, scale: [16, 2], velocity: [-0.011, 0.006] }],
    near: [{ kind: 'spin', area: dial(1424, 462, 81 * 1.11), period: 38 }],
  },
  volcano: {
    // The lava breathes its glow, and its light runs down the streams.
    far: [
      { kind: 'glow', hue: [8, 48], saturation: 0.55, value: 0.75, amount: 0.12, period: 6 },
      { kind: 'flow', hue: [8, 48], saturation: 0.55, value: 0.75, amount: 0.16, scale: [18, 9], velocity: [0, 0.02] },
    ],
    near: [
      { kind: 'glow', hue: [8, 48], saturation: 0.55, value: 0.75, amount: 0.12, period: 6 },
      { kind: 'flow', hue: [8, 48], saturation: 0.55, value: 0.75, amount: 0.16, scale: [14, 7], velocity: [0, 0.02] },
    ],
  },
  ghostship: {
    // Mist rolls over the sea, and the far ship rides the swell.
    far: [
      { kind: 'mist', area: [0, 0.56, 1, 0.82], feather: 0.06, colour: 0xa6ddd0, amount: 0.22, scale: [5, 14], velocity: [0.006, 0] },
      { kind: 'sway', area: [0.855, 0.5, 0.925, 0.645], feather: 0.012, offset: [0.002, 0.004], period: 7 },
    ],
  },
  rooftop: {
    // Tower windows glow in turn, and the cloud sea drifts through the city's feet.
    far: [
      { kind: 'glow', hue: [178, 210], saturation: 0.3, value: 0.7, amount: 0.2, period: 9, phase: 2.5 },
      { kind: 'mist', area: [0, 0.66, 1, 1], feather: 0.06, colour: 0xd8e6ff, amount: 0.25, scale: [4, 12], velocity: [0.005, 0] },
    ],
    near: [
      { kind: 'glow', hue: [178, 210], saturation: 0.3, value: 0.7, amount: 0.2, period: 9, phase: 2.5 },
    ],
  },
  peak: {
    // Cloud banks drift at two depths: the far sea of cloud one way, the low cloud round the nearer slopes the other.
    far: [
      { kind: 'mist', area: [0, 0.6, 1, 1], feather: 0.05, colour: 0xeef4ff, amount: 0.25, scale: [3.5, 12], velocity: [0.004, 0] },
    ],
    mid: [
      { kind: 'mist', area: [0, 0.74, 1, 1], feather: 0.06, colour: 0xe6f0ff, amount: 0.3, scale: [5, 10], velocity: [-0.008, 0] },
    ],
  },
  ice: {
    // The aurora ripples, and snow drifts on the wind over the ice field.
    far: [
      { kind: 'flow', hue: [130, 190], saturation: 0.12, value: 0.6, area: [0, 0, 1, 0.5], amount: 0.3, scale: [7, 1.5], velocity: [0.012, 0] },
      { kind: 'mist', area: [0, 0.58, 1, 1], feather: 0.06, colour: 0xf4f8ff, amount: 0.22, scale: [16, 3], velocity: [0.01, -0.004] },
    ],
  },
  graveyard: {
    // Fog rolls between the hills, and the moon's light breathes.
    far: [
      { kind: 'mist', area: [0, 0.55, 1, 1], feather: 0.06, colour: 0xe2d2f4, amount: 0.28, scale: [4, 12], velocity: [0.005, 0] },
      { kind: 'glow', hue: [35, 70], saturation: 0.15, value: 0.85, area: [0.7, 0, 0.95, 0.35], amount: 0.08, period: 8 },
    ],
  },
  cavern: {
    // The crystals pulse in turn, and light ripples on the pool.
    far: [
      { kind: 'glow', hue: [150, 185], saturation: 0.35, value: 0.45, amount: 0.18, period: 7, phase: 3 },
      { kind: 'flow', hue: [150, 200], saturation: 0.15, value: 0.45, area: [0, 0.62, 1, 1], amount: 0.08, scale: [3, 40], velocity: [0.01, 0] },
    ],
    near: [
      { kind: 'glow', hue: [150, 185], saturation: 0.35, value: 0.45, amount: 0.18, period: 7, phase: 3 },
    ],
  },
  finale: {
    // The sea of cloud rolls, and the gold bands catch the light in turn.
    far: [
      { kind: 'mist', area: [0, 0.66, 1, 1], feather: 0.06, colour: 0xf6e4f2, amount: 0.25, scale: [4, 11], velocity: [0.005, 0] },
      { kind: 'glow', hue: [30, 58], saturation: 0.45, value: 0.6, amount: 0.15, period: 8, phase: 2 },
    ],
    near: [
      { kind: 'glow', hue: [30, 58], saturation: 0.45, value: 0.6, amount: 0.15, period: 8, phase: 2 },
    ],
  },
  launch: {},
};

const KINDS = { glow: 1, flow: 2, sway: 3, mist: 4, spin: 5 } as const;

/** The uniforms one plate's living things are drawn with. */
export interface LivingUniforms {
  uLiveTime: { value: number };
  uShaft: { value: THREE.Vector4 };
  uLiveKind: { value: number[] };
  uLiveA: { value: THREE.Vector4[] };
  uLiveB: { value: THREE.Vector4[] };
  uLiveArea: { value: THREE.Vector4[] };
  uLiveD: { value: THREE.Vector4[] };
  uLiveColour: { value: THREE.Color[] };
}

/** Packs a plate's living things into its uniforms; empty slots draw nothing. */
export function livingUniforms(effects: readonly LivingEffect[]): LivingUniforms {
  const slots = Array.from({ length: LIVING_PER_PLATE }, (_, i) => effects[i]);
  const vec = (pick: (e: LivingEffect) => [number, number, number, number]): THREE.Vector4[] =>
    slots.map((e) => (e ? new THREE.Vector4(...pick(e)) : new THREE.Vector4()));
  return {
    uLiveTime: { value: 0 },
    uShaft: { value: new THREE.Vector4(0, 0, 0, 0) },
    uLiveKind: { value: slots.map((e) => (e ? KINDS[e.kind] : 0)) },
    // Colour pick: hue from, hue to, least saturation, least brightness.
    uLiveA: { value: vec((e) => ('hue' in e ? [e.hue[0], e.hue[1], e.saturation, e.value] : [0, 0, 0, 0])) },
    // Glow: amount, period, phase. Flow: amount, scale. Sway: offset, period, feather. Mist: amount, scale, feather.
    uLiveB: {
      value: vec((e) => {
        switch (e.kind) {
          case 'glow': return [e.amount, e.period, e.phase ?? 0, 0];
          case 'flow': return [e.amount, e.scale[0], e.scale[1], 0];
          case 'spin': return [e.period, 0, 0, 0];
          case 'sway': return [e.offset[0], e.offset[1], e.period, e.feather];
          case 'mist': return [e.amount, e.scale[0], e.scale[1], e.feather];
        }
      }),
    },
    uLiveArea: { value: vec((e) => [...(e.area ?? EVERYWHERE)] as [number, number, number, number]) },
    // Flow and mist: how fast the pattern moves, painting widths and heights a second.
    uLiveD: { value: vec((e) => ('velocity' in e ? [e.velocity[0], e.velocity[1], 0, 0] : [0, 0, 0, 0])) },
    uLiveColour: { value: slots.map((e) => new THREE.Color().setHex(e && e.kind === 'mist' ? e.colour : 0, THREE.SRGBColorSpace)) },
  };
}

const DECLARATIONS = /* glsl */ `
uniform float uLiveTime;
uniform vec4 uShaft;
uniform float uLiveKind[${LIVING_PER_PLATE}];
uniform vec4 uLiveA[${LIVING_PER_PLATE}];
uniform vec4 uLiveB[${LIVING_PER_PLATE}];
uniform vec4 uLiveArea[${LIVING_PER_PLATE}];
uniform vec4 uLiveD[${LIVING_PER_PLATE}];
uniform vec3 uLiveColour[${LIVING_PER_PLATE}];
float liveHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float liveNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(liveHash(i), liveHash(i + vec2(1.0, 0.0)), f.x), mix(liveHash(i + vec2(0.0, 1.0)), liveHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float liveVeil(vec2 p) { return 0.65 * liveNoise(p) + 0.35 * liveNoise(p * 2.13 + 7.1); }
float liveArea(vec2 q, vec4 area, float feather) {
  vec2 inside = smoothstep(area.xy - feather, area.xy + feather, q) * (1.0 - smoothstep(area.zw - feather, area.zw + feather, q));
  return inside.x * inside.y;
}
float livePick(vec3 linear, vec4 pick) {
  vec3 c = pow(max(linear, vec3(0.0)), vec3(1.0 / 2.2));
  float high = max(c.r, max(c.g, c.b));
  float low = min(c.r, min(c.g, c.b));
  float saturation = (high - low) / max(high, 1e-3);
  float hue = mod(degrees(atan(sqrt(3.0) * (c.g - c.b), 2.0 * c.r - c.g - c.b)), 360.0);
  return smoothstep(pick.x - 6.0, pick.x + 2.0, hue) * (1.0 - smoothstep(pick.y - 2.0, pick.y + 6.0, hue))
    * smoothstep(pick.z - 0.08, pick.z + 0.04, saturation) * smoothstep(pick.w - 0.08, pick.w + 0.04, high);
}
`;

const SAMPLE = /* glsl */ `
#ifdef USE_MAP
  vec2 liveUv = vMapUv;
  bool turning = false;
  for (int i = 0; i < ${LIVING_PER_PLATE}; i++) {
    if (uLiveKind[i] == 3.0) {
      vec2 q = vec2(vMapUv.x, 1.0 - vMapUv.y);
      float rock = sin(6.2831853 * uLiveTime / uLiveB[i].z);
      liveUv -= vec2(uLiveB[i].x, -uLiveB[i].y) * rock * liveArea(q, uLiveArea[i], uLiveB[i].w);
    } else if (uLiveKind[i] == 5.0) {
      turning = true;
      vec2 centre = (uLiveArea[i].xy + uLiveArea[i].zw) * 0.5;
      vec2 radius = (uLiveArea[i].zw - uLiveArea[i].xy) * 0.5;
      vec2 q = (vec2(vMapUv.x, 1.0 - vMapUv.y) - centre) / radius;
      if (dot(q, q) < 1.0) {
        // Rotate the sample backwards in the dial's own square, preserving its aspect.
        float a = 6.2831853 * uLiveTime / uLiveB[i].x;
        vec2 p = centre + radius * (mat2(cos(a), -sin(a), sin(a), cos(a)) * q);
        liveUv = vec2(p.x, 1.0 - p.y);
      }
    }
  }
  // Across the rim the coordinates jump, but the texel density does not.
  // Pick the mip from the undistorted plate to avoid a blurry rotating seam.
  diffuseColor *= turning ? textureGrad(map, liveUv, dFdx(vMapUv), dFdy(vMapUv)) : texture2D(map, liveUv);
  vec2 liveQ = vec2(vMapUv.x, 1.0 - vMapUv.y);
  for (int i = 0; i < ${LIVING_PER_PLATE}; i++) {
    float kind = uLiveKind[i];
    if (kind == 1.0) {
      float pick = livePick(diffuseColor.rgb, uLiveA[i]) * liveArea(liveQ, uLiveArea[i], 0.01);
      diffuseColor.rgb *= 1.0 + uLiveB[i].x * pick * sin(6.2831853 * (uLiveTime / uLiveB[i].y - uLiveB[i].z * liveQ.x));
    } else if (kind == 2.0) {
      float pick = livePick(diffuseColor.rgb, uLiveA[i]) * liveArea(liveQ, uLiveArea[i], 0.03);
      float light = liveVeil(liveQ * uLiveB[i].yz - uLiveD[i].xy * uLiveB[i].yz * uLiveTime);
      diffuseColor.rgb *= 1.0 + uLiveB[i].x * pick * (2.0 * light - 1.0);
    } else if (kind == 4.0) {
      float veil = liveVeil(liveQ * uLiveB[i].yz - uLiveD[i].xy * uLiveB[i].yz * uLiveTime);
      float amount = uLiveB[i].x * liveArea(liveQ, uLiveArea[i], uLiveB[i].w) * smoothstep(0.35, 0.85, veil);
      diffuseColor.rgb = mix(diffuseColor.rgb, uLiveColour[i], amount);
    }
  }
  // Light falls behind the nearer painted silhouettes. Keep the band at the
  // fighters' height subdued, and drift on the same clock as the sky.
  if (uShaft.w != 0.0) {
    float depth = liveQ.y;
    float ray = (liveQ.x - abs(uShaft.w)) / (0.68 + depth);
    float wind = 0.017 * sin(0.26 * uLiveTime);
    float broad = 1.0 - smoothstep(0.02, 0.115, abs(ray + wind));
    float fine = 1.0 - smoothstep(0.006, 0.03, abs(ray + wind - 0.15 * sign(uShaft.w)));
    float wash = (broad + fine * 0.65) * (1.0 - smoothstep(0.1, 0.72, depth));
    diffuseColor.rgb = mix(diffuseColor.rgb, uShaft.rgb, 0.18 * wash);
    vec2 edge = abs(liveQ - 0.5);
    diffuseColor.rgb *= 1.0 - 0.24 * smoothstep(0.22, 0.51, length(edge * vec2(1.0, 0.76)));
  }
#endif
`;

/**
 * Gives a plate material its living things. Every plate shares one shader
 * program (the cache key is fixed), so a stage with different living things
 * compiles nothing new, and a plate with none runs the same program with its
 * slots empty.
 */
export function makeLiving(material: THREE.MeshBasicMaterial, effects: readonly LivingEffect[]): LivingUniforms {
  const uniforms = livingUniforms(effects);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${DECLARATIONS}`)
      .replace('#include <map_fragment>', SAMPLE);
  };
  material.customProgramCacheKey = () => 'living-plate';
  material.userData.living = uniforms;
  return uniforms;
}
