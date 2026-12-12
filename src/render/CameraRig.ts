/**
 * Follow camera for the battle. It dollies (the field of view never changes)
 * so a standing fighter is about 18% of the screen when the fight is close (a
 * fifth on a phone), and pulls back only as far as it must to fit spread-out
 * fighters. A measured status strip can require extra height for a high boss
 * or a launch, still within the dynamic camera's distance limit.
 * It frames the living match fighters, the boss, and the mobs nearest a player
 * (always the two nearest the player holding this screen, as the live game
 * did), keeps the platform under them in frame, and never lets a standing
 * fighter's feet down among the fighter cards (on touch devices, the thumbs):
 * what does not fit leaves by the top. It zooms out and back in at the same
 * rate and never changes the view in one frame. `steady` shows the whole
 * stage and never moves. Shake (the sim's jolts, `fx/shake.ts`) rides on top
 * of the framed position and leaves it untouched.
 */
import * as THREE from 'three';
import { clamp, damp, degToRad } from '../core/math';
import type { PlatformDef, BlastZone, Vec2 } from '../data/types';
import { Jolt, type ShakeOffset } from './fx/shake';
import { DEFAULT_FX_SETTINGS, motionReduced, shakeStrength, type FxSettings } from './fx/viewSettings';

/** Closest dolly: a 1.8 unit fighter is about 18% of the screen height. */
export const CAM_NEAR = 13.2;
/** Closest dolly on a phone: the same fighter is about 20% of its shorter screen. */
export const CAM_NEAR_TOUCH = 11.7;
/** Farthest dolly in a dynamic fight: the same fighter stays about 8% tall. */
export const CAM_FAR = 30;
/** The steady camera may pull back this far to show a whole stage. */
export const CAM_STEADY_FAR = 32;

/** Left and right padding, as a share of the view width on each side. */
const PAD_X = 0.09;
/**
 * Lowest feet sit this share of the view height up the screen: clear of the
 * fighter cards and key hints along the bottom, and on touch clear of the
 * thumbs and their buttons. The highest share at which a double jump from the
 * main floor, and a fighter on the top platform, stay in frame on every stage.
 */
export const FEET_DESK = 0.34;
export const FEET_TOUCH = 0.34;
/**
 * The lowest a standing fighter's feet ever sit: on a desk clear of the fighter cards and their tags
 * along the bottom (they reach 16% of the height at 1920x1080), on a phone clear of the thumbs.
 */
export const FEET_LOW_DESK = 0.21;
export const FEET_LOW_TOUCH = 0.24;
/** Highest head may sit no higher than this share of the view height. */
const HEAD_MAX = 0.84;
/**
 * Fighters too tall together for the nearest view (a boss on a high platform, a fighter dropping
 * back in from the sky) may run their heads up to here before the feet come down or the camera
 * stands back: on a desk just under the boss's bar, on a phone under the cards along the top.
 */
const HEAD_TALL_DESK = 0.92;
const HEAD_TALL_TOUCH = HEAD_MAX;
const LESSON_HEAD_MAX = 0.70;
const LAUNCH_HEAD_MAX = 0.59;
const LAUNCH_FAR = 22;
/** The front of the platform under the action stays above this share of the view height. */
const FLOOR_MIN = 0.02;
/** How far below a platform top its front face reads (world units). */
const FLOOR_FACE = 0.7;
/**
 * The view never shows more than this share of its height below the stage's floor line (the top of
 * its lowest platform): a fighter falling to a knock-out leaves by the bottom edge, and the stage's
 * underside never fills the screen.
 */
export const BELOW_FLOOR_MAX = 0.34;
/** A knock-out's burst is drawn at least this share of the view in from its sides. */
const SAFE_SIDE = 0.04;
/** A fighter under the floor line is framed as if no more than this far under it (world units). */
export const FALL_FRAME = 1.2;
/** A ledge this close to the action is pulled into frame so the drop reads. */
const LEDGE_REACH = 1.5;
/** How far past a thumb's corner (share of the view) the camera sets the fighter it moves out from under it. */
const THUMB_PAD = 0.02;
/** How much further back (a share of its distance) the camera may stand to clear the player from under a thumb, and in how many steps. */
const THUMB_BACK = 0.3;
const THUMB_BACK_STEPS = 6;
/** Mobs farther than this from every player are left to the edges of the screen, but for the two nearest the local player. */
const MOB_REACH = 10;
const MAX_MOB_SUBJECTS = 3;
const NEAREST_MOBS = 2;
/**
 * The live game's camera: it framed the feet of the same subjects with this margin (world units) all
 * round, between these distances. The usual limit before making room for the HUD.
 */
const LIVE_MARGIN = 4;
const LIVE_NEAR = 16;
const LIVE_FAR = 30;

