/**
 * Danger marks drawn over the fight, in the game's own inked style: where a
 * boss's hit will land, the lane a swoop or beam will sweep, where a falling
 * shot will land, and a ring around every enemy shot in flight. View only:
 * shapes are read from sim state every frame and nothing here is read by the
 * sim, so a rollback simply redraws.
 *
 * Every mark has a thin light line outside, a thick near-black ink edge and a
 * solid colour rim inside it.
 * A box the hit covers fills with arrows that run the way the hit goes and
 * speed up as it nears, and snaps solid (with a small pop) in its last moment.
 * A landing is a hot cracked patch lying on the ground with a ring closing on
 * it. A safe place is a solid green pad with a tick badge over it, green on
 * any sky.
 */
import * as THREE from 'three';
import { GRAVITY } from '../config';
import { CHARACTERS } from '../data/characters';
import type { BlastZone } from '../data/types';
import type { StageColliders } from '../physics/collision';
import { inkScale } from './inkScale';

export type WarningKind =
  /** A box the hit will cover. `dir` points the way it travels (0: it lands in place). */
  | 'zone'
  /** A round area: where a falling shot or a landing bursts. */
  | 'spot'
  /** A ring closing in on a point: a shot is being charged there. */
  | 'charge'
  /** A thin ring around a shot in flight. */
  | 'ring'
  /** A place to stand that the hit will miss: a green pad on the ground with a tick over it, `y` its floor. */
  | 'safe'
  /** A flat cracked patch lying on the ground, `y` its floor and `w` its width, with a ring closing on it: where a shot bursts as it lands. */
  | 'dome';

export interface WarningShape {
  kind: WarningKind;
  /** Centre, world units. */
  x: number;
  y: number;
  /** Full size, world units (a round shape uses `w` as its width). */
  w: number;
  h: number;
  /** Turn about the centre, radians. */
  angle: number;
  /** Which way the hit travels along the shape's length: -1, 0 or 1. */
  dir: number;
  /** 0 when the warning starts, 1 when the hit comes. */
  progress: number;
}

/** A reusable list of shapes: `next()` hands back the next slot, `reset()` empties it. */
export class WarningList {
  readonly items: WarningShape[] = [];
  count = 0;

  reset(): void {
    this.count = 0;
  }

  add(kind: WarningKind, x: number, y: number, w: number, h: number, dir = 0, progress = 0, angle = 0): WarningShape {
    let shape = this.items[this.count];
    if (!shape) {
      shape = { kind, x, y, w, h, angle, dir, progress };
      this.items.push(shape);
    }
    shape.kind = kind;
    shape.x = x;
    shape.y = y;
    shape.w = w;
    shape.h = h;
    shape.angle = angle;
    shape.dir = dir;
    shape.progress = clamp01(progress);
    this.count += 1;
    return shape;
  }
}

/** The danger colours: a red fill, its near-black ink, and the hot highlight for arrows and glow. */
export const DANGER = { fill: 0xff3048, ink: 0x2e0008, light: 0xffe08a } as const;
/** The safe colours: a green as solid on an orange sky as on a blue one, its ink, and the tick's white. */
export const SAFE = { fill: 0x2fd86a, ink: 0x00230f, light: 0xffffff } as const;

/** Ink and colour rim widths in drawing-buffer pixels at 1080 rows. */
export const INK_PX = 5;
const RIM_PX = 3;
/**
 * A thin light line outside the ink, so every edge has both a dark and a light line:
 * the ink reads on light stages, the light line on dark and red ones (Volcano). Never
 * under `HALO_MIN_PX`, even on a small screen, or it blurs into the fill.
 */
export const HALO_PX = 2.4;
const HALO_MIN_PX = 2;

const KIND_IDS: Record<WarningKind, number> = { zone: 0, spot: 1, charge: 2, ring: 3, safe: 4, dome: 5 };

/** A landing patch is this flat: its depth on the ground as a share of its width. */
export const PATCH_FLAT = 0.14;
/** The ring that closes on a landing patch starts this many times its size. */
export const PATCH_RING_START = 1.45;
/** The thick green pad a safe place stands on (world units). */
export const SAFE_PAD = 0.3;

