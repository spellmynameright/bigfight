import type { BossId } from '../../data/types';
import type { Boss, BossDefeatedCallback, BossDropCallback, BossRequestMinionCallback } from '../Boss';
import { BellBloom } from './BellBloom';
import { GaleCrab } from './GaleCrab';
import { GiantEagle } from './GiantEagle';
import { GiantGhost } from './GiantGhost';
import { LavaGolem } from './LavaGolem';
import { OrbitOwl } from './OrbitOwl';
import { SkeletonKing } from './SkeletonKing';

/** The fight and the camera's entrance tests must cast the same boss. */
export const BOSS_CLASSES = {
  skeletonKing: SkeletonKing,
  giantGhost: GiantGhost,
  giantEagle: GiantEagle,
  lavaGolem: LavaGolem,
  galeCrab: GaleCrab,
  bellBloom: BellBloom,
  orbitOwl: OrbitOwl,
} satisfies Record<BossId, new (drop: BossDropCallback, minion: BossRequestMinionCallback, defeated: BossDefeatedCallback) => Boss>;
