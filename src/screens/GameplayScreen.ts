import { calmMotion } from '../ui/menuKit';
import { DanceMenu, danceMark } from '../ui/danceMenu';
import { equippedDance, type DanceId } from '../../shared/dances';
import * as THREE from 'three';
import { winnerAnnouncement } from '../audio/announcer';
import {
  COLOR_NEON_CYAN,
  COLOR_NEON_GREEN,
  COLOR_NEON_PINK,
  DEBUG,
  GRAVITY,
  MATCH_COUNTDOWN_FRAMES,
  PLAYER_STOCKS,
  RESPAWN_DELAY,
  TIMESTEP,
} from '../config';
import { getMobAttackTokens, resetMobAttackTokens, setMobAttackTokens } from '../ai/MobBrain';
import { isThinkingSource, type SimView, type ThinkingIntentSource } from '../ai/SimView';
import type { IIntentSource } from '../contracts';
import { createSimRngSet, type SimRng, type SimRngSet } from '../core/rng';
import { ALL_POWERUP_IDS, assertMatchConfig, isVersus, type MatchConfig, type PlayerSetup } from '../match/MatchConfig';
import { createMatchState, digestMatchState, fightStats, syncMatchState, type FightStats, type MatchState } from '../match/MatchState';
import { computePlacements, evaluateFfaEnd, evaluateTeamsEnd, timedPlacements, versusGoldFor } from '../match/rules';
import { HitStats } from '../match/HitStats';
import { PracticeBag } from '../match/PracticeBag';
import {
  advanceLesson, bounceOnField, createPractice, keepBagOnPad, launchDistanceAt, launchFinish,
  practiceKnockback, practiceLaunchAngle, POST_SPACING, WINDUP_FRAMES,
} from '../match/practice';
import { Coach } from '../ui/coach';
import { LaunchReadout } from '../ui/launchReadout';
import { bossVictory, type BossVictory } from '../match/bossVictory';
import { fightOutcome, type FightOutcome } from '../match/outcome';
import { buildIntentSources } from '../match/sources';
import { endlessLaunchBonus, endlessPrewarm, endlessRosterThreat, endlessStockBonus, generateEndlessWave, waveEnemyPool } from '../match/waves';
import { MODE_TUNING, type FightMode } from '../data/modes';
import { powerupById } from '../data/powerups';
import { formatFightTime, type ModeReadoutItem } from '../ui/modeReadout';
import { hashNumbers } from '../net/hash';
import { simPhase } from '../net/simPhase';
import { SimRegistry, StateIO } from '../net/snapshots';
import { WaveSpawner } from '../ai/WaveSpawner';
import type { ActiveHitbox, FighterLike, Rect } from '../combat/types';
import { HitResolver } from '../combat/HitResolver';
import { resolveAngleDeg } from '../combat/knockback';
import { characterById } from '../data/characters';
import { bossById } from '../data/enemies';
import { levelById, WORLD_ONE_END } from '../data/levels';
import { sidekickById } from '../data/sidekicks';
import { LAUNCHPAD, stageById } from '../data/stages';
import type { BlastZone, BossDef, LevelDef, MaterialId, Vec2 } from '../data/types';
import { weaponById } from '../data/weapons';
import { paletteFor } from '../data/skins';
import type { Game } from '../Game';
import { unlockedPowerupIds } from '../progression';
import { Hud } from '../ui/hud';
import { emptyFeed, Show, type ShowFeed } from '../show';
import { COUNT_END } from '../show/timeline';
import { bindControlSettings } from '../input/controlSettings';
import { touchThumbZones } from '../input/touch';
import { Body } from '../physics/Body';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { arenaFor, rideArena, type Arena } from '../physics/starfall';
import { CameraRig } from '../render/CameraRig';
import { islandRoute } from '../data/islandRoutes';
import { IslandEvents } from '../physics/islandEvents';
import { IslandEventView } from '../render/islandEventView';
import { ArenaMarks } from '../render/arenaMarks';
import { motionReduced } from '../render/fx/viewSettings';
import { FxDirector } from '../render/fx/FxDirector';
import { Particles } from '../render/Particles';
import { Trails } from '../render/Trails';
import { ThreatMarks } from '../render/threatMarks';
import { MotionFx } from '../render/fx/motionFx';
import { MotionCues } from '../audio/motionCues';
import { FighterRings } from '../render/fighterRings';
import { FighterXrays } from '../render/fighterXray';
import { fighterColor } from '../ui/hud/readouts';
import { fightCovered } from '../ui/hud/HudView';
import { touchFightState } from '../input/touchLayout';
import { Boss } from '../entities/Boss';
import { BOSS_CLASSES } from '../entities/bosses/roster';
import { resetEntityIds } from '../entities/Entity';
import { Fighter } from '../entities/Fighter';
import { Mob } from '../entities/Mob';
import { MobPool } from '../entities/MobPool';
import { PickupManager } from '../entities/Pickup';
import { Player } from '../entities/Player';
import { PowerupSpawner } from '../entities/PowerupCrate';
import { ProjectileManager } from '../entities/Projectile';
import { Sidekick } from '../entities/Sidekick';
import type { WorldCtx } from '../entities/Entity';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { buildStage, type BuiltStage } from '../stages/StageBuilder';
import type { Screen } from './Screen';

type ParticleInternals = { points: THREE.Points };
type TrailInternals = { pool: { mesh: THREE.Mesh; reset(): void }[] };
type BossDropSource = Pick<BossDef, 'gold' | 'drops'>;
type BossDropPickupManager = {
  spawnDrops(def: BossDropSource, x: number, y: number): void;
};

export type LevelEndResult = {
  victory?: BossVictory;
  won: boolean;
  goldEarned: number;
  materialsEarned: Partial<Record<MaterialId, number>>;
  levelId: number;
  stats: FightStats;
};

export type VersusEndResult = {
  /** Slot ids best-to-worst. */
  placements: number[];
  kosBySlot: number[];
  /** Payout per slot (participation + placement + KOs — Ryder's law). */
  goldBySlot: number[];
  winnerTeam?: number;
  /** The legacy online room summary carries placements and gold only. */
  stats?: FightStats;
};

export type SimVersusEndResult = VersusEndResult & { stats: FightStats };

export type GameplayScreenOptions = {
  levelId?: number;
  characterId: string;
  stageId?: string;
  weaponId?: string;
  /** Sim RNG seed. Netplay/replays pass a shared seed; solo may omit. */
  seed?: number;
  /** Player intent source (default: live device input). Replays/net inject here. */
  intentSource?: IIntentSource;
  /**
   * Full multiplayer config. Absent → a solo-campaign config is synthesized
   * from the fields above (behavior byte-identical to the classic game).
   */
  match?: MatchConfig;
  /** Per-slot intent sources, parallel to match.players. */
  intentSources?: IIntentSource[];
  /** Which slot THIS device controls (camera/HUD/input focus). */
  localSlot?: number;
  onEmote?: (id: DanceId) => void;
  emotesActive?: () => boolean;
  onLevelEnd?: (result: LevelEndResult) => void;
  onMatchEnd?: (result: SimVersusEndResult) => void;
  fightMode?: FightMode;
  /** The fight's own name for its opening, such as a wild fight's ("MOON JUMP"). */
  title?: string;
  readout?: readonly ModeReadoutItem[];
  elapsedFrames?: number;
  onOutcome?: (outcome: FightOutcome) => void;
  onPause?: () => void;
  onPracticeExit?: () => void;
};

const DEBUG_HITBOX_SLOTS = 8;
const DEBUG_BODY_SLOTS = 18;
const CLEAR_BEAT_SECONDS = 2.2;
/** The key legend folds to its "?" chip this long after the player first plays. */
const LEGEND_FOLD_MS = 4000;
/** Inputs count toward folding the legend once the countdown is over. */
const LEGEND_FIGHT_FRAME = COUNT_END;
/** Frames between reads of where the legend is drawn. */
const LEGEND_READ_EVERY = 15;
const EMPTY_MOBS: readonly Mob[] = [];

export class GameplayScreen implements Screen {
  private readonly opts: GameplayScreenOptions;
  private readonly match: MatchConfig;
  private readonly matchState: MatchState;
  private readonly hitStats: HitStats;
  private readonly gravityBefore: number[] = [];
  private launchReadout: LaunchReadout | null = null;
  private practiceBag: PracticeBag | null = null;
  private practiceTargets: readonly Fighter[] = [];
  private practiceMeleeHit = false;
  private practiceLaunchHit = false;
  private coach: Coach | null = null;
  private launchBestX10 = 0;
  private launchPost = 0;
  private launchScoreShown = false;
  private practiceResultWait = CLEAR_BEAT_SECONDS;
  private practiceResultSent = false;
  /** null for versus matches (no waves/boss/level bounty). */
  private readonly level: LevelDef | null;
  /** True when the config was synthesized from legacy solo options. */
  private readonly isSynthSolo: boolean;
  private readonly localSlot: number;
  private stage: BuiltStage | null = null;
  private island: IslandEvents | null = null;
  private islandView: IslandEventView | null = null;
  private arena: Arena | null = null;
  private arenaMarks: ArenaMarks | null = null;
  private spentWind = 0;
  private players: Player[] = [];
  private sidekicks: (Sidekick | null)[] = [];
  /** Slots driven by a computer-controlled fighter, in slot order. */
  private readonly thinkers: { slot: number; source: ThinkingIntentSource }[] = [];
  /** One view object, refilled for each thinker each step. */
  private simView: SimView | null = null;
  private dances?: DanceMenu;
  private danceButton?: HTMLButtonElement;
  private hud: Hud | null = null;
  /** When the key legend folds (performance.now ms); -1 until the player first plays. */
  private legendFoldAt = -1;
  private legendAge = LEGEND_READ_EVERY;
  private legendRect: { l: number; t: number; r: number; b: number } | null = null;
  private fx: FxDirector | null = null;
  private particles: Particles | null = null;
  private trails: Trails | null = null;
  private cameraRig: CameraRig | null = null;
  private hitResolver: HitResolver | null = null;
  private physics: PhysicsWorld | null = null;
  private ctx: WorldCtx | null = null;
  private waveSpawner: WaveSpawner | null = null;
  private pickupManager: PickupManager | null = null;
  private projectileManager: ProjectileManager | null = null;
  /** View only: a ring on every enemy shot in flight. */
  private threatMarks: ThreatMarks | null = null;
  private motionFx: MotionFx | null = null;
  private motionCues: MotionCues | null = null;
  private fighterRings: FighterRings | null = null;
  private fighterXrays: FighterXrays | null = null;
  private fighterLooks: readonly PlayerSetup[] = [];
  private powerupSpawner: PowerupSpawner | null = null;
  private boss: Boss | null = null;
  private initialBossState: StateIO | null = null;
  /** Sim-state existence flag; the object may remain allocated after rollback. */
  private bossSpawned = false;
  private mobPool: MobPool | null = null;

  private readonly physicsBodies: Body[] = [];
  private readonly liveFighters: Fighter[] = [];
  private readonly combatTargets: FighterLike[] = [];
  /** Scratch for projecting the local fighter to the screen (mouse aim). */
  private readonly aimProbe = new THREE.Vector3();
  private readonly debugSubmittedHitboxes: ActiveHitbox[] = [];
  private readonly splitSpawnPos: Vec2 = { x: 0, y: 0 };
  private readonly materialsEarned: Partial<Record<MaterialId, number>> = {};

