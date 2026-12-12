import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GRAVITY, POWERUP_DROP_CHANCE, POWERUP_DROP_INTERVAL } from '../config';
import { events } from '../core/events';
import type { SimRng } from '../core/rng';
import { simPhase } from '../net/simPhase';
import type { StateIO } from '../net/snapshots';
import type { PowerupDef, PowerupId } from '../data/types';
import { powerupById } from '../data/powerups';
import { aabbOverlap } from '../physics/collision';
import { fxSettings, motionReduced } from '../render/fx/viewSettings';
import { makeToonMaterial } from '../render/toon';
import { ARENA_PRESENTATION, applyPresentation } from '../render/presentation';
import type { WorldCtx } from './Entity';
import type { Player } from './Player';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const SPHERE = new THREE.SphereGeometry(1, 20, 14);
const CANOPY = new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2);
const DIAL_SEGMENTS = 48;
const DIAL_TRACK = new THREE.RingGeometry(0.337, 0.476, DIAL_SEGMENTS);
const CANOPY_RIM = new THREE.TorusGeometry(1, 0.067, 5, 24);
const CRATE_SHELL = ARENA_PRESENTATION ? new RoundedBoxGeometry(1, 1, 1, 2, 0.1) : BOX;
const CRATE_HALO = ARENA_PRESENTATION ? new THREE.TorusGeometry(0.52, 0.024, 6, 32) : SPHERE;
const MAX_CRATES = 4;
const CRATE_RADIUS = 0.38;
const CRATE_COLLECT_RADIUS = 0.74;
const GROUNDED_DESPAWN = 10;

class PowerupSlot {
  readonly group = new THREE.Group();

  id: PowerupId = 'healOrb';
  active = false;
  x = 0;
  y = 0;
  vy = 0;

  private readonly materials: THREE.Material[] = [];
  private readonly crateMat: THREE.MeshToonMaterial;
  private readonly bandMat: THREE.MeshToonMaterial;
  private readonly colorMat: THREE.MeshToonMaterial;
  private readonly glowMat: THREE.MeshToonMaterial;
  private readonly shell = new THREE.Group();
  private readonly chute = new THREE.Group();
  private readonly dial: THREE.Mesh<THREE.RingGeometry, THREE.MeshToonMaterial>;
  private grounded = false;
  private groundedTimer = 0;
  private age = 0;

  constructor() {
    this.crateMat = this.makeToon(ARENA_PRESENTATION ? 0x2f425d : 0xffd36b);
    this.bandMat = this.makeToon(ARENA_PRESENTATION ? 0xdfc78d : 0xffffff);
    this.colorMat = this.makeToon(0x58ff7d);
    this.glowMat = this.makeToon(0x58ff7d);
    this.glowMat.transparent = true;
    this.glowMat.opacity = ARENA_PRESENTATION ? 0.8 : 0.34;
    this.glowMat.depthWrite = false;
    if (ARENA_PRESENTATION) {
      this.colorMat.emissiveIntensity = 0.35;
      this.glowMat.emissiveIntensity = 0.8;
    }

    const crate = new THREE.Mesh(CRATE_SHELL, this.crateMat);
    crate.scale.set(0.42, 0.42, 0.42);
    this.shell.add(crate);

    const bandA = new THREE.Mesh(BOX, this.bandMat);
    bandA.scale.set(0.46, 0.09, 0.46);
    this.shell.add(bandA);

    const bandB = new THREE.Mesh(BOX, this.bandMat);
    bandB.scale.set(0.09, 0.46, 0.46);
    this.shell.add(bandB);

    const core = new THREE.Mesh(SPHERE, this.colorMat);
    core.scale.setScalar(0.18);
    core.position.y = 0.02;
    if (ARENA_PRESENTATION) core.position.z = 0.22;
    this.shell.add(core);

    const glow = new THREE.Mesh(CRATE_HALO, this.glowMat);
    if (ARENA_PRESENTATION) {
      glow.rotation.x = Math.PI / 2;
      glow.position.y = -0.2;
    } else {
      glow.scale.setScalar(0.64);
    }
    this.chute.add(glow);

    this.chute.name = 'drop canopy';
    const dome = new THREE.Mesh(CANOPY, this.colorMat);
    dome.scale.set(0.42, 0.23, 0.32);
    dome.position.y = 0.62;
    const rim = new THREE.Mesh(CANOPY_RIM, this.crateMat);
    rim.position.copy(dome.position);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(0.42, 0.32, 0.32);
    this.chute.add(dome, rim);
    for (const side of [-1, 1]) {
      const cord = new THREE.Mesh(BOX, this.crateMat);
      cord.scale.set(0.024, 0.49, 0.024);
      cord.position.set(side * 0.29, 0.41, 0);
      cord.rotation.z = -side * 0.46;
      this.chute.add(cord);
    }

    // Each clock has its own draw range. The ring stays upright as the parcel turns.
    this.dial = new THREE.Mesh(new THREE.RingGeometry(0.369, 0.445, DIAL_SEGMENTS, 1, Math.PI / 2), this.glowMat);
    this.dial.name = 'pickup time';
    this.dial.position.set(0, 0.045, 0.12);
    const track = new THREE.Mesh(DIAL_TRACK, this.crateMat);
    track.position.z = -0.016;
    this.dial.add(track);
    this.group.add(this.shell, this.chute, this.dial);

    applyPresentation(this.group, 'pickup');
    this.group.visible = false;
  }

