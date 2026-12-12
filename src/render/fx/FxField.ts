/**
 * Every fight effect shape (sparks, star-bursts, rings, kill bursts, streaks,
 * slash arcs, dust, beams, shield ripples, debris, shot trails) is one quad in a pooled
 * instanced mesh, drawn by one shader. An effect is written once when it is
 * born; after that the shader alone animates it from its age (motion, growth,
 * colour, dissolve), so nothing is integrated frame to frame and nothing is
 * allocated per hit. Each shape is white for the first quarter of its life
 * (dimmed to a tint when flashes are off), then its colour, then it dissolves.
 *
 * The look is inked, like the warnings: every shape carries a thick dark
 * outline held at a fixed width in screen pixels (thinner for the thin
 * shapes), and its light and shade come in hard bands rather than smooth
 * ramps, so a burst reads as a drawn shape on a pale sky and a dark one alike.
 */
import * as THREE from 'three';
import { inkScale } from '../inkScale';
import { SHOT_PANE, SHOT_WINDOW_COUNT, SHOT_WINDOW_UNIFORMS, SHOT_WINDOWS } from '../shotWindows';

export const Shape = {
  Spark: 0,
  Star: 1,
  Ring: 2,
  Jagged: 3,
  Streak: 4,
  Arc: 5,
  Dust: 6,
  Beam: 7,
  Shield: 8,
  Debris: 9,
  Trail: 10,
} as const;
export type Shape = (typeof Shape)[keyof typeof Shape];

/** Everything needed to start one effect. Reused by callers: never kept. */
export interface FxSpec {
  shape: Shape;
  x: number;
  y: number;
  /** Rotation of the quad (radians). Sparks face their motion instead. */
  rot: number;
  vx: number;
  vy: number;
  /** Downward pull (units/s^2, positive pulls down). */
  gravity: number;
  /** Debris: spin (rad/s). Arc: inner radius share. Star: how far its spikes lean along +x (0..1). */
  extra: number;
  /** Size at birth and at death (world units, width then height; negative width mirrors). */
  w0: number;
  h0: number;
  w1: number;
  h1: number;
  life: number;
  color: number;
  /** Second colour: rim, dark accent or glow. */
  color2: number;
  /** 0..1, how white the first quarter of life is (the flash budget may lower it). */
  white: number;
  /** Shape detail: spike count, sweep angle, ring thickness. */
  param: number;
  seed: number;
}

export function blankSpec(): FxSpec {
  return {
    shape: Shape.Spark, x: 0, y: 0, rot: 0, vx: 0, vy: 0, gravity: 0, extra: 0,
    w0: 1, h0: 1, w1: 1, h1: 1, life: 0.3, color: 0xffffff, color2: 0x202030, white: 1, param: 0, seed: 0,
  };
}

const VERTEX = /* glsl */ `
uniform float uTime;
/** A whole field moved on the fight plane: a knock-out burst kept where it was on screen while the camera moves. */
uniform vec2 uShift;
attribute vec4 iPos;    // x, y, z, rotation
attribute vec4 iVel;    // vx, vy, gravity, extra
attribute vec4 iSize;   // w0, h0, w1, h1
attribute vec4 iTime;   // birth, life, shape, seed
attribute vec4 iColor;  // rgb, white
attribute vec4 iColor2; // rgb, param
varying vec2 vUv;
varying float vAge;
varying float vShape;
varying float vSeed;
varying float vParam;
varying float vExtra;
varying float vWhite;
varying vec3 vColor;
varying vec3 vColor2;
varying vec2 vWorld;

void main() {
  float t = uTime - iTime.x;
  float age = t / max(iTime.y, 1e-4);
  vShape = iTime.z;
  if (age < 0.0 || age > 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 p = iPos.xy + uShift + iVel.xy * t - vec2(0.0, 0.5 * iVel.z * t * t);
  float grow = 1.0 - (1.0 - age) * (1.0 - age) * (1.0 - age);
  vec2 size = mix(iSize.xy, iSize.zw, grow);
  float rot = iPos.w;
  if (vShape < 0.5) {
    vec2 v = iVel.xy - vec2(0.0, iVel.z * t);
    rot = atan(v.y, v.x + 1e-5);
  } else if (vShape > 8.5) {
    rot += iVel.w * t;
  }
  float c = cos(rot);
  float s = sin(rot);
  vec2 local = position.xy * size;
  vec2 world = p + vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  // Where the point lies on the fight's plane, before the pull below: the shot windows are there.
  vWorld = world;
  // A layer sits off the fight plane only to decide what covers what: pull it
  // along the line of sight so it lands where, and as big as, it would at z = 0.
  float k = (cameraPosition.z - iPos.z) / max(cameraPosition.z, 1.0);
  world = cameraPosition.xy + (world - cameraPosition.xy) * k;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, iPos.z, 1.0);
  vUv = position.xy;
  vAge = age;
  vSeed = iTime.w;
  vParam = iColor2.w;
  vExtra = iVel.w;
  vWhite = iColor.w;
  vColor = iColor.rgb;
  vColor2 = iColor2.rgb;
}
`;