  private rng: SimRngSet | null = null;
  /** Net-id → object map for snapshot ref restore (rollback). */
  private readonly registry = new SimRegistry();
  /** Game handle for restore-time lazy construction (boss across rollback). */
  private enterGame: Game | null = null;
  private goldEarned = 0;
  private levelEnding = false;
  private levelWon = false;
  private levelEndTimer = 0;
  private levelEndSent = false;
  /** A lost fight's result, taken on the step it was lost and handed over after its beat. */
  private lostResult: LevelEndResult | null = null;
  private bossSpawnQueued = false;
  private bossSpawnTimer = 0;
  /** The showmanship around the fight (opening, countdown, moments, winner); view only. */
  private show: Show | null = null;
  private readonly showFeed: ShowFeed = emptyFeed();
  private fps = 60;
  private lastRenderMs = performance.now(); // det-ok: render FPS display only

  private debugPanel: HTMLDivElement | null = null;
  private debugGroup: THREE.Group | null = null;
  private readonly debugBodyLines: THREE.LineSegments[] = [];
  private readonly debugHitboxLines: THREE.LineSegments[] = [];
  private readonly debugMaterials: THREE.Material[] = [];
  private readonly debugGeometries: THREE.BufferGeometry[] = [];

  constructor(opts: GameplayScreenOptions) {
    this.opts = opts;
    this.isSynthSolo = !opts.match;
    this.match = opts.match ?? {
      mode: 'campaign',
      players: [
        {
          slot: 0,
          characterId: opts.characterId,
          weaponId: opts.weaponId ?? 'rustyPistol',
          sidekickId: null, // synth-solo: resolved from the save in enter()
          teamId: 1,
          nickname: '',
        },
      ],
      stocks: PLAYER_STOCKS,
      crates: true,
      powerupIds: [...ALL_POWERUP_IDS], // synth-solo: replaced by save unlocks in enter()
      seed: opts.seed ?? -1,
      levelId: opts.levelId ?? 1,
      ...(opts.stageId !== undefined ? { stageId: opts.stageId } : {}),
    };
    assertMatchConfig(this.match);
    this.level = isVersus(this.match.mode) ? null : this.match.level ?? levelById(this.match.levelId ?? opts.levelId ?? 1);
    this.matchState = createMatchState(this.match.players.length, this.match.stocks, this.match.rules?.timeLimitFrames);
    this.hitStats = new HitStats(this.matchState);
    if (this.match.rules?.launch) {
      this.matchState.practice = createPractice('launch');
      this.matchState.launchDistance = 0;
    } else if (this.match.rules?.lesson) {
      this.matchState.practice = createPractice('lesson');
    }
    this.localSlot = opts.localSlot ?? 0;
    if (this.localSlot < 0 || this.localSlot >= this.match.players.length) {
      throw new Error(`localSlot ${this.localSlot} is outside this ${this.match.players.length}-player match`);
    }
    if (this.match.players.length > 1 && (opts.intentSources
      ? opts.intentSources.length !== this.match.players.length
      : this.match.players.filter(({ cpuLevel }) => cpuLevel === undefined).length > 1)) {
      throw new Error('Multiplayer GameplayScreen requires exactly one intent source per player');
    }
  }

  /** All pooled mobs, stable order (dead ones are `!alive`) — sim iterates this. */
  private get mobs(): readonly Mob[] {
    return this.mobPool ? this.mobPool.all : EMPTY_MOBS;
  }

  private get localPlayer(): Player | null {
    return this.players[this.localSlot] ?? null;
  }

  enter(game: Game): void {
    this.enterGame = game;
    resetMobAttackTokens();
    resetEntityIds(); // deterministic entity ids: nothing constructs mid-match (MobPool)
    const match = this.match;
    const stageDef = stageById(match.level?.stageId ?? match.stageId ?? this.level?.stageId ?? 'rooftop', this.level?.id);
    const rules = match.rules;
    const enemyPool = rules?.endless ? match.level?.endlessEnemies ?? waveEnemyPool(1) : undefined;

    const rng = createSimRngSet(
      match.seed >= 0 ? match.seed : ((Math.random() * 0xffffffff) >>> 0), // det-ok: seeds SOLO only; net passes a shared seed
    );
    this.rng = rng;

    this.stage = buildStage(stageDef, game.renderer.scene, this.level?.id);
    const route = islandRoute(stageDef.id, this.level?.id);
    if (route) {
      this.island = new IslandEvents(route.event, this.stage.colliders, stageDef.platforms);
      this.islandView = new IslandEventView(game.renderer.scene, this.island);
    }
    this.arena = arenaFor(stageDef.id, this.level?.id);
    const trackAction = this.arena !== null || this.opts.fightMode === 'bossRush';
    this.spentWind = 0;
    if (this.arena) this.arenaMarks = new ArenaMarks(game.renderer.scene, this.arena, match.players.length);
    this.particles = new Particles(game.renderer.scene);
    this.trails = new Trails(game.renderer.scene);
    const viewSeed = match.seed >= 0 ? match.seed : 0;
    this.cameraRig = new CameraRig(game.renderer.camera, {
      settings: () => game.save.settings,
      touch: game.input.isTouch,
      lesson: rules?.lesson,
      seed: viewSeed,
      thumbs: touchThumbZones,
      localIndex: this.localSlot,
    });
    this.cameraRig.setStage(stageDef);
    this.fx = new FxDirector(game.renderer.scene, {
      surface: stageDef.id === LAUNCHPAD.id ? undefined : stageDef.theme,
      camera: this.cameraRig,
      settings: () => game.save.settings,
      localSlot: this.localSlot,
      seed: viewSeed,
      teamColor: (teamId) => this.players.find((p) => p.teamId === teamId)?.def.palette.glow,
    });
    this.motionFx = new MotionFx(this.fx);
    this.motionCues = new MotionCues((cue) => game.events.emit('motion', cue));
    this.hitResolver = new HitResolver();
    this.hitResolver.onPlayerHitPlayer = (victimSlot, attackerSlot) => {
      const slot = this.matchState.slots[victimSlot];
      if (!slot) return;
      slot.lastHitBySlot = attackerSlot;
      slot.lastHitTimer = 4;
    };
    this.physics = new PhysicsWorld();
    this.mobPool = new MobPool(game.renderer.scene);
    if (this.level) this.mobPool.prewarm(enemyPool ? endlessPrewarm(this.level, enemyPool) : this.level);
    this.pickupManager = new PickupManager(game.renderer.scene, rng.drops, (gold, material) => {
      // Direct sim credit (rollback-safe) — the loot EVENT is audio/UI only.
      this.goldEarned += gold;
      if (material) this.materialsEarned[material] = (this.materialsEarned[material] ?? 0) + 1;
    });
    const projectileManager = new ProjectileManager(game.renderer.scene);
    this.threatMarks = new ThreatMarks(game.renderer.scene);
    this.projectileManager = projectileManager;
    // Crate table must be identical on every peer: synth-solo keeps the save-
    // derived unlocks (classic behavior); real configs carry it explicitly.
    const powerupIds = this.isSynthSolo ? unlockedPowerupIds(game.save) : match.powerupIds;
    const crateIds = rules?.powerup
      ? powerupIds.filter((id) => id === 'healOrb' || id === 'shieldBubble') : powerupIds;
    this.powerupSpawner = match.crates
      ? new PowerupSpawner(game.renderer.scene, crateIds, rng.drops,
        rules?.crateInterval === undefined ? undefined : Math.ceil(rules.crateInterval / TIMESTEP))
      : new PowerupSpawner(game.renderer.scene, [], rng.drops);

    // --- players (slot order) ---
    const sources = this.opts.intentSources ?? buildIntentSources(match, this.opts.intentSource ?? game.input);
    this.players = [];
    this.sidekicks = [];
    this.thinkers.length = 0;
    for (let i = 0; i < match.players.length; i += 1) {
      const setup = match.players[i]!;
      const base = characterById(setup.characterId);
      // A chosen look recolours the rig, trail and sparks; the fighter's numbers stay the same.
      const skin = setup.skin ?? (this.isSynthSolo ? game.save.skins[base.id] : undefined);
      const def = skin ? { ...base, palette: paletteFor(base.id, skin) } : base;
      const source = sources[i] ?? game.input;
      if (isThinkingSource(source)) this.thinkers.push({ slot: i, source });
      const player = new Player(def, source);
      player.setTeam(setup.teamId);
      player.slotIndex = i;
      player.stocks = rules?.startingStocks?.[i] ?? match.stocks;
      this.matchState.slots[i]!.stocks = player.stocks;
      const spawn = this.spawnPointFor(stageDef, i);
      player.koReset(spawn);
      this.hitStats.watchVictim(player);
      this.applyStartDamage(player);
      player.facing = spawn.x <= 0 ? 1 : -1; // face stage center
      const weapon = weaponById(setup.weaponId);
      player.equipWeapon(weapon, buildWeaponModel(weapon));
      if (rules?.powerup) player.holdMatchPowerup(powerupById(rules.powerup));
      game.renderer.scene.add(player.group);
      this.players.push(player);

      // Sidekicks: campaign/co-op only (synth-solo keeps the save's equipped one).
      const sidekickId = this.isSynthSolo ? game.save.equippedSidekick : setup.sidekickId;
      if (sidekickId && !isVersus(match.mode)) {
        const sidekick = new Sidekick(sidekickById(sidekickId), player, projectileManager, () => this.liveFighters);
        game.renderer.scene.add(sidekick.group);
        this.sidekicks.push(sidekick);
      } else {
        this.sidekicks.push(null);
      }
    }

    bindControlSettings(() => game.save.settings);
    // Every picture of a fighter in the fight (HUD card, opening, winner card) wears the look it fights in.
    this.fighterLooks = match.players.map((setup) => ({
      ...setup,
      skin: setup.skin ?? (this.isSynthSolo ? game.save.skins[characterById(setup.characterId).id] : undefined),
    }));
    this.hud = new Hud({
      slot: this.localSlot,
      fighters: this.fighterLooks,
      teams: match.mode === 'teams',
      touch: game.input.isTouch,
      settings: () => game.save.settings,
    });
    // A ring under every fighter in its HUD card's colour; the player's own is the bold one.
    this.fighterRings = new FighterRings(game.renderer.scene, match.players.map((p, i) => ({
      color: fighterColor(match.mode === 'teams', i, p.teamId),
      you: i === this.localSlot,
    })));
    // A human player's fighter hidden behind a boss or big enemy shows through it in its ring's colour.
    this.fighterXrays = new FighterXrays(match.players.flatMap((p, i) => p.cpuLevel === undefined && this.players[i]
      ? [{ fighter: this.players[i]!, color: fighterColor(match.mode === 'teams', i, p.teamId) }]
      : []), trackAction);

    const players = this.players;
    this.ctx = {
      particles: this.particles,
      trails: this.trails,
      rng,
      stage: {
        colliders: this.stage.colliders,
        blast: stageDef.blast,
        respawnPoint: stageDef.respawnPoint,
      },
      players,
      nearestAlivePlayer: (x, y) => {
        let best: Player | null = null;
        let bestDist = Number.POSITIVE_INFINITY;
        for (let i = 0; i < players.length; i += 1) {
          const player = players[i]!;
          if (!player.alive) continue;
          const dx = player.body.pos.x - x;
          const dy = player.body.pos.y - y;
          const d = dx * dx + dy * dy;
          if (d < bestDist) {
            bestDist = d;
            best = player;
          }
        }
        return best;
      },
      requestHitbox: (h) => {
        this.hitStats.watchAttacker(h.attacker);
        this.hitResolver?.submit(h);
        if (DEBUG && this.debugSubmittedHitboxes.length < DEBUG_HITBOX_SLOTS) {
          this.debugSubmittedHitboxes.push(h);
        }
      },
      fireProjectile: (def, attackDef, x, y, facing, faction, teamId, power, ownerSlot) => {
        this.projectileManager?.fire(def, x, y, facing, faction, teamId, power, attackDef, ownerSlot);
      },
      shotInFlight: (slot) => this.projectileManager?.inFlight(slot) ?? false,
    };

    if (this.matchState.practice) this.mountPractice(game, stageDef);

    if (this.level && !this.matchState.practice) {
      this.waveSpawner = new WaveSpawner(
        this.level,
        stageDef.enemySpawns,
        (enemyId, pos) => {
          this.spawnMob(game, enemyId, pos);
        },
        (pos) => this.telegraphSpawn(game, pos),
        enemyPool ? (number) => generateEndlessWave(match.seed, number, enemyPool) : undefined,
      );
      this.waveSpawner.onAllWavesCleared = () => this.handleAllWavesCleared(game);
      if (enemyPool) {
        for (const mob of this.mobs) mob.prepareWaveMark();
      }
      // Direct sim callback (rollback-safe) — the waveCleared EVENT is audio/UI only.
      this.waveSpawner.onWaveCleared = () => {
        this.matchState.wavesCleared += 1;
        if (rules?.endless && endlessStockBonus(this.matchState.wavesCleared)) {
          for (const [slot, player] of this.players.entries()) {
            if (player.stocks <= 0) continue;
            player.stocks = Math.min(MODE_TUNING.maxStocks, player.stocks + 1);
            this.matchState.slots[slot]!.stocks = player.stocks;
          }
        }
        this.pickupManager?.vacuumAll();
      };
    }

    if (this.matchState.practice?.kind === 'launch') {
      this.launchReadout = new LaunchReadout();
      this.launchReadout.update(this.modeReadout());
    }

    this.simView = {
      frame: 0,
      dt: TIMESTEP,
      slot: 0,
      mode: match.mode,
      stage: stageDef,
      players: this.players,
      mobs: this.practiceBag ? this.practiceTargets : this.mobs,
      boss: null,
      projectiles: projectileManager,
      crates: this.powerupSpawner,
    };

    // Register every snapshot-referenceable object's net id (rollback).
    this.registry.clear();
    for (let i = 0; i < this.players.length; i += 1) {
      this.registry.register(this.players[i]!.id, this.players[i]!);
    }
    for (let i = 0; i < this.mobs.length; i += 1) {
      const mob = this.mobs[i]!;
      this.registry.register(mob.id, mob);
      this.hitStats.watchVictim(mob);
    }
    if (this.practiceBag) {
      this.registry.register(this.practiceBag.id, this.practiceBag);
      this.hitStats.watchVictim(this.practiceBag);
    }
    projectileManager.registerNetIds(this.registry);

    if (DEBUG) this.createDebug(game);
    // Practice fights have no countdown and bring their own coach and counters.
    if (!this.matchState.practice) this.show = new Show({
      trackAction,
      scene: game.renderer.scene,
      camera: game.renderer.camera,
      stage: stageDef,
      settings: () => game.save.settings,
      touch: game.input.isTouch,
      localSlot: this.localSlot,
      mode: match.mode,
      fightMode: this.opts.fightMode,
      title: this.opts.title,
      level: this.level,
      fighters: this.fighterLooks,
      totalWaves: rules?.endless ? 0 : this.waveSpawner?.totalWaves ?? 0,
      endless: rules?.endless === true,
      endBeat: CLEAR_BEAT_SECONDS,
      respawnOffsetX: (slot) => this.respawnOffsetX(slot),
      cameraView: () => this.cameraRig?.viewRect() ?? null,
    });
    // Everything the fight starts with is in the scene: grade, fit shadows, compile under the countdown.
    game.renderer.setStageTheme(stageDef.theme);
    void game.renderer.warmUp(this.matchState.practice !== undefined);
    if (typeof document !== 'undefined' && !rules?.lesson) {
      const dance = this.danceButton = document.createElement('button');
      dance.className = 'bf-dance-now';
      dance.type = 'button';
      dance.hidden = true;
      dance.title = 'Dance (B)';
      dance.setAttribute('aria-label', 'Dance');
      dance.append(danceMark(equippedDance(game.save)));
      if (!game.input.isTouch) dance.append(Object.assign(document.createElement('span'), { textContent: 'B' }));
      document.body.append(dance);
      this.dances = new DanceMenu(game, () => this.canEmote(game), id => {
        if (this.playEmote(this.localSlot, id)) this.opts.onEmote?.(id);
      });
      dance.addEventListener('click', () => this.dances?.perform());
    }
    game.input.setGameplayControlsActive(true);
    game.input.setTouchFightState?.('fighting');
    // Next from the World 1 victory and online co-op can skip the map.
    if (this.level?.id === WORLD_ONE_END + 1) {
      game.events.emit('starfallArrival', { levelsBeaten: game.save.levelsBeaten });
    }
    game.events.emit('music', {
      mood: 'battle',
      theme: stageDef.theme,
      localSlot: this.localSlot,
      panExtent: rules?.launch ? 14 : Math.max(-stageDef.blast.left, stageDef.blast.right) * 0.72,
    });
  }

