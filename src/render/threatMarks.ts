/**
 * A ring around every enemy shot in flight, and, under a shot that falls,
 * the place it will burst, filling up as it comes down. Enemy shots are the
 * same colours as the stages they fly over (a pale orb on a pale sky, an
 * orange rock over lava); the ring's two-tone edge reads on any of them.
 * View only: read from the shots each frame, never written.
 */
import type * as THREE from 'three';
import type { ProjectileThreat } from '../entities/Projectile';
import { clearShotWindows, setShotWindows } from './shotWindows';
import { SHOT_RINGS_ORDER, WarningLayer, WarningList, predictLanding, type Landing, type LandingStage } from './warningMarks';

/** Bosses and wave enemies fight on team 0. */
const ENEMY_TEAM = 0;
/** A falling shot's burst shows from this long before it lands. */
const LANDING_LEAD = 1.2;
/** Shots that fall slower than this (a feather's drift) are not followed to the ground. */
const FALLING = 0.5;

export class ThreatMarks {
  private readonly layer = new WarningLayer('threat-marks', SHOT_RINGS_ORDER);
  private readonly list = new WarningList();
  private readonly landing: Landing = { x: 0, y: 0, seconds: 0, cx: 0, cy: 0 };

  constructor(scene: THREE.Object3D) {
    scene.add(this.layer.group);
  }

  draw(threats: readonly ProjectileThreat[], stage: LandingStage, dt: number, motion: boolean): void {
    this.list.reset();
    for (const shot of threats) {
      if (shot.teamId !== ENEMY_TEAM) continue;
      if (shot.gravityScale >= FALLING) {
        // The reach of a falling shot is its burst; it flies as a small rock.
        this.list.add('ring', shot.x, shot.y, 1.1, 1.1);
        const land = predictLanding(shot.x, shot.y, shot.vx, shot.vy, shot.gravityScale, 0.4, stage, LANDING_LEAD, this.landing);
        if (land) this.list.add('dome', land.x, land.y, shot.radius * 2, shot.radius, 0, 1 - land.seconds / LANDING_LEAD);
      } else {
        const size = 2 * Math.min(1.4, Math.max(0.3, shot.radius) + 0.15);
        this.list.add('ring', shot.x, shot.y, size, size);
      }
    }
    setShotWindows(this.list);
    this.layer.draw(this.list, dt, motion);
  }

  hide(): void {
    clearShotWindows();
    this.layer.hide();
  }

  dispose(): void {
    clearShotWindows();
    this.layer.dispose();
  }
}
