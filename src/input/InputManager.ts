import type { IInput, InputState } from '../contracts';
import { clamp } from '../core/math';
import { noteDevice } from './device';
import { GamepadInput, type PadSource } from './gamepad';
import { KeyboardInput } from './keyboard';
import { menuBack, menuConfirm, menuMove } from './menuKeys';
import { MouseInput } from './mouse';
import { TouchInput } from './touch';
import type { TouchFightState } from './touchLayout';

/**
 * Pointer this close to your own fighter (normalized device x, about 10px on
 * a 1920 window) aims nowhere: hovering over yourself must not flip you.
 */
const AIM_DEADZONE_NDC = 0.01;

/**
 * Merges keyboard, mouse, touch and gamepad input into the frozen per-step
 * input contract. Every device only sets held flags; the pressed flags are
 * the edges of the merged held flags, so each is true for exactly one step
 * whichever device pressed it.
 */
export class InputManager implements IInput {
  /** Current input snapshot. Refreshed once per fixed step. */
  readonly state: InputState = {
    moveX: 0,
    moveY: 0,
    jumpPressed: false,
    jumpHeld: false,
    attackPressed: false,
    attackHeld: false,
    weaponPressed: false,
    weaponHeld: false,
    aimX: 0,
    pausePressed: false,
    anyPressed: false,
  };

  /** True when the browser reports a touch-capable device. */
  readonly isTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1;

  private readonly keyboard = new KeyboardInput();
  private readonly mouse = new MouseInput();
  private readonly touch: TouchInput;
  private readonly pad: GamepadInput;
  /** True while a fight takes input (no menu or overlay on top). */
  private gameplayActive = false;
  /** One-step pause request: the pad that drove the fighter went away. */
  private pausePulse = false;
  private prevJumpHeld = false;
  private upConsumed = false;
  private upGrace = 0;
  private prevAttackHeld = false;
  private prevWeaponHeld = false;
  private prevPauseHeld = false;
  private prevAimedAttackHeld = false;
  private prevAimedWeaponHeld = false;
  private prevUnaimedAttackHeld = false;
  private prevUnaimedWeaponHeld = false;
  /**
   * The last attack/weapon press came from the mouse hand (clicks, E/Q), so
   * the pointer aims. A J/K/Z/X or touch press turns it off again: keyboard-
   * only players never get turned around by a cursor they are not using.
   */
  private aimByPointer = false;
  private aimAnchorNdcX: number | null = null;

  /** Finds `#touch` and creates the hidden touch overlay. `pads` stands in for `navigator.getGamepads`. */
  constructor(options: { pads?: PadSource } = {}) {
    const touchRoot = typeof document === 'undefined' ? null : document.getElementById('touch');
    this.touch = new TouchInput(touchRoot);
    this.touch.setVisible(false);
    this.pad = new GamepadInput(options.pads);
    if (this.isTouch) noteDevice('touch');
  }