/** Smoothing rates (per second): out and back in alike, pan quickly when someone nears an edge. */
const RATE_OUT = 6;
const RATE_IN = 6;
const RATE_PAN = 5;
const RATE_PAN_EDGE = 14;
/**
 * The most the smoothing moves the view in a sixtieth of a second, as a share of its height (and the
 * most it changes the distance, as a share of it): a new framing far off is eased to, never jumped to.
 */
const MAX_VIEW_STEP = 0.025;
/** A subject this close to an edge (share of the view) makes the camera hurry. */
const EDGE_ZONE = 0.1;
/**
 * Where the live game's camera rested (world units from the fight plane). Nearer than this, a jolt
 * shrinks with the distance, so it moves the screen as far as it did there; farther, it is its full size.
 */
export const SHAKE_REST_DIST = 16;
/** Margin a living fighter is always kept inside (share of the view). */
const HARD_MARGIN = 0.02;

export interface CameraSubject {
  readonly alive: boolean;
  readonly body: { readonly pos: Vec2; readonly height: number; readonly halfW: number };
}

export interface CameraStage {
  readonly platforms: readonly PlatformDef[];
  readonly blast: BlastZone;
}

export interface CameraRigOptions {
  /** Live settings (camera mode, shake strength, reduced motion). */
  settings?: () => FxSettings;
  /** Touch devices keep feet above the bottom quarter, clear of the controls. */
  touch?: boolean;
  /** Extra room above a jumping fighter when the coach is shown. */
  lesson?: boolean;
  /** Seeds the shake noise; the same seed always shakes the same way. */
  seed?: number;
  /** On a phone, where the thumbs and their controls sit now (null when none are shown). */
  thumbs?: () => ThumbZones | null;
  /** Which of the followed players is the one holding this phone. */
  localIndex?: number;
}

/**
 * The two corners of the view a phone's controls cover, as shares of the view:
 * x from the left edge, `top` up from the bottom edge.
 */
export interface ThumbZones {
  /** The stick: the left corner up to `right` across and `top` up. */
  left: { right: number; top: number };
  /** The buttons: the right corner from `left` across and up to `top`. */
  right: { left: number; top: number };
}

/** The world box the camera must show this frame. */
export interface FrameBox {
  minX: number;
  maxX: number;
  /** Lowest feet. */
  feetY: number;
  /** Highest head of the fighters and the boss. */
  topY: number;
  /** Highest head of the mobs framed with them, when higher: they get room only by the camera standing back. */
  reachY?: number;
  /** Top of the platform under the action, or null over a pit. */
  floorY: number | null;
}

export interface FrameTarget {
  x: number;
  y: number;
  dist: number;
}