/** Where and how big one mark's quad is drawn, and how it snaps as the hit comes. */
export interface MarkLook {
  /** Quad centre and size, world units. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The shape itself inside the quad (a box's size, a patch's width and depth). */
  shapeW: number;
  shapeH: number;
  /** 0..1: the fill turns solid over the last moment before the hit. */
  snap: number;
  /** The quad's scale: a short pop just before the hit, 1 otherwise and always with reduced motion. */
  pop: number;
}

/** The last share of a warning in which it snaps. */
export const SNAP_FROM = 0.86;
/** How much a mark grows at the top of its pop. */
export const POP = 0.08;

/**
 * Where a shape is drawn. A landing (`dome`) lies flat on the ground at its
 * floor, with room for the ring closing on it; a safe place stands on its floor
 * with its tick badge above; everything else is centred where it is.
 */
export function markLook(shape: WarningShape, motion: boolean, out: MarkLook = { x: 0, y: 0, w: 1, h: 1, shapeW: 1, shapeH: 1, snap: 0, pop: 1 }): MarkLook {
  const round = shape.kind === 'spot' || shape.kind === 'charge' || shape.kind === 'ring';
  const w = Math.max(0.05, shape.w);
  const h = round ? w : Math.max(0.05, shape.h);
  out.x = shape.x;
  out.y = shape.y;
  out.shapeW = w;
  out.shapeH = h;
  out.w = w;
  out.h = h;
  if (shape.kind === 'dome') {
    // Lying on the floor: its middle a little above the floor line, as the top of the ground is seen.
    out.shapeH = w * PATCH_FLAT;
    out.y = shape.y + out.shapeH * 0.15;
    out.w = w * PATCH_RING_START + 0.4;
    out.h = out.shapeH * PATCH_RING_START + 0.4;
  } else if (shape.kind === 'safe') {
    const badge = safeBadge(w);
    out.w = Math.max(w, badge * 1.3);
    out.h = h + badge * 1.5;
    out.y = shape.y + out.h / 2;
  }
  const danger = shape.kind !== 'safe' && shape.kind !== 'ring';
  const t = clamp01((shape.progress - SNAP_FROM) / (1 - SNAP_FROM));
  out.snap = danger ? t * t * (3 - 2 * t) : 0;
  out.pop = danger && motion && t > 0 && t < 1 ? 1 + POP * Math.sin(Math.PI * t) : 1;
  return out;
}

/**
 * The arrows in a box the hit covers. Each arrow is the line `along = c + ARROW_LEAN * |across|`:
 * a negative lean puts its tip ahead of its arms, so it points the way it runs (toward +along, the
 * way the hit goes).
 */
export const ARROW_LEAN = -0.75;

/** Where a spot sits in the arrow pattern, 0..1 (under 0.34 is on an arrow): the shader's sum, for tests. */
export function arrowPhase(along: number, across: number, period: number, run: number): number {
  const v = (along - ARROW_LEAN * Math.abs(across)) / period - run;
  return v - Math.floor(v);
}

