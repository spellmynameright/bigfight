/**
 * The showmanship around a fight: the opening splash and wide shot, the big
 * 3-2-1-GO!, a boss's arrival, name plate and the camera's look at it, wave
 * words, pickup names that fly to the fighter who took them, "2 LEFT" when a
 * stock is lost, the last KO's word, burst and camera look, the winner's
 * moment (line, card and confetti) and a lost fight's kind words. Each moment
 * sends a `showCue` as it lands, a place for its sound.
 *
 * View only. The fight screen builds it and calls `update` once per displayed
 * sim step with what the fight holds (`ShowFeed`), after the fight camera has
 * placed itself. Every moment is worked out again each frame from that state,
 * the fight frame and the seconds since its cause, so an online fight that is
 * rolled back loses a moment whose cause went away on the next shown frame.
 * Nothing here changes the sim, reads a clock or slows the game.
 *
 * Words are page elements that are written only when they visibly change, so
 * a quiet fight costs no page work; the burst is one quad and the confetti one
 * set of points in the scene.
 */
import * as THREE from 'three';
import { ATTACK_TOKENS } from '../config';
import { events as globalEvents, type EventBus, type GameEvents, type ShowCueId } from '../core/events';
import type { FighterStateName, LevelDef, PlatformDef, PowerupId } from '../data/types';
import { MODE_TUNING, type FightMode } from '../data/modes';
import { endlessStockBonus, waveTier } from '../match/waves';
import type { MatchModeId } from '../match/MatchConfig';
import { FEET_LOW_DESK, FEET_LOW_TOUCH, floorLine, steadyTarget, viewHeight, type CameraStage, type ViewRect } from '../render/CameraRig';
import { waveBanner } from '../ui/hud/readouts';
import { FlashGate } from '../render/fx/flashGate';
import { motionReduced, type FxSettings } from '../render/fx/viewSettings';
import { poseJump, poseKO, withBody, type Pose } from '../rigs/poses';
import { defeatOnFloor, personaFor } from '../rigs/motionLayer';
import {
  endlessWaveSub,
  endWord,
  bossBeatenLine,
  levelLine,
  lossLine,
  PICKUP_WORDS,
  slotColor,
  teamColor,
  winnerLine,
  type EndKind,
  type LossKind,
  type WinnerLine,
} from './copy';
import { free, held, holdBox, keep, placeBox, RectList, type Held, type Placement, type Rect } from './layout';
import { arrivalWeight, bossArrival, BOSS_ARRIVALS, BOSS_FLIES, showBow, showRaise, showReady, showVictory, RAISE_TIME } from './poses';
import { Confetti, CONFETTI_SECONDS, type ConfettiState } from './confetti';
import { Splash, splashSpec, type SplashBox } from './splash';
import { BURST_Z, ShowBurst, type BurstState } from './ShowBurst';
import { WinnerBurst, WINNER_BURST_REACH, WINNER_BURST_TALL, WINNER_BURST_Z, type WinnerBurstState } from './winnerBurst';
import {
  blendToward, closeShot, lookToward, SHOT_MAX_STEP, standsOver, stepToward, type CamPos, type CloseBand, type FeetLine, type ShotSubject,
} from './shots';
import { Sprite } from './sprite';
import { SeeThrough } from './thumbs';
import { findWearyMark } from '../render/WaveWearyMark';
import { forEachDrawnMark, type WarningShape } from '../render/warningMarks';
import { DangerRim, RIM_BEHIND } from '../render/dangerRim';
import {
  bossLookWeight,
  bossPlateLook,
  BOSS_PLATE_SECONDS,
  BURST_SECONDS,
  COUNT_END,
  COUNT_MARKS,
  countIndex,
  countLook,
  endWordLook,
  FRAME,
  DEFEAT_LANDS,
  endShotWeight,
  LOSS_WORDS_AT,
  livesLeftText,
  look,
  outNoticeText,
  lossLook,
  lossPanelLook,
  pickupLook,
  pickupTravel,
  PICKUP_SECONDS,
  tiredLook,
  TIRED_SECONDS,
  youTagOpacity,
  YOU_TEXT,
  TIRED_SUB,
  TIRED_TEXT,
  PLATE_AT,
  readyPoseTime,
  SPLASH_GONE,
  waveLook,
  WAVE_SECONDS,
  wideShotWeight,
  WINNER_AT,
  winnerPanelLook,
  winnerPlateLook,
  WORD_OUT,
  smooth,
  type Look,
} from './timeline';

/** A fighter as the show reads it (the sim's `Player` fits this). */
export interface ShowFighter extends ShotSubject {
  readonly state?: FighterStateName;
  readonly stocks: number;
  readonly isInvulnerable: boolean;
  readonly body: ShotSubject['body'] & { readonly grounded: boolean; readonly vel: { readonly x: number; readonly y: number } };
  readonly rig: ShowRig;
  readonly def: { readonly name: string; readonly palette: { readonly glow: number } };
  /** The fighter's whole picture (rig, shadow, trail): placed by the fight, hidden while it is out. */
  readonly group?: THREE.Object3D;
}

/**
 * What the show reads and turns on a fighter's rig. `root` is turned toward the camera for the end
 * beat (view only: the rig sets its own facing again every update); the hands and the weapon say how
 * high a raised arm reaches, so the words stay clear of it.
 */
export interface ShowRig {
  setPose(pose: Pose, blend: number): void;
  setFacing?(facing: 1 | -1): void;
  setShadow?(groundLocalY: number | null, airborneT: number): void;
  setGhostOpacity?(alpha: number): void;
  update?(dt: number): void;
  readonly root?: THREE.Object3D;
  readonly joints?: { readonly [name: string]: THREE.Object3D | undefined };
  readonly weaponSocket?: THREE.Object3D;
  /** How far the drawn body is already turned from side-on toward the camera (the rig's own stance), radians. */
  readonly drawnTurn?: number;
}

export interface ShowBoss extends ShotSubject {
  readonly bossId: string;
  readonly bossDef: { readonly name: string; readonly title: string; readonly palette: { readonly glow: number } };
  /** The boss's own state (`Fighter.state`): its arrival is posed only while it is not fighting yet. */
  readonly state: string;
  readonly body: ShotSubject['body'] & { readonly grounded: boolean };
  readonly rig: {
    setPose(pose: Pose, blend: number): void;
    update?(dt: number): void;
    setGhostOpacity?(alpha: number): void;
    setShadow?(groundLocalY: number | null, airborneT: number): void;
  };
  /** The boss's whole picture: a phone control over any of it goes see-through. */
  readonly group?: THREE.Object3D;
}

/** An enemy as the show reads it for its wind-up: the fight's own mob (a practice target has no brain). */
interface WindUpSubject extends ShotSubject {
  readonly brainState?: string;
  readonly facing?: number;
  readonly group?: THREE.Object3D;
}

export interface ShowSlot {
  readonly eliminated: boolean;
  readonly eliminationFrame: number;
  readonly respawnTimer: number;
}

/** What the fight holds this frame. The fight screen refills one of these every view step. */
export interface ShowFeed {
  /** The fight frame (`MatchState.frame`). */
  frame: number;
  /** The fight has ended (won or lost). */
  ended: boolean;
  won: boolean;
  /** Seconds left of the end beat, after a win or a loss. */
  endBeatLeft: number;
  timeUp: boolean;
  placements: readonly number[];
  slots: readonly ShowSlot[];
  players: readonly ShowFighter[];
  /** The level's boss once it has arrived (alive or beaten), else null. */
  boss: ShowBoss | null;
  bossDefeated: boolean;
  wavesCleared: number;
  /** Crates still in play, read only while a pickup's name is up. */
  crates: { readonly visibleCrates: readonly { readonly x: number; readonly y: number }[] } | null;
  /** Wave enemies: a lost fight's kind words keep clear of them, and a phone control goes see-through over them. */
  mobs: readonly ShotSubject[];
}

export function emptyFeed(): ShowFeed {
  return {
    frame: 0, ended: false, won: false, endBeatLeft: 0, timeUp: false, placements: [], slots: [], players: [],
    boss: null, bossDefeated: false, wavesCleared: 0, crates: null, mobs: [],
  };
}

export interface ShowFighterSetup {
  slot: number;
  characterId: string;
  nickname: string;
  teamId: number;
  cpuLevel?: number;
  /** The look the fighter wears; every picture of it wears it too. */
  skin?: string;
}

export interface ShowOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  stage: CameraStage & { readonly respawnPoint: { readonly x: number; readonly y: number }; readonly name: string };
  settings: () => FxSettings;
  touch: boolean;
  /** Starfall and Boss Rush: keep the action clear of the status strip during launches. */
  trackAction?: boolean;
  localSlot: number;
  mode: MatchModeId;
  fightMode?: FightMode;
  /** The fight's own name for its opening (a wild fight's), else the mode's or level's is used. */
  title?: string;
  level: LevelDef | null;
  fighters: readonly ShowFighterSetup[];
  /** Waves in the level, 0 when there is no last wave. */
  totalWaves: number;
  endless: boolean;
  /** Length of the end beat after a win, in seconds. */
  endBeat: number;
  /** Where a returning fighter drops in, left or right of the stage's respawn point. */
  respawnOffsetX: (slot: number) => number;
  bus?: EventBus;
  /** Page parent for the layer (default `#ui`). */
  parent?: HTMLElement | null;
  /** CSS-pixel size of the view (default the window). */
  viewport?: () => { width: number; height: number };
  /**
   * The fight camera's view of the fight plane this frame, without its shake: the show's moves are
   * eased against it, so the shake is never held back. Without it the camera's position stands in.
   */
  cameraView?: () => ViewRect | null;
}

export interface ShowDeps {
  /** A full-body picture of a fighter in its look, photographed from the live model. */
  fighterShot: (characterId: string, skin?: string) => string;
  /** A full-body picture of a boss, photographed from the live model. */
  bossShot: (bossId: string) => string;
  characterName: (characterId: string) => string;
}

/** Sizes in units of the view (1 unit = 1 px at 1920x1080), for the page layer. */
const COMPACT_HEIGHT = 540;
/** The ledge kept clear of the phone buttons: this far each way from the feet, this deep, and only this far below them (world units). */
const LEDGE_SPAN = 2.5;
const LEDGE_FACE = 0.7;
const LEDGE_DROP = 3;
/** Gap kept between a word and anything it must not cover, in CSS pixels. */
const GAP = 10;
/** In the close shot with no HUD below, this share of the view stays floor under the fighters' feet, where the confetti lands. */
export const CLOSE_GROUND = 0.08;
/** How finely a word's pop is cut back when it has no room to grow. */
const POP_STEP = 0.02;
/** Seconds a boss plate is up before a taken spot makes it leave rather than move. */
const PLATE_READ = 1.2;
/** Frames late a moment may first be seen and still send its cue. */
const CUE_LATE = 30;
/** When the splash lands (its panels meet), and when the end beat's line lands, for their cues. */
const SPLASH_CUE = 10;
const DROP_KEYS = ['drop0', 'drop1', 'drop2', 'drop3'];
/** The boss states an arrival may pose: not yet fighting. */
const ARRIVAL_STATES: ReadonlySet<string> = new Set(['idle', 'fall', 'jump', 'landing']);
/** Share of the view's width a long line may take before it is scaled down to fit. */
const LINE_ROOM = 0.94;
/**
 * Where a fighter's front ends up for the end beat: this far off the camera's line (radians, 25
 * degrees), a three-quarter front view, whatever the rig's own stance had already turned it. As a
 * turn from side-on, which is how the rig reads its own (`drawnTurn`).
 */
export const END_FRONT = (25 * Math.PI) / 180;
export const END_TURN = Math.PI / 2 - END_FRONT;
/** Seconds the turn takes, eased, so it never pops. */
export const TURN_SECONDS = 0.35;
/** Into the end beat, when the winners (and the others with them) start to turn: on the camera's way to them. */
export const TURN_AT = 0.45;
/** Into a lost fight's beat, when the player turns to the camera for their bow. */
export const LOSS_TURN_AT = 0.12;
/** The win move is held from this many seconds in, at its peak (the victory study holds from 0.9 s to 1.9 s). */
const VICTORY_HOLD = 1.5;
/** A lost fight's player already out of it stands back on the stage this far in front of the fight's plane. */
const STAND_Z = 0.6;
/** Above a wrist, the hand itself and a little room (world units). */
const HAND_ROOM = 0.15;
/**
 * A winner still in the air with no floor under them (or not down by their moment) is drawn held
 * there, a leap at its top, rather than falling on (the fight lets them fall: nobody is knocked out
 * once it is over). Their drawn place glides to a stop over this many seconds from where it was, at
 * most `HOLD_DRIFT` from it (world units), and the leap blends in over `HOLD_BLEND` seconds.
 */
const HOLD_EASE = 0.12;
const HOLD_DRIFT = 1.2;
const HOLD_BLEND = 0.25;
/** The held leap: the rig's jump at its top, still rising a little. */
const LEAP_VY = 3;
/** Two or more winners on one floor gather this far apart (between their bodies, world units). */
const GATHER_GAP = 0.45;
/** In the close shot the end line may shrink to this share of its size to leave the winner room. */
const WORD_MIN = 0.55;
/** How fast a beaten boss drops to the floor it falls on (world units per second squared; view only). */
const BOSS_DROP = 34;
/** A ring-out's mark at the edge of the view: its radius as a share of the view's height, plus more for a harder launch. */
const RING_OUT_SIZE = 0.12;
const RING_OUT_GROW = 0.1;
/** Launch speeds (world units per second) from a plain ring-out to the hardest. */
const RING_OUT_SLOW = 12;
const RING_OUT_FAST = 40;
/** A ring-out ended the fight when it came at most this many frames before the end. */
const RING_OUT_FRAMES = 3;
/** The winner's burst reaches at least this share of the view's height. */
const WINNER_BURST_FILL = 0.74;
/** A boss beaten in the air drops at most this far below where it was beaten before it lands. */
const BOSS_DROP_MAX = 30;

/** Where the end beat draws one fighter: its own place, or held in a leap, or gathered with the other winners. View only. */
interface Staged {
  /** What the camera and the words read: the drawn place and the body's size. */
  readonly subject: { alive: boolean; body: { pos: { x: number; y: number }; height: number; halfW: number } };
  /** End-beat age the hold began at, or -1. */
  heldAt: number;
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  /** The group's place was written this frame (and is put back by the fight's own next step). */
  moved: boolean;
}

/** The ring-out that ended the fight: where they left, in which colour, how hard. */
interface RingOut {
  frame: number;
  /** The fighter's slot, or -1 for an enemy. */
  slot: number;
  x: number;
  y: number;
  color: number;
  speed: number;
  /** The view's edge where they left, pinned when the end beat starts (NDC). */
  ndcX: number;
  ndcY: number;
  pinned: number;
}

interface Word {
  sprite: Sprite;
  text: HTMLElement;
  sub: HTMLElement;
  /** Shown text, sub line and modifier class, as last written. */
  shownText: string;
  shownSub: string;
  mod: string;
  /** Untransformed size in CSS pixels, measured after the text or the view changes. */
  w: number;
  h: number;
  /** Scale that keeps a long line inside the view (1 for words that never need it). */
  fit: number;
  /** The word may be scaled down to fit the view's width. */
  fits: boolean;
  dirty: boolean;
  /** Where the word sits while it is up. */
  held: Held;
}

