import { SPAWN_STAGGER, SPAWN_TELEGRAPH } from '../config';
import { events } from '../core/events';
import { ENEMIES, enemyById } from '../data/enemies';
import { MODE_TUNING } from '../data/modes';
import type { LevelDef, Vec2, WaveDef } from '../data/types';
import type { WorldCtx } from '../entities/Entity';
import type { Mob } from '../entities/Mob';
import { endlessProfile } from '../match/waves';
import type { StateIO } from '../net/snapshots';

type SpawnQueueItem = { enemyId: string; pos: Vec2 };

export class WaveSpawner {
  onAllWavesCleared: (() => void) | null = null;
  /**
   * DIRECT sim callback fired the step a wave clears (pickup vacuum etc.).
   * Sim mutations must ride this, not the `waveCleared` event — the event is
   * suppressed during rollback resim (audio/banner only).
   */
  onWaveCleared: (() => void) | null = null;
  onWaveStarted: ((wave: number) => void) | null = null;

  private readonly queue: SpawnQueueItem[] = [];
  private waveIndex = 0;
  private queueHead = 0;
  private spawnPointIndex = 0;
  private waveDelayTimer = 0;
  private staggerTimer = 0;
  private telegraphTimer = 0;
  private telegraphItem: SpawnQueueItem | null = null;
  private liveMobCount = 0;
  private quietFrames = 0;
  private splitReservations = 0;
  private generated: WaveDef | null = null;
  private generatedProfile: ReturnType<typeof endlessProfile> | null = null;
  private generatedCount = 0;
  private generatedHead = 0;
  private waveActive = false;
  private allCleared = false;

  constructor(
    private readonly level: LevelDef,
    private readonly spawnPoints: readonly Vec2[],
    private readonly spawnMob: (enemyId: string, pos: Vec2) => void,
    private readonly telegraph: (pos: Vec2) => void = () => undefined,
    private readonly endless?: (wave: number) => WaveDef,
  ) {
    this.waveDelayTimer = endless?.(1).delay ?? level.waves[0]?.delay ?? 0;
  }

  get currentWaveNumber(): number {
    return this.endless ? this.waveIndex + 1 : Math.min(this.waveIndex + 1, this.level.waves.length);
  }

  get totalWaves(): number {
    return this.endless ? 0 : this.level.waves.length;
  }

  get pendingSpawns(): number {
    return Math.max(0, this.queue.length - this.queueHead) + this.generatedCount - this.generatedHead + (this.telegraphItem ? 1 : 0);
  }

  stepMobs(mobs: readonly Mob[], ctx: WorldCtx): void {
    const previousCount = this.liveMobCount;
    let contact = false;
    let returning = false;
    this.liveMobCount = 0;
    this.splitReservations = 0;
    for (const mob of mobs) {
      if (this.endless && mob.takeWaveContact()) contact = true;
      if (!mob.alive) continue;
      this.liveMobCount += 1;
      if (this.endless) this.splitReservations += Math.max(0, (mob.enemyDef.splitsInto ?? 1) - 1);
      if (mob.isReturningToWave) returning = true;
    }

    if (!this.endless) return;

    // A fresh spawn or a KO is progress even when nobody landed a hit.
    const quiet = this.waveActive && !contact && this.liveMobCount === previousCount && this.liveMobCount > 0;
    const limit = MODE_TUNING.endless.quietFrames;
    this.quietFrames = quiet ? Math.min(limit, this.quietFrames + 1) : 0;
    const allQuiet = this.quietFrames === limit;
    if (!this.waveActive || (!allQuiet && !returning)) return;
    for (const mob of mobs) {
      if (!mob.alive) continue;
      mob.stepWaveReturn(ctx, this.telegraph, allQuiet);
      if (mob.isReturningToWave) this.quietFrames = 0;
    }
  }

  /** Rollback snapshots. */
  syncState(io: StateIO): void {
    this.waveIndex = io.i32(this.waveIndex);
    this.queueHead = io.i32(this.queueHead);
    this.spawnPointIndex = io.i32(this.spawnPointIndex);
    this.waveDelayTimer = io.f64(this.waveDelayTimer);
    this.staggerTimer = io.f64(this.staggerTimer);
    this.telegraphTimer = io.f64(this.telegraphTimer);
    this.liveMobCount = io.i32(this.liveMobCount);
    this.quietFrames = io.i32(this.quietFrames);
    this.splitReservations = io.i32(this.splitReservations);
    this.waveActive = io.bool(this.waveActive);
    this.generatedHead = io.i32(this.generatedHead);
    if (io.reading) this.setGeneratedWave(this.waveActive ? this.endless?.(this.waveIndex + 1) ?? null : null);
    this.allCleared = io.bool(this.allCleared);
    if (io.reading) {
      const count = io.i32(0);
      this.queue.length = 0;
      for (let i = 0; i < count; i += 1) {
        const idIdx = io.i32(0);
        const x = io.f64(0);
        const y = io.f64(0);
        this.queue.push({ enemyId: ENEMIES[idIdx]?.id ?? 'skeleton', pos: { x, y } });
      }
      const hasTelegraph = io.bool(false);
      if (hasTelegraph) {
        const idIdx = io.i32(0);
        const x = io.f64(0);
        const y = io.f64(0);
        this.telegraphItem = { enemyId: ENEMIES[idIdx]?.id ?? 'skeleton', pos: { x, y } };
      } else {
        this.telegraphItem = null;
      }
    } else {
      io.i32(this.queue.length);
      for (let i = 0; i < this.queue.length; i += 1) {
        const item = this.queue[i]!;
        io.i32(enemyIndexOf(item.enemyId));
        io.f64(item.pos.x);
        io.f64(item.pos.y);
      }
      io.bool(this.telegraphItem !== null);
      if (this.telegraphItem) {
        io.i32(enemyIndexOf(this.telegraphItem.enemyId));
        io.f64(this.telegraphItem.pos.x);
        io.f64(this.telegraphItem.pos.y);
      }
    }
  }