/** The tick badge over a safe place: its width, world units. */
export function safeBadge(safeWidth: number): number {
  return Math.min(1.3, Math.max(0.8, safeWidth * 0.4));
}

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform vec2 uSize;
  uniform vec2 uShape;
  uniform float uKind;
  uniform float uDir;
  uniform float uProgress;
  uniform float uSnap;
  uniform float uTime;
  uniform float uFillAlpha;
  uniform float uScale;
  uniform vec3 uFill;
  uniform vec3 uInk;
  uniform vec3 uLight;

  float box(vec2 p, vec2 extent) {
    vec2 d = abs(p) - extent;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  }

  // Distance to an ellipse with half axes ab (first order, good near its edge).
  float ellipse(vec2 p, vec2 ab) {
    float k = length(p / ab);
    vec2 g = p / (ab * ab);
    return (k - 1.0) * k / max(length(g), 1e-5);
  }

  float segment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }

  void main() {
    vec2 p = (vUv - 0.5) * uSize;
    // World units per screen pixel, so every line keeps its width in pixels at any zoom.
    float perPx = max(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y))));
    float ink = ${INK_PX.toFixed(1)} * uScale * perPx;
    float rim = ${RIM_PX.toFixed(1)} * uScale * perPx;
    float halo = max(${HALO_PX.toFixed(1)} * uScale, ${HALO_MIN_PX.toFixed(1)}) * perPx;
    vec3 edge = vec3(1.0);
    vec3 hot = mix(uFill, uLight, 0.65);
    vec3 color = uFill;
    float alpha = 0.0;
    bool done = false;

    if (uKind > 4.5) {
      // A landing: a hot patch lying on the ground, cracked, and a ring closing on it.
      vec2 ab = 0.5 * uShape;
      float scale = mix(${PATCH_RING_START.toFixed(2)}, 1.0, uProgress);
      float ring = abs(ellipse(p, ab * scale)) - 0.7 * rim;
      if (ring < ink * 0.8 + halo) {
        color = ring < 0.0 ? mix(uFill, hot, uSnap) : ring < ink * 0.8 ? uInk : edge;
        alpha = 1.0;
        done = true;
      }
      float d = ellipse(p, ab);
      if (!done && d < 0.0) {
        float inside = -d;
        if (inside < halo + ink) {
          color = inside < halo ? edge : uInk;
          alpha = 1.0;
        } else {
          float ang = atan(p.y / ab.y, p.x / ab.x);
          float r = length(p / ab);
          float seg = floor((ang + 3.14159) / 6.28318 * 9.0);
          float wob = hash(seg + 3.0) * 0.5 - 0.25;
          float crackA = abs(fract((ang + 3.14159) / 6.28318 * 9.0 + wob * (1.0 - r)) - 0.5);
          float crack = step(crackA, 0.05 * r + 0.012) * step(0.28, r);
          float glow = 0.55 + 0.45 * uProgress;
          color = mix(uFill, hot, (1.0 - r) * glow);
          color = mix(color, uInk, crack);
          alpha = mix(0.62 + 0.3 * uProgress, 1.0, uSnap);
          alpha = max(alpha, crack);
          alpha *= uFillAlpha;
        }
        done = true;
      }
      if (!done) discard;
    } else if (uKind > 3.5) {
      // A safe place: a solid green pad on its floor, the space above it outlined, and a tick badge over it.
      float bottom = -0.5 * uSize.y;
      vec2 c = vec2(0.0, bottom + 0.5 * uShape.y);
      float badge = min(1.3, max(0.8, uShape.x * 0.4));
      float bob = 0.08 * badge * sin(uTime * 4.0);
      vec2 bc = vec2(0.0, 0.5 * uSize.y - 0.5 * badge - 0.12 * badge + bob);
      float db = length(p - bc) - 0.5 * badge;
      if (db < 0.0) {
        vec2 q = (p - bc) / badge;
        float tick = min(segment(q, vec2(-0.2, 0.0), vec2(-0.05, -0.16)), segment(q, vec2(-0.05, -0.16), vec2(0.22, 0.16)));
        float t = tick - 0.075;
        if (-db < halo) color = edge;
        else if (-db < halo + ink) color = uInk;
        else if (t < 0.0) color = uLight;
        else if (t * badge < ink * 0.7) color = uInk;
        else color = uFill;
        alpha = 1.0;
      } else {
        vec2 pad = vec2(0.0, bottom + 0.5 * ${SAFE_PAD.toFixed(2)});
        float dp = box(p - pad, vec2(0.5 * uShape.x, 0.5 * ${SAFE_PAD.toFixed(2)}));
        float d = box(p - c, 0.5 * uShape);
        if (dp < 0.0) {
          color = -dp < halo ? edge : -dp < halo + ink ? uInk : uFill;
          alpha = 1.0;
        } else if (d < 0.0) {
          float inside = -d;
          if (inside < halo + ink) {
            color = inside < halo ? edge : uInk;
            alpha = 1.0;
          } else if (inside < halo + ink + rim) {
            color = uFill;
            alpha = 1.0;
          } else {
            // Light stripes rising off the pad: "stand here".
            float s = fract((p.y - bottom) / 0.6 - uTime * 0.5);
            color = mix(uFill, uLight, 0.35);
            alpha = (0.1 + 0.12 * step(s, 0.35) * (1.0 - (p.y - bottom) / uShape.y)) * uFillAlpha;
          }
        } else {
          discard;
        }
      }
    } else if (uKind > 1.5 && uKind < 3.5) {
      // A ring: closing in on a charge's point, or round a shot in flight. Colour in the middle, ink both sides.
      float radius = 0.5 * uSize.x;
      bool charge = uKind < 2.5;
      float rr = charge ? mix(radius - 2.0 * ink - halo, radius * 0.22, uProgress) : radius * 0.82 - ink * 0.2 - halo;
      float band = charge ? rim * 1.2 : rim * 0.9;
      float q = abs(length(p) - rr);
      if (q < band) {
        color = charge ? mix(hot, uLight, uSnap) : hot;
        alpha = 1.0;
      } else if (q < band + ink) {
        color = uInk;
        alpha = 1.0;
      } else if (q < band + ink + halo) {
        color = edge;
        alpha = 1.0;
      } else if (charge && length(p) < radius * 0.1 + ink) {
        // The point it closes on.
        color = length(p) < radius * 0.1 ? hot : length(p) < radius * 0.1 + ink - halo ? uInk : edge;
        alpha = 1.0;
      } else {
        discard;
      }
    } else {
      // A box the hit covers (or a round area): ink, a solid rim, and arrows running the way the hit goes.
      float d;
      vec2 q;
      float len;
      if (uKind < 0.5) {
        d = box(p, 0.5 * uShape);
        if (abs(uDir) > 0.5) {
          q = vec2(p.x * uDir, p.y);
          len = uShape.x;
        } else {
          // It comes down: the arrows run toward the ground.
          q = vec2(-p.y, p.x);
          len = uShape.y;
        }
      } else {
        d = length(p) - 0.5 * uShape.x;
        q = vec2(-p.y, p.x);
        len = uShape.x;
      }
      float inside = -d;
      if (inside < 0.0) discard;
      if (inside < halo + ink) {
        color = inside < halo ? edge : uInk;
        alpha = 1.0;
      } else if (inside < halo + ink + rim) {
        color = uFill;
        alpha = 1.0;
      } else {
        float across = uKind < 0.5 && abs(uDir) > 0.5 ? uShape.y : uShape.x;
        float period = clamp(across * 0.9, 0.55, 1.5);
        // Arrows run the way the hit goes and speed up as it nears.
        float run = uTime * 0.9 + 6.0 * uProgress * uProgress;
        float s = fract((q.x - (${ARROW_LEAN.toFixed(2)}) * abs(q.y)) / period - run);
        float arrow = step(s, 0.34);
        float along = 0.5 + q.x / max(len, 1e-3);
        float filled = step(along, uProgress);
        color = mix(uFill, hot, arrow * 0.85);
        alpha = 0.3 + 0.16 * filled + arrow * 0.42;
        color = mix(color, hot, uSnap * 0.6);
        alpha = mix(alpha, 0.92, uSnap);
        alpha *= uFillAlpha;
      }
    }
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const PLANE = new THREE.PlaneGeometry(1, 1);

