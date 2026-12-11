/**
 * Follow camera for the battle. It dollies (the field of view never changes)
 * so a standing fighter is about a fifth of the screen when the fight is close,
 * and pulls back to fit spread-out fighters up to a far limit. It frames the
 * living match fighters, the boss, and the few mobs nearest a player, keeps the
 * platform under them in frame, and on touch devices keeps feet clear of the
 * thumbs. It zooms out fast and in slowly. `steady` shows the whole stage and
 * never moves. Shake (rotation plus a short kick) and the ring-out punch-in ride
 * on top of the framed position and leave it untouched.
 */
import * as THREE from 'three';
import { clamp, damp, degToRad, smoothstep } from '../core/math';
import type { PlatformDef, BlastZone, Vec2 } from '../data/types';
import { TraumaShake, type ShakeOffsets } from './fx/shake';
import { DEFAULT_FX_SETTINGS, motionReduced, shakeStrength, type FxSettings } from './fx/viewSettings';

/** Closest dolly: a 1.8 unit fighter is about 22% of the screen height. */
export const CAM_NEAR = 10.5;
/** Farthest dolly in a dynamic fight: the same fighter stays about 10% tall. */
export const CAM_FAR = 24;
/** The steady camera may pull back this far to show a whole stage. */
export const CAM_STEADY_FAR = 32;

/** Left and right padding, as a share of the view width on each side. */
const PAD_X = 0.12;
/**
 * Lowest feet may sit no lower than this share of the view height: clear of
 * the fighter cards and key hints along the bottom, and on touch clear of the
 * thumbs and their buttons.
 */
const FEET_MIN_DESK = 0.19;
const FEET_MIN_TOUCH = 0.24;
/** Highest head may sit no higher than this share of the view height. */
const HEAD_MAX = 0.84;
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
export const BELOW_FLOOR_MAX = 0.3;
/** A knock-out's burst is drawn at least this share of the view in from its sides. */
const SAFE_SIDE = 0.04;
/** A fighter under the floor line is framed as if no more than this far under it (world units). */
export const FALL_FRAME = 1.2;
/** A ledge this close to the action is pulled into frame so the drop reads. */
const LEDGE_REACH = 4;
/** How far past a thumb's corner (share of the view) the camera sets the fighter it moves out from under it. */
const THUMB_PAD = 0.02;
/** How much further back (a share of its distance) the camera may stand to clear the player from under a thumb, and in how many steps. */
const THUMB_BACK = 0.3;
const THUMB_BACK_STEPS = 6;
/** Mobs farther than this from every player are left to the edges of the screen. */
const MOB_REACH = 10;
const MAX_MOB_SUBJECTS = 3;

/** Smoothing rates (per second): out fast, in slowly, pan quickly when someone nears an edge. */
const RATE_OUT = 6;
const RATE_IN = 1.4;
const RATE_PAN = 5;
const RATE_PAN_EDGE = 14;
/** A subject this close to an edge (share of the view) makes the camera hurry. */
const EDGE_ZONE = 0.1;
/** Margin a living fighter is always kept inside (share of the view). */
const HARD_MARGIN = 0.02;

