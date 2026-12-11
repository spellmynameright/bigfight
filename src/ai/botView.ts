import type { AttackDef, Facing } from '../data/types';
import type { Fighter } from '../entities/Fighter';
import type { ProjectileThreat } from '../entities/Projectile';
import type { SimView } from './SimView';

export interface SeenFighter {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly halfW: number;
  readonly height: number;
  readonly gravityScale: number;
  readonly grounded: boolean;
  readonly facing: Facing;
  readonly attack: AttackDef | null;
  readonly attackTime: number;
  readonly invulnerableFor: number;
  readonly hitstop: number;
}

interface Observation {
  readonly foes: readonly SeenFighter[];
  readonly allies: readonly SeenFighter[];
  readonly projectiles: readonly ProjectileThreat[];
  readonly crates: SimView['crates']['visibleCrates'];
}

/** The most recent observation old enough to react to, with no warm-up peek. */
export class ReactionBuffer<T> {
  private readonly history: T[];
  private steps = 0;

  constructor(private readonly delay: number) {
    this.history = new Array<T>(delay + 1);
  }

  push(value: T): T | undefined {
    const step = this.steps++;
    this.history[step % this.history.length] = value;
    if (step < this.delay) return undefined;
    return this.history[(step - this.delay) % this.history.length];
  }
}

export function observe(view: SimView, teamId: number, threats: boolean): Observation {
  const foes: SeenFighter[] = [];
  const allies: SeenFighter[] = [];
  for (const player of view.players) {
    if (!player.alive || player.slotIndex === view.slot) continue;
    (player.teamId === teamId ? allies : foes).push(seeFighter(player));
  }
  for (const mob of view.mobs) {
    if (mob.alive && mob.teamId !== teamId) foes.push(seeFighter(mob));
  }
  if (view.boss?.alive && view.boss.teamId !== teamId) foes.push(seeFighter(view.boss));
  return {
    foes,
    allies,
    projectiles: threats ? view.projectiles.threats.filter((shot) => shot.teamId !== teamId) : [],
    crates: view.crates.visibleCrates,
  };
}

function seeFighter(fighter: Fighter): SeenFighter {
  const { body } = fighter;
  return {
    x: body.pos.x,
    y: body.pos.y,
    vx: body.vel.x,
    vy: body.vel.y,
    halfW: body.halfW,
    height: body.height,
    gravityScale: body.gravityScale,
    grounded: body.grounded,
    facing: fighter.facing,
    attack: fighter.currentAttack,
    attackTime: fighter.attackPhaseTime,
    invulnerableFor: fighter.invulnTimer,
    hitstop: fighter.hitstopTimer,
  };
}

export function nearestFighter<T extends Pick<SeenFighter, 'x' | 'y'>>(x: number, y: number, fighters: readonly T[]): T | undefined {
  let nearest: T | undefined;
  let distance = Infinity;
  for (const fighter of fighters) {
    const dx = fighter.x - x;
    const dy = fighter.y - y;
    const squared = dx * dx + dy * dy;
    if (squared >= distance) continue;
    nearest = fighter;
    distance = squared;
  }
  return nearest;
}