  /** Versus: per-slot spawn table (mirrored defaults if a stage lacks one). */
  private spawnPointFor(stageDef: ReturnType<typeof stageById>, index: number): Vec2 {
    if (this.match.players.length === 1) return stageDef.playerSpawn;
    const table = stageDef.versusSpawns;
    if (table && table[index]) return table[index]!;
    const spread = 6 + index * 2;
    return { x: index % 2 === 0 ? -spread : spread, y: 0.5 };
  }

  private canEmote(game: Game): boolean {
    return (this.opts.emotesActive?.() ?? game.screens.top === this) &&
      !this.levelEnding && this.matchState.frame > MATCH_COUNTDOWN_FRAMES &&
      !!this.localPlayer?.alive && !this.matchState.slots[this.localSlot]?.eliminated;
  }

  playEmote(slot: number, id: DanceId): boolean {
    if (this.levelEnding || this.matchState.frame <= MATCH_COUNTDOWN_FRAMES || !this.enterGame) return false;
    return this.players[slot]?.playEmote(id, calmMotion(this.enterGame)) ?? false;
  }

  exit(game: Game): void {
    this.dances?.dispose();
    this.danceButton?.remove();
    this.show?.dispose();
    this.show = null;
    this.opts.onPracticeExit?.();
    this.coach?.dispose();
    this.coach = null;
    this.practiceBag?.dispose();
    this.practiceBag = null;
    this.practiceTargets = [];
    this.launchReadout?.dispose();
    this.launchReadout = null;
    this.hud?.dispose();
    this.hud = null;
    this.fx?.dispose();
    this.fx = null;
    for (let i = 0; i < this.sidekicks.length; i += 1) this.sidekicks[i]?.dispose();
    this.sidekicks = [];
    this.boss?.dispose();
    this.boss = null;
    this.initialBossState = null;
    this.bossSpawned = false;
    for (let i = 0; i < this.players.length; i += 1) this.players[i]!.dispose();
    this.players = [];
    this.thinkers.length = 0;
    this.simView = null;
    this.mobPool?.dispose();
    this.mobPool = null;
    this.projectileManager?.dispose();
    this.projectileManager = null;
    this.threatMarks?.dispose();
    this.threatMarks = null;
    this.islandView?.dispose();
    this.islandView = null;
    this.island = null;
    this.arenaMarks?.dispose();
    this.arenaMarks = null;
    this.arena = null;
    this.motionFx = null;
    this.motionCues = null;
    this.fighterRings?.dispose();
    this.fighterRings = null;
    this.fighterXrays?.dispose();
    this.fighterXrays = null;
    this.powerupSpawner?.dispose();
    this.powerupSpawner = null;
    this.pickupManager?.dispose();
    this.stage?.dispose();
    game.renderer.setStageTheme(null);
    if (this.particles) disposeParticles(this.particles, game.renderer.scene);
    if (this.trails) disposeTrails(this.trails, game.renderer.scene);
    this.cameraRig?.dispose();
    this.destroyDebug();
    game.input.setGameplayControlsActive(false);
    game.input.setTouchFightState?.('fighting');
    game.input.setAimAnchor(null);
    this.stage = null;
    this.enterGame = null;
    this.particles = null;
    this.trails = null;
    this.cameraRig = null;
    this.hitResolver = null;
    this.physics = null;
    this.ctx = null;
    this.waveSpawner = null;
    this.pickupManager = null;
    game.input.setWeaponCooldown(0);
  }