/** Ring-out punch-in: zoom factor, how fast it lands and how long it eases back (seconds). */
const PUNCH_ZOOM = 1.18;
const PUNCH_IN_TIME = 0.05;
const PUNCH_OUT_TIME = 0.35;
/** Share of the way the view centre leans toward the impact at full punch. */
const PUNCH_LEAN = 0.35;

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
  /** Highest head. */
  topY: number;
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
 * lines so nothing past them shows.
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
): FrameTarget {
  const k = 2 * Math.tan(degToRad(fovDeg) / 2);
  const feetMin = touch ? FEET_MIN_TOUCH : FEET_MIN_DESK;
  const floorFront = box.floorY === null ? null : box.floorY - FLOOR_FACE;

  let h = near * k;
  h = Math.max(h, (box.maxX - box.minX) / (1 - 2 * PAD_X) / aspect);
  h = Math.max(h, (box.topY - box.feetY) / (headMax - feetMin));
  if (floorFront !== null) h = Math.max(h, (box.topY - floorFront) / (headMax - FLOOR_MIN));
  const dist = clamp(h / k, near, far);
  h = dist * k;
  const w = h * aspect;

  // Highest bottom edge that still shows the feet (and the floor's front);
  // lowest that still shows the top head.
  const feetBottom = box.feetY - feetMin * h;
  let bottom = floorFront === null ? feetBottom : Math.min(feetBottom, floorFront - FLOOR_MIN * h);
  const headBottom = box.topY - headMax * h;
  if (bottom < headBottom) {
    // Too tall to fit even at the far limit: give up the floor first, then split the difference.
    bottom = feetBottom >= headBottom ? feetBottom : (feetBottom + headBottom) / 2;
  }
  if (blast) bottom = Math.max(bottom, blast.bottom);

  let x = (box.minX + box.maxX) / 2;
  if (blast) {
    const lo = blast.left + w / 2;
    const hi = blast.right - w / 2;
    x = lo <= hi ? clamp(x, lo, hi) : (blast.left + blast.right) / 2;
  }
  return { x, y: bottom + h / 2, dist };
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
  private readonly shake: TraumaShake;
  private readonly offsets: ShakeOffsets = { roll: 0, pitch: 0, yaw: 0, x: 0, y: 0 };

  private stage: CameraStage | null = null;
  /** The top of the stage's lowest platform, or null with no stage. */
  private floorLine: number | null = null;
  private readonly box: FrameBox = { minX: 0, maxX: 0, feetY: 0, topY: 0, floorY: null };
  private target: FrameTarget = { x: 0, y: 4, dist: CAM_FAR };
  private hasTarget = false;
  private snapNext = true;
  private launchView = false;
  private launchFlight = false;

  // Smoothed framed position (shake and punch-in are layered on afterwards).
  private baseX: number;
  private baseY: number;
  private baseZ: number;

  // Living fighters and the boss, kept in frame no matter what.
  private readonly keep: CameraSubject[] = [];
  private readonly mobPick: (CameraSubject | null)[] = [null, null, null];
  private readonly mobPickD: number[] = [0, 0, 0];

  private punchX = 0;
  private punchY = 0;
  private punchAge = Number.POSITIVE_INFINITY;
  private punchHold = 0;
  private punchFactor = 0;

  private readonly view: ViewRect = { left: 0, right: 0, bottom: 0, top: 0 };

  constructor(camera: THREE.PerspectiveCamera, options: CameraRigOptions = {}) {
    this.camera = camera;
    this.settings = options.settings ?? (() => DEFAULT_FX_SETTINGS);
    this.touch = options.touch === true;
    this.coachHeadroom = options.lesson === true;
    this.thumbs = this.touch ? options.thumbs ?? null : null;
    this.localIndex = options.localIndex ?? 0;
    this.shake = new TraumaShake(options.seed ?? 0x5eed);
    camera.rotation.set(0, 0, 0);
    this.baseX = camera.position.x;
    this.baseY = camera.position.y;
    this.baseZ = camera.position.z;
  }

  dispose(): void {
    this.keep.length = 0;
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
    this.shake.reset();
    this.punchAge = Number.POSITIVE_INFINITY;
    this.punchFactor = 0;
  }

  /** Add shake trauma (0 to 1 total). */
  addTrauma(amount: number): void {
    this.shake.add(amount);
  }

  /** A short shove of the view along a hit's direction. */
  kick(dirX: number, dirY: number, strength: number): void {
    this.shake.kick(dirX, dirY, strength);
  }

  /** Current trauma, 0 to 1. */
  get trauma(): number {
    return this.shake.trauma;
  }

  /**
   * Lean in toward a ring-out impact for `seconds`, then ease back. Skipped
   * under reduced motion and on the steady camera; never pushes a living
   * fighter out of frame.
   */
  punchIn(x: number, y: number, seconds: number): void {
    const settings = this.settings();
    if (settings.camera === 'steady' || motionReduced(settings)) return;
    this.punchX = x;
    this.punchY = y;
    this.punchHold = Math.max(PUNCH_IN_TIME, seconds);
    this.punchAge = 0;
  }

  /** Distance from the camera to the fight plane (z = 0) this frame. */
  get distance(): number {
    return this.camera.position.z;
  }

  /** The visible rectangle of the fight plane (z = 0) this frame, ignoring shake rotation. */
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
    let sy = clamp((y - v.bottom) / h, this.touch ? FEET_MIN_TOUCH : FEET_MIN_DESK, HEAD_MAX);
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
   * Choose what to frame: every living match fighter, the boss, and up to
   * three living mobs nearest a player (and near enough to matter).
   */
  follow(
    players: readonly CameraSubject[],
    boss: CameraSubject | null,
    mobs: readonly CameraSubject[],
  ): void {
    const keep = this.keep;
    keep.length = 0;
    for (let i = 0; i < players.length; i += 1) if (players[i]!.alive) keep.push(players[i]!);
    if (boss?.alive) keep.push(boss);

    const pick = this.mobPick;
    const pickD = this.mobPickD;
    pick[0] = pick[1] = pick[2] = null;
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
        if (d > MOB_REACH * MOB_REACH) continue;
        for (let s = 0; s < MAX_MOB_SUBJECTS; s += 1) {
          if (pick[s] === null || d < pickD[s]!) {
            for (let t = MAX_MOB_SUBJECTS - 1; t > s; t -= 1) {
              pick[t] = pick[t - 1]!;
              pickD[t] = pickD[t - 1]!;
            }
            pick[s] = mob;
            pickD[s] = d;
            break;
          }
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
    for (let s = 0; s < MAX_MOB_SUBJECTS; s += 1) if (pick[s]) addSubject(box, pick[s]!, this.floorLine);
    if (!Number.isFinite(box.minX)) return; // nobody to frame: hold the last view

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
    this.target = frameTarget(
      box,
      this.camera.fov,
      this.camera.aspect || 1,
      this.touch,
      stage?.blast ?? null,
      CAM_NEAR,
      CAM_FAR,
      this.coachHeadroom ? LESSON_HEAD_MAX : HEAD_MAX,
    );
    if (this.coachHeadroom && this.touch) this.target.x += .85;
    this.clearThumbs(players[this.localIndex]);
    this.hasTarget = true;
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

  /** Advance smoothing, shake and punch-in by dt seconds and place the camera. */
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
      this.shake.reset();
      this.punchAge = Number.POSITIVE_INFINITY;
      this.punchFactor = 0;
      this.place(t.x, t.y, t.dist, 0, 0, 0, 0, 0);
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
        this.baseZ = damp(this.baseZ, target.dist, zRate, dt);
        const panRate = this.nearEdge(fov, aspect) ? RATE_PAN_EDGE : this.launchView ? (this.launchFlight ? 15 : 10) : RATE_PAN;
        this.baseX = damp(this.baseX, target.x, panRate, dt);
        this.baseY = damp(this.baseY, target.y, panRate, dt);
        this.keepInFrame(fov, aspect);
      }
      // Never more than a little below the floor line, so the pan back up starts from there.
      if (this.floorLine !== null && !this.launchView) this.baseY = Math.max(this.baseY, lowestCentre(this.floorLine, viewHeight(this.baseZ, fov)));
    }

    // Ring-out punch-in, backed off until every living fighter still fits.
    let punch = 0;
    if (this.punchAge < this.punchHold + PUNCH_OUT_TIME) {
      this.punchAge += dt;
      const age = this.punchAge;
      if (age < PUNCH_IN_TIME) punch = 1 - (1 - age / PUNCH_IN_TIME) ** 2;
      else if (age < this.punchHold) punch = 1;
      else punch = 1 - smoothstep((age - this.punchHold) / PUNCH_OUT_TIME);
    }
    if (motionReduced(settings) || (this.launchView && settings.camera === 'steady')) punch = 0;
    this.punchFactor = punch;
    let px = this.baseX;
    let py = this.baseY;
    let pz = this.baseZ;
    for (let f = punch; f > 0.001; f -= 0.25) {
      const z = this.baseZ / (1 + (PUNCH_ZOOM - 1) * f);
      const x = this.baseX + (this.punchX - this.baseX) * PUNCH_LEAN * f;
      const y = this.baseY + (this.punchY - this.baseY) * PUNCH_LEAN * f;
      if (this.fits(x, y, z, fov, aspect)) {
        px = x;
        py = y;
        pz = z;
        break;
      }
    }

    // The punch-in leans toward a knock-out, which may be under the stage: still no lower than the floor allows.
    if (this.floorLine !== null && !this.launchView) py = Math.max(py, lowestCentre(this.floorLine, viewHeight(pz, fov)));

    const o = this.shake.update(dt,
      this.launchView && (settings.camera === 'steady' || motionReduced(settings)) ? 0 : shakeStrength(settings),
      this.offsets);
    this.place(px, py, pz, o.x, o.y, o.roll, o.pitch, o.yaw);
  }

  /** Last applied punch-in amount, 0 to 1. */
  get punch(): number {
    return this.punchFactor;
  }

  private place(x: number, y: number, z: number, kx: number, ky: number, roll: number, pitch: number, yaw: number): void {
    this.camera.position.set(x + kx, y + ky, z);
    this.camera.rotation.set(pitch, yaw, roll);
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

  /** Shift (and if needed pull back) so no living fighter is cut off. */
  private keepInFrame(fov: number, aspect: number): void {
    const keep = this.keep;
    if (keep.length === 0) return;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < keep.length; i += 1) {
      const b = keep[i]!.body;
      minX = Math.min(minX, b.pos.x - b.halfW);
      maxX = Math.max(maxX, b.pos.x + b.halfW);
      const feet = framedFeet(b.pos.y, this.launchView ? null : this.floorLine);
      minY = Math.min(minY, feet);
      maxY = Math.max(maxY, feet + b.height);
    }
    const k = 2 * Math.tan(degToRad(fov) / 2);
    const scale = 1 - 2 * HARD_MARGIN;
    const headMax = this.launchFlight ? LAUNCH_HEAD_MAX : this.coachHeadroom ? LESSON_HEAD_MAX : 1 - HARD_MARGIN;
    const coachScale = this.launchFlight || this.coachHeadroom ? headMax - HARD_MARGIN : scale;
    const needH = Math.max((maxY - minY) / coachScale, (maxX - minX) / scale / aspect);
    if (needH > this.baseZ * k) this.baseZ = Math.min(this.launchView ? (this.launchFlight ? LAUNCH_FAR : this.touch ? 9.4 : 11.5) : CAM_FAR, needH / k);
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
      if (maxY > this.baseY + h - topMargin) this.baseY = maxY - h + topMargin;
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
