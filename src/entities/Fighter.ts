import { danceFor, type Dance } from '../rigs/dances';
import type { DanceId } from '../../shared/dances';
import * as THREE from 'three';
import { LAUNCH_THRESHOLD } from '../config';
import {
  AIR_CONTROL,
  DROP_THROUGH_TIME,
  FRICTION_GROUND,
  LANDING_LAG,
  TIMESTEP,
  TUMBLE_AIR_CONTROL,
} from '../config';
import { framesFrozen } from '../combat/HitResolver';
import type { ActiveHitbox, HitResult, Hurtbox, Rect } from '../combat/types';
import { events } from '../core/events';
import { clamp } from '../core/math';
import type { AttackDef, CharacterDef, Faction, Facing, FighterStateName, Vec2, WeaponDef } from '../data/types';
import { simPhase } from '../net/simPhase';
import { netIdOf, restoreIdSet, type SimRegistry, type StateIO } from '../net/snapshots';
import { Body } from '../physics/Body';
import { alignRelease, prepareHeldArt, hasHeldSweep, poseHeldArt } from '../rigs/weaponMotion';
import { FighterRig, type Rig } from '../rigs/FighterRig';
import {
  attackBlend,
  poseAttack,
  poseFall,
  poseHit,
  poseIdle,
  poseJump,
  poseKO,
  poseLanding,
  poseRun,
  poseTumble,
  withBody,
  type Pose,
} from '../rigs/poses';
import type { TrailHandle } from '../render/Trails';
import { fighterFx } from '../render/fx/fighterFx';
import { setSafeLook } from '../render/outline';
import { Entity, type WorldCtx } from './Entity';

export interface FighterIntent {
  moveX: number;
  moveY: number;
  jumpPressed: boolean;
  attackPressed: boolean;
  weaponPressed: boolean;
  /** -1/+1 turns an attack or weapon that starts this step that way; 0 keeps facing. */
  aimX: number;
}

const HURTBOX_PAD_X = 0.02;
const ATTACK_CHAIN_RESET = 0.4;
// A move lasting n ticks must finish on tick n despite accumulated float error.
const FRAME_EPSILON = 1e-9;
const ATTACK_STOP_ACCEL = FRICTION_GROUND * 2.4;
const POSE_DAMPING = 24;
const SHOT_HEIGHT_RATIO = .62;
/** How much of the struck pose each frozen frame of a hit draws. */
const HIT_FOLD_BLEND = 0.5;
/** The colour a fighter flashes when its hit lands. */
const STRIKE_FLASH = 0xfff04a;
/** Another fighter whose body is within this many of this one's body widths keeps it side-on while it stands still. */
const SIDE_BY_SIDE_WIDTHS = 2;
const NO_FIGHTERS: readonly Fighter[] = [];

/** Stable numeric ids for FighterStateName — replay digests + net snapshots. */
const STATE_IDS: Record<FighterStateName, number> = {
  idle: 0,
  run: 1,
  jump: 2,
  fall: 3,
  attack: 4,
  weaponAbility: 5,
  hitstun: 6,
  launched: 7,
  landing: 8,
  ko: 9,
  respawning: 10,
};
const STATE_NAMES: readonly FighterStateName[] = [
  'idle',
  'run',
  'jump',
  'fall',
  'attack',
  'weaponAbility',
  'hitstun',
  'launched',
  'landing',
  'ko',
  'respawning',
];

/** currentAttack wire codes: -1 none · 0-2 combo · 3 weapon ability · 4 custom · 5 low · 6 air. */
const ATTACK_CODE_NONE = -1;
const ATTACK_CODE_WEAPON = 3;
const ATTACK_CODE_CUSTOM = 4;
const ATTACK_CODE_LOW = 5;
const ATTACK_CODE_AIR = 6;
const ATTACK_CODE_RISE = 7;
const ATTACK_CODE_SKY = 8;
const ATTACK_CODE_DIVE = 9;

// Same one-word snapshot slot as the original attack queue.
enum FollowUp { None, Attack, Jump, JumpAttack, Weapon }

export class Fighter extends Entity {
  readonly def: CharacterDef;
  readonly faction: Faction;
  /** Combat gate (see combat/types.ts). Set once at match setup via setTeam. */
  teamId: number;
  /** Match slot for players (-1 for mobs/bosses) — KO attribution. */
  slotIndex = -1;
  readonly rig: Rig;
  readonly hurtbox: Hurtbox;
  readonly intents: FighterIntent = {
    moveX: 0,
    moveY: 0,
    jumpPressed: false,
    attackPressed: false,
    weaponPressed: false,
    aimX: 0,
  };

  damage = 0;
  damageScale = 1;
  kbImmune = false;
  attackMult = 1;
  shieldHits = 0;
  facing: Facing = 1;
  state: FighterStateName = 'idle';
  stateTime = 0;
  jumpsUsed = 0;
  hitstopTimer = 0;
  /** View only. The body absorbs contact without advancing the move clock. */
  private impactFrames = 0;
  invulnTimer = 0;
  comboIndex = 0;
  private followUp = FollowUp.None;
  get comboQueued(): boolean { return this.followUp !== FollowUp.None; }
  private queuedDirection = 0;
  private queuedAim = 0;
  private connected = false;
  currentAttack: AttackDef | null = null;
  attackPhaseTime = 0;
  weaponCooldown = 0;

  // Presentation only. No action state, collision, input frame or snapshot changes.
  private emote: { dance: Dance; age: number; calm: boolean } | null = null;
  private readonly hurtRect: Rect = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private readonly activeRect: Rect = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private readonly alreadyHit = new Set<object>();
  private readonly activeHitbox: ActiveHitbox;
  private readonly projectileAttackScratch: AttackDef = {
    id: 'projectileScratch',
    damage: 0,
    baseKb: 0,
    kbGrowth: 0,
    angleDeg: 0,
    windup: 0,
    active: 0,
    recover: 0,
    hitbox: { x: 0, y: 0, w: 0, h: 0 },
    sfx: 'shoot',
    poseId: 'shoot',
  };
  /** Hammer powerup: keep running while auto-swinging. */
  autoSwingMove = false;

  private trail: TrailHandle | null = null;
  private equippedWeapon: WeaponDef | null = null;
  private weaponModel: THREE.Group | null = null;
  private modelOverride: THREE.Group | null = null;
  private currentAttackIsWeapon = false;
  private projectileFired = false;
  private slashWaveFired = false;
  private comboResetTimer = 0;
  private wasGroundedForStep = false;
  /** Downward speed entering this step. Only read by the `land` event (view), so it is not snapshotted. */
  private fallSpeedForStep = 0;
  private hitFlashTimer = 0;
  private freezeTimer = 0;