function material(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSize: { value: new THREE.Vector2(1, 1) },
      uShape: { value: new THREE.Vector2(1, 1) },
      uKind: { value: 0 },
      uDir: { value: 0 },
      uProgress: { value: 0 },
      uSnap: { value: 0 },
      uTime: { value: 0 },
      uFillAlpha: { value: 1 },
      uScale: { value: 1 },
      uFill: { value: new THREE.Color() },
      uInk: { value: new THREE.Color() },
      uLight: { value: new THREE.Color() },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

/** In front of the fight, so a mark is never hidden by a platform's front face. */
const MARK_Z = 0.9;
/** Over the stage and the fighters, under the show layer's burst. */
const MARK_ORDER = 8;

/** Draws a list of warning shapes; one small quad per shape, made as needed and kept. */
export class WarningLayer {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  private readonly look: MarkLook = { x: 0, y: 0, w: 1, h: 1, shapeW: 1, shapeH: 1, snap: 0, pop: 1 };
  private time = 0;

  constructor(name: string) {
    this.group.name = name;
  }

  /** Draws `list`, hiding the rest. `motion` false holds the arrows and the badge still, and drops the pop. */
  draw(list: WarningList, dt: number, motion: boolean): void {
    if (motion) this.time += dt;
    for (let i = 0; i < list.count; i += 1) {
      const shape = list.items[i]!;
      const mesh = this.meshes[i] ?? this.make();
      const u = mesh.material.uniforms;
      const look = markLook(shape, motion, this.look);
      mesh.visible = true;
      mesh.position.set(look.x, look.y, MARK_Z);
      mesh.rotation.set(0, 0, shape.angle);
      mesh.scale.set(look.w * look.pop, look.h * look.pop, 1);
      (u.uSize!.value as THREE.Vector2).set(look.w, look.h);
      (u.uShape!.value as THREE.Vector2).set(look.shapeW, look.shapeH);
      u.uKind!.value = KIND_IDS[shape.kind];
      u.uDir!.value = shape.dir;
      u.uProgress!.value = shape.progress;
      u.uSnap!.value = look.snap;
      u.uTime!.value = this.time;
      const colors = shape.kind === 'safe' ? SAFE : DANGER;
      (u.uFill!.value as THREE.Color).setHex(colors.fill, THREE.SRGBColorSpace);
      (u.uInk!.value as THREE.Color).setHex(colors.ink, THREE.SRGBColorSpace);
      (u.uLight!.value as THREE.Color).setHex(colors.light, THREE.SRGBColorSpace);
      // The edge is at full strength from the first frame; the fill comes up over the first tenth, so it never flashes on.
      u.uFillAlpha!.value = Math.min(1, 0.35 + shape.progress * 6.5);
    }
    for (let i = list.count; i < this.meshes.length; i += 1) this.meshes[i]!.visible = false;
  }

  hide(): void {
    for (const mesh of this.meshes) mesh.visible = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const mesh of this.meshes) mesh.material.dispose();
    this.meshes.length = 0;
  }

  private make(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
    const mesh = new THREE.Mesh(PLANE, material());
    mesh.renderOrder = MARK_ORDER;
    mesh.frustumCulled = false;
    mesh.userData.warningMark = true;
    mesh.raycast = () => {};
    // Lines keep their width in screen pixels: 5 and 3 at 1080 rows, scaled with the drawing buffer.
    mesh.onBeforeRender = (renderer) => {
      mesh.material.uniforms.uScale!.value = inkScale(renderer);
    };
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }
}

