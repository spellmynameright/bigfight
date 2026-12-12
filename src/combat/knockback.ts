import {
  DI_MAX_DEG,
  HITSTUN_MAX,
  HITSTUN_MIN,
  HITSTUN_PER_KB,
  SAKURAI_KB_CUTOFF,
  SAKURAI_STRONG_DEG,
  SAKURAI_WEAK_DEG,
} from '../config';
import { clamp, degToRad } from '../core/math';
import { cos, sin } from '../core/simmath';
import type { AttackDef, Facing, Vec2 } from '../data/types';

export function computeKnockback(
  atk: AttackDef,
  victimDamageAfterHit: number,
  attackerPower: number,
  victimWeight: number,
): number {
  if (atk.vertical === 'rise') {
    // Keep the opening lift within a jumping fighter's reach across the
    // roster. Damage growth still gets the full weight advantage.
    // Outside the playable weight range, preserve the extra leverage
    // against small enemies and the inertia of much heavier bosses.
    const weight = Math.min(115, Math.max(85, victimWeight));
    const base = atk.baseKb * (.25 + .75 * weight / 100);
    return (base + atk.kbGrowth * victimDamageAfterHit) * attackerPower * (100 / victimWeight);
  }
  return (atk.baseKb + atk.kbGrowth * victimDamageAfterHit) * attackerPower * (100 / victimWeight);
}

export function hitstunFor(kb: number): number {
  return clamp(kb * HITSTUN_PER_KB, HITSTUN_MIN, HITSTUN_MAX);
}

export function resolveAngleDeg(atk: AttackDef, kb: number): number {
  if (atk.angleDeg === 361) {
    return kb > SAKURAI_KB_CUTOFF ? SAKURAI_STRONG_DEG : SAKURAI_WEAK_DEG;
  }
  return atk.angleDeg;
}

export function launchVelocity(
  out: Vec2,
  kb: number,
  angleDeg: number,
  facing: Facing,
  diY: number,
): void {
  const baseRad = degToRad(angleDeg);
  const mirroredRad = facing === 1 ? baseRad : Math.PI - baseRad;
  const diRad = degToRad(DI_MAX_DEG * clamp(diY, -1, 1));
  const launchRad = mirroredRad + diRad;
  out.x = cos(launchRad) * kb;
  out.y = sin(launchRad) * kb;
}