const MODS = ['is-end', 'is-wave', 'is-wait', 'is-go', 'is-over'] as const;

/** Take a word off screen; it picks a fresh spot the next time it shows. */
function hide(word: Word): void {
  word.sprite.place(0, 0, 0, 1);
  word.held.on = false;
}

interface Pickup {
  id: PowerupId;
  x: number;
  y: number;
  slot: number;
  frame: number;
}

export class ShowDirector {
  private readonly opts: ShowOptions;
  private readonly deps: ShowDeps;
  private readonly bus: EventBus;
  private readonly root: HTMLElement;
  private readonly burst: ShowBurst;
  private readonly burstState: BurstState = { age: -1, life: BURST_SECONDS, x: 0, y: 0, radius: 1, strength: 0, moving: true, color: 0xffffff };
  private readonly flashGate = new FlashGate();
  private readonly seeThrough: SeeThrough | null;
  private readonly unsubs: (() => void)[] = [];

  private readonly splash: Splash;
  private readonly count: Word;
  private readonly word: Word;
  /** The big line of the end beat: the winner ("YOU WIN!") or a lost fight's kind words. */
  private readonly plate: Word;
  /** The end beat's pictures: the winner's (a team's) or the player's, one card per fighter. */
  private readonly winPanel: Word;
  private readonly winCards: HTMLElement[] = [];
  private readonly confetti: Confetti;
  private readonly confettiState: ConfettiState = {
    age: -1, x: 0, y: 0, spread: 1, color: 0xffffff, moving: true, floorY: -1e4, floorLeft: 0, floorRight: 0,
  };
  private readonly winnerBurst: WinnerBurst;
  private readonly winnerBurstState: WinnerBurstState = { age: -1, x: 0, y: 0, radius: 1, color: 0xffffff, moving: true };
  /** Per fighter: the facing the rig last set and the turn written over it for the end beat (view only). */
  private readonly turnBase: number[] = [];
  private readonly turnWritten: number[] = [];
  /** Where the end beat draws each fighter (view only). */
  private readonly staged: Staged[] = [];
  /** The last fighter or enemy rung out, for the mark at the edge of the view where they left. */
  private readonly ringOut: RingOut = { frame: -1, slot: -1, x: 0, y: 0, color: 0xffffff, speed: 0, ndcX: 0, ndcY: 0, pinned: -1 };
  private lastMobs: readonly ShotSubject[] = [];
  /** A beaten boss staged for its fall: where it fell from, the floor it lands on and when it lands. */
  private bossStaged = false;
  private bossX = 0;
  private bossY0 = 0;
  private bossFloor = 0;
  private bossLands = 0;
  private readonly bossBody = { pos: { x: 0, y: 0 }, height: 1, halfW: 0.5 };
  private readonly bossSubject: ShotSubject = { alive: true, body: this.bossBody };
  /** The phone controls' see-through is worked out on every other frame. */
  private thumbFrame = 0;
  /** A boss winding up: the rim around it in the danger colour, from the marks it drew this frame. */
  private readonly dangerRim = new DangerRim();
  /** Enemies winding up (at most `ATTACK_TOKENS` at once): the same rim round each, kept on its enemy until it strikes. */
  private readonly enemyRims = Array.from({ length: ATTACK_TOKENS }, () => ({ rim: new DangerRim(RIM_BEHIND), owner: null as WindUpSubject | null }));
  private marks: readonly WarningShape[] = [];
  private markCount = 0;
  /** A lost fight's player, stood back on the stage for their bow when their fighter is already out (view only). */
  private standOn = false;
  private standX = 0;
  private standY = 0;
  private readonly standBody = { pos: { x: 0, y: 0 }, height: 1, halfW: 0.4 };
  private readonly standSubject: ShotSubject = { alive: true, body: this.standBody };
  private lossSubject: ShotSubject | null = null;
  /** Per fighter: the highest its head, hands or weapon have reached in the end beat (world units). */
  private readonly reachTops: number[] = [];
  /** Per fighter: the highest the tip of what it holds up has reached in the end beat, above its feet (world units). */
  private readonly heldTops: number[] = [];
  /** This frame, per fighter in `this.winners`: how high what it holds up reaches (world units). */
  private readonly helds: number[] = [];
  private readonly heldBox = new THREE.Box3();
  private readonly bossPlate: Word;
  private readonly pickup: Word;
  /** "YOU'RE OUT!" while the player is out and the fight goes on, and who it was made for. */
  private readonly outNotice: Word;
  private outKey = '';
  private readonly stillFighting: string[] = [];
  /** "TIRED! EASY TO LAUNCH" over the fight's first tired enemy: when it first showed, and over whom. */
  private readonly tired: Word;
  private readonly you: Word;
  private tiredFrame = -1;
  private tiredRoot: THREE.Object3D | null = null;
  private readonly tiredAt = new THREE.Vector3();
  private readonly lifeTags: Word[] = [];
  private readonly cardTags: Word[] = [];

  // Scratch, reused every frame.
  private readonly look: Look = { opacity: 0, scale: 1, lift: 0 };
  private readonly place: Placement = { x: 0, y: 0, scale: 1, clear: true };
  private readonly avoid = new RectList();
  /** The boxes of the words already drawn this frame: a word drawn later keeps clear of them. */
  private readonly taken = new RectList();
  /** Which of the fighter boxes is the player's own fighter, or -1. */
  private localRect = -1;
  private readonly hudRects = new RectList();
  private readonly statusPanels = new Map<HTMLElement, Rect>();
  private readonly actionRects = new RectList();
  private statusBottom = 0;
  private bossBarUp = false;
  private readonly fighterRects = new RectList();
  /** Wave enemies' boxes, made only while the kind words look for a spot. */
  private readonly crowdRects = new RectList();
  private readonly behindRects = new RectList();
  private readonly markBox = new RectList();
  private readonly ledge: Rect = { l: 0, t: 0, r: 0, b: 0 };
  /** The opening splash is up this frame. */
  private splashUp = false;
  /** The end beat's close shot is on screen this frame (the fighters stand in for their cards). */
  private closeUp = false;
  private readonly v = new THREE.Vector3();
  private readonly pos: CamPos = { x: 0, y: 0, z: 0 };
  private readonly target: CamPos = { x: 0, y: 0, z: 0 };
  /**
   * The in-fight shots' offset from the fight camera last frame, and where that camera stood without
   * its shake: the drawn view is eased from them (`easeMoves`). `eased` false: nothing to ease from.
   */
  private readonly offset: CamPos = { x: 0, y: 0, z: 0 };
  private readonly fightCam: CamPos = { x: 0, y: 0, z: 0 };
  private eased = false;
  /** Standing fighters' feet stay over this line in a show shot, as the fight camera keeps them (null: the stage has no floor line). */
  private readonly feetLine: FeetLine | null;
  /** Where the close shot stands the fighters (shares of the view's height), and the end line's centre above them (px). */
  private readonly band: CloseBand = { top: 0, bottom: 1 };
  private bandWordY = 0;
  /** The top of the room the end line has in the close shot (below any HUD over it), CSS pixels. */
  private bandTopEdge = 0;
  /** The highest the framed fighters reach this frame (world), and where that is on the page (CSS pixels). */
  private shotTop = 0;
  private shotX = 0;
  /** How high a weapon held up reaches: the words keep clear of it too, though the camera frames only the hands. */
  private heldTop = Number.NEGATIVE_INFINITY;
  private reachPx = 0;
  /** The end line's size in the close shot, so it stands clear over a raised hand. */
  private wordShrink = 1;
  private readonly subjects: (ShotSubject | null)[] = [];
  private readonly winners: ShotSubject[] = [];
  private readonly line: WinnerLine = { text: '', sub: '', color: '' };

  private width = 0;
  private height = 0;
  private su = 1;
  private compact = false;
  private hudAge = Number.POSITIVE_INFINITY;
  private voiced = -1;

  // When a cause was first seen (fight frame), for moments the sim keeps no clock for.
  private bossFrame = -1;
  /** The boss plate's age when it left early because its spot was taken, or -1. */
  private plateCut = -1;
  private waveShown = 0;
  private waveFrame = -1;
  private waveText = '';
  private waveSub = '';
  /** The fight frame the boss first stood on the ground after arriving, or -1. */
  private bossLanded = -1;
  private burstStarted = false;
  private burstStrength = 0;
  private pickupNow: Pickup | null = null;
  private readonly pickupSlot: Pickup = { id: 'healOrb', x: 0, y: 0, slot: 0, frame: 0 };
  private readonly wasAlive: boolean[] = [];
  private readonly backFrame: number[] = [];

  constructor(opts: ShowOptions, deps: ShowDeps) {
    this.opts = opts;
    this.deps = deps;
    this.bus = opts.bus ?? globalEvents;
    const floor = floorLine(opts.stage);
    this.feetLine = floor === null ? null : { floor, low: opts.touch ? FEET_LOW_TOUCH : FEET_LOW_DESK };
    const parent = opts.parent === undefined ? document.getElementById('ui') : opts.parent;
    this.root = document.createElement('div');
    this.root.className = `sh${opts.touch ? ' sh--touch' : ''}`;
    if (opts.trackAction) this.root.classList.add('sh--track');
    this.root.setAttribute('aria-hidden', 'true');
    parent?.appendChild(this.root);

    // The opening's pictures are made here, once, before the countdown starts.
    this.splash = new Splash(this.root, splashSpec({
      mode: opts.mode,
      fightMode: opts.fightMode,
      title: opts.title,
      level: opts.level,
      stageName: opts.stage.name,
      fighters: opts.fighters,
      localSlot: opts.localSlot,
    }, { fighter: deps.fighterShot, boss: deps.bossShot, name: deps.characterName }));
    this.count = this.makeWord('sh-count');
    this.word = this.makeWord('sh-word');
    this.plate = this.makeWord('sh-plate');
    this.plate.fits = true;
    this.winPanel = this.buildWinPanel();
    this.bossPlate = this.makeWord('sh-boss');
    this.pickup = this.makeWord('sh-pick');
    this.outNotice = this.makeWord('sh-out');
    this.tired = this.makeWord('sh-tired');
    this.you = this.makeWord('sh-you');
    const me = opts.fighters[opts.localSlot];
    this.you.sprite.color(me ? (opts.mode === 'teams' ? teamColor(me.teamId) : slotColor(me.slot)) : '#ffffff');
    for (let i = 0; i < opts.fighters.length; i += 1) {
      const setup = opts.fighters[i]!;
      const color = opts.mode === 'teams' ? teamColor(setup.teamId) : slotColor(setup.slot);
      const life = this.makeWord('sh-life');
      life.sprite.color(color);
      this.lifeTags.push(life);
      const tag = this.makeWord('sh-cardtag');
      tag.sprite.color(color);
      this.cardTags.push(tag);
      this.wasAlive.push(true);
      this.backFrame.push(-1);
      this.staged.push({
        subject: { alive: false, body: { pos: { x: 0, y: 0 }, height: 1, halfW: 0.4 } },
        heldAt: -1, x0: 0, y0: 0, dx: 0, dy: 0, moved: false,
      });
    }

    this.burst = new ShowBurst(opts.scene);
    this.confetti = new Confetti(opts.scene);
    this.winnerBurst = new WinnerBurst(opts.scene);
    this.seeThrough = opts.touch ? new SeeThrough() : null;
    this.unsubs.push(this.bus.on('powerup', (e) => this.onPowerup(e)));
    this.unsubs.push(this.bus.on('ko', (e) => this.onKo(e)));
    this.unsubs.push(this.bus.on('warningMarks', (e) => {
      this.marks = e.shapes;
      this.markCount = e.count;
    }));
    this.resize();
  }

  dispose(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
    this.seeThrough?.dispose();
    for (const el of this.statusPanels.keys()) el.classList.remove('fh--behind');
    this.dangerRim.dispose();
    for (const e of this.enemyRims) e.rim.dispose();
    this.burst.dispose();
    this.confetti.dispose();
    this.winnerBurst.dispose();
    this.root.remove();
  }

  /** Once per displayed sim step, after the fight camera has placed itself. */
  update(_dt: number, feed: ShowFeed): void {
    this.resize();
    const settings = this.opts.settings();
    const reduced = motionReduced(settings);
    const cameraMoves = !reduced && settings.camera !== 'steady';
    const frame = feed.frame;

    // Causes, from the state the fight holds now.
    if (!feed.boss) this.bossFrame = -1;
    else if (this.bossFrame < 0) this.bossFrame = frame;
    const bossAge = this.bossFrame < 0 ? -1 : (frame - this.bossFrame) * FRAME;
    // A boss that arrives during the countdown gets its plate once GO! is gone: one big word at a time.
    const plateFrom = Math.max(this.bossFrame, COUNT_END);
    const plateAge = this.bossFrame < 0 || frame < plateFrom ? -1 : (frame - plateFrom) * FRAME;
    // The end beat's clock is the fight's own (`endBeatLeft`), for a win and for a loss.
    // Whole fight frames: the beat's timer counts down in float steps that drift off the frame.
    const endAge = feed.ended ? Math.max(0, Math.round((this.opts.endBeat - feed.endBeatLeft) * 60) / 60) : -1;
    const winAge = feed.won ? endAge : -1;
    const lossAge = feed.won ? -1 : endAge;
    if (endAge < 0 && this.reachTops.length > 0) this.reachTops.length = 0;
    if (endAge < 0 && this.heldTops.length > 0) this.heldTops.length = 0;
    this.trackWaves(feed);
    this.trackPickup(feed);
    this.trackTired(frame);

    this.lossSubject = this.standInLoss(feed, lossAge, _dt, reduced);
    // Where each fighter (and a beaten boss) is drawn for the end beat, before anything reads it.
    this.stage(feed, winAge);
    this.stageBoss(feed, winAge, _dt);
    // Poses and turns before the camera, so a close shot frames this frame's raised hands.
    this.poses(feed, frame, winAge, lossAge, bossAge);
    this.face(feed, winAge, lossAge);
    // Camera next, so everything placed on the page matches this frame's view.
    this.shoot(feed, frame, bossAge, winAge, lossAge, cameraMoves, reduced, settings.camera === 'steady', _dt);
    this.projectFighters(feed);

    const anyUp = frame < SPLASH_GONE + 90 || plateAge >= 0 && plateAge < BOSS_PLATE_SECONDS || endAge >= 0
      || this.waveFrame >= 0 || this.pickupNow !== null || this.anyLifeTag(feed, frame) || this.isOut(feed)
      || this.tiredFrame >= 0 && (frame - this.tiredFrame) * FRAME < TIRED_SECONDS;
    this.hudAge += 1;
    const bossBarUp = !!feed.boss?.alive;
    const layoutChanged = this.opts.trackAction && (this.hudAge === Infinity || bossBarUp !== this.bossBarUp);
    if (layoutChanged || (anyUp && this.hudAge > 20)) this.readHud();
    this.bossBarUp = bossBarUp;
    if (this.opts.trackAction) this.clearAction(feed);

    this.taken.clear();
    this.drawCountdown(frame, reduced);
    this.drawBossPlate(feed, plateAge, reduced);
    this.drawCentreWord(feed, frame, winAge, lossAge, reduced);
    this.drawPlate(feed, winAge, lossAge, reduced);
    this.drawPickup(feed, frame, reduced);
    this.drawLives(feed, frame);
    this.drawOut(feed);
    this.drawTired(frame, reduced);
    this.drawYou(feed, frame);
    this.drawBurst(feed, winAge, reduced, settings.flashes);
    this.drawConfetti(feed, winAge, reduced);
    this.drawWinnerBurst(feed, winAge, reduced || !settings.flashes);
    // A button over the splash goes see-through too, so the splash reads whole on a phone.
    if (this.splashUp) {
      const b = this.splashBox;
      this.fighterRects.push(b.l, b.t, b.r, b.b);
    }
    // On every other frame: a control fades over a third of a second, so one frame later is never seen.
    this.thumbFrame += 1;
    if (this.seeThrough && (this.thumbFrame & 1) === 0) {
      this.seeThrough.update(this.thumbRects(feed), this.width, this.height, this.localLedge(feed));
    }
    this.seeThrough?.quiet(this.splashUp);
    // The marks are sent on each frame the boss draws them; none sent this frame, none up.
    const boss = feed.boss;
    this.dangerRim.update(boss?.alive ? boss.group ?? null : null, this.marks, this.markCount, !reduced, _dt);
    this.markCount = 0;
    this.drawEnemyWindUps(feed, !reduced, _dt);
    this.cues(frame, bossAge, winAge, lossAge);
  }