/** The parts of a stage a falling shot can land on. */
export interface LandingStage {
  colliders: StageColliders;
  blast: BlastZone;
}

/** Where a falling shot will land, as the sim moves it, or null if it leaves the stage first. */
export interface Landing {
  x: number;
  y: number;
  /** Seconds until it lands. */
  seconds: number;
  /** Where the shot's middle is when it bursts there. */
  cx: number;
  cy: number;
}

const STEP = 1 / 60;

/**
 * Follows a shot the way Projectile.update moves it (velocity, then position,
 * at 60 steps a second) until it touches a solid or drops onto a one-way
 * platform. Homing and pull are not followed: only plain falling shots.
 * `maxSeconds` is the shot's lifetime (a shot that has not landed by then
 * bursts where it is), or how far ahead to look.
 */
export function predictLanding(
  x: number, y: number, vx: number, vy: number, gravityScale: number, radius: number,
  stage: LandingStage, maxSeconds = 3, out: Landing = { x: 0, y: 0, seconds: 0, cx: 0, cy: 0 },
): Landing | null {
  const { solids, oneWays } = stage.colliders;
  // A shot bursts when its lifetime runs out, before the step that would reach it.
  const steps = Math.ceil(maxSeconds / STEP - 1e-6) - 1;
  for (let i = 1; i <= steps; i += 1) {
    vy += GRAVITY * gravityScale * STEP;
    const prevX = x;
    const prevY = y;
    x += vx * STEP;
    y += vy * STEP;
    if (y < stage.blast.bottom || x < stage.blast.left || x > stage.blast.right) return null;
    for (let s = 0; s < solids.length; s += 1) {
      const r = solids[s]!;
      if (x + radius > r.minX && x - radius < r.maxX && y + radius > r.minY && y - radius < r.maxY) {
        // The shot stops where it was a step before, as Projectile.hitSurface puts it back.
        out.x = prevX;
        out.y = Math.max(r.maxY, prevY - radius);
        out.cx = prevX;
        out.cy = prevY;
        out.seconds = i * STEP;
        return out;
      }
    }
    if (vy > 0) continue;
    for (let o = 0; o < oneWays.length; o += 1) {
      const p = oneWays[o]!;
      if (x + radius <= p.minX || x - radius >= p.maxX) continue;
      if (prevY - radius >= p.y && y - radius <= p.y) {
        out.x = x;
        out.y = p.y;
        out.cx = x;
        out.cy = p.y + radius;
        out.seconds = i * STEP;
        return out;
      }
    }
  }
  return null;
}