export interface ViewRect {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** View height at `dist` for a vertical field of view of `fovDeg`. */
export function viewHeight(dist: number, fovDeg: number): number {
  return 2 * dist * Math.tan(degToRad(fovDeg) / 2);
}

/**
 * Where the camera should sit to show `box`: the nearest dolly that fits it
 * with padding, the floor kept in frame, then clamped to the stage's blast
 * lines so nothing past them shows. A box too tall runs its top up to
 * `headTall`, then brings the feet down, never below the cards (or thumbs),
 * then stands back; what still does not fit at `far` leaves by the top.
 */
export function frameTarget(
  box: FrameBox,
  fovDeg: number,
  aspect: number,
  touch: boolean,
  blast: BlastZone | null,
  near = CAM_NEAR,
  far = CAM_FAR,
  headMax = HEAD_MAX,
  headTall = headMax,
): FrameTarget {
  const k = 2 * Math.tan(degToRad(fovDeg) / 2);
  const floorFront = box.floorY === null ? null : box.floorY - FLOOR_FACE;
  const feetHigh = touch ? FEET_TOUCH : FEET_DESK;
  const feetLow = Math.min(feetHigh, touch ? FEET_LOW_TOUCH : FEET_LOW_DESK);
  const span = box.topY - box.feetY;
  const reach = Math.max(span, (box.reachY ?? box.topY) - box.feetY);

  let h = near * k;
  h = Math.max(h, (box.maxX - box.minX) / (1 - 2 * PAD_X) / aspect);
  let fit = shares(span, h, feetHigh, feetLow, headMax, headTall);
  h = Math.max(h, span / (fit.head - fit.feet));
  // Mobs higher still only make the camera stand back: they never bring the feet down.
  h = Math.max(h, reach / (fit.head - fit.feet));
  if (floorFront !== null) h = Math.max(h, (box.topY - floorFront) / (fit.head - FLOOR_MIN));
  const dist = clamp(h / k, near, Math.max(near, far));
  h = dist * k;
  fit = shares(span, h, feetHigh, feetLow, headMax, headTall);
  const w = h * aspect;

  // Highest bottom edge that still shows the feet (and the floor's front);
  // lowest that still shows the top head.
  const feetBottom = box.feetY - fit.feet * h;
  let bottom = floorFront === null ? feetBottom : Math.min(feetBottom, floorFront - FLOOR_MIN * h);
  const headBottom = box.topY - fit.head * h;
  // Too tall to show the floor's front too: give that up first, and then the top, never the feet.
  if (bottom < headBottom) bottom = Math.min(feetBottom, headBottom);
  if (blast) bottom = Math.max(bottom, blast.bottom);

  let x = (box.minX + box.maxX) / 2;
  if (blast) {
    const lo = blast.left + w / 2;
    const hi = blast.right - w / 2;
    x = lo <= hi ? clamp(x, lo, hi) : (blast.left + blast.right) / 2;
  }
  return { x, y: bottom + h / 2, dist };
}

/**
 * Where the feet and the top head of a box `span` tall sit in a view `h` tall: the feet at `feetHigh`
 * and the head under `headMax` when it fits; else the head runs up to `headTall`, then the feet come
 * down to `feetLow`.
 */
function shares(span: number, h: number, feetHigh: number, feetLow: number, headMax: number, headTall: number): { feet: number; head: number } {
  const head = clamp(feetHigh + span / h, headMax, Math.max(headMax, headTall));
  return { feet: clamp(head - span / h, feetLow, feetHigh), head };
}

/** How far back the live game's camera stood for subjects whose feet span `spreadX` by `spreadY`. */
export function liveDistance(spreadX: number, spreadY: number, fovDeg: number, aspect: number): number {
  const tanV = Math.tan(degToRad(fovDeg) / 2);
  const needY = (spreadY / 2 + LIVE_MARGIN) / tanV;
  const needX = (spreadX / 2 + LIVE_MARGIN) / (tanV * aspect);
  return clamp(Math.max(needX, needY), LIVE_NEAR, LIVE_FAR);
}

/** The steady view: every platform with room above for jumps, as close as that allows. */
export function steadyTarget(stage: CameraStage, fovDeg: number, aspect: number, touch: boolean): FrameTarget {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let lowTop = Number.POSITIVE_INFINITY;
  let highTop = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < stage.platforms.length; i += 1) {
    const p = stage.platforms[i]!;
    minX = Math.min(minX, p.x - p.w / 2);
    maxX = Math.max(maxX, p.x + p.w / 2);
    lowTop = Math.min(lowTop, p.y);
    highTop = Math.max(highTop, p.y);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 4, dist: CAM_FAR };
  const box: FrameBox = { minX: minX - 1, maxX: maxX + 1, feetY: lowTop, topY: highTop + 3.4, floorY: lowTop };
  return frameTarget(box, fovDeg, aspect, touch, stage.blast, CAM_NEAR, CAM_STEADY_FAR);
}

export class CameraRig {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly settings: () => FxSettings;
  private readonly touch: boolean;
  private readonly coachHeadroom: boolean;
  private readonly thumbs: (() => ThumbZones | null) | null;
  private readonly localIndex: number;
  private readonly jolt: Jolt;
  private readonly offset: ShakeOffset = { x: 0, y: 0 };

  private stage: CameraStage | null = null;
  /** The top of the stage's lowest platform, or null with no stage. */
  private floorLine: number | null = null;
  private readonly box: FrameBox = { minX: 0, maxX: 0, feetY: 0, topY: 0, floorY: null };
  private target: FrameTarget = { x: 0, y: 4, dist: CAM_FAR };
  private hasTarget = false;
  private snapNext = true;
  private launchView = false;
  private launchFlight = false;

  // Smoothed framed position (shake is layered on afterwards).
  private baseX: number;
  private baseY: number;
  private baseZ: number;

  // Living fighters and the boss, kept in frame no matter what once they are in it.
  private readonly keep: CameraSubject[] = [];
  /** Which of them the last frame showed whole: only those are held in. */
  private readonly shown = new Set<CameraSubject>();
  private readonly mobPick: (CameraSubject | null)[] = [null, null, null];
  private readonly mobPickD: number[] = [0, 0, 0];
  private readonly nearLocal: (CameraSubject | null)[] = [null, null];
  private readonly nearLocalD: number[] = [0, 0];
  /** The farthest the live game's camera would stand for this frame's subjects. */
  private liveFar = CAM_FAR;

  private readonly view: ViewRect = { left: 0, right: 0, bottom: 0, top: 0 };

  constructor(camera: THREE.PerspectiveCamera, options: CameraRigOptions = {}) {
    this.camera = camera;
    this.settings = options.settings ?? (() => DEFAULT_FX_SETTINGS);
    this.touch = options.touch === true;
    this.coachHeadroom = options.lesson === true;
    this.thumbs = this.touch ? options.thumbs ?? null : null;
    this.localIndex = options.localIndex ?? 0;
    this.jolt = new Jolt(options.seed ?? 0x5eed);
    camera.rotation.set(0, 0, 0);
    this.baseX = camera.position.x;
    this.baseY = camera.position.y;
    this.baseZ = camera.position.z;
  }

  dispose(): void {
    this.keep.length = 0;
    this.shown.clear();
    this.stage = null;
  }

