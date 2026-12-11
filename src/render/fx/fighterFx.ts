/**
 * Drawn-only body motion: the hit shake during the freeze and squash and
 * stretch on take-off, landing and swings. Only a fighter's drawn group moves;
 * its body, hurtbox and every sim value stay where they are. The hit shake
 * runs while the fighter's own visual update is paused by the freeze, ends on
 * the last frozen frame, and puts the group back exactly on the body.
 */
import type * as THREE from 'three';
import type { Vec2 } from '../../data/types';

export interface FxFighter {
  readonly group: THREE.Object3D;
  readonly body: { readonly pos: Vec2; readonly height: number };
  /** Seconds of freeze left (read only). */
  readonly hitstopTimer: number;
  /** The fighter's rig: its flash keeps fading while the freeze pauses the fighter's own visual update. */
  readonly rig?: { update(dt: number): void };
}

export type SquashKind = 'jump' | 'land' | 'swing';

const TIMESTEP = 1 / 60;
/** Hit shake size: a base plus a share per frozen frame, capped (world units, before camera scaling). */
const SHAKE_BASE = 0.045;
const SHAKE_PER_FRAME = 0.009;
const SHAKE_MAX = 0.2;
/** Squash and stretch settle within this many seconds (about 8 frames). */
export const SQUASH_TIME = 8 / 60;

interface ShakeEntry {
  target: FxFighter | null;
  total: number;
  amp: number;
  grounded: boolean;
  step: number;
}

interface SquashEntry {
  target: FxFighter | null;
  kind: SquashKind;
  amount: number;
  age: number;
  baseX: number;
  baseY: number;
  baseZ: number;
}

const SHAKE_SLOTS = 24;
const SQUASH_SLOTS = 32;

export class FighterFx {
  private readonly shakes: ShakeEntry[] = [];
  private readonly squashes: SquashEntry[] = [];
  /** Grows the hit shake as the camera pulls back, so it still reads when fighters are small. */
  viewScale = 1;

  constructor() {
    for (let i = 0; i < SHAKE_SLOTS; i += 1) {
      this.shakes.push({ target: null, total: 0, amp: 0, grounded: true, step: 0 });
    }
    for (let i = 0; i < SQUASH_SLOTS; i += 1) {
      this.squashes.push({ target: null, kind: 'jump', amount: 0, age: 0, baseX: 1, baseY: 1, baseZ: 1 });
    }
  }

  /**
   * Shake `target` for the rest of its freeze: side to side when grounded, up
   * and down in the air, large at first and gone by the last frozen frame.
   * `share` is 1 for the victim and about a third for the attacker.
   */
  hitShake(target: FxFighter, grounded: boolean, share: number): void {
    const seconds = target.hitstopTimer;
    if (seconds <= 0 || share <= 0) return;
    const frames = Math.round(seconds / TIMESTEP + 0.5);
    let slot = this.findShake(target);
    if (!slot) slot = this.shakes.find((e) => e.target === null) ?? null;
    if (!slot) return;
    slot.target = target;
    slot.total = seconds;
    slot.amp = Math.min(SHAKE_MAX, SHAKE_BASE + SHAKE_PER_FRAME * frames) * share;
    slot.grounded = grounded;
    slot.step = 0;
  }

  /**
   * Squash or stretch `target` about its feet, starting `delay` seconds from
   * now (a swing snaps when it lands, not when it winds up); settles back
   * within about 8 frames.
   */
  squash(target: FxFighter, kind: SquashKind, amount: number, delay = 0): void {
    if (amount === 0) return;
    let slot: SquashEntry | null = null;
    for (let i = 0; i < this.squashes.length; i += 1) {
      const e = this.squashes[i]!;
      if (e.target === target) {
        slot = e;
        break;
      }
    }
    if (!slot) {
      slot = this.squashes.find((e) => e.target === null) ?? null;
      if (!slot) return;
      const s = target.group.scale;
      slot.baseX = s.x;
      slot.baseY = s.y;
      slot.baseZ = s.z;
    }
    slot.target = target;
    slot.kind = kind;
    slot.amount = amount;
    slot.age = -Math.max(0, delay);
  }

  update(dt: number): void {
    for (let i = 0; i < this.shakes.length; i += 1) {
      const e = this.shakes[i]!;
      const target = e.target;
      if (!target) continue;
      const g = target.group;
      const pos = target.body.pos;
      const left = target.hitstopTimer;
      if (left <= 0) {
        g.position.x = pos.x;
        g.position.y = pos.y;
        e.target = null;
        continue;
      }
      target.rig?.update(dt);
      const f = left / e.total;
      const sign = e.step % 2 === 0 ? 1 : -1;
      e.step += 1;
      const off = sign * e.amp * this.viewScale * f * Math.sqrt(f);
      g.position.x = pos.x + (e.grounded ? off : 0);
      g.position.y = pos.y + (e.grounded ? 0 : off);
    }

    for (let i = 0; i < this.squashes.length; i += 1) {
      const e = this.squashes[i]!;
      const target = e.target;
      if (!target) continue;
      const s = target.group.scale;
      e.age += dt;
      if (e.age < 0) {
        s.set(e.baseX, e.baseY, e.baseZ);
        continue;
      }
      if (e.age >= SQUASH_TIME) {
        s.set(e.baseX, e.baseY, e.baseZ);
        e.target = null;
        continue;
      }
      const k = squashCurve(e.age);
      if (e.kind === 'swing') {
        // Snap forward along the facing (local x), a touch shorter.
        s.set(e.baseX * (1 + e.amount * k), e.baseY * (1 - e.amount * 0.45 * k), e.baseZ);
      } else {
        // Volume kept: taller is thinner, shorter is wider.
        const sy = 1 + e.amount * k;
        const sx = 1 / Math.sqrt(Math.max(0.2, sy));
        s.set(e.baseX * sx, e.baseY * sy, e.baseZ * sx);
      }
    }
  }

  /** Whether `target` is shaking or squashing right now. */
  isActive(target: FxFighter): boolean {
    return this.findShake(target) !== null || this.squashes.some((e) => e.target === target);
  }

  /** Put every group back where its body is, at its own scale, and forget them all. */
  clear(): void {
    for (const e of this.shakes) {
      if (e.target) {
        e.target.group.position.x = e.target.body.pos.x;
        e.target.group.position.y = e.target.body.pos.y;
      }
      e.target = null;
    }
    for (const e of this.squashes) {
      e.target?.group.scale.set(e.baseX, e.baseY, e.baseZ);
      e.target = null;
    }
  }

  private findShake(target: FxFighter): ShakeEntry | null {
    for (let i = 0; i < this.shakes.length; i += 1) if (this.shakes[i]!.target === target) return this.shakes[i]!;
    return null;
  }
}

/** Full at once, a small overshoot, settled to zero by SQUASH_TIME. */
export function squashCurve(age: number): number {
  if (age >= SQUASH_TIME) return 0;
  const t = age / SQUASH_TIME;
  return (1 - t) * (1 - t) * Math.cos(t * Math.PI * 1.25);
}

/** The one instance the fighters report to and the fight's effects tick. */
export const fighterFx = new FighterFx();