  /**
   * An enemy winding up keeps its own colours (the tint is a light wash) and wears the danger rim, swelling on
   * its front, where the hit comes out, until it strikes. View only.
   */
  private drawEnemyWindUps(feed: ShowFeed, moving: boolean, dt: number): void {
    const rims = this.enemyRims;
    const mobs = feed.mobs as readonly WindUpSubject[];
    const winding = (m: WindUpSubject | null): boolean => !!m && m.alive && m.brainState === 'windup' && !!m.group?.visible && !feed.ended;
    for (const e of rims) if (e.owner && (!winding(e.owner) || !mobs.includes(e.owner))) e.owner = null;
    for (const m of mobs) {
      if (!winding(m) || rims.some((e) => e.owner === m)) continue;
      const free = rims.find((e) => e.owner === null);
      if (free) free.owner = m;
    }
    for (const e of rims) {
      const m = e.owner;
      if (!m) {
        e.rim.updateAt(null, 0, 0, moving, dt);
        continue;
      }
      const b = m.body;
      e.rim.updateAt(m.group ?? null, b.pos.x + (m.facing ?? 1) * (b.halfW + 0.6), b.pos.y + b.height * 0.5, moving, dt);
    }
  }

  // ---------------------------------------------------------------------------
  // Places for sound
  // ---------------------------------------------------------------------------

  /** The cause frame each cue was last sent for (per fighter for drop-ins), so each moment sends once. */
  private readonly cued = new Map<string, number>();

  /**
   * One `showCue` for each moment as it lands. A moment is known by the fight
   * frame its cause began, so the same moment seen again (a rolled-back fight
   * shown again) never sends twice; one first seen late still sends, up to
   * half a second after it began.
   */
  private cues(frame: number, bossAge: number, winAge: number, lossAge: number): void {
    this.cue('splash', 'splash', SPLASH_CUE, frame);
    this.cue('slam', 'go', COUNT_MARKS[COUNT_MARKS.length - 1]!.at, frame);
    if (winAge >= 0) {
      const start = frame - Math.round(winAge * 60);
      if (this.bossStaged) {
        // No word over a beaten boss's fall: its landing, and its name with it.
        const lands = start + Math.round(this.bossLands * 60);
        this.cue('bossDown', 'bossDown', lands, frame);
        this.cue('winner', 'winner', lands, frame);
      } else {
        this.cue('slam', 'end', start, frame);
        this.cue('winner', 'winner', start + Math.round(PLATE_AT * 60), frame);
      }
      if (this.burstState.age >= 0 && this.rungOutNow) this.cue('ringOut', 'ringOut', start, frame);
    }
    if (lossAge >= 0) this.cue('loss', 'loss', frame - Math.round(lossAge * 60) + Math.round(LOSS_WORDS_AT * 60), frame);
    if (this.waveFrame >= 0) this.cue('word', 'wave', this.waveFrame, frame);
    if (this.pickupNow) this.cue('word', 'pickup', this.pickupNow.frame, frame);
    if (bossAge >= 0) this.cue('bossArrive', 'boss', this.bossFrame, frame);
    for (let i = 0; i < this.backFrame.length; i += 1) {
      const back = this.backFrame[i]!;
      if (back >= 0) this.cue('dropIn', DROP_KEYS[i] ?? `drop${i}`, back, frame);
    }
  }

  private cue(id: ShowCueId, key: string, start: number, frame: number): void {
    if (frame < start || frame - start > CUE_LATE || this.cued.get(key) === start) return;
    this.cued.set(key, start);
    this.bus.emit('showCue', { id });
  }

  // ---------------------------------------------------------------------------
  // Causes
  // ---------------------------------------------------------------------------

  /** The last wave announcement as one line, for checks that read what the player was told. */
  get waveLine(): string {
    return this.waveSub ? `${this.waveText} - ${this.waveSub}` : this.waveText;
  }

  private trackWaves(feed: ShowFeed): void {
    const cleared = feed.wavesCleared;
    if (cleared < this.waveShown) {
      // Rolled back past a cleared wave: its word goes.
      this.waveShown = cleared;
      this.waveFrame = -1;
      return;
    }
    if (cleared > this.waveShown) {
      this.waveShown = cleared;
      const total = this.opts.totalWaves;
      const next = cleared + 1;
      if (!feed.ended && (total === 0 || next <= total)) {
        this.waveFrame = feed.frame;
        this.waveText = waveBanner(next, total > 0 ? total : null);
        const group = this.opts.endless && next % MODE_TUNING.endless.groupEvery === 0;
        this.waveSub = this.opts.endless
          ? endlessWaveSub(group, endlessStockBonus(cleared), waveTier(next) !== waveTier(cleared)) : '';
      } else {
        this.waveFrame = -1;
      }
    }
    if (this.waveFrame >= 0 && ((feed.frame - this.waveFrame) * FRAME >= WAVE_SECONDS || feed.ended)) this.waveFrame = -1;
  }

  private onPowerup(e: GameEvents['powerup']): void {
    const players = this.lastPlayers;
    if (!players) return;
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < players.length; i += 1) {
      const p = players[i]!;
      if (!p.alive) continue;
      const dx = p.body.pos.x - e.pos.x;
      const dy = p.body.pos.y + p.body.height * 0.5 - e.pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return;
    const slot = this.pickupSlot;
    slot.id = e.id;
    slot.x = e.pos.x;
    slot.y = e.pos.y;
    slot.slot = best;
    slot.frame = this.lastFrame;
    this.pickupNow = slot;
  }

  private lastPlayers: readonly ShowFighter[] | null = null;
  private lastFrame = 0;

  private trackPickup(feed: ShowFeed): void {
    this.lastPlayers = feed.players;
    this.lastMobs = feed.mobs;
    this.lastFrame = feed.frame;
    const p = this.pickupNow;
    if (!p) return;
    const age = (feed.frame - p.frame) * FRAME;
    const taker = feed.players[p.slot];
    if (age < 0 || age >= PICKUP_SECONDS || !taker || !taker.alive || this.crateBack(feed, p)) this.pickupNow = null;
  }

  /** The crate this pickup came from is in play again: the pickup was rolled back. */
  private crateBack(feed: ShowFeed, p: Pickup): boolean {
    const crates = feed.crates?.visibleCrates;
    if (!crates) return false;
    for (let i = 0; i < crates.length; i += 1) {
      const c = crates[i]!;
      if (Math.abs(c.x - p.x) < 0.05 && Math.abs(c.y - p.y) < 0.6) return true;
    }
    return false;
  }

  private anyLifeTag(feed: ShowFeed, frame: number): boolean {
    for (let i = 0; i < feed.players.length; i += 1) if (this.lifeState(feed, i, frame) !== 0) return true;
    return false;
  }

  /** 0 nothing, 1 waiting to come back, 2 just back. */
  private lifeState(feed: ShowFeed, slot: number, frame: number): number {
    const p = feed.players[slot];
    const s = feed.slots[slot];
    if (!p || !s || feed.ended) return 0;
    if (!p.alive) return !s.eliminated && s.respawnTimer > 0 && p.stocks > 0 ? 1 : 0;
    const back = this.backFrame[slot]!;
    return back >= 0 && p.isInvulnerable && (frame - back) * FRAME < 1.6 ? 2 : 0;
  }

  // ---------------------------------------------------------------------------
  // Camera
  // ---------------------------------------------------------------------------

  private shoot(
    feed: ShowFeed, frame: number, bossAge: number, winAge: number, lossAge: number, moves: boolean, reduced: boolean, steady: boolean,
    dt: number,
  ): void {
    const camera = this.opts.camera;
    this.closeUp = false;
    if (!moves) this.eased = false;
    // The end beat's shot is kept with reduced motion too (as one cut, when the camera would have
    // arrived); only a camera told to stay still keeps the fight's own view.
    const endShot = !steady && (winAge >= 0 || lossAge >= 0);
    if (!moves && !endShot) {
      camera.updateMatrixWorld();
      return;
    }
    const pos = this.pos;
    pos.x = camera.position.x;
    pos.y = camera.position.y;
    pos.z = camera.position.z;
    const fov = camera.fov;
    const aspect = camera.aspect || 1;

    if (moves) {
      const subjects = this.subjects;
      subjects.length = 0;
      for (let i = 0; i < feed.players.length; i += 1) subjects.push(feed.players[i]!);
      const wide = wideShotWeight(frame);
      if (wide > 0) {
        const t = steadyTarget(this.opts.stage, fov, aspect, this.opts.touch);
        this.target.x = t.x;
        this.target.y = t.y;
        this.target.z = Math.max(t.dist, pos.z);
        blendToward(pos, this.target, wide);
      }
      const boss = feed.boss;
      if (boss && boss.alive && bossAge >= 0) {
        const w = bossLookWeight(bossAge);
        if (w > 0) {
          subjects.push(boss);
          const b = boss.body;
          lookToward(this.target, pos, b.pos.x, b.pos.y + b.height * 0.5, 0.5, 1.15, subjects, fov, aspect, this.feetLine);
          blendToward(pos, this.target, w);
        }
      }
      this.easeMoves(pos, subjects, fov, dt);
    }

    if (endShot) {
      const age = winAge >= 0 ? winAge : lossAge;
      const w = endShotWeight(age, reduced);
      if (w > 0 && this.endShot(feed, winAge, fov, aspect)) {
        blendToward(pos, this.target, w);
        // The fight is decided: the held shot is still. The shake's kick went with the blend above; its
        // turn of the camera fades the same way, so a ring-out's slam settles as the camera arrives.
        const still = 1 - Math.min(1, w);
        camera.rotation.set(camera.rotation.x * still, camera.rotation.y * still, camera.rotation.z * still);
        this.closeUp = true;
      }
    }

    if (pos.x !== camera.position.x || pos.y !== camera.position.y || pos.z !== camera.position.z) {
      camera.position.set(pos.x, pos.y, pos.z);
    }
    camera.updateMatrixWorld();
    if (this.closeUp) {
      const v = this.v.set(this.shotX, Math.max(this.shotTop, this.heldTop), this.shotDepth).project(camera);
      this.reachPx = (1 - v.y) * 0.5 * this.height;
    }
  }

  /**
   * The in-fight shots (the opening's wide view, the look at an arriving boss) as drawn: `pos`, where
   * they would put the camera, is eased so the view moves no more in a frame than the fight camera's own
   * limit outside its shake (`SHOT_MAX_STEP`), and lowered where it would put a standing fighter's feet
   * under the line the fight camera keeps them over. The first frame the show moves the camera is a cut.
   */
  private easeMoves(pos: CamPos, subjects: readonly (ShotSubject | null)[], fov: number, dt: number): void {
    const camera = this.opts.camera;
    const view = this.opts.cameraView?.() ?? null;
    const cx = view && view.right > view.left ? (view.left + view.right) / 2 : camera.position.x;
    const cy = view && view.top > view.bottom ? (view.bottom + view.top) / 2 : camera.position.y;
    const cz = camera.position.z;
    const off = this.offset;
    const was = this.fightCam;
    let ox = pos.x - camera.position.x;
    let oy = pos.y - camera.position.y;
    let oz = pos.z - camera.position.z;
    if (this.eased) {
      // The drawn view's limit is measured on the view as drawn; the fight camera's own, on its own view.
      const k = Math.max(0, dt) * 60;
      const across = viewHeight(was.z + off.z, fov) * SHOT_MAX_STEP * k;
      const depth = (was.z + off.z) * SHOT_MAX_STEP * k;
      const camAcross = viewHeight(was.z, fov) * SHOT_MAX_STEP * k;
      const camDepth = was.z * SHOT_MAX_STEP * k;
      ox = stepToward(ox, off.x, cx - was.x, across, camAcross);
      oy = stepToward(oy, off.y, cy - was.y, across, camAcross);
      oz = stepToward(oz, off.z, cz - was.z, depth, camDepth);
    }
    // Feet over their line, from the view as it is drawn (the fight camera's own place keeps them there).
    const line = this.feetLine;
    if (line) {
      let low = Number.POSITIVE_INFINITY;
      for (let i = 0; i < subjects.length; i += 1) {
        const s = subjects[i];
        if (s && s.alive && standsOver(line, s.body.pos.y)) low = Math.min(low, s.body.pos.y);
      }
      if (Number.isFinite(low)) {
        // At the drawn distance, and never worse than the fight camera's own place (a fighter it has let under).
        const h = viewHeight(cz + oz, fov);
        const own = viewHeight(cz, fov);
        const most = low + h / 2 - line.low * h + Math.max(0, cy - (low + own / 2 - line.low * own));
        if (cy + oy > most) oy = most - cy;
      }
    }
    off.x = ox;
    off.y = oy;
    off.z = oz;
    was.x = cx;
    was.y = cy;
    was.z = cz;
    this.eased = true;
    pos.x = camera.position.x + ox;
    pos.y = camera.position.y + oy;
    pos.z = camera.position.z + oz;
  }