  /** Sim-relevant scalars for replay digests / net snapshots. */
  digestInto(out: number[]): void {
    out.push(
      this.waveIndex,
      this.queueHead,
      this.queue.length,
      this.spawnPointIndex,
      this.waveDelayTimer,
      this.staggerTimer,
      this.telegraphTimer,
      this.telegraphItem ? 1 : 0,
      this.liveMobCount,
      this.quietFrames,
      this.splitReservations,
      this.generatedHead,
      this.generatedCount,
      this.waveActive ? 1 : 0,
      this.allCleared ? 1 : 0,
    );
    for (const { enemyId, pos } of this.queue) out.push(enemyIndexOf(enemyId), pos.x, pos.y);
    if (this.telegraphItem) {
      const { enemyId, pos } = this.telegraphItem;
      out.push(enemyIndexOf(enemyId), pos.x, pos.y);
    }
    for (const { enemyId, count } of this.generated?.enemies ?? []) out.push(enemyIndexOf(enemyId), count);
  }

  update(dt: number): void {
    if (this.allCleared) return;

    if (this.telegraphItem) {
      this.telegraphTimer = Math.max(0, this.telegraphTimer - dt);
      if (this.telegraphTimer === 0) {
        const item = this.telegraphItem;
        this.telegraphItem = null;
        this.spawnMob(item.enemyId, item.pos);
        this.staggerTimer = this.generatedProfile?.stagger ?? SPAWN_STAGGER;
      }
      return;
    }

    if (this.queueHead < this.queue.length || this.generatedHead < this.generatedCount) {
      const enemyId = this.generated ? this.nextGeneratedEnemy() : null;
      if (enemyId) {
        // A parent reserves the slots its children will occupy on the KO step.
        const slots = enemyById(enemyId).splitsInto ?? 1;
        if (this.liveMobCount + this.splitReservations + slots > this.generatedProfile!.activeLimit) return;
      }
      if (this.staggerTimer > 0) {
        this.staggerTimer = Math.max(0, this.staggerTimer - dt);
        return;
      }
      const item = enemyId ? { enemyId, pos: this.nextSpawnPoint() } : this.queue[this.queueHead++]!;
      if (enemyId) this.generatedHead += 1;
      this.telegraphItem = item;
      this.telegraphTimer = SPAWN_TELEGRAPH;
      this.telegraph(item.pos);
      return;
    }

    if (this.waveActive) {
      if (this.liveMobCount > 0) return;
      this.onWaveCleared?.();
      events.emit('waveCleared', { wave: this.waveIndex + 1, totalWaves: this.totalWaves });
      this.waveIndex += 1;
      this.waveActive = false;
      if (this.endless) {
        this.generatedHead = 0;
        this.setGeneratedWave(null);
        this.waveDelayTimer = this.endless(this.waveIndex + 1).delay;
      } else if (this.waveIndex >= this.level.waves.length) {
        this.allCleared = true;
        this.onAllWavesCleared?.();
      } else {
        this.waveDelayTimer = this.level.waves[this.waveIndex]!.delay;
      }
      return;
    }

    if (this.waveDelayTimer > 0) {
      this.waveDelayTimer = Math.max(0, this.waveDelayTimer - dt);
      if (this.waveDelayTimer > 0) return;
    }

    this.startWave();
  }

  private startWave(): void {
    if (this.endless) {
      this.setGeneratedWave(this.endless(this.waveIndex + 1));
      this.generatedHead = 0;
      this.waveActive = true;
      this.onWaveStarted?.(this.currentWaveNumber);
      return;
    }
    const wave = this.level.waves[this.waveIndex];
    if (!wave) {
      this.allCleared = true;
      this.onAllWavesCleared?.();
      return;
    }

    this.queue.length = 0;
    this.queueHead = 0;
    this.waveActive = true;
    for (let entryIndex = 0; entryIndex < wave.enemies.length; entryIndex += 1) {
      const entry = wave.enemies[entryIndex]!;
      for (let count = 0; count < entry.count; count += 1) {
        const spawn = this.nextSpawnPoint();
        this.queue.push({ enemyId: entry.enemyId, pos: { x: spawn.x, y: spawn.y } });
      }
    }
  }

  private setGeneratedWave(wave: WaveDef | null): void {
    this.generated = wave;
    this.generatedProfile = wave ? endlessProfile(this.currentWaveNumber) : null;
    this.generatedCount = wave?.enemies.reduce((sum, entry) => sum + entry.count, 0) ?? 0;
  }

  private nextGeneratedEnemy(): string {
    let index = this.generatedHead;
    for (const entry of this.generated!.enemies) {
      if (index < entry.count) return entry.enemyId;
      index -= entry.count;
    }
    throw new Error('Invalid generated wave position');
  }

  private nextSpawnPoint(): Vec2 {
    if (this.spawnPoints.length === 0) return { x: 0, y: 1 };
    const point = this.spawnPoints[this.spawnPointIndex % this.spawnPoints.length]!;
    this.spawnPointIndex += 1;
    return point;
  }
}

function enemyIndexOf(enemyId: string): number {
  for (let i = 0; i < ENEMIES.length; i += 1) {
    if (ENEMIES[i]!.id === enemyId) return i;
  }
  return 0;
}
