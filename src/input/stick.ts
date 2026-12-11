/**
 * Virtual stick maths for the touch controls, free of the DOM so it can be
 * tested. Distances are CSS pixels; `moveY` is up-positive like `InputState`.
 *
 * - Inside the dead zone the stick reads 0, so a resting thumb never walks.
 * - Output rises linearly to full tilt at `fullTilt` of the radius, well
 *   before the thumb reaches the rim, so running never needs a long reach.
 * - Floating: the base appears where the thumb lands and stays there until
 *   release; a thumb that slides past the rim drags the base along behind it.
 * - Fixed: the base never moves; a thumb anywhere in the zone reads relative
 *   to it, and the knob stops at the rim.
 */

export type StickMode = 'floating' | 'fixed';

export interface StickConfig {
  /** Rim radius: the knob never travels further from the base than this. */
  radius: number;
  /** Fraction of the radius that reads as no input. */
  deadZone: number;
  /** Fraction of the radius where the output reaches 1. */
  fullTilt: number;
}

export const STICK_CONFIG: StickConfig = { radius: 64, deadZone: 0.2, fullTilt: 0.68 };

/** Rectangle the base must stay inside (the stick's half of the screen). */
export interface StickZone {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export class StickModel {
  /** -1..1, right positive. */
  moveX = 0;
  /** -1..1, up positive. */
  moveY = 0;
  /** True between `press` and `release`. */
  active = false;
  /** Where the base is drawn. */
  baseX = 0;
  baseY = 0;
  /** Where the knob is drawn. */
  knobX = 0;
  knobY = 0;

  private mode: StickMode = 'floating';
  private homeX = 0;
  private homeY = 0;
  private zone: StickZone = { left: 0, top: 0, right: 0, bottom: 0 };

  constructor(private config: StickConfig = STICK_CONFIG) {
    this.resetToHome();
  }

  /** Mode, scale (button size setting), the fixed spot and the zone the base keeps inside. */
  configure(mode: StickMode, config: StickConfig, homeX: number, homeY: number, zone: StickZone): void {
    this.mode = mode;
    this.config = config;
    this.homeX = homeX;
    this.homeY = homeY;
    this.zone = zone;
    if (!this.active) this.resetToHome();
  }

  get stickMode(): StickMode {
    return this.mode;
  }

  /** A thumb landed in the stick zone. */
  press(x: number, y: number): void {
    this.active = true;
    if (this.mode === 'floating') {
      this.baseX = this.clampX(x);
      this.baseY = this.clampY(y);
    } else {
      this.baseX = this.homeX;
      this.baseY = this.homeY;
    }
    this.move(x, y);
  }

  /** The thumb moved. */
  move(x: number, y: number): void {
    if (!this.active) return;
    const { radius } = this.config;
    let dx = x - this.baseX;
    let dy = y - this.baseY;
    let len = Math.hypot(dx, dy);
    if (len > radius && this.mode === 'floating') {
      // Drag the base along so the knob sits on the rim under the thumb.
      const pull = (len - radius) / len;
      this.baseX = this.clampX(this.baseX + dx * pull);
      this.baseY = this.clampY(this.baseY + dy * pull);
      dx = x - this.baseX;
      dy = y - this.baseY;
      len = Math.hypot(dx, dy);
    }
    const reach = Math.min(len, radius);
    const scale = len > 0 ? reach / len : 0;
    this.knobX = this.baseX + dx * scale;
    this.knobY = this.baseY + dy * scale;
    const tilt = stickTilt(len, this.config);
    if (tilt === 0) {
      this.moveX = 0;
      this.moveY = 0;
      return;
    }
    this.moveX = (dx / len) * tilt;
    this.moveY = (-dy / len) * tilt;
  }

  /** The thumb lifted (or was lost). */
  release(): void {
    this.active = false;
    this.moveX = 0;
    this.moveY = 0;
    this.resetToHome();
  }

  private resetToHome(): void {
    this.baseX = this.homeX;
    this.baseY = this.homeY;
    this.knobX = this.homeX;
    this.knobY = this.homeY;
  }

  private clampX(x: number): number {
    return clampRange(x, this.zone.left, this.zone.right);
  }

  private clampY(y: number): number {
    return clampRange(y, this.zone.top, this.zone.bottom);
  }
}

/** Output strength (0..1) for a thumb `distance` pixels from the base. */
export function stickTilt(distance: number, config: StickConfig): number {
  const dead = config.radius * config.deadZone;
  const full = config.radius * config.fullTilt;
  if (distance <= dead) return 0;
  if (distance >= full) return 1;
  return (distance - dead) / (full - dead);
}

function clampRange(value: number, lo: number, hi: number): number {
  if (hi < lo) return (lo + hi) / 2;
  return value < lo ? lo : value > hi ? hi : value;
}