  update(game: Game, dt: number): void {
    const ctx = this.ctx;
    const stage = this.stage;
    const physics = this.physics;
    const hitResolver = this.hitResolver;
    const particles = this.particles;
    const trails = this.trails;
    const pickupManager = this.pickupManager;
    const projectileManager = this.projectileManager;
    const powerupSpawner = this.powerupSpawner;
    if (
      this.players.length === 0
      || !ctx
      || !stage
      || !physics
      || !hitResolver
      || !particles
      || !trails
      || !pickupManager
      || !projectileManager
      || !powerupSpawner
    ) {
      return;
    }

    if ((!this.levelEnding || (this.matchState.practice && !this.practiceResultSent)) && game.input.state.pausePressed && this.opts.onPause) {
      this.opts.onPause();
      return;
    }

    const practice = this.matchState.practice;
    if (practice && this.levelEnding) {
      if (!simPhase.resimulating) this.updateViewTail(game, dt);
      return;
    }

    this.matchState.frame += 1;

    // Every mode starts on the same deterministic 3-2-1-GO freeze. In
    // netplay the frame gate is rollback-safe; campaign gets the same intro.
    if (this.matchState.frame <= MATCH_COUNTDOWN_FRAMES) {
      if (!simPhase.resimulating) this.updateViewTail(game, dt);
      return;
    }

    if (!this.levelEnding) {
      this.matchState.fightFrames += 1;
      this.island?.seek(this.matchState.fightFrames);
      if (this.matchState.timeLeft > 0) this.matchState.timeLeft -= 1;
    }
    hitResolver.beginStep();
    this.debugSubmittedHitboxes.length = 0;
    this.updateRespawns(ctx, dt);

    if (!this.levelEnding) {
      this.waveSpawner?.stepMobs(this.mobs, ctx);
      this.waveSpawner?.update(dt, ctx);
      this.updateBossSpawn(game, dt);
    }

    const gravity = this.match.rules?.gravityScale;
    if (gravity !== undefined) {
      for (const [index, player] of this.players.entries()) {
        this.gravityBefore[index] = player.body.gravityScale;
        player.body.gravityScale *= gravity;
      }
    }
    const bag = this.practiceBag;
    const local = practice ? this.localPlayer : null;
    const priorX = local?.body.pos.x ?? 0;
    const priorJumps = local?.jumpsUsed ?? 0;
    const wasGrounded = local?.body.grounded === true;
    const priorCooldown = local?.weaponCooldown ?? 0;
    const priorDamage = bag?.damage ?? 0;
    this.practiceMeleeHit = false;
    this.practiceLaunchHit = false;
    this.runThinkers(dt);
    if (gravity !== undefined) {
      for (const [index, player] of this.players.entries()) player.body.gravityScale = this.gravityBefore[index]!;
    }
    for (let i = 0; i < this.players.length; i += 1) {
      const player = this.players[i]!;
      const grounded = player.body.grounded;
      const frozen = player.hitstopTimer > 0;
      if (player.alive) player.update(ctx, dt);
      if (this.arena && !this.levelEnding && !frozen) {
        this.spentWind = rideArena(this.arena, this.matchState.fightFrames, player, grounded, gravity ?? 1, this.spentWind);
        this.island?.affect(player);
      }
      const slot = this.matchState.slots[i]!;
      if (slot.lastHitTimer > 0) {
        slot.lastHitTimer = Math.max(0, slot.lastHitTimer - dt);
        if (slot.lastHitTimer === 0) slot.lastHitBySlot = -1;
      }
    }
    for (let i = 0; i < this.mobs.length; i += 1) {
      const mob = this.mobs[i]!;
      if (!mob.alive) continue;
      const frozen = mob.hitstopTimer > 0;
      mob.update(ctx, dt);
      if (!this.levelEnding && !frozen) this.island?.affect(mob);
    }
    if (this.boss?.alive) this.boss.update(ctx, dt);
    bag?.update(ctx, dt);

    this.physicsBodies.length = 0;
    this.liveFighters.length = 0;
    for (let i = 0; i < this.players.length; i += 1) this.collectLiveFighter(this.players[i]!);
    for (let i = 0; i < this.mobs.length; i += 1) this.collectLiveFighter(this.mobs[i]!);
    if (this.boss) this.collectLiveFighter(this.boss);
    if (bag) this.collectLiveFighter(bag);
    if (!this.levelEnding) {
      for (let i = 0; i < this.sidekicks.length; i += 1) this.sidekicks[i]?.update(ctx, dt);
    }
    projectileManager.update(ctx, dt, this.liveFighters);
    pickupManager.collectBodies(this.physicsBodies);
    if (!this.levelEnding) this.island?.carry(this.physicsBodies);

    if (gravity !== undefined) {
      for (const [index, fighter] of this.liveFighters.entries()) {
        this.gravityBefore[index] = fighter.body.gravityScale;
        fighter.body.gravityScale *= gravity;
      }
    }
    const bagFallSpeed = bag && bag.hitstopTimer <= 0
      ? Math.max(0, -(bag.body.vel.y + GRAVITY * bag.body.gravityScale * dt)) : 0;
    physics.step(this.physicsBodies, stage.colliders, dt);
    this.separateFighters(dt);
    if (bag && practice?.kind === 'launch' && !practice.launched) keepBagOnPad(bag.body);
    for (let i = 0; i < this.liveFighters.length; i += 1) {
      this.liveFighters[i]!.afterPhysics(ctx);
    }

    if (bag && practice?.kind === 'launch') bounceOnField(practice, bag.body, bagFallSpeed);

    projectileManager.submitHitboxes(ctx);
    this.combatTargets.length = 0;
    for (let i = 0; i < this.liveFighters.length; i += 1) this.combatTargets.push(this.liveFighters[i]!);
    projectileManager.collectDestructibleTargets(this.combatTargets);
    this.hitStats.clearContact();
    // A lost fight's beat is for the kind words: nothing can be hurt or knocked out in it, and
    // nothing picked up (its loot was banked when it was lost).
    const lostBeat = this.levelEnding && !this.levelWon;
    if (!lostBeat) hitResolver.resolve(this.combatTargets, practice ? null : stage.def.blast);
    this.hitStats.clearContact();
    if (gravity !== undefined) {
      for (const [index, fighter] of this.liveFighters.entries()) fighter.body.gravityScale = this.gravityBefore[index]!;
    }

    if (!lostBeat) pickupManager.update(ctx, dt, this.players);
    if (!this.levelEnding) powerupSpawner.update(ctx, dt, this.players);
    game.input.setWeaponCooldown(this.localPlayer?.weaponCooldownFrac ?? 0);

    if (practice && bag && local) {
      this.stepPractice(game, bag, local, { priorX, priorJumps, wasGrounded, priorCooldown, priorDamage });
    }
    for (let i = 0; i < this.players.length; i += 1) this.checkPlayerBlast(game, i);
    this.evaluateVersusEnd(game);
    for (let i = 0; i < this.mobs.length; i += 1) this.checkMobBlast(game, this.mobs[i]!);
    // Boss ring-out: bosses can't be KO'd off-stage, but knocking one out
    // costs it 8% health and it respawns from the sky (Ryder's rule).
    if (this.boss?.alive && stage) {
      const b = this.boss.body;
      const bx = b.pos.x;
      const by = b.pos.y + b.height * 0.5;
      const blast = stage.def.blast;
      if (bx < blast.left || bx > blast.right || by < blast.bottom || by > blast.top) {
        game.events.emit('screenShake', { amount: 1.2 });
        if (!simPhase.resimulating) {
          this.fx?.koBurst({ x: bx, y: by }, travelDir(b.vel), this.boss.def.palette.glow, 1);
        }
        this.boss.ringOutPenalty(0, blast.top - 3);
      }
    }

    // Sweep dead mobs (KO'd last frame — drops/splits already handled) back to
    // the pool. Slots stay in `mobs` (stable order — netplay determinism);
    // release is idempotent and hides the rig.
    for (let i = 0; i < this.mobs.length; i += 1) {
      const mob = this.mobs[i]!;
      if (!mob.alive && mob.hitstopTimer <= 0) this.mobPool?.release(mob);
    }

    if (this.matchState.timeLeft === 0 && !this.levelEnding) {
      if (isVersus(this.match.mode)) this.evaluateVersusEnd(game, true);
      else this.beginLevelFailed(game);
    }
    this.keepLostResult();
    if (simPhase.netMode && this.match.mode === 'coop' && this.levelEnding) {
      // The room waits for this beat on the shared sim clock, including in a resim.
      this.levelEndTimer = Math.max(0, this.levelEndTimer - dt);
    }
    if (!simPhase.resimulating) this.updateViewTail(game, dt);
  }

  /**
   * A lost fight keeps the result it had on the step it was lost: nothing in its beat can change it.
   * Taken inside the step, so every player banks flying loot on the same frame, and dropped again when a
   * rollback takes the loss away.
   */
  private keepLostResult(): void {
    const lost = this.levelEnding && !this.levelWon && !!this.level && !isVersus(this.match.mode) && !this.matchState.practice;
    if (!lost) this.lostResult = null;
    else if (!this.lostResult) this.lostResult = this.levelResult();
  }

  /** Computer-controlled fighters look at the stage and set their intents for this step. */
  private runThinkers(dt: number): void {
    const view = this.simView;
    if (!view || this.thinkers.length === 0) return;
    view.frame = this.matchState.frame;
    view.dt = dt;
    view.mobs = this.practiceBag ? this.practiceTargets : this.mobs;
    view.boss = this.boss?.alive ? this.boss : null;
    for (let i = 0; i < this.thinkers.length; i += 1) {
      const thinker = this.thinkers[i]!;
      view.slot = thinker.slot;
      thinker.source.think(view);
    }
  }

  /**
   * View only: where the boss's coming hit lands, the ring under each fighter, a
   * ring on every enemy shot in flight, and the effects read from motion (skid
   * dust, shot trails and end marks).
   */
  private drawDangerMarks(game: Game, dt: number): void {
    const stage = this.ctx?.stage;
    if (!stage) return;
    const motion = !game.save.settings.reducedMotion;
    this.drawArena(game);
    if (this.boss && this.bossSpawned) this.boss.drawWarnings(stage, dt, motion);
    else this.boss?.hideWarnings();
    // Once the fight is over the rings go: the end beat's close shot is the fighters' own.
    this.fighterRings?.update(this.levelEnding ? NO_FIGHTERS : this.players, stage);
    this.fighterXrays?.update(this.bossSpawned ? this.boss : null, this.mobs, stage.colliders, this.levelEnding);
    this.motionCues?.update(this.players, dt);
    if (!this.projectileManager) return;
    const shots = this.projectileManager.threats;
    this.threatMarks?.draw(shots, stage, dt, motion);
    this.motionFx?.update(this.players, shots, dt);
  }

  private drawArena(game: Game): void {
    this.islandView?.draw(!motionReduced(game.save.settings), this.levelEnding);
    this.arenaMarks?.draw(this.levelEnding ? 0 : this.matchState.fightFrames,
      this.players, this.spentWind, !motionReduced(game.save.settings));
  }

  /** Everything after deterministic simulation: camera, HUD, audio cues, flow. */
  private updateViewTail(game: Game, dt: number): void {
    if (this.practiceBag) this.practiceBag.reconcileView();
    this.updateCamera();
    this.cameraRig?.update(dt);
    this.fx?.update(dt);
    this.stage?.update(dt, game.save.settings);
    this.particles?.update(dt);
    this.trails?.update(dt);
    let localOut = false;
    for (let slot = 0; slot < this.players.length; slot += 1) {
      const player = this.players[slot]!;
      // Co-op never marks a fighter out, so a fighter down with no lives left shows OUT too.
      const out = this.matchState.slots[slot]!.eliminated || (!player.alive && player.stocks <= 0);
      if (out || this.levelEnding) player.stopEmote();
      this.hud?.setPlayer(slot, player.damage, player.stocks, out);
      if (slot === this.localSlot) localOut = out;
    }
    // Out, only pause stays (to leave); once the fight is over, no touch controls at all.
    game.input.setTouchFightState?.(touchFightState(localOut, this.levelEnding));
    // Once the fight is over the picture is the fighters': the HUD leaves with the touch controls.
    this.hud?.setMoment(this.levelEnding);
    this.hud?.setBoss(this.boss?.alive ? this.boss.bossDef.name : null, this.boss?.hpFrac ?? 0);
    // A fight with one wave (a boss leg, a single rush) has nothing to count.
    const waves = this.waveSpawner;
    if (waves && (this.match.rules?.endless || waves.totalWaves > 1)) {
      this.hud?.setWaves(waves.currentWaveNumber, waves.totalWaves);
    }
    // Big Launch draws its own large distance counter; every other fight uses the HUD's readout.
    if (this.launchReadout) this.launchReadout.update(this.modeReadout());
    else this.hud?.setReadout(this.modeReadout());
    if (this.practiceBag) this.updatePracticeView(game, dt);
    this.drawDangerMarks(game, dt);
    this.updateShow(dt);
    if (DEBUG) this.updateDebug(dt);
    // Navigation/persist callbacks never fire mid-resim; the 2.2s end beat
    // vastly exceeds the rollback window, so the deferral can't diverge.
    this.updateLevelEnd(game, dt);
  }

  /** Hands the show layer what the fight holds this frame (after the camera has placed itself). */
  private updateShow(dt: number): void {
    const show = this.show;
    if (!show) return;
    const feed = this.showFeed;
    const state = this.matchState;
    feed.frame = state.frame;
    feed.ended = this.levelEnding;
    feed.won = this.levelWon;
    feed.endBeatLeft = this.levelEndTimer;
    feed.timeUp = state.timeLeft === 0;
    feed.placements = state.placements;
    feed.slots = state.slots;
    feed.players = this.players;
    feed.boss = this.bossSpawned ? this.boss : null;
    feed.bossDefeated = state.bossDefeated;
    feed.wavesCleared = state.wavesCleared;
    feed.crates = this.powerupSpawner;
    feed.mobs = this.mobs;
    show.update(dt, feed);
  }