const FRAGMENT = /* glsl */ `
uniform float uFlash;
uniform float uScale;
${SHOT_WINDOW_UNIFORMS}
varying vec2 vWorld;
varying vec2 vUv;
varying float vAge;
varying float vShape;
varying float vSeed;
varying float vParam;
varying float vExtra;
varying float vWhite;
varying vec3 vColor;
varying vec3 vColor2;

const float PI = 3.14159265;
${SHOT_PANE}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

// Hard-edged coverage of a signed distance (negative inside), a pixel wide.
float cover(float d) {
  float w = max(fwidth(d), 1e-4);
  return clamp(0.5 - d / w, 0.0, 1.0);
}

// Eats the shape away with noise from age 'from' to the end, with a bright rim.
float dissolve(vec2 uv, float from, out float rim) {
  float k = clamp((vAge - from) / max(1.0 - from, 1e-4), 0.0, 1.0);
  float n = vnoise(uv * 5.0 + vSeed * 17.0) * 0.75 + vnoise(uv * 11.0 - vSeed * 9.0) * 0.25;
  float edge = n - k * 1.05;
  rim = k > 0.0 ? 1.0 - smoothstep(0.0, 0.08, edge) : 0.0;
  return edge;
}

void main() {
  int shape = int(vShape + 0.5);
  vec2 uv = vUv;
  float r = length(uv) * 2.0;
  float a = atan(uv.y, uv.x);
  float d = 1.0;        // signed distance, negative inside
  float core = 0.0;     // 0..1 how close to the bright centre
  float darkRim = 0.0;  // 0..1 how close to the dark outer rim
  float from = 0.55;    // when the dissolve starts
  float ink = 1.0;      // strength of the dark outline that keeps a shape readable on bright skies
  float inkPx = 3.0;    // its width in pixels at 1080 rows
  float fade = 1.0;     // extra opacity falloff (the beam's top)

  if (shape == 0) {
    // Spark: a diamond stretched along its motion.
    float half_ = 0.5 * (1.0 - abs(uv.x) * 2.0);
    d = (abs(uv.y) - half_) * 2.0;
    core = 1.0 - abs(uv.y) / max(half_, 1e-3);
    from = 0.7;
    inkPx = 1.3;
  } else if (shape == 1) {
    // Star-burst: n sharp spikes around a solid heart, the spikes ahead (+x)
    // longer than those behind by how much it leans, so a hit points where it went.
    float n = vParam;
    float spike = pow(abs(cos(a * n * 0.5 + vSeed * 6.2831)), 10.0);
    float lean = vExtra * 0.4;
    float radius = mix(0.42, 0.98, spike) * (1.0 - lean + lean * max(cos(a), -0.45));
    d = r - radius;
    core = 1.0 - r / radius;
    darkRim = smoothstep(0.72, 1.0, r / radius);
  } else if (shape == 2) {
    // Shock ring: a thin annulus that thins as it grows.
    float th = vParam * (1.0 - vAge * 0.8);
    d = abs(r - 0.86) - th;
    core = 1.0 - abs(r - 0.86) / max(th, 1e-3);
    from = 0.45;
    fade = 1.0 - smoothstep(0.4, 0.94, vAge);
    inkPx = 2.0;
  } else if (shape == 3) {
    // Kill burst: uneven jagged spikes, dark accent inside a bright edge.
    float n = vParam;
    float sector = floor((a + PI) / (2.0 * PI) * n);
    float f = fract((a + PI) / (2.0 * PI) * n);
    float len = mix(0.45, 1.0, hash(vec2(sector, vSeed * 31.0)));
    float tri = 1.0 - abs(f - 0.5) * 2.0;
    float radius = mix(0.3, len, pow(tri, 1.6));
    d = r - radius;
    core = smoothstep(0.55, 0.95, r / radius);
    darkRim = 1.0 - smoothstep(0.25, 0.6, r / radius);
    from = 0.5;
  } else if (shape == 4) {
    // Pull the tail towards the launch point. Taper both ends inside
    // the quad so the receding edge never exposes a rectangular cut.
    float tail = vAge * 0.98;
    float along = (uv.x + 0.5 - tail) / (1.0 - tail);
    float width = min(along / 0.79, (1.0 - along) / 0.21);
    d = abs(uv.y) * 2.0 - width;
    core = 1.0 - abs(uv.y) * 2.0 / max(width, 1e-3);
    darkRim = 1.0 - core;
    fade = 1.0 - smoothstep(0.25, 0.95, vAge);
    from = 0.74;
    inkPx = 1.8;
  } else if (shape == 5) {
    // Slash arc: an annular band swept from angle 0 to vParam; the head runs
    // ahead and the tail eats in behind it. Bright on the centre line, colour
    // toward the edges, dark at the rim.
    float inner = vExtra;
    float band = (r - inner) / (1.0 - inner);
    float ang = a < 0.0 ? a + 2.0 * PI : a;
    float sweep = vParam;
    float head = sweep * min(1.0, vAge * 3.2);
    float tail = sweep * clamp((vAge - 0.3) / 0.7, 0.0, 1.0);
    float u = (ang - tail) / max(head - tail, 1e-3);
    float thick = sin(clamp(u, 0.0, 1.0) * PI);
    float halfBand = 0.5 * thick;
    d = (abs(band - 0.5) - halfBand) * (1.0 - inner) * 2.0;
    d = max(d, max(tail - ang, ang - head) * 0.5);
    core = 1.0 - abs(band - 0.5) / max(halfBand, 1e-3);
    darkRim = smoothstep(0.6, 1.0, 1.0 - core);
    from = 0.85;
    inkPx = 2.4;
  } else if (shape == 6) {
    // Dust: three round puffs sitting on the ground, shaded underneath, eroded as it spreads.
    vec2 q = uv * vec2(1.0, 1.6);
    float l1 = length(q - vec2(-0.22, -0.18)) - 0.26;
    float l2 = length(q - vec2(0.22, -0.18)) - 0.26;
    float l3 = length(q - vec2(0.0, -0.05)) - 0.32;
    d = min(min(l1, l2), l3) * 2.0;
    core = 0.0;
    darkRim = step(q.y, -0.2);
    from = 0.35;
    inkPx = 2.2;
  } else if (shape == 7) {
    // Beam: a tall column, narrowing as it fades, brightest down its middle.
    float half_ = 0.5 * (1.0 - smoothstep(0.0, 1.0, vAge));
    d = (abs(uv.x) - half_) * 2.0;
    d = max(d, (abs(uv.y) - 0.5) * 2.0);
    core = 1.0 - abs(uv.x) / max(half_, 1e-3);
    from = 0.5;
    ink = 0.0;
    // Solid where the fighter lands, thinning to nothing up in the sky, soft at the sides.
    fade = (1.0 - smoothstep(-0.2, 0.5, uv.y) * 0.9) * smoothstep(0.0, 0.5, core);
  } else if (shape == 8) {
    // Shield ripple: two wobbling thin rings.
    float wob = 0.04 * sin(a * 6.0 + vAge * 14.0);
    float d1 = abs(r - 0.88 - wob) - 0.06;
    float d2 = abs(r - 0.64 + wob) - 0.035;
    d = min(d1, d2);
    core = 1.0 - smoothstep(0.0, 0.06, abs(r - 0.88 - wob));
    from = 0.4;
    inkPx = 1.5;
  } else if (shape == 10) {
    // Feather both ends of the overlapping streaks. A lone frame still has a tapered tail.
    float taper = sqrt(max(0.0, 1.0 - 4.0 * uv.x * uv.x));
    d = abs(uv.y) * 2.0 - taper;
    core = 1.0 - abs(uv.y) * 2.0 / max(0.01, taper);
    fade = (1.0 - vAge) * 0.78;
    from = 1.0;
    inkPx = 1.6;
  } else {
    // Debris: a chunky shard with a dark rim.
    vec2 q = abs(uv) * 2.0;
    d = max(q.x + q.y * 0.6, q.y) - 0.9;
    core = 0.0;
    darkRim = smoothstep(-0.25, 0.0, d);
    from = 0.75;
    inkPx = 2.0;
  }

  float rim;
  float edge = dissolve(uv, from, rim);
  float alpha = cover(d) * clamp(edge * 40.0, 0.0, 1.0) * fade;
  if (alpha < 0.01) discard;

  // A white pop for the first quarter of life, never all white: a shape keeps its colour under it,
  // so on a pale sky it still reads as a colour and not only as its ink.
  float flash = vWhite * uFlash * (1.0 - smoothstep(0.0, 0.25, vAge)) * 0.55;
  // Light and shade in hard bands, as a drawn shape has them: white only at the very heart.
  float shade = step(0.5, darkRim);
  float c = clamp(core, 0.0, 1.0);
  float light = (c > 0.88 ? 0.8 : c > 0.5 ? 0.3 : 0.0) * (1.0 - vAge);
  // A ring is a thin band: a pale stripe down its middle is most of it, so keep that stripe faint.
  if (shape == 2) light = c > 0.7 ? 0.18 * (1.0 - vAge) : 0.0;
  vec3 body = mix(vColor, vColor2, shade * 0.85);
  vec3 lit = mix(body, vec3(1.0), light);
  vec3 col = mix(lit, vec3(1.0), flash);
  col = mix(col, vColor * 1.2 + 0.15, step(0.5, rim) * 0.6);
  // The ink: a dark outline just inside the edge, held at its width in screen pixels.
  float px = max(fwidth(d), 1e-4);
  float w = inkPx * uScale;
  float outline = smoothstep(-(w + 1.0) * px, -w * px, d) * ink;
  vec3 inkColor = mix(vec3(0.05, 0.03, 0.09), shape == 6 ? vColor2 : vColor, 0.16);
  if (shape == 10) {
    // A shot's trail leaves the same window round an enemy shot's ring that a warning box does, edged
    // in its own ink, so the ring's ink meets the sky and not the trail's colour.
    float worldPx = max(length(vec2(dFdx(vWorld.x), dFdy(vWorld.x))), length(vec2(dFdx(vWorld.y), dFdy(vWorld.y))));
    float pane = shotPane(vWorld, worldPx, uScale);
    if (pane < 0.0) discard;
    outline = max(outline, step(pane, w * worldPx) * ink);
  }
  col = mix(col, inkColor, outline);
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

/** The quad every effect is drawn on (x and y from -0.5 to 0.5). */
function quadGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
  ]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/**
 * One layer of effects: a ring buffer of `capacity` instances at depth `z`.
 * The back layer sits behind fighters, the front layer in front of them.
 */
export class FxField {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private readonly data: Float32Array[];
  private head = 0;
  private readonly tmp = new THREE.Color();
  /** Instances written since the last upload, as a range of the ring. */
  private dirtyFrom = -1;
  private dirtyTo = -1;
  private wrapped = false;

  constructor(
    readonly material: THREE.ShaderMaterial,
    readonly capacity: number,
    private readonly z: number,
    renderOrder: number,
  ) {
    const g = quadGeometry();
    const names = ['iPos', 'iVel', 'iSize', 'iTime', 'iColor', 'iColor2'];
    this.data = names.map(() => new Float32Array(capacity * 4));
    this.attrs = names.map((name, i) => {
      const attr = new THREE.InstancedBufferAttribute(this.data[i]!, 4);
      attr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, attr);
      return attr;
    });
    // Unborn slots: born far in the past with a tiny life, so they never draw.
    const time = this.data[3]!;
    for (let i = 0; i < capacity; i += 1) {
      time[i * 4] = -1e6;
      time[i * 4 + 1] = 1e-3;
    }
    g.instanceCount = capacity;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    // The ink keeps its width in screen pixels whatever size the picture is drawn at.
    this.mesh.onBeforeRender = (renderer) => {
      material.uniforms.uScale!.value = inkScale(renderer);
    };
  }

  /** Start one effect at time `now`. Overwrites the oldest slot when full. */
  spawn(spec: FxSpec, now: number): void {
    const i = this.head;
    this.head = (i + 1) % this.capacity;
    if (this.head === 0) this.wrapped = true;
    const o = i * 4;
    const [pos, vel, size, time, color, color2] = this.data as [
      Float32Array, Float32Array, Float32Array, Float32Array, Float32Array, Float32Array,
    ];
    pos[o] = spec.x;
    pos[o + 1] = spec.y;
    pos[o + 2] = this.z;
    pos[o + 3] = spec.rot;
    vel[o] = spec.vx;
    vel[o + 1] = spec.vy;
    vel[o + 2] = spec.gravity;
    vel[o + 3] = spec.extra;
    size[o] = spec.w0;
    size[o + 1] = spec.h0;
    size[o + 2] = spec.w1;
    size[o + 3] = spec.h1;
    time[o] = now;
    time[o + 1] = spec.life;
    time[o + 2] = spec.shape;
    time[o + 3] = spec.seed;
    this.tmp.setHex(spec.color, THREE.SRGBColorSpace);
    color[o] = this.tmp.r;
    color[o + 1] = this.tmp.g;
    color[o + 2] = this.tmp.b;
    color[o + 3] = spec.white;
    this.tmp.setHex(spec.color2, THREE.SRGBColorSpace);
    color2[o] = this.tmp.r;
    color2[o + 1] = this.tmp.g;
    color2[o + 2] = this.tmp.b;
    color2[o + 3] = spec.param;
    if (this.dirtyFrom < 0) {
      this.dirtyFrom = i;
      this.dirtyTo = i;
    } else {
      this.dirtyTo = i;
    }
  }

  /** Upload what was written this frame (only the touched part of the ring). */
  flush(): void {
    if (this.dirtyFrom < 0) return;
    const from = this.dirtyFrom;
    const to = this.dirtyTo;
    for (let k = 0; k < this.attrs.length; k += 1) {
      const attr = this.attrs[k]!;
      attr.clearUpdateRanges();
      if (to >= from) {
        attr.addUpdateRange(from * 4, (to - from + 1) * 4);
      } else {
        attr.addUpdateRange(from * 4, (this.capacity - from) * 4);
        attr.addUpdateRange(0, (to + 1) * 4);
      }
      attr.needsUpdate = true;
    }
    this.dirtyFrom = -1;
    this.dirtyTo = -1;
  }

  /** Number of slots that have ever been used (for tests and budgets). */
  get used(): number {
    return this.wrapped ? this.capacity : this.head;
  }

  /** How many effects are still alive at `now`. */
  liveCount(now: number): number {
    const time = this.data[3]!;
    let n = 0;
    for (let i = 0; i < this.capacity; i += 1) {
      const age = now - time[i * 4]!;
      if (age >= 0 && age <= time[i * 4 + 1]!) n += 1;
    }
    return n;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

/** The one material every effect layer shares (one shader program). */
export function makeFxMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFlash: { value: 1 }, uScale: { value: 1 }, uShift: { value: new THREE.Vector2() }, uWindows: SHOT_WINDOWS, uWindowCount: SHOT_WINDOW_COUNT },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
  });
}
