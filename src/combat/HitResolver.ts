import {
  COLOR_NEON_YELLOW,
  HITSTOP_BASE,
  HITSTOP_MAX,
  HITSTOP_PER_DAMAGE,
  HITSTOP_SHOWCASE_FRAMES,
  LAUNCH_THRESHOLD,
  TIMESTEP,
} from '../config';
import { events, type HitTier } from '../core/events';
import { clamp, degToRad } from '../core/math';
import { atan2 } from '../core/simmath';
import type { BlastZone } from '../data/types';
import { aabbOverlap } from '../physics/collision';
import { computeKnockback, hitstunFor, launchVelocity, resolveAngleDeg } from './knockback';
import { predictsRingOut } from './lethal';
import type { ActiveHitbox, FighterLike, Rect } from './types';

type ScaledVictim = FighterLike & { damageScale?: number; kbImmune?: boolean };
type PoweredAttacker = FighterLike & { attackMult?: number };
type ShieldedVictim = FighterLike & {
  shieldHits?: number;
  onShieldBlocked?: () => void;
  applyFreeze?: (seconds: number) => void;
};
type ResolvedHitbox = ActiveHitbox & {
  onResolvedHit?: () => void;
  stopAfterHit?: boolean;
};
/** Optional fields the event payload reads off whatever took part in the hit. */
type Described = {
  slotIndex?: number;
  def?: { id?: string; palette?: { accent?: number } };
  body: { grounded?: boolean; gravityScale?: number };
};

/** Seconds both sides freeze for a hit of `damage`. */
export function hitstopFor(damage: number): number {
  return clamp(HITSTOP_BASE + damage * HITSTOP_PER_DAMAGE, 0, HITSTOP_MAX);
}

/** Updates a freeze of `seconds` lasts: the fighter's countdown, step by step. */
export function framesFrozen(seconds: number): number {
  let timer = seconds;
  let frames = 0;
  while (timer > 0) {
    timer = Math.max(0, timer - TIMESTEP);
    frames += 1;
  }
  return frames;
}

/** Frames both sides freeze for a hit of `damage`. */
export function hitstopFrames(damage: number): number {
  return framesFrozen(hitstopFor(damage));
}

export class HitResolver {
  private readonly hitboxes: ActiveHitbox[] = [];

  /**
   * Player-vs-player hit notifications (KO attribution in versus modes).
   * Fires only when both parties carry a match slot; wired by GameplayScreen.
   */
  onPlayerHitPlayer: ((victimSlot: number, attackerSlot: number) => void) | null = null;

  /** Local rule for a target whose launch response differs from a regular fight. */
  tuneImpact: ((victim: FighterLike, hitbox: ActiveHitbox, knockback: number) =>
    { knockback: number; angle?: number; showcase: boolean } | undefined) | null = null;

  beginStep(): void {
    this.hitboxes.length = 0;
  }

  submit(hitbox: ActiveHitbox): void {
    this.hitboxes.push(hitbox);
  }