  /**
   * Where the end beat's held close shot stands, into `this.target`: the winners (as they are drawn:
   * held in a leap or gathered), a beaten boss through its fall, or after a loss the player. False
   * when there is nobody to frame.
   */
  private endShot(feed: ShowFeed, winAge: number, fov: number, aspect: number): boolean {
    const band = this.closeBand();
    let ok: boolean;
    let tops: readonly number[] | undefined;
    let depth = 0;
    if (winAge >= 0 && this.bossStaged) {
      this.winners.length = 0;
      this.winners.push(this.bossSubject);
      ok = closeShot(this.target, this.winners, fov, aspect, band);
    } else if (winAge >= 0) {
      ok = this.collectWinners(feed) > 0;
      tops = ok ? this.winnerTops(feed) : undefined;
      ok &&= closeShot(this.target, this.winners, fov, aspect, band, tops);
    } else {
      const me = this.lossSubject;
      if (!me) return false;
      this.winners.length = 0;
      this.winners.push(me);
      // Keep room for the full recovery, without moving the camera as the fighter stands.
      const returning = me === this.standSubject;
      tops = this.winnerTops(feed);
      // The returning fighter can lift what they hold directly under the message.
      if (returning) tops = this.helds;
      depth = returning ? STAND_Z : 0;
      ok = closeShot(this.target, this.winners, fov, aspect, band, tops, depth);
    }
    if (!ok) return false;
    let top = Number.NEGATIVE_INFINITY;
    let x = 0;
    let held = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < this.winners.length; i += 1) {
      const b = this.winners[i]!.body;
      const t = Math.max(b.pos.y + b.height, tops?.[i] ?? Number.NEGATIVE_INFINITY);
      if (t > top) {
        top = t;
        x = b.pos.x;
      }
      if (tops) held = Math.max(held, this.helds[i] ?? Number.NEGATIVE_INFINITY);
    }
    this.shotTop = top;
    this.heldTop = held;

