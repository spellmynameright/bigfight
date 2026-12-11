/**
 * Danger marks drawn over the fight, in the game's own inked style: where a
 * boss's hit will land, the lane a swoop or beam will sweep, where a falling
 * shot will land, and a ring around every enemy shot in flight. View only:
 * shapes are read from sim state every frame and nothing here is read by the
 * sim, so a rollback simply redraws.
 *
 * Every boss mark has a thin light line outside, a thick near-black ink edge
 * and a solid colour rim inside it; a ring on a shot is a light band between
 * two ink lines. The lines are drawn in the frame's last pass (`overlay.ts`),
 * after the glow and the colour grade, so a boss's glow never washes the ink
 * out and the red stays the game's danger red; a ring on a shot is drawn after
 * every boss mark, so a lane never covers one.
 * A box the hit covers is filled with the danger red and pale arrows that run
 * the way the hit goes and speed up as it nears, and snaps solid (with a small
 * pop) in its last moment. The fill is drawn in the scene just behind the
 * fighters, so it can be strong on the palest stage and still never hide one,
 * and it leaves an ink-edged window of sky round every ringed shot crossing it.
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
import { addOverlay, OVERLAY_LAYER, removeOverlay } from './overlay';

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
export const DANGER = { fill: 0xff3048, ink: 0x120004, light: 0xffe08a } as const;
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

/** A ring round a shot: its ink lines as a share of `INK_PX`, and how far its band is from the hot colour toward the light one. */
export const SHOT_INK = 1.0;
export const SHOT_BAND_LIGHT = 0.7;
/** Where a shot's ring is drawn, as a share of its radius. */
const SHOT_RING_AT = 0.82;
/** The window a box's fill leaves round a shot's ring: the ring's band and ink, and a few pixels of sky past them, then the box's ink. */
const WINDOW_PX = 12;
/** Shots whose rings get a window at once. */
const MAX_WINDOWS = 12;
/** A box's red fill: its strength before and once the hit has filled it, and its arrows'. */
export const FILL_ALPHA = 0.72;
export const FILLED_STEP = 0.16;
export const ARROW_ALPHA = 0.94;
/** How far behind the mark its fill is tested for depth: behind every fighter's body, in front of the stage. */
export const FILL_BACK = 0.8;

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
  uniform float uBack;
  varying vec2 vUv;
  varying vec2 vWorld;
  void main() {
    vUv = uv;
    vWorld = (modelMatrix * vec4(position, 1.0)).xy;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * view;
    // Drawn where the mark is, but tested for depth as if uBack further away: behind the fighters.
    if (uBack > 0.0) {
      vec4 back = projectionMatrix * vec4(view.xy, view.z - uBack, 1.0);
      gl_Position.z = back.z / back.w * gl_Position.w;
    }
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
  // 0 the whole mark; 1 only a box's fill and arrows (the scene pass); 2 only its lines (the last pass).
  uniform float uPass;
  // The rings on shots this frame (x, y, the ring's radius): a box's fill stays clear round each.
  uniform vec3 uWindows[${MAX_WINDOWS}];
  uniform float uWindowCount;
  varying vec2 vWorld;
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
    float worldPx = max(length(vec2(dFdx(vWorld.x), dFdy(vWorld.x))), length(vec2(dFdx(vWorld.y), dFdy(vWorld.y))));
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
      float rr = charge ? mix(radius - 2.0 * ink - halo, radius * 0.22, uProgress) : radius * ${SHOT_RING_AT.toFixed(2)} - ink * 0.2;
      float band = charge ? rim * 1.2 : rim * 0.9;
      float q = abs(length(p) - rr);
      if (!charge) {
        // Round a shot: ink on both edges and a light band between, no light line outside. The shot
        // and the sky meet the ink, which reads on a pale sky; the band reads on a dark one.
        if (q < band) color = mix(hot, uLight, ${SHOT_BAND_LIGHT.toFixed(2)});
        else if (q < band + ink * ${SHOT_INK.toFixed(2)}) color = uInk;
        else discard;
        alpha = 1.0;
      } else if (q < band) {
        color = mix(hot, uLight, uSnap);
        alpha = 1.0;
      } else if (q < band + ink) {
        color = uInk;
        alpha = 1.0;
      } else if (q < band + ink + halo) {
        color = edge;
        alpha = 1.0;
      } else if (length(p) < radius * 0.1 + ink + halo) {
        // The point it closes on, with the same full ink line and light line as the ring.
        color = length(p) < radius * 0.1 ? hot : length(p) < radius * 0.1 + ink ? uInk : edge;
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
      bool line = inside < halo + ink + rim;
      if ((uPass > 1.5 && !line) || (uPass > 0.5 && uPass < 1.5 && line)) discard;
      if (inside < halo + ink) {
        color = inside < halo ? edge : uInk;
        alpha = 1.0;
      } else if (line) {
        color = uFill;
        alpha = 1.0;
      } else {
        // A shot crossing the box keeps a window of open sky round its ring, edged in the box's ink,
        // so the ring's ink meets the sky and not the red.
        float pane = 1e9;
        for (int i = 0; i < ${MAX_WINDOWS}; i += 1) {
          if (float(i) >= uWindowCount) break;
          vec3 w = uWindows[i];
          pane = min(pane, length(vWorld - w.xy) - w.z - ${WINDOW_PX.toFixed(1)} * uScale * worldPx);
        }
        if (pane < 0.0) discard;
        float paneInk = ${INK_PX.toFixed(1)} * uScale * worldPx;
        float across = uKind < 0.5 && abs(uDir) > 0.5 ? uShape.y : uShape.x;
        float period = clamp(across * 0.9, 0.55, 1.5);
        // Arrows run the way the hit goes and speed up as it nears.
        float run = uTime * 0.9 + 6.0 * uProgress * uProgress;
        float s = fract((q.x - (${ARROW_LEAN.toFixed(2)}) * abs(q.y)) / period - run);
        float arrow = step(s, 0.34);
        float along = 0.5 + q.x / max(len, 1e-3);
        float filled = step(along, uProgress);
        // The danger red itself, deeper where the hit has filled it, with pale arrows standing out of it.
        color = mix(uFill * mix(0.86, 1.0, filled), uLight, arrow);
        alpha = mix(${FILL_ALPHA.toFixed(2)} + ${FILLED_STEP.toFixed(2)} * filled, ${ARROW_ALPHA.toFixed(2)}, arrow);
        color = mix(color, mix(uFill, uLight, arrow * 0.6 + 0.25), uSnap * 0.7);
        alpha = mix(alpha, 0.95, uSnap);
        alpha *= uFillAlpha;
        if (pane < paneInk) {
          color = uInk;
          alpha = 1.0;
        }
      }
    }
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const PLANE = new THREE.PlaneGeometry(1, 1);

/** Shared by every mark's material: the shot rings drawn this frame, set by `setShotWindows`. */
const SHOT_WINDOWS = { value: Array.from({ length: MAX_WINDOWS }, () => new THREE.Vector3()) };
const SHOT_WINDOW_COUNT = { value: 0 };

/**
 * The rings round shots this frame, so a box's fill leaves a window of sky round each: a ring's
 * ink on the danger red is dark on dark. Rings past `MAX_WINDOWS` sit on the red as before.
 */
export function setShotWindows(list: WarningList): void {
  let n = 0;
  for (let i = 0; i < list.count && n < MAX_WINDOWS; i += 1) {
    const shape = list.items[i]!;
    if (shape.kind !== 'ring') continue;
    SHOT_WINDOWS.value[n]!.set(shape.x, shape.y, 0.5 * shape.w * SHOT_RING_AT);
    n += 1;
  }
  SHOT_WINDOW_COUNT.value = n;
}

/** Clears the windows (no shots in flight). */
export function clearShotWindows(): void {
  SHOT_WINDOW_COUNT.value = 0;
}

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
      uPass: { value: 0 },
      uBack: { value: 0 },
      uWindows: SHOT_WINDOWS,
      uWindowCount: SHOT_WINDOW_COUNT,
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

/** The fight's own plane, where the bodies and hitboxes are, so a mark is drawn exactly over the reach it shows. */
export const MARK_Z = 0;
/** The order of the lines inside their layer's last pass. */
const MARK_ORDER = 8;
/** A box's fill draws among the scene's see-through things before the rest, so effects and fighters fall on top. */
const FILL_ORDER = -1;
/** The boss's own marks draw first in the last pass; the rings on shots after them, so a lane never covers a ring. */
export const BOSS_MARKS_ORDER = 0;
export const SHOT_RINGS_ORDER = 1;

/** Kinds whose fill and arrows are drawn in the scene behind the fighters (the boxes and round areas a hit covers). */
function fillsBehind(kind: WarningKind): boolean {
  return kind === 'zone' || kind === 'spot';
}

type MarkMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

/** Where a mark is drawn this frame, world units: its centre and the half size of its upright bounds. */
export interface DrawnMark {
  x: number;
  y: number;
  hw: number;
  hh: number;
}

/** Layers with marks up this frame. */
const drawnLayers = new Set<WarningLayer>();

/**
 * Calls `fn` with every warning mark drawn this frame (a boss's warnings, safe spots and the
 * rings on shots): the phone's controls go see-through over them.
 */
export function forEachDrawnMark(fn: (mark: Readonly<DrawnMark>) => void): void {
  for (const layer of drawnLayers) layer.eachDrawn(fn);
}

/**
 * Draws a list of warning shapes; one small quad per shape, made as needed and kept. Each quad is
 * the mark's lines, drawn in the last pass; a box's fill is its child, drawn in the scene, so
 * hiding the mark hides both.
 */
export class WarningLayer {
  readonly group = new THREE.Group();
  private readonly meshes: MarkMesh[] = [];
  private readonly fills: MarkMesh[] = [];
  private readonly look: MarkLook = { x: 0, y: 0, w: 1, h: 1, shapeW: 1, shapeH: 1, snap: 0, pop: 1 };
  private readonly drawn: DrawnMark[] = [];
  private drawnCount = 0;
  private time = 0;

  constructor(name: string, order = BOSS_MARKS_ORDER) {
    this.group.name = name;
    addOverlay(this.group, order);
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
      const behind = fillsBehind(shape.kind);
      this.fills[i]!.visible = behind;
      u.uPass!.value = behind ? 2 : 0;
      mesh.rotation.set(0, 0, shape.angle);
      mesh.scale.set(look.w * look.pop, look.h * look.pop, 1);
      const box = this.drawn[i] ?? (this.drawn[i] = { x: 0, y: 0, hw: 0, hh: 0 });
      const cos = Math.abs(Math.cos(shape.angle));
      const sin = Math.abs(Math.sin(shape.angle));
      box.x = look.x;
      box.y = look.y;
      box.hw = (look.w * cos + look.h * sin) * look.pop * 0.5;
      box.hh = (look.w * sin + look.h * cos) * look.pop * 0.5;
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
    this.drawnCount = list.count;
    if (list.count > 0) drawnLayers.add(this);
    else drawnLayers.delete(this);
  }

  hide(): void {
    for (const mesh of this.meshes) mesh.visible = false;
    this.drawnCount = 0;
    drawnLayers.delete(this);
  }

  /** Calls `fn` with each mark drawn now. */
  eachDrawn(fn: (mark: Readonly<DrawnMark>) => void): void {
    for (let i = 0; i < this.drawnCount; i += 1) fn(this.drawn[i]!);
  }

  dispose(): void {
    this.hide();
    removeOverlay(this.group);
    this.group.removeFromParent();
    for (const mesh of this.meshes) mesh.material.dispose();
    for (const mesh of this.fills) mesh.material.dispose();
    this.meshes.length = 0;
    this.fills.length = 0;
  }

  private make(): MarkMesh {
    const mesh = new THREE.Mesh(PLANE, material());
    mesh.renderOrder = MARK_ORDER;
    mesh.frustumCulled = false;
    mesh.userData.warningMark = true;
    mesh.raycast = () => {};
    mesh.layers.set(OVERLAY_LAYER);
    // Lines keep their width in screen pixels: 5 and 3 at 1080 rows, scaled with the drawing buffer.
    mesh.onBeforeRender = (renderer) => {
      mesh.material.uniforms.uScale!.value = inkScale(renderer);
    };
    // The fill shares every uniform but the pass, and is tested for depth behind the fighters.
    const lines = mesh.material;
    const fillMaterial = new THREE.ShaderMaterial({
      uniforms: { ...lines.uniforms, uPass: { value: 1 }, uBack: { value: FILL_BACK } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthTest: true,
      depthWrite: true,
    });
    const fill = new THREE.Mesh(PLANE, fillMaterial);
    fill.name = 'warning-fill';
    fill.renderOrder = FILL_ORDER;
    fill.frustumCulled = false;
    fill.raycast = () => {};
    fill.visible = false;
    fill.onBeforeRender = (renderer) => {
      fillMaterial.uniforms.uScale!.value = inkScale(renderer);
    };
    mesh.add(fill);
    this.fills.push(fill);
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
