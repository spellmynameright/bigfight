/**
 * Danger marks drawn over the fight, in the game's own inked style: where a
 * boss's hit will land, the lane a swoop or beam will sweep, where a falling
 * shot will land, and a ring around every enemy shot in flight. View only:
 * shapes are read from sim state every frame and nothing here is read by the
 * sim, so a rollback simply redraws.
 *
 * A boss's boxes, round areas and landings are drawn as one shape, the union
 * of them all (`DangerField`): marks that overlap are one danger with one
 * edge. The edge is the hit's edge exactly, a thin light line with thin ink
 * inside it, so it reads on a pale sky and on a dark one; inside it a bright
 * glow runs the way the hit goes and speeds up as it nears, over a soft red
 * fill that deepens where the hit has filled it and turns solid in its last
 * moment. A landing is a hot cracked patch lying on its floor with a ring
 * closing on it. A safe place is a green pad with a tick badge over it and a
 * green glow rising off it. A shot's ring is a light band between two ink
 * lines with the light line outside.
 *
 * Everything is drawn in the frame's last pass (`overlay.ts`), after the glow
 * and the colour grade, so the red stays the game's danger red, and never
 * over a body: every mark skips the pixels of the bodies' mask
 * (`bodyMask.ts`), so the player, the enemies and the boss stand whole on top
 * of it. A ring on a shot is drawn after every boss mark, so a lane never
 * covers one; a field leaves an ink-edged window of sky round every ring.
 */
import * as THREE from 'three';
import { AIR_CONTROL, FRICTION_GROUND, GRAVITY } from '../config';
import { CHARACTERS } from '../data/characters';
import type { BlastZone } from '../data/types';
import { Body } from '../physics/Body';
import type { StageColliders } from '../physics/collision';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { inkScale } from './inkScale';
import { addOverlay, OVERLAY_LAYER, removeOverlay } from './overlay';
import { BODY_MASK, BODY_MASK_ON, BODY_MASK_UNIFORMS, ON_BODY } from './bodyMask';
import { SHOT_PANE, SHOT_RING_AT, SHOT_WINDOW_COUNT, SHOT_WINDOW_UNIFORMS, SHOT_WINDOWS } from './shotWindows';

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
/**
 * The safe colours: a green as solid on an orange sky as on a blue one, its ink, and the tick's white. The ink is
 * as dark as the danger ink: a dark green lighter than that read under 4.5 against Volcano's mid-tone sky.
 */
export const SAFE = { fill: 0x2fd86a, ink: 0x000602, light: 0xffffff } as const;

/** Ink and colour rim widths in drawing-buffer pixels at 1080 rows. */
export const INK_PX = 5;
export const RIM_PX = 3;
/**
 * A thin light line outside the ink, so every edge has both a dark and a light line:
 * the ink reads on light stages, the light line on dark and red ones (Volcano). Never
 * under `HALO_MIN_PX`, even on a small screen, or it blurs into the fill.
 */
export const HALO_PX = 2.4;
export const HALO_MIN_PX = 2;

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
/** A shot ring's quad against the ring's own size: room for its outer ink and light line. */
export const RING_QUAD = 1.3;
/**
 * The danger field (boxes, round areas, landings, merged): its edge is a thin white line and an ink
 * line rolling on the hit's edge, then a bright glow band pulsing round it, then a soft fill crossed by
 * speed lines that run the way the hit goes.
 * Widths in drawing-buffer pixels at 1080 rows; the ink never under `FIELD_INK_MIN_PX`, so on a
 * phone's smaller buffer the edge still has a dark line as well as a light one.
 */
export const FIELD_INK_PX = INK_PX;
export const FIELD_INK_MIN_PX = 3.5;
export const FIELD_GLOW_PX = 22;
/** The soft fill's strength before the hit has filled it, the step once it has, and at the snap. */
export const FIELD_FILL = 0.4;
export const FIELD_FILLED_STEP = 0.18;
export const FIELD_SNAP_FILL = 0.88;
/** A box's corners are rounded this much (world units, at most): a drawn shape, not a ruled box. */
export const FIELD_CORNER = 0.14;
/**
 * The field's edge rolls like a flame running the way the hit goes: its crests lie on the hit's
 * edge and its troughs this far inside it (pixels at 1080 rows), one crest every `FIELD_RIPPLE`
 * world units. The edge of the drawn shape is still the edge of the hit.
 */
