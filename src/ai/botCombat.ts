import { GRAVITY, TIMESTEP } from '../config';
import { degToRad } from '../core/math';
import { cos, sin } from '../core/simmath';
import type { AttackDef, ProjectileDef, WeaponDef } from '../data/types';
import type { ProjectileThreat } from '../entities/Projectile';
import type { BotBody } from './botStage';
import type { SeenFighter } from './botView';

export function leadTarget(target: SeenFighter, seconds: number, floorY: number): SeenFighter {
  if (seconds <= 0) return target;
  return { ...target, ...targetPosition(target, seconds, floorY) };
}

function targetPosition(target: SeenFighter, seconds: number, floorY: number): { x: number; y: number } {
  const travel = Math.max(0, seconds - target.hitstop);
  const x = target.x + target.vx * travel;
  if (target.grounded) return { x, y: target.y };
  const gravity = GRAVITY * target.gravityScale;
  const y = Math.max(Math.min(target.y, floorY), target.y + (target.vy + gravity * travel * 0.5) * travel);
  return { x, y };
}

export function reaches(
  body: BotBody, attack: AttackDef, target: SeenFighter, aim: number, tolerance: number,
  prediction: number, floorY: number,
): boolean {
  const predicted = targetPosition(target, attack.windup * prediction, floorY);
  const { x, y, w, h } = attack.hitbox;
  const relativeX = (predicted.x - body.pos.x) * aim;
  const predictedFeet = jumpFeet(body, attack.windup);
  return w > 0 &&
    Math.abs(relativeX - x) <= w * 0.5 + target.halfW + tolerance &&
    predicted.y < predictedFeet + y + h * 0.5 + tolerance &&
    predicted.y + target.height > predictedFeet + y - h * 0.5 - tolerance;
}

function jumpFeet(body: BotBody, t: number): number {
  if (body.grounded) return body.pos.y;
  const travel = (body.vel.y + GRAVITY * body.gravityScale * t * 0.5) * t;
  return body.pos.y + Math.max(-0.85, Math.min(0.85, travel));
}

export function usesWeapon(
  body: BotBody, weapon: WeaponDef, target: SeenFighter, aim: number, tolerance: number,
  prediction: number, floorY: number,
): boolean {
  const attack = weapon.ability;
  if (reaches(body, attack, target, aim, tolerance, prediction, floorY)) return true;
  const projectile = attack.projectile ?? weapon.slashWave?.projectile;
  if (!projectile) return false;
  return projectileReaches(body, projectile, attack.windup, target, aim, tolerance, prediction, floorY,
    attack.projectile ? 0.62 : 0.55, attack.projectile ? 0.2 : 0.3);
}

function projectileReaches(
  body: BotBody, projectile: ProjectileDef, windup: number, target: SeenFighter, aim: number,
  tolerance: number, prediction: number, floorY: number, spawnHeight: number, extraOffset: number,
): boolean {
  const angle = degToRad(projectile.angleDeg);
  const vx = cos(angle) * projectile.speed * aim;
  const vy = sin(angle) * projectile.speed;
  const gravity = GRAVITY * projectile.gravityScale;
  const fromX = body.pos.x + aim * (body.halfW + projectile.radius + extraOffset);
  const fromY = jumpFeet(body, windup) + body.height * spawnHeight;
  const radius = projectile.radius + Math.max(0, tolerance * 0.4);
  const duration = Math.min(projectile.lifetime, 0.8);
  for (let t = TIMESTEP; t <= duration; t += 2 * TIMESTEP) {
    const x = fromX + vx * t;
    const y = fromY + (vy + gravity * t * 0.5) * t;
    const predicted = targetPosition(target, (windup + t) * prediction, floorY);
    if (Math.abs(predicted.x - x) <= target.halfW + radius + (y < floorY ? projectile.explodeRadius ?? 0 : 0) &&
      y >= predicted.y - radius && y <= predicted.y + target.height + radius) return true;
    if (y <= floorY) break;
  }
  return false;
}

export function dodgeProjectile(
  body: BotBody, threats: readonly ProjectileThreat[], age: number, horizon: number,
): ProjectileThreat | undefined {
  for (const shot of threats) {
    const gravity = GRAVITY * shot.gravityScale;
    for (let t = 0; t <= horizon; t += 1 / 30) {
      const travel = age + t;
      const x = shot.x + shot.vx * travel;
      const y = shot.y + (shot.vy + gravity * travel * 0.5) * travel;
      const myX = body.pos.x + body.vel.x * t;
      const myY = jumpFeet(body, t);
      if (Math.abs(x - myX) <= body.halfW + shot.radius + 0.15 &&
        y >= myY - shot.radius && y <= myY + body.height + shot.radius) return shot;
    }
  }
  return undefined;
}
