/**
 * Everything a fight shows and shakes in answer to its events: hit effects by
 * tier, slash arcs, ring-out bursts at the edge of the screen, landing and
 * skid dust, shot trails and end marks (fed by `MotionFx`), double-jump
 * rings, respawn beams, damage numbers, the camera's jolts (the amounts
 * the sim sends as `screenShake`), and a phone buzz on big hits. Each effect is complete
 * from its one event (events are not replayed during rollback) and animates
 * from its age alone. Built when a fight starts, every mesh already in the
 * scene so it is compiled before the countdown ends; disposed when it ends.
 */
import * as THREE from 'three';
import { DamageNumbers, NUMBER_SCREEN_SHARE } from '../../combat/DamageNumbers';
import { CAM_FOV, LAUNCH_THRESHOLD } from '../../config';
import { clamp, mulberry32 } from '../../core/math';
import { events as globalEvents, type EventBus, type GameEvents, type HitEvent, type KoEvent } from '../../core/events';
import type { StageTheme, Vec2 } from '../../data/types';
import { viewHeight, type CameraRig } from '../CameraRig';
import { fighterFx } from './fighterFx';
import { FlashGate, SOFT_TINT } from './flashGate';
import { advanceFxClock, driveFxClock, fxTime } from './fxClock';
import { FxField, Shape, blankSpec, makeFxMaterial, type FxSpec } from './FxField';
import { DEFAULT_FX_SETTINGS, motionReduced, setFxSettingsSource, type FxSettings } from './viewSettings';

/**
 * A damage number rests on the victim's head: its middle sits this share of its own height above the
 * top of the head, so its lower edge is just inside the crown and the face stays clear.
 */
const NUMBER_REST = 0.4;

