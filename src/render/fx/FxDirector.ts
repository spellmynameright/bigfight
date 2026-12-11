/**
 * Everything a fight shows and shakes in answer to its events: hit effects by
 * tier, slash arcs, ring-out bursts at the edge of the screen, landing and
 * skid dust, shot trails and end marks (fed by `MotionFx`), double-jump
 * rings, respawn beams, damage numbers, camera trauma and the
 * ring-out punch-in, and a phone buzz on big hits. Each effect is complete
 * from its one event (events are not replayed during rollback) and animates
 * from its age alone. Built when a fight starts, every mesh already in the
 * scene so it is compiled before the countdown ends; disposed when it ends.
 */
import * as THREE from 'three';
import { DamageNumbers, NUMBER_POP, NUMBER_SCREEN_SHARE } from '../../combat/DamageNumbers';
import { CAM_FOV, LAUNCH_THRESHOLD } from '../../config';
import { clamp, mulberry32 } from '../../core/math';
import { events as globalEvents, type EventBus, type GameEvents, type HitEvent, type KoEvent } from '../../core/events';
import type { Vec2 } from '../../data/types';
import { viewHeight, type CameraRig } from '../CameraRig';
import { fighterFx } from './fighterFx';
import { FlashGate, SOFT_TINT } from './flashGate';
import { advanceFxClock, driveFxClock, fxTime } from './fxClock';
import { FxField, Shape, blankSpec, makeFxMaterial, type FxSpec } from './FxField';
import { DEFAULT_FX_SETTINGS, setFxSettingsSource, type FxSettings } from './viewSettings';

/** Shake trauma and kick strength by hit tier. */
export const HIT_TRAUMA = [0.12, 0.22, 0.42, 0.65] as const;
const HIT_KICK = [0.15, 0.3, 0.6, 1] as const;
export const KO_TRAUMA_MOB = 0.35;
export const KO_TRAUMA_FIGHTER = 0.65;
export const KO_TRAUMA_LAST_STOCK = 0.9;
const BLOCK_TRAUMA = 0.06;
/** The amounts the sim still sends as `screenShake` with each hit and KO (derived here instead). */
const KO_SHAKE_FIGHTER = 1.35;
const KO_SHAKE_MOB = 1.1;

/** Haptics: never two buzzes closer than this (seconds), and never longer than this (ms). */
export const HAPTIC_GAP = 0.12;
const HAPTIC_MAX_MS = 80;

const BACK_CAPACITY = 128;
/** Room in each of the knock-out burst's own layers: two last-stock bursts at once. */
const EDGE_CAPACITY = 96;
/** How long a knock-out burst is held at its place on screen: longer than its scorch lasts. */
const PIN_SECONDS = 2;
const FRONT_CAPACITY = 320;
/**
 * Shot trails have their own ring, so a hail of shots never pushes hit effects out early. They lie
 * behind the bodies, so a shot leaving a hand streaks out from behind it and never paints over the thrower.
 */
const TRAIL_CAPACITY = 192;
const TRAIL_Z = -0.6;
/** Depth of the layers: big shapes just behind the fighters, sparks just in front. */
const BACK_Z = -0.9;
const FRONT_Z = 0.9;

const WHITE = 0xffffff;
const DARK_ACCENT = 0x170a24;
const DUST = 0xf1eadf;
const DUST_SHADE = 0x9a8c7b;
/** Shots whose side has no colour of its own (mobs, bosses). */
const ENEMY_SHOT = 0xff4a5e;
/** How far a hit's spikes lean the way it went, by tier. */
const HIT_LEAN = [0.55, 0.7, 0.85, 1] as const;
const SHIELD = 0x8ff6ff;
/** The scorch a ring-out leaves at the edge it went out by. */
const SCORCH = 0x2a1c30;
/**
 * How hard a ring-out was: the launch speed of the fighter's last launching hit, from just launched
 * (`LAUNCH_THRESHOLD`) to `KO_KB_FULL`, gives a burst from `KO_STRENGTH_MIN` to `KO_STRENGTH_MAX` its size.
 */
const KO_KB_FULL = 40;
const KO_STRENGTH_MIN = 0.7;
const KO_STRENGTH_MAX = 1.3;
/** A fighter out with no launch this recent (walked or fell off) gets this. */
const KO_STRENGTH_FALL = 0.85;
const KO_LAUNCH_SECONDS = 3;