    this.shotX = x;
    this.shotDepth = depth;
    return true;
  }

  private shotDepth = 0;

  /**
   * View only: where each fighter is drawn for the end beat. A winner in the air with no floor under
   * them, or still in the air when their moment comes, is held where they were, a leap at its top
   * (the fight itself lets them fall on: nobody is knocked out once it is over). Two or more winners
   * standing on the same floor gather together as the camera comes to them. Everyone else, and every
   * frame outside a won fight's beat, is drawn where the fight put them. The fight places every
   * fighter again on its next step, so a finish undone by a rollback draws them where they are.
   */
  private stage(feed: ShowFeed, winAge: number): void {
    const players = feed.players;
    const won = winAge >= 0 && !this.bossStaged;
    let gather = 0;
    let meanX = 0;
    let floorY = Number.NaN;
    for (let i = 0; i < players.length; i += 1) {
      const p = players[i]!;
      const st = this.staged[i];
      if (!st) continue;
      const b = p.body;
      const sub = st.subject;
      sub.alive = p.alive;
      sub.body.pos.x = b.pos.x;
      sub.body.pos.y = b.pos.y;
      sub.body.height = b.height;
      sub.body.halfW = b.halfW;
      st.moved = false;
      if (!won || !p.alive || !this.isWinner(feed, i)) {
        st.heldAt = -1;
        continue;
      }
      // Undone by a rollback to before the hold began: drawn where the fight has them again.
      if (st.heldAt > winAge) st.heldAt = -1;
      if (st.heldAt < 0 && !b.grounded && (!this.floorUnder(b.pos.x, b.pos.y) || winAge >= WINNER_AT)) {
        st.heldAt = winAge;
        const group = p.group;
        st.x0 = group ? group.position.x : b.pos.x;
        st.y0 = group ? group.position.y : b.pos.y;
        st.dx = clampAbs(b.vel.x * HOLD_EASE, HOLD_DRIFT);
        st.dy = clampAbs(b.vel.y * HOLD_EASE, HOLD_DRIFT);
      }
      if (st.heldAt >= 0) {
        const e = 1 - Math.exp(-(winAge - st.heldAt) / HOLD_EASE);
        sub.body.pos.x = st.x0 + st.dx * e;
        sub.body.pos.y = st.y0 + st.dy * e;
        st.moved = true;
        continue;
      }
      if (!b.grounded) continue;
      const floor = this.floorUnder(b.pos.x, b.pos.y);
      if (!floor) continue;
      if (gather === 0) floorY = floor.y;
      else if (Math.abs(floor.y - floorY) > 0.05) floorY = Number.NaN;
      gather += 1;
      meanX += b.pos.x;
    }
    if (won && gather >= 2 && Number.isFinite(floorY)) this.gather(feed, winAge, meanX / gather, floorY);
    for (let i = 0; i < players.length; i += 1) {
      const st = this.staged[i];
      const p = players[i]!;
      if (!st?.moved || !p.group) continue;
      p.group.position.set(st.subject.body.pos.x, st.subject.body.pos.y, 0);
      // A held leap's shadow is on the floor under where it is drawn (none past the edge).
      const floor = this.floorUnder(st.subject.body.pos.x, st.subject.body.pos.y);
      const y = st.subject.body.pos.y;
      if (st.heldAt >= 0) p.rig.setShadow?.(floor ? floor.y - y : null, floor ? Math.min(1, Math.max(0, (y - floor.y) / 6)) : 0);
    }
  }

  /** The grounded winners on one floor close in around their middle as the camera comes to them, side by side. */
  private gather(feed: ShowFeed, winAge: number, meanX: number, floorY: number): void {
    const w = endShotWeight(winAge);
    if (w <= 0) return;
    const order = this.gatherOrder;
    order.length = 0;
    let width = 0;
    for (let i = 0; i < feed.players.length; i += 1) {
      const st = this.staged[i];
      const p = feed.players[i]!;
      if (!st || !p.alive || st.heldAt >= 0 || !p.body.grounded || !this.isWinner(feed, i)) continue;
      if (Math.abs(p.body.pos.y - floorY) > 0.05) continue;
      order.push(i);
      width += p.body.halfW * 2;
    }
    if (order.length < 2) return;
    order.sort((a, b) => feed.players[a]!.body.pos.x - feed.players[b]!.body.pos.x || a - b);
    width += GATHER_GAP * (order.length - 1);
    // Kept on their floor: the row slides in from its edges if it would hang past one.
    const floor = this.floorUnder(meanX, floorY);
    let left = meanX - width / 2;
    if (floor) left = Math.min(floor.x + floor.w / 2 - width, Math.max(floor.x - floor.w / 2, left));
    for (const i of order) {
      const p = feed.players[i]!;
      const st = this.staged[i]!;
      const x = left + p.body.halfW;
      left += p.body.halfW * 2 + GATHER_GAP;
      st.subject.body.pos.x = p.body.pos.x + (x - p.body.pos.x) * w;
      st.moved = true;
    }
  }

  private readonly gatherOrder: number[] = [];

  /**
   * View only: a beaten boss falls on the stage, its own defeat played out to the end (the fight
   * hides a beaten boss and no longer moves it). One that was beaten in the air drops to the floor
   * under it first. Its name comes up when the fall lands. A finish undone by a rollback hides it again.
   */
  private stageBoss(feed: ShowFeed, winAge: number, dt: number): void {
    const boss = feed.boss;
    const on = winAge >= 0 && !!boss && !boss.alive && feed.bossDefeated && !!boss.group && !this.versus;
    if (!on) {
      if (this.bossStaged) {
        this.bossStaged = false;
        if (boss?.group) boss.group.visible = boss.alive;
      }
      return;
    }
    const b = boss.body;
    if (!this.bossStaged) {
      this.bossStaged = true;
      this.bossX = b.pos.x;
      this.bossY0 = b.pos.y;
      const persona = personaFor(boss.bossId);
      const floor = this.floorUnder(b.pos.x, b.pos.y + 0.1) ?? this.widestFloor();
      this.bossFloor = defeatOnFloor(persona) && floor ? floor.y : b.pos.y;
      if (this.bossY0 - this.bossFloor > BOSS_DROP_MAX) this.bossY0 = this.bossFloor + BOSS_DROP_MAX;
      const drop = Math.sqrt((2 * Math.max(0, this.bossY0 - this.bossFloor)) / BOSS_DROP);
      this.bossLands = Math.max(drop, DEFEAT_LANDS[persona.defeat] ?? 0.6);
    }
    const group = boss.group!;
    const y = Math.max(this.bossFloor, this.bossY0 - 0.5 * BOSS_DROP * winAge * winAge);
    group.visible = true;
    group.position.set(this.bossX, y, group.position.z);
    // The first frames blend, as the fight does when a boss is beaten on the stage.
    boss.rig.setPose(poseKO(winAge), winAge < 4 * FRAME ? 0.5 : 1);
    boss.rig.setGhostOpacity?.(1);
    boss.rig.setShadow?.(this.bossFloor - y, Math.min(1, (y - this.bossFloor) / 6));
    boss.rig.update?.(dt);
    this.bossBody.pos.x = this.bossX;
    this.bossBody.pos.y = this.bossFloor;
    this.bossBody.height = b.height;
    this.bossBody.halfW = b.halfW;
  }

  /** How long the staged boss's defeat lasts before it holds still (its fall included). */
  get bossDefeatSeconds(): number {
    return this.bossStaged ? this.bossLands : 0;
  }

  private widestFloor(): PlatformDef | null {
    let floor: PlatformDef | null = null;
    for (const p of this.opts.stage.platforms) if (!floor || p.w > floor.w) floor = p;
    return floor;
  }

  /** A fighter or an enemy rung out: kept for the mark at the edge of the view if it ends the fight. */
  private onKo(e: GameEvents['ko']): void {
    const ring = this.ringOut;
    let speed = 0;
    if (e.slot >= 0) {
      const p = this.lastPlayers?.[e.slot];
      if (p) speed = Math.hypot(p.body.vel.x, p.body.vel.y);
      const setup = this.opts.fighters[e.slot];
      ring.color = setup ? colorNumber(this.opts.mode === 'teams' ? teamColor(setup.teamId) : slotColor(setup.slot)) : e.color;
    } else {
      // The enemy nearest where it left, as the fight last showed it.
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < this.lastMobs.length; i += 1) {
        const m = this.lastMobs[i]! as ShotSubject & { body: { vel?: { x: number; y: number } } };
        const d = Math.hypot(m.body.pos.x - e.pos.x, m.body.pos.y - e.pos.y);
        if (d < best && m.body.vel) {
          best = d;
          speed = Math.hypot(m.body.vel.x, m.body.vel.y);
        }
      }
      ring.color = e.color;
    }
    ring.frame = this.lastFrame + 1;
    ring.slot = e.slot;
    ring.x = e.pos.x;
    ring.y = e.pos.y;
    ring.speed = speed;
    ring.pinned = -1;
  }

  private readonly koScratch = { x: 0, y: 0 };

  /** Where the match was won: the last fighter knocked out, or the beaten boss. Null for a clock or a cleared wave. */
  private koPoint(feed: ShowFeed): { x: number; y: number } | null {
    const kind = this.endKind(feed);
    if (kind === 'boss' && feed.boss) {
      const b = feed.boss.body;
      this.koScratch.x = b.pos.x;
      this.koScratch.y = b.pos.y + b.height * 0.5;
      return this.koScratch;
    }
    if (kind !== 'game') return null;
    let last = -1;
    let lastFrame = -1;
    for (let i = 0; i < feed.slots.length; i += 1) {
      const s = feed.slots[i]!;
      if (s.eliminated && s.eliminationFrame > lastFrame) {
        lastFrame = s.eliminationFrame;
        last = i;
      }
    }
    const p = feed.players[last];
    if (!p) return null;
    this.koScratch.x = p.body.pos.x;
    this.koScratch.y = p.body.pos.y + p.body.height * 0.5;
    return this.koScratch;
  }

  private endKind(feed: ShowFeed): EndKind {
    if (this.versus) return feed.timeUp ? 'time' : 'game';
    return feed.bossDefeated && feed.boss ? 'boss' : 'victory';
  }

  private get versus(): boolean {
    return this.opts.mode === 'ffa' || this.opts.mode === 'teams';
  }

  /**
   * View only: for the end beat each fighter still standing turns toward the camera, eased in, to
   * a three-quarter front view: its front ends `END_FRONT` off the camera's line, whatever the
   * rig's own stance had turned it already (read from the rig, `drawnTurn`), so a fighter drawn
   * turned and one drawn side-on end the same. Only the difference is written, on the root, over
   * the facing the rig sets in every update; a frame with no rig update still holds the turn, and
   * the facing it was written over is kept.
   */
  private face(feed: ShowFeed, winAge: number, lossAge: number): void {
    const players = feed.players;
    for (let i = 0; i < players.length; i += 1) {
      const p = players[i]!;
      const root = p.rig.root;
      if (!root) continue;
      let w = 0;
      const standing = p.alive || (this.standOn && i === this.opts.localSlot);
      if (standing && !this.bossStaged) {
        if (winAge >= 0) w = smooth((winAge - TURN_AT) / TURN_SECONDS);
        else if (lossAge >= 0 && i === this.opts.localSlot) w = smooth((lossAge - LOSS_TURN_AT) / TURN_SECONDS);
      }
      const now = root.rotation.y;
      const written = this.turnWritten[i];
      const base = written !== undefined && now === written ? this.turnBase[i]! : now;
      if (w <= 0) {
        if (written !== undefined && now === written) root.rotation.y = base;
        this.turnWritten[i] = Number.NaN;
        continue;
      }
      // Facing right the front turns toward +z (the camera) by turning negative; facing left, positive.
      const already = Math.min(END_TURN, Math.max(0, p.rig.drawnTurn ?? 0));
      const turned = base + (Math.cos(base) >= 0 ? -1 : 1) * (END_TURN - already) * w;
      root.rotation.y = turned;
      this.turnBase[i] = base;
      this.turnWritten[i] = turned;
    }
  }

  /**
   * A lost fight's player: their fighter bowing if it is still standing, or, when it is already
   * out, the same fighter back on the middle of the stage's widest floor, a little in front,
   * recovering from its fall before the kind words come. View only
   * and for the end beat only: the fight holds the fighter out, and a finish undone by a rollback
   * puts it back out of sight.
   */
  private standInLoss(feed: ShowFeed, lossAge: number, dt: number, reduced: boolean): ShotSubject | null {
    const me = feed.players[this.opts.localSlot];
    if (!me) return null;
    const group = me.group;
    if (lossAge < 0 || me.alive || !group || !me.rig.update) {
      if (this.standOn) {
        this.standOn = false;
        if (group) group.visible = me.alive;
      }
      return lossAge >= 0 && me.alive ? me : null;
    }
    if (!this.standOn) {
      let floor: PlatformDef | null = null;
      for (const p of this.opts.stage.platforms) if (!floor || p.w > floor.w) floor = p;
      if (!floor) return null;
      this.standOn = true;
      const spawn = this.opts.stage.respawnPoint.x;
      const room = Math.max(0, floor.w / 2 - 1.5);
      this.standX = Math.min(floor.x + room, Math.max(floor.x - room, spawn));
      this.standY = floor.y;
      me.rig.setFacing?.(1);
    }
    group.visible = true;
    group.position.set(this.standX, this.standY, STAND_Z);
    // The knockout holds a single tilted pose. Recover before the words arrive,
    // then carry the standing pose into the results. Calm motion skips the fall.
    const recovery = lossAge - 0.35;
    if (reduced) me.rig.setPose(showBow(1), 1);
    else if (recovery <= 0) me.rig.setPose(poseKO(lossAge), lossAge < 4 * FRAME ? 0.5 : 1);
    else me.rig.setPose(showBow(Math.max(0, lossAge - 1.2)), smooth(recovery / 0.5));
    me.rig.setShadow?.(0, 0);
    me.rig.setGhostOpacity?.(1);
    me.rig.update(dt);
    this.standBody.pos.x = this.standX;
    this.standBody.pos.y = this.standY;
    this.standBody.height = me.body.height;
    this.standBody.halfW = me.body.halfW;
    return this.standSubject;
  }

  private readonly reachBox = new THREE.Box3();
  private readonly partBox = new THREE.Box3();
  private readonly reachV = new THREE.Vector3();
  private readonly tops: number[] = [];

  /**
   * How high each fighter in `this.winners` reaches in the end beat: its head, and its hands raised
   * in its win move. The most seen so far in the beat above its feet, so the close shot never bobs
   * with the move, and never grows with a fall. How high what it holds up reaches goes to
   * `this.helds`: the camera frames the hands, so the winner stays large, and the words shrink and
   * lift to keep clear of a sword held up as well.
   */
  private winnerTops(feed: ShowFeed): number[] {
    const tops = this.tops;
    tops.length = 0;
    this.helds.length = 0;
    for (let i = 0; i < this.winners.length; i += 1) {
      const w = this.winners[i]!;
      // The lost player stood back on the stage is their own fighter's rig in a new place; a
      // winner is read through where the end beat draws them.
      const stood = w === this.standSubject;
      let slot = stood ? this.opts.localSlot : -1;
      if (!stood) for (let j = 0; j < this.staged.length && slot < 0; j += 1) if (this.staged[j]!.subject === w) slot = j;
      const b = w.body;
      let top = b.pos.y + b.height;
      const rig = slot >= 0 ? feed.players[slot]?.rig : undefined;
      if (rig?.root) {
        // This frame's pose, not the one last drawn: each joint's world place is read fresh.
        // A hand is at most a forearm past its elbow: the right one's length is from its elbow to
        // the weapon's grip, the left the same (or about a quarter of the body when it cannot be read).
        const elbowL = rig.joints?.foreArmL;
        const elbowR = rig.joints?.foreArmR;
        let forearm = 0.28 * b.height;
        if (elbowR && rig.weaponSocket) {
          elbowR.getWorldPosition(this.reachV);
          const ex = this.reachV.x;
          const ey = this.reachV.y;
          const ez = this.reachV.z;
          rig.weaponSocket.getWorldPosition(this.reachV);
          const len = Math.hypot(this.reachV.x - ex, this.reachV.y - ey, this.reachV.z - ez);
          if (len > 0.05 * b.height) forearm = len;
        }
        for (const elbow of [elbowL, elbowR]) {
          if (!elbow) continue;
          elbow.getWorldPosition(this.reachV);
          top = Math.max(top, this.reachV.y + forearm + HAND_ROOM);
        }
      }
      let held = top;
      if (rig?.weaponSocket?.visible) {
        // What the fighter holds, as it is drawn this frame.
        rig.weaponSocket.updateWorldMatrix(true, true);
        const box = this.heldBox.setFromObject(rig.weaponSocket);
        if (!box.isEmpty()) held = Math.max(held, box.max.y + HAND_ROOM);
      }
      if (slot >= 0) {
        const seen = this.reachTops[slot];
        const over = top - b.pos.y;
        const most = seen !== undefined && Number.isFinite(seen) ? Math.max(seen, over) : over;
        this.reachTops[slot] = most;
        top = b.pos.y + most;
        const heldSeen = this.heldTops[slot];
        const heldOver = held - b.pos.y;
        const heldMost = heldSeen !== undefined && Number.isFinite(heldSeen) ? Math.max(heldSeen, heldOver) : heldOver;
        this.heldTops[slot] = heldMost;
        held = b.pos.y + heldMost;
      }
      tops.push(top);
      this.helds.push(Math.max(top, held));
    }
    return tops;
  }

  /** The winners this frame (one fighter, or a whole team). */
  private collectWinners(feed: ShowFeed): number {
    const winners = this.winners;
    winners.length = 0;
    if (this.versus) {
      const top = feed.placements[0];
      if (top === undefined) return 0;
      const team = this.opts.mode === 'teams' ? this.opts.fighters[top]?.teamId : undefined;
      for (let i = 0; i < feed.players.length; i += 1) {
        const p = feed.players[i]!;
        const mine = team === undefined ? i === top : this.opts.fighters[i]?.teamId === team;
        if (mine && p.alive) winners.push(this.drawn(feed, i));
      }
    } else {
      for (let i = 0; i < feed.players.length; i += 1) if (feed.players[i]!.alive) winners.push(this.drawn(feed, i));
    }
    return winners.length;
  }

  /** A fighter as the end beat draws it (its place held or gathered), or as the fight has it. */
  private drawn(feed: ShowFeed, slot: number): ShotSubject {
    const st = this.staged[slot];
    return st && st.subject.alive ? st.subject : feed.players[slot]!;
  }

  private isWinner(feed: ShowFeed, slot: number): boolean {
    if (!this.versus) return true;
    const top = feed.placements[0];
    if (top === undefined) return false;
    if (this.opts.mode !== 'teams') return slot === top;
    return this.opts.fighters[slot]?.teamId === this.opts.fighters[top]?.teamId;
  }

  // ---------------------------------------------------------------------------
  // Poses
  // ---------------------------------------------------------------------------

  private poses(feed: ShowFeed, frame: number, winAge: number, lossAge: number, bossAge: number): void {
    this.poseBoss(feed, frame, bossAge);
    const players = feed.players;
    for (let i = 0; i < players.length; i += 1) {
      const p = players[i]!;
      // A fighter dropping back in starts clean, not mid tumble. A respawn always comes back
      // invulnerable; a fighter back because its knockout was rolled back is not dropping in.
      if (p.alive && !this.wasAlive[i] && p.isInvulnerable && frame > 1) {
        this.backFrame[i] = frame;
        p.rig.setPose(showReady(0), 1);
      }
      if (!p.alive) this.backFrame[i] = -1;
      this.wasAlive[i] = p.alive;
      if (!p.alive) continue;

      if (frame <= COUNT_MARKS[COUNT_MARKS.length - 1]!.at) {
        // The countdown: the stance, one short raise, back to the stance.
        const t = readyPoseTime(frame, i);
        if (t < 0) p.rig.setPose(showReady(frame * FRAME), 1);
        else if (t < RAISE_TIME + 0.25) p.rig.setPose(showRaise(t), 1);
        else p.rig.setPose(showReady(frame * FRAME), 0.2);
        continue;
      }
      const held = this.staged[i]?.heldAt ?? -1;
      if (winAge >= 0 && held >= 0) {
        // Held in the air: a leap at its top, blended in from however they were falling.
        const t = winAge - held;
        p.rig.setPose(withBody(poseJump(1), 0, LEAP_VY), Math.min(1, t / HOLD_BLEND));
        continue;
      }
      const still = p.body.grounded && Math.abs(p.body.vel.x) < 0.6;
      if (this.bossStaged) continue;
      if (winAge >= WINNER_AT && still) {
        // The win move to its peak, then held there for the rest of the beat.
        if (this.isWinner(feed, i)) p.rig.setPose(showVictory(Math.min(winAge - WINNER_AT + 0.2, VICTORY_HOLD)), 1);
        else p.rig.setPose(showBow(winAge - WINNER_AT), 1);
      } else if (lossAge >= 0 && still) {
        p.rig.setPose(showBow(lossAge), 1);
      }
    }
  }

  /**
   * A boss that has just arrived plays its arrival, from the moment it touches down (a boss that
   * flies, from its arrival), and hands back to its own moves before its first attack can come.
   * Never while it is fighting: an attack or a hit always shows as the boss plays it.
   */
  private poseBoss(feed: ShowFeed, frame: number, bossAge: number): void {
    const boss = feed.boss;
    if (!boss || !boss.alive || bossAge < 0) {
      this.bossLanded = -1;
      return;
    }
    const flies = BOSS_FLIES.has(boss.bossId);
    if (!flies && !boss.body.grounded) this.bossLanded = -1;
    else if (this.bossLanded < 0) this.bossLanded = flies ? this.bossFrame : frame;
    const w = arrivalWeight(bossAge);
    if (w <= 0 || !ARRIVAL_STATES.has(boss.state)) return;
    const landed = this.bossLanded >= 0 ? (frame - this.bossLanded) * FRAME : -1;
    boss.rig.setPose(bossArrival(BOSS_ARRIVALS[boss.bossId] ?? 'drop', landed), w);
  }

  // ---------------------------------------------------------------------------
  // Page layer
  // ---------------------------------------------------------------------------

  private drawCountdown(frame: number, reduced: boolean): void {
    // Voice lines on the frames they have always played.
    for (let i = this.voiced + 1; i < COUNT_MARKS.length; i += 1) {
      const mark = COUNT_MARKS[i]!;
      if (frame < mark.at) break;
      this.voiced = i;
      if (frame - mark.at < 30) this.bus.emit('announce', { id: mark.voice });
    }

    // The splash covers the middle of the view while it is up: the count stands clear of it.
    const splashUp = this.splash.draw(frame, reduced, this.width, this.height, this.compact, this.splashBox);
    this.splashUp = splashUp;
    if (splashUp) {
      const b = this.splashBox;
      this.taken.push(b.l, b.t, b.r, b.b);
    }

    const i = countIndex(frame);
    const clk = countLook(this.look, frame, reduced);
    const count = this.count;
    if (i < 0 || clk.opacity <= 0) {
      hide(count);
      return;
    }
    const go = i === COUNT_MARKS.length - 1;
    // A phone has little room over the splash: the numbers said over it stand smaller.
    this.setWord(count, COUNT_MARKS[i]!.text, '', go ? 'is-go' : splashUp && this.compact ? 'is-over' : '');
    this.drawCentred(count, clk.opacity, clk.scale, this.height * 0.36, 0, reduced, splashUp);
  }

  /** The last KO's word, a wave's word, or a lost fight's kind words. */
  private drawCentreWord(feed: ShowFeed, frame: number, winAge: number, lossAge: number, reduced: boolean): void {
    const word = this.word;
    let lk: Look;
    if (winAge >= 0 && this.bossStaged) {
      // Nothing moves over a beaten boss's fall: its name comes when the fall lands.
      lk = look(this.look, 0);
    } else if (winAge >= 0) {
      lk = endWordLook(this.look, winAge, reduced);
      this.setWord(word, endWord(this.endKind(feed)), '', 'is-end');
    } else if (lossAge >= 0) {
      lk = look(this.look, 0);
    } else if (this.waveFrame >= 0) {
      lk = waveLook(this.look, (frame - this.waveFrame) * FRAME, reduced);
      this.setWord(word, this.waveText, this.waveSub, 'is-wave');
    } else {
      lk = look(this.look, 0);
    }
    if (lk.opacity <= 0) {
      hide(word);
      return;
    }
    // The last KO's word gives its place to the winner's plate as it lifts away.
    this.drawCentred(
      word, lk.opacity, lk.scale, this.height * 0.34, lk.lift, reduced, false, winAge < WORD_OUT,
      false, true, false, 1, winAge >= 0,
    );
  }

  /**
   * The end beat: after a win the winner's line across the top ("YOU WIN!") and their picture card,
   * in their colour; after a loss the kind words and the player's own card. The card stands beside
   * the line, clear of the player's fighter, the HUD and the other words.
   */
  private drawPlate(feed: ShowFeed, winAge: number, lossAge: number, reduced: boolean): void {
    const plate = this.plate;
    const panel = this.winPanel;
    let lk: Look;
    if (winAge >= 0) {
      // A beaten boss's name comes up when its fall lands.
      lk = winnerPlateLook(this.look, winAge, reduced, this.bossStaged ? this.bossLands : PLATE_AT);
      if (lk.opacity > 0) this.winnerText(feed);
    } else if (lossAge >= 0) {
      lk = lossLook(this.look, lossAge, reduced);
      lossLine(this.line, this.lossKind(feed), feed.wavesCleared);
    } else {
      lk = look(this.look, 0);
    }
    if (lk.opacity <= 0) {
      hide(plate);
      hide(panel);
      return;
    }
    plate.sprite.color(this.line.color);
    this.setWord(plate, this.line.text, this.line.sub, lossAge >= 0 ? 'is-wait' : '');
    // The kind words keep clear of the wave enemies still walking about, where there is room; in the
    // close shot they keep the band over the player's head, which the camera left clear for them.
    const crowd = lossAge >= 0 && !this.closeUp && this.projectCrowd(feed);
    // In the close shot the line takes the top of the band the camera left it, over the fighters' heads.
    // There the camera has already put the winners (or the player) under the band, so the line keeps
    // its place even over a boss or another fighter standing near, never pushed down over them. A line
    // already up somewhere else when the shot starts goes up to the band, not left where it was.
    const close = this.closeUp;
    let y = this.height * 0.2;
    this.wordShrink = 1;
    if (close) {
      // Over the fighters' heads, raised hands and what they hold up: at its place when it clears them, else shrunk
      // (never below `WORD_MIN`, which the camera left room for) and lifted to stand over them.
      if (plate.dirty) this.measure(plate);
      const full = (plate.h + GAP) * plate.fit;
      y = this.bandWordY;
      if (y + full / 2 > this.reachPx - GAP) {
        const room = this.reachPx - GAP - this.bandTopEdge;
        this.wordShrink = Math.min(1, Math.max(WORD_MIN, room / full));
        y = this.bandTopEdge + (full * this.wordShrink) / 2;
      }
    }
    this.drawCentred(plate, lk.opacity, lk.scale, y, 0, reduced, false, true, crowd, !close, close, this.wordShrink);

    const plk = winAge >= 0 ? winnerPanelLook(this.look, winAge, reduced) : lossPanelLook(this.look, lossAge, reduced);
    // In the close shot the fighters are the picture; the cards are for a camera told to stay still, or a player out of the fight.
    if (plk.opacity <= 0 || this.closeUp || !this.showCards(feed, winAge >= 0)) {
      hide(panel);
      return;
    }
    if (panel.dirty) this.measure(panel);
    const w = panel.w + GAP;
    const h = panel.h + GAP;
    const preferY = this.compact ? this.height * 0.62 : this.height * 0.6;
    // Clear of the fighters, and after a loss clear of the enemies still walking about too where there is room.
    this.avoidFor(true);
    if (crowd) {
      const crowded = this.avoid.count;
      for (let i = 0; i < this.crowdRects.count; i += 1) {
        const r = this.crowdRects.items[i]!;
        this.avoid.push(r.l, r.t, r.r, r.b);
      }
      placeBox(this.place, this.width * 0.26, w, h, preferY, this.top, this.bottom, this.avoid, GAP, this.width - GAP);
      if (!this.place.clear) this.avoid.count = crowded;
    }
    holdBox(this.place, panel.held, this.width * 0.26, w, h, preferY, this.top, this.bottom, this.avoid, reduced, GAP, this.width - GAP);
    if (!this.place.clear) this.settleCrowded(panel, w, h, preferY, GAP, this.width - GAP);
    const slide = reduced ? 0 : plk.lift * this.width * 0.3;
    panel.sprite.place(plk.opacity, this.place.x + slide, this.place.y, plk.scale * this.place.scale);
    this.claim(this.place.x, this.place.y, w * this.place.scale, h * this.place.scale);
  }

  /**
   * The close shot's band: the end line keeps its place a fifth of the way down unless a HUD block
   * across its width pushes it lower, and the fighters stand between its bottom and the top of the
   * HUD below (with the tags over its cards). Into `this.band`, and the line's centre into `this.bandWordY`.
   */
  private closeBand(): CloseBand {
    const plate = this.plate;
    const width = this.width;
    const height = this.height;
    // Measured once the line has been up; before that, about the size the winner's line is drawn.
    const wordW = plate.w > 0 ? (plate.w + GAP) * plate.fit : width * 0.6;
    const wordH = plate.h > 0 ? (plate.h + GAP) * plate.fit : height * 0.24;
    const l = (width - wordW) / 2;
    const r = (width + wordW) / 2;
    let top = GAP;
    let bottom = height * (1 - CLOSE_GROUND);
    for (let i = 0; i < this.hudRects.count; i += 1) {
      const b = this.hudRects.items[i]!;
      if (b.t + b.b < height) {
        if (b.l < r && b.r > l) top = Math.max(top, b.b + GAP);
      } else {
        bottom = Math.min(bottom, b.t - GAP);
      }
    }
    if (bottom < height * (1 - CLOSE_GROUND)) {
      // The tags over the HUD cards (YOU, P2) stand above them.
      let tag = 0;
      for (const t of this.cardTags) tag = Math.max(tag, t.h * t.fit);
      bottom -= tag > 0 ? tag : 3 * GAP;
    }
    // Where the line stands (a fifth of the way down), lower only to clear a HUD over it. The
    // fighters may reach up to where the line, shrunk as far as it may be, still clears them.
    this.bandTopEdge = top;
    this.bandWordY = Math.max(height * 0.2, top + wordH / 2);
    this.band.top = Math.min(1, (top + wordH * WORD_MIN + GAP) / height);
    this.band.bottom = Math.max(this.band.top, bottom / height);
    return this.band;
  }

  /** Shows the cards of the winners (after a win) or of the player (after a loss); false when there are none. */
  private showCards(feed: ShowFeed, won: boolean): boolean {
    let any = false;
    for (let i = 0; i < this.winCards.length; i += 1) {
      const on = won ? this.isWinner(feed, i) && this.opts.fighters[i] !== undefined && (this.versus || i === this.opts.localSlot)
        : i === this.opts.localSlot;
      const card = this.winCards[i]!;
      if (card.hidden === on) {
        card.hidden = !on;
        this.winPanel.dirty = true;
      }
      any ||= on;
    }
    return any;
  }

  /** The winner's confetti, in their colour, over the winners as the winner's moment starts. */
  private drawConfetti(feed: ShowFeed, winAge: number, reduced: boolean): void {
    const state = this.confettiState;
    const age = winAge - WINNER_AT;
    if (winAge < 0 || age < 0 || age >= CONFETTI_SECONDS || this.bossStaged || this.collectWinners(feed) === 0) {
      state.age = -1;
      this.confetti.update(state);
      return;
    }
    let x = 0;
    let top = Number.NEGATIVE_INFINITY;
    let tall = 0;
    for (let i = 0; i < this.winners.length; i += 1) {
      const b = this.winners[i]!.body;
      x += b.pos.x;
      top = Math.max(top, b.pos.y + b.height);
      tall = Math.max(tall, b.height);
    }
    state.age = age;
    state.x = x / this.winners.length;
    state.y = top + 0.3;
    state.spread = Math.max(1.6, tall * 1.5);
    state.color = colorNumber(this.line.color);
    state.moving = !reduced;
    // The floor the winners stand on, where the pieces come to rest.
    const floor = this.floorUnder(state.x, this.winners[0]!.body.pos.y);
    state.floorY = floor ? floor.y : -1e4;
    state.floorLeft = floor ? floor.x - floor.w / 2 : 0;
    state.floorRight = floor ? floor.x + floor.w / 2 : 0;
    this.confetti.update(state);
  }

  /** The stage's platform under (x, feet): the highest whose top is at or just below the feet. */
  private floorUnder(x: number, feet: number): PlatformDef | null {
    let best: PlatformDef | null = null;
    for (const p of this.opts.stage.platforms) {
      if (Math.abs(x - p.x) > p.w / 2 || p.y > feet + 0.2) continue;
      if (!best || p.y > best.y) best = p;
    }
    return best;
  }

  /**
   * The burst behind the winners for their moment, in the winner's colour, from the moment to the
   * end of the beat. `still`: reduced motion or flashes off (whole and still from the start).
   */
  private drawWinnerBurst(feed: ShowFeed, winAge: number, still: boolean): void {
    const state = this.winnerBurstState;
    const age = winAge - WINNER_AT;
    if (winAge < 0 || age < 0 || this.bossStaged || this.collectWinners(feed) === 0) {
      state.age = -1;
      this.winnerBurst.update(state);
      return;
    }
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let feet = Number.POSITIVE_INFINITY;
    let tall = 0;
    for (let i = 0; i < this.winners.length; i += 1) {
      const b = this.winners[i]!.body;
      minX = Math.min(minX, b.pos.x);
      maxX = Math.max(maxX, b.pos.x);
      feet = Math.min(feet, b.pos.y);
      tall = Math.max(tall, b.height);
    }
    state.age = age;
    state.x = (minX + maxX) / 2;
    state.y = feet + tall * 0.5;
    // Behind them at least `WINNER_BURST_FILL` of the view tall, so it frames the close shot.
    const camera = this.opts.camera;
    const viewH = 2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(1, camera.position.z - WINNER_BURST_Z);
    state.radius = Math.max(tall * WINNER_BURST_REACH, (maxX - minX) / 2 + tall * 0.6, (WINNER_BURST_FILL * viewH) / (2 * WINNER_BURST_TALL));
    state.color = colorNumber(this.line.color);
    state.moving = !still;
    this.winnerBurst.update(state);
  }

  private winnerText(feed: ShowFeed): void {
    const boss = feed.boss;
    if (this.bossStaged && boss) {
      bossBeatenLine(this.line, boss.bossDef.name.toUpperCase(), colorCss(boss.bossDef.palette.glow));
      if (this.opts.level && this.opts.level.id > 0 && !this.opts.fightMode) this.line.sub = `${levelLine(this.opts.level.id)} CLEAR!`;
      return;
    }
    const top = this.versus ? feed.placements[0] ?? this.opts.localSlot : this.opts.localSlot;
    const setup = this.opts.fighters[top];
    const teams = this.opts.mode === 'teams';
    const local = this.opts.fighters[this.opts.localSlot];
    const you = teams ? setup?.teamId === local?.teamId : top === this.opts.localSlot;
    const name = setup ? this.deps.characterName(setup.characterId).toUpperCase() : '';
    const color = teams ? teamColor(setup?.teamId ?? 1) : this.versus ? slotColor(top) : '#ffd84d';
    winnerLine(this.line, { name, color, you, team: teams ? setup?.teamId ?? 1 : null, solo: !this.versus });
    if (!this.versus && this.opts.level && this.opts.level.id > 0 && !this.opts.fightMode) {
      this.line.sub = `${levelLine(this.opts.level.id)} CLEAR!`;
    }
  }

  private lossKind(feed: ShowFeed): LossKind {
    if (this.opts.endless) return 'endless';
    if (feed.timeUp) return 'time';
    if (this.opts.fightMode === 'wild') return 'wild';
    return 'campaign';
  }

  private drawBossPlate(feed: ShowFeed, age: number, reduced: boolean): void {
    const plate = this.bossPlate;
    const boss = feed.boss;
    // Taken back to before it left early: it is up again.
    if (age < this.plateCut) this.plateCut = -1;
    // The boss starts to act (it draws where a hit will land): the plate leaves, so nothing is over the fight.
    if (boss && age >= 0 && age < BOSS_PLATE_SECONDS && this.plateCut < 0 && this.markCount > 0) this.plateCut = age;
    if (!boss || age < 0 || age >= BOSS_PLATE_SECONDS || !boss.alive || this.plateCut >= 0) {
      if (age < 0) this.plateCut = -1;
      hide(plate);
      return;
    }
    const lk = bossPlateLook(this.look, age, reduced);
    if (lk.opacity <= 0) {
      hide(plate);
      return;
    }
    this.setWord(plate, boss.bossDef.name.toUpperCase(), boss.bossDef.title.toUpperCase(), '');
    if (plate.dirty) this.measure(plate);
    // Beside the boss, on the side away from it, never over it.
    const b = boss.body;
    this.project(b.pos.x, b.pos.y + b.height * 0.5);
    const bossX = this.v.x;
    const margin = this.width * 0.04;
    const leftX = margin + plate.w / 2;
    const rightX = this.width - margin - plate.w / 2;
    // The side is picked when the plate appears and kept, so it never hops across the screen.
    const held = plate.held;
    const away = bossX > this.width / 2 ? leftX : rightX;
    const first = held.on ? (held.x < this.width / 2 ? leftX : rightX) : away;
    const second = first === leftX ? rightX : leftX;
    // Clear of every fighter, the boss and any enemy walking about.
    this.avoidFor(true);
    if (this.projectCrowd(feed)) {
      for (let i = 0; i < this.crowdRects.count; i += 1) {
        const r = this.crowdRects.items[i]!;
        this.avoid.push(r.l, r.t, r.r, r.b);
      }
    }
    // A plate whose spot is taken leaves rather than sit over anyone (once read, rather than jump across the screen).
    const leave = (): void => {
      this.plateCut = age;
      hide(plate);
    };
    if (held.on && age >= PLATE_READ && !free(held.x, held.y, (plate.w + GAP) * held.scale, (plate.h + GAP) * held.scale, this.avoid)) {
      leave();
      return;
    }
    const preferY = this.compact ? this.height * 0.42 : this.height * 0.4;
    holdBox(this.place, held, first, plate.w + GAP, plate.h + GAP, preferY, this.top, this.bottom, this.avoid, reduced);
    let x = first;
    if (!this.place.clear) {
      holdBox(this.place, held, second, plate.w + GAP, plate.h + GAP, preferY, this.top, this.bottom, this.avoid, reduced);
      x = second;
    }
    // Neither side is clear of everyone: no plate, rather than one over the fight.
    if (!this.place.clear) {
      leave();
      return;
    }
    const slide = reduced ? 0 : (1 - lk.opacity) * (x < this.width / 2 ? -40 : 40) * this.su;
    plate.sprite.place(lk.opacity, x + slide, this.place.y, lk.scale * this.place.scale);
    this.claim(x, this.place.y, (plate.w + GAP) * this.place.scale, (plate.h + GAP) * this.place.scale);
  }

  private drawPickup(feed: ShowFeed, frame: number, reduced: boolean): void {
    const tag = this.pickup;
    const p = this.pickupNow;
    if (!p) {
      hide(tag);
      return;
    }
    const age = (frame - p.frame) * FRAME;
    const lk = pickupLook(this.look, age, reduced);
    const taker = feed.players[p.slot]!;
    this.setWord(tag, PICKUP_WORDS[p.id] ?? 'POWER UP!', '', '');
    tag.sprite.color(this.opts.mode === 'teams' ? teamColor(this.opts.fighters[p.slot]?.teamId ?? 1) : slotColor(p.slot));
    if (tag.dirty) this.measure(tag);
    const travel = pickupTravel(age, reduced);
    // Start: the middle of the screen, clear of the fighters.
    this.avoidFor(true);
    holdBox(this.place, tag.held, this.width / 2, tag.w + GAP, tag.h + GAP, this.height * 0.36, this.top, this.bottom, this.avoid, reduced, GAP, this.width - GAP);
    if (!this.place.clear) this.settleCrowded(tag, tag.w + GAP, tag.h + GAP, this.height * 0.36, GAP, this.width - GAP);
    const startX = this.place.x;
    const startY = this.place.y;
    const startScale = this.place.scale;
    const pop = travel === 0 && lk.scale > 1 ? this.trimPop(tag, startX, startY, lk.scale, this.place.clear) : lk.scale;
    // End: a small tag above the fighter's head.
    const b = taker.body;
    this.project(b.pos.x, b.pos.y + b.height);
    const endScale = 0.34;
    const endX = this.v.x;
    const endY = this.v.y - tag.h * endScale * 0.5 - 12 * this.su - 6;
    const x = startX + (endX - startX) * travel;
    const y = startY + (endY - startY) * travel;
    const scale = (startScale + (endScale - startScale) * travel) * (travel < 1 ? pop : 1);
    tag.sprite.place(lk.opacity, x, y, scale);
    if (lk.opacity > 0) this.claim(x, y, (tag.w + GAP) * scale, (tag.h + GAP) * scale);
  }

  /** The first frame an enemy is tired, once per fight (a rollback to before it forgets it). */
  private trackTired(frame: number): void {
    if (frame < this.tiredFrame) {
      this.tiredFrame = -1;
      this.tiredRoot = null;
    }
    if (this.tiredFrame >= 0) return;
    const root = findWearyMark(this.opts.scene, this.tiredAt);
    if (!root) return;
    this.tiredFrame = frame;
    this.tiredRoot = root;
  }

  /** The tired word, over that enemy while it stays tired and in view. */
  private drawTired(frame: number, reduced: boolean): void {
    const word = this.tired;
    const age = this.tiredFrame < 0 ? -1 : (frame - this.tiredFrame) * FRAME;
    const lk = tiredLook(this.look, age, reduced);
    const root = lk.opacity > 0 ? findWearyMark(this.opts.scene, this.tiredAt, this.tiredRoot) : null;
    if (!root || root !== this.tiredRoot) {
      hide(word);
      return;
    }
    this.setWord(word, TIRED_TEXT, TIRED_SUB, '');
    if (word.dirty) this.measure(word);
    this.project(this.tiredAt.x, this.tiredAt.y + 0.35);
    // Above the drops, stepped clear of the HUD and the other words.
    this.avoidFor(false);
    placeBox(this.place, this.v.x, word.w + GAP, word.h + GAP, this.v.y - word.h * 0.5, this.top, this.bottom, this.avoid, GAP, this.width - GAP);
    const scale = this.place.scale * lk.scale;
    word.sprite.place(lk.opacity, this.place.x, this.place.y, scale);
    this.claim(this.place.x, this.place.y, (word.w + GAP) * scale, (word.h + GAP) * scale);
  }

  /**
   * "YOU" in the player's colour just over their fighter's head, pointing down
   * at it: at the start, after dropping back in, and while it is small on screen.
   * In Starfall and Boss Rush, also during knockback, pointing up if necessary.
   */
  private drawYou(feed: ShowFeed, frame: number): void {
    const word = this.you;
    const slot = this.opts.localSlot;
    const p = feed.players[slot];
    if (!p?.alive || feed.ended || this.splashUp || frame < SPLASH_GONE) {
      hide(word);
      return;
    }
    const b = p.body;
    this.project(b.pos.x, b.pos.y);
    const feetY = this.v.y;
    this.project(b.pos.x, b.pos.y + b.height);
    const headX = this.v.x;
    const headY = this.v.y;
    const back = this.backFrame[slot]!;
    const hit = this.opts.trackAction && (p.state === 'hitstun' || p.state === 'launched');
    const opacity = hit ? 1 : youTagOpacity((frame - SPLASH_GONE) * FRAME, back < 0 ? -1 : (frame - back) * FRAME, feetY - headY);
    if (opacity <= 0) {
      hide(word);
      return;
    }
    this.setWord(word, YOU_TEXT, '', '');
    if (word.dirty) this.measure(word);
    const arrow = 10 * this.su + 4;
    let x = headX;
    let y = Math.max(GAP + word.h * 0.5, headY - word.h * 0.5 - arrow);
    let scale = 1;
    if (this.opts.trackAction) {
      // Keep pointing at the same column, even when the head goes off the top.
      const edge = GAP + word.w * 0.5;
      x = Math.max(edge, Math.min(this.width - edge, headX));
      this.avoidFor(false);
      // Leave a pixel for rounding the sprite to page coordinates.
      this.avoid.push(0, headY - arrow + 1, this.width, feetY + arrow);
      placeBox(this.place, x, word.w, word.h, y, GAP, this.height - GAP, this.avoid);
      y = this.place.y;
      scale = this.place.scale;
      const flip = y > feetY;
      const classes = word.sprite.el.classList;
      if (classes.contains('is-below') !== flip) classes.toggle('is-below', flip);
    }
    word.sprite.place(opacity, x, y, scale);
    this.claim(x, y, word.w * scale + GAP, word.h * scale + GAP);
  }

  /**
   * A fighter is out when the rules marked it out, or when it is down with no lives left (co-op never
   * marks anyone out: the fight goes on while one of the team still has lives).
   */
  private slotOut(feed: ShowFeed, slot: number): boolean {
    const s = feed.slots[slot];
    const p = feed.players[slot];
    return !!s?.eliminated || (!!p && !p.alive && p.stocks <= 0);
  }

  /** The player is out of lives and someone else still fights: a teammate, or the others in a free for all. */
  private isOut(feed: ShowFeed): boolean {
    if (feed.ended || !this.slotOut(feed, this.opts.localSlot)) return false;
    for (let i = 0; i < feed.slots.length; i += 1) if (i !== this.opts.localSlot && !this.slotOut(feed, i)) return true;
    return false;
  }

  /** One line while the player is out: who still fights and how to watch or leave. Read from the fight's state every frame. */
  private drawOut(feed: ShowFeed): void {
    const word = this.outNotice;
    if (!this.isOut(feed)) {
      hide(word);
      return;
    }
    // Teammates first; with none left on the player's side, everyone still in.
    const local = this.opts.fighters.find((f) => f.slot === this.opts.localSlot);
    const nameOf = (f: { nickname?: string; characterId: string }) => (f.nickname || this.deps.characterName(f.characterId)).toUpperCase();
    const own = local ? nameOf(local) : '';
    const names = this.stillFighting;
    for (const mates of [true, false]) {
      names.length = 0;
      for (const f of this.opts.fighters) {
        if (f.slot === this.opts.localSlot || !feed.slots[f.slot] || this.slotOut(feed, f.slot)) continue;
        if (mates && f.teamId !== local?.teamId) continue;
        // A fighter with the player's own name is "THE OTHER VOLT", never just "VOLT".
        const name = nameOf(f);
        names.push(name === own ? `THE OTHER ${name}` : name);
      }
      if (names.length > 0) break;
    }
    const key = names.join('|');
    if (key !== this.outKey) {
      this.outKey = key;
      const line = outNoticeText(names);
      this.setWord(word, line.text, line.sub, '');
    }
    if (word.dirty) this.measure(word);
    // Up top, clear of the HUD and the fighters, holding its place while it can.
    this.avoidFor(true);
    holdBox(this.place, word.held, this.width / 2, word.w + GAP, word.h + GAP, this.height * 0.2, this.top, this.bottom, this.avoid, false, GAP, this.width - GAP);
    word.sprite.place(1, this.place.x, this.place.y, this.place.scale);
    this.claim(this.place.x, this.place.y, (word.w + GAP) * this.place.scale, (word.h + GAP) * this.place.scale);
  }

  private drawLives(feed: ShowFeed, frame: number): void {
    const respawn = this.opts.stage.respawnPoint;
    for (let i = 0; i < this.lifeTags.length; i += 1) {
      const life = this.lifeTags[i]!;
      const cardTag = this.cardTags[i]!;
      const state = this.lifeState(feed, i, frame);
      const p = feed.players[i];
      if (state === 0 || !p) {
        life.sprite.place(0, 0, 0, 1);
        cardTag.sprite.place(0, 0, 0, 1);
        continue;
      }
      const text = livesLeftText(p.stocks);
      const fade = state === 2 ? Math.min(1, (1.6 - (frame - this.backFrame[i]!) * FRAME) / 0.3) : 1;
      // One notice, in full words, beside the fighter's HUD card: above it on the desktop, below it on phones.
      const card = this.cardRect(i);
      if (card) {
        this.setWord(cardTag, text, '', '');
        if (cardTag.dirty) this.measure(cardTag);
        const y = this.compact ? card.b + cardTag.h * 0.5 + 4 : card.t - cardTag.h * 0.5 - 6;
        const x = this.compact ? (card.l + card.r) / 2 : card.r - cardTag.w * 0.5 - 4;
        cardTag.sprite.place(fade, x, y, 1);
      } else {
        cardTag.sprite.place(0, 0, 0, 1);
      }
      // Dropping back in: the fighter is in view again, and the card says the rest. While a card carries the
      // words there is nothing to add: the beam shows where they come back, so no bare mark waits for it.
      if (state === 2 || card) {
        life.sprite.place(0, 0, 0, 1);
        continue;
      }
      // Waiting with no card: the words over an arrow in their colour, at where they will drop back in.
      this.setWord(life, text, '', 'is-wait');
      if (life.dirty) this.measure(life);
      this.project(respawn.x + this.opts.respawnOffsetX(i), respawn.y - 0.4);
      // The drop-in point is often above the view: the tag waits at the edge, pointing down.
      const edge = GAP + 40 * this.su;
      const lx = Math.min(this.width - edge - life.w / 2, Math.max(edge + life.w / 2, this.v.x));
      const ly = Math.min(this.height - edge, Math.max(edge + life.h, this.v.y));
      // Never under the HUD or a button: step down (or up) to the nearest clear height.
      this.avoidFor(false);
      placeBox(this.place, lx, life.w + GAP, life.h + GAP, ly - life.h * 0.5, this.top, this.bottom, this.avoid);
      life.sprite.place(1, lx, this.place.y, this.place.scale);
      // A second tag waiting at the same drop-in point steps clear of this one.
      this.claim(lx, this.place.y, (life.w + GAP) * this.place.scale, (life.h + GAP) * this.place.scale);
    }
  }

  private drawBurst(feed: ShowFeed, winAge: number, reduced: boolean, flashes: boolean): void {
    const state = this.burstState;
    const kind = winAge >= 0 ? this.endKind(feed) : null;
    const rung = kind !== null && this.rungOut(feed, winAge);
    this.rungOutNow = rung;
    const ko = kind === 'boss' ? this.koPoint(feed) : null;
    if (!rung && !ko) {
      state.age = -1;
      this.burstStarted = false;
      this.burst.update(state);
      return;
    }
    if (!this.burstStarted) {
      this.burstStarted = true;
      this.burstStrength = this.flashGate.admit(feed.frame * FRAME, flashes);
    }
    const camera = this.opts.camera;
    const viewH = 2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(1, camera.position.z - BURST_Z);
    const aspect = camera.aspect || 1;
    state.age = winAge;
    state.strength = this.burstStrength;
    state.moving = !reduced;
    if (ko) {
      // A boss is beaten on the stage: the burst is where it fell, in its colour.
      const halfH = viewH / 2;
      const halfW = halfH * aspect;
      const inset = viewH * 0.16;
      state.x = Math.min(camera.position.x + halfW - inset, Math.max(camera.position.x - halfW + inset, ko.x));
      state.y = Math.min(camera.position.y + halfH - inset, Math.max(camera.position.y - halfH + inset, ko.y));
      state.radius = viewH * 0.14;
      state.color = feed.boss!.bossDef.palette.glow;
    } else {
      // A ring-out: at the edge of the view where they left, in their colour, as big as the launch was
      // hard. It keeps its place on the screen while the camera goes to the winner.
      const ring = this.ringOut;
      const hard = Math.min(1, Math.max(0, (ring.speed - RING_OUT_SLOW) / (RING_OUT_FAST - RING_OUT_SLOW)));
      const size = RING_OUT_SIZE + RING_OUT_GROW * hard;
      const start = feed.frame - Math.round(winAge * 60);
      if (ring.pinned !== start) {
        ring.pinned = start;
        const v = this.v.set(ring.x, ring.y, 0).project(camera);
        const insetY = 2 * size * 0.55;
        const insetX = insetY / aspect;
        ring.ndcX = Math.min(1 - insetX, Math.max(-1 + insetX, v.x));
        ring.ndcY = Math.min(1 - insetY, Math.max(-1 + insetY, v.y));
      }
      state.x = camera.position.x + ring.ndcX * (viewH / 2) * aspect;
      state.y = camera.position.y + ring.ndcY * (viewH / 2);
      state.radius = viewH * size;
      state.color = ring.color;
    }
    this.burst.update(state);
  }

  private rungOutNow = false;

  /**
   * The fight was ended by a fighter or an enemy rung out (not a clock or a boss), into
   * `this.ringOut`. A fighter's is read from the fight itself (the last one out, where they left),
   * so a finish replayed by a rollback, whose sends are muted, still has it; the ring-out's own
   * message adds how hard they were launched. An enemy's comes from that message alone.
   */
  private rungOut(feed: ShowFeed, winAge: number): boolean {
    const kind = this.endKind(feed);
    if (kind === 'boss' || kind === 'time') return false;
    const ring = this.ringOut;
    const start = feed.frame - Math.round(winAge * 60);
    if (kind === 'game') {
      let last = -1;
      let lastFrame = -1;
      for (let i = 0; i < feed.slots.length; i += 1) {
        const s = feed.slots[i]!;
        if (s.eliminated && s.eliminationFrame > lastFrame) {
          lastFrame = s.eliminationFrame;
          last = i;
        }
      }
      const p = feed.players[last];
      if (!p || start - lastFrame > RING_OUT_FRAMES || lastFrame > start + 1) return false;
      const sent = ring.slot === last && Math.abs(ring.frame - lastFrame) <= RING_OUT_FRAMES;
      if (!sent) {
        ring.slot = last;
        ring.speed = (RING_OUT_SLOW + RING_OUT_FAST) / 2;
        ring.x = p.body.pos.x;
        ring.y = p.body.pos.y + p.body.height * 0.5;
        ring.pinned = -1;
      }
      ring.frame = lastFrame;
      const setup = this.opts.fighters[last];
      ring.color = setup ? colorNumber(this.opts.mode === 'teams' ? teamColor(setup.teamId) : slotColor(setup.slot)) : p.def.palette.glow;
      return true;
    }
    return ring.slot < 0 && ring.frame >= 0 && ring.frame <= start + 1 && start - ring.frame <= RING_OUT_FRAMES;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private top = 0;
  private bottom = 0;

  /**
   * Place a word in the middle of the screen (beside the middle when it has no room) at the free
   * height nearest `preferY`, clear of the words already drawn. It is placed by its settled size, so
   * its pop in and out never moves it. `splash`: the opening splash is up, and a word on it jumps
   * off rather than slide across it. Words drawn after it keep clear of its box unless `claim` is false.
   * `band`: the camera is carrying the fighters across the screen, so the word keeps to one side of
   * their heights (the side it is on, else above them), shrinking there rather than jumping under
   * them and back as they pass through its column; anywhere, as any word, when neither side has room.
   */
  private drawCentred(
    word: Word, opacity: number, scale: number, preferY: number, lift: number, reduced: boolean,
    splash = false, claim = true, crowd = false, fighters = true, pinned = false, shrink = 1, band = false,
  ): void {
    if (word.dirty) this.measure(word);
    const fit = word.fit * shrink;
    const w = (word.w + GAP) * fit;
    const h = (word.h + GAP) * fit;
    this.avoidFor(fighters);
    let top = this.top;
    let bottom = this.bottom;
    if (band && fighters && this.fighterRects.count > 0) {
      let over = Infinity;
      let under = -Infinity;
      for (let i = 0; i < this.fighterRects.count; i += 1) {
        const r = this.fighterRects.items[i]!;
        over = Math.min(over, r.t);
        under = Math.max(under, r.b);
      }
      const below = word.held.on && word.held.y > under;
      const a0 = below ? under : this.top;
      const b0 = below ? this.bottom : over;
      placeBox(this.place, this.width / 2, w, h, preferY, a0, b0, this.avoid, GAP, this.width - GAP);
      if (this.place.clear) {
        top = a0;
        bottom = b0;
      } else {
        const a1 = below ? this.top : under;
        const b1 = below ? over : this.bottom;
        placeBox(this.place, this.width / 2, w, h, preferY, a1, b1, this.avoid, GAP, this.width - GAP);
        if (this.place.clear) {
          top = a1;
          bottom = b1;
        }
      }
    }
    if (crowd) {
      // Clear of the wave enemies too, when such a spot exists; else as any other word.
      const crowded = this.avoid.count;
      for (let i = 0; i < this.crowdRects.count; i += 1) {
        const r = this.crowdRects.items[i]!;
        this.avoid.push(r.l, r.t, r.r, r.b);
      }
      placeBox(this.place, this.width / 2, w, h, preferY, this.top, this.bottom, this.avoid, GAP, this.width - GAP);
      if (!this.place.clear) this.avoid.count = crowded;
    }
    let snap = reduced;
    if (splash) {
      // Words never slide across each other: off the splash in one step.
      const c = this.splashBox;
      const held = word.held;
      const hw = (w * held.scale) / 2;
      const hh = (h * held.scale) / 2;
      const x = held.x;
      if (held.on && x - hw < c.r + GAP && x + hw > c.l - GAP && held.y - hh < c.b + GAP && held.y + hh > c.t - GAP) snap = true;
    }
    holdBox(this.place, word.held, this.width / 2, w, h, preferY, top, bottom, this.avoid, snap, GAP, this.width - GAP, pinned);
    if (!this.place.clear) this.settleCrowded(word, w, h, preferY, GAP, this.width - GAP);
    const y = this.place.y + lift * word.h * fit;
    const pop = scale > 1 ? this.trimPop(word, this.place.x, y, scale, this.place.clear, fit) : scale;
    word.sprite.place(opacity, this.place.x, y, pop * this.place.scale * fit);
    if (claim) this.claim(this.place.x, this.place.y, w * this.place.scale, h * this.place.scale);
  }

  /**
   * A word's pop makes it bigger than its settled size for a moment. Where it has no room to grow,
   * the extra size is cut back until it clears the HUD, the buttons, the words already drawn, the
   * fighters it was placed clear of and the edge of the view.
   */
  private trimPop(word: Word, x: number, y: number, scale: number, fighters: boolean, fit = word.fit): number {
    this.avoidFor(fighters);
    if (!fighters) this.avoidFighter(this.localRect);
    const k = this.place.scale * fit;
    for (let s = scale; s > 1; s -= POP_STEP) {
      const w = word.w * k * s;
      const h = word.h * k * s;
      const inView = x - w / 2 >= 0 && x + w / 2 <= this.width && y - h / 2 >= 0 && y + h / 2 <= this.height;
      if (inView && free(x, y, w, h, this.avoid)) return s;
    }
    return 1;
  }

  /** Words drawn after this frame's box `w` by `h` at (x, y) keep clear of it. */
  private claim(x: number, y: number, w: number, h: number): void {
    this.taken.push(x - w / 2, y - h / 2, x + w / 2, y + h / 2);
  }

  /**
   * No spot is clear of every fighter: the word keeps clear of the HUD, the buttons, the other words
   * and the player's own fighter, and may sit in front of another fighter for a moment. Only when
   * even that has no room may the player's fighter be behind it, never a word or the HUD.
   */
  private settleCrowded(word: Word, w: number, h: number, preferY: number, left: number, right: number): void {
    const x = this.width / 2;
    this.avoidFor(false);
    this.avoidFighter(this.localRect);
    placeBox(this.place, x, w, h, preferY, this.top, this.bottom, this.avoid, left, right);
    if (!this.place.clear) {
      this.avoidFor(false);
      placeBox(this.place, x, w, h, preferY, this.top, this.bottom, this.avoid, left, right);
    }
    keep(word.held, x, this.place);
  }

  /** Fill the avoid list: the HUD, the touch buttons, the words already drawn this frame and, when asked, every fighter. */
  private avoidFor(fighters: boolean): void {
    const avoid = this.avoid;
    avoid.clear();
    for (let i = 0; i < this.hudRects.count; i += 1) {
      const r = this.hudRects.items[i]!;
      avoid.push(r.l - GAP, r.t - GAP, r.r + GAP, r.b + GAP);
    }
    for (let i = 0; i < this.taken.count; i += 1) {
      const r = this.taken.items[i]!;
      avoid.push(r.l, r.t, r.r, r.b);
    }
    if (fighters) {
      for (let i = 0; i < this.fighterRects.count; i += 1) {
        const r = this.fighterRects.items[i]!;
        avoid.push(r.l, r.t, r.r, r.b);
      }
    }
  }

  /** Add one fighter's box (an index into the fighter boxes, -1 for none) to the avoid list. */
  private avoidFighter(index: number): void {
    const r = index >= 0 ? this.fighterRects.items[index] : undefined;
    if (index < this.fighterRects.count && r) this.avoid.push(r.l, r.t, r.r, r.b);
  }

  private projectFighters(feed: ShowFeed): void {
    const rects = this.fighterRects;
    rects.clear();
    this.localRect = -1;
    for (let i = 0; i < feed.players.length; i += 1) {
      if (i === this.opts.localSlot && feed.players[i]!.alive) this.localRect = rects.count;
      // Where the fighter is drawn: the end beat's held leap or gathered place when it moved them.
      const st = this.staged[i];
      this.pushFighter(st?.moved ? st.subject : feed.players[i]!);
    }
    if (feed.boss?.alive) this.pushFighter(feed.boss);
  }

  /**
   * The edge of the ground under the player's own fighter, in CSS pixels: the
   * top of the platform within `LEDGE_SPAN` of their feet each way, and its
   * front face. Null while they are not standing near a platform.
   */
  private localLedge(feed: ShowFeed): Rect | null {
    const p = feed.players[this.opts.localSlot];
    if (!p?.alive) return null;
    const b = p.body;
    let floor: { l: number; r: number; y: number } | null = null;
    for (const q of this.opts.stage.platforms) {
      const l = q.x - q.w / 2;
      const r = q.x + q.w / 2;
      if (b.pos.x < l - 0.3 || b.pos.x > r + 0.3 || q.y > b.pos.y + 0.1 || b.pos.y - q.y > LEDGE_DROP) continue;
      if (!floor || q.y > floor.y) floor = { l, r, y: q.y };
    }
    if (!floor) return null;
    this.project(Math.max(floor.l, b.pos.x - LEDGE_SPAN), floor.y);
    const l = this.v.x;
    const t = this.v.y;
    this.project(Math.min(floor.r, b.pos.x + LEDGE_SPAN), floor.y - LEDGE_FACE);
    const ledge = this.ledge;
    ledge.l = Math.min(l, this.v.x);
    ledge.r = Math.max(l, this.v.x);
    ledge.t = Math.min(t, this.v.y);
    ledge.b = Math.max(t, this.v.y);
    return ledge;
  }

  /**
   * Everything a phone control would hide, in CSS pixels: the fighters (and the opening splash),
   * the wave enemies, the boss's whole picture (wings, arms and tail past its body), each warning
   * mark and the ring on each enemy shot.
   */
  private thumbRects(feed: ShowFeed): RectList {
    const rects = this.behindRects;
    rects.clear();
    const fighters = this.fighterRects;
    for (let i = 0; i < fighters.count; i += 1) {
      const r = fighters.items[i]!;
      rects.push(r.l, r.t, r.r, r.b);
    }
    for (let i = 0; i < feed.mobs.length; i += 1) this.pushBox(feed.mobs[i]!, rects);
    const boss = feed.boss;
    if (boss?.alive && boss.group?.visible) {
      const box = this.visibleBox(boss.group);
      if (!box.isEmpty()) this.pushArea(box.min.x, box.min.y, box.max.x, box.max.y, rects);
    }
    forEachDrawnMark((m) => this.pushArea(m.x - m.hw, m.y - m.hh, m.x + m.hw, m.y + m.hh, rects));
    return rects;
  }

  /** The world bounds of what is drawn of `root` (hidden and parked parts left out), from this frame's matrices. */
  private visibleBox(root: THREE.Object3D): THREE.Box3 {
    const box = this.reachBox.makeEmpty();
    const part = this.partBox;
    root.updateWorldMatrix(true, true);
    root.traverseVisible((o) => {
      const geometry = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (!(o as THREE.Mesh).isMesh || !geometry) return;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      box.union(part.copy(geometry.boundingBox!).applyMatrix4(o.matrixWorld));
    });
    return box;
  }

  /** Whether any warning mark drawn now lies over the page box (l, t, r, b), in CSS pixels. */
  marksOver(l: number, t: number, r: number, b: number): boolean {
    const box = this.markBox;
    let over = false;
    forEachDrawnMark((m) => {
      if (over) return;
      box.clear();
      this.pushArea(m.x - m.hw, m.y - m.hh, m.x + m.hw, m.y + m.hh, box);
      const q = box.items[0]!;
      over = q.l < r && q.r > l && q.t < b && q.b > t;
    });
    return over;
  }

  /** A world box (on the fight's plane) into `rects`, in CSS pixels. */
  private pushArea(l: number, b: number, r: number, t: number, rects: RectList): void {
    this.project(l, b);
    const x0 = this.v.x;
    const y0 = this.v.y;
    this.project(r, t);
    rects.push(Math.min(x0, this.v.x), Math.min(y0, this.v.y), Math.max(x0, this.v.x), Math.max(y0, this.v.y));
  }

  /** Boxes of the wave enemies in view, into `crowdRects`; false when there are none. */
  private projectCrowd(feed: ShowFeed): boolean {
    const rects = this.crowdRects;
    rects.clear();
    for (let i = 0; i < feed.mobs.length; i += 1) this.pushBox(feed.mobs[i]!, rects);
    return rects.count > 0;
  }

  private pushFighter(s: ShotSubject): void {
    this.pushBox(s, this.fighterRects);
  }

  private pushBox(s: ShotSubject, rects: RectList): void {
    if (!s.alive) return;
    const b = s.body;
    // The body box plus what a fighter holds up and out: raised weapons, ears, hats.
    const reach = b.height * 0.25;
    this.project(b.pos.x - b.halfW - reach, b.pos.y);
    const l = this.v.x;
    const bottom = this.v.y;
    this.project(b.pos.x + b.halfW + reach, b.pos.y + b.height + reach);
    const pad = 8;
    rects.push(Math.min(l, this.v.x) - pad, Math.min(bottom, this.v.y) - pad, Math.max(l, this.v.x) + pad, Math.max(bottom, this.v.y) + pad);
  }

  /** World point (z = 0) to CSS pixels, into `this.v`. */
  private project(x: number, y: number): void {
    const v = this.v.set(x, y, 0).project(this.opts.camera);
    v.x = (v.x + 1) * 0.5 * this.width;
    v.y = (1 - v.y) * 0.5 * this.height;
  }

  /** Fraction of the view occupied by the top status strip on the last layout read. */
  get statusInset(): number {
    return this.height > 0 ? this.statusBottom / this.height : 0;
  }

  /** A quick launch can outrun the camera. Dim only a panel that actually crosses a body. */
  private clearAction(feed: ShowFeed): void {
    const rects = this.actionRects;
    rects.clear();
    if (!feed.ended) {
      for (const p of feed.players) if (p.alive) this.pushBody(p, rects);
      if (feed.boss?.alive) this.pushBody(feed.boss, rects);
    }
    for (const [el, panel] of this.statusPanels) {
      const behind = rects.hits(panel);
      if (el.classList.contains('fh--behind') !== behind) el.classList.toggle('fh--behind', behind);
    }
  }

  private pushBody(s: ShotSubject, rects: RectList): void {
    const { pos, halfW, height } = s.body;
    this.pushArea(pos.x - halfW, pos.y, pos.x + halfW, pos.y + height, rects);
  }

  /** The HUD's blocks, the touch buttons and the stick, read from the page now and then while a moment is up. */
  private readHud(): void {
    this.hudAge = 0;
    const rects = this.hudRects;
    rects.clear();
    this.statusPanels.clear();
    this.statusBottom = 0;
    this.top = 0;
    this.bottom = this.height;
    if (typeof document === 'undefined') return;
    const blocks = document.querySelectorAll('[data-hud-block], #touch .tc-btn, #touch .tc-stick');
    for (let i = 0; i < blocks.length; i += 1) {
      const el = blocks[i] as HTMLElement;
      // Hidden buttons keep their boxes (the touch controls go with visibility, out of the fight): they cover nothing.
      if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const box = rects.push(r.left, r.top, r.right, r.bottom);
      const kind = el.dataset.hudBlock;
      if (this.opts.trackAction && (kind === 'card' || kind === 'boss' || kind === 'info')) {
        this.statusPanels.set(el, box);
        if (box.t < this.height / 2) this.statusBottom = Math.max(this.statusBottom, box.b);
      }
    }
  }

  /** Where the opening splash sits this frame, so the countdown keeps clear of it. */
  private readonly splashBox: SplashBox = { l: 0, t: 0, r: 0, b: 0 };
  private readonly hudCard = { l: 0, t: 0, r: 0, b: 0 };

  /** The fighter's HUD card on the page, or null. */
  private cardRect(slot: number): { l: number; t: number; r: number; b: number } | null {
    if (typeof document === 'undefined') return null;
    const card = document.querySelectorAll('[data-hud-block="card"]')[slot] as HTMLElement | undefined;
    if (!card) return null;
    const r = card.getBoundingClientRect();
    this.hudCard.l = r.left;
    this.hudCard.t = r.top;
    this.hudCard.r = r.right;
    this.hudCard.b = r.bottom;
    return this.hudCard;
  }

  private resize(): void {
    const size = this.opts.viewport?.();
    const width = size ? size.width : window.innerWidth;
    const height = size ? size.height : window.innerHeight;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.compact = this.opts.touch || height <= COMPACT_HEIGHT;
    this.su = Math.min(width / 1920, height / 1080);
    this.root.style.setProperty('--su', `${this.su}px`);
    this.root.classList.toggle('sh--compact', this.compact);
    this.top = 0;
    this.bottom = height;
    this.hudAge = Number.POSITIVE_INFINITY;
    for (const word of [this.count, this.word, this.plate, this.winPanel, this.bossPlate, this.pickup, this.you, ...this.lifeTags, ...this.cardTags]) {
      word.dirty = true;
    }
  }

  private setWord(word: Word, text: string, sub: string, mod: string): void {
    if (word.shownText !== text) {
      word.shownText = text;
      word.sprite.text(word.text, text);
      word.dirty = true;
    }
    if (word.shownSub !== sub) {
      word.shownSub = sub;
      word.sprite.text(word.sub, sub);
      word.sub.hidden = sub === '';
      word.dirty = true;
    }
    if (word.mod !== mod) {
      word.mod = mod;
      const classes = word.sprite.el.classList;
      for (let i = 0; i < MODS.length; i += 1) classes.toggle(MODS[i]!, MODS[i] === mod);
      word.dirty = true;
    }
  }

  private measure(word: Word): void {
    word.dirty = false;
    const el = word.sprite.el;
    word.w = el.offsetWidth || 1;
    word.h = el.offsetHeight || 1;
    word.fit = word.fits ? Math.min(1, (this.width * LINE_ROOM) / word.w) : 1;
  }

  private makeWord(className: string): Word {
    const el = document.createElement('div');
    el.className = `sh-sprite ${className}`;
    this.root.appendChild(el);
    const text = document.createElement('div');
    text.className = 'sh-text';
    el.appendChild(text);
    const sub = document.createElement('div');
    sub.className = 'sh-sub';
    sub.hidden = true;
    el.appendChild(sub);
    return wordOf(new Sprite(el), text, sub);
  }

  /** The end beat's picture cards, one per fighter, shown for the winners or the player. */
  private buildWinPanel(): Word {
    const el = document.createElement('div');
    el.className = 'sh-sprite sh-winpanel';
    this.root.appendChild(el);
    const teams = this.opts.mode === 'teams';
    for (const f of this.opts.fighters) {
      const card = document.createElement('div');
      card.className = 'sh-wincard';
      card.hidden = true;
      card.style.setProperty('--sc', teams ? teamColor(f.teamId) : slotColor(f.slot));
      const pic = document.createElement('div');
      pic.className = 'sh-wincard-pic';
      const img = document.createElement('img');
      img.alt = '';
      img.src = this.deps.fighterShot(f.characterId, f.skin);
      pic.appendChild(img);
      card.appendChild(pic);
      const name = document.createElement('div');
      name.className = 'sh-wincard-name';
      name.textContent = this.deps.characterName(f.characterId).toUpperCase();
      card.appendChild(name);
      el.appendChild(card);
      this.winCards.push(card);
    }
    const text = document.createElement('div');
    const sub = document.createElement('div');
    text.hidden = true;
    sub.hidden = true;
    return wordOf(new Sprite(el), text, sub);
  }
}

/** A CSS hex colour ("#ffd84d") as a number. */
function clampAbs(v: number, most: number): number {
  return v > most ? most : v < -most ? -most : v;
}

function colorCss(n: number): string {
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

function colorNumber(css: string): number {
  const n = Number.parseInt(css.slice(1), 16);
  return Number.isNaN(n) ? 0xffd84d : n;
}

function wordOf(sprite: Sprite, text: HTMLElement, sub: HTMLElement): Word {
  return {
    sprite, text, sub, shownText: text.textContent ?? '', shownSub: sub.textContent ?? '', mod: '', w: 1, h: 1, fit: 1, fits: false,
    dirty: true, held: held(),
  };
}