  // --- rollback snapshot surface (driven by net/RollbackSession) ---

  writeSnapshot(io: StateIO): void {
    io.beginWrite();
    this.syncSnapshot(io);
  }

  readSnapshot(io: StateIO): void {
    io.beginRead();
    this.syncSnapshot(io);
  }

  private syncSnapshot(io: StateIO): void {
    const registry = this.registry;
    syncMatchState(this.matchState, io);
    this.island?.sync(io, this.matchState.fightFrames);
    if (this.arena?.kind === 'wind') this.spentWind = io.i32(this.spentWind);
    this.goldEarned = io.f64(this.goldEarned);
    this.materialsEarned.boneShard = io.f64(this.materialsEarned.boneShard ?? 0);
    this.materialsEarned.slimeGoo = io.f64(this.materialsEarned.slimeGoo ?? 0);
    this.materialsEarned.ghostEssence = io.f64(this.materialsEarned.ghostEssence ?? 0);
    this.materialsEarned.feather = io.f64(this.materialsEarned.feather ?? 0);
    this.materialsEarned.energyCore = io.f64(this.materialsEarned.energyCore ?? 0);
    this.levelEnding = io.bool(this.levelEnding);
    this.levelWon = io.bool(this.levelWon);
    this.levelEndTimer = io.f64(this.levelEndTimer);
    this.levelEndSent = io.bool(this.levelEndSent);
    this.bossSpawnQueued = io.bool(this.bossSpawnQueued);
    this.bossSpawnTimer = io.f64(this.bossSpawnTimer);
    this.bossSpawned = io.bool(this.bossSpawned);
    const tokens = io.i32(getMobAttackTokens());
    if (io.reading) setMobAttackTokens(tokens);
    if (this.rng) {
      syncRng(this.rng.ai, io);
      syncRng(this.rng.drops, io);
      syncRng(this.rng.spawn, io);
      syncRng(this.rng.reserve, io);
    }
    for (let i = 0; i < this.players.length; i += 1) this.players[i]!.syncState(io, registry);
    for (let i = 0; i < this.sidekicks.length; i += 1) this.sidekicks[i]?.syncState(io);
    for (let i = 0; i < this.mobs.length; i += 1) this.mobs[i]!.syncState(io, registry);
    this.practiceBag?.syncState(io, registry);
    if (io.reading && this.bossSpawned && !this.boss && this.enterGame) {
      this.ensureBoss(this.enterGame);
    }
    if (io.reading && !this.bossSpawned && this.boss && this.initialBossState) {
      this.initialBossState.beginRead();
      this.boss.syncState(this.initialBossState, registry);
      this.boss.alive = false; // rolled back before the boss existed
    }
    if (this.boss && this.bossSpawned) this.boss.syncState(io, registry);
    this.projectileManager?.syncState(io, registry);
    this.pickupManager?.syncState(io, registry);
    this.powerupSpawner?.syncState(io);
    this.waveSpawner?.syncState(io);
  }

  /** Post-rollback view repair — sync all visuals to the restored sim state. */
  reconcileView(): void {
    if (this.enterGame) this.drawArena(this.enterGame);
    for (let i = 0; i < this.players.length; i += 1) this.players[i]!.reconcileView();
    for (let i = 0; i < this.mobs.length; i += 1) this.mobs[i]!.reconcileView();
    this.practiceBag?.reconcileView();
    this.launchPost = Math.floor((this.matchState.launchDistance ?? 0) / POST_SPACING);
    if (this.matchState.practice && !this.levelEnding) {
      this.practiceResultWait = CLEAR_BEAT_SECONDS;
      this.practiceResultSent = false;
      this.launchScoreShown = false;
    }
    if (this.boss && this.bossSpawned) this.boss.reconcileView();
    else if (this.boss) this.boss.group.visible = false;
    this.projectileManager?.reconcileView();
    this.pickupManager?.reconcileView();
    this.powerupSpawner?.reconcileView();
  }

  render(game: Game, _alpha: number): void {
    const now = performance.now(); // det-ok: render FPS display only
    const dt = Math.max(0.0001, (now - this.lastRenderMs) / 1000);
    this.lastRenderMs = now;
    this.fps = 1 / dt;
    this.updateAimAnchor(game);
    this.updateLegend(game, now);
    if (this.danceButton) this.danceButton.hidden = !this.canEmote(game);
  }

  /**
   * View only: the key legend is whole for the opening of the fight and folds to its "?" chip
   * `LEGEND_FOLD_MS` after the player first moves, jumps, attacks or fires. It is whole again
   * while the fight is paused or HOW TO PLAY is open (both cover this screen), folding again
   * the same way once play is back. A warning mark under it puts it out of the way.
   */
  private updateLegend(game: Game, now: number): void {
    const hud = this.hud;
    if (!hud) return;
    if (fightCovered(game.screens.top, this, simPhase.netMode)) {
      this.legendFoldAt = -1;
      hud.setLegend(true, true);
      return;
    }
    if (this.legendFoldAt < 0 && this.matchState.frame >= LEGEND_FIGHT_FRAME) {
      const s = game.input.state;
      if (s.moveX !== 0 || s.jumpPressed || s.attackPressed || s.weaponPressed) this.legendFoldAt = now + LEGEND_FOLD_MS;
    }
    const open = this.legendFoldAt < 0 || now < this.legendFoldAt;
    this.legendAge += 1;
    if (this.legendAge >= LEGEND_READ_EVERY) {
      this.legendAge = 0;
      this.legendRect = hud.legendBox();
    }
    const box = this.legendRect;
    const clear = !box || !this.show?.marksOver(box.l, box.t, box.r, box.b);
    hud.setLegend(open, clear);
  }

  /**
   * Mouse aim is "which side of MY fighter is the pointer on", so the input
   * layer needs the fighter's on-screen x. View-only: the sim only ever sees
   * the resulting -1/0/+1, which travels with the rest of the input.
   */
  private updateAimAnchor(game: Game): void {
    const local = this.localPlayer;
    if (!local || !local.alive) {
      game.input.setAimAnchor(null);
      return;
    }
    const camera = game.renderer.camera;
    camera.updateMatrixWorld();
    const probe = this.aimProbe.copy(local.group.position);
    probe.y += local.body.height * 0.55;
    probe.project(camera);
    game.input.setAimAnchor(probe.z < 1 ? probe.x : null);
  }

  /**
   * Fighters are solid to each other (Ryder's rule: jump over enemies, don't
   * walk through them). Positional push-apart, weight-weighted; skipped for
   * anyone being launched/stunned so knockback still carries through, and for
   * ghosts (noclip) and respawn-invulnerable fighters.
   */
  private separateFighters(dt: number): void {
    const maxPush = 10 * dt; // shove speed cap: firm but not teleporty
    for (let i = 0; i < this.liveFighters.length; i += 1) {
      const a = this.liveFighters[i]!;
      if (!fighterIsSolid(a)) continue;
      for (let k = i + 1; k < this.liveFighters.length; k += 1) {
        const b = this.liveFighters[k]!;
        if (!fighterIsSolid(b)) continue;
        const overlapX =
          Math.min(a.body.maxX, b.body.maxX) - Math.max(a.body.minX, b.body.minX);
        if (overlapX <= 0) continue;
        const overlapY =
          Math.min(a.body.maxY, b.body.maxY) - Math.max(a.body.minY, b.body.minY);
        if (overlapY <= 0.05) continue; // airborne clearance — jumping over works
        const push = Math.min(overlapX, maxPush);
        const dir = a.body.pos.x <= b.body.pos.x ? -1 : 1;
        const total = a.weight + b.weight;
        if (b === this.practiceBag) {
          a.body.pos.x += dir * push;
        } else if (a === this.practiceBag) {
          b.body.pos.x -= dir * push;
        } else {
          a.body.pos.x += dir * push * (b.weight / total);
          b.body.pos.x -= dir * push * (a.weight / total);
        }
      }
    }
  }

  private spawnMob(_game: Game, enemyId: string, pos: Vec2): Mob | null {
    const pool = this.mobPool;
    const ctx = this.ctx;
    if (!pool || !ctx) return null;
    const mob = pool.obtain(enemyId);
    mob.koReset(pos);
    if (this.match.rules?.endless) {
      const wave = this.waveSpawner!.currentWaveNumber;
      const enemies = this.match.level?.endlessEnemies;
      mob.setEndlessWave(wave, endlessLaunchBonus(wave, this.level!.stageId, enemies), endlessRosterThreat(wave, enemies));
    }
    const target = ctx.nearestAlivePlayer(pos.x, pos.y);
    if (target) {
      mob.setTarget(target);
      mob.facing = mob.body.pos.x < target.body.pos.x ? 1 : -1;
    }
    return mob;
  }

  private telegraphSpawn(game: Game, pos: Vec2): void {
    this.particles?.directional(pos.x, pos.y + 0.1, 0, 1, COLOR_NEON_GREEN, 24, 4.2);
    game.events.emit('ui', { kind: 'confirm' });
  }

  private handleAllWavesCleared(game: Game): void {
    if (!this.level?.bossId) {
      this.beginLevelCleared(game);
      return;
    }
    if (this.bossSpawned || this.bossSpawnQueued || this.levelEnding) return;
    this.bossSpawnQueued = true;
    this.bossSpawnTimer = 1;
    this.pickupManager?.vacuumAll();
  }

  private updateBossSpawn(game: Game, dt: number): void {
    if (!this.bossSpawnQueued) return;
    this.bossSpawnTimer = Math.max(0, this.bossSpawnTimer - dt);
    if (this.bossSpawnTimer > 0) return;
    this.bossSpawnQueued = false;
    this.spawnBoss(game);
  }

  private spawnBoss(game: Game): void {
    const bossId = this.level?.bossId;
    const stage = this.stage;
    const target = this.ctx?.nearestAlivePlayer(0, 0);
    if (!bossId || !stage) return;

    const def = bossById(bossId);
    const boss = this.ensureBoss(game);
    if (!boss) return;
    const spawn = stage.def.respawnPoint;
    boss.koReset({ x: 0, y: spawn.y });
    boss.facing = target && boss.body.pos.x < target.body.pos.x ? 1 : -1;
    this.bossSpawned = true;
    game.events.emit('bossSpawned', { name: def.name, title: def.title });
    game.events.emit('bossHp', { frac: 1 });
    game.events.emit('music', { mood: 'boss' });
  }

  /** Construct the level boss once; later rollback timelines reuse the object. */
  private ensureBoss(game: Game): Boss | null {
    if (this.boss) return this.boss;
    const bossId = this.level?.bossId;
    if (!bossId) return null;
    const boss = this.createBoss(game, bossId);
    this.boss = boss;
    boss.setHealthScale(this.match.rules?.bossHealthScale ?? 1);
    this.hitStats.watchVictim(boss);
    this.registry.register(boss.id, boss);
    this.initialBossState = new StateIO(new ArrayBuffer(1024));
    boss.syncState(this.initialBossState, this.registry);
    game.renderer.scene.add(boss.group);
    return boss;
  }