  spawn(def: PowerupDef, x: number, y: number): void {
    this.id = def.id;
    this.active = true;
    this.x = x;
    this.y = y;
    this.vy = -1.5;
    this.grounded = false;
    this.groundedTimer = 0;
    this.age = 0;
    this.colorMat.color.setHex(def.color, THREE.SRGBColorSpace);
    if (ARENA_PRESENTATION) this.colorMat.emissive.setHex(def.color);
    this.glowMat.color.setHex(def.color, THREE.SRGBColorSpace);
    this.glowMat.emissive.setHex(def.color);
    this.group.visible = true;
    this.syncVisual();
  }

  update(ctx: WorldCtx, dt: number, players: readonly Player[]): boolean {
    if (!this.active) return false;
    this.age += dt;
    if (!this.grounded) {
      const prevY = this.y;
      this.vy += GRAVITY * 0.22 * dt;
      if (this.vy < -4.5) this.vy = -4.5;
      this.y += this.vy * dt;
      this.checkGround(ctx, prevY);
      if (this.grounded) events.emit('crateLanded', { pos: { x: this.x, y: this.y } });
    } else {
      this.groundedTimer += dt;
      this.vy = 0;
      if (this.groundedTimer >= GROUNDED_DESPAWN) return false;
    }

    // First alive toucher in slot order wins — crate races are a feature.
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i]!;
      if (!this.touches(player)) continue;
      const def = powerupById(this.id);
      events.emit('powerup', { id: this.id, pos: { x: this.x, y: this.y } });
      if (!simPhase.resimulating) ctx.particles.burst(this.x, this.y, def.color, 34, 7);
      player.applyPowerup(def);
      return false;
    }

    if (!simPhase.resimulating) this.syncVisual();
    return true;
  }

  deactivate(): void {
    this.active = false;
    this.group.visible = false;
    this.x = 0;
    this.y = -999;
    this.vy = 0;
    this.grounded = false;
    this.groundedTimer = 0;
  }

  /** Sim-relevant scalars for replay digests / net snapshots. */
  digestInto(out: number[]): void {
    out.push(
      this.active ? 1 : 0,
      this.x,
      this.y,
      this.vy,
      this.grounded ? 1 : 0,
      this.groundedTimer,
      this.age,
    );
  }

  /** Rollback snapshots. */
  syncState(io: StateIO, powerupIds: readonly PowerupId[]): void {
    this.active = io.bool(this.active);
    const idIdx = io.i32(powerupIds.indexOf(this.id));
    if (io.reading && idIdx >= 0) this.id = powerupIds[idIdx] ?? this.id;
    this.x = io.f64(this.x);
    this.y = io.f64(this.y);
    this.vy = io.f64(this.vy);
    this.grounded = io.bool(this.grounded);
    this.groundedTimer = io.f64(this.groundedTimer);
    this.age = io.f64(this.age);
  }

  /** Post-rollback view repair. */
  reconcileView(): void {
    this.group.visible = this.active;
    if (!this.active) return;
    const def = powerupById(this.id);
    this.colorMat.color.setHex(def.color, THREE.SRGBColorSpace);
    if (ARENA_PRESENTATION) this.colorMat.emissive.setHex(def.color);
    this.glowMat.color.setHex(def.color, THREE.SRGBColorSpace);
    this.glowMat.emissive.setHex(def.color);
    this.syncVisual();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.dial.geometry.dispose();
    for (let i = 0; i < this.materials.length; i += 1) this.materials[i]!.dispose();
  }

  private checkGround(ctx: WorldCtx, prevY: number): void {
    const minX = this.x - CRATE_RADIUS;
    const maxX = this.x + CRATE_RADIUS;
    const minY = this.y - CRATE_RADIUS;
    const maxY = this.y + CRATE_RADIUS;
    const solids = ctx.stage.colliders.solids;
    for (let i = 0; i < solids.length; i += 1) {
      const s = solids[i]!;
      if (!aabbOverlap(minX, maxX, minY, maxY, s.minX, s.maxX, s.minY, s.maxY)) continue;
      if (prevY - CRATE_RADIUS >= s.maxY) {
        this.y = s.maxY + CRATE_RADIUS;
        this.grounded = true;
        return;
      }
    }
    const oneWays = ctx.stage.colliders.oneWays;
    const prevBottom = prevY - CRATE_RADIUS;
    const bottom = this.y - CRATE_RADIUS;
    for (let i = 0; i < oneWays.length; i += 1) {
      const p = oneWays[i]!;
      if (maxX <= p.minX || minX >= p.maxX) continue;
      if (prevBottom >= p.y && bottom <= p.y) {
        this.y = p.y + CRATE_RADIUS;
        this.grounded = true;
        return;
      }
    }
  }

  private touches(player: Player): boolean {
    if (!player.alive) return false;
    const dx = Math.abs(player.body.pos.x - this.x);
    const playerY = player.body.pos.y + player.body.height * 0.5;
    const dy = Math.abs(playerY - this.y);
    return dx <= player.body.halfW + CRATE_COLLECT_RADIUS && dy <= player.body.height * 0.5 + CRATE_COLLECT_RADIUS;
  }

  private syncVisual(): void {
    this.group.position.set(this.x, this.y, 0.42);
    const still = motionReduced(fxSettings());
    this.shell.rotation.y = still ? 0.35 : this.age * 3;
    this.shell.rotation.z = still || this.grounded ? 0 : Math.sin(this.age * 3) * 0.08; // det-ok: view-only
    this.chute.visible = !this.grounded;
    this.dial.visible = this.grounded;
    const left = Math.ceil(DIAL_SEGMENTS * (1 - this.groundedTimer / GROUNDED_DESPAWN));
    this.dial.geometry.setDrawRange(0, Math.max(0, left) * 6);
  }

  private makeToon(color: number): THREE.MeshToonMaterial {
    const material = makeToonMaterial(color);
    this.materials.push(material);
    return material;
  }
}