  constructor(def: CharacterDef, faction: Faction, customRig?: Rig) {
    const body = new Body(0.42 * def.proportions.bulk, def.proportions.height);
    const rig = customRig ?? new FighterRig({ palette: def.palette, proportions: def.proportions });
    super(body, rig.root);
    this.def = def;
    this.faction = faction;
    this.teamId = faction === 'player' ? 1 : 0;
    this.rig = rig;
    this.hurtbox = {
      owner: this,
      faction,
      enabled: true,
      rect: () => this.readHurtbox(),
    };
    this.activeHitbox = {
      attacker: this,
      def: def.combo[0],
      faction,
      teamId: this.teamId,
      alreadyHit: this.alreadyHit,
      worldRect: () => this.readAttackBox(),
    };
  }

  /** Assign the combat team (FFA slots / 2v2 teams). Call at match setup only. */
  setTeam(teamId: number): void {
    this.teamId = teamId;
    this.activeHitbox.teamId = teamId;
  }

  /**
   * Rollback snapshots: one method both writes and reads (StateIO echoes on
   * write, substitutes on read) — field-order bugs are impossible. Subclasses
   * extend AFTER super. View side effects are re-applied by reconcileView().
   */
  syncState(io: StateIO, registry: SimRegistry): void {
    this.alive = io.bool(this.alive);
    this.body.syncState(io);
    // Previous-frame intent values are simulation state. Some systems read
    // them before a controller/AI refresh during a replayed frame.
    this.intents.moveX = io.f64(this.intents.moveX);
    this.intents.moveY = io.f64(this.intents.moveY);
    this.intents.jumpPressed = io.bool(this.intents.jumpPressed);
    this.intents.attackPressed = io.bool(this.intents.attackPressed);
    this.intents.weaponPressed = io.bool(this.intents.weaponPressed);
    this.intents.aimX = io.i32(this.intents.aimX);
    this.damage = io.f64(this.damage);
    this.damageScale = io.f64(this.damageScale);
    this.kbImmune = io.bool(this.kbImmune);
    this.attackMult = io.f64(this.attackMult);
    this.shieldHits = io.i32(this.shieldHits);
    this.facing = io.i32(this.facing) as Facing;
    this.state = STATE_NAMES[io.i32(STATE_IDS[this.state])] ?? 'idle';
    this.stateTime = io.f64(this.stateTime);
    this.jumpsUsed = io.i32(this.jumpsUsed);
    this.hitstopTimer = io.f64(this.hitstopTimer);
    if (io.reading) this.impactFrames = framesFrozen(this.hitstopTimer);
    this.invulnTimer = io.f64(this.invulnTimer);
    this.comboIndex = io.i32(this.comboIndex);
    this.followUp = io.i32(this.followUp);
    this.queuedDirection = io.i32(this.queuedDirection);
    this.queuedAim = io.i32(this.queuedAim);
    this.connected = io.bool(this.connected);
    const attackCode = io.i32(this.encodeAttack());
    if (io.reading) this.currentAttack = this.attackForCode(attackCode);
    this.currentAttackIsWeapon = io.bool(this.currentAttackIsWeapon);
    this.attackPhaseTime = io.f64(this.attackPhaseTime);
    this.weaponCooldown = io.f64(this.weaponCooldown);
    this.projectileFired = io.bool(this.projectileFired);
    this.slashWaveFired = io.bool(this.slashWaveFired);
    this.comboResetTimer = io.f64(this.comboResetTimer);
    this.freezeTimer = io.f64(this.freezeTimer);
    this.autoSwingMove = io.bool(this.autoSwingMove);
    this.wasGroundedForStep = io.bool(this.wasGroundedForStep);
    const hitIds = io.idList(() => {
      const ids: number[] = [];
      for (const obj of this.alreadyHit) {
        const id = netIdOf(obj);
        if (id >= 0) ids.push(id);
      }
      return ids;
    });
    if (io.reading) restoreIdSet(this.alreadyHit, hitIds, registry);
  }

  /** Post-rollback view repair: visibility + transform snap (pose follows). */
  reconcileView(): void {
    this.group.visible = this.alive;
    this.syncEquipment();
    this.syncGroupToBody();
  }

  private encodeAttack(): number {
    const attack = this.currentAttack;
    if (!attack) return ATTACK_CODE_NONE;
    for (let i = 0; i < this.def.combo.length; i += 1) {
      if (this.def.combo[i] === attack) return i;
    }
    if (attack === this.def.routes?.rise) return ATTACK_CODE_RISE;
    if (attack === this.def.routes?.sky) return ATTACK_CODE_SKY;
    if (attack === this.def.routes?.dive) return ATTACK_CODE_DIVE;
    if (attack === this.def.routes?.low) return ATTACK_CODE_LOW;
    if (attack === this.def.routes?.air) return ATTACK_CODE_AIR;
    if (this.equippedWeapon && attack === this.equippedWeapon.ability) return ATTACK_CODE_WEAPON;
    return ATTACK_CODE_CUSTOM;
  }

  /** Custom attacks (code 4) resolve in subclasses (Player: giant hammer). */
  protected attackForCode(code: number): AttackDef | null {
    if (code === ATTACK_CODE_NONE) return null;
    if (code >= 0 && code < this.def.combo.length) return this.def.combo[code] ?? null;
    if (code === ATTACK_CODE_RISE) return this.def.routes?.rise ?? null;
    if (code === ATTACK_CODE_SKY) return this.def.routes?.sky ?? null;
    if (code === ATTACK_CODE_DIVE) return this.def.routes?.dive ?? null;
    if (code === ATTACK_CODE_LOW) return this.def.routes?.low ?? null;
    if (code === ATTACK_CODE_AIR) return this.def.routes?.air ?? null;
    if (code === ATTACK_CODE_WEAPON) return this.equippedWeapon?.ability ?? null;
    return this.def.combo[0] ?? null;
  }

  /** Sim-only weapon assignment (rollback restore — no model work here). */
  protected setEquippedWeaponSim(weapon: WeaponDef | null): void {
    this.equippedWeapon = weapon;
  }

  /**
   * Append every sim-relevant scalar (replay digests; the field list is the
   * blueprint for net snapshots). Subclasses append AFTER calling super.
   */
  digestInto(out: number[]): void {
    out.push(
      this.alive ? 1 : 0,
      this.body.pos.x,
      this.body.pos.y,
      this.body.vel.x,
      this.body.vel.y,
      this.body.grounded ? 1 : 0,
      this.body.fastFalling ? 1 : 0,
      this.body.dropThroughTimer,
      this.body.noclip ? 1 : 0,
      this.intents.moveX,
      this.intents.moveY,
      this.intents.jumpPressed ? 1 : 0,
      this.intents.attackPressed ? 1 : 0,
      this.intents.weaponPressed ? 1 : 0,
      this.intents.aimX,
      this.damage,
      this.damageScale,
      this.kbImmune ? 1 : 0,
      this.attackMult,
      this.shieldHits,
      this.facing,
      STATE_IDS[this.state],
      this.stateTime,
      this.jumpsUsed,
      this.hitstopTimer,
      this.invulnTimer,
      this.comboIndex,
      this.followUp,
      this.queuedDirection,
      this.queuedAim,
      this.connected ? 1 : 0,
      this.encodeAttack(),
      this.attackPhaseTime,
      this.weaponCooldown,
      this.currentAttackIsWeapon ? 1 : 0,
      this.projectileFired ? 1 : 0,
      this.slashWaveFired ? 1 : 0,
      this.comboResetTimer,
      this.freezeTimer,
      this.teamId,
    );
  }