  private createBoss(game: Game, bossId: NonNullable<LevelDef['bossId']>): Boss {
    const drops = (def: BossDef, x: number, y: number) => this.spawnBossDrops(def, x, y);
    const requestMinion = (enemyId: string, pos: Vec2) => this.spawnBossMinion(game, enemyId, pos);
    const defeated = (boss: Boss) => this.handleBossDefeated(game, boss);
    return new BOSS_CLASSES[bossId](drops, requestMinion, defeated);
  }

  private spawnBossMinion(game: Game, enemyId: string, pos: Vec2): Mob | null {
    if (this.levelEnding) return null;
    const mob = this.spawnMob(game, enemyId, pos);
    if (!mob) return null;
    mob.body.vel.y = Math.max(mob.body.vel.y, 3.2);
    mob.body.grounded = false;
    return mob;
  }

  private spawnBossDrops(def: BossDef, x: number, _y: number): void {
    const stage = this.stage;
    const pickupManager = this.pickupManager;
    if (!stage || !pickupManager) return;

    let plat = stage.def.platforms[0]!;
    for (const p of stage.def.platforms) if (p.w > plat.w) plat = p;
    const dropX = Math.min(plat.x + plat.w * 0.5 - 1, Math.max(plat.x - plat.w * 0.5 + 1, x));
    (pickupManager as unknown as BossDropPickupManager).spawnDrops(def, dropX, plat.y + 5);
  }

  private handleBossDefeated(game: Game, boss: Boss): void {
    if (this.boss !== boss) return;
    this.matchState.bossDefeated ||= !this.levelEnding;
    this.beginLevelCleared(game);
  }

  private collectLiveFighter(fighter: Fighter): void {
    if (!fighter.alive) return;
    this.liveFighters.push(fighter);
    if (fighter.hitstopTimer <= 0) this.physicsBodies.push(fighter.body);
  }

  private updateRespawns(ctx: WorldCtx, dt: number): void {
    if (this.levelEnding) return;
    for (let i = 0; i < this.players.length; i += 1) {
      const player = this.players[i]!;
      const slot = this.matchState.slots[i]!;
      if (player.alive || slot.respawnTimer <= 0 || slot.eliminated) continue;
      slot.respawnTimer = Math.max(0, slot.respawnTimer - dt);
      if (slot.respawnTimer === 0 && player.stocks > 0) {
        player.respawn(ctx, this.respawnOffsetX(i));
        this.applyStartDamage(player);
      }
    }
  }

  /** Stagger multi-player respawn positions so simultaneous KOs don't stack. */
  private respawnOffsetX(index: number): number {
    return this.players.length === 1 ? 0 : (index - (this.players.length - 1) * 0.5) * 2.5;
  }

  private checkPlayerBlast(game: Game, index: number): void {
    const stage = this.stage;
    const fighter = this.players[index]!;
    if (!stage || !fighter.alive || this.levelEnding) return;
    const x = fighter.body.pos.x;
    const y = fighter.body.pos.y + fighter.body.height * 0.5;
    const blast = stage.def.blast;
    const practice = this.matchState.practice;
    const padOnly = practice?.kind === 'launch' && !practice.launched;
    if (x >= blast.left && x <= (padOnly ? 12 : blast.right) && y >= blast.bottom && y <= blast.top) return;

    if (this.matchState.practice && this.ctx) {
      fighter.koReset(stage.def.playerSpawn);
      game.events.emit('respawn', { slot: index, pos: stage.def.playerSpawn, color: fighter.def.palette.glow });
      return;
    }

    const pos = { x, y };
    game.events.emit('ko', {
      pos,
      isPlayer: true,
      color: fighter.def.palette.glow,
      slot: index,
      stocksLeft: Math.max(0, fighter.stocks - 1),
      side: blastSide(blast, x, y),
      dir: travelDir(fighter.body.vel),
    });
    game.events.emit('screenShake', { amount: 1.35 });
    fighter.beginKo();

    const slot = this.matchState.slots[index]!;
    slot.stocksLost += 1;
    // KO credit: whoever hit this player in the last 4s scores it (versus).
    if (slot.lastHitBySlot >= 0) {
      const scorer = this.matchState.slots[slot.lastHitBySlot];
      if (scorer && slot.lastHitBySlot !== index) {
        scorer.kos += 1;
        if (blastSide(blast, x, y) === 'top') scorer.ringOutsTop += 1;
      }
    }

    fighter.stocks -= 1;
    slot.stocks = fighter.stocks;
    if (fighter.stocks > 0) {
      slot.respawnTimer = RESPAWN_DELAY;
      return;
    }

    // Out of stocks — mode decides what that means.
    switch (this.match.mode) {
      case 'campaign':
        this.beginLevelFailed(game);
        break;
      case 'coop': {
        // Level fails only when EVERY player is out of stocks simultaneously.
        let anyLeft = false;
        for (let i = 0; i < this.players.length; i += 1) {
          if (this.players[i]!.stocks > 0) anyLeft = true;
        }
        if (!anyLeft) this.beginLevelFailed(game);
        break;
      }
      case 'ffa':
      case 'teams':
        slot.eliminated = true;
        slot.eliminationFrame = this.matchState.frame;
        break;
    }
  }

  /** Versus modes: end the match when the rules say so (2.2s beat → results). */
  private evaluateVersusEnd(game: Game, timeUp = false): void {
    if (!isVersus(this.match.mode) || this.matchState.ended || this.levelEnding) return;
    const end =
      timeUp ? { placements: timedPlacements(this.players) }
        : this.match.mode === 'ffa' ? evaluateFfaEnd(this.matchState) : evaluateTeamsEnd(this.matchState, this.match);
    if (!end) return;
    this.matchState.ended = true;
    this.matchState.placements = end.placements;
    this.levelEnding = true;
    this.levelWon = true;
    this.levelEndTimer = CLEAR_BEAT_SECONDS;
    this.pickupManager?.vacuumAll();
    const topSlot = end.placements[0]!;
    const freeForAll = this.match.mode === 'ffa';
    const winner = freeForAll ? winnerAnnouncement(topSlot) : undefined;
    game.events.emit('announce', { id: 'ann_game', follow: winner });
    game.events.emit('music', { mood: 'victory' });
  }

  private checkMobBlast(game: Game, mob: Mob): void {
    const stage = this.stage;
    const particles = this.particles;
    const pickupManager = this.pickupManager;
    if (!stage || !particles || !pickupManager || !mob.alive || this.levelEnding) return;
    const x = mob.body.pos.x;
    const y = mob.body.pos.y + mob.body.height * 0.5;
    const blast = stage.def.blast;
    if (x >= blast.left && x <= blast.right && y >= blast.bottom && y <= blast.top) return;

    const pos = { x, y };
    game.events.emit('ko', {
      pos,
      isPlayer: false,
      color: mob.def.palette.glow,
      slot: -1,
      stocksLeft: 0,
      side: blastSide(blast, x, y),
      dir: travelDir(mob.body.vel),
      kind: mob.enemyDef.id,
    });
    game.events.emit('screenShake', { amount: 1.1 });
    // Launched mobs die OUTSIDE the stage — rain their loot down onto the
    // widest platform instead so it's always collectible.
    let plat = stage.def.platforms[0]!;
    for (const p of stage.def.platforms) if (p.w > plat.w) plat = p;
    const dropX = Math.min(plat.x + plat.w * 0.5 - 1, Math.max(plat.x - plat.w * 0.5 + 1, x));
    pickupManager.spawnDrops(mob.enemyDef, dropX, plat.y + 5);
    const scorer = this.matchState.slots[mob.lastPlayerHit];
    if (scorer) {
      scorer.mobKos += 1;
      if (blastSide(blast, x, y) === 'top') scorer.ringOutsTop += 1;
    }
    mob.beginKo();
    if (this.match.rules?.endless) mob.hitstopTimer = 0;

    if (mob.enemyDef.splitsInto) {
      const count = mob.enemyDef.splitsInto;
      const tuning = MODE_TUNING.endless;
      const splitOnFloor = this.match.rules?.endless
        && (this.waveSpawner?.currentWaveNumber ?? 0) >= tuning.walkOffSplitWave
        && (x < blast.left || x > blast.right)
        && tuning.walkOffLaunch.stages.includes(stage.def.id);
      // Keep late-wave splits from falling straight back through a walk-off blast line.
      const splitX = splitOnFloor ? dropX : x;
      const splitY = splitOnFloor ? plat.y : mob.body.pos.y;
      particles.burst(splitX, splitOnFloor ? splitY + 0.25 : y, mob.enemyDef.palette.core, 18, 5);
      for (let i = 0; i < count; i += 1) {
        this.splitSpawnPos.x = splitX + (i - (count - 1) * 0.5) * 0.45;
        this.splitSpawnPos.y = splitY + 0.25;
        const child = this.spawnMob(game, mob.enemyDef.splitChildId ?? 'slimeSmall', this.splitSpawnPos);
        if (child) {
          const rng = this.rng!.spawn;
          child.body.vel.x = (i % 2 === 0 ? -1 : 1) * (2.4 + rng.next() * 1.2);
          child.body.vel.y = 6 + rng.next() * 1.4;
          child.body.grounded = false;
        }
      }
    }
  }

  private beginLevelCleared(game: Game): void {
    if (this.levelEnding || !this.level) return;
    this.levelEnding = true;
    this.matchState.ended = true;
    this.levelWon = true;
    this.levelEndTimer = CLEAR_BEAT_SECONDS;
    this.pickupManager?.vacuumAll();
    game.events.emit('announce', { id: 'ann_victory' });
    game.events.emit('levelCleared', { levelId: this.level.id });
    game.events.emit('music', { mood: 'victory' });
  }

  private beginLevelFailed(game: Game): void {
    if (this.levelEnding || !this.level) return;
    this.levelEnding = true;
    this.matchState.ended = true;
    this.levelWon = false;
    this.levelEndTimer = CLEAR_BEAT_SECONDS;
    game.events.emit('levelFailed', { levelId: this.level.id });
    game.events.emit('music', { mood: 'defeat' });
  }

  private updateLevelEnd(game: Game, dt: number): void {
    if (!this.levelEnding) return;
    // The room wrapper hands over co-op results after the ending is confirmed.
    if (simPhase.netMode && this.match.mode === 'coop') return;
    if (this.matchState.practice) {
      if (this.practiceResultSent) return;
      this.practiceResultWait -= dt;
      if (this.practiceResultWait > 0) return;
      this.practiceResultSent = true;
    } else {
      if (this.levelEndSent) return;
      if (this.levelEndTimer > 0) {
        this.levelEndTimer = Math.max(0, this.levelEndTimer - dt);
        if (this.levelEndTimer > 0) return;
      }
      this.levelEndSent = true;
    }

    if (isVersus(this.match.mode)) {
      this.finishVersusMatch();
      return;
    }
    if (!this.level) return;

    const result = !this.levelWon && this.lostResult ? this.lostResult : this.levelResult();
    // Only local presentation needs the cast. The shared co-op receipt stays identical on every device.
    const victory = bossVictory(this.level.bossId, result.won, result.stats.bossDefeated, this.fighterLooks[this.localSlot]!);
    if (victory) result.victory = victory;
    if (this.opts.onOutcome) {
      const practice = this.matchState.practice;
      const mode = practice?.kind === 'launch' ? 'launch' : this.opts.fightMode ?? 'campaign';
      const outcome = fightOutcome(mode, this.match.players[this.localSlot]!, result);
      if (practice?.kind === 'launch') outcome.distanceX10 = Math.round((result.stats.launchDistance ?? 0) * 10);
      if (practice?.kind === 'lesson') {
        delete outcome.levelId;
        outcome.lesson = true;
      }
      this.opts.onOutcome(outcome);
    }
    if (this.opts.onLevelEnd || this.opts.onOutcome || this.matchState.practice) {
      this.opts.onLevelEnd?.(result);
      return;
    }
    game.screens.replace(new GameplayScreen({
      characterId: this.opts.characterId,
      levelId: result.levelId,
      weaponId: this.opts.weaponId,
    }));
  }

