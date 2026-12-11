/**
 * Service interfaces (frozen contract, M1). Concrete implementations:
 *   IRenderer → render/Renderer.ts   (M2b)
 *   IInput    → input/InputManager.ts (M2a)
 *   IAudio    → audio/AudioEngine.ts  (M4c)
 * Game.ts wires them together; screens/entities code against these types.
 */
import type * as THREE from 'three';
import type { SaveSettings, StageTheme } from './data/types';
import type { TouchFightState } from './input/touchLayout';

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/**
 * Snapshot of player intent for one fixed step. `*Pressed` flags are
 * edge-triggered (true only on the step the button went down); `*Held` are
 * level-triggered. InputManager.update() refreshes the snapshot once per step.
 */
export interface InputState {
  /** -1..1 horizontal stick/keys. */
  moveX: number;
  /** -1..1 vertical, up = +1 (used for DI and drop-through with -1). */
  moveY: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  attackPressed: boolean;
  /** Level-triggered twin of attackPressed — netcode transmits HELD states. */
  attackHeld: boolean;
  weaponPressed: boolean;
  weaponHeld: boolean;
  /**
   * Which way an attack or weapon starting this step should face: -1 left,
   * +1 right, 0 keep the current facing. Mouse play aims at the pointer;
   * keys and touch leave it 0.
   */
  aimX: number;
  pausePressed: boolean;
  /** Any interaction this step (menus, audio unlock). */
  anyPressed: boolean;
}

/**
 * Anything that can drive a Fighter's per-step intents: the live InputManager,
 * a replay playback source, a scripted test bot, or (netplay) a remote peer's
 * input stream. Player consumes THIS, never devices directly.
 */
export interface IIntentSource {
  readonly state: InputState;
}

export interface IInput {
  readonly state: InputState;
  /** Snapshot + edge detection; call exactly once per fixed step. */
  update(): void;
  /**
   * Gameplay vs menus: shows the touch overlay on touch devices and arms
   * mouse combat (clicks attack, the pointer aims, no context menu).
   */
  setGameplayControlsActive(active: boolean): void;
  /**
   * Screen position of the fighter this device controls, in normalized device
   * x (-1 left edge .. +1 right edge), or null when there is none. Mouse aim
   * compares the pointer against it.
   */
  setAimAnchor(ndcX: number | null): void;
  /**
   * Where the player is in the fight: fighting (every touch control), out
   * (only pause) or past the end (none). Inputs with no touch controls skip it.
   */
  setTouchFightState?(state: TouchFightState): void;
  /** True when running on a touch device. */
  readonly isTouch: boolean;
  /** Set the weapon-button cooldown ring fill, 0 (ready) – 1 (just used). */
  setWeaponCooldown(frac: number): void;
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

export type QualityTier = 'mobile' | 'high';

export interface IRenderer {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly tier: QualityTier;
  setQuality(q: SaveSettings['quality']): void;
  /** Renders the scene (through bloom on high tier); tracks auto-downgrade. */
  render(dt: number): void;
  onResize(): void;
  /** The stage a fight is on (null for menus): colour grade and shadow fit. Call once the stage is built. */
  setStageTheme(theme: StageTheme | null): void;
  /** Compiles every shader the scene can draw so the fight never stalls on one. */
  warmUp(compileImmediately?: boolean): Promise<void>;
  /** True while the browser has taken the GPU context; the game should not advance. */
  readonly contextLost: boolean;
}

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

export interface IAudio {
  /** Audio reacts to the event bus; this surface is just user settings. */
  setMuted(muted: boolean): void;
  syncSettings(): void;
  readonly muted: boolean;
}