  get power(): number {
    return this.def.power;
  }

  get weight(): number {
    return this.def.weight;
  }

  get isInvulnerable(): boolean {
    return this.invulnTimer > 0;
  }

  get diY(): number {
    return clamp(this.intents.moveY, -1, 1);
  }

  get weaponDef(): WeaponDef | null {
    return this.equippedWeapon;
  }

  get weaponCooldownFrac(): number {
    const cooldown = this.equippedWeapon?.cooldown ?? 0;
    return cooldown > 0 ? clamp(this.weaponCooldown / cooldown, 0, 1) : 0;
  }

  update(ctx: WorldCtx, dt: number): void {
    if (this.weaponCooldown > 0) {
      this.weaponCooldown -= dt;
      if (this.weaponCooldown < FRAME_EPSILON) this.weaponCooldown = 0;
    }

    if (this.hitstopTimer > 0) {
      // The contact frames are part of the combo window. Buffer the next
      // swing here without advancing the attack clock or touching recovery.
      if (this.faction === 'player' && this.state === 'attack' && this.currentAttack) {
        this.queueFollowUp();
      }
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      // A hit lands with its shape: the struck body is half folded on the first
      // frozen frame and all the way a few frames in (view only).
      if (!simPhase.resimulating && (this.state === 'hitstun' || this.state === 'launched')) {
        this.stopEmote();
        this.rig.setPose(this.selectPose(this.stateTime), HIT_FOLD_BLEND);
        this.syncEquipment();
      } else if (!simPhase.resimulating && this.state === 'attack' && this.impactFrames &&
          (this.currentAttack?.vertical || this.currentAttack?.duck)) {
        const progress = Math.max(0, 1 - framesFrozen(this.hitstopTimer) / this.impactFrames);
        const pose = this.selectPose(this.stateTime);
        if (pose.motion) pose.motion.sideOn = this.staysSideOn(ctx);
        // Brace against the direction of travel, then let the shoulders
        // catch up before releasing. The striking limb stays extended.
        const rising = this.currentAttack.vertical === 'sky' || this.currentAttack.vertical === 'rise';
        const bend = (rising ? -.11 : .095) * 4 * progress * (1 - progress);
        pose.torso!.z! += bend;
        pose.head!.z! -= bend * .6;
        pose.hips!.z! -= bend * .4;
        this.rig.setPose(pose, .72);
        this.updateShadow(ctx);
      }
      return;
    }

    this.wasGroundedForStep = this.body.grounded;
    this.fallSpeedForStep = Math.max(0, -this.body.vel.y);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.hurtbox.enabled = !this.isInvulnerable;

    if (this.comboResetTimer > 0) {
      this.comboResetTimer = Math.max(0, this.comboResetTimer - dt);
      if (this.comboResetTimer === 0) this.comboIndex = 0;
    }
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);

    if (this.freezeTimer > 0) {
      this.freezeTimer = Math.max(0, this.freezeTimer - dt);
      this.body.fastFalling = false;
      this.body.vel.x = moveToward(this.body.vel.x, 0, ATTACK_STOP_ACCEL * dt);
      this.state = 'hitstun';
      this.stateTime = -this.freezeTimer;
      if (this.freezeTimer > 0) {
        if (!simPhase.resimulating) this.updateVisuals(ctx, dt);
        return;
      }
      this.state = this.body.grounded ? 'idle' : 'fall';
      this.stateTime = 0;
    }

    switch (this.state) {
      case 'idle':
      case 'run':
        this.updateGrounded(ctx, dt);
        break;
      case 'jump':
      case 'fall':
        this.updateAir(ctx, dt);
        break;
      case 'attack':
      case 'weaponAbility':
        this.updateAttack(ctx, dt);
        break;
      case 'hitstun':
        this.updateHitstun(dt);
        break;
      case 'launched':
        this.updateLaunched(ctx, dt);
        break;
      case 'landing':
        this.updateLanding(dt);
        break;
      case 'ko':
      case 'respawning':
        this.stateTime += dt;
        break;
    }

