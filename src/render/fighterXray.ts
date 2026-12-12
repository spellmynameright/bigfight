import type * as THREE from 'three';
import { ONE_WAY_DEPTH } from '../stages/platformArt';
import { coverOf, coverShows, type CoverBox } from './cover';
import { addXray, type OutlineXray } from './outline';

/**
 * View only: the silhouettes of the human players' fighters, switched on each
 * frame when a boss or a big enemy (or a platform) is over one of
 * them. The depth test then shows each only where it is really hidden.
 */

/** What the silhouettes read from a fighter, boss or enemy. */
export interface CoverSubject {
  readonly alive: boolean;
  readonly group: THREE.Object3D;
  readonly body: { readonly pos: { readonly x: number; readonly y: number }; readonly halfW: number; readonly height: number };
}

/** The stage's platforms, as its colliders hold them. */
export interface CoverStage {
  readonly solids: readonly CoverBox[];
  readonly oneWays: readonly { readonly minX: number; readonly maxX: number; readonly y: number }[];
}

/**
 * A boss or enemy is drawn wider and taller than the box it fights with
 * (arms, wings, a raised club): its box is grown by this share of its size on
 * each side before the overlap test. Too wide only costs a draw that the
 * depth test leaves empty.
 */
export const COVER_MARGIN = 0.35;

function boxOf(subject: CoverSubject, margin: number): CoverBox {
  const { pos, halfW, height } = subject.body;
  const growX = (halfW * 2 + height) * 0.5 * margin;
  const growY = height * margin;
  return { minX: pos.x - halfW - growX, maxX: pos.x + halfW + growX, minY: pos.y - growY, maxY: pos.y + height + growY };
}

/** The platforms' drawn boxes: a one-way ledge is a slab hanging under its top. */
export function platformBoxes(stage: CoverStage): CoverBox[] {
  return [
    ...stage.solids.map(({ minX, maxX, minY, maxY }) => ({ minX, maxX, minY, maxY })),
    ...stage.oneWays.map(({ minX, maxX, y }) => ({ minX, maxX, minY: y - ONE_WAY_DEPTH, maxY: y })),
  ];
}

export class FighterXrays {
  private readonly xrays = new Map<CoverSubject, OutlineXray | null>();
  private platforms: CoverBox[] = [];
  private platformsOf: CoverStage | null = null;

  /** `humans` are the fighters that get a silhouette, each with its player's colour. */
  constructor(private readonly humans: readonly { fighter: CoverSubject; color: THREE.ColorRepresentation }[]) {}

  /** Each frame, after the bodies have moved. `hide` turns every silhouette off (the fight is over). */
  update(boss: CoverSubject | null, enemies: readonly CoverSubject[], stage: CoverStage, hide = false): void {
    if (this.platformsOf !== stage) {
      this.platforms = platformBoxes(stage);
      this.platformsOf = stage;
    }
    const bodies: { box: CoverBox; boss: boolean; height: number }[] = [];
    if (!hide) {
      if (boss?.alive && boss.group.visible) bodies.push({ box: boxOf(boss, COVER_MARGIN), boss: true, height: boss.body.height });
      for (const enemy of enemies) {
        if (enemy.alive && enemy.group.visible) bodies.push({ box: boxOf(enemy, COVER_MARGIN), boss: false, height: enemy.body.height });
      }
    }
    for (const { fighter, color } of this.humans) {
      let xray = this.xrays.get(fighter);
      if (xray === undefined) {
        xray = addXray(fighter.group, color);
        this.xrays.set(fighter, xray);
      }
      if (!xray) continue;
      if (hide || !fighter.alive || !fighter.group.visible) {
        xray.setCover(false, false);
        continue;
      }
      const bounds = boxOf(fighter, 0);
      const look = coverShows(coverOf(bounds, bodies, this.platforms));
      // Thin drop-through decks can hide the face or the striking arm but
      // never half the body. Ignore a boot grazing the top or end of a deck.
      const crossed = stage.oneWays.some(deck =>
        Math.min(deck.maxX, bounds.maxX) - Math.max(deck.minX, bounds.minX) > fighter.body.halfW * 0.5 &&
        Math.min(deck.y, bounds.maxY) - Math.max(deck.y - ONE_WAY_DEPTH, bounds.minY) > ONE_WAY_DEPTH * 0.35);
      xray.setCover(look.shown || crossed, look.throughPlatforms || crossed);
    }
  }

  dispose(): void {
    for (const xray of this.xrays.values()) xray?.removeFromParent();
    this.xrays.clear();
  }
}