  /** `blast` lets a launch be judged as a ring-out; without it no hit is lethal. */
  resolve(targets: readonly FighterLike[], blast: BlastZone | null = null): void {
    const { hitboxes } = this;
    for (let hitboxIndex = 0; hitboxIndex < hitboxes.length; hitboxIndex += 1) {
      const hitbox = hitboxes[hitboxIndex];
      if (hitbox === undefined) continue;
      const attackRect = hitbox.worldRect();

      for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
        const victim = targets[targetIndex];
        if (victim === undefined) continue;
        if (victim.teamId === hitbox.teamId) continue;
        if (victim.isInvulnerable) continue;
        if (!victim.hurtbox.enabled) continue;
        if (hitbox.alreadyHit.has(victim)) continue;

        const victimRect = victim.hurtbox.rect();
        if (!overlaps(attackRect, victimRect)) continue;

        hitbox.alreadyHit.add(victim);
        const x = hitbox.def.vertical
          ? overlapCenter(attackRect.minX, attackRect.maxX, victimRect.minX, victimRect.maxX)
          : contactEdge(hitbox, victim, victimRect);
        const y = overlapCenter(attackRect.minY, attackRect.maxY, victimRect.minY, victimRect.maxY);
        const shieldedVictim = victim as ShieldedVictim;
        if ((shieldedVictim.shieldHits ?? 0) > 0) {
          shieldedVictim.shieldHits = Math.max(0, (shieldedVictim.shieldHits ?? 0) - 1);
          shieldedVictim.onShieldBlocked?.();
          events.emit('hit', {
            ...describeHit(hitbox, victim, x, y),
            damage: 0,
            kb: 0,
            dir: { x: hitbox.attacker.facing, y: 0 },
            tier: 0,
            launched: false,
            lethal: false,
            stopFrames: 0,
            blocked: true,
          });
          events.emit('screenShake', { amount: 0.08 });
          if (notifyResolvedHit(hitbox)) break;
          continue;
        }

        const scaledVictim = victim as ScaledVictim;
        const damageScale = scaledVictim.damageScale ?? 1;
        const kbImmune = scaledVictim.kbImmune === true;
        const attacker = hitbox.attacker as PoweredAttacker;
        const attackMult = attacker.attackMult ?? 1;
        const damage = hitbox.def.damage * damageScale * attackMult;
        victim.damage += damage;

        const baseKb = computeKnockback(
          hitbox.def,
          victim.damage,
          hitbox.attacker.power * attackMult,
          victim.weight,
        );
        const impact = this.tuneImpact?.(victim, hitbox, baseKb);
        const kb = impact?.knockback ?? baseKb;
        const glancing = hitbox.def.vertical === 'dive' &&
          (victim.body.grounded || attacker.body.grounded || !hitbox.spiking);
        const angleDeg = impact?.angle ?? (glancing ? hitbox.def.groundAngle : undefined) ?? resolveAngleDeg(hitbox.def, kb);
        if (!kbImmune) {
          launchVelocity(victim.body.vel, kb, angleDeg, hitbox.attacker.facing, victim.diY);
        }

        const effectiveKb = kbImmune ? 0 : kb;
        const hitstun = hitstunFor(effectiveKb);
        const launched = effectiveKb > LAUNCH_THRESHOLD;
        // A launch that will carry the victim past a blast line: the hit's biggest burst, never a longer hold.
        const victimInfo = victim as unknown as Described;
        const ringOut =
          launched &&
          blast !== null &&
          predictsRingOut(victim.body, hitstun, blast, victimInfo.body.gravityScale ?? 1);
        const hitstop = impact?.showcase ? hitstopSeconds(HITSTOP_SHOWCASE_FRAMES) : hitstopFor(damage);
        const stopFrames = framesFrozen(hitstop);
        hitbox.attacker.hitstopTimer = Math.max(hitbox.attacker.hitstopTimer, hitstop);
        victim.hitstopTimer = Math.max(victim.hitstopTimer, hitstop);

        const tier: HitTier = (ringOut || impact?.showcase) ? 3 : launched ? 2 : damage >= 6 ? 1 : 0;
        const speed = Math.sqrt(
          victim.body.vel.x * victim.body.vel.x + victim.body.vel.y * victim.body.vel.y,
        );
        const moved = !kbImmune && speed > 0.001;
        events.emit('hit', {
          ...describeHit(hitbox, victim, x, y),
          damage,
          kb: effectiveKb,
          dir: moved
            ? { x: victim.body.vel.x / speed, y: victim.body.vel.y / speed }
            : { x: hitbox.attacker.facing, y: 0 },
          tier,
          launched,
          lethal: ringOut,
          stopFrames,
          blocked: false,
        });
        if (effectiveKb > 10) {
          events.emit('screenShake', { amount: effectiveKb * 0.02 });
        }

        const result = {
          damage,
          kb: effectiveKb,
          angleRad: atan2(victim.body.vel.y, victim.body.vel.x) || degToRad(angleDeg),
          hitstun,
          launched,
        };
        victim.onHit(result);
        if (hitbox.def.freezeTime && hitbox.def.freezeTime > 0) {
          shieldedVictim.applyFreeze?.(hitbox.def.freezeTime);
        }
        hitbox.attacker.onDealtHit(result);
        if (this.onPlayerHitPlayer) {
          const attackerSlot = (hitbox.attacker as { slotIndex?: number }).slotIndex ?? -1;
          const victimSlot = (victim as { slotIndex?: number }).slotIndex ?? -1;
          if (attackerSlot >= 0 && victimSlot >= 0 && attackerSlot !== victimSlot) {
            this.onPlayerHitPlayer(victimSlot, attackerSlot);
          }
        }
        if (notifyResolvedHit(hitbox)) break;
      }
    }
  }
}

function overlaps(a: Rect, b: Rect): boolean {
  return aabbOverlap(a.minX, a.maxX, a.minY, a.maxY, b.minX, b.maxX, b.minY, b.maxY);
}

function overlapCenter(aMin: number, aMax: number, bMin: number, bMax: number): number {
  return (Math.max(aMin, bMin) + Math.min(aMax, bMax)) * 0.5;
}

/** The victim's edge facing what hit it (a fighter, a boss or a shot), where the hit lands. */
function contactEdge(hitbox: ActiveHitbox, victim: FighterLike, victimRect: Rect): number {
  const from = hitbox.attacker.body.pos.x - victim.body.pos.x;
  const side = from < 0 ? -1 : from > 0 ? 1 : -hitbox.attacker.facing;
  return side < 0 ? victimRect.minX : victimRect.maxX;
}

/** Timer value that freezes a fighter for exactly `frames` updates. */
export function hitstopSeconds(frames: number): number {
  return (frames - 0.5) * TIMESTEP;
}

/** The parts of a hit event that do not depend on how hard it landed. */
function describeHit(hitbox: ActiveHitbox, victim: FighterLike, x: number, y: number) {
  const attackerInfo = hitbox.attacker as unknown as Described;
  const victimInfo = victim as unknown as Described;
  return {
    pos: { x, y },
    victimIsPlayer: victim.faction === 'player',
    attackerIsPlayer: hitbox.faction === 'player',
    victimSlot: victimInfo.slotIndex ?? -1,
    attackerSlot: attackerInfo.slotIndex ?? -1,
    victimPos: { x: victim.body.pos.x, y: victim.body.pos.y + victim.body.height * 0.5 },
    victimTop: victim.body.pos.y + victim.body.height,
    numberSide: hitbox.def.vertical ? hitbox.attacker.facing : undefined,
    victimGrounded: victimInfo.body.grounded === true,
    color: attackerInfo.def?.palette?.accent ?? COLOR_NEON_YELLOW,
    victimKind: (victimInfo.slotIndex ?? -1) < 0 ? victimInfo.def?.id : undefined,
  };
}

function notifyResolvedHit(hitbox: ActiveHitbox): boolean {
  const resolved = hitbox as ResolvedHitbox;
  resolved.onResolvedHit?.();
  return resolved.stopAfterHit === true;
}
