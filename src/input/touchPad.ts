import { StickModel } from './stick';

/**
 * Which finger owns what on the touch overlay, free of the DOM so it can be
 * tested. Every pointer owns either the stick or one button for its whole
 * life:
 *
 * - Several fingers can hold several buttons at once.
 * - A finger that slides from one action button onto another lets go of the
 *   first and presses the second (attack to jump and back, like rolling a
 *   thumb across a pad). Sliding into the gap between buttons keeps holding
 *   the last one, so a wobbling thumb never drops a hold.
 * - Pause only answers a finger that lands on it, never one sliding in.
 * - A tap shorter than one sim step still counts: `snapshot()` reports a
 *   button held for at least the step after it went down.
 */

export type TouchButtonId = 'attack' | 'jump' | 'weapon' | 'pause';

/** A button's hit circle, CSS pixels. */
export interface ButtonCircle {
  id: TouchButtonId;
  x: number;
  y: number;
  r: number;
}

export interface TouchSnapshot {
  attack: boolean;
  jump: boolean;
  weapon: boolean;
  pause: boolean;
  moveX: number;
  moveY: number;
}

type Owner = { kind: 'stick' } | { kind: 'button'; id: TouchButtonId };

export class TouchPadModel {
  readonly stick = new StickModel();
  private circles: ButtonCircle[] = [];
  private readonly owners = new Map<number, Owner>();
  private attackY = 0;
  private stickPointer: number | null = null;
  /** Buttons that went down since the last snapshot (short taps). */
  private readonly latched = new Set<TouchButtonId>();

  /** `inStickZone` decides whether a finger that hits no button drives the stick. */
  constructor(private inStickZone: (x: number, y: number) => boolean = () => false) {}

  setLayout(circles: readonly ButtonCircle[], inStickZone: (x: number, y: number) => boolean): void {
    this.circles = circles.slice();
    this.inStickZone = inStickZone;
  }

  /** A finger went down. Returns what it took, or null when it landed on nothing. */
  down(pointerId: number, x: number, y: number): 'stick' | TouchButtonId | null {
    this.up(pointerId);
    const hit = this.hitTest(x, y, true);
    if (hit) {
      this.owners.set(pointerId, { kind: 'button', id: hit });
      if (hit === 'attack') this.attackY = this.stick.moveY;
      this.latched.add(hit);
      return hit;
    }
    if (!this.inStickZone(x, y)) return null;
    // A fresh finger in the zone always takes the stick over: a lost up event
    // must never leave the stick owned by a finger that is gone.
    if (this.stickPointer !== null) this.owners.delete(this.stickPointer);
    this.stickPointer = pointerId;
    this.owners.set(pointerId, { kind: 'stick' });
    this.stick.press(x, y);
    return 'stick';
  }

  move(pointerId: number, x: number, y: number): void {
    const owner = this.owners.get(pointerId);
    if (!owner) return;
    if (owner.kind === 'stick') {
      this.stick.move(x, y);
      return;
    }
    if (owner.id === 'pause') return;
    const hit = this.hitTest(x, y, false);
    if (hit && hit !== owner.id) {
      this.owners.set(pointerId, { kind: 'button', id: hit });
      if (hit === 'attack') this.attackY = this.stick.moveY;
      this.latched.add(hit);
    }
  }

  up(pointerId: number): void {
    const owner = this.owners.get(pointerId);
    if (!owner) return;
    this.owners.delete(pointerId);
    if (owner.kind === 'stick' && this.stickPointer === pointerId) {
      this.stickPointer = null;
      this.stick.release();
    }
  }

  /** The last finger lifted. Release any orphaned holds, but keep taps until the next step. */
  releaseContacts(): void {
    this.owners.clear();
    this.stickPointer = null;
    this.stick.release();
  }

  /** Cancel even unread taps on interruption or when leaving the fight. */
  releaseAll(): void {
    this.releaseContacts();
    this.latched.clear();
  }

  /** The finger on the stick, or null. */
  get stickOwner(): number | null {
    return this.stickPointer;
  }

  /** True while some finger owns the button. */
  held(id: TouchButtonId): boolean {
    for (const owner of this.owners.values()) {
      if (owner.kind === 'button' && owner.id === id) return true;
    }
    return false;
  }

  /** Read once per sim step: held buttons plus taps that already ended. */
  snapshot(out: TouchSnapshot): TouchSnapshot {
    out.attack = this.held('attack') || this.latched.has('attack');
    out.jump = this.held('jump') || this.latched.has('jump');
    out.weapon = this.held('weapon') || this.latched.has('weapon');
    out.pause = this.held('pause') || this.latched.has('pause');
    out.moveX = this.stick.moveX;
    out.moveY = this.latched.has('attack') && Math.abs(this.attackY) > .5 ? this.attackY : this.stick.moveY;
    this.latched.clear();
    return out;
  }

  /** Nearest button whose circle holds the point; pause only on a fresh press. */
  private hitTest(x: number, y: number, fresh: boolean): TouchButtonId | null {
    let best: TouchButtonId | null = null;
    let bestDist = Infinity;
    for (const c of this.circles) {
      if (c.id === 'pause' && !fresh) continue;
      const d = Math.hypot(x - c.x, y - c.y);
      if (d <= c.r && d / c.r < bestDist) {
        bestDist = d / c.r;
        best = c.id;
      }
    }
    return best;
  }
}

export function emptySnapshot(): TouchSnapshot {
  return { attack: false, jump: false, weapon: false, pause: false, moveX: 0, moveY: 0 };
}