  /** The stage whose platforms and blast lines bound the view. */
  setStage(stage: CameraStage): void {
    this.stage = stage;
    this.floorLine = floorLine(stage);
  }

  /** Jump straight to the next framing (fight start, a new round). */
  reset(): void {
    this.snapNext = true;
    this.jolt.reset();
  }

  /** Jolt the view by `amount` world units (the sim's `screenShake`); the strongest live jolt wins. */
  shake(amount: number): void {
    this.jolt.add(amount);
  }

  /** The live jolt's size, in world units. */
  get shaking(): number {
    return this.jolt.amount;
  }

  /** Distance from the camera to the fight plane (z = 0) this frame. */
  get distance(): number {
    return this.camera.position.z;
  }

  /** The visible rectangle of the fight plane (z = 0) this frame, without the shake. */
  viewRect(): ViewRect {
    return this.view;
  }

  /**
   * The nearest point to (x, y) on the fight plane that is on screen and clear of the HUD: above the
   * fighter cards (and on a phone the thumbs) along the bottom, under the bars along the top, and on
   * a phone out of the stick's and the buttons' corners. Where a knock-out's burst is drawn.
   */
  safePoint(x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
    const v = this.view;
    const w = v.right - v.left;
    const h = v.top - v.bottom;
    if (!(w > 0 && h > 0)) {
      out.x = x;
      out.y = y;
      return out;
    }
    let sx = clamp((x - v.left) / w, SAFE_SIDE, 1 - SAFE_SIDE);
    let sy = clamp((y - v.bottom) / h, this.touch ? FEET_LOW_TOUCH : FEET_LOW_DESK, HEAD_MAX);
    const zones = this.thumbs?.();
    if (zones) {
      // Out of a corner the short way: up over it, or sideways into the middle.
      if (sx > zones.right.left - THUMB_PAD && sy < zones.right.top + THUMB_PAD) {
        if (zones.right.top + THUMB_PAD - sy <= sx - (zones.right.left - THUMB_PAD)) sy = zones.right.top + THUMB_PAD;
        else sx = zones.right.left - THUMB_PAD;
      }
      if (sx < zones.left.right + THUMB_PAD && sy < zones.left.top + THUMB_PAD) {
        if (zones.left.top + THUMB_PAD - sy <= zones.left.right + THUMB_PAD - sx) sy = zones.left.top + THUMB_PAD;
        else sx = zones.left.right + THUMB_PAD;
      }
    }
    out.x = v.left + sx * w;
    out.y = v.bottom + sy * h;
    return out;
  }

  /**
   * Choose what to frame: every living match fighter, the boss, up to three
   * living mobs nearest a player (and near enough to matter), and always the
   * two living mobs nearest the local player, as the live game did. A positive
   * statusInset reserves that share of the view at the top for the HUD.
   */
  follow(
    players: readonly CameraSubject[],
    boss: CameraSubject | null,
    mobs: readonly CameraSubject[],
    statusInset = 0,
  ): void {
    const keep = this.keep;
    keep.length = 0;
    for (let i = 0; i < players.length; i += 1) if (players[i]!.alive) keep.push(players[i]!);
    if (boss?.alive) keep.push(boss);

    const pick = this.mobPick;
    const pickD = this.mobPickD;
    const near = this.nearLocal;
    const nearD = this.nearLocalD;
    pick[0] = pick[1] = pick[2] = null;
    near[0] = near[1] = null;
    const local = players[this.localIndex] ?? players[0];
    if (keep.length > 0) {
      for (let m = 0; m < mobs.length; m += 1) {
        const mob = mobs[m]!;
        if (!mob.alive) continue;
        let d = Number.POSITIVE_INFINITY;
        for (let p = 0; p < players.length; p += 1) {
          const player = players[p]!;
          if (!player.alive) continue;
          const dx = mob.body.pos.x - player.body.pos.x;
          const dy = mob.body.pos.y - player.body.pos.y;
          d = Math.min(d, dx * dx + dy * dy);
        }
        if (d <= MOB_REACH * MOB_REACH) insertNearest(pick, pickD, MAX_MOB_SUBJECTS, mob, d);
        if (local?.alive) {
          const dx = mob.body.pos.x - local.body.pos.x;
          const dy = mob.body.pos.y - local.body.pos.y;
          insertNearest(near, nearD, NEAREST_MOBS, mob, dx * dx + dy * dy);
        }
      }
    }

    const box = this.box;
    box.minX = Number.POSITIVE_INFINITY;
    box.maxX = Number.NEGATIVE_INFINITY;
    box.feetY = Number.POSITIVE_INFINITY;
    box.topY = Number.NEGATIVE_INFINITY;
    let sumX = 0;
    for (let i = 0; i < keep.length; i += 1) {
      addSubject(box, keep[i]!, this.floorLine);
      sumX += keep[i]!.body.pos.x;
    }
    if (!Number.isFinite(box.minX)) return; // nobody to frame: hold the last view
    const keptTop = box.topY;
    const keptFeet = box.feetY;
    for (let s = 0; s < MAX_MOB_SUBJECTS; s += 1) if (pick[s]) addSubject(box, pick[s]!, this.floorLine);
    for (let s = 0; s < NEAREST_MOBS; s += 1) if (near[s]) addSubject(box, near[s]!, this.floorLine);
    // Mobs widen the view and reach for room above, but the top the feet may come down for is the fighters' and the boss's.
    box.reachY = box.topY;
    box.topY = keptTop;
    this.liveFar = this.liveReach(keep, near);

    box.floorY = null;
    const stage = this.stage;
    if (stage && keep.length > 0) {
      const cx = sumX / keep.length;
      const floor = floorUnder(stage.platforms, cx, box.feetY);
      if (floor) {
        box.floorY = floor.y;
        const left = floor.x - floor.w / 2;
        const right = floor.x + floor.w / 2;
        if (box.minX - left < LEDGE_REACH) box.minX = Math.min(box.minX, left - 0.6);
        if (right - box.maxX < LEDGE_REACH) box.maxX = Math.max(box.maxX, right + 0.6);
      }
    }
    const lesson = this.coachHeadroom;
    // Keep a little room for hats and the shake below the actual status strip.
    // Only the vertical span of living fighters and the boss can earn extra
    // distance here. A distant mob must not pull the camera farther back.
    const head = lesson ? LESSON_HEAD_MAX : this.touch ? HEAD_TALL_TOUCH : HEAD_TALL_DESK;
    const headTall = statusInset > 0 ? Math.min(head, 1 - Math.min(statusInset, 0.35) - 0.04) : head;
    const feet = this.touch ? FEET_LOW_TOUCH : FEET_LOW_DESK;
    const needed = statusInset > 0 ? (keptTop - keptFeet) / (headTall - feet) / viewHeight(1, this.camera.fov) : 0;
    this.target = frameTarget(
      box,
      this.camera.fov,
      this.camera.aspect || 1,
      this.touch,
      stage?.blast ?? null,
      this.touch ? CAM_NEAR_TOUCH : CAM_NEAR,
      Math.min(CAM_FAR, Math.max(this.liveFar, needed)),
      Math.min(HEAD_MAX, headTall),
      headTall,
    );
    if (this.coachHeadroom && this.touch) this.target.x += .85;
    this.clearThumbs(players[this.localIndex]);
    this.hasTarget = true;
  }