// Strokes follow each move's direction and height. Short piston strokes
// break into a flash, while spins leave a longer curl through the hop.
type Stroke = [radius: number, start: number, sweep: number, height: number];
// Opener, second, neutral finish, down finish, aerial.
const STROKES: Record<string, [Stroke, Stroke, Stroke, Stroke, Stroke]> = {
  volt: [[1.05,.44,-.81,.14],[1,-.49,.97,-.1],[1.32,.75,-1.4,.05],[1.20,-.98,1.42,-.31],[1.26,.56,-1.36,-.19]],
  kaze: [[1.18,.66,-1.24,-.1],[1.35,-.94,1.82,-.16],[1.42,2.5,-4.65,.24],[1.26,.16,-.97,-.36],[1.37,-2.28,4.46,.05]],
  grim: [[1.17,1.24,-2.23,0],[1.26,-1.27,2.42,-.05],[1.42,1.66,-2.47,-.18],[1.33,-1.36,2.57,-.24],[1.4,1.14,-2.29,-.16]],
  ace: [[1,-.65,1.26,.09],[1.16,1.18,-2.15,.14],[1.35,1.48,-2.3,0],[1.24,.44,-1.09,-.35],[1.22,-.77,1.53,.08]],
  blaze: [[1.09,1.15,-2.03,.06],[1.22,-.94,1.75,-.18],[1.49,1.02,-2.17,.09],[1.32,-.93,1.39,-.4],[1.39,1.29,-2.67,-.1]],
  nova: [[1.08,-.55,1.4,.19],[1.22,-1.09,1.91,.18],[1.43,-1.25,3.07,.24],[1.19,-1.32,2.52,-.14],[1.36,-1.19,2.46,.12]],
  shade: [[1.1,-.91,1.72,0],[1.31,.64,-1.44,-.38],[1.32,-2.5,4.85,.3],[1.28,.12,-.91,-.4],[1.29,1.25,-2.58,-.29]],
  titan: [[1.25,.58,-1,.23],[1.32,.68,-1.42,-.23],[1.51,1.9,-2.67,-.12],[1.41,-1.09,1.79,-.38],[1.5,1.65,-2.84,-.19]],
  comet: [[1.03,-.7,1.52,.09],[1.16,.55,-1.2,.06],[1.53,-.49,1.54,.2],[1.34,.11,-.96,-.29],[1.4,-1.43,2.67,.08]],
  rex: [[1.16,.71,-1.32,.12],[1.25,.73,-1.66,-.29],[1.48,2.8,-5.1,.14],[1.41,1.36,-2.42,-.31],[1.32,.61,-1.45,-.17]],
  frost: [[1.18,-1.04,2.15,-.1],[1.29,-.84,2,.08],[1.51,1.58,-2.65,-.12],[1.39,-1.16,2.12,-.37],[1.43,1.4,-2.36,-.21]],
};
// The finishing arc clears the head on the way up and the feet on a dive.
const VERTICAL_STROKES: Record<string, Record<'rise' | 'sky' | 'dive', Stroke>> = {
  volt:  { rise: [1.14,-.27,1.84,.07], sky: [1.18,.66,1.46,.15], dive: [1.18,-.65,-1.48,-.14] },
  kaze:  { rise: [1.14,-.65,2.68,.03], sky: [1.21,-.1,2.74,.07], dive: [1.18,.26,-2.10,-.18] },
  grim:  { rise: [1.41,-.55,2.15,.1], sky: [1.39,.18,2.62,.11], dive: [1.38,.6,-2.49,-.13] },
  ace:   { rise: [1.14,.06,1.43,.04], sky: [1.15,.03,2.08,.11], dive: [1.13,.16,-1.68,-.17] },
  blaze: { rise: [1.16,-.78,2.42,.05], sky: [1.17,-.33,2.54,.09], dive: [1.16,.52,-2.55,-.18] },
  nova:  { rise: [1.17,-.28,2.27,.1], sky: [1.32,.12,2.8,.15], dive: [1.24,-.61,-1.88,-.17] },
  shade: { rise: [1.09,-.16,1.92,.03], sky: [1.12,.55,1.53,.11], dive: [1.09,-.9,-1.14,-.21] },
  titan: { rise: [1.42,-.1,1.63,.15], sky: [1.49,.51,1.76,.12], dive: [1.43,-.57,-1.96,-.14] },
  comet: { rise: [1.25,-.39,1.92,.05], sky: [1.24,.43,1.44,.12], dive: [1.29,-.32,-1.48,-.11] },
  rex:   { rise: [1.16,-.42,2.12,.12], sky: [1.18,.23,2.09,.18], dive: [1.17,-.07,-1.89,-.21] },
  frost: { rise: [1.34,-.68,2.54,.09], sky: [1.37,.05,2.98,.1], dive: [1.39,.46,-2.61,-.15] },
};
/** Half a standard fighter's height, for a hit that does not say how tall its victim is. */
const STANDARD_HALF_HEIGHT = 0.9;

/** Haptics: never two buzzes closer than this (seconds), and never longer than this (ms). */
export const HAPTIC_GAP = 0.12;
const HAPTIC_MAX_MS = 80;

const BACK_CAPACITY = 128;
/** Room in each of the knock-out burst's own layers: two last-stock bursts at once. */
const EDGE_CAPACITY = 96;
/** A knock-out burst's ring at its widest, as a share of the view's height, at strength 1: a match fighter, a last stock. */
const BURST_RING_SHARE = [0.11, 0.13] as const;
/** How far its streaks reach back into the stage, and how far anything of it goes, in the ring's widths from its middle. */
const STREAK_REACH = 1.6;
const BURST_REACH = 1.9;
/** An ordinary enemy's mark: its widest (world units; a fighter stands 1.8) and how long it lasts (seconds). */
export const MARK_WIDTH = 1.6;
export const MARK_LIFE = 0.26;
/** How many frames an enemy's ring-out waits for the wave to say it was its last (the wave hears it the next frame). */
const LAST_ENEMY_FRAMES = 2;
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