export const FIELD_RIPPLE_PX = 6;
export const FIELD_RIPPLE = 1.0;
/** Speed lines through the field: rows this tall (world units), each a comet that runs the way the hit goes. */
export const STREAK_ROW = 0.2;
/** Shapes one field merges at once (a boss draws at most a dozen; the warning tests hold every boss under it). */
export const FIELD_MAX = 24;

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
  } else if (shape.kind === 'ring') {
    // The quad has room past the ring for its ink and the light line outside it.
    out.w = w * RING_QUAD;
    out.h = h * RING_QUAD;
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
 * Where a spot sits along its row's speed line, 0..1: the line is the stretch under `STREAK_SHARE`
 * of the row's period, and brightest (and widest) at its head, the end toward +along (the way the
 * hit goes). The shader's sum, for tests.
 */
export function streakPhase(along: number, period: number, run: number, seed: number): number {
  const v = along / period - run - seed;
  return v - Math.floor(v);
}
export const STREAK_SHARE = 0.42;

/** The tick badge over a safe place: its width, world units. */
export function safeBadge(safeWidth: number): number {
  return Math.min(1.3, Math.max(0.8, safeWidth * 0.4));
}

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorld;
  void main() {
    vUv = uv;
    vWorld = (modelMatrix * vec4(position, 1.0)).xy;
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
  ${BODY_MASK_UNIFORMS}
  varying vec2 vWorld;
  uniform vec3 uFill;
  uniform vec3 uInk;
  uniform vec3 uLight;

  float box(vec2 p, vec2 extent) {
    vec2 d = abs(p) - extent;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  }

  float segment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  ${ON_BODY}

  void main() {
    // A mark is drawn behind every body: the player and the boss stand whole on top of it, and where
    // a body cuts the mark the cut is edged in the mark's ink.
    float nearBody = bodyNear();
    if (nearBody > 1.5) discard;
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

    if (uKind > 3.5) {
      // A safe place: a solid green pad on its floor, the space above it glowing green, and a tick badge over it.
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
          // The space above the pad, drawn as the danger field is: a thin light line and ink on its
          // edge, a green glow inside it, and light stripes rising off the pad: "stand here".
          // Its edge rolls as the danger field's does, rising: a drawn glow, not a ruled box.
          vec2 e = p - c;
          float roll = 0.5 - 0.5 * cos(6.28318 * ((e.y - abs(e.x)) / ${FIELD_RIPPLE.toFixed(2)} - uTime * 1.1));
          float inside = -box(e, 0.5 * uShape - ${FIELD_CORNER.toFixed(2)}) + ${FIELD_CORNER.toFixed(2)} - ${FIELD_RIPPLE_PX.toFixed(1)} * uScale * perPx * roll;
          float fieldInk = max(${FIELD_INK_PX.toFixed(1)} * uScale, ${FIELD_INK_MIN_PX.toFixed(1)}) * perPx;
          if (inside < 0.0) {
            discard;
          } else if (inside < halo) {
            color = edge;
            alpha = 1.0;
          } else if (inside < halo + fieldInk) {
            color = uInk;
            alpha = 1.0;
          } else {
            float t = clamp((inside - halo - fieldInk) / (${FIELD_GLOW_PX.toFixed(1)} * uScale * perPx), 0.0, 1.0);
            float edgeGlow = 1.0 - t * t * (3.0 - 2.0 * t);
            float s = fract((p.y - bottom) / 0.6 - uTime * 0.5);
            float rise = 1.0 - (p.y - bottom) / uShape.y;
            color = mix(uFill, uLight, 0.35 + 0.3 * edgeGlow);
            alpha = max(edgeGlow * 0.85, 0.1 + 0.16 * step(s, 0.35) * rise) * uFillAlpha;
          }
        } else {
          discard;
        }
      }
    } else if (uKind > 1.5 && uKind < 3.5) {
      // A ring: closing in on a charge's point, or round a shot in flight. Colour in the middle, ink both sides.
      float radius = 0.5 * uShape.x;
      bool charge = uKind < 2.5;
      float rr = charge ? mix(radius - 2.0 * ink - halo, radius * 0.22, uProgress) : radius * ${SHOT_RING_AT.toFixed(2)} - ink * 0.2;
      float band = charge ? rim * 1.2 : rim * 0.9;
      float q = abs(length(p) - rr);
      if (!charge) {
        // Round a shot: ink on both edges and a light band between, and the light line outside it as
        // every warning has. The shot meets the ink; the sky meets ink and light together, so the
        // ring reads on a pale sky, a dark one and the mid-dark rock between.
        float shotInk = band + ink * ${SHOT_INK.toFixed(2)};
        if (q < band) color = mix(hot, uLight, ${SHOT_BAND_LIGHT.toFixed(2)});
        else if (q < shotInk) color = uInk;
        else if (length(p) > rr && q < shotInk + halo) color = edge;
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
      // Boxes, round areas and landings are drawn by the danger field.
      discard;
    }
    if (nearBody > 0.5 && alpha > 0.0) {
      color = uInk;
      alpha = 1.0;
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
      uBodyMask: BODY_MASK,
      uBodyMaskOn: BODY_MASK_ON,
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
/** The boss's own marks draw first in the last pass; the rings on shots after them, so a lane never covers a ring. */
export const BOSS_MARKS_ORDER = 0;
export const SHOT_RINGS_ORDER = 1;

/** Kinds drawn as one merged shape by the layer's danger field: the boxes and round areas a hit covers, and landings. */
export function inField(kind: WarningKind): boolean {
  return kind === 'zone' || kind === 'spot' || kind === 'dome';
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
const FIELD_FRAGMENT = /* glsl */ `
  varying vec2 vWorld;
  uniform vec4 uA[${FIELD_MAX}];
  uniform vec4 uB[${FIELD_MAX}];
  uniform vec4 uC[${FIELD_MAX}];
  uniform float uCount;
  uniform float uTime;
  uniform float uFillAlpha;
  uniform float uScale;
  uniform vec3 uFill;
  uniform vec3 uInk;
  uniform vec3 uLight;
  ${SHOT_WINDOW_UNIFORMS}
  ${BODY_MASK_UNIFORMS}

  float roundBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  // Distance to an ellipse with half axes ab (first order, good near its edge).
  float ellipse(vec2 p, vec2 ab) {
    float k = length(p / ab);
    vec2 g = p / (ab * ab);
    return (k - 1.0) * k / max(length(g), 1e-5);
  }

  float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  ${SHOT_PANE}
  ${ON_BODY}

  void main() {
    // Behind every body: the player and the boss stand whole on top of the danger, the cut edged in ink.
    float nearBody = bodyNear();
    if (nearBody > 1.5) discard;
    vec2 w = vWorld;
    float perPx = max(length(vec2(dFdx(w.x), dFdy(w.x))), length(vec2(dFdx(w.y), dFdy(w.y))));
    float ink = max(${FIELD_INK_PX.toFixed(1)} * uScale, ${FIELD_INK_MIN_PX.toFixed(1)}) * perPx;
    float halo = max(${HALO_PX.toFixed(1)} * uScale, ${HALO_MIN_PX.toFixed(1)}) * perPx;
    float glow = ${FIELD_GLOW_PX.toFixed(1)} * uScale * perPx;
    float rim = ${RIM_PX.toFixed(1)} * uScale * perPx;
    // How far in the rolling edge's troughs reach, and a pixel more: where a landing's ring has closed to
    // within this of its patch, the floor between them is filled with ink, so no thin line of floor shows.
    float seal = (${FIELD_RIPPLE_PX.toFixed(1)} * uScale + 1.5) * perPx;
    bool sealed = false;

    // One shape: the union of every mark, so marks that overlap merge with no line between them.
    // Inside it, each point takes the look (direction, progress) of the mark whose edge is farthest.
    float d = 1e9;
    vec2 q = vec2(0.0);
    vec2 lp = vec2(0.0);
    vec2 ab = vec2(1.0);
    float len = 1.0;
    float progress = 0.0;
    float snap = 0.0;
    float kind = 0.0;
    float ring = 1e9;
    float ringSnap = 0.0;
    float fade = 1.0;
    float edgeAt = 0.0;
    for (int i = 0; i < ${FIELD_MAX}; i += 1) {
      if (float(i) >= uCount) break;
      vec4 a = uA[i];
      vec4 b = uB[i];
      vec4 c = uC[i];
      vec2 p = w - a.xy;
      p = vec2(b.x * p.x + b.y * p.y, -b.y * p.x + b.x * p.y);
      float di;
      vec2 qi;
      float li;
      float ei;
      if (b.z < 0.5) {
        di = roundBox(p, a.zw, min(${FIELD_CORNER.toFixed(2)}, 0.45 * min(a.z, a.w)));
        // Along the hit: sideways for a sweep, down toward the ground for a slam.
        if (abs(b.w) > 0.5) { qi = vec2(p.x * b.w, p.y); li = 2.0 * a.z; }
        else { qi = vec2(-p.y, p.x); li = 2.0 * a.w; }
        // Round the edge: along the long sides, and up or down the short ones toward the middle.
        ei = qi.x - abs(qi.y);
      } else if (b.z < 1.5) {
        di = length(p) - a.z;
        qi = vec2(-p.y, p.x);
        li = 2.0 * a.z;
        ei = atan(p.y, p.x) * a.z;
      } else {
        // A landing: a hot patch lying on its floor, and a ring closing on it as the shot comes down.
        di = ellipse(p, a.zw);
        qi = vec2(-p.y, p.x);
        li = 2.0 * a.w;
        ei = atan(p.y / a.w, p.x / a.z) * 0.5 * (a.z + a.w);
        float sr = ellipse(p, a.zw * c.z);
        float r = abs(sr);
        if (r < ring) { ring = r; ringSnap = c.y; }
        if (sr < 0.0 && di < seal && -sr < 0.7 * rim + ink + halo + seal) sealed = true;
      }
      if (di < d) { d = di; q = qi; len = li; progress = c.x; snap = c.y; kind = b.z; lp = p; ab = a.zw; fade = c.w; edgeAt = ei; }
    }

    vec3 hot = mix(uFill, uLight, 0.65);
    vec3 color;
    float alpha;
    // The closing ring of a landing: a hot band between ink, a light line outside, over all else.
    float band = 0.7 * rim;
    if (ring < band + ink + halo) {
      color = ring < band ? mix(uFill, hot, ringSnap) : ring < band + ink ? uInk : vec3(1.0);
      if (nearBody > 0.5) color = uInk;
      gl_FragColor = vec4(color, 1.0);
      #include <colorspace_fragment>
      return;
    }
    // The rolling edge: crests on the hit's edge, troughs a few pixels in, running the way the hit goes.
    float roll = 0.5 - 0.5 * cos(6.28318 * (edgeAt / ${FIELD_RIPPLE.toFixed(2)} - uTime * 1.1));
    float inside = -d - ${FIELD_RIPPLE_PX.toFixed(1)} * uScale * perPx * roll;
    if (inside < 0.0) {
      if (!sealed) discard;
      gl_FragColor = vec4(uInk, 1.0);
      #include <colorspace_fragment>
      return;
    }
    if (inside < halo) {
      // The light line, on the hit's very edge: white, as every mark's, so the edge reads on any sky.
      color = vec3(1.0);
      alpha = 1.0;
    } else if (inside < halo + ink) {
      color = uInk;
      alpha = 1.0;
    } else {
      float pane = shotPane(w, perPx, uScale);
      if (pane < 0.0) discard;
      float t = clamp((inside - halo - ink) / glow, 0.0, 1.0);
      float edgeGlow = 1.0 - t * t * (3.0 - 2.0 * t);
      // A bright pulse runs round the edge, and speed lines run through the fill the way the hit
      // goes, faster as it nears: each row one comet, brightest and widest at its head.
      float run = uTime * 0.9 + 6.0 * progress * progress;
      float wave = 0.5 + 0.5 * sin(6.28318 * (edgeAt / 1.3 - run * 0.5));
      float row = floor(q.y / ${STREAK_ROW.toFixed(2)});
      float across = abs(fract(q.y / ${STREAK_ROW.toFixed(2)}) - 0.5) * 2.0;
      float seed = hash(row + 17.0);
      float period = 1.0 + 1.1 * seed;
      float sv = fract(q.x / period - run * (0.8 + 0.5 * hash(row + 5.0)) - seed);
      float head = sv / ${STREAK_SHARE.toFixed(2)};
      float streak = step(sv, ${STREAK_SHARE.toFixed(2)}) * head * head * (1.0 - smoothstep(0.06 + 0.3 * head, 0.12 + 0.36 * head, across));
      // Faint at the back of the hit, strong at its front; one step stronger where the hit has filled it.
      float along = clamp(0.5 + q.x / max(len, 1e-3), 0.0, 1.0);
      float filled = step(along, progress);
      color = mix(uFill * mix(0.84, 1.0, filled), hot, edgeGlow * (0.55 + 0.45 * wave));
      color = mix(color, uLight, streak * 0.85 * (1.0 - edgeGlow));
      alpha = mix(${FIELD_FILL.toFixed(2)} * mix(0.35, 1.1, along) + ${FIELD_FILLED_STEP.toFixed(2)} * filled, 0.96, edgeGlow * edgeGlow);
      alpha = max(alpha, streak * 0.85);
      if (kind > 1.5) {
        // A landing's patch: hot at its middle and cracked.
        float ang = atan(lp.y / ab.y, lp.x / ab.x);
        float r = length(lp / ab);
        float seg = floor((ang + 3.14159) / 6.28318 * 9.0);
        float wob = hash(seg + 3.0) * 0.5 - 0.25;
        float crackA = abs(fract((ang + 3.14159) / 6.28318 * 9.0 + wob * (1.0 - r)) - 0.5);
        float crack = step(crackA, 0.05 * r + 0.012) * step(0.28, r);
        color = mix(mix(uFill, hot, (1.0 - r) * (0.55 + 0.45 * progress)), uInk, crack);
        alpha = max(mix(0.62 + 0.3 * progress, 1.0, edgeGlow), crack);
      }
      // The last moment: the fill turns solid.
      color = mix(color, mix(uFill, uLight, 0.3), snap * 0.6);
      alpha = mix(alpha, ${FIELD_SNAP_FILL.toFixed(2)}, snap);
      alpha *= uFillAlpha * fade;
      // A shot crossing the field keeps a window of sky round its ring, edged in ink.
      if (pane < ${INK_PX.toFixed(1)} * uScale * perPx) {
        color = uInk;
        alpha = 1.0;
      }
    }
    if (nearBody > 0.5 && alpha > 0.0) {
      color = uInk;
      alpha = 1.0;
    }
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

/**
 * Every box, round area and landing of one layer, drawn as one shape: the union of the marks, so two
 * that overlap are one danger with one edge, never two boxes stacked. Drawn in the frame's last pass
 * on a quad over all of them, skipping every body.
 */
export class DangerField {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private count = 0;
  private minX = 0;
  private minY = 0;
  private maxX = 0;
  private maxY = 0;

  constructor() {
    const vec4s = () => Array.from({ length: FIELD_MAX }, () => new THREE.Vector4());
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uA: { value: vec4s() },
        uB: { value: vec4s() },
        uC: { value: vec4s() },
        uCount: { value: 0 },
        uTime: { value: 0 },
        uFillAlpha: { value: 1 },
        uScale: { value: 1 },
        uFill: { value: new THREE.Color().setHex(DANGER.fill, THREE.SRGBColorSpace) },
        uInk: { value: new THREE.Color().setHex(DANGER.ink, THREE.SRGBColorSpace) },
        uLight: { value: new THREE.Color().setHex(DANGER.light, THREE.SRGBColorSpace) },
        uWindows: SHOT_WINDOWS,
        uWindowCount: SHOT_WINDOW_COUNT,
        uBodyMask: BODY_MASK,
        uBodyMaskOn: BODY_MASK_ON,
      },
      vertexShader: VERTEX,
      fragmentShader: FIELD_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(PLANE, material);
    this.mesh.name = 'danger-field';
    this.mesh.renderOrder = MARK_ORDER - 1;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.warningMark = true;
    this.mesh.raycast = () => {};
    this.mesh.layers.set(OVERLAY_LAYER);
    this.mesh.onBeforeRender = (renderer) => {
      material.uniforms.uScale!.value = inkScale(renderer);
    };
  }

  /** How many marks the field holds now. */
  get size(): number {
    return this.count;
  }

  begin(time: number): void {
    this.count = 0;
    this.minX = Infinity;
    this.minY = Infinity;
    this.maxX = -Infinity;
    this.maxY = -Infinity;
    this.mesh.material.uniforms.uTime!.value = time;
  }

  /** Takes `shape` (drawn as `look`) into the field; false when it is full. */
  add(shape: WarningShape, look: MarkLook): boolean {
    if (this.count >= FIELD_MAX) return false;
    const u = this.mesh.material.uniforms;
    const i = this.count;
    const dome = shape.kind === 'dome';
    const hx = 0.5 * look.shapeW * look.pop;
    const hy = 0.5 * look.shapeH * look.pop;
    const cx = look.x;
    const cy = look.y;
    (u.uA!.value as THREE.Vector4[])[i]!.set(cx, cy, hx, hy);
    const kind = shape.kind === 'zone' ? 0 : shape.kind === 'spot' ? 1 : 5;
    (u.uB!.value as THREE.Vector4[])[i]!.set(Math.cos(shape.angle), Math.sin(shape.angle), kind, shape.dir);
    const ringScale = dome ? PATCH_RING_START + (1 - PATCH_RING_START) * shape.progress : 1;
    // The edge is whole from the first frame; the fill comes up over the first tenth, so it never flashes on.
    (u.uC!.value as THREE.Vector4[])[i]!.set(shape.progress, look.snap, ringScale, Math.min(1, 0.35 + shape.progress * 6.5));
    // Upright bounds of the shape (and of a landing's ring), plus room for nothing: every line is inside.
    const cos = Math.abs(Math.cos(shape.angle));
    const sin = Math.abs(Math.sin(shape.angle));
    const grow = dome ? Math.max(1, ringScale) * 1.05 : 1;
    const ex = (hx * cos + hy * sin) * grow;
    const ey = (hx * sin + hy * cos) * grow;
    this.minX = Math.min(this.minX, cx - ex);
    this.maxX = Math.max(this.maxX, cx + ex);
    this.minY = Math.min(this.minY, cy - ey);
    this.maxY = Math.max(this.maxY, cy + ey);
    this.count += 1;
    return true;
  }

  /** Places the quad over every shape added since `begin`, or hides it when there are none. */
  end(): void {
    const u = this.mesh.material.uniforms;
    u.uCount!.value = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    // A little past the shapes, so a pixel on their very edge is inside the quad.
    const pad = 0.05;
    this.mesh.position.set((this.minX + this.maxX) / 2, (this.minY + this.maxY) / 2, MARK_Z);
    this.mesh.scale.set(this.maxX - this.minX + 2 * pad, this.maxY - this.minY + 2 * pad, 1);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.material.dispose();
  }
}

export class WarningLayer {
  readonly group = new THREE.Group();
  private readonly meshes: MarkMesh[] = [];
  private readonly field = new DangerField();
  private readonly look: MarkLook = { x: 0, y: 0, w: 1, h: 1, shapeW: 1, shapeH: 1, snap: 0, pop: 1 };
  private readonly drawn: DrawnMark[] = [];
  private drawnCount = 0;
  private time = 0;

  constructor(name: string, order = BOSS_MARKS_ORDER) {
    this.group.name = name;
    this.group.add(this.field.mesh);
    addOverlay(this.group, order);
  }

  /** Draws `list`, hiding the rest. `motion` false holds the arrows and the badge still, and drops the pop. */
  draw(list: WarningList, dt: number, motion: boolean): void {
    if (motion) this.time += dt;
    this.field.begin(this.time);
    for (let i = 0; i < list.count; i += 1) {
      const shape = list.items[i]!;
      const mesh = this.meshes[i] ?? this.make();
      const u = mesh.material.uniforms;
      const look = markLook(shape, motion, this.look);
      // Boxes, round areas and landings go to the field, merged into one shape; the mesh stays hidden.
      const merged = inField(shape.kind) && this.field.add(shape, look);
      mesh.visible = !merged;
      mesh.position.set(look.x, look.y, MARK_Z);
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
    this.field.end();
    this.drawnCount = list.count;
    if (list.count > 0) drawnLayers.add(this);
    else drawnLayers.delete(this);
  }

  hide(): void {
    for (const mesh of this.meshes) mesh.visible = false;
    this.field.mesh.visible = false;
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
    this.field.dispose();
    this.meshes.length = 0;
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

const chargeBody = new Body(0.5, 1);
const chargeWorld = new PhysicsWorld();
const chargeBodies = [chargeBody];

/**
 * Where a body driven sideways at `vx` goes, step by step: a copy of it is moved by the fight's
 * own physics (gravity, platforms, walls), so a charge that runs off a platform is seen to fall.
 * Writes its feet before each step (where a hit is put out that step) into `out` as x, y pairs,
 * at most `steps` of them, stopping after the first that `stop` takes. Returns the count.
 */
export function chargePath(
  x: number, y: number, vy: number, vx: number, gravityScale: number, halfW: number, height: number,
  steps: number, colliders: StageColliders, stop: (x: number) => boolean, out: number[],
): number {
  const b = chargeBody;
  b.halfW = halfW;
  b.height = height;
  b.pos.x = x;
  b.pos.y = y;
  b.vel.y = vy;
  b.gravityScale = gravityScale;
  b.fastFalling = false;
  b.dropThroughTimer = 0;
  b.noclip = false;
  out.length = 0;
  for (let i = 0; i < steps; i += 1) {
    out.push(b.pos.x, b.pos.y);
    if (stop(b.pos.x)) break;
    b.vel.x = vx;
    chargeWorld.step(chargeBodies, colliders, STEP);
  }
  return out.length / 2;
}

/** Where `windUp` leaves the body: its feet and its speed. */
export interface WoundUp {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const woundUp: WoundUp = { x: 0, y: 0, vx: 0, vy: 0 };

/** A boss's own frame slows its sideways speed toward 0 (no move asked for): in the air (its jump or fall state), or not. */
function slowed(vx: number, air: boolean): number {
  const most = (air ? AIR_CONTROL : FRICTION_GROUND) * STEP;
  return vx > 0 ? Math.max(0, vx - most) : Math.min(0, vx + most);
}

/** Whether a fighter is in its jump or fall state after a physics step (its `afterPhysics`): landing ends it, falling off starts it. */
function airAfter(air: boolean, grounded: boolean, vy: number): boolean {
  if (grounded) return false;
  return vy < 0 ? true : air;
}

let chargeAir = false;

/**
 * The scratch body the warnings step through the fight's own physics, placed as a boss's body is
 * now: for a boss whose own steering the caller mirrors step by step with `stepScratch`.
 */
export function scratchBody(x: number, y: number, vx: number, vy: number, gravityScale: number, halfW: number, height: number, noclip: boolean): Body {
  const b = chargeBody;
  b.halfW = halfW;
  b.height = height;
  b.pos.x = x;
  b.pos.y = y;
  b.vel.x = vx;
  b.vel.y = vy;
  b.gravityScale = gravityScale;
  b.fastFalling = false;
  b.dropThroughTimer = 0;
  b.noclip = noclip;
  return b;
}

/** One physics step of the scratch body. */
export function stepScratch(colliders: StageColliders): void {
  chargeWorld.step(chargeBodies, colliders, STEP);
}

/** Whether a fighter's state is one its frame slows as in the air. */
export function airState(state: string): boolean {
  return state === 'jump' || state === 'fall';
}

/**
 * A body winding up an attack for `steps` more steps, moved as a boss's frame moves it: its
 * sideways speed cut to `keep` of itself (the wind-up's own cut), then slowed as any fighter asking
 * for no move is slowed (in the air while in its jump or fall state, else on the ground), then the
 * fight's own physics step. `air` is whether the body is in its jump or fall state now. Into `out`.
 */
export function windUp(
  x: number, y: number, vx: number, vy: number, air: boolean, keep: number, gravityScale: number, halfW: number,
  height: number, steps: number, colliders: StageColliders, out: WoundUp = woundUp,
): WoundUp {
  const b = chargeBody;
  b.halfW = halfW;
  b.height = height;
  b.pos.x = x;
  b.pos.y = y;
  b.vel.x = vx;
  b.vel.y = vy;
  chargeAir = air;
  b.gravityScale = gravityScale;
  b.fastFalling = false;
  b.dropThroughTimer = 0;
  b.noclip = false;
  for (let i = 0; i < steps; i += 1) {
    b.vel.x = slowed(b.vel.x * keep, chargeAir);
    chargeWorld.step(chargeBodies, colliders, STEP);
    chargeAir = airAfter(chargeAir, b.grounded, b.vel.y);
  }
  out.x = b.pos.x;
  out.y = b.pos.y;
  out.vx = b.vel.x;
  out.vy = b.vel.y;
  return out;
}

/** Steps left in a phase whose timer reads `seconds` (it ends on the step that takes it to 0). */
export function stepsLeft(seconds: number): number {
  return Math.max(0, Math.ceil(seconds * 60 - 1e-6));
}

/**
 * A hit a body winds up for `wait` more steps (`keep` as in `windUp`) and then puts out for
 * `active` steps from wherever the fight's own physics carries it, a box `w` by `h` at `reach`
 * past its front and `lift` of its height up: one mark over every box it puts out, so a hit wound
 * up in the air or on a slide is marked where it lands, not where the body is now. Each active
 * step puts its box out, then slows the body as `windUp` does (no cut), then steps.
 */
export function markWindUp(
  list: WarningList, colliders: StageColliders, x: number, y: number, vx: number, vy: number, air: boolean,
  keep: number, gravityScale: number, halfW: number, height: number, wait: number, active: number, facing: 1 | -1,
  reach: number, lift: number, w: number, h: number, progress: number,
): void {
  windUp(x, y, vx, vy, air, keep, gravityScale, halfW, height, wait, colliders);
  const b = chargeBody;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < Math.max(1, active); i += 1) {
    const cx = b.pos.x + facing * (halfW + reach);
    const cy = b.pos.y + height * lift;
    minX = Math.min(minX, cx - w / 2);
    maxX = Math.max(maxX, cx + w / 2);
    minY = Math.min(minY, cy - h / 2);
    maxY = Math.max(maxY, cy + h / 2);
    b.vel.x = slowed(b.vel.x, chargeAir);
    chargeWorld.step(chargeBodies, colliders, STEP);
    chargeAir = airAfter(chargeAir, b.grounded, b.vel.y);
  }
  list.add('zone', (minX + maxX) / 2, (minY + maxY) / 2, maxX - minX, maxY - minY, facing, progress);
}

/**
 * A body sliding to a stop after it lands (its sideways speed eased off by `decel` a second, as a
 * fall eases it), moved by the fight's own physics, so a slide off a platform's edge is seen to
 * drop. `landing` true starts on the step it lands (its speed kept that step); false starts from
 * where it is, already sliding. Writes its feet before each of `steps` steps into `out` as x, y
 * pairs. Returns the count.
 */
export function slidePath(
  x: number, y: number, vx: number, vy: number, landing: boolean, decel: number, gravityScale: number,
  halfW: number, height: number, steps: number, colliders: StageColliders, out: number[],
): number {
  const b = chargeBody;
  b.halfW = halfW;
  b.height = height;
  b.pos.x = x;
  b.pos.y = y;
  b.vel.x = vx;
  b.vel.y = vy;
  b.gravityScale = gravityScale;
  b.fastFalling = false;
  b.dropThroughTimer = 0;
  b.noclip = false;
  out.length = 0;
  if (landing) chargeWorld.step(chargeBodies, colliders, STEP);
  for (let i = 0; i < steps; i += 1) {
    out.push(b.pos.x, b.pos.y);
    b.vel.x = b.vel.x > 0 ? Math.max(0, b.vel.x - decel * STEP) : Math.min(0, b.vel.x + decel * STEP);
    chargeWorld.step(chargeBodies, colliders, STEP);
  }
  return out.length / 2;
}

/**
 * Where a body thrown with `vx`, `vy` comes down, as the fight's own physics moves a copy of it:
 * its feet on the first step it stands on something, from step `minSteps` on (a jump that only
 * counts its landing after a moment). Null if it has not landed after `maxSteps`.
 */
export function bodyLanding(
  x: number, y: number, vx: number, vy: number, gravityScale: number, halfW: number, height: number,
  colliders: StageColliders, minSteps: number, maxSteps: number, out: { x: number; y: number } = { x: 0, y: 0 },
): { x: number; y: number } | null {
  const b = chargeBody;
  b.halfW = halfW;
  b.height = height;
  b.pos.x = x;
  b.pos.y = y;
  b.vel.x = vx;
  b.vel.y = vy;
  b.gravityScale = gravityScale;
  b.fastFalling = false;
  b.dropThroughTimer = 0;
  b.noclip = false;
  for (let i = 1; i <= maxSteps; i += 1) {
    chargeWorld.step(chargeBodies, colliders, STEP);
    if (b.grounded && i >= minSteps) {
      out.x = b.pos.x;
      out.y = b.pos.y;
      return out;
    }
  }
  return null;
}

/**
 * The marks for a hit box carried along `path` (from chargePath): one box for each run along a
 * floor, and one for each few steps in the air, each holding those steps' boxes whole, so the
 * marks hold every box the charge puts out and little more. At most `budget` marks.
 */
export function markCharge(
  list: WarningList, path: readonly number[], dir: -1 | 0 | 1, reach: number, lift: number, w: number, h: number,
  progress: number, budget = 16,
): void {
  const n = path.length / 2;
  if (n === 0) return;
  const y = (k: number) => path[k * 2 + 1]!;
  const level = (a: number, b: number) => Math.abs(y(a) - y(b)) < 1e-6;
  let air = 0;
  for (let i = 1; i < n; i += 1) if (!level(i, i - 1)) air += 1;
  const per = Math.max(2, Math.ceil(air / Math.max(1, budget - 4)));
  let start = 0;
  for (let i = 1; i <= n; i += 1) {
    if (i < n) {
      const flat = level(i - 1, start);
      // Still running along one floor; still in the air (a few steps to a mark); a lone step joins the next.
      if (flat && level(i, start)) continue;
      if (!flat && i - start < per && !level(i, i - 1)) continue;
      if (i - start === 1 && !level(i, start)) continue;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let k = start; k < i; k += 1) {
      const cx = path[k * 2]! + dir * reach;
      const cy = path[k * 2 + 1]! + lift;
      minX = Math.min(minX, cx - w / 2);
      maxX = Math.max(maxX, cx + w / 2);
      minY = Math.min(minY, cy - h / 2);
      maxY = Math.max(maxY, cy + h / 2);
    }
    list.add('zone', (minX + maxX) / 2, (minY + maxY) / 2, maxX - minX, maxY - minY, dir, progress);
    start = i;
  }
}

/**
 * True when a shot fired at `x`, `y` with speed `vx`, `vy` (and no gravity) meets a solid on its
 * first step, as Projectile.update moves it: it bursts there and never runs, so nothing is marked
 * for it. (A ground wave fired low over a solid floor does this; over a platform it runs.)
 */
export function shotStopsAtOnce(x: number, y: number, vx: number, vy: number, radius: number, stage: LandingStage): boolean {
  const nx = x + vx * STEP;
  const ny = y + vy * STEP;
  for (const s of stage.colliders.solids) {
    if (nx - radius < s.maxX && nx + radius > s.minX && ny - radius < s.maxY && ny + radius > s.minY) return true;
  }
  return false;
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