  /** How far back the live game's camera stood for the same fight: the feet of the fighters, the boss and the two mobs nearest the local player. */
  private liveReach(keep: readonly CameraSubject[], near: readonly (CameraSubject | null)[]): number {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    const add = (s: CameraSubject): void => {
      minX = Math.min(minX, s.body.pos.x);
      maxX = Math.max(maxX, s.body.pos.x);
      minY = Math.min(minY, s.body.pos.y);
      maxY = Math.max(maxY, s.body.pos.y);
    };
    for (let i = 0; i < keep.length; i += 1) add(keep[i]!);
    for (let i = 0; i < near.length; i += 1) if (near[i]) add(near[i]!);
    return liveDistance(maxX - minX, maxY - minY, this.camera.fov, this.camera.aspect || 1);
  }

  /**
   * On a phone, slide the framing sideways so the player's own fighter is not
   * under the stick or the buttons, when that keeps everyone in view and the
   * stage's blast lines allow it (the view may run past a blast line only by
   * the strip of the screen the controls on that side cover). When sliding alone cannot keep everyone in
   * view, the camera also stands back a little (up to `THUMB_BACK` more), as
   * little as clears the fighter. Nothing changes in the steady view.
   */
  private clearThumbs(local: CameraSubject | undefined): void {
    if (!this.thumbs || !local?.alive) return;
    const zones = this.thumbs();
    if (!zones) return;
    const t = this.target;
    const aspect = this.camera.aspect || 1;
    const fov = this.camera.fov;
    const blast = this.stage?.blast;
    const b = local.body;
    let fallback: number | null = null;
    for (let k = 0; k <= THUMB_BACK_STEPS; k += 1) {
      const dist = Math.min(CAM_FAR, t.dist * (1 + (THUMB_BACK * k) / THUMB_BACK_STEPS));
      const h = viewHeight(dist, fov);
      const w = h * aspect;
      const left = 0.5 + (b.pos.x - b.halfW - t.x) / w;
      const right = 0.5 + (b.pos.x + b.halfW - t.x) / w;
      const feet = 0.5 + (b.pos.y - t.y) / h;
      let shift = 0;
      if (right > zones.right.left && feet < zones.right.top) shift = (right - zones.right.left + THUMB_PAD) * w;
      else if (left < zones.left.right && feet < zones.left.top) shift = -(zones.left.right - left + THUMB_PAD) * w;
      if (shift === 0) {
        // Already clear at this distance (standing back alone moved it out).
        if (k > 0 && this.fits(t.x, t.y, dist, fov, aspect)) t.dist = dist;
        return;
      }
      let x = t.x + shift;
      if (blast) {
        // The view may hang past a blast line by the strip the controls stand over on that side, and no
        // more: a fighter spawned by the line (Slime Cavern's four-way) comes out from under the stick.
        const lo = blast.left + w / 2 - zones.left.right * w;
        const hi = blast.right - w / 2 + (1 - zones.right.left) * w;
        x = lo <= hi ? clamp(x, lo, hi) : t.x;
      }
      if (x === t.x + shift && this.fits(x, t.y, dist, fov, aspect)) {
        t.x = x;
        t.dist = dist;
        return;
      }
      if (k === 0) fallback = x;
    }
    // Nothing clears it: slide as far as the other fighters still fit, in quarter steps back toward where it was.
    if (fallback === null) return;
    const x = fallback;
    for (let f = 1; f > 0.01; f -= 0.25) {
      const tryX = t.x + (x - t.x) * f;
      if (this.fits(tryX, t.y, t.dist, fov, aspect)) {
        t.x = tryX;
        return;
      }
    }
  }