// The chips use the same two instance buffers as the rest of the fight.
const SURFACES = {
  kiteport:  { dust: 0xfff2db, shade: 0x365578, chip: 0x9cfff1, shape: Shape.Debris, width: 0.26, height: 0.066 },
  clockgarden: { dust: 0xffcfbb, shade: 0x823c63, chip: 0xffdf87, shape: Shape.Debris, width: 0.16, height: 0.115 },
  moonspire: { dust: 0xdbe4ff, shade: 0x514d99, chip: 0x90eaff, shape: Shape.Spark, width: 0.32, height: 0.078 },
  rooftop:   { dust: 0xd6eaff, shade: 0x66749e, chip: 0x9dfbff, shape: Shape.Spark,  width: 0.34, height: 0.066 },
  cavern:    { dust: 0xc0e9c9, shade: 0x437467, chip: 0xb5fb88, shape: Shape.Debris, width: 0.19, height: 0.1 },
  graveyard: { dust: 0xe1d4ff, shade: 0x79588d, chip: 0xd896ff, shape: Shape.Spark,  width: 0.18, height: 0.11 },
  ghostship: { dust: 0xf8d6ae, shade: 0x805340, chip: 0xffce82, shape: Shape.Debris, width: 0.25, height: 0.074 },
  peak:      { dust: 0xf8ffff, shade: 0x9cbce4, chip: 0xf0ffff, shape: Shape.Debris, width: 0.15, height: 0.14 },
  finale:    { dust: 0xffe6b5, shade: 0xae6684, chip: 0xffe566, shape: Shape.Spark,  width: 0.33, height: 0.09 },
  volcano:   { dust: 0xffac66, shade: 0x883d47, chip: 0xffcc38, shape: Shape.Spark,  width: 0.24, height: 0.093 },
  ice:       { dust: 0xcfffff, shade: 0x5392cb, chip: 0x80faff, shape: Shape.Debris, width: 0.21, height: 0.13 },
} satisfies Record<StageTheme, object>;

export interface FxDirectorOptions {
  surface?: StageTheme;
  camera: CameraRig;
  settings?: () => FxSettings;
  /** The match slot this device plays (haptics). */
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
  private lastBuzz = Number.NEGATIVE_INFINITY;
  private readonly origin = { x: 0, y: 0 };
  private readonly fitPoint = { x: 0, y: 0 };
  private readonly fitBest = { x: 0, y: 0, score: -1 };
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
  /** The last ordinary enemy out of the stage, for a few frames: if it was its wave's last, it gets the big burst. */
  private readonly lastEnemy = { x: 0, y: 0, dx: 0, dy: 0, color: 0, frames: -1 };
  /** Each fighter's last launch: its speed and when (fx time). */
  private readonly launches = new Map<number, { kb: number; at: number }>();

  private readonly surface?: (typeof SURFACES)[StageTheme];