/** The top of the ground under `x` at or below `y`, or null over a gap. */
export function groundUnder(x: number, y: number, stage: LandingStage): number | null {
  let best: number | null = null;
  for (const r of stage.colliders.solids) {
    if (x >= r.minX && x <= r.maxX && r.maxY <= y + 0.05 && (best === null || r.maxY > best)) best = r.maxY;
  }
  for (const p of stage.colliders.oneWays) {
    if (x >= p.minX && x <= p.maxX && p.y <= y + 0.05 && (best === null || p.y > best)) best = p.y;
  }
  return best;
}

/** A stretch of ground a fighter can stand on: a solid's top or a one-way platform. */
export interface Footing {
  y: number;
  minX: number;
  maxX: number;
}

/** Every place on the stage a fighter can stand, at least `minWidth` wide. */
export function footings(stage: LandingStage, minWidth: number, out: Footing[] = []): Footing[] {
  out.length = 0;
  for (const r of stage.colliders.solids) if (r.maxX - r.minX >= minWidth) out.push({ y: r.maxY, minX: r.minX, maxX: r.maxX });
  for (const p of stage.colliders.oneWays) if (p.maxX - p.minX >= minWidth) out.push({ y: p.y, minX: p.minX, maxX: p.maxX });
  return out;
}

/**
 * The widest and tallest fighter's hurt box: half its width and its height.
 * Fighter.ts makes it 0.42 x bulk wide each side, less 0.02, and as tall as the fighter.
 */
export const FIGHTER_HALF_W = Math.max(...CHARACTERS.map((c) => 0.42 * c.proportions.bulk - 0.02));
export const FIGHTER_TALL = Math.max(...CHARACTERS.map((c) => c.proportions.height));

/**
 * How far to either side of a square hit box (`half` each way around a middle
 * at height `y`) a fighter standing on ground at `floorY` can be hit, or 0 when
 * the box passes over or under every fighter. Hits in the fight are box against
 * box, so this is the box's half width plus the widest fighter's.
 */
export function boxReach(y: number, half: number, floorY: number): number {
  return y - half < floorY + FIGHTER_TALL && y + half > floorY ? half + FIGHTER_HALF_W : 0;
}

/**
 * The stretches of the ground at height `floorY`, between `left` and `right`,
 * that none of the `danger` spans covers and that a fighter fits in.
 */
export function safeGaps(danger: readonly [number, number][], left: number, right: number, minWidth: number): [number, number][] {
  const spans = [...danger].sort((a, b) => a[0] - b[0]);
  const gaps: [number, number][] = [];
  let x = left;
  for (const [a, b] of spans) {
    if (a - x >= minWidth) gaps.push([x, Math.min(a, right)]);
    x = Math.max(x, b);
    if (x >= right) break;
  }
  if (right - x >= minWidth) gaps.push([x, right]);
  return gaps.filter(([a, b]) => b - a >= minWidth);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
