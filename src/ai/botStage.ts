import { AIR_CONTROL, FRICTION_GROUND, GRAVITY } from '../config';
import type { StageDef, PlatformDef } from '../data/types';

export interface BotBody {
  readonly pos: Readonly<{ x: number; y: number }>;
  readonly vel: Readonly<{ x: number; y: number }>;
  readonly halfW: number;
  readonly height: number;
  readonly grounded: boolean;
  readonly gravityScale: number;
}

interface Floor {
  readonly min: number;
  readonly max: number;
  readonly y: number;
}

export function stageFloor(stage: StageDef): Floor {
  const floor = stage.platforms.find((platform) => !platform.oneWay) ?? stage.platforms[0];
  if (!floor) return { min: stage.blast.left, max: stage.blast.right, y: 0 };
  return { min: floor.x - floor.w / 2, max: floor.x + floor.w / 2, y: floor.y };
}

export function safeX(stage: StageDef, floor: Floor, body: BotBody, x: number): number {
  const margin = body.halfW + 0.25;
  return Math.min(Math.min(floor.max, stage.blast.right) - margin, Math.max(Math.max(floor.min, stage.blast.left) + margin, x));
}

export function ledgeRisk(body: BotBody, floor: Floor, stage: StageDef, braking: number): number {
  const { x } = body.pos;
  const vx = body.vel.x;
  const stopX = x + vx * Math.abs(vx) / (2 * braking);
  const margin = body.halfW + 0.25;
  if (vx < 0 && stopX < Math.max(floor.min, stage.blast.left) + margin) return 1;
  if (vx > 0 && stopX > Math.min(floor.max, stage.blast.right) - margin) return -1;
  return 0;
}

/** Air drift and a reserved jump take priority over attacks outside the floor. */
export function recover(
  body: BotBody, floor: Floor, stage: StageDef, launched: boolean,
  canAirJump: boolean, jumpVel: number, caution: number,
): { moveX: number; jump: boolean } | undefined {
  const { pos, vel } = body;
  const head = pos.y + body.height * 0.5;
  const driftX = pos.x + vel.x * 0.42;
  const outside = pos.x < floor.min || pos.x > floor.max;
  const edgeTurn = ledgeRisk(body, floor, stage, body.grounded ? FRICTION_GROUND : AIR_CONTROL);
  const sideRisk = launched && (driftX < stage.blast.left + 1 || driftX > stage.blast.right - 1);
  if (!outside && !edgeTurn && !sideRisk) return undefined;

  const center = (floor.min + floor.max) * 0.5;
  const intoStage = outside || sideRisk ? Math.sign(center - pos.x) : edgeTurn;
  const returnX = safeX(stage, floor, body, pos.x);
  const jumpSpeed = jumpVel * 0.9;
  const jumpHeight = jumpSpeed * jumpSpeed / (-2 * GRAVITY * body.gravityScale);
  const low = pos.y <= floor.y + Math.max(0.2, Math.abs(driftX - returnX) * 0.45 - caution);
  const jump = outside && canAirJump && !launched && !body.grounded && vel.y < 1 && low && head + jumpHeight < stage.blast.top - 0.5;
  return { moveX: intoStage, jump };
}

export function platformAt(stage: StageDef, x: number, y: number): PlatformDef | undefined {
  return stage.platforms.find((platform) => Math.abs(x - platform.x) <= platform.w * 0.5 && Math.abs(y - platform.y) < 0.25);
}

export function movementToward(body: BotBody, destination: number, braking: number): number {
  const gap = destination - body.pos.x;
  if (Math.abs(gap) < 0.11) return 0;
  const drift = body.vel.x * Math.abs(body.vel.x) / (2 * braking);
  const remaining = gap - drift;
  if (Math.abs(remaining) < 0.15) return 0;
  return Math.sign(remaining);
}
