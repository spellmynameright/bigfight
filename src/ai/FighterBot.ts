import { AIR_CONTROL, FRICTION_GROUND, GRAVITY } from '../config';
import type { InputState } from '../contracts';
import { createSimRngSet, type SimRng } from '../core/rng';
import type { Player } from '../entities/Player';
import type { SimView, ThinkingIntentSource } from './SimView';
import { dodgeProjectile, leadTarget, reaches, usesWeapon } from './botCombat';
import { ledgeRisk, movementToward, platformAt, recover, safeX, stageFloor } from './botStage';
import { nearestFighter, observe, ReactionBuffer, type SeenFighter } from './botView';

const REACTION_FRAMES = [24, 21, 19, 16, 14, 11, 9, 7, 5];
const ATTACK_HESITATION = [66, 53, 43, 34, 26, 19, 12, 6, 0];
const WHIFF_CHANCE = [0.32, 0.27, 0.22, 0.17, 0.13, 0.10, 0.07, 0.04, 0.025];

type Observation = ReturnType<typeof observe>;

export class FighterBot implements ThinkingIntentSource {
  readonly state: InputState = {
    moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false,
    attackPressed: false, attackHeld: false, weaponPressed: false, weaponHeld: false,
    pausePressed: false, anyPressed: false,
  };

  private readonly reactionDelay: number;
  private readonly hesitation: number;
  private readonly whiffChance: number;
  private readonly skill: number;
  private readonly rng: SimRng;
  private readonly observations: ReactionBuffer<Observation>;
  private nextSwing = 0;
  private nextJump = 0;
  private nextDodge = 0;

  constructor(level: number, seed: number) {
    const index = Math.max(0, Math.min(8, Number.isFinite(level) ? Math.round(level) - 1 : 0));
    this.skill = index / 8;
    this.reactionDelay = REACTION_FRAMES[index]!;
    this.hesitation = ATTACK_HESITATION[index]!;
    this.whiffChance = WHIFF_CHANCE[index]!;
    this.rng = createSimRngSet(seed).ai;
    this.observations = new ReactionBuffer(this.reactionDelay);
  }

  think(view: SimView): void {
    const state = this.state;
    const jumped = state.jumpPressed;
    const swung = state.attackPressed;
    const fired = state.weaponPressed;
    state.moveX = state.moveY = state.aimX = 0;
    state.jumpPressed = state.jumpHeld = false;
    state.attackPressed = state.attackHeld = false;
    state.weaponPressed = state.weaponHeld = false;
    state.anyPressed = false;

    const me = view.players[view.slot];
    if (!me) return;
    const delayed = this.observations.push(observe(view, me.teamId, this.skill >= 0.5));
    if (!me.alive) return;

    const { body } = me;
    const floor = stageFloor(view.stage);
    const jumping = me.state === 'jump' || me.state === 'fall';
    const controllable = jumping || me.state === 'idle' || me.state === 'run';
    const launched = me.state === 'launched';
    const canJump = !jumped && controllable && me.hitstopTimer <= 0 && (body.grounded || me.jumpsUsed < me.def.jumps);
    const recovery = recover(body, floor, view.stage, launched, canJump, me.def.jumpVel, (1 - this.skill) * 0.85);
    if (recovery) {
      state.moveX = recovery.moveX;
      state.moveY = this.launchSteer(view, me);
      if (recovery.jump && view.frame >= this.nextJump) this.jump(view, true);
      return;
    }

    state.moveY = this.launchSteer(view, me);
    if (!delayed || me.hitstopTimer > 0 || launched || me.state === 'hitstun') return;
    const jumpSpeed = me.def.jumpVel * (body.grounded ? 1 : 0.9);
    const jumpApex = body.pos.y + body.height * 0.5 + jumpSpeed * jumpSpeed / (-2 * GRAVITY * body.gravityScale);
    const safeToJump = canJump && jumpApex < view.stage.blast.top - 0.5 && !ledgeRisk(body, floor, view.stage, AIR_CONTROL);
    const noticed = nearestFighter(body.pos.x, body.pos.y, delayed.foes);
    const ally = nearestFighter(body.pos.x, body.pos.y, delayed.allies);
    const age = this.reactionDelay * view.dt;
    const target = noticed ? leadTarget(noticed, age * this.skill * 0.85, floor.y) : undefined;
    if (!target) {
      if (ally) this.move(view, me, ally.x - ally.facing * 1.8);
      return;
    }

    const { x, y } = body.pos;
    const dx = target.x - x;
    const dy = target.y - y;
    const aim = Math.sign(dx || me.facing);
    state.aimX = aim;
    const escape = dodgeProjectile(body, delayed.projectiles, age, 0.12 + this.skill * 0.13);
    if (escape && controllable && view.frame >= this.nextDodge && !me.isInvulnerable) {
      const retreat = (escape.x + escape.vx * age) < x ? 1 : -1;
      this.move(view, me, x + retreat * 2);
      if (safeToJump && (body.grounded || body.vel.y < 0) && this.rng.next() > this.whiffChance) {
        this.jump(view);
      }
      this.nextDodge = view.frame + 22;
      return;
    }

    const jab = me.def.combo[0];
    const reach = jab.hitbox.x + jab.hitbox.w * 0.5 + target.halfW;
    const sameHeight = Math.abs(dy) < 1.3;
    const alignX = safeX(view.stage, floor, body, target.x);
    const allyTooFar = ally && Math.abs(ally.x - x) > 7 && Math.abs(dx) > 5 &&
      Math.abs(target.x - ally.x) < Math.abs(dx) + 1;
    const ready = view.frame >= this.nextSwing;
    const vulnerable = target.invulnerableFor <= age + jab.windup;
    const tolerance = 0.25 - 0.30 * this.skill;
    const prediction = this.skill * 0.75;
    const attack = me.state === 'attack' && me.currentAttack && me.comboIndex < 2 && !me.comboQueued
      ? me.def.combo[me.comboIndex + 1]! : jab;
    const comboWindow = me.currentAttack && me.attackPhaseTime < me.currentAttack.windup &&
      me.attackPhaseTime + view.dt >= me.currentAttack.windup;
    const canQueue = me.state === 'attack' && me.currentAttack && !me.comboQueued &&
      me.comboIndex < 2 && me.attackPhaseTime + view.dt >= me.currentAttack.windup &&
      (this.skill >= 0.5 || ready || (comboWindow && this.rng.next() < 0.3 + this.skill));
    const canSwing = vulnerable && ((controllable && ready) || canQueue);
    const weaponRange = 3.2 + 30 * this.skill;

    if (canSwing && !fired && controllable && me.weaponDef && me.weaponCooldown <= view.dt && Math.abs(dx) < weaponRange &&
      usesWeapon(body, me.weaponDef, target, aim, tolerance, prediction, floor.y)) {
      state.weaponHeld = state.weaponPressed = true;
      this.afterAttack(view);
      return;
    }

    const routes = me.def.routes;
    const direction = dy > .85 ? 1 : !body.grounded && dy < -.85 ? -1 : 0;
    const normal = !routes ? attack : body.grounded
      ? direction > 0 ? routes.rise : attack
      : direction > 0 ? routes.sky : direction < 0 ? routes.dive : routes.air;
    if (canSwing && !swung && reaches(body, normal, target, aim, tolerance, prediction, floor.y)) {
      state.moveY = direction;
      state.attackHeld = state.attackPressed = true;
      state.anyPressed = true;
      if (controllable) this.afterAttack(view);
      return;
    }

    if (controllable && ready && vulnerable && !swung && sameHeight && Math.abs(dx) < reach + 0.9 &&
      view.frame % 11 === 0 && this.rng.next() < this.whiffChance) {
      state.attackHeld = state.attackPressed = true;
      this.afterAttack(view);
      return;
    }

    const crate = Math.abs(dx) >= 4 ? nearestFighter(x, y, delayed.crates.filter((item) =>
      Math.abs(item.x - safeX(view.stage, floor, body, item.x)) < 0.2 &&
      item.y > floor.y - 0.3 && item.y <= y + 1.9 &&
      Math.abs(item.x - x) + 2 < Math.abs(item.x - target.x))) : undefined;
    if (crate) {
      this.move(view, me, crate.x);
      return;
    }

    if (safeToJump && view.frame >= this.nextJump && this.verticalMove(view, me, target, alignX)) return;

    let goal = target.x;
    if (sameHeight) {
      const gap = ready ? reach * (0.3 + this.skill * 0.52) : reach * (0.15 + this.skill * 0.95);
      goal -= aim * gap;
      if (this.skill >= 0.625 && this.inMeleeWindup(target, age, aim, me) && Math.abs(dx) < reach + 0.65) {
        goal = x - aim * 1.25;
      }
    }
    if (allyTooFar) goal = ally.x + Math.sign(target.x - ally.x) * 4;
    this.move(view, me, goal);
  }