  /** Refreshes axes and edge-triggered buttons for one fixed simulation step. */
  update(): void {
    this.touch.update();
    this.pad.poll();
    if (this.pad.dancePressed && typeof window !== 'undefined') window.dispatchEvent(new Event('bf-dance'));
    const pad = this.pad;
    const taps = this.keyboard.taps;
    const aimedAttackHeld = this.mouse.attackHeld || this.mouse.attackTap;
    const aimedWeaponHeld = this.mouse.weaponHeld || this.mouse.weaponTap || this.keyboard.aimedWeaponHeld || taps.aimedWeapon;
    const unaimedAttackHeld = this.keyboard.attackHeld || taps.attack || this.touch.attackHeld || pad.attackHeld;
    const unaimedWeaponHeld = this.keyboard.weaponHeld || taps.weapon || this.touch.weaponHeld || pad.weaponHeld;

    const attackHeld = aimedAttackHeld || unaimedAttackHeld;
    const weaponHeld = aimedWeaponHeld || unaimedWeaponHeld;
    // Give the two hands two steps to meet. Only a held W / Up waits.
    // Releasing early jumps on release, and dedicated jump buttons act now.
    if (taps.up) {
      this.upGrace = this.gameplayActive ? 2 : 0;
      this.upConsumed = false;
    }
    const up = this.keyboard.upHeld || taps.up || (this.upGrace > 0 && taps.upReleased);
    const jumpButton = this.keyboard.spaceHeld || taps.space || this.touch.jumpHeld || pad.jumpHeld;
    const aiming = attackHeld && !this.prevAttackHeld;
    if (up && (aiming || jumpButton)) this.upConsumed = true;
    const wait = this.keyboard.upHeld && this.upGrace > 0;
    this.upGrace = wait ? this.upGrace - 1 : 0;
    const jumpHeld = jumpButton || (up && !wait && !this.upConsumed);
    const keyboardY = this.keyboard.moveY || (aiming ? taps.vertical || (up ? 1 : 0) : 0);
    // A fresh keyboard tap can resume on the very next tick. A buffered
    // tap is an edge, so it must not keep the held state high after keyup.
    const pauseTap = taps.pause;
    const pauseHeld = this.keyboard.pauseHeld || this.touch.pauseHeld || pad.pauseHeld;
    this.keyboard.clearTaps();
    this.mouse.attackTap = this.mouse.weaponTap = false;
    const jumpPressed = jumpHeld && !this.prevJumpHeld;
    const attackPressed = attackHeld && !this.prevAttackHeld;
    const weaponPressed = weaponHeld && !this.prevWeaponHeld;
    const keyboardInteracted = this.keyboard.consumeInteraction();
    const mouseInteracted = this.mouse.consumeInteraction();
    const touchInteracted = this.touch.consumeInteraction();
    const padInteracted = pad.consumeInteraction();
    if (keyboardInteracted || mouseInteracted) noteDevice('keys');
    if (touchInteracted) noteDevice('touch');
    if (padInteracted) noteDevice('pad', pad.activeIndex);

    // The pad that was driving the fighter went away mid-fight: stop the fight.
    if (pad.consumeLost() && this.gameplayActive) this.pausePulse = true;
    // Menus on a pad walk the same path the arrow keys do; B is Esc (back,
    // and closes the overlays that close on pause).
    if (!this.gameplayActive) {
      if (pad.menuDir) menuMove(pad.menuDir);
      if (pad.confirmPressed) menuConfirm();
      if (pad.backPressed && !menuBack()) this.pausePulse = true;
    }
    const pausePressed = pauseTap || (pauseHeld && !this.prevPauseHeld) || this.pausePulse;
    this.pausePulse = false;

    // Same-step presses from both hands: the pointer wins, it is the newer habit.
    if (
      (unaimedAttackHeld && !this.prevUnaimedAttackHeld)
      || (unaimedWeaponHeld && !this.prevUnaimedWeaponHeld)
    ) {
      this.aimByPointer = false;
    }
    if (
      (aimedAttackHeld && !this.prevAimedAttackHeld)
      || (aimedWeaponHeld && !this.prevAimedWeaponHeld)
    ) {
      this.aimByPointer = true;
    }

    this.state.moveX = clamp(this.keyboard.moveX + this.touch.moveX + pad.moveX, -1, 1);
    this.state.moveY = clamp(keyboardY + this.touch.moveY + pad.moveY, -1, 1);
    this.state.jumpPressed = jumpPressed;
    this.state.jumpHeld = jumpHeld;
    this.state.attackPressed = attackPressed;
    this.state.attackHeld = attackHeld;
    this.state.weaponPressed = weaponPressed;
    this.state.weaponHeld = weaponHeld;
    this.state.aimX = this.aimByPointer ? this.pointerSide() : 0;
    this.state.pausePressed = pausePressed;
    this.state.anyPressed = jumpPressed
      || attackPressed
      || weaponPressed
      || pausePressed
      || keyboardInteracted
      || mouseInteracted
      || touchInteracted
      || padInteracted;

    this.prevJumpHeld = jumpHeld;
    this.prevAttackHeld = attackHeld;
    this.prevWeaponHeld = weaponHeld;
    this.prevPauseHeld = pauseHeld;
    this.prevAimedAttackHeld = aimedAttackHeld;
    this.prevAimedWeaponHeld = aimedWeaponHeld;
    this.prevUnaimedAttackHeld = unaimedAttackHeld;
    this.prevUnaimedWeaponHeld = unaimedWeaponHeld;
  }

  /** Gameplay on/off: touch overlay (touch devices only) and mouse combat. */
  setGameplayControlsActive(active: boolean): void {
    if (this.gameplayActive !== active) {
      this.keyboard.clearTaps();
      this.upGrace = 0;
      this.upConsumed = this.keyboard.upHeld;
    }
    this.gameplayActive = active;
    this.touch.setVisible(this.isTouch && active);
    this.mouse.setArmed(active);
    if (!active) this.aimAnchorNdcX = null;
  }

  /** Where the player is in the fight, for which touch controls show. */
  setTouchFightState(state: TouchFightState): void {
    this.touch.setFightState(state);
  }

  /** Where the local fighter is on screen, for pointer aim. */
  setAimAnchor(ndcX: number | null): void {
    this.aimAnchorNdcX = ndcX;
  }

  /** Updates the weapon-button cooldown ring fill. */
  setWeaponCooldown(frac: number): void {
    this.touch.setWeaponCooldown(frac);
  }

  /** -1/+1 for a pointer left/right of the local fighter, 0 when unknown or on top of it. */
  private pointerSide(): number {
    const pointer = this.mouse.pointerNdcX;
    const anchor = this.aimAnchorNdcX;
    if (pointer === null || anchor === null) return 0;
    const dx = pointer - anchor;
    if (Math.abs(dx) <= AIM_DEADZONE_NDC) return 0;
    return dx > 0 ? 1 : -1;
  }
}
