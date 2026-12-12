import { GRAVITY, TIMESTEP } from '../config';
import type { Player } from '../entities/Player';

export type Side = -1 | 1;
export interface Arena {
  kind: 'wind' | 'spring' | 'moon';
  x: number;
  halfWidth: number;
  height: number;
  /** Frames per flower beat or side change. */
  period: number;
  alternate: boolean;
}

/** The second visit teaches a variation. Boss legs and free play use the steady pair. */
export function arenaFor(stageId: string, levelId?: number): Arena | null {
  switch (stageId) {
    case 'kiteport':
      return { kind: 'wind', x: 11.5, halfWidth: 1.8, height: 5.5, period: 300, alternate: levelId === 18 };
    case 'clockgarden':
      return { kind: 'spring', x: 8.5, halfWidth: 1.6, height: 6, period: levelId === 21 ? 90 : 240, alternate: levelId === 21 };
    case 'moonspire':
      return { kind: 'moon', x: 6.5, halfWidth: 2.8, height: 9, period: 240, alternate: levelId === 24 };
    default:
      return null;
  }
}

export function flowerCycle(arena: Arena): number {
  return arena.alternate ? arena.period * 2 : arena.period;
}

/** Frame zero is the entire countdown. The left flower gets the first alternating beat. */
export function flowerIn(arena: Arena, side: Side, frame: number): number {
  const cycle = flowerCycle(arena);
  const first = side === -1 ? arena.period : cycle;
  return frame <= first ? first - frame : (cycle - (frame - first) % cycle) % cycle;
}

export function sideOn(arena: Arena, side: Side, frame: number): boolean {
  if (arena.kind === 'spring') return flowerIn(arena, side, frame) === 0;
  return !arena.alternate || (Math.floor(frame / arena.period) % 2 === 0 ? -1 : 1) === side;
}

type Rider = Pick<Player, 'body' | 'state' | 'stateTime' | 'intents' | 'slotIndex' | 'alive' | 'hitstopTimer'>;

export function inLane(arena: Arena, player: Rider): boolean {
  const { x, y } = player.body.pos;
  return Math.abs(x) >= arena.x - arena.halfWidth && Math.abs(x) <= arena.x + arena.halfWidth
    && y >= 0 && (arena.kind === 'spring' ? y === 0 : y < arena.height);
}

export function braced(player: Rider): boolean {
  return player.body.grounded && player.intents.moveY < -0.5;
}

export function canRide(player: Rider): boolean {
  return player.alive && player.hitstopTimer <= 0 && !player.body.noclip
    && player.state !== 'hitstun' && player.state !== 'launched' && player.state !== 'landing'
    && player.state !== 'ko' && player.state !== 'respawning';
}

/**
 * After this slot reads its input, before gravity and collision. Only match slots ride:
 * bosses, wave enemies and sidekicks keep their own movement and attack paths.
 * One bit per slot remembers a ride (or deliberate drop) until the next landing.
 */
export function rideArena(
  arena: Arena, frame: number, player: Rider, startedGrounded: boolean, gravityScale: number, spent: number,
): number {
  const b = player.body;
  const bit = 1 << player.slotIndex;
  if (startedGrounded || !player.alive) spent &= ~bit;
  if (frame <= 0 || !canRide(player)) return spent;
  if (b.dropThroughTimer > 0 || b.fastFalling) return arena.kind === 'wind' ? spent | bit : spent;
  if (!inLane(arena, player) || !sideOn(arena, b.pos.x < 0 ? -1 : 1, frame)) return spent;

  const g = -GRAVITY * b.gravityScale * gravityScale;
  if (arena.kind === 'spring') {
    if (!b.grounded || braced(player)) return spent;
    b.grounded = false;
  } else {
    if (b.grounded || player.intents.moveY < -0.5) return spent;
    if (arena.kind === 'moon') {
      // Offset part of this tick's gravity and soften fast entries. Physics still
      // steps the body normally, including landing on a one-way deck.
      if (b.vel.y < 0) b.vel.y = Math.max(-4.5, b.vel.y - g * TIMESTEP * 0.32) + g * TIMESTEP;
      return spent;
    }
    if (spent & bit) return spent;
    spent |= bit;
  }
  // Reach the marked height even in low gravity. Physics subtracts a full
  // tick of gravity before moving, so add half a tick to the continuous speed.
  b.vel.y = Math.max(b.vel.y, Math.sqrt(2 * g * (arena.height - b.pos.y)) + g * TIMESTEP / 2);
  if (player.state === 'idle' || player.state === 'run' || player.state === 'fall') {
    player.state = 'jump';
    player.stateTime = 0;
  }
  return spent;
}