  get onlineLevelEnded(): boolean {
    return this.match.mode === 'coop' && this.levelEnding && this.levelEndTimer === 0;
  }

  /** Read only after the room has settled the frame, or is leaving the fight. */
  onlineLevelResult(stopped = false): LevelEndResult {
    if (stopped) return this.levelResult(false);
    return !this.levelWon && this.lostResult ? this.lostResult : this.levelResult();
  }

  /** What the fight banks: any loot still flying is banked now, and a win pays the level's bounty. */
  private levelResult(won = this.levelWon): LevelEndResult {
    const level = this.level!;
    // Loot still flying toward the player was earned the moment it dropped: the flight is only for show.
    this.pickupManager?.bankAll();
    const bounty = won ? level.goldReward : 0;
    return {
      won,
      goldEarned: this.goldEarned + bounty,
      materialsEarned: { ...this.materialsEarned },
      levelId: level.id,
      stats: fightStats(this.matchState),
    };
  }

  private finishVersusMatch(): void {
    const placements = this.matchState.placements.length
      ? this.matchState.placements
      : computePlacements(this.matchState);
    const kosBySlot = this.matchState.slots.map((slot) => slot.kos);
    const goldBySlot = new Array<number>(this.matchState.slots.length).fill(0);
    for (let p = 0; p < placements.length; p += 1) {
      const slotId = placements[p]!;
      goldBySlot[slotId] = versusGoldFor(p, kosBySlot[slotId] ?? 0);
    }
    const result: SimVersusEndResult = { placements, kosBySlot, goldBySlot, stats: fightStats(this.matchState) };
    if (this.match.mode === 'teams' && placements.length > 0) {
      result.winnerTeam = this.match.players[placements[0]!]!.teamId;
    }
    this.opts.onOutcome?.(fightOutcome(this.opts.fightMode ?? 'online', this.match.players[this.localSlot]!, result));
    this.opts.onMatchEnd?.(result);
  }

  private applyStartDamage(player: Player): void {
    if (this.match.rules?.startDamage !== undefined) player.damage = this.match.rules.startDamage;
  }

  get localStocksLeft(): number {
    return this.localPlayer?.stocks ?? 0;
  }

  modeReadout(): ModeReadoutItem[] {
    const { practice, launchDistance } = this.matchState;
    if (practice?.kind === 'launch') {
      const frames = this.matchState.fightFrames;
      const best = this.launchBestX10;
      const distanceX10 = Math.round((launchDistance ?? 0) * 10);
      const distance = (distanceX10 / 10).toFixed(1);
      if (practice.finish) {
        return [{ label: distanceX10 > best ? 'NEW BEST!' : 'Distance', value: distance },
          { label: 'Best', value: (Math.max(distanceX10, best) / 10).toFixed(1) }];
      }
      if (frames <= WINDUP_FRAMES) {
        const ready = this.matchState.frame >= MATCH_COUNTDOWN_FRAMES;
        return [{ label: ready ? 'Hit the bag!' : 'Get ready!', value: formatFightTime(Math.max(1, WINDUP_FRAMES - frames), true) },
          { label: 'Bag damage', value: `${Math.floor(this.practiceBag?.damage ?? 0)}%` }];
      }
      if (!practice.launched) return [{ label: 'GO BIG!', value: 'Send it flying!' }];
      return [{ label: frames <= WINDUP_FRAMES + 35 ? 'GO BIG!' : 'Distance', value: distance }];
    }
    const items = [...(this.opts.readout ?? [])];
    const { timeLeft, fightFrames } = this.matchState;
    if (timeLeft >= 0) items.push({ label: 'Time left', value: formatFightTime(timeLeft, true) });
    else if (this.opts.fightMode === 'bossRush') {
      items.push({ label: 'Time', value: formatFightTime((this.opts.elapsedFrames ?? 0) + fightFrames) });
    }
    const waves = this.waveSpawner;
    if (waves && (this.match.rules?.endless || (this.opts.fightMode === 'wild' && waves.totalWaves > 0))) {
      const number = waves.currentWaveNumber;
      items.push({ label: 'Wave', value: waves.totalWaves ? `${number}/${waves.totalWaves}` : String(number) });
    }
    return items;
  }

  private updateCamera(): void {
    const bag = this.practiceBag;
    const practice = this.matchState.practice;
    const player = this.localPlayer;
    if (bag && practice?.kind === 'launch' && player) {
      const { x, y } = bag.body.vel;
      this.cameraRig?.followLaunch(player, bag, practice.launched, x, y);
    } else {
      this.cameraRig?.follow(this.players, bag ?? this.boss, this.mobs, this.show?.statusInset);
    }
  }

  private mountPractice(game: Game, stage: ReturnType<typeof stageById>): void {
    const state = this.matchState.practice!;
    const bag = new PracticeBag();
    bag.koReset(state.kind === 'launch' ? stage.enemySpawns[0]! : { x: -1.9, y: 0 });
    game.renderer.scene.add(bag.group);
    this.practiceBag = bag;
    this.practiceTargets = [bag];
    if (state.kind === 'lesson') this.coach = new Coach(game.input);

    this.hitResolver!.tuneImpact = (victim, hitbox, base) => {
      if (victim !== bag) return undefined;
      const player = this.localPlayer;
      const melee = player && hitbox.attacker === player && player.state === 'attack';
      if (melee) this.practiceMeleeHit = true;
      const frame = this.matchState.fightFrames;
      const showcase = state.kind === 'launch' && frame > WINDUP_FRAMES && !state.launched && !this.practiceLaunchHit;
      if (showcase) this.practiceLaunchHit = true;
      const knockback = state.kind === 'lesson' && !melee ? base * 0.25 : practiceKnockback(state, frame, base);
      return {
        knockback,
        angle: state.kind === 'launch' ? practiceLaunchAngle(resolveAngleDeg(hitbox.def, base)) : undefined,
        showcase,
      };
    };
  }

  private stepPractice(
    game: Game, bag: PracticeBag, player: Player,
    before: { priorX: number; priorJumps: number; wasGrounded: boolean; priorCooldown: number; priorDamage: number },
  ): void {
    const { priorX, priorJumps, wasGrounded, priorCooldown, priorDamage } = before;
    const state = this.matchState.practice!;
    const frame = this.matchState.fightFrames;
    const hit = bag.damage > priorDamage;
    if (state.kind === 'launch') {
      if (frame > WINDUP_FRAMES && hit) state.launched = true;
      if (state.launched) {
        // The bumper catches backwards shots before the service road.
        if (bag.body.pos.x < -10) {
          bag.body.pos.x = -10;
          bag.body.vel.x = Math.max(0, bag.body.vel.x);
        }
        this.matchState.launchDistance = Math.max(
          this.matchState.launchDistance ?? 0, launchDistanceAt(bag.body),
        );
      }
      state.finish = launchFinish(state, frame, bag.body);
      if (!state.finish) return;
      bag.body.vel.x = 0;
      bag.body.vel.y = 0;
    } else {
      if (state.lessonStep < 5 && (bag.body.pos.y < -9 || Math.abs(bag.body.pos.x) > 22)) {
        const damage = bag.damage;
        bag.koReset({ x: -1.9, y: 0 });
        bag.damage = damage;
      }
      if (state.lessonStep === 1) {
        if (wasGrounded && player.jumpsUsed === 1) state.lessonFirstJump = true;
        if (player.body.grounded) state.lessonFirstJump = false;
      }
      advanceLesson(state, frame, {
        moved: Math.abs(player.body.pos.x - priorX) >= 0.03,
        doubleJumped: state.lessonFirstJump && priorJumps === 1 && player.jumpsUsed >= 2,
        attackedBag: this.practiceMeleeHit,
        usedWeapon: player.weaponCooldown > priorCooldown,
        launchedBag: this.practiceMeleeHit && hit && bag.state === 'launched',
      });
      if (state.lessonStep < 5 || frame - state.lessonSince < 40) return;
    }
    this.levelEnding = true;
    this.matchState.ended = true;
    this.levelWon = true;
    game.events.emit('ui', { kind: 'reward' });
  }

  private updatePracticeView(game: Game, dt: number): void {
    const bag = this.practiceBag!;
    const { practice, fightFrames, launchDistance } = this.matchState;
    const state = practice!;
    const velocity = bag.body.vel.x;
    const flying = !state.finish && !bag.body.grounded && (state.launched || bag.state === 'launched');
    const dizzy = state.landed || (state.finish === 1 && state.launched);
    bag.bagRig.react(dizzy ? 'dizzy' : flying ? 'flying' : bag.damage >= 18 ? 'worried' : 'calm',
      velocity, state.kind === 'launch' ? Math.min(1, bag.damage / 145) : 0);
    if (this.levelEnding) bag.bagRig.update(dt);
    this.coach?.update(state, fightFrames, state.lessonFirstJump && this.localPlayer?.jumpsUsed === 1);
    if (state.kind !== 'launch') return;
    const fighter = this.match.players[this.localSlot]!.characterId;
    const bestX10 = game.save.records.launch[fighter] ?? 0;
    const view = this.launchReadout?.present({
      fighter, frame: fightFrames,
      seconds: fightFrames <= WINDUP_FRAMES ? Math.max(1, Math.ceil((WINDUP_FRAMES - fightFrames) / 60)) : 0,
      ready: this.matchState.frame >= MATCH_COUNTDOWN_FRAMES,
      launched: state.launched, finished: state.finish !== 0, damage: bag.damage,
      distanceX10: Math.round((launchDistance ?? 0) * 10), bestX10, settings: game.save.settings,
    });
    if (view) {
      this.stage?.launchField?.flags(bestX10, view.last);
      this.stage?.launchField?.update(dt, bag.body.pos.x, bag.body.pos.y, velocity, state.landed, view.crossed, view.calm);
      if (view.call) game.events.emit('announce', { id: view.call });
      if (view.crossed) game.events.emit('ui', { kind: 'launchCheer' });
    }
    const post = Math.floor((launchDistance ?? 0) / POST_SPACING);
    if (post > this.launchPost) {
      this.launchPost = post;
      game.events.emit('ui', { kind: 'move' });
    }
    if (state.finish && !this.launchScoreShown) {
      this.launchScoreShown = true;
      this.launchBestX10 = game.save.records.launch[this.match.players[this.localSlot]!.characterId] ?? 0;
      if (Math.round((launchDistance ?? 0) * 10) > this.launchBestX10) {
        game.events.emit('announce', { id: 'ann_new-record' });
      }
    }
  }

  private countAliveMobs(): number {
    let count = 0;
    for (let i = 0; i < this.mobs.length; i += 1) {
      if (this.mobs[i]!.alive) count += 1;
    }
    return count;
  }