export interface FxDirectorOptions {
  camera: CameraRig;
  settings?: () => FxSettings;
  /** The match slot this device plays (haptics, number colour). */
  localSlot: number;
  bus?: EventBus;
  /** Seeds the spread of sparks and debris, so stepped captures repeat. */
  seed?: number;
  /** Phone vibration; defaults to `navigator.vibrate` when the browser has it. */
  vibrate?: ((ms: number) => boolean) | null;
  /** The colour of a side's shots (its fighter's glow); a side with none draws them red. */
  teamColor?: (teamId: number) => number | undefined;
}

export class FxDirector {
  readonly material: THREE.ShaderMaterial;
  readonly back: FxField;
  readonly front: FxField;
  readonly trail: FxField;
  readonly numbers: DamageNumbers;
  private readonly teamColor: (teamId: number) => number | undefined;
  private readonly camera: CameraRig;
  private readonly settings: () => FxSettings;
  private readonly localSlot: number;
  private readonly rand: () => number;
  private readonly vibrate: ((ms: number) => boolean) | null;
  private readonly flashGate = new FlashGate();
  private readonly spec = blankSpec();
  private readonly unsubs: (() => void)[] = [];
  /** Shake amounts the sim sends alongside hits and KOs this step, which this class has already handled. */
  private readonly expectedShakes: number[] = [];
  private lastBuzz = Number.NEGATIVE_INFINITY;
  private readonly origin = { x: 0, y: 0 };
  /**
   * The knock-out burst's own layers (behind and in front of the fighters), on their own material: the
   * whole burst is moved each frame so it stays where it was drawn on screen while the camera travels,
   * so a burst put inside the screen's clear part stays there. View only.
   */
  private readonly edgeMaterial: THREE.ShaderMaterial;
  readonly edgeBack: FxField;
  readonly edgeFront: FxField;
  /** Where the last burst was drawn: its place on the fight plane, its place on screen, and until when. */
  private readonly pin = { x: 0, y: 0, sx: 0, sy: 0, until: Number.NEGATIVE_INFINITY };
  /** Each fighter's last launch: its speed and when (fx time). */
  private readonly launches = new Map<number, { kb: number; at: number }>();

  constructor(scene: THREE.Scene, options: FxDirectorOptions) {
    this.camera = options.camera;
    this.settings = options.settings ?? (() => DEFAULT_FX_SETTINGS);
    this.localSlot = options.localSlot;
    this.rand = mulberry32(options.seed ?? 0xf00d);
    this.vibrate = options.vibrate === undefined ? defaultVibrate() : options.vibrate;
    this.teamColor = options.teamColor ?? (() => undefined);
    setFxSettingsSource(this.settings);
    driveFxClock(0);
    fighterFx.clear();

    this.material = makeFxMaterial();
    // Drawn before see-through fighters (a respawn or a ghost) so they still cover it.
    this.back = new FxField(this.material, BACK_CAPACITY, BACK_Z, -1);
    this.front = new FxField(this.material, FRONT_CAPACITY, FRONT_Z, 30);
    this.trail = new FxField(this.material, TRAIL_CAPACITY, TRAIL_Z, 29);
    this.edgeMaterial = makeFxMaterial();
    this.edgeBack = new FxField(this.edgeMaterial, EDGE_CAPACITY, BACK_Z, -1);
    this.edgeFront = new FxField(this.edgeMaterial, EDGE_CAPACITY, FRONT_Z, 30);
    scene.add(this.back.mesh, this.front.mesh, this.trail.mesh, this.edgeBack.mesh, this.edgeFront.mesh);
    this.numbers = new DamageNumbers(scene);

    const bus = options.bus ?? globalEvents;
    this.unsubs.push(
      bus.on('hit', (e) => this.onHit(e)),
      bus.on('ko', (e) => this.onKo(e)),
      bus.on('jump', (e) => this.onJump(e)),
      bus.on('land', (e) => this.onLand(e)),
      bus.on('attackStart', (e) => this.onAttackStart(e)),
      bus.on('respawn', (e) => this.onRespawn(e)),
      bus.on('screenShake', (e) => this.onScreenShake(e.amount)),
    );
  }