  constructor(scene: THREE.Scene, options: FxDirectorOptions) {
    this.surface = options.surface && SURFACES[options.surface];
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
      bus.on('waveCleared', () => this.onWaveCleared()),
      bus.on('jump', (e) => this.onJump(e)),
      bus.on('shoot', (e) => this.onShoot(e)),
      bus.on('explosion', e => { if (e.magma) this.erupt(e); }),
      bus.on('land', (e) => this.onLand(e)),
      bus.on('attackStart', (e) => this.onAttackStart(e)),
      bus.on('respawn', (e) => this.onRespawn(e)),
      bus.on('screenShake', (e) => this.camera.shake(e.amount)),
    );
  }

  /** Advance the effects clock by dt (call once per displayed sim frame, after the camera). */
  update(dt: number): void {
    advanceFxClock(dt);
    const now = fxTime();
    const u = this.material.uniforms;
    u.uTime!.value = now;
    u.uFlash!.value = this.settings().flashes ? 1 : SOFT_TINT;
    fighterFx.viewScale = clamp(this.camera.distance / 12, 1, 2.2);
    fighterFx.update(dt);
    const e = this.edgeMaterial.uniforms;
    e.uTime!.value = now;
    e.uFlash!.value = u.uFlash!.value;
    e.uScale!.value = u.uScale!.value;
    if (this.lastEnemy.frames >= 0 && ++this.lastEnemy.frames > LAST_ENEMY_FRAMES) this.lastEnemy.frames = -1;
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
   * A ring-out burst pointing back into the stage along -dir, from where the fighter left the screen.
   * `size` is 0 for an ordinary enemy (a small, quick mark), 1 for a match fighter, a boss or the last
   * enemy of a wave, 2 for a last stock; `strength` (about 0.7 to 1.3) is how hard the launch was. The
   * big burst has body: streaks and inked smoke puffs thrown back toward the stage, a ring, a jagged
   * burst, chunks, and a dark scorch for a moment after. It is sized from the view, and the whole of it
   * is drawn inside the screen's clear part (never under the cards), so it reads as one shape.
   */
  koBurst(pos: Vec2, dir: Vec2, color: number, size: 0 | 1 | 2, strength = 1): void {
    if (size === 0) {
      this.koMark(pos, dir, color);
      return;
    }
    const now = fxTime();
    const back = backAngle(dir);
    const v = this.camera.viewRect();
    const k = strength;
    // The ring at its widest; everything else is drawn in its terms.
    const r = (v.top - v.bottom) * BURST_RING_SHARE[size === 2 ? 1 : 0] * k;
    const o = this.fit(pos, dir, back, r, BURST_REACH * r);
    this.pinAt(o.x, o.y, now);
    color = vivid(color);
    const white = this.flashGate.admit(now) > 0 ? 1 : 0;
    const s = this.spec;

    const columns = size === 2 ? 7 : 5;
    const length = STREAK_REACH * r;
    for (let i = 0; i < columns; i += 1) {
      const spread = (i / (columns - 1) - 0.5) * 1.15;
      const a = back + spread + (this.rand() - 0.5) * 0.12;
      const len = length * (0.6 + 0.3 * (1 - Math.abs(spread)) + this.rand() * 0.1);
      reset(s, Shape.Streak, o.x + Math.cos(a) * len * 0.5, o.y + Math.sin(a) * len * 0.5);
      s.rot = a + Math.PI; // head at the burst, tail into the stage
      s.w0 = len;
      s.w1 = len;
      s.h0 = 0.22 * r * (1 - Math.abs(spread) * 0.5);
      s.h1 = s.h0 * 0.6;
      s.life = size === 2 ? 0.8 : 0.6;
      s.color = color;
      s.color2 = WHITE;
      s.white = white;
      s.seed = this.rand();
      this.edgeBack.spawn(s, now);
    }

    reset(s, Shape.Ring, o.x, o.y);
    s.w0 = s.h0 = 0.34 * r;
    s.w1 = s.h1 = 2 * r;
    s.life = 0.42;
    s.color = color;
    s.color2 = WHITE;
    s.white = white;
    s.param = 0.16;
    s.seed = this.rand();
    this.edgeBack.spawn(s, now);

    reset(s, Shape.Jagged, o.x, o.y);
    s.rot = this.rand() * Math.PI * 2;
    s.w0 = s.h0 = 0.46 * r;
    s.w1 = s.h1 = 1.15 * r;
    s.life = 0.45;
    s.color = color;
    s.color2 = DARK_ACCENT;
    s.white = white;
    s.param = 11;
    s.seed = this.rand();
    this.edgeBack.spawn(s, now);

    // Smoke: inked puffs thrown back toward the stage, slowing and rising as they spread.
    const puffs = Math.round((size === 2 ? 9 : 7) * k);
    for (let i = 0; i < puffs; i += 1) {
      const a = back + (i / Math.max(1, puffs - 1) - 0.5) * 1.5 + (this.rand() - 0.5) * 0.25;
      const speed = (0.5 + this.rand() * 0.6) * r;
      const along = (0.15 + this.rand() * 0.25) * r;
      reset(s, Shape.Dust, o.x + Math.cos(a) * along, o.y + Math.sin(a) * along);
      s.vx = Math.cos(a) * speed;
      s.vy = Math.sin(a) * speed;
      s.gravity = -0.45 * r;
      s.w0 = (0.16 + this.rand() * 0.07) * r;
      s.h0 = s.w0 * 0.8;
      s.w1 = (0.43 + this.rand() * 0.2) * r;
      s.h1 = s.w1 * 0.8;
      s.life = 0.7 + this.rand() * 0.35;
      s.color = DUST;
      s.color2 = DUST_SHADE;
      s.white = 0;
      s.seed = this.rand();
      this.edgeBack.spawn(s, now);
    }

    // The scorch: a dark jagged mark in the middle of it, held a moment after the rest has gone.
    reset(s, Shape.Jagged, o.x, o.y);
    s.rot = this.rand() * Math.PI * 2;
    s.w0 = s.h0 = 0.6 * r;
    s.w1 = s.h1 = s.w0 * 1.08;
    s.life = 1.7;
    s.color = SCORCH;
    s.color2 = DARK_ACCENT;
    s.white = 0;
    s.param = 9;
    s.seed = this.rand();
    this.edgeBack.spawn(s, now);

    const chunks = size === 2 ? 22 : 14;
    for (let i = 0; i < chunks; i += 1) {
      const a = back + (this.rand() - 0.5) * 1.8;
      const speed = (1.2 + this.rand() * 1.2) * r;
      reset(s, Shape.Debris, o.x, o.y);
      s.rot = this.rand() * Math.PI;
      s.vx = Math.cos(a) * speed;
      s.vy = Math.sin(a) * speed;
      s.gravity = 1.5 * r;
      s.extra = (this.rand() - 0.5) * 18;
      s.w0 = s.h0 = (0.063 + this.rand() * 0.07) * r;
      s.w1 = s.h1 = s.w0 * 0.6;
      s.life = 0.55 + this.rand() * 0.25;
      s.color = i % 3 === 0 ? WHITE : color;
      s.color2 = DARK_ACCENT;
      s.white = 0;
      s.seed = this.rand();
      this.edgeFront.spawn(s, now);
    }
  }

  /**
   * An ordinary enemy out of the stage: a small, quick mark where it left, a ring, a pop and three short
   * streaks back toward the stage, no wider than `MARK_WIDTH` and gone in `MARK_LIFE`, all of it inside
   * the screen's clear part. Drawn with the fight's own effects, so a burst still on screen keeps its place.
   */
  private koMark(pos: Vec2, dir: Vec2, color: number): void {
    const now = fxTime();
    const back = backAngle(dir);
    const r = MARK_WIDTH / 2;
    const o = this.fit(pos, dir, back, r, r);
    color = vivid(color);
    const white = this.flashGate.admit(now) > 0 ? 1 : 0;
    const s = this.spec;

    reset(s, Shape.Ring, o.x, o.y);
    s.w0 = s.h0 = 0.4 * r;
    s.w1 = s.h1 = 2 * r;
    s.life = MARK_LIFE;
    s.color = color;
    s.color2 = WHITE;
    s.white = white;
    s.param = 0.16;
    s.seed = this.rand();
    this.back.spawn(s, now);

    reset(s, Shape.Jagged, o.x, o.y);
    s.rot = this.rand() * Math.PI * 2;
    s.w0 = s.h0 = 0.5 * r;
    s.w1 = s.h1 = 1.2 * r;
    s.life = MARK_LIFE * 0.8;
    s.color = color;
    s.color2 = DARK_ACCENT;
    s.white = white;
    s.param = 11;
    s.seed = this.rand();
    this.back.spawn(s, now);

    for (let i = 0; i < 3; i += 1) {
      const a = back + (i - 1) * 0.5;
      const len = r * (i === 1 ? 0.95 : 0.75);
      reset(s, Shape.Streak, o.x + Math.cos(a) * len * 0.5, o.y + Math.sin(a) * len * 0.5);
      s.rot = a + Math.PI;
      s.w0 = s.w1 = len;
      s.h0 = 0.2 * r;
      s.h1 = s.h0 * 0.6;
      s.life = MARK_LIFE * 0.75;
      s.color = color;
      s.color2 = WHITE;
      s.white = white;
      s.seed = this.rand();
      this.back.spawn(s, now);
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
      reset(s, Shape.Shield, h.victimPos.x, h.victimPos.y);
      s.w0 = s.h0 = 1.5;
      s.w1 = s.h1 = 2.5;
      s.life = 0.3;
      s.color = SHIELD;
      s.color2 = WHITE;
      s.white = this.flashGate.admit(now) > 0 ? 0.6 : 0;
      s.seed = this.rand();
      this.front.spawn(s, now);
      return;
    }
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

    // The burst lands where the hit does, on the victim's edge facing the attacker. A light
    // hit's is small and in front; a launch's or a ring-out's is bigger and lies behind
    // both bodies, so it shows round them and never over them. Its spikes are thrown
    // the way the hit went.
    const big = tier >= 2;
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
    (big ? this.back : this.front).spawn(s, now);

    // Stretched sparks flying along the hit, behind the bodies: they show past the victim's outline.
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
      this.back.spawn(s, now);
    }

    if (big) {
      // One shock ring, behind the fighters.
      reset(s, Shape.Ring, x, y);
      s.w0 = s.h0 = 0.9 * reach;
      s.w1 = s.h1 = (tier === 3 ? 4.2 : 2.55) * reach;
      s.life = tier === 3 ? 0.34 : 0.28;
      s.color = accent;
      s.color2 = WHITE;
      s.white = white;
      s.param = tier === 3 ? 0.17 : 0.115;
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

    // Thin speed lines bracket the actual launch, leaving its centre
    // clear for the fighters. Misses and shields only show the swing.
    if (h.numberSide && h.kb > 0 && !motionReduced(this.settings())) {
      for (const side of [-1, 1]) {
        const offset = side * .47 * reach;
        reset(s, Shape.Streak, x - h.dir.y * offset, y + h.dir.x * offset);
        s.rot = dirA;
        s.vx = h.dir.x * 4;
        s.vy = h.dir.y * 4;
        s.w0 = .46 * reach;
        s.w1 = (side === h.numberSide ? 1.85 : 1.36) * reach;
        s.h0 = .12 * reach;
        s.h1 = .02 * reach;
        s.life = .16;
        s.color = accent;
        s.color2 = rim;
        this.back.spawn(s, now);
      }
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

    const local = this.localSlot;
    if (tier >= 2 && (h.victimSlot === local || h.attackerSlot === local)) {
      this.buzz(Math.max(20, (h.stopFrames * 1000) / 60));
    }

    if (this.settings().damageNumbers) {
      // Resting on the victim's head, on the frame the hit lands.
      const view = viewHeight(this.camera.distance, CAM_FOV);
      const top = h.victimTop ?? h.victimPos.y + STANDARD_HALF_HEIGHT;
      let x = h.victimPos.x;
      let y = top + view * NUMBER_SCREEN_SHARE[tier] * NUMBER_REST;
      let drift = h.dir.x;
      if (h.numberSide) {
        // A second hit travels through the first number on a vertical
        // chase. Clear that path, and turn inward near the screen edge.
        const bounds = this.camera.viewRect();
        const offset = .62 + view * .046;
        const outside = x + h.numberSide * (offset + view * .06);
        drift = outside < bounds.left || outside > bounds.right ? -h.numberSide : h.numberSide;
        x += drift * offset;
        y = Math.min(top, bounds.top - view * .12);
      }
      this.numbers.spawn({
        x, y,
        amount: h.damage,
        tier,
        dirX: drift,
        onPlayer: h.victimIsPlayer,
        viewHeight: view,
      }, now);
    }
  }

  private onKo(k: KoEvent): void {
    const fighter = k.slot >= 0;
    if (!fighter) {
      this.koMark(k.pos, k.dir, k.color);
      const last = this.lastEnemy;
      last.x = k.pos.x;
      last.y = k.pos.y;
      last.dx = k.dir.x;
      last.dy = k.dir.y;
      last.color = k.color;
      last.frames = 0;
      return;
    }
    this.koBurst(k.pos, k.dir, k.color, k.stocksLeft === 0 ? 2 : 1, this.koStrength(k.slot));
    if (k.slot === this.localSlot) this.buzz(HAPTIC_MAX_MS);
  }

  /** A wave just ended: if an enemy went out of the stage a moment ago, it was the last, and gets the big burst. */
  private onWaveCleared(): void {
    const last = this.lastEnemy;
    if (last.frames < 0) return;
    last.frames = -1;
    this.koBurst({ x: last.x, y: last.y }, { x: last.dx, y: last.dy }, last.color, 1);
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
    const now = fxTime();
    this.dust(l.pos.x, l.pos.y, k, now);
    const surface = this.surface;
    if (!surface || k < 0.65 || !(l.isPlayer || l.hard) || motionReduced(this.settings())) return;
    const s = this.spec;
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? -1 : 1;
      reset(s, surface.shape, l.pos.x + side * 0.21, l.pos.y + 0.06);
      s.vx = side * (1.6 + this.rand() * 3.4) * k;
      s.vy = (2.2 + this.rand() * 3.2) * k;
      s.gravity = 24;
      s.life = 2 * s.vy / s.gravity;
      s.extra = surface.shape === Shape.Debris ? side * 12 : 0;
      s.w0 = surface.width * k;
      s.h0 = surface.height * k;
      s.w1 = s.w0 * 0.3;
      s.h1 = s.h0 * 0.3;
      s.color = surface.chip;
      s.color2 = surface.shade;
      s.white = 0;
      s.seed = this.rand();
      this.back.spawn(s, now);
    }
  }

  private erupt({ pos: { x, y }, radius }: GameEvents['explosion']): void {
    if (motionReduced(this.settings())) return;
    const now = fxTime(), s = this.spec;
    // The ring marks the actual blast. A fan of lava rises behind the
    // opponent, leaving the hit and the damage number in the foreground.
    reset(s, Shape.Ring, x, y);
    s.color = 0xffd22f;
    s.color2 = 0xff4318;
    s.white = 0;
    s.param = .09;
    s.w0 = s.h0 = .54;
    s.w1 = s.h1 = radius * 2;
    s.life = .32;
    this.back.spawn(s, now);
    for (let i = -6; i <= 6; i++) {
      reset(s, i % 2 ? Shape.Spark : Shape.Debris, x, y);
      s.color = i % 2 ? 0xffcf30 : 0xff6a19;
      s.color2 = 0x9e231a;
      s.vx = i * .96;
      s.vy = 10 - Math.abs(i) + (i % 2);
      s.gravity = 25;
      s.extra = i * 2;
      s.w0 = i % 2 ? .84 : .24;
      s.h0 = .18;
      s.w1 = s.h1 = .035;
      s.life = .56 - Math.abs(i) * .035;
      s.seed = this.rand();
      this.back.spawn(s, now);
    }
  }

  private onShoot(shot: GameEvents['shoot']): void {
    if (shot.color === undefined || shot.kind === 'slash' || motionReduced(this.settings())) return;
    const s = this.spec;
    reset(s, Shape.Ring, shot.pos.x, shot.pos.y);
    s.w0 = s.h0 = 0.18;
    s.w1 = 0.42;
    s.h1 = 0.6;
    s.param = 0.16;
    s.life = 0.14;
    s.color = vivid(shot.color);
    s.color2 = shot.color;
    s.white = 0;
    this.back.spawn(s, fxTime());
  }

  private onAttackStart(a: GameEvents['attackStart']): void {
    // Equipped swings carry their own ribbon on the moving hand.
    if (a.projectile || a.heldSweep) return;
    const now = fxTime();
    const s = this.spec;
    const step = clamp(a.combo, 0, 2);
    const index = a.branch === 'low' ? 3 : a.branch === 'air' ? 4 : step;
    const vertical = a.branch === 'rise' || a.branch === 'sky' || a.branch === 'dive' ? a.branch : undefined;
    const stroke = a.weapon || !a.fighterId ? undefined
      : vertical ? VERTICAL_STROKES[a.fighterId]?.[vertical] : STROKES[a.fighterId]?.[index];
    const radius = stroke?.[0] ?? [1.1, 1.3, 1.7][step]!;
    const start = stroke?.[1] ?? [1.2, -0.85, 1.9][step]!;
    const sweep = stroke?.[2] ?? [-1.9, 2.1, -2.8][step]!;
    const down = sweep < 0;
    reset(s, Shape.Arc, a.pos.x + a.facing * 0.15, a.pos.y + (stroke?.[3] ?? 0));
    // Facing left mirrors the arc: a negative width flips it and the start angle turns over.
    s.rot = a.facing === 1 ? start : -start;
    const w = radius * 2 * a.facing;
    const h = radius * 2 * (down ? -1 : 1);
    s.w0 = s.w1 = w;
    s.h0 = s.h1 = h;
    s.extra = 0.62;
    s.param = Math.abs(sweep);
    s.life = stroke ? 0.10 + .023 * s.param : 0.2;
    s.color = vivid(a.color);
    s.color2 = darken(s.color, 0.5);
    s.white = 0.5;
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
      s.color = this.surface?.dust ?? DUST;
      s.color2 = this.surface?.shade ?? DUST_SHADE;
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

  /**
   * Where to put a burst of radius `r` whose streaks and smoke reach `reach` back into the stage (along
   * the angle `back`): from where the fighter left the screen, moved in until all of it is on the
   * screen's clear part (CameraRig.safePoint). Where the clear part there is too small for it (a phone's
   * button corner), it is tried further along toward the middle of the view, and the first place it
   * fits is taken (or, if none, the one where most of it does).
   */
  private fit(pos: Vec2, dir: Vec2, back: number, r: number, reach: number): { x: number; y: number } {
    const start = this.edgePoint(pos, dir);
    const sx = start.x;
    const sy = start.y;
    const v = this.camera.viewRect();
    const mx = (v.left + v.right) / 2;
    const my = (v.top + v.bottom) / 2;
    const o = this.origin;
    const best = this.fitBest;
    best.score = -1;
    for (let step = 0; step <= FIT_STEPS; step += 1) {
      const t = step / FIT_STEPS;
      o.x = sx + (mx - sx) * t;
      o.y = sy + (my - sy) * t;
      for (let pass = 0; pass < 4; pass += 1) this.fitPass(o, back, r, reach, true);
      this.camera.safePoint(o.x, o.y, o);
      const score = this.fitPass(o, back, r, reach, false);
      if (score > best.score) {
        best.score = score;
        best.x = o.x;
        best.y = o.y;
      }
      if (score === FIT_POINTS) break;
    }
    o.x = best.x;
    o.y = best.y;
    return o;
  }

  /**
   * One pass over the points round a burst at `o`: with `move`, shifts `o` so each in turn comes onto the
   * clear part; without, counts how many already are.
   */
  private fitPass(o: { x: number; y: number }, back: number, r: number, reach: number, move: boolean): number {
    const p = this.fitPoint;
    let clear = 0;
    for (let i = 0; i < FIT_POINTS; i += 1) {
      const ring = i < FIT_ANGLES.length;
      const a = ring ? FIT_ANGLES[i]! : back + (i - FIT_ANGLES.length - 1) * 0.6;
      const d = ring ? r : reach;
      const x = o.x + Math.cos(a) * d;
      const y = o.y + Math.sin(a) * d;
      this.camera.safePoint(x, y, p);
      const dx = p.x - x;
      const dy = p.y - y;
      if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) clear += 1;
      if (move) {
        o.x += dx;
        o.y += dy;
      }
    }
    return clear;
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

/** Eight ways round a burst's ring, for fitting it on the screen. */
const FIT_ANGLES = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
/** Those and three toward the stage, where its streaks and smoke reach. */
const FIT_POINTS = FIT_ANGLES.length + 3;
/** Places tried from the screen's edge to the middle of the view. */
const FIT_STEPS = 12;

/** The way back into the stage from a knock-out that went along `dir` (straight down when it has none). */
function backAngle(dir: Vec2): number {
  return Math.hypot(dir.x, dir.y) > 1e-6 ? Math.atan2(-dir.y, -dir.x) : -Math.PI / 2;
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