    if (!simPhase.resimulating) this.updateVisuals(ctx, dt);
  }

  afterPhysics(ctx: WorldCtx): void {
    if (this.hitstopTimer > 0) return;

    // Contact freezes the pose for several frames. Draw it at the resolved
    // position, including the final step of a lunge or a landing.
    if (this.currentAttack && this.def.routes && !simPhase.resimulating) {
      const moved = this.group.position.x !== this.body.pos.x || this.group.position.y !== this.body.pos.y;
      if (moved) {
        this.syncGroupToBody();
        const clearance = this.updateShadow(ctx);
        const art = this.modelOverride ?? this.weaponModel;
        if (art && this.rig.weaponSocket.visible) {
          poseHeldArt(this.rig.root, art, this.selectPose(this.stateTime).motion, clearance);
        }
      }
    }
    const landed = !this.wasGroundedForStep && this.body.grounded;
    if (landed) {
      events.emit('land', {
        isPlayer: this.faction === 'player',
        pos: { x: this.body.pos.x, y: this.body.pos.y },
        speed: this.fallSpeedForStep,
        hard: this.state === 'launched',
      });
      this.jumpsUsed = 0;
      this.body.fastFalling = false;
      if (!simPhase.resimulating) {
        fighterFx.squash(this, 'land', -Math.min(0.2, 0.05 + this.fallSpeedForStep * 0.008) * (this.state === 'launched' ? 1.3 : 1));
      }
      if (this.state === 'launched') {
        this.state = 'landing';
        this.stateTime = 0;
        this.trail?.setActive(false);
      } else if (this.state === 'jump' || this.state === 'fall') {
        this.state = Math.abs(this.intents.moveX) > 0.1 ? 'run' : 'idle';
        this.stateTime = 0;
      }
    }

    if (
      !this.body.grounded &&
      this.body.vel.y < 0 &&
      (this.state === 'jump' || this.state === 'idle' || this.state === 'run')
    ) {
      this.state = 'fall';
      this.stateTime = 0;
    }
  }

  onHit(result: HitResult): void {
    this.currentAttack = null;
    this.currentAttackIsWeapon = false;
    this.projectileFired = false;
    this.slashWaveFired = false;
    this.clearFollowUp();
    this.comboResetTimer = 0;
    this.body.fastFalling = false;
    this.state = result.launched ? 'launched' : 'hitstun';
    this.stateTime = -result.hitstun;
    if (!simPhase.resimulating) {
      this.stopEmote();
      this.syncEquipment();
      // Keep the fighter’s colors readable through the impact flash.
      this.rig.flashColor(0xffffff, 0.06, this.def.routes ? .44 : 1);
      this.rig.holdFlash?.(framesFrozen(this.hitstopTimer) * TIMESTEP);
      fighterFx.hitShake(this, this.body.grounded, 1);
    }
    this.hitFlashTimer = 0.06;
    if (result.kb <= LAUNCH_THRESHOLD) {
      this.trail?.setActive(false);
    }
  }

  onDealtHit(result: HitResult): void {
    const move = this.currentAttack;
    if (move?.vertical === 'dive' && move.rebound && !this.connected && !this.body.grounded && result.kb > 0) {
      this.body.vel.y = move.rebound;
      this.body.fastFalling = false;
    }
    if (move?.linkFrames !== undefined || move?.vertical) this.connected = true;
    if (!simPhase.resimulating) {
      this.impactFrames = framesFrozen(this.hitstopTimer);
      // The striker flashes yellow, the struck white: both hold through the hitstop.
      this.rig.flashColor(STRIKE_FLASH, 0.035, this.def.routes ? .16 : 1);
      this.rig.holdFlash?.(this.impactFrames * TIMESTEP);
      fighterFx.hitShake(this, this.body.grounded, 1 / 3);
    }
  }

  onShieldBlocked(): void {
    if (!simPhase.resimulating) this.rig.flashColor(0x8ff6ff, 0.08);
  }

  applyFreeze(seconds: number): void {
    if (seconds <= 0) return;
    events.emit('shoot', {
      kind: 'freeze',
      pos: { x: this.body.pos.x, y: this.body.pos.y + this.body.height * 0.5 },
    });
    this.freezeTimer = Math.max(this.freezeTimer, seconds);
    this.currentAttack = null;
    this.currentAttackIsWeapon = false;
    this.projectileFired = false;
    this.slashWaveFired = false;
    this.clearFollowUp();
    this.body.fastFalling = false;
    this.body.vel.x *= 0.15;
    if (this.body.vel.y > 1) this.body.vel.y = 1;
    this.state = 'hitstun';
    this.stateTime = -this.freezeTimer;
    if (!simPhase.resimulating) {
      this.stopEmote();
      this.syncEquipment();
      this.rig.flashColor(0x9df3ff, seconds);
    }
  }

  equipWeapon(weapon: WeaponDef, model: THREE.Group): void {
    if (this.weaponModel) {
      this.rig.weaponSocket.remove(this.weaponModel);
      disposeWeaponModel(this.weaponModel);
    }
    if (this.equippedWeapon !== weapon && this.followUp === FollowUp.Weapon) {
      this.followUp = FollowUp.None;
      this.queuedAim = 0;
    }
    this.equippedWeapon = weapon;
    this.weaponModel = model;
    prepareHeldArt(model);
    if (!this.modelOverride) this.rig.weaponSocket.add(model);
    this.syncEquipment();
    this.weaponCooldown = Math.min(this.weaponCooldown, weapon.cooldown);
  }

  /**
   * Visually swap the held model WITHOUT touching the equipped weapon
   * (giant-hammer powerup). Pass null to restore the real weapon's model.
   */
  setWeaponModelOverride(model: THREE.Group | null): void {
    if (this.modelOverride) {
      this.rig.weaponSocket.remove(this.modelOverride);
      this.modelOverride = null;
      if (this.weaponModel) this.rig.weaponSocket.add(this.weaponModel);
    }
    if (model) {
      if (this.weaponModel) this.rig.weaponSocket.remove(this.weaponModel);
      this.modelOverride = model;
      prepareHeldArt(model);
      this.rig.weaponSocket.add(model);
    }
    this.syncEquipment();
  }

  /** Trigger an attack outside the combo system (hammer-mode auto swings). */
  startCustomAttack(def: AttackDef): void {
    this.currentAttack = def;
    this.currentAttackIsWeapon = true;
    this.projectileFired = false;
    this.slashWaveFired = false;
    this.clearFollowUp();
    this.attackPhaseTime = 0;
    this.stateTime = 0;
    this.state = 'attack';
    this.alreadyHit.clear();
  }

  private handleFacing2(): void {
    if (this.intents.moveX > 0.15) this.facing = 1;
    if (this.intents.moveX < -0.15) this.facing = -1;
  }

  koReset(pos: Vec2): void {
    this.damage = 0;
    this.damageScale = 1;
    this.kbImmune = false;
    this.shieldHits = 0;
    this.freezeTimer = 0;
    this.alive = true;
    this.group.visible = true;
    this.body.pos.x = pos.x;
    this.body.pos.y = pos.y;
    this.body.vel.x = 0;
    this.body.vel.y = 0;
    this.body.fastFalling = false;
    this.body.dropThroughTimer = 0;
    this.body.noclip = false;
    this.state = 'idle';
    this.stateTime = 0;
    this.jumpsUsed = 0;
    this.currentAttack = null;
    this.currentAttackIsWeapon = false;
    this.projectileFired = false;
    this.slashWaveFired = false;
    this.clearFollowUp();
    this.comboIndex = 0;
    this.comboResetTimer = 0;
    this.trail?.setActive(false);
    this.hurtbox.enabled = true;
    this.syncEquipment();
    this.syncGroupToBody();
  }

  beginKo(): void {
    if (!simPhase.resimulating) this.stopEmote();
    this.alive = false;
    this.group.visible = false;
    this.hurtbox.enabled = false;
    this.state = 'ko';
    this.stateTime = 0;
    this.currentAttack = null;
    this.currentAttackIsWeapon = false;
    this.projectileFired = false;
    this.slashWaveFired = false;
    this.clearFollowUp();
    this.damageScale = 1;
    this.kbImmune = false;
    this.shieldHits = 0;
    this.freezeTimer = 0;
    this.body.vel.x = 0;
    this.body.vel.y = 0;
    this.body.noclip = true;
    this.trail?.setActive(false);
  }

  dispose(): void {
    this.trail?.release();
    this.trail = null;
    if (this.weaponModel) {
      this.rig.weaponSocket.remove(this.weaponModel);
      disposeWeaponModel(this.weaponModel);
      this.weaponModel = null;
    }
    this.rig.dispose();
  }

  protected endLaunchTrail(): void {
    this.trail?.setActive(false);
  }

  private updateGrounded(ctx: WorldCtx, dt: number): void {
    this.stateTime += dt;
    this.body.fastFalling = false;
    this.handleFacing();
    if (this.tryStartJump()) {
      if (this.def.routes && this.state === 'jump') this.tryStartAttack();
      return;
    }
    if (this.tryStartWeaponAbility()) return;
    if (this.tryStartAttack()) return;
    this.applyGroundMove(dt);
    this.state = Math.abs(this.body.vel.x) > 0.2 || Math.abs(this.intents.moveX) > 0.1 ? 'run' : 'idle';
    this.trail?.setActive(false);
    this.keepInsideStageHint(ctx);
  }

  private updateAir(_ctx: WorldCtx, dt: number): void {
    this.stateTime += dt;
    if (this.tryStartJump()) {
      if (this.def.routes && this.state === 'jump') this.tryStartAttack();
      return;
    }
    if (this.tryStartWeaponAbility()) return;
    if (this.tryStartAttack()) return;
    this.applyAirMove(dt, AIR_CONTROL);
    if (this.intents.moveY < -0.5 && this.body.vel.y < 0) this.body.fastFalling = true;
    this.state = this.body.vel.y >= 0 ? 'jump' : 'fall';
  }

  protected get canJumpDuringAttack(): boolean {
    return false;
  }

  private clearFollowUp(): void {
    this.followUp = FollowUp.None;
    this.queuedDirection = this.queuedAim = 0;
    this.connected = false;
  }

  // A tap reserves the next free frame, never an early combo link. Use
  // the existing follow-up slot so the first choice and its aim survive rollback.
  private queueWeapon(): void {
    if (this.comboQueued || !this.intents.weaponPressed || !this.equippedWeapon ||
        this.weaponCooldown > 0 || this.autoSwingMove) return;
    this.followUp = FollowUp.Weapon;
    this.queuedAim = this.intents.aimX;
  }

  private releaseQueuedWeapon(): boolean {
    if (this.followUp !== FollowUp.Weapon) return false;
    if (!this.equippedWeapon || this.weaponCooldown > 0 || this.autoSwingMove) {
      this.clearFollowUp();
      return false;
    }
    this.faceAim(this.queuedAim);
    this.startWeaponAbility(this.equippedWeapon);
    return true;
  }

  private queueFollowUp(): void {
    const attack = this.currentAttack;
    if (!attack || this.currentAttackIsWeapon) return;
    // From just before contact through recovery, capped at a quarter
    // second so an early tap cannot fire long after a heavy attack.
    const remaining = attack.windup + attack.active + attack.recover - this.attackPhaseTime;
    if (this.attackPhaseTime + 2 * TIMESTEP + FRAME_EPSILON >= attack.windup && remaining <= 15 * TIMESTEP + FRAME_EPSILON) {
      this.queueWeapon();
    }
    if (attack.vertical === 'rise') {
      // A jump can be tapped just before impact. Capture the attack
      // separately so a quick second press survives the hit freeze too.
      if (this.attackPhaseTime + 5 * TIMESTEP + FRAME_EPSILON < attack.windup) return;
      if (!this.comboQueued && this.intents.jumpPressed && this.intents.moveY >= -.5) {
        this.followUp = FollowUp.Jump;
      }
      if (this.followUp === FollowUp.Jump && this.intents.attackPressed) {
        this.followUp = FollowUp.JumpAttack;
        this.queuedDirection = this.routeDirection();
        this.queuedAim = this.intents.aimX;
      }
      return;
    }
    if (this.comboQueued || !this.intents.attackPressed || this.comboIndex >= 2) return;
    // Catch a quick double tap just before impact. The first tap owns the
    // direction, even if the stick or mouse moves before the freeze ends.
    const buffer = this.def.routes ? 2 * TIMESTEP : 0;
    if (this.attackPhaseTime + buffer + FRAME_EPSILON < attack.windup) return;
    this.followUp = FollowUp.Attack;
    this.queuedDirection = this.routeDirection();
    this.queuedAim = this.intents.aimX;
  }

  private routeDirection(): number {
    if (!this.def.routes) return 0;
    return this.intents.moveY > 0.5 ? 1 : this.intents.moveY < -0.5 ? -1 : 0;
  }

  // Don't walk an unsteered combo off a lip. Physics still resolves the
  // motion against walls, platforms and other fighters in the normal step.
  private canStep(ctx: WorldCtx, dx: number): boolean {
    const x = this.body.pos.x + dx;
    const y = this.body.pos.y;
    const floor = ctx.stage?.colliders;
    if (!floor || this.intents.moveX * this.facing > .5) return true;
    for (const s of floor.solids) if (x >= s.minX && x <= s.maxX && Math.abs(s.maxY - y) < .05) return true;
    for (const p of floor.oneWays) if (x >= p.minX && x <= p.maxX && Math.abs(p.y - y) < .05) return true;
    return false;
  }

  private updateAttack(ctx: WorldCtx, dt: number): void {
    const attack = this.currentAttack;
    if (!attack) {
      this.endAttack();
      return;
    }

    const stateTime = this.stateTime;
    if (this.canJumpDuringAttack && this.tryStartJump()) {
      this.state = 'attack';
      this.stateTime = stateTime;
    }
    this.stateTime += dt;
    this.attackPhaseTime += dt;
    if (this.body.grounded) {
      // Hammer mode: keep running while swinging (Smash-style rampage).
      if (this.autoSwingMove) {
        this.handleFacing2();
        this.applyGroundMove(dt);
      } else {
        const stride = attack.hop ? 0 : attack.stride ?? 0;
        const speed = stride && this.attackPhaseTime <= attack.windup + FRAME_EPSILON
          ? stride * this.facing
          : moveToward(this.body.vel.x, 0, ATTACK_STOP_ACCEL * dt);
        this.body.vel.x = stride && speed && !this.canStep(ctx, speed * dt) ? 0 : speed;
      }
    } else {
      this.applyAirMove(dt, AIR_CONTROL);
    }

    const activeStart = attack.windup;
    const activeEnd = attack.windup + attack.active;
    const total = activeEnd + attack.recover;
    const clock = this.attackPhaseTime + (this.def.routes && !this.currentAttackIsWeapon ? FRAME_EPSILON : 0);
    const activeOrLater = clock >= activeStart;
    this.queueFollowUp();
    if (activeOrLater && clock - dt < activeStart && this.def.routes && !this.currentAttackIsWeapon) {
      // Start the arc from the actual swing, after any travel or wall contact.
      this.emitAttackStart(this.comboIndex, false, 0);
      if (attack.dive && !this.body.grounded) this.body.vel.y = Math.min(this.body.vel.y, -attack.dive);
    }
    if (attack.projectile && activeOrLater && !this.projectileFired) {
      this.fireProjectileAttack(ctx, attack);
      this.projectileFired = true;
    } else if (!attack.projectile && activeOrLater && clock < activeEnd) {
      this.activeHitbox.def = attack;
      this.activeHitbox.spiking = attack.vertical === 'dive' && clock < activeStart + (attack.spikeFrames ?? 0) * TIMESTEP;
      ctx.requestHitbox(this.activeHitbox);
    }
    // Melee weapon signature effect (slash wave / hammer lightning): fired
    // once at the active frame alongside the blade hitbox — the wave carries
    // its own weaker AttackDef, so point-blank hits harder than the wave.
    const wave = this.currentAttackIsWeapon ? this.equippedWeapon?.slashWave : undefined;
    if (wave && activeOrLater && !this.slashWaveFired) {
      this.slashWaveFired = true;
      const spawnY = this.body.pos.y + this.body.height * 0.55;
      const spawnOff = this.body.halfW + wave.projectile.radius + 0.3;
      ctx.fireProjectile(
        wave.projectile,
        wave.attack,
        this.body.pos.x + this.facing * spawnOff,
        spawnY,
        this.facing,
        this.faction,
        this.teamId,
        this.power,
        this.slotIndex,
      );
      if (wave.bothDirections) {
        ctx.fireProjectile(
          wave.projectile,
          wave.attack,
          this.body.pos.x - this.facing * spawnOff,
          spawnY,
          (this.facing * -1) as Facing,
          this.faction,
          this.teamId,
          this.power,
          this.slotIndex,
        );
      }
      // (ProjectileManager.fire emits the 'shoot' sfx event per wave.)
    }
    if (this.followUp === FollowUp.Weapon) {
      if (clock >= total && !this.releaseQueuedWeapon()) this.endAttack();
      return;
    }
    if (attack.vertical === 'rise' && this.connected && this.comboQueued && this.body.grounded &&
        clock >= activeEnd) {
      const aerial = this.followUp === FollowUp.JumpAttack;
      const direction = this.queuedDirection;
      const aim = this.queuedAim;
      this.endAttack();
      // Carry a deliberate chase into the jump. With no steering input
      // stay above the launch point, even at a ledge.
      this.body.vel.x = this.intents.moveX * this.def.speed * .32;
      this.groundJump();
      if (aerial) {
        this.faceAim(aim);
        this.startAttack(0, direction);
      }
      return;
    }
    const link = this.connected && this.comboQueued && attack.linkFrames !== undefined
      ? activeEnd + attack.linkFrames * TIMESTEP : total;
    if (clock >= link) {
      if (!this.currentAttackIsWeapon && this.comboQueued && this.comboIndex < 2) {
        this.faceAim(this.queuedAim);
        this.startAttack(this.comboIndex + 1, this.queuedDirection);
      } else {
        this.endAttack();
      }
    }
  }

  private updateHitstun(dt: number): void {
    if (this.stateTime + FRAME_EPSILON >= -5 * TIMESTEP) this.queueWeapon();
    this.stateTime += dt;
    if (this.stateTime + FRAME_EPSILON >= 0) {
      if (this.releaseQueuedWeapon()) return;
      this.state = this.body.grounded ? 'idle' : 'fall';
      this.stateTime = 0;
    }
  }

  private updateLaunched(ctx: WorldCtx, dt: number): void {
    this.stateTime += dt;
    if (!simPhase.resimulating) {
      this.ensureTrail(ctx);
      this.trail?.push(this.body.pos.x, this.body.pos.y + this.body.height * 0.55, -0.55);
    }
    this.applyAirMove(dt, AIR_CONTROL * TUMBLE_AIR_CONTROL);
  }

  private updateLanding(dt: number): void {
    if (this.stateTime + FRAME_EPSILON >= LANDING_LAG - 5 * TIMESTEP) this.queueWeapon();
    this.stateTime += dt;
    this.body.vel.x = moveToward(this.body.vel.x, 0, ATTACK_STOP_ACCEL * dt);
    if (this.stateTime + FRAME_EPSILON >= LANDING_LAG) {
      if (this.releaseQueuedWeapon()) return;
      this.state = Math.abs(this.intents.moveX) > 0.1 ? 'run' : 'idle';
      this.stateTime = 0;
    }
  }

  private groundJump(): void {
    this.body.vel.y = this.def.jumpVel;
    this.body.grounded = false;
    this.jumpsUsed = 1;
    this.state = 'jump';
    this.stateTime = 0;
    events.emit('jump', {
      isPlayer: this.faction === 'player',
      pos: { x: this.body.pos.x, y: this.body.pos.y },
      air: false,
    });
    if (!simPhase.resimulating) fighterFx.squash(this, 'jump', 0.16);
  }

  private tryStartJump(): boolean {
    if (!this.intents.jumpPressed) return false;
    if (this.body.grounded && this.intents.moveY < -0.5) {
      this.body.dropThroughTimer = DROP_THROUGH_TIME;
      this.body.grounded = false;
      return true;
    }
    if (this.body.grounded) {
      this.groundJump();
      return true;
    }
    if (this.jumpsUsed < this.def.jumps) {
      this.body.vel.y = this.def.jumpVel * 0.9;
      this.body.fastFalling = false;
      this.jumpsUsed += 1;
      this.state = 'jump';
      this.stateTime = 0;
      events.emit('jump', {
        isPlayer: this.faction === 'player',
        pos: { x: this.body.pos.x, y: this.body.pos.y },
        air: true,
      });
      if (!simPhase.resimulating) fighterFx.squash(this, 'jump', 0.11);
      return true;
    }
    return false;
  }

  private tryStartAttack(): boolean {
    if (!this.intents.attackPressed) return false;
    this.faceAim();
    const chaining = this.comboResetTimer > 0 && this.comboIndex < 2;
    this.startAttack(chaining ? this.comboIndex + 1 : 0, this.routeDirection());
    return true;
  }

  private tryStartWeaponAbility(): boolean {
    if (!this.intents.weaponPressed || this.weaponCooldown > 0 || !this.equippedWeapon) return false;
    this.faceAim();
    this.startWeaponAbility(this.equippedWeapon);
    return true;
  }

  private startAttack(index: number, direction: number): void {
    const routes = this.def.routes;
    let attack = this.def.combo[index];
    if (routes && (!this.body.grounded || direction !== 0)) {
      attack = this.body.grounded
        ? direction < 0 ? routes.low : routes.rise
        : direction < 0 ? routes.dive : direction > 0 ? routes.sky : routes.air;
      if (!this.body.grounded) this.body.fastFalling = false;
      index = 2;
    }
    if (!attack) return;
    if (attack.hop && this.body.grounded) {
      this.body.vel.y = attack.hop;
      this.body.vel.x = (attack.stride ?? 0) * this.facing;
      this.body.grounded = false;
      this.jumpsUsed = Math.max(1, this.jumpsUsed);
    }
    this.comboIndex = index;
    this.clearFollowUp();
    this.currentAttack = attack;
    this.currentAttackIsWeapon = false;
    this.projectileFired = false;
    this.slashWaveFired = false;
    this.attackPhaseTime = 0;
    this.stateTime = 0;
    this.state = 'attack';
    this.comboResetTimer = 0;
    this.alreadyHit.clear();
    if (!simPhase.resimulating) fighterFx.squash(this, 'swing', [0.06, 0.08, 0.12][index] ?? 0.06, attack.windup);
    if (!routes) this.emitAttackStart(index, false, attack.windup);
  }

  private startWeaponAbility(weapon: WeaponDef): void {
    this.clearFollowUp();
    this.currentAttack = weapon.ability;
    this.currentAttackIsWeapon = true;
    this.projectileFired = false;
    this.slashWaveFired = false;
    this.attackPhaseTime = 0;
    this.stateTime = 0;
    this.state = 'weaponAbility';
    this.comboResetTimer = 0;
    this.weaponCooldown = weapon.cooldown;
    this.alreadyHit.clear();
    if (!simPhase.resimulating) fighterFx.squash(this, 'swing', 0.1, weapon.ability.windup);
    this.emitAttackStart(0, true, weapon.ability.windup);
  }

  private emitAttackStart(combo: number, weapon: boolean, windup: number): void {
    const routes = this.def.routes;
    const branch = this.currentAttack?.vertical ??
      (this.currentAttack === routes?.low ? 'low' : this.currentAttack === routes?.air ? 'air' : undefined);
    events.emit('attackStart', {
      isPlayer: this.faction === 'player',
      slot: this.slotIndex,
      pos: { x: this.body.pos.x, y: this.body.pos.y + this.body.height * 0.55 },
      facing: this.facing,
      combo,
      fighterId: this.def.id,
      branch,
      weapon,
      projectile: !!this.currentAttack?.projectile,
      weaponId: weapon ? this.equippedWeapon?.id : undefined,
      heldSweep: weapon && hasHeldSweep(this.modelOverride ?? this.weaponModel, this.currentAttack?.poseId),
      color: this.def.palette.accent,
      windup,
    });
  }

  private endAttack(): void {
    const wasWeapon = this.currentAttackIsWeapon;
    this.currentAttack = null;
    this.currentAttackIsWeapon = false;
    this.projectileFired = false;
    this.slashWaveFired = false;
    this.clearFollowUp();
    this.attackPhaseTime = 0;
    this.comboResetTimer = !wasWeapon && this.comboIndex < 2 ? ATTACK_CHAIN_RESET : 0;
    this.state = this.body.grounded
      ? Math.abs(this.intents.moveX) > 0.1 ? 'run' : 'idle'
      : this.body.vel.y >= 0 ? 'jump' : 'fall';
    this.stateTime = 0;
  }

  private applyGroundMove(dt: number): void {
    const target = this.intents.moveX * this.def.speed;
    this.body.vel.x = moveToward(this.body.vel.x, target, FRICTION_GROUND * dt);
  }

  private applyAirMove(dt: number, accel: number): void {
    const target = this.intents.moveX * this.def.speed;
    this.body.vel.x = moveToward(this.body.vel.x, target, accel * dt);
  }

  /** Mouse play: a new swing or shot turns toward the pointer, even mid-air. */
  private faceAim(aim = this.intents.aimX): void {
    if (aim > 0) this.facing = 1;
    else if (aim < 0) this.facing = -1;
  }

  private handleFacing(): void {
    if ((this.state !== 'idle' && this.state !== 'run') || !this.body.grounded) return;
    if (this.intents.moveX > 0.15) this.facing = 1;
    if (this.intents.moveX < -0.15) this.facing = -1;
  }

  playEmote(id: DanceId, calm: boolean): boolean {
    if (!this.canDance() || (this.emote && this.emote.age < 0.35)) return false;
    this.emote = { dance: danceFor(this.def.id, id), age: 0, calm };
    return true;
  }

  private canDance(): boolean {
    return this.alive && this.state === 'idle' && this.body.grounded && this.hitstopTimer <= 0 && !this.autoSwingMove;
  }

  stopEmote(): void {
    if (!this.emote) return;
    this.emote = null;
    this.syncEquipment();
    this.syncGroupToBody();
    this.rig.setFacing(this.facing);
    this.rig.update(0);
  }

  private updateVisuals(ctx: WorldCtx, dt: number): void {
    // Attacks blend twice as fast — punches must SNAP; smoothing is for
    // locomotion.
    const rate = this.state === 'attack' || this.state === 'weaponAbility' ? POSE_DAMPING * 2.2 : POSE_DAMPING;
    if (this.emote) {
      this.emote.age += dt;
      if (!this.canDance() || this.emote.age >= (this.emote.dance.seconds ?? 4.2)) this.stopEmote();
    }
    const emote = this.emote;
    const time = emote && !emote.calm ? emote.age : 0;
    const pose = emote ? emote.dance.pose(time) : this.selectPose(this.stateTime);
    if (pose.motion) pose.motion.sideOn = this.staysSideOn(ctx);
    const blend = this.poseBlend(pose, 1 - Math.exp(-rate * dt)); // det-ok: view-only pose blending
    this.syncGroupToBody();
    // View only: the fight draws its bodies turned toward the camera.
    this.rig.useFightStance?.();
    this.rig.setFacing(this.facing);
    // While it cannot be hit the fighter stays solid and wears a bright pulsing shell in its own light colour.
    this.rig.setGhostOpacity(1);
    setSafeLook(this.rig.root, this.invulnTimer);
    this.syncEquipment();
    this.rig.setPose(pose, blend);
    const lift = emote ? (emote.dance.bob?.(time) ?? 0) * 0.5 : 0;
    const clearance = this.updateShadow(ctx, lift);
    this.rig.update(dt);
    if (emote) {
      const turn = Math.min(1, emote.age / 0.15);
      const side = this.facing === 1 ? 0 : -Math.PI;
      this.group.rotation.y = side + (-Math.PI / 2 - side) * turn + (emote.dance.spin?.(time) ?? 0);
      this.group.position.x += (emote.dance.sway?.(time) ?? 0) * 0.55;
      this.group.position.y += lift;
      return;
    }
    const art = this.modelOverride ?? this.weaponModel;
    if (art && this.rig.weaponSocket.visible) {
      alignRelease(this.rig, art, pose.motion?.phase ?? 0, this.body.height * SHOT_HEIGHT_RATIO);
      poseHeldArt(this.rig.root, art, pose.motion, clearance);
    }
  }

  /**
   * View only: a reason to stay side-on while standing still. Its shot is still flying (it holds the
   * shooting stance until the shot lands), or another fighter stands within about two body widths
   * (two bodies turned to the camera side by side read as one wide shape).
   */
  private staysSideOn(ctx: WorldCtx): boolean {
    if (this.slotIndex >= 0 && ctx.shotInFlight?.(this.slotIndex)) return true;
    const b = this.body;
    // A world built for a view test may carry no fighter list: then nobody stands beside it.
    const players = ctx.players ?? NO_FIGHTERS;
    for (let i = 0; i < players.length; i += 1) {
      const other = players[i]!;
      if (other === this || !other.alive) continue;
      const o = other.body;
      if (Math.abs(o.pos.y - b.pos.y) > Math.max(b.height, o.height)) continue;
      if (Math.abs(o.pos.x - b.pos.x) - b.halfW - o.halfW <= SIDE_BY_SIDE_WIDTHS * 2 * b.halfW) return true;
    }
    return false;
  }

  /** Blob shadow: project down to the highest platform top under our feet. */
  private updateShadow(ctx: WorldCtx, lift = 0): number {
    const x = this.body.pos.x;
    const y = this.body.pos.y;
    let ground = -Infinity;
    const solids = ctx.stage.colliders.solids;
    for (let i = 0; i < solids.length; i += 1) {
      const s = solids[i]!;
      if (x >= s.minX && x <= s.maxX && s.maxY <= y + 0.05 && s.maxY > ground) ground = s.maxY;
    }
    const oneWays = ctx.stage.colliders.oneWays;
    for (let i = 0; i < oneWays.length; i += 1) {
      const p = oneWays[i]!;
      if (x >= p.minX && x <= p.maxX && p.y <= y + 0.05 && p.y > ground) ground = p.y;
    }
    if (ground === -Infinity) {
      this.rig.setShadow(null, 0);
      return Infinity;
    }
    const airborne = clamp((y - ground) / 6, 0, 1);
    this.rig.setShadow(ground - y - lift, airborne);
    return y - ground;
  }

  /** The share of `pose` this frame draws; `smooth` is the fighter's own smoothing (view only). */
  protected poseBlend(pose: Pose, smooth: number): number {
    return attackBlend(pose, smooth);
  }

  protected selectPose(t: number): Pose {
    return withBody(this.statePose(t), this.body.vel.x * this.facing, this.body.vel.y, this.jumpsUsed > 1);
  }

  private statePose(t: number): Pose {
    switch (this.state) {
      case 'idle':
        return poseIdle(t);
      case 'run':
        return poseRun(t, Math.abs(this.body.vel.x) / Math.max(0.0001, this.def.speed));
      case 'jump':
        return poseJump(t);
      case 'fall':
        return poseFall(t);
      case 'attack':
      case 'weaponAbility':
        return poseAttack(this.currentAttack?.poseId ?? 'finisher', this.attackPhase(), this.currentAttack ?? undefined);
      case 'hitstun':
        return poseHit(t);
      case 'launched':
        return poseTumble(t);
      case 'landing':
        return poseLanding(t);
      case 'ko':
        return poseKO(t);
      case 'respawning':
        return poseIdle(t);
    }
  }

  private fireProjectileAttack(ctx: WorldCtx, attack: AttackDef): void {
    const projectile = attack.projectile;
    if (!projectile) return;
    const spawnX = this.body.pos.x + this.facing * (this.body.halfW + projectile.radius + 0.2);
    const spawnY = this.body.pos.y + this.body.height * SHOT_HEIGHT_RATIO;
    ctx.fireProjectile(
      projectile,
      this.projectileAttackFor(attack),
      spawnX,
      spawnY,
      this.facing,
      this.faction,
      this.teamId,
      this.power * this.attackMult,
      this.slotIndex,
    );
  }

  private projectileAttackFor(attack: AttackDef): AttackDef {
    if (this.attackMult === 1) return attack;
    const out = this.projectileAttackScratch;
    out.id = attack.id;
    out.damage = attack.damage * this.attackMult;
    out.baseKb = attack.baseKb;
    out.kbGrowth = attack.kbGrowth;
    out.angleDeg = attack.angleDeg;
    out.windup = attack.windup;
    out.active = attack.active;
    out.recover = attack.recover;
    out.hitbox = attack.hitbox;
    out.sfx = attack.sfx;
    out.poseId = attack.poseId;
    out.projectile = attack.projectile;
    out.freezeTime = attack.freezeTime;
    return out;
  }

  private attackPhase(): number {
    const attack = this.currentAttack;
    if (!attack) return 0;
    return this.attackPhaseTime / Math.max(0.0001, attack.windup + attack.active + attack.recover);
  }

  private ensureTrail(ctx: WorldCtx): void {
    if (this.trail) {
      this.trail.setActive(true);
      return;
    }
    this.trail = ctx.trails.acquire(this.def.palette.glow, 0.36);
  }

  // The hammer pickup uses a custom attack. A pickup swap during an
  // existing move must never put the replacement in the old move's hand.
  private syncEquipment(): void {
    const socket = this.rig.weaponSocket;
    if (!socket) return;
    const art = this.modelOverride ?? this.weaponModel;
    const using = this.currentAttackIsWeapon && (this.modelOverride
      ? this.state === 'attack' && this.currentAttack?.id === 'powerupHammerSwing'
      : this.state === 'weaponAbility' && this.currentAttack === this.equippedWeapon?.ability);
    socket.visible = !this.emote && (!art || using);
  }

  private syncGroupToBody(): void {
    this.group.position.set(this.body.pos.x, this.body.pos.y, 0);
  }

  private readHurtbox(): Rect {
    this.hurtRect.minX = this.body.minX + HURTBOX_PAD_X;
    this.hurtRect.maxX = this.body.maxX - HURTBOX_PAD_X;
    this.hurtRect.minY = this.body.minY;
    this.hurtRect.maxY = this.body.maxY;
    const attack = this.currentAttack;
    if (attack?.duck && this.body.grounded) {
      const t = this.attackPhaseTime - attack.windup;
      const tuck = clamp(Math.min(1 + t / attack.windup, 1 - (t - attack.active) / (attack.recover * .5)), 0, 1);
      this.hurtRect.maxY -= attack.duck * this.body.height * tuck;
    }
    return this.hurtRect;
  }

  private readAttackBox(): Rect {
    const attack = this.currentAttack ?? this.def.combo[0];
    const hb = attack.hitbox;
    const centerX = this.body.pos.x + hb.x * this.facing;
    const centerY = this.body.pos.y + hb.y;
    const halfW = hb.w * 0.5;
    const halfH = hb.h * 0.5;
    this.activeRect.minX = centerX - halfW;
    this.activeRect.maxX = centerX + halfW;
    this.activeRect.minY = centerY - halfH;
    this.activeRect.maxY = centerY + halfH;
    if (attack.vertical === 'rise') {
      const arc = clamp((this.attackPhaseTime - attack.windup) / attack.active, 0, 1);
      this.activeRect.minY += .62 * arc;
      this.activeRect.maxY += .28 * arc;
      // Finish over the crown without hitting all the way behind the back.
      this.activeRect.minX -= this.facing * .35 * arc;
      this.activeRect.maxX -= this.facing * .35 * arc;
    } else if (attack.vertical === 'dive') {
      // Do not spike through the platform after landing.
      if (this.body.grounded) this.activeRect.minY = this.body.pos.y;
    }
    return this.activeRect;
  }

  private keepInsideStageHint(_ctx: WorldCtx): void {
    // Placeholder hook: entities stay decoupled from stage-specific policy in this slice.
  }
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(current + maxDelta, target);
  if (current > target) return Math.max(current - maxDelta, target);
  return current;
}

export function disposeWeaponModel(model: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  model.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const material = obj.material;
    if (Array.isArray(material)) {
      for (let i = 0; i < material.length; i += 1) materials.add(material[i]!);
    } else {
      materials.add(material);
    }
  });
  materials.forEach((material) => material.dispose());
}
