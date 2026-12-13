import type { BossId, MaterialId, PowerupId, StageTheme, Vec2 } from '../data/types';
import type { StoryCue } from '../audio/sfx';
import type { AnnouncerId } from '../audio/announcer';
import type { WarningShape } from '../render/warningMarks';

/**
 * Global game events (frozen contract). Payloads are plain data so audio/UI/
 * particles can react without importing entity classes.
 */
export interface GameEvents {
  /** Any successful hit. intensity ≈ damage dealt; pos = impact point. */
  hit: HitEvent;
  /** A fighter crossed a blast zone. */
  ko: KoEvent;
  jump: { isPlayer: boolean; pos: Vec2; air: boolean };
  /** A fighter touched down. speed = downward speed at contact (units/s). */
  land: { isPlayer: boolean; pos: Vec2; speed: number; hard: boolean };
  /** A melee swing or weapon windup began. combo is 0-2 for the 3-hit string. */
  attackStart: {
    isPlayer: boolean;
    slot: number;
    pos: Vec2;
    facing: -1 | 1;
    combo: number;
    fighterId?: string;
    branch?: 'low' | 'air' | 'rise' | 'sky' | 'dive';
    weapon: boolean;
    weaponId?: string;
    /** The equipped model draws this stroke on its own attack clock. */
    heldSweep?: boolean;
    projectile?: boolean;
    color: number;
    /** Seconds until the swing lands (view timing only). */
    windup: number;
  };
  /** A match fighter came back after a KO. */
  respawn: { slot: number; pos: Vec2; color: number };
  shoot: { kind: string; pos: Vec2; color?: number };
  explosion: { pos: Vec2; radius: number; magma?: boolean };
  /** Player picked up gold/materials. */
  loot: { gold: number; material?: MaterialId };
  crateLanded: { pos: Vec2 };
  powerup: { id: PowerupId; pos: Vec2 };
  waveCleared: { wave: number; totalWaves: number };
  levelCleared: { levelId: number };
  levelFailed: { levelId: number };
  bossSpawned: { name: string; title: string };
  bossDefeated: { name: string };
  bossHp: { frac: number };
  /** A committed move, its first live frame, or the start of a punish window. */
  bossMove: { bossId: BossId; attackId: string; phase: 'warn' | 'strike' | 'recover'; seconds: number; pos: Vec2 };
  /** UI blips. `step` (0 to 1) is how far a count-up has climbed, for `tick`. */
  ui: {
    kind: 'move' | 'confirm' | 'back' | 'buy' | 'error' | 'unlock' | 'reward' | 'medal' | 'levelUp' | 'launchCheer'
      | 'tab' | 'card' | 'toggleOn' | 'toggleOff' | 'locked' | 'tick' | 'trophy' | 'prize';
    step?: number;
  };
  storyCue: { cue: StoryCue };
  characterIntro: { id: string | null; offset?: number };
  /** Music mood change request. Battle provides the stage and local perspective. */
  music: {
    mood: 'menu' | 'battle' | 'boss' | 'victory' | 'defeat' | 'results' | 'off';
    bossClear?: boolean;
    theme?: StageTheme;
    localSlot?: number;
    panExtent?: number;
  };
  /** Entered the Starfall map or went straight to its first fight. */
  starfallArrival: { levelsBeaten: number };
  announce: { id: AnnouncerId; follow?: AnnouncerId };
  screenShake: { amount: number };
  /** A moment of the fight's show landed on screen this frame: a place for its sound. Never sent during a resim. */
  showCue: { id: ShowCueId };
  /** The boss's warning marks as drawn this frame (view only, every drawn frame while the boss is in). */
  warningMarks: { shapes: readonly WarningShape[]; count: number };
  /** Read from how a fighter moves on a drawn frame (view only): a footstep, a hard-turn skid, a get-up after a tumble. */
  motion: { kind: 'step' | 'skid' | 'getUp'; pos: Vec2; isPlayer: boolean; foot?: 0 | 1 };
}

/**
 * The fight show's moments that have a place for a sound: the opening splash,
 * a big word slamming in (GO! and the last KO's word), a wave or pickup word,
 * the winner's moment, a lost fight's kind words, a fighter dropping back in,
 * a boss arriving, the fight ended by a ring-out (its mark at the edge of the
 * view) and a beaten boss's fall landing.
 */
export type ShowCueId = 'splash' | 'slam' | 'word' | 'winner' | 'loss' | 'dropIn' | 'bossArrive' | 'ringOut' | 'bossDown';

/**
 * How hard a hit landed, for sound and effects:
 * 0 light flinch, 1 solid flinch, 2 launch, 3 launch predicted to ring out.
 */
export type HitTier = 0 | 1 | 2 | 3;

export interface HitEvent {
  /** Contact on the near edge, or inside the overlap for a vertical strike. */
  pos: Vec2;
  damage: number;
  /** Launch speed applied, 0 when blocked or knockback-immune. */
  kb: number;
  victimIsPlayer: boolean;
  attackerIsPlayer: boolean;
  /** Match slot 0-3, or -1 for mobs, bosses and projectiles without an owner slot. */
  victimSlot: number;
  attackerSlot: number;
  /** Centre of the victim's body. */
  victimPos: Vec2;
  /** Height of the top of the victim's body (its head); a standard fighter's when not given. */
  victimTop?: number;
  /** Leave the path above a launcher or under a dive clear. */
  numberSide?: -1 | 1;
  /** Unit vector the victim was sent along (attacker facing when not moved). */
  dir: Vec2;
  tier: HitTier;
  launched: boolean;
  /** The launch is predicted to cross a blast line before the victim can act. */
  lethal: boolean;
  /** Sim frames both sides stay frozen. 0 for a shield block. */
  stopFrames: number;
  /** A shield ate the hit (damage and kb are 0). */
  blocked: boolean;
  victimGrounded: boolean;
  /** Attacker accent colour, or the neutral spark colour when it has none. */
  color: number;
  /** The enemy or boss id of a victim that is not a match fighter. */
  victimKind?: string;
}

export interface KoEvent {
  pos: Vec2;
  isPlayer: boolean;
  color: number;
  /** Match slot 0-3, or -1 for mobs. */
  slot: number;
  /** Stocks left after this KO (0 = out). Always 0 for mobs. */
  stocksLeft: number;
  /** Which blast line was crossed. */
  side: 'left' | 'right' | 'top' | 'bottom';
  /** Unit travel direction at the moment of the KO. */
  dir: Vec2;
  /** The enemy id of a knocked-out mob. */
  kind?: string;
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();
  private suppressed = false;

  /**
   * Netplay rollback: while re-simulating already-seen frames, events are
   * suppressed so audio/particles/UI don't replay. Sim state must NEVER be
   * mutated from an event handler (use direct callbacks) — suppression makes
   * any such handler a desync.
   */
  setSuppressed(suppressed: boolean): void {
    this.suppressed = suppressed;
  }

  on<K extends keyof GameEvents>(event: K, fn: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(fn as Handler<never>);
    return () => set.delete(fn as Handler<never>);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    if (this.suppressed) return;
    const set = this.handlers.get(event);
    if (!set) return;
    for (const fn of set) (fn as Handler<GameEvents[K]>)(payload);
  }

  /** Route a synchronous preview seek to its own effects, including on early exit. */
  withListenersOf(bus: EventBus, run: () => void): void {
    const previous = this.handlers;
    this.handlers = bus.handlers;
    try { run(); } finally { this.handlers = previous; }
  }

  clear(): void {
    this.handlers.clear();
  }
}

/** Single shared bus — systems subscribe in their constructors. */
export const events = new EventBus();
