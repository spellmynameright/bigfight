// Written by scripts/prepare-backgrounds.py from art/backgrounds/<theme>/kit.json. Do not edit by hand.
import type { StageTheme } from '../data/types';

/** One strip of a theme's platform atlas: a left end, a middle that repeats, a right end. */
export interface PaintStrip {
  /** Atlas row of the walking edge. */
  y: number;
  height: number;
  capLeft: number;
  tile: number;
  capRight: number;
  /** Atlas pixels per world unit at the strip's natural size. */
  pxPerUnit: number;
  /** The painting's colour at the strip's ends, upper and lower, for the slab's end faces. */
  edge: readonly [number, number];
}

export interface PaintKit {
  width: number;
  height: number;
  /** The backdrop's haze, which the bottom of each mass fades into. */
  mist: number;
  ground: PaintStrip;
  deck: PaintStrip;
  /** World units one repeat of the top texture covers. */
  topPeriod: number;
}

export const PAINT_KITS: Partial<Record<StageTheme, PaintKit>> = {
  cavern: {
    width: 1172, height: 640, mist: 0x62bcc2, topPeriod: 3,
    ground: { y: 0, height: 299, capLeft: 231, tile: 672, capRight: 267, pxPerUnit: 55.0, edge: [0x5b7228, 0x385268] },
    deck: { y: 315, height: 325, capLeft: 927, tile: 0, capRight: 0, pxPerUnit: 154.5, edge: [0xa1b85f, 0x687a7d] },
  },
  finale: {
    width: 1232, height: 724, mist: 0xdec7cf, topPeriod: 3,
    ground: { y: 0, height: 394, capLeft: 1230, tile: 0, capRight: 0, pxPerUnit: 43.93, edge: [0xefe1cf, 0xcfa662] },
    deck: { y: 410, height: 314, capLeft: 1080, tile: 0, capRight: 0, pxPerUnit: 166.15, edge: [0xecdcc7, 0xa783b4] },
  },
  ghostship: {
    width: 1708, height: 836, mist: 0x78bab2, topPeriod: 3,
    ground: { y: 0, height: 449, capLeft: 553, tile: 714, capRight: 440, pxPerUnit: 98.0, edge: [0x6e7066, 0x5b5f56] },
    deck: { y: 465, height: 370, capLeft: 1144, tile: 0, capRight: 0, pxPerUnit: 190.67, edge: [0x929698, 0x5e6a6b] },
  },
  graveyard: {
    width: 1068, height: 800, mist: 0xd6c2df, topPeriod: 3,
    ground: { y: 0, height: 410, capLeft: 1066, tile: 0, capRight: 0, pxPerUnit: 41.0, edge: [0xab8cc0, 0x7c6197] },
    deck: { y: 426, height: 372, capLeft: 878, tile: 0, capRight: 0, pxPerUnit: 146.33, edge: [0xaa88c2, 0x62427d] },
  },
  ice: {
    width: 1096, height: 648, mist: 0xcdd9e1, topPeriod: 3,
    ground: { y: 0, height: 350, capLeft: 1096, tile: 0, capRight: 0, pxPerUnit: 45.67, edge: [0xf2f4f7, 0xe2e3e9] },
    deck: { y: 366, height: 280, capLeft: 857, tile: 0, capRight: 0, pxPerUnit: 155.82, edge: [0xfaf9f7, 0xece9e8] },
  },
  peak: {
    width: 1008, height: 788, mist: 0xd0dadf, topPeriod: 3,
    ground: { y: 0, height: 375, capLeft: 1007, tile: 0, capRight: 0, pxPerUnit: 50.35, edge: [0xebeae9, 0xd1d3d9] },
    deck: { y: 391, height: 395, capLeft: 709, tile: 0, capRight: 0, pxPerUnit: 118.17, edge: [0xece8e4, 0xe4dfdc] },
  },
  rooftop: {
    width: 1036, height: 532, mist: 0xc8d5e3, topPeriod: 3,
    ground: { y: 0, height: 254, capLeft: 1030, tile: 0, capRight: 0, pxPerUnit: 42.92, edge: [0xefe4df, 0xb8b4cd] },
    deck: { y: 270, height: 262, capLeft: 1033, tile: 0, capRight: 0, pxPerUnit: 172.17, edge: [0xd3d6eb, 0xaeb3e9] },
  },
  volcano: {
    width: 1072, height: 696, mist: 0xe1a398, topPeriod: 3,
    ground: { y: 0, height: 330, capLeft: 1072, tile: 0, capRight: 0, pxPerUnit: 41.23, edge: [0xbbab9c, 0x484242] },
    deck: { y: 346, height: 350, capLeft: 1021, tile: 0, capRight: 0, pxPerUnit: 170.17, edge: [0xad9d88, 0x635850] },
  },
};