  /** Advance the effects clock by dt (call once per displayed sim frame, after the camera). */
  update(dt: number): void {
    advanceFxClock(dt);
    const now = fxTime();
    this.expectedShakes.length = 0;
    const u = this.material.uniforms;
    u.uTime!.value = now;
    u.uFlash!.value = this.settings().flashes ? 1 : SOFT_TINT;
    fighterFx.viewScale = clamp(this.camera.distance / 12, 1, 2.2);
    fighterFx.update(dt);
    const e = this.edgeMaterial.uniforms;
    e.uTime!.value = now;
    e.uFlash!.value = u.uFlash!.value;
    e.uScale!.value = u.uScale!.value;
    this.pinBurst(now);
    this.back.flush();
    this.front.flush();
    this.trail.flush();
    this.edgeBack.flush();
    this.edgeFront.flush();
    this.numbers.update(now);
  }

  dispose(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
    fighterFx.clear();
    this.back.dispose();
    this.front.dispose();
    this.trail.dispose();
    this.edgeBack.dispose();
    this.edgeFront.dispose();
    this.material.dispose();
    this.edgeMaterial.dispose();
    this.numbers.dispose();
    driveFxClock(null);
  }

  /** How hard fighter `slot` went out: from its last launch, if recent. */
  koStrength(slot: number): number {
    const last = this.launches.get(slot);
    if (!last || fxTime() - last.at > KO_LAUNCH_SECONDS) return KO_STRENGTH_FALL;
    const t = clamp((last.kb - LAUNCH_THRESHOLD) / (KO_KB_FULL - LAUNCH_THRESHOLD), 0, 1);
    return KO_STRENGTH_MIN + (KO_STRENGTH_MAX - KO_STRENGTH_MIN) * t;
  }

  /**
   * A ring-out burst at the edge of the screen pointing back into the stage
   * along -dir. `size` is 0 for a mob, 1 for a match fighter, 2 for a last stock;
   * `strength` (about 0.7 to 1.3) is how hard the launch was. It has body: streaks
   * and inked smoke puffs thrown back toward the stage, a ring, a jagged burst,
   * chunks, and a dark scorch left at the edge for a moment after.
   */
  koBurst(pos: Vec2, dir: Vec2, color: number, size: 0 | 1 | 2, strength = 1): void {
    const now = fxTime();
    const o = this.edgePoint(pos, dir);
    this.pinAt(o.x, o.y, now);
    const back = Math.atan2(-dir.y, -dir.x);
    color = vivid(color);
    const reach = this.reach();
    const k = strength;
    const white = this.flashGate.admit(now) > 0 ? 1 : 0;
    const s = this.spec;

    const columns = size === 2 ? 7 : size === 1 ? 5 : 3;
    const length = (size === 2 ? 10 : size === 1 ? 7 : 4) * reach * k;
    for (let i = 0; i < columns; i += 1) {
      const spread = (i / (columns - 1) - 0.5) * 1.15;
      const a = back + spread + (this.rand() - 0.5) * 0.12;
      const len = length * (0.65 + 0.35 * (1 - Math.abs(spread)) + this.rand() * 0.15);
      reset(s, Shape.Streak, o.x + Math.cos(a) * len * 0.5, o.y + Math.sin(a) * len * 0.5);
      s.rot = a + Math.PI; // head at the edge, tail into the stage
      s.w0 = len;
      s.w1 = len;
      s.h0 = (size === 0 ? 0.5 : 0.85) * reach * (1 - Math.abs(spread) * 0.5);
      s.h1 = s.h0 * 0.6;
      s.life = size === 2 ? 0.8 : 0.6;
      s.color = color;
      s.color2 = WHITE;
      s.white = white;
      s.seed = this.rand();
      this.edgeBack.spawn(s, now);
    }

    reset(s, Shape.Ring, o.x, o.y);
    s.w0 = s.h0 = 1.2 * reach;
    s.w1 = s.h1 = (size === 2 ? 9 : size === 1 ? 7 : 4.5) * reach * k;
    s.life = 0.42;
    s.color = color;
    s.color2 = WHITE;
    s.white = white;
    s.param = 0.16;
    s.seed = this.rand();
    this.edgeBack.spawn(s, now);

    reset(s, Shape.Jagged, o.x, o.y);
    s.rot = this.rand() * Math.PI * 2;
    s.w0 = s.h0 = 1.6 * reach;
    s.w1 = s.h1 = (size === 2 ? 5.2 : size === 1 ? 4 : 2.6) * reach * k;
    s.life = 0.45;
    s.color = color;
    s.color2 = DARK_ACCENT;
    s.white = white;
    s.param = 11;
    s.seed = this.rand();
    this.edgeBack.spawn(s, now);

    // Smoke: inked puffs thrown back toward the stage, slowing and rising as they spread.
    const puffs = Math.round((size === 2 ? 9 : size === 1 ? 7 : 4) * k);
    for (let i = 0; i < puffs; i += 1) {
      const a = back + (i / Math.max(1, puffs - 1) - 0.5) * 1.5 + (this.rand() - 0.5) * 0.25;
      const speed = (2.2 + this.rand() * 3.2) * k * Math.sqrt(reach);
      const along = (0.4 + this.rand() * 0.9) * reach;
      reset(s, Shape.Dust, o.x + Math.cos(a) * along, o.y + Math.sin(a) * along);
      s.vx = Math.cos(a) * speed;
      s.vy = Math.sin(a) * speed;
      s.gravity = -1.6;
      const big = (size === 0 ? 0.65 : 1) * reach * k;
      s.w0 = (0.55 + this.rand() * 0.25) * big;
      s.h0 = s.w0 * 0.8;
      s.w1 = (1.5 + this.rand() * 0.7) * big;
      s.h1 = s.w1 * 0.8;
      s.life = 0.7 + this.rand() * 0.35;
      s.color = DUST;
      s.color2 = DUST_SHADE;
      s.white = 0;
      s.seed = this.rand();
      this.edgeBack.spawn(s, now);
    }

    // The scorch: a dark jagged mark where it went out, held a moment after the rest has gone. The edge
    // point is on the view's border, so it sits its own size further in, where all of it shows.
    const scorch = (size === 2 ? 2.6 : size === 1 ? 2.1 : 1.3) * reach * k;
    const inward = scorch * 0.6;
    const d = Math.hypot(dir.x, dir.y) || 1;
    reset(s, Shape.Jagged, o.x - (dir.x / d) * inward, o.y - (dir.y / d) * inward);
    s.rot = this.rand() * Math.PI * 2;
    s.w0 = s.h0 = scorch;
    s.w1 = s.h1 = s.w0 * 1.08;
    s.life = size === 0 ? 1.1 : 1.7;
    s.color = SCORCH;
    s.color2 = DARK_ACCENT;
    s.white = 0;
    s.param = 9;
    s.seed = this.rand();
    this.edgeBack.spawn(s, now);

    const chunks = size === 2 ? 22 : size === 1 ? 14 : 8;
    for (let i = 0; i < chunks; i += 1) {
      const a = back + (this.rand() - 0.5) * 1.8;
      const speed = (7 + this.rand() * 10) * Math.sqrt(reach);
      reset(s, Shape.Debris, o.x, o.y);
      s.rot = this.rand() * Math.PI;
      s.vx = Math.cos(a) * speed;
      s.vy = Math.sin(a) * speed;
      s.gravity = 20;
      s.extra = (this.rand() - 0.5) * 18;
      s.w0 = s.h0 = (0.22 + this.rand() * 0.25) * reach;
      s.w1 = s.h1 = s.w0 * 0.6;
      s.life = 0.65 + this.rand() * 0.4;
      s.color = i % 3 === 0 ? WHITE : color;
      s.color2 = DARK_ACCENT;
      s.white = 0;
      s.seed = this.rand();
      this.edgeFront.spawn(s, now);
    }
  }