  /** Frame the pad before a launch, then give the moving bag room ahead. */
  followLaunch(player: CameraSubject, bag: CameraSubject, airborne: boolean, vx: number, vy: number): void {
    this.launchView = true;
    this.launchFlight = airborne;
    const box = this.box;
    const body = bag.body;
    const settings = this.settings();
    const calm = settings.camera === 'steady' || motionReduced(settings);
    this.keep.length = 0;
    this.keep.push(bag);
    box.minX = body.pos.x - body.halfW;
    box.maxX = body.pos.x + body.halfW;
    box.feetY = body.pos.y;
    box.topY = body.pos.y + body.height;
    if (!airborne || (Math.abs(body.pos.x - player.body.pos.x) < 4 && Math.abs(body.pos.y - player.body.pos.y) < 2.7)) {
      this.keep.push(player);
      addSubject(box, player, null);
    }
    if (airborne && !calm) {
      box.minX += Math.min(0, vx * .075);
      box.maxX += Math.max(0, vx * .075);
    }
    box.floorY = this.stage && (!airborne || body.pos.y < 4.8)
      ? floorUnder(this.stage.platforms, body.pos.x, body.pos.y)?.y ?? null : null;
    const speed = Math.abs(vx) + Math.abs(vy) * .24;
    const near = airborne ? 10 + Math.min(7.2, speed * .11) : this.touch ? 8.4 : 9.4;
    const far = airborne ? LAUNCH_FAR : this.touch ? 9.4 : 11.5;
    const headMax = airborne ? LAUNCH_HEAD_MAX : .70;
    this.target = frameTarget(box, this.camera.fov, this.camera.aspect || 1, this.touch, null, near, far, headMax);
    if (this.touch) this.target.x += .47;
    if (airborne && box.floorY === null) {
      this.target.y = body.pos.y + body.height * .55 + viewHeight(this.target.dist, this.camera.fov) * .08;
    }
    this.hasTarget = true;
  }

  /** Advance smoothing and shake by dt seconds and place the camera. */
  update(dt: number): void {
    const settings = this.settings();
    const steady = settings.camera === 'steady' && this.stage !== null && !this.launchView;
    const fov = this.camera.fov;
    const aspect = this.camera.aspect || 1;

    if (steady) {
      const t = steadyTarget(this.stage!, fov, aspect, this.touch);
      this.baseX = t.x;
      this.baseY = t.y;
      this.baseZ = t.dist;
      this.jolt.reset();
      this.place(t.x, t.y, t.dist, 0, 0);
      return;
    }

    if (this.hasTarget) {
      const target = this.target;
      if (this.snapNext) {
        this.baseX = target.x;
        this.baseY = target.y;
        this.baseZ = target.dist;
        this.snapNext = false;
      } else {
        const zRate = target.dist > this.baseZ ? (this.launchView ? 10 : RATE_OUT) : RATE_IN;
        const panRate = this.nearEdge(fov, aspect) ? RATE_PAN_EDGE : this.launchView ? (this.launchFlight ? 15 : 10) : RATE_PAN;
        const most = this.launchView ? Number.POSITIVE_INFINITY : MAX_VIEW_STEP * dt * 60;
        const span = viewHeight(this.baseZ, fov) * most;
        this.baseZ = this.baseZ + clamp(damp(this.baseZ, target.dist, zRate, dt) - this.baseZ, -this.baseZ * most, this.baseZ * most);
        this.baseX = this.baseX + clamp(damp(this.baseX, target.x, panRate, dt) - this.baseX, -span, span);
        this.baseY = this.baseY + clamp(damp(this.baseY, target.y, panRate, dt) - this.baseY, -span, span);
        this.keepInFrame(fov, aspect);
        // However the smoothing moves, a fighter standing on the stage never has its feet down among the cards.
        if (!this.launchView) this.baseY = Math.min(this.baseY, this.feetCeiling(viewHeight(this.baseZ, fov)));
      }
      // Never more than a little below the floor line, so the pan back up starts from there.
      if (this.floorLine !== null && !this.launchView) this.baseY = Math.max(this.baseY, lowestCentre(this.floorLine, viewHeight(this.baseZ, fov)));
    }

    // Reduced motion and the steady camera never shake; the setting scales the rest.
    const calm = motionReduced(settings) || settings.camera === 'steady';
    const near = Math.min(1, this.baseZ / SHAKE_REST_DIST);
    const o = this.jolt.update(dt, calm ? 0 : shakeStrength(settings) * near, this.offset);
    this.place(this.baseX, this.baseY, this.baseZ, o.x, o.y);
    this.noteShown(fov, aspect);
  }

