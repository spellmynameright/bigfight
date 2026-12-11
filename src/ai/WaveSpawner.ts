import { SPAWN_STAGGER, SPAWN_TELEGRAPH } from '../config';
import { events } from '../core/events';
import { ENEMIES, enemyById } from '../data/enemies';
import { MODE_TUNING } from '../data/modes';
import type { LevelDef, Vec2, WaveDef } from '../data/types';
import type { WorldCtx } from '../entities/Entity';
import type { Mob } from '../entities/Mob';
import { endlessProfile, usesCompactWaveRoster, usesStarterWaveRoster, type WaveEnemy } from '../match/waves';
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
  private waveFrames = 0;
  private splitReservations = 0;
  private generated: WaveDef | null = null;
  private generatedProfile: ReturnType<typeof endlessProfile> | null = null;
  private generatedCount = 0;
  private readonly generatedRemaining: number[] = [];
  private waveActive = false;
  private allCleared = false;
  private readonly longWaveFrames: number;
  private readonly longWaveWeight: number;
  private readonly nearSpawnAfter: number;

  constructor(
    private readonly level: LevelDef & { endlessEnemies?: readonly WaveEnemy[] },
    private readonly spawnPoints: readonly Vec2[],
    private readonly spawnMob: (enemyId: string, pos: Vec2) => void,
    private readonly telegraph: (pos: Vec2) => void = () => undefined,
    private readonly endless?: (wave: number) => WaveDef,
  ) {
    this.waveDelayTimer = endless?.(1).delay ?? level.waves[0]?.delay ?? 0;
    const tuning = MODE_TUNING.endless;
    const starterRoster = usesStarterWaveRoster(level.endlessEnemies);
    this.longWaveFrames = starterRoster ? tuning.starterRoster.longWaveFrames : tuning.longWave.frames;
    this.longWaveWeight = starterRoster && level.stageId === 'cavern'
      ? tuning.starterRoster.cavernWeightScale : tuning.longWave.weightScale;
    this.nearSpawnAfter = starterRoster ? tuning.starterRoster.nearSpawnAfter
      : usesCompactWaveRoster(level.endlessEnemies) ? tuning.compactRoster.nearSpawnAfter : tuning.longWave.nearSpawnAfter;
  }

  get currentWaveNumber(): number {
    return this.endless ? this.waveIndex + 1 : Math.min(this.waveIndex + 1, this.level.waves.length);
  }

  get totalWaves(): number {
    return this.endless ? 0 : this.level.waves.length;
  }

  get pendingSpawns(): number {
    return Math.max(0, this.queue.length - this.queueHead) + this.generatedCount + (this.telegraphItem ? 1 : 0);
  }

  stepMobs(mobs: readonly Mob[], ctx: WorldCtx): void {
    const previousCount = this.liveMobCount;
    let contact = false;
    let returning = false;
    if (this.endless && this.waveActive) this.waveFrames += 1;
    this.liveMobCount = 0;
    this.splitReservations = 0;
    for (const mob of mobs) {
      if (this.endless && mob.takeWaveContact()) contact = true;
      if (!mob.alive) continue;
      this.liveMobCount += 1;
      if (this.endless) {
        this.splitReservations += Math.max(0, (mob.enemyDef.splitsInto ?? 1) - 1);
        if (this.waveFrames >= this.longWaveFrames) mob.tireFromLongWave(this.longWaveWeight);
      }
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
    this.waveFrames = io.i32(this.waveFrames);
    this.splitReservations = io.i32(this.splitReservations);
    this.waveActive = io.bool(this.waveActive);
    if (io.reading) this.setGeneratedWave(this.waveActive ? this.endless?.(this.waveIndex + 1) ?? null : null);
    this.generatedCount = 0;
    for (let i = 0; i < this.generatedRemaining.length; i++) {
      const remaining = io.i32(this.generatedRemaining[i]!);
      this.generatedRemaining[i] = remaining;
      this.generatedCount += remaining;
    }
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
      this.waveFrames,
      this.splitReservations,
      this.generatedCount,
      this.waveActive ? 1 : 0,
      this.allCleared ? 1 : 0,
    );
    for (const { enemyId, pos } of this.queue) out.push(enemyIndexOf(enemyId), pos.x, pos.y);
    if (this.telegraphItem) {
      const { enemyId, pos } = this.telegraphItem;
      out.push(enemyIndexOf(enemyId), pos.x, pos.y);
    }
    this.generated?.enemies.forEach(({ enemyId }, index) =>
      out.push(enemyIndexOf(enemyId), this.generatedRemaining[index]!));
  }

  update(dt: number, ctx?: WorldCtx): void {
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

    if (this.queueHead < this.queue.length || this.generatedCount > 0) {
      const index = this.generated ? this.nextGeneratedEntry() : -1;
      if (this.generated && index < 0) return;
      if (this.staggerTimer > 0) {
        this.staggerTimer = Math.max(0, this.staggerTimer - dt);
        return;
      }
      let item: SpawnQueueItem;
      if (this.generated) {
        const enemyId = this.generated.enemies[index]!.enemyId;
        item = { enemyId, pos: this.nextEndlessSpawn(ctx) };
        this.generatedRemaining[index] = this.generatedRemaining[index]! - 1;
        this.generatedCount -= 1;
      } else {
        item = this.queue[this.queueHead++]!;
      }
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
        this.waveFrames = 0;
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
      this.waveFrames = 0;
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
    this.generatedRemaining.length = 0;
    this.generatedCount = 0;
    for (const { count } of wave?.enemies ?? []) {
      this.generatedRemaining.push(count);
      this.generatedCount += count;
    }
  }

  private nextGeneratedEntry(): number {
    const slots = this.generatedProfile!.activeLimit - this.liveMobCount - this.splitReservations;
    return this.generated!.enemies.findIndex(({ enemyId }, index) =>
      this.generatedRemaining[index]! > 0 && (enemyById(enemyId).splitsInto ?? 1) <= slots);
  }

  private nextEndlessSpawn(ctx: WorldCtx | undefined): Vec2 {
    const scheduled = this.nextSpawnPoint();
    const tuning = MODE_TUNING.endless;
    if (!ctx || this.currentWaveNumber < tuning.tiers[1].wave || this.waveFrames < this.nearSpawnAfter
      || !tuning.walkOffLaunch.stages.includes(this.level.stageId)) return scheduled;
    const target = ctx.nearestAlivePlayer(scheduled.x, scheduled.y);
    if (!target) return scheduled;

    // On the long walk-off floors, put delayed arrivals on the same side of
    // the stage as the fight. Each still uses a normal spawn point and warning.
    const pos = target.body.pos;
    let nearest = scheduled;
    let distance = spawnDistance(scheduled, pos);
    for (const point of this.spawnPoints) {
      const gap = spawnDistance(point, pos);
      if (gap < distance) {
        distance = gap;
        nearest = point;
      }
    }
    return nearest;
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

function spawnDistance(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}