export class PowerupSpawner {
  private readonly slots: PowerupSlot[] = [];
  private dropTimer: number;
  private fixedNextSlot = 0;

  get visibleCrates(): readonly Readonly<{ x: number; y: number }>[] {
    return this.slots.filter((slot) => slot.active).map(({ x, y }) => ({ x, y }));
  }

  constructor(
    private readonly scene: THREE.Scene,
    private readonly unlockedIds: readonly PowerupId[],
    /** Sim rng (`drops` stream): drop rolls, contents, and X are sim state. */
    private readonly rng: SimRng,
    private readonly fixedIntervalFrames?: number,
  ) {
    this.dropTimer = fixedIntervalFrames ?? POWERUP_DROP_INTERVAL * 0.55;
    for (let i = 0; i < MAX_CRATES; i += 1) {
      const slot = new PowerupSlot();
      this.slots.push(slot);
      this.scene.add(slot.group);
    }
  }

  update(ctx: WorldCtx, dt: number, players: readonly Player[]): void {
    for (let i = 0; i < this.slots.length; i += 1) {
      const slot = this.slots[i]!;
      if (!slot.active) continue;
      if (slot.update(ctx, dt, players)) continue;
      slot.deactivate();
    }

    if (this.unlockedIds.length === 0) return;
    if (this.fixedIntervalFrames !== undefined) {
      this.dropTimer -= 1;
      if (this.dropTimer === 0) {
        this.dropTimer = this.fixedIntervalFrames;
        const slot = this.slots[this.fixedNextSlot]!;
        this.fixedNextSlot = (this.fixedNextSlot + 1) % this.slots.length;
        this.spawn(ctx, slot);
      }
      return;
    }
    this.dropTimer = Math.max(0, this.dropTimer - dt);
    if (this.dropTimer > 0) return;
    this.dropTimer = POWERUP_DROP_INTERVAL;
    if (this.rng.next() > POWERUP_DROP_CHANCE) return;
    this.spawn(ctx);
  }

  dispose(): void {
    for (let i = 0; i < this.slots.length; i += 1) this.slots[i]!.dispose();
    this.slots.length = 0;
  }

  digestInto(out: number[]): void {
    out.push(this.dropTimer, this.fixedNextSlot);
    for (let i = 0; i < this.slots.length; i += 1) this.slots[i]!.digestInto(out);
  }

  /** Rollback snapshots (fixed 4 slots — in place, no lists). */
  syncState(io: StateIO): void {
    this.dropTimer = io.f64(this.dropTimer);
    this.fixedNextSlot = io.i32(this.fixedNextSlot);
    for (let i = 0; i < this.slots.length; i += 1) this.slots[i]!.syncState(io, this.unlockedIds);
  }

  /** Post-rollback view repair. */
  reconcileView(): void {
    for (let i = 0; i < this.slots.length; i += 1) this.slots[i]!.reconcileView();
  }

  private spawn(ctx: WorldCtx, slot = this.slots.find((candidate) => !candidate.active)): void {
    if (!slot) return;
    const id = this.unlockedIds[this.rng.nextInt(this.unlockedIds.length)];
    if (!id) return;
    const blast = ctx.stage.blast;
    const margin = 1.5;
    const x = blast.left + margin + this.rng.next() * Math.max(1, blast.right - blast.left - margin * 2);
    const y = blast.top - 1;
    slot.spawn(powerupById(id), x, y);
  }
}