  /** The highest the middle of a view `h` tall may sit with every kept fighter at or over the floor line no lower than the cards (or thumbs). */
  private feetCeiling(h: number): number {
    let low = Number.POSITIVE_INFINITY;
    const floor = this.floorLine;
    for (let i = 0; i < this.keep.length; i += 1) {
      const y = this.keep[i]!.body.pos.y;
      if (floor === null || y >= floor - 0.05) low = Math.min(low, y);
    }
    return low + h / 2 - (this.touch ? FEET_LOW_TOUCH : FEET_LOW_DESK) * h;
  }

  /** Remember which kept subjects this frame shows whole (inside the hard margin): the next frame holds them in. */
  private noteShown(fov: number, aspect: number): void {
    this.shown.clear();
    const h = viewHeight(this.baseZ, fov) / 2;
    const w = h * aspect;
    const mx = 2 * w * HARD_MARGIN;
    const my = 2 * h * HARD_MARGIN;
    for (let i = 0; i < this.keep.length; i += 1) {
      const s = this.keep[i]!;
      const b = s.body;
      const feet = framedFeet(b.pos.y, this.launchView ? null : this.floorLine);
      if (
        b.pos.x - b.halfW >= this.baseX - w + mx - 1e-6 &&
        b.pos.x + b.halfW <= this.baseX + w - mx + 1e-6 &&
        feet >= this.baseY - h + my - 1e-6 &&
        feet + b.height <= this.baseY + h - my + 1e-6
      ) {
        this.shown.add(s);
      }
    }
  }

  private place(x: number, y: number, z: number, kx: number, ky: number): void {
    this.camera.position.set(x + kx, y + ky, z);
    this.camera.rotation.set(0, 0, 0);
    const h = viewHeight(z, this.camera.fov) / 2;
    const w = h * (this.camera.aspect || 1);
    this.view.left = x - w;
    this.view.right = x + w;
    this.view.bottom = y - h;
    this.view.top = y + h;
  }