  /** A skid: a puff kicked out the way the fighter was running (dir is -1 or 1), and a smaller one behind it. */
  turnDust(x: number, y: number, dir: number): void {
    const now = fxTime();
    const s = this.spec;
    for (let i = 0; i < 2; i += 1) {
      const k = i === 0 ? 0.85 : 0.55;
      reset(s, Shape.Dust, x + dir * (0.2 + i * 0.35), y + 0.1 * k);
      s.vx = dir * (3.2 + 1.6 * (1 - i)) * k;
      s.vy = 0.8 * k;
      s.gravity = 2.5;
      s.w0 = 0.4 * k * dir;
      s.h0 = 0.3 * k;
      s.w1 = 1.35 * k * dir;
      s.h1 = 0.78 * k;
      s.life = 0.3 + 0.08 * k;
      s.color = DUST;
      s.color2 = DUST_SHADE;
      s.white = 0;
      s.seed = this.rand();
      this.front.spawn(s, now);
    }
  }

  /** One piece of a shot's trail, from where it was to where it is, in its side's colour. */
  shotTrail(x0: number, y0: number, x1: number, y1: number, teamId: number, width: number): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return;
    const now = fxTime();
    const s = this.spec;
    // Longer than the step so the pieces overlap into one band, ending at the shot.
    const long = len + width;
    reset(s, Shape.Trail, x1 - (dx / len) * long * 0.5, y1 - (dy / len) * long * 0.5);
    s.rot = Math.atan2(dy, dx);
    s.w0 = s.w1 = long;
    s.h0 = width;
    s.h1 = 0;
    s.life = 0.16;
    s.color = this.shotColor(teamId);
    s.color2 = WHITE;
    s.white = 0;
    s.seed = this.rand();
    this.trail.spawn(s, now);
  }

  /** Where a shot ended: a small inked star and a ring, in its side's colour. */
  shotEnd(x: number, y: number, teamId: number, size: number): void {
    const now = fxTime();
    const s = this.spec;
    const color = this.shotColor(teamId);
    const r = clamp(size * 3, 0.55, 1.4);
    reset(s, Shape.Star, x, y);
    s.rot = this.rand() * Math.PI;
    s.w0 = s.h0 = r * 0.5;
    s.w1 = s.h1 = r;
    s.life = 0.18;
    s.color = color;
    s.color2 = darken(color, 0.45);
    s.white = 0;
    s.param = 5;
    s.seed = this.rand();
    this.front.spawn(s, now);
    reset(s, Shape.Ring, x, y);
    s.w0 = s.h0 = r * 0.6;
    s.w1 = s.h1 = r * 1.9;
    s.life = 0.22;
    s.color = lighten(color, 0.3);
    s.color2 = WHITE;
    s.white = 0;
    s.param = 0.16;
    s.seed = this.rand();
    this.trail.spawn(s, now);
  }

  private shotColor(teamId: number): number {
    return vivid(this.teamColor(teamId) ?? ENEMY_SHOT);
  }

  private onHit(h: HitEvent): void {
    const now = fxTime();
    const s = this.spec;
    const reach = this.reach();
    const x = h.pos.x;
    const y = h.pos.y;
    const dirA = Math.atan2(h.dir.y, h.dir.x);

    if (h.blocked) {
      this.expectedShakes.push(0.08);
      reset(s, Shape.Shield, h.victimPos.x, h.victimPos.y);
      s.w0 = s.h0 = 1.5;
      s.w1 = s.h1 = 2.5;
      s.life = 0.3;
      s.color = SHIELD;
      s.color2 = WHITE;
      s.white = this.flashGate.admit(now) > 0 ? 0.6 : 0;
      s.seed = this.rand();
      this.front.spawn(s, now);
      this.camera.addTrauma(BLOCK_TRAUMA);
      return;
    }
    if (h.kb > 10) this.expectedShakes.push(h.kb * 0.02);
    if (h.launched && h.victimSlot >= 0) {
      const last = this.launches.get(h.victimSlot);
      if (last) {
        last.kb = h.kb;
        last.at = now;
      } else {
        this.launches.set(h.victimSlot, { kb: h.kb, at: now });
      }
    }

    const tier = h.tier;
    const white = this.flashGate.admit(now) > 0 ? 1 : 0;
    const accent = vivid(h.color);
    const rim = darken(accent, 0.45);

    // The burst itself: always in front, bigger and spikier with the tier, its
    // spikes thrown the way the hit went.
    reset(s, Shape.Star, x, y);
    s.rot = dirA;
    s.extra = HIT_LEAN[tier];
    const star = [0.6, 0.95, 1.25, 1.45][tier]! * reach;
    s.w0 = star * 0.7;
    s.h0 = star * 0.5;
    s.w1 = star * 1.3;
    s.h1 = star * 0.92;
    s.life = [0.13, 0.17, 0.2, 0.24][tier]!;
    s.color = accent;
    s.color2 = rim;
    s.white = white;
    s.param = [4, 6, 8, 8][tier]!;
    s.seed = this.rand();
    this.front.spawn(s, now);

    // Stretched sparks flying along the hit.
    const sparks = [3, 5, 7, 9][tier]!;
    const cone = [0.8, 0.55, 0.5, 0.5][tier]!;
    const speed = [7, 10, 13, 15][tier]! * Math.sqrt(reach);
    for (let i = 0; i < sparks; i += 1) {
      const a = dirA + (this.rand() - 0.5) * 2 * cone;
      const v = speed * (0.6 + this.rand() * 0.6);
      reset(s, Shape.Spark, x, y);
      s.vx = Math.cos(a) * v;
      s.vy = Math.sin(a) * v;
      s.gravity = 9;
      const len = [0.35, 0.6, 0.8, 0.95][tier]! * reach;
      s.w0 = len;
      s.h0 = len * 0.22;
      s.w1 = len * 0.4;
      s.h1 = len * 0.08;
      s.life = [0.14, 0.18, 0.22, 0.26][tier]! * (0.8 + this.rand() * 0.4);
      s.color = i % 2 === 0 ? accent : WHITE;
      s.color2 = rim;
      s.white = white;
      s.seed = this.rand();
      this.front.spawn(s, now);
    }

    if (tier >= 2) {
      // One shock ring, behind the fighters.
      reset(s, Shape.Ring, x, y);
      s.w0 = s.h0 = 0.9 * reach;
      s.w1 = s.h1 = (tier === 3 ? 4.2 : 3.3) * reach;
      s.life = tier === 3 ? 0.34 : 0.28;
      s.color = accent;
      s.color2 = WHITE;
      s.white = white;
      s.param = 0.17;
      s.seed = this.rand();
      this.back.spawn(s, now);

      // A short streak behind the victim, along the launch.
      const len = (tier === 3 ? 3.4 : 2.6) * reach;
      reset(s, Shape.Streak, h.victimPos.x - h.dir.x * len * 0.5, h.victimPos.y - h.dir.y * len * 0.5);
      s.rot = dirA;
      s.w0 = s.w1 = len;
      s.h0 = 0.55 * reach;
      s.h1 = 0.25 * reach;
      s.life = 0.3;
      s.color = WHITE;
      s.color2 = accent;
      s.white = white;
      s.seed = this.rand();
      this.back.spawn(s, now);
    }

    if (tier === 3) {
      // The ring-out read: a jagged burst in the attacker's colour with a dark heart.
      reset(s, Shape.Jagged, x, y);
      s.rot = this.rand() * Math.PI * 2;
      s.w0 = s.h0 = 1.4 * reach;
      s.w1 = s.h1 = 3.6 * reach;
      s.life = Math.max(0.36, h.stopFrames / 60 + 0.12);
      s.color = accent;
      s.color2 = DARK_ACCENT;
      s.white = white;
      s.param = 13;
      s.seed = this.rand();
      this.back.spawn(s, now);
    }

    this.camera.addTrauma(HIT_TRAUMA[tier]);
    this.camera.kick(h.dir.x, h.dir.y, HIT_KICK[tier]);
    if (h.lethal && h.victimSlot >= 0) this.camera.punchIn(x, y, h.stopFrames / 60);

    const local = this.localSlot;
    if (tier >= 2 && (h.victimSlot === local || h.attackerSlot === local)) {
      this.buzz(Math.max(20, (h.stopFrames * 1000) / 60));
    }

    if (this.settings().damageNumbers) {
      // Above the tallest head (1.1 over the body centre) even at its popped-in size.
      const view = viewHeight(this.camera.distance, CAM_FOV);
      this.numbers.spawn({
        x: h.victimPos.x + h.dir.x * 0.45,
        y: h.victimPos.y + 1.2 + view * NUMBER_SCREEN_SHARE[tier] * NUMBER_POP * 0.5,
        amount: h.damage,
        tier,
        dirX: h.dir.x,
        onLocalPlayer: h.victimSlot === local && h.victimIsPlayer,
        viewHeight: view,
      }, now);
    }
  }

  private onKo(k: KoEvent): void {
    const fighter = k.slot >= 0;
    this.expectedShakes.push(fighter ? KO_SHAKE_FIGHTER : KO_SHAKE_MOB);
    const size: 0 | 1 | 2 = !fighter ? 0 : k.stocksLeft === 0 ? 2 : 1;
    this.koBurst(k.pos, k.dir, k.color, size, fighter ? this.koStrength(k.slot) : 1);
    this.camera.addTrauma(size === 2 ? KO_TRAUMA_LAST_STOCK : size === 1 ? KO_TRAUMA_FIGHTER : KO_TRAUMA_MOB);
    this.camera.kick(-k.dir.x, -k.dir.y, size === 0 ? 0.4 : 1);
    if (fighter && k.slot === this.localSlot) this.buzz(HAPTIC_MAX_MS);
  }

  private onJump(j: GameEvents['jump']): void {
    const now = fxTime();
    const s = this.spec;
    if (j.air) {
      reset(s, Shape.Ring, j.pos.x, j.pos.y + 0.05);
      s.w0 = 0.7;
      s.h0 = 0.28;
      s.w1 = 2.1;
      s.h1 = 0.75;
      s.life = 0.24;
      s.color = WHITE;
      s.color2 = WHITE;
      s.white = 0;
      s.param = 0.12;
      s.seed = this.rand();
      this.front.spawn(s, now);
      return;
    }
    this.dust(j.pos.x, j.pos.y, 0.45, now);
  }

  private onLand(l: GameEvents['land']): void {
    const k = clamp(l.speed / 22, 0.3, 1) * (l.hard ? 1.25 : 1);
    this.dust(l.pos.x, l.pos.y, k, fxTime());
  }

  private onAttackStart(a: GameEvents['attackStart']): void {
    const now = fxTime();
    const s = this.spec;
    const step = a.weapon ? 3 : clamp(a.combo, 0, 2);
    const radius = [1.1, 1.3, 1.7, 1.9][step]!;
    // Start angle, sweep and direction per step: a down-slash, an up-slash, a big overhead, a wide weapon arc.
    const start = [1.2, -0.85, 1.9, 1.75][step]!;
    const sweep = [1.9, 2.1, 2.8, 3.5][step]!;
    const down = step !== 1;
    reset(s, Shape.Arc, a.pos.x + a.facing * 0.15, a.pos.y);
    // Facing left mirrors the arc: a negative width flips it and the start angle turns over.
    s.rot = a.facing === 1 ? start : -start;
    const w = radius * 2 * a.facing;
    const h = radius * 2 * (down ? -1 : 1);
    s.w0 = s.w1 = w;
    s.h0 = s.h1 = h;
    s.extra = a.weapon ? 0.55 : 0.62;
    s.param = sweep;
    s.life = a.weapon ? 0.26 : 0.2;
    s.color = vivid(a.color);
    s.color2 = a.weapon ? WHITE : darken(s.color, 0.5);
    s.white = a.weapon ? 0.8 : 0.5;
    s.seed = this.rand();
    this.back.spawn(s, now + Math.max(0, (a.windup ?? 0) - 0.03));
  }

  private onRespawn(r: GameEvents['respawn']): void {
    const now = fxTime();
    const s = this.spec;
    reset(s, Shape.Beam, r.pos.x, r.pos.y + 5);
    s.w0 = 1.2;
    s.h0 = 12;
    s.w1 = 0.4;
    s.h1 = 12;
    s.life = 0.7;
    s.color = r.color;
    s.color2 = WHITE;
    s.white = 1;
    s.seed = this.rand();
    this.back.spawn(s, now);
    reset(s, Shape.Ring, r.pos.x, r.pos.y + 0.1);
    s.w0 = 0.6;
    s.h0 = 0.25;
    s.w1 = 3;
    s.h1 = 1;
    s.life = 0.4;
    s.color = r.color;
    s.color2 = WHITE;
    s.white = 0.6;
    s.param = 0.14;
    s.seed = this.rand();
    this.front.spawn(s, now);
  }

  private onScreenShake(amount: number): void {
    // Hits and KOs still send their old amounts; those were handled above.
    const i = this.expectedShakes.indexOf(amount);
    if (i >= 0) {
      this.expectedShakes.splice(i, 1);
      return;
    }
    // Boss slams, a boss ring-out and a boss going down.
    this.camera.addTrauma(clamp(amount * 0.5, 0.15, 0.85));
    this.camera.kick(0, -1, clamp(amount * 0.6, 0.2, 1));
  }

  /** Two puffs rolling out from the feet, sized by how hard the landing was. */
  private dust(x: number, y: number, k: number, now: number): void {
    const s = this.spec;
    for (let side = -1; side <= 1; side += 2) {
      reset(s, Shape.Dust, x + side * 0.25 * k, y + 0.12 * k);
      s.vx = side * (1.4 + 3.2 * k);
      s.vy = 0.5 * k;
      s.gravity = 2;
      s.w0 = 0.45 * k * side;
      s.h0 = 0.32 * k;
      s.w1 = 1.5 * k * side;
      s.h1 = 0.8 * k;
      s.life = 0.26 + 0.12 * k;
      s.color = DUST;
      s.color2 = DUST_SHADE;
      s.white = 0;
      s.seed = this.rand();
      this.front.spawn(s, now);
    }
  }

  /** Effect size grows with the camera distance so a hit still reads when fighters are small. */
  private reach(): number {
    return clamp(this.camera.distance / 13, 1, 1.85);
  }

  /** Holds a burst drawn at (x, y) at its place on screen from now on (its longest part lasts under 2 s). */
  private pinAt(x: number, y: number, now: number): void {
    const v = this.camera.viewRect();
    const w = v.right - v.left;
    const h = v.top - v.bottom;
    const pin = this.pin;
    pin.x = x;
    pin.y = y;
    pin.sx = w > 0 ? (x - v.left) / w : 0.5;
    pin.sy = h > 0 ? (y - v.bottom) / h : 0.5;
    pin.until = now + PIN_SECONDS;
    this.edgeMaterial.uniforms.uShift!.value.set(0, 0);
  }

  /** Moves the burst's layers so it is where it was on screen, whatever the camera has done since. */
  private pinBurst(now: number): void {
    const shift = this.edgeMaterial.uniforms.uShift!.value as THREE.Vector2;
    const pin = this.pin;
    if (now > pin.until) {
      shift.set(0, 0);
      return;
    }
    const v = this.camera.viewRect();
    const w = v.right - v.left;
    const h = v.top - v.bottom;
    if (!(w > 0 && h > 0)) return;
    shift.set(v.left + pin.sx * w - pin.x, v.bottom + pin.sy * h - pin.y);
  }

  /**
   * The point on the visible screen edge nearest to where `pos` left it, stepping back along -dir,
   * then moved into the clear part of the screen (CameraRig.safePoint): the burst always shows whole.
   */
  private edgePoint(pos: Vec2, dir: Vec2): { x: number; y: number } {
    const v = this.camera.viewRect();
    const inset = 0.35;
    const l = v.left + inset;
    const r = v.right - inset;
    const b = v.bottom + inset;
    const t = v.top - inset;
    let x = pos.x;
    let y = pos.y;
    if (x < l || x > r || y < b || y > t) {
      // Walk back along -dir to the rectangle, then clamp what is left.
      let k = 0;
      if (x < l && dir.x < -1e-3) k = Math.max(k, (x - l) / dir.x);
      if (x > r && dir.x > 1e-3) k = Math.max(k, (x - r) / dir.x);
      if (y < b && dir.y < -1e-3) k = Math.max(k, (y - b) / dir.y);
      if (y > t && dir.y > 1e-3) k = Math.max(k, (y - t) / dir.y);
      x -= dir.x * k;
      y -= dir.y * k;
    }
    // Then inside the screen's clear part: never under the fighter cards, the bars or a phone's thumbs.
    return this.camera.safePoint(clamp(x, l, r), clamp(y, b, t), this.origin);
  }

  private buzz(ms: number): void {
    const settings = this.settings();
    if (!settings.haptics || !this.vibrate) return;
    const now = fxTime();
    if (now - this.lastBuzz < HAPTIC_GAP) return;
    this.lastBuzz = now;
    this.vibrate(Math.round(Math.min(HAPTIC_MAX_MS, ms)));
  }
}