  /**
   * Labeled sim-state segments (replay verification + divergence bisecting).
   * Every sim-relevant scalar in the match should appear here — the segment
   * list doubles as the net-snapshot blueprint.
   */
  stateDump(): { label: string; values: number[] }[] {
    const segments: { label: string; values: number[] }[] = [];
    const push = (label: string, fill: (out: number[]) => void) => {
      const values: number[] = [];
      fill(values);
      segments.push({ label, values });
    };
    for (let i = 0; i < this.players.length; i += 1) {
      const player = this.players[i]!;
      push(`p${i}:${player.def.id}`, (out) => player.digestInto(out));
    }
    for (let i = 0; i < this.mobs.length; i += 1) {
      const mob = this.mobs[i]!;
      push(`mob${i}:${mob.enemyDef.id}`, (out) => mob.digestInto(out));
    }
    if (this.practiceBag) push('trainingBag', (out) => this.practiceBag!.digestInto(out));
    if (this.boss && this.bossSpawned) push(`boss:${this.boss.bossId}`, (out) => this.boss!.digestInto(out));
    push('projectiles', (out) => this.projectileManager?.digestInto(out));
    push('pickups', (out) => this.pickupManager?.digestInto(out));
    push('crates', (out) => this.powerupSpawner?.digestInto(out));
    push('waves', (out) => this.waveSpawner?.digestInto(out));
    push('match', (out) => {
      digestMatchState(this.matchState, out);
      this.island?.digest(out);
      if (this.arena?.kind === 'wind') out.push(this.spentWind);
      out.push(
        this.goldEarned,
        this.materialsEarned.boneShard ?? 0,
        this.materialsEarned.slimeGoo ?? 0,
        this.materialsEarned.ghostEssence ?? 0,
        this.materialsEarned.feather ?? 0,
        this.materialsEarned.energyCore ?? 0,
        this.levelEnding ? 1 : 0,
        this.levelWon ? 1 : 0,
        this.levelEndTimer,
        this.levelEndSent ? 1 : 0,
        this.bossSpawnQueued ? 1 : 0,
        this.bossSpawnTimer,
        this.bossSpawned ? 1 : 0,
        getMobAttackTokens(),
      );
      const rng = this.rng;
      if (rng) {
        out.push(...rng.ai.getState(), ...rng.drops.getState(), ...rng.spawn.getState(), ...rng.reserve.getState());
      }
    });
    return segments;
  }

  /** xxHash32 over the full sim-state dump — one number per frame. */
  stateDigest(): number {
    const flat: number[] = [];
    const segments = this.stateDump();
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i]!;
      flat.push(seg.values.length);
      for (let v = 0; v < seg.values.length; v += 1) flat.push(seg.values[v]!);
    }
    return hashNumbers(flat);
  }

  private createDebug(game: Game): void {
    this.debugPanel = document.createElement('div');
    this.debugPanel.style.cssText =
      'position:fixed;left:8px;top:8px;z-index:50;pointer-events:none;' +
      'font:12px/1.35 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;' +
      'color:#bffcff;text-shadow:0 0 8px #00eaff;white-space:pre;';
    document.getElementById('ui')?.appendChild(this.debugPanel);

    this.debugGroup = new THREE.Group();
    game.renderer.scene.add(this.debugGroup);
    for (let i = 0; i < DEBUG_BODY_SLOTS; i += 1) {
      this.debugBodyLines.push(this.createLineBox(COLOR_NEON_CYAN));
    }
    for (let i = 0; i < DEBUG_HITBOX_SLOTS; i += 1) {
      this.debugHitboxLines.push(this.createLineBox(COLOR_NEON_PINK));
    }
  }

  private createLineBox(color: number): THREE.LineSegments {
    const geometry = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(new Float32Array(24), 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', attr);
    const material = new THREE.LineBasicMaterial({
      color: new THREE.Color().setHex(color, THREE.SRGBColorSpace),
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
    });
    const line = new THREE.LineSegments(geometry, material);
    line.frustumCulled = false;
    line.visible = false;
    this.debugGeometries.push(geometry);
    this.debugMaterials.push(material);
    this.debugGroup?.add(line);
    return line;
  }

  private updateDebug(dt: number): void {
    const player = this.localPlayer;
    if (!player || !this.debugPanel) return;
    const aliveMobs = this.countAliveMobs();
    const boss = this.boss?.alive ? this.boss : null;
    const bossText = boss ? `${boss.bossDef.id}:${(boss.hpFrac * 100).toFixed(0)}% ${boss.state}` : 'none';
    let states = '';
    let shown = 0;
    for (let i = 0; i < this.mobs.length && shown < 6; i += 1) {
      const mob = this.mobs[i]!;
      if (!mob.alive) continue;
      states += `${shown === 0 ? '' : ' | '}${mob.enemyDef.id}:${mob.brainState}${mob.isBlocking ? ':block' : ''}`;
      shown += 1;
    }
    if (states.length === 0) states = 'none';
    this.debugPanel.textContent =
      `P ${player.state} ${player.damage.toFixed(0)}% stocks:${player.stocks}\n` +
      `vel ${player.body.vel.x.toFixed(2)}, ${player.body.vel.y.toFixed(2)} grounded:${player.body.grounded}\n` +
      `wave ${this.waveSpawner?.currentWaveNumber ?? 0}/${this.waveSpawner?.totalWaves ?? 0} pending:${this.waveSpawner?.pendingSpawns ?? 0}\n` +
      `boss ${bossText}\n` +
      `mobs ${aliveMobs}/${this.mobs.length} ${states}\n` +
      `loot gold:${this.goldEarned}\n` +
      `FPS ${this.fps.toFixed(0)} step ${(dt * 1000).toFixed(1)}ms`;

    let lineIndex = 0;
    for (let i = 0; i < this.players.length && lineIndex < this.debugBodyLines.length; i += 1) {
      this.updateBodyLine(lineIndex, this.players[i]!);
      lineIndex += 1;
    }
    if (boss && lineIndex < this.debugBodyLines.length) {
      this.updateBodyLine(lineIndex, boss);
      lineIndex += 1;
    }
    for (let i = 0; i < this.mobs.length && lineIndex < this.debugBodyLines.length; i += 1) {
      const mob = this.mobs[i]!;
      if (!mob.alive) continue;
      this.updateBodyLine(lineIndex, mob);
      lineIndex += 1;
    }
    for (; lineIndex < this.debugBodyLines.length; lineIndex += 1) {
      const line = this.debugBodyLines[lineIndex];
      if (line) line.visible = false;
    }
    for (let i = 0; i < this.debugHitboxLines.length; i += 1) {
      const line = this.debugHitboxLines[i];
      if (!line) continue;
      const hitbox = this.debugSubmittedHitboxes[i];
      if (!hitbox) {
        line.visible = false;
        continue;
      }
      updateLineBox(line, hitbox.worldRect(), 0.3);
    }
  }

  private updateBodyLine(index: number, fighter: Fighter): void {
    const line = this.debugBodyLines[index];
    if (!line) return;
    if (!fighter.alive) {
      line.visible = false;
      return;
    }
    updateLineBoxFromBody(line, fighter.body, 0.25);
  }

  private destroyDebug(): void {
    this.debugPanel?.remove();
    this.debugPanel = null;
    this.debugGroup?.parent?.remove(this.debugGroup);
    this.debugGroup = null;
    for (let i = 0; i < this.debugGeometries.length; i += 1) this.debugGeometries[i]!.dispose();
    for (let i = 0; i < this.debugMaterials.length; i += 1) this.debugMaterials[i]!.dispose();
    this.debugGeometries.length = 0;
    this.debugMaterials.length = 0;
    this.debugBodyLines.length = 0;
    this.debugHitboxLines.length = 0;
  }
}

function updateLineBoxFromBody(line: THREE.LineSegments, body: Body, z: number): void {
  const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  const pos = attr.array as Float32Array;
  pos[0] = body.minX;
  pos[1] = body.minY;
  pos[2] = z;
  pos[3] = body.maxX;
  pos[4] = body.minY;
  pos[5] = z;
  pos[6] = body.maxX;
  pos[7] = body.minY;
  pos[8] = z;
  pos[9] = body.maxX;
  pos[10] = body.maxY;
  pos[11] = z;
  pos[12] = body.maxX;
  pos[13] = body.maxY;
  pos[14] = z;
  pos[15] = body.minX;
  pos[16] = body.maxY;
  pos[17] = z;
  pos[18] = body.minX;
  pos[19] = body.maxY;
  pos[20] = z;
  pos[21] = body.minX;
  pos[22] = body.minY;
  pos[23] = z;
  attr.needsUpdate = true;
  line.visible = true;
}

function updateLineBox(line: THREE.LineSegments, rect: Rect, z: number): void {
  const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  const pos = attr.array as Float32Array;
  pos[0] = rect.minX;
  pos[1] = rect.minY;
  pos[2] = z;
  pos[3] = rect.maxX;
  pos[4] = rect.minY;
  pos[5] = z;
  pos[6] = rect.maxX;
  pos[7] = rect.minY;
  pos[8] = z;
  pos[9] = rect.maxX;
  pos[10] = rect.maxY;
  pos[11] = z;
  pos[12] = rect.maxX;
  pos[13] = rect.maxY;
  pos[14] = z;
  pos[15] = rect.minX;
  pos[16] = rect.maxY;
  pos[17] = z;
  pos[18] = rect.minX;
  pos[19] = rect.maxY;
  pos[20] = z;
  pos[21] = rect.minX;
  pos[22] = rect.minY;
  pos[23] = z;
  attr.needsUpdate = true;
  line.visible = true;
}

/** SimRng snapshot plumbing: 4 int32 state words per stream. */
function syncRng(rng: SimRng, io: StateIO): void {
  const state = rng.getState();
  const a = io.i32(state[0]);
  const b = io.i32(state[1]);
  const c = io.i32(state[2]);
  const d = io.i32(state[3]);
  if (io.reading) rng.setState(a, b, c, d);
}

/** Solid for body-blocking: on their feet and physically present. */
function fighterIsSolid(f: Fighter): boolean {
  return (
    f.alive &&
    !f.body.noclip &&
    !f.isInvulnerable &&
    f.state !== 'launched' &&
    f.state !== 'hitstun' &&
    f.state !== 'ko' &&
    f.state !== 'respawning'
  );
}

function disposeParticles(particles: Particles, scene: THREE.Scene): void {
  const points = (particles as unknown as ParticleInternals).points;
  scene.remove(points);
  points.geometry.dispose();
  disposeMaterial(points.material);
}

const NO_FIGHTERS: readonly Player[] = [];

function disposeTrails(trails: Trails, scene: THREE.Scene): void {
  const pool = (trails as unknown as TrailInternals).pool;
  for (let i = 0; i < pool.length; i += 1) {
    const trail = pool[i]!;
    trail.reset();
    scene.remove(trail.mesh);
    trail.mesh.geometry.dispose();
    disposeMaterial(trail.mesh.material);
  }
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    for (let i = 0; i < material.length; i += 1) material[i]!.dispose();
  } else {
    material.dispose();
  }
}

function blastSide(blast: BlastZone, x: number, y: number): 'left' | 'right' | 'top' | 'bottom' {
  if (x < blast.left) return 'left';
  if (x > blast.right) return 'right';
  return y > blast.top ? 'top' : 'bottom';
}

/** Unit travel direction for the KO event (view-only); straight up when still. */
function travelDir(vel: Vec2): Vec2 {
  const speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
  return speed > 0.001 ? { x: vel.x / speed, y: vel.y / speed } : { x: 0, y: 1 };
}
