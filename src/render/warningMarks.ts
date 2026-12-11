/**
 * Danger marks drawn over the fight: where a boss's hit will land, the lane a
 * swoop or beam will sweep, where a falling shot will burst, and a ring around
 * every enemy shot in flight. View only: shapes are read from sim state every
 * frame and nothing here is read by the sim, so a rollback simply redraws.
 *
 * Every mark has a two-tone edge, a near-black ink line and a pale band next
 * to it (the same rule as the fighters' edge in outline.ts), so it stands out
 * at 3:1 or better on any stage, light sky or dark cave. Inside, a see-through
 * fill fills up as the hit gets closer: when it is full, the hit comes.
 */
import * as THREE from 'three';
import { GRAVITY } from '../config';
import { CHARACTERS } from '../data/characters';
import type { BlastZone } from '../data/types';
import type { StageColliders } from '../physics/collision';

export type WarningKind =
  /** A box the hit will cover. `dir` points the way it travels (0: it lands in place). */
  | 'zone'
  /** A round area: where a falling shot or a landing bursts. */
  | 'spot'
  /** A ring closing in on a point: a shot is being charged there. */
  | 'charge'
  /** A thin ring around a shot in flight. */
  | 'ring'
  /** A place to stand that the hit will miss: a green box on the ground, `y` its floor. */
  | 'safe'
  /** A half circle standing on the ground, `y` its floor and `w` its width: where a shot bursts as it lands. */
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

/** The danger colours: a red fill, its near-black ink, and the pale band. */
export const DANGER = { fill: 0xff3048, ink: 0x2e0008, light: 0xffeedd } as const;
/** The safe colours: a green fill, its ink and band. */
export const SAFE = { fill: 0x39e07a, ink: 0x001f0e, light: 0xdcffe8 } as const;

/** Ink and band widths in drawing-buffer pixels at 1080 rows. */
const INK_PX = 4;
const LIGHT_PX = 3;

const KIND_IDS: Record<WarningKind, number> = { zone: 0, spot: 1, charge: 2, ring: 3, safe: 4, dome: 5 };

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
  uniform float uKind;
  uniform float uDir;
  uniform float uProgress;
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

  void main() {
    vec2 p = (vUv - 0.5) * uSize;
    float radius = 0.5 * uSize.x;
    // A dome's circle sits on the middle of its bottom edge.
    vec2 centre = uKind > 4.5 ? vec2(0.0, -0.5 * uSize.y) : vec2(0.0);
    float d;
    if (uKind < 0.5 || (uKind > 3.5 && uKind < 4.5)) d = box(p, 0.5 * uSize);
    else if (uKind < 2.5 && uKind > 1.5) d = abs(length(p) - mix(radius, radius * 0.22, uProgress));
    else if (uKind > 2.5 && uKind < 3.5) d = abs(length(p) - radius * 0.86);
    else if (uKind > 4.5) d = max(length(p - centre) - radius, centre.y - p.y);
    else d = length(p) - radius;
    // World units per screen pixel, so the edge keeps its width in pixels at any zoom.
    float perPx = max(length(vec2(dFdx(d), dFdy(d))), 1e-5);
    float ink = ${INK_PX.toFixed(1)} * uScale;
    float light = ${LIGHT_PX.toFixed(1)} * uScale;
    vec3 color;
    float alpha;
    if (uKind > 1.5 && uKind < 3.5) {
      // A thin ring: pale band in the middle, ink on both sides.
      float q = d / perPx;
      float band = uKind < 2.5 ? light * 0.8 : light * 0.5;
      if (q > band + ink * 0.75) discard;
      color = q < band ? uLight : uInk;
      alpha = 1.0;
    } else {
      float inside = -d / perPx;
      if (inside < 0.0) discard;
      if (inside < ink) {
        color = uInk;
        alpha = 1.0;
      } else if (inside < ink + light) {
        color = uLight;
        alpha = 1.0;
      } else {
        // Inside: a see-through fill that fills up toward the hit, and chevrons the way it travels.
        float along;
        if (uKind < 0.5 && abs(uDir) > 0.5) along = 0.5 + p.x * uDir / uSize.x;
        else if (uKind < 0.5) along = 0.5 + p.y / uSize.y;
        else along = length(p - centre) / radius;
        float filled = step(along, uProgress);
        alpha = uKind > 0.5 ? 0.2 + 0.22 * filled : 0.26 + 0.24 * filled;
        color = uFill;
        if (uKind < 0.5 && abs(uDir) > 0.5) {
          float s = fract((p.x * uDir - abs(p.y) * 0.75) / 1.1 - uTime * 1.6);
          float chevron = step(s, 0.3);
          color = mix(color, uLight, chevron * 0.55);
          alpha += chevron * 0.22;
        }
        if (uKind > 3.5 && uKind < 4.5) alpha = 0.34;
        alpha *= uFillAlpha;
      }
    }
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const PLANE = new THREE.PlaneGeometry(1, 1);
const bufferSize = new THREE.Vector2();

function material(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSize: { value: new THREE.Vector2(1, 1) },
      uKind: { value: 0 },
      uDir: { value: 0 },
      uProgress: { value: 0 },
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
  private time = 0;

  constructor(name: string) {
    this.group.name = name;
  }

  /** Draws `list`, hiding the rest. `motion` false holds the chevrons still. */
  draw(list: WarningList, dt: number, motion: boolean): void {
    if (motion) this.time += dt;
    for (let i = 0; i < list.count; i += 1) {
      const shape = list.items[i]!;
      const mesh = this.meshes[i] ?? this.make();
      const u = mesh.material.uniforms;
      const round = shape.kind === 'spot' || shape.kind === 'charge' || shape.kind === 'ring';
      const w = Math.max(0.05, shape.w);
      const h = round ? w : shape.kind === 'dome' ? w / 2 : Math.max(0.05, shape.h);
      const standing = shape.kind === 'dome' || shape.kind === 'safe';
      mesh.visible = true;
      mesh.position.set(shape.x, standing ? shape.y + h / 2 : shape.y, MARK_Z);
      mesh.rotation.set(0, 0, shape.angle);
      mesh.scale.set(w, h, 1);
      (u.uSize!.value as THREE.Vector2).set(w, h);
      u.uKind!.value = KIND_IDS[shape.kind];
      u.uDir!.value = shape.dir;
      u.uProgress!.value = shape.progress;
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
    // The edge keeps its width in screen pixels: 4 and 3 at 1080 rows, scaled with the drawing buffer.
    mesh.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      const rows = target ? target.height : renderer.getDrawingBufferSize(bufferSize).y;
      mesh.material.uniforms.uScale!.value = Math.min(2, Math.max(0.67, rows / 1080));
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
