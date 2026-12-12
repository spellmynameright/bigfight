/**
 * When a player's fighter is hidden behind something, view only: decides
 * whether its silhouette should show through (`outline.ts`, `addXray`).
 *
 * A boss, or an enemy a good deal taller than the fighter, that overlaps the
 * fighter's box may be drawn in front of it: the silhouette is switched on and
 * the depth test then shows it only where that body really covers it. Stage
 * platforms are scenery the player expects to pass behind: the silhouette
 * normally shows through them only when they hide more than half of the
 * fighter. On stages with aerial fights even a thin ledge can hide a face.
 */

/** An axis-aligned box in world units (x across, y up). */
export interface CoverBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

/** An enemy at least this many times the fighter's height is big enough to hide it. */
export const COVER_HEIGHT = 1.25;
/** A fighter more than this share hidden by platforms shows through them. */
export const COVER_PLATFORM_SHARE = 0.5;

export interface Cover {
  /** A boss or big enemy overlaps the fighter. */
  readonly body: boolean;
  /** Share of the fighter's box behind stage platforms, 0 to 1. */
  readonly platform: number;
}

function overlap(a: CoverBox, b: CoverBox): number {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const h = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * What covers `fighter`. `bodies` are bosses and enemies: the box each may be
 * drawn over, whether it is a boss, and its own standing height; `platforms`
 * are the stage's drawn platform boxes (they do not overlap each other, so
 * their shares add up).
 */
export function coverOf(
  fighter: CoverBox,
  bodies: readonly { box: CoverBox; boss: boolean; height: number }[],
  platforms: readonly CoverBox[],
): Cover {
  const height = fighter.maxY - fighter.minY;
  const area = (fighter.maxX - fighter.minX) * height;
  if (!(area > 0)) return { body: false, platform: 0 };
  let body = false;
  for (const other of bodies) {
    const big = other.boss || other.height >= height * COVER_HEIGHT;
    if (big && overlap(fighter, other.box) > 0) { body = true; break; }
  }
  let hidden = 0;
  for (const platform of platforms) hidden += overlap(fighter, platform);
  return { body, platform: Math.min(1, hidden / area) };
}

/** Whether the silhouette shows at all, and whether it may show through platforms as well as bodies. */
export function coverShows(cover: Cover, showThroughLedges = false): { shown: boolean; throughPlatforms: boolean } {
  const throughPlatforms = cover.platform > (showThroughLedges ? 0 : COVER_PLATFORM_SHARE);
  return { shown: cover.body || throughPlatforms, throughPlatforms };
}