  private move(view: SimView, me: Player, x: number): void {
    const body = me.body;
    const floor = stageFloor(view.stage);
    this.state.moveX = movementToward(body, safeX(view.stage, floor, body, x),
      body.grounded ? FRICTION_GROUND : AIR_CONTROL);
  }

  private launchSteer(view: SimView, me: Player): number {
    const { pos, vel, gravityScale } = me.body;
    const { blast } = view.stage;
    const topRisk = vel.y > 0 && pos.y + me.body.height * 0.5 + vel.y * vel.y / (-2 * GRAVITY * gravityScale) > blast.top - 2;
    const towardSide = vel.x > 0 ? blast.right - pos.x : pos.x - blast.left;
    if (topRisk) return -Math.sign(vel.x);
    return towardSide < 5 && Math.abs(vel.x) > 1 ? Math.sign(vel.x) : 0;
  }

  private verticalMove(view: SimView, me: Player, target: SeenFighter, alignX: number): boolean {
    const body = me.body;
    const dy = target.y - body.pos.y;
    const distance = Math.abs(alignX - body.pos.x);
    if (dy < -1.8 && distance < 4 && body.grounded && platformAt(view.stage, body.pos.x, body.pos.y)?.oneWay) {
      this.state.moveY = -1;
      this.jump(view);
      return true;
    }

    if (dy > 1.45 && distance < 2.8 && (body.grounded || (body.vel.y < 2 && dy > 2.3))) {
      this.move(view, me, alignX);
      this.jump(view);
      return true;
    }
    return false;
  }

  private inMeleeWindup(target: SeenFighter, age: number, aim: number, me: Player): boolean {
    const attack = target.attack;
    if (!attack || attack.hitbox.w === 0 || target.facing === aim) return false;
    const time = target.attackTime + Math.max(0, age - target.hitstop);
    const reach = attack.hitbox.x + attack.hitbox.w * 0.5 + me.body.halfW;
    return time < attack.windup + attack.active && Math.abs(target.x - me.body.pos.x) < reach + 0.32;
  }

  private jump(view: SimView, recovery = false): void {
    const delay = recovery ? 1 : 13 + (1 - this.skill) * 13;
    this.nextJump = view.frame + delay;
    this.state.jumpHeld = this.state.jumpPressed = true;
    this.state.anyPressed = true;
  }

  private afterAttack(view: SimView): void {
    this.nextSwing = view.frame + Math.round(this.hesitation * this.rng.nextRange(0.78, 1.24));
    this.state.anyPressed = true;
  }
}