  /** True when any framed fighter is inside the edge zone of the current view. */
  private nearEdge(fov: number, aspect: number): boolean {
    const h = viewHeight(this.baseZ, fov) / 2;
    const w = h * aspect;
    const mx = 2 * w * EDGE_ZONE;
    const my = 2 * h * EDGE_ZONE;
    for (let i = 0; i < this.keep.length; i += 1) {
      // One not yet in view (a respawn in the sky) is eased in, not hurried to.
      if (!this.shown.has(this.keep[i]!)) continue;
      const b = this.keep[i]!.body;
      const feet = framedFeet(b.pos.y, this.launchView ? null : this.floorLine);
      if (
        b.pos.x - b.halfW < this.baseX - w + mx ||
        b.pos.x + b.halfW > this.baseX + w - mx ||
        feet < this.baseY - h + my ||
        feet + b.height > this.baseY + h - my
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Shift (and if needed pull back) so no fighter the last frame showed whole is cut off. One that comes
   * into the fight out of view (a respawn high in the sky) is brought in by the smoothing instead, so the
   * view never jumps to it. Holding a fighter in respects the target's distance limit and never
   * puts a standing fighter's feet down among the cards: a fighter going higher than that
   * leaves by the top.
   */
  private keepInFrame(fov: number, aspect: number): void {
    const keep = this.keep;
    if (keep.length === 0) return;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < keep.length; i += 1) {
      if (!this.shown.has(keep[i]!)) continue;
      const b = keep[i]!.body;
      const feet = framedFeet(b.pos.y, this.launchView ? null : this.floorLine);
      minX = Math.min(minX, b.pos.x - b.halfW);
      maxX = Math.max(maxX, b.pos.x + b.halfW);
      minY = Math.min(minY, feet);
      maxY = Math.max(maxY, feet + b.height);
    }
    if (!Number.isFinite(minX)) return;
    const k = 2 * Math.tan(degToRad(fov) / 2);
    const scale = 1 - 2 * HARD_MARGIN;
    const headMax = this.launchFlight ? LAUNCH_HEAD_MAX : this.coachHeadroom ? LESSON_HEAD_MAX : 1 - HARD_MARGIN;
    const coachScale = this.launchFlight || this.coachHeadroom ? headMax - HARD_MARGIN : scale;
    const needH = Math.max((maxY - minY) / coachScale, (maxX - minX) / scale / aspect);
    const far = this.launchView ? (this.launchFlight ? LAUNCH_FAR : this.touch ? 9.4 : 11.5) : Math.min(CAM_FAR, Math.max(this.liveFar, this.target.dist));
    if (needH > this.baseZ * k) this.baseZ = Math.max(this.baseZ, Math.min(far, needH / k));
    const h = (this.baseZ * k) / 2;
    const w = h * aspect;
    const mx = 2 * w * HARD_MARGIN;
    const my = 2 * h * HARD_MARGIN;
    if (maxX - minX <= 2 * (w - mx)) {
      if (minX < this.baseX - w + mx) this.baseX = minX + w - mx;
      if (maxX > this.baseX + w - mx) this.baseX = maxX - w + mx;
    }
    const topMargin = this.launchFlight || this.coachHeadroom ? 2 * h * (1 - headMax) : my;
    if (maxY - minY <= (this.launchFlight || this.coachHeadroom ? 2 * h - my - topMargin : 2 * (h - my))) {
      if (minY < this.baseY - h + my) this.baseY = minY + h - my;
      if (maxY > this.baseY + h - topMargin) {
        let y = maxY - h + topMargin;
        // Up only as far as keeps the lowest feet clear of the cards (or thumbs).
        if (!this.launchView) y = Math.min(y, Math.max(this.baseY, this.feetCeiling(2 * h)));
        this.baseY = y;
      }
    }
  }

  private fits(x: number, y: number, z: number, fov: number, aspect: number): boolean {
    const h = viewHeight(z, fov) / 2;
    const w = h * aspect;
    const mx = 2 * w * 0.03;
    const my = 2 * h * 0.03;
    for (let i = 0; i < this.keep.length; i += 1) {
      const b = this.keep[i]!.body;
      const feet = framedFeet(b.pos.y, this.launchView ? null : this.floorLine);
      if (
        b.pos.x - b.halfW < x - w + mx ||
        b.pos.x + b.halfW > x + w - mx ||
        feet < y - h + my ||
        feet + b.height > y + h - my
      ) {
        return false;
      }
    }
    return true;
  }
}

/** Put `s` at distance `d` into the nearest-first list `list` of length `n` (null for an empty place), if it is near enough. */
function insertNearest(list: (CameraSubject | null)[], dists: number[], n: number, s: CameraSubject, d: number): void {
  for (let i = 0; i < n; i += 1) {
    if (list[i] === null || d < dists[i]!) {
      for (let j = n - 1; j > i; j -= 1) {
        list[j] = list[j - 1]!;
        dists[j] = dists[j - 1]!;
      }
      list[i] = s;
      dists[i] = d;
      return;
    }
  }
}

function addSubject(box: FrameBox, s: CameraSubject, floor: number | null): void {
  const b = s.body;
  const feet = framedFeet(b.pos.y, floor);
  box.minX = Math.min(box.minX, b.pos.x - b.halfW);
  box.maxX = Math.max(box.maxX, b.pos.x + b.halfW);
  box.feetY = Math.min(box.feetY, feet);
  box.topY = Math.max(box.topY, feet + b.height);
}

/** Where a fighter's feet are framed: where they are, or no more than `FALL_FRAME` under the floor line. */
export function framedFeet(feet: number, floor: number | null): number {
  return floor === null ? feet : Math.max(feet, floor - FALL_FRAME);
}

/** The top of the stage's lowest platform: its floor line. */
export function floorLine(stage: CameraStage): number | null {
  let low = Number.POSITIVE_INFINITY;
  for (let i = 0; i < stage.platforms.length; i += 1) low = Math.min(low, stage.platforms[i]!.y);
  return Number.isFinite(low) ? low : null;
}

/** The lowest the middle of a view `h` tall may sit: its bottom edge no more than `BELOW_FLOOR_MAX` of it under `floor`. */
export function lowestCentre(floor: number, h: number): number {
  return floor - BELOW_FLOOR_MAX * h + h / 2;
}

/** Highest platform under x at or below the feet; else the nearest one within reach, for recoveries. */
export function floorUnder(platforms: readonly PlatformDef[], x: number, feetY: number): PlatformDef | null {
  let best: PlatformDef | null = null;
  for (let i = 0; i < platforms.length; i += 1) {
    const p = platforms[i]!;
    if (Math.abs(x - p.x) > p.w / 2 + 0.5 || p.y > feetY + 0.3) continue;
    if (!best || p.y > best.y) best = p;
  }
  if (best) return best;
  let gapBest = 6;
  for (let i = 0; i < platforms.length; i += 1) {
    const p = platforms[i]!;
    if (p.y > feetY + 0.3) continue;
    const gap = Math.abs(x - p.x) - p.w / 2;
    if (gap < gapBest) {
      gapBest = gap;
      best = p;
    }
  }
  return best;
}