function reset(s: FxSpec, shape: Shape, x: number, y: number): void {
  s.shape = shape;
  s.x = x;
  s.y = y;
  s.rot = 0;
  s.vx = 0;
  s.vy = 0;
  s.gravity = 0;
  s.extra = 0;
  s.param = 0;
}

function defaultVibrate(): ((ms: number) => boolean) | null {
  const nav = typeof navigator === 'undefined' ? null : navigator;
  if (!nav || typeof nav.vibrate !== 'function') return null;
  return (ms) => nav.vibrate(ms);
}

const scratch = new THREE.Color();
const white = new THREE.Color(WHITE);
const hsl = { h: 0, s: 0, l: 0 };

function darken(hex: number, k: number): number {
  return scratch.setHex(hex).multiplyScalar(1 - k).getHex();
}

/**
 * The same hue, saturated and at a mid value, so an effect reads on pale and dark skies alike.
 * Lightness is judged as the eye sees it (sRGB): in the renderer's linear space a "mid" value
 * comes out pale, and a hit on a snowy sky washed out to pastel.
 */
function vivid(hex: number): number {
  scratch.setHex(hex).getHSL(hsl, THREE.SRGBColorSpace);
  // Greys and whites have no hue to saturate: keep them, just not too pale.
  if (hsl.s < 0.08) return scratch.setHSL(hsl.h, hsl.s, Math.min(hsl.l, 0.86), THREE.SRGBColorSpace).getHex();
  return scratch.setHSL(hsl.h, Math.max(hsl.s, 0.85), clamp(hsl.l, 0.45, 0.58), THREE.SRGBColorSpace).getHex();
}

function lighten(hex: number, k: number): number {
  return scratch.setHex(hex).lerp(white, k).getHex();
}
