// Written by scripts/prepare-backgrounds.py from art/backgrounds/<theme>/kit.json. Do not edit by hand.
import type { StageTheme } from '../data/types';

/**
 * Where one painting lies in an atlas. Its pixels run `span` long from its
 * left end; past each `chunk` of them they carry on `stride` rows lower, at x
 * again (a long ground wraps onto further rows).
 */
export interface PaintStrip {
  x: number;
  /** Atlas row of the walking edge. */
  y: number;
  height: number;
  span: number;
  chunk: number;
  stride: number;
  /** Atlas pixels per world unit at the painting's natural size. */
  pxPerUnit: number;
}

/**
 * The ground's underside, in an atlas of its own: `file`.webp beside the
 * kit's, `atlasWidth` by `atlasHeight`. Its `y` is the atlas row of its
 * first row, which lies `drop` world units under the walking edge.
 */
export interface PaintUnder extends PaintStrip {
  drop: number;
  file: string;
  atlasWidth: number;
  atlasHeight: number;
}

/** One repeat of a chain's links in the atlas. */
export interface PaintChain {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One atlas of a kit: `file`.webp in the theme's background folder. */
export interface PaintSet {
  file: string;
  width: number;
  height: number;
  ground: PaintStrip;
  under?: PaintUnder;
  decks: readonly PaintStrip[];
  chain?: PaintChain;
}

export interface PaintDeck {
  /** The painting's source, under art/backgrounds/<theme>/. */
  file: string;
  /** World width at its natural size. */
  width: number;
  /** Where chains rise from its walking edge, as shares of its length. */
  chains?: readonly number[];
}

export interface PaintKit {
  /** The backdrop's haze, which the bottom of each mass fades into. */
  mist: number;
  /** World units one repeat of the top texture covers. */
  topPeriod: number;
  /** The ground's paintings in order, each as the share of the ground it covers. */
  pieces: readonly { file: string; from: number; to: number }[];
  /** The underside's close-ups in order, each as the share of the ground it covers. */
  under: readonly { file: string; from: number; to: number }[];
  /** World units from the walking edge to the lowest point painted under the ground's middle. */
  depth: number;
  /**
   * World units between the lowest and highest points of the bottom outline
   * over the ground's middle three quarters.
   */
  outline: number;
  /** Floating deck paintings: a stage's decks take them in turn. */
  decks: readonly PaintDeck[];
  /** World width of a chain's links. */
  chainWidth?: number;
  /** The sharp set for large screens, and the smaller one phones load. */
  desktop: PaintSet;
  phone: PaintSet;
}

export const PAINT_KITS: Partial<Record<StageTheme, PaintKit>> = {
  cavern: {
    mist: 0x62bcc2, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.0844 },
      { file: 'ground-0', from: 0.0844, to: 0.17692 },
      { file: 'ground-1', from: 0.17692, to: 0.2731 },
      { file: 'ground-2', from: 0.2731, to: 0.3654 },
      { file: 'ground-3', from: 0.3654, to: 0.45791 },
      { file: 'ground-4', from: 0.45791, to: 0.55043 },
      { file: 'ground-5', from: 0.55043, to: 0.64272 },
      { file: 'ground-6', from: 0.64272, to: 0.75214 },
      { file: 'ground-7', from: 0.75214, to: 0.85522 },
      { file: 'ground-right', from: 0.85522, to: 1.0 },
    ],
    under: [
      { file: 'under-0', from: 0.00167, to: 0.22947 },
      { file: 'under-1', from: 0.15496, to: 0.38276 },
      { file: 'under-2', from: 0.30918, to: 0.53698 },
      { file: 'under-3', from: 0.46265, to: 0.69045 },
      { file: 'under-4', from: 0.61613, to: 0.84393 },
      { file: 'under-5', from: 0.77034, to: 0.99815 },
    ],
    depth: 5.81, outline: 2.536,
    decks: [
      { file: 'deck-a', width: 6 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2880, height: 1856,
      ground: { x: 32, y: 0, height: 460, span: 8448, chunk: 2816, stride: 476, pxPerUnit: 192.0 },
      under: { x: 32, y: 0, height: 832, span: 5395, chunk: 2698, stride: 848, pxPerUnit: 122.611, drop: 1.0, file: 'under-hd', atlasWidth: 2764, atlasHeight: 1696 },
      decks: [{ x: 32, y: 1428, height: 427, span: 1099, chunk: 1099, stride: 0, pxPerUnit: 183.167 }],
    },
    phone: {
      file: 'platforms', width: 2528, height: 364,
      ground: { x: 32, y: 0, height: 134, span: 2464, chunk: 2464, stride: 150, pxPerUnit: 56.0 },
      under: { x: 32, y: 0, height: 326, span: 2112, chunk: 2112, stride: 342, pxPerUnit: 48.0, drop: 1.0, file: 'under', atlasWidth: 2176, atlasHeight: 344 },
      decks: [{ x: 32, y: 150, height: 214, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  finale: {
    mist: 0x4e2c66, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.15565 },
      { file: 'ground-0', from: 0.15565, to: 0.276 },
      { file: 'ground-1', from: 0.276, to: 0.48691 },
      { file: 'ground-2', from: 0.48691, to: 0.60726 },
      { file: 'ground-3', from: 0.60726, to: 0.72718 },
      { file: 'ground-4', from: 0.72718, to: 0.8918 },
      { file: 'ground-right', from: 0.8918, to: 1.0 },
    ],
    under: [
      { file: 'under-0', from: 0.00325, to: 0.25264 },
      { file: 'under-1', from: 0.18669, to: 0.43994 },
      { file: 'under-2', from: 0.37338, to: 0.62662 },
      { file: 'under-3', from: 0.56006, to: 0.81331 },
      { file: 'under-4', from: 0.74756, to: 0.99696 },
      { file: 'under-5', from: 0.0, to: 0.25325 },
      { file: 'under-6', from: 0.1875, to: 0.44075 },
      { file: 'under-7', from: 0.375, to: 0.62439 },
      { file: 'under-8', from: 0.55925, to: 0.8125 },
      { file: 'under-9', from: 0.74513, to: 1.0 },
      { file: 'under-10', from: 0.0, to: 0.2433 },
      { file: 'under-11', from: 0.1875, to: 0.44075 },
      { file: 'under-12', from: 0.37581, to: 0.6252 },
      { file: 'under-13', from: 0.55844, to: 0.81169 },
      { file: 'under-14', from: 0.74432, to: 0.99006 },
    ],
    depth: 11.28, outline: 9.949,
    decks: [
      { file: 'deck-key', width: 6.5 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2752, height: 1016,
      ground: { x: 32, y: 0, height: 335, span: 5376, chunk: 2688, stride: 351, pxPerUnit: 192.0 },
      under: { x: 32, y: 0, height: 1891, span: 4480, chunk: 2240, stride: 1907, pxPerUnit: 160.0, drop: 1.0, file: 'under-hd', atlasWidth: 2304, atlasHeight: 3816 },
      decks: [{ x: 32, y: 702, height: 314, span: 1080, chunk: 1080, stride: 0, pxPerUnit: 166.154 }],
    },
    phone: {
      file: 'platforms', width: 1632, height: 288,
      ground: { x: 32, y: 0, height: 98, span: 1568, chunk: 1568, stride: 114, pxPerUnit: 56.0 },
      under: { x: 32, y: 0, height: 567, span: 1344, chunk: 1344, stride: 583, pxPerUnit: 48.0, drop: 1.0, file: 'under', atlasWidth: 1408, atlasHeight: 584 },
      decks: [{ x: 32, y: 114, height: 174, span: 598, chunk: 598, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  ghostship: {
    mist: 0x78bab2, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.10799 },
      { file: 'ground-0', from: 0.10799, to: 0.19356 },
      { file: 'ground-1', from: 0.19356, to: 0.27872 },
      { file: 'ground-2', from: 0.27872, to: 0.36378 },
      { file: 'ground-3', from: 0.36378, to: 0.46714 },
      { file: 'ground-4', from: 0.46714, to: 0.56752 },
      { file: 'ground-5', from: 0.56752, to: 0.65288 },
      { file: 'ground-7', from: 0.65288, to: 0.80952 },
      { file: 'ground-8', from: 0.80952, to: 0.9205 },
      { file: 'ground-right', from: 0.9205, to: 1.0 },
    ],
    under: [
      { file: 'under-0', from: 0.00234, to: 0.24215 },
      { file: 'under-1', from: 0.15102, to: 0.39454 },
      { file: 'under-2', from: 0.30439, to: 0.5442 },
      { file: 'under-3', from: 0.45541, to: 0.69522 },
      { file: 'under-4', from: 0.60722, to: 0.84702 },
      { file: 'under-5', from: 0.75805, to: 0.99785 },
    ],
    depth: 10.143, outline: 2.28,
    decks: [
      { file: 'deck-a', width: 6, chains: [0.09, 0.912] },
    ],
    chainWidth: 0.3,
    desktop: {
      file: 'platforms-hd', width: 3744, height: 1488,
      ground: { x: 32, y: 0, height: 631, span: 7360, chunk: 3680, stride: 647, pxPerUnit: 160.0 },
      under: { x: 32, y: 0, height: 831, span: 5125, chunk: 2563, stride: 847, pxPerUnit: 111.416, drop: 3.0, file: 'under-hd', atlasWidth: 2628, atlasHeight: 1696 },
      decks: [{ x: 32, y: 1294, height: 192, span: 1152, chunk: 1152, stride: 0, pxPerUnit: 192.0 }],
      chain: { x: 1248, y: 1294, width: 58, height: 164 },
    },
    phone: {
      file: 'platforms', width: 2640, height: 332,
      ground: { x: 32, y: 0, height: 221, span: 2576, chunk: 2576, stride: 237, pxPerUnit: 56.0 },
      under: { x: 32, y: 0, height: 358, span: 2208, chunk: 2208, stride: 374, pxPerUnit: 48.0, drop: 3.0, file: 'under', atlasWidth: 2272, atlasHeight: 376 },
      decks: [{ x: 32, y: 237, height: 92, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
      chain: { x: 648, y: 237, width: 28, height: 79 },
    },
  },
  graveyard: {
    mist: 0xd6c2df, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.14157 },
      { file: 'ground-0', from: 0.14157, to: 0.28247 },
      { file: 'ground-1', from: 0.28247, to: 0.42388 },
      { file: 'ground-2', from: 0.42388, to: 0.56528 },
      { file: 'ground-3', from: 0.56528, to: 0.70618 },
      { file: 'ground-4', from: 0.70618, to: 0.84708 },
      { file: 'ground-right', from: 0.84708, to: 1.0 },
    ],
    under: [
      { file: 'under-0', from: 0.00242, to: 0.2502 },
      { file: 'under-1', from: 0.18578, to: 0.4374 },
      { file: 'under-2', from: 0.37419, to: 0.62581 },
      { file: 'under-3', from: 0.56159, to: 0.81321 },
      { file: 'under-4', from: 0.75, to: 0.99778 },
      { file: 'under-5', from: 0.00323, to: 0.25101 },
      { file: 'under-6', from: 0.18922, to: 0.437 },
      { file: 'under-7', from: 0.37581, to: 0.62359 },
      { file: 'under-8', from: 0.56321, to: 0.81099 },
      { file: 'under-9', from: 0.74758, to: 0.99919 },
      { file: 'under-10', from: 0.0, to: 0.24172 },
      { file: 'under-11', from: 0.1874, to: 0.43901 },
      { file: 'under-12', from: 0.37662, to: 0.62439 },
      { file: 'under-13', from: 0.56078, to: 0.8124 },
      { file: 'under-14', from: 0.74596, to: 0.99011 },
    ],
    depth: 10.698, outline: 7.409,
    decks: [
      { file: 'deck-key', width: 5.5 },
      { file: 'deck-a', width: 6 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2560, height: 1240,
      ground: { x: 32, y: 0, height: 382, span: 4992, chunk: 2496, stride: 398, pxPerUnit: 192.0 },
      under: { x: 32, y: 0, height: 1741, span: 4160, chunk: 2080, stride: 1757, pxPerUnit: 160.0, drop: 1.0, file: 'under-hd', atlasWidth: 2144, atlasHeight: 3516 },
      decks: [{ x: 32, y: 796, height: 372, span: 878, chunk: 878, stride: 0, pxPerUnit: 159.636 }, { x: 974, y: 796, height: 444, span: 1027, chunk: 1027, stride: 0, pxPerUnit: 171.167 }],
    },
    phone: {
      file: 'platforms', width: 1520, height: 368,
      ground: { x: 32, y: 0, height: 111, span: 1456, chunk: 1456, stride: 127, pxPerUnit: 56.0 },
      under: { x: 32, y: 0, height: 522, span: 1248, chunk: 1248, stride: 538, pxPerUnit: 48.0, drop: 1.0, file: 'under', atlasWidth: 1312, atlasHeight: 540 },
      decks: [{ x: 32, y: 127, height: 214, span: 506, chunk: 506, stride: 0, pxPerUnit: 92.0 }, { x: 602, y: 127, height: 239, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  ice: {
    mist: 0x24507e, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.18674 },
      { file: 'ground-0', from: 0.18674, to: 0.32092 },
      { file: 'ground-1', from: 0.32092, to: 0.45428 },
      { file: 'ground-2', from: 0.45428, to: 0.58732 },
      { file: 'ground-3', from: 0.58732, to: 0.71988 },
      { file: 'ground-4', from: 0.71988, to: 0.85293 },
      { file: 'ground-right', from: 0.85293, to: 1.0 },
    ],
    under: [
      { file: 'under-0', from: 0.00078, to: 0.32535 },
      { file: 'under-1', from: 0.2248, to: 0.54936 },
      { file: 'under-2', from: 0.45038, to: 0.77494 },
      { file: 'under-3', from: 0.67544, to: 1.0 },
      { file: 'under-4', from: 0.0, to: 0.32456 },
      { file: 'under-5', from: 0.2248, to: 0.54936 },
      { file: 'under-6', from: 0.45038, to: 0.77494 },
      { file: 'under-7', from: 0.67544, to: 1.0 },
    ],
    depth: 9.15, outline: 5.776,
    decks: [
      { file: 'deck-a', width: 6 },
      { file: 'deck-key', width: 5 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2368, height: 1156,
      ground: { x: 32, y: 0, height: 405, span: 4608, chunk: 2304, stride: 421, pxPerUnit: 192.0 },
      under: { x: 32, y: 0, height: 1495, span: 3839, chunk: 3839, stride: 1511, pxPerUnit: 159.96, drop: 1.0, file: 'under-hd', atlasWidth: 3904, atlasHeight: 1512 },
      decks: [{ x: 32, y: 842, height: 314, span: 1045, chunk: 1045, stride: 0, pxPerUnit: 174.167 }, { x: 1141, y: 842, height: 280, span: 857, chunk: 857, stride: 0, pxPerUnit: 171.4 }],
    },
    phone: {
      file: 'platforms', width: 1408, height: 300,
      ground: { x: 32, y: 0, height: 118, span: 1344, chunk: 1344, stride: 134, pxPerUnit: 56.0 },
      under: { x: 32, y: 0, height: 449, span: 1152, chunk: 1152, stride: 465, pxPerUnit: 48.0, drop: 1.0, file: 'under', atlasWidth: 1216, atlasHeight: 468 },
      decks: [{ x: 32, y: 134, height: 166, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }, { x: 648, y: 134, height: 150, span: 460, chunk: 460, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  peak: {
    mist: 0xd0dadf, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.11766 },
      { file: 'ground-0', from: 0.11766, to: 0.23295 },
      { file: 'ground-1', from: 0.23295, to: 0.35422 },
      { file: 'ground-2', from: 0.35422, to: 0.5948 },
      { file: 'ground-3', from: 0.5948, to: 0.71524 },
      { file: 'ground-4', from: 0.71524, to: 0.83914 },
      { file: 'ground-right', from: 0.83914, to: 1.0 },
    ],
    under: [
      { file: 'under-0', from: 0.00166, to: 0.3407 },
      { file: 'under-1', from: 0.21839, to: 0.56267 },
      { file: 'under-2', from: 0.4376, to: 0.78189 },
      { file: 'under-3', from: 0.65654, to: 1.0 },
      { file: 'under-4', from: 0.0, to: 0.34428 },
      { file: 'under-5', from: 0.21839, to: 0.56267 },
      { file: 'under-6', from: 0.4376, to: 0.78189 },
      { file: 'under-7', from: 0.65654, to: 0.99558 },
    ],
    depth: 8.532, outline: 4.219,
    decks: [
      { file: 'deck-a', width: 6 },
    ],
    desktop: {
      file: 'platforms-hd', width: 3904, height: 704,
      ground: { x: 32, y: 0, height: 304, span: 3840, chunk: 3840, stride: 320, pxPerUnit: 192.0 },
      under: { x: 32, y: 0, height: 1286, span: 3200, chunk: 3200, stride: 1302, pxPerUnit: 160.0, drop: 1.0, file: 'under-hd', atlasWidth: 3264, atlasHeight: 1304 },
      decks: [{ x: 32, y: 320, height: 382, span: 1056, chunk: 1056, stride: 0, pxPerUnit: 176.0 }],
    },
    phone: {
      file: 'platforms', width: 1184, height: 308,
      ground: { x: 32, y: 0, height: 89, span: 1120, chunk: 1120, stride: 105, pxPerUnit: 56.0 },
      under: { x: 32, y: 0, height: 386, span: 960, chunk: 960, stride: 402, pxPerUnit: 48.0, drop: 1.0, file: 'under', atlasWidth: 1024, atlasHeight: 404 },
      decks: [{ x: 32, y: 105, height: 200, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  rooftop: {
    mist: 0x4a3c86, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.09907 },
      { file: 'ground-0', from: 0.09907, to: 0.21976 },
      { file: 'ground-1', from: 0.21976, to: 0.33754 },
      { file: 'ground-2', from: 0.33754, to: 0.51784 },
      { file: 'ground-3', from: 0.51784, to: 0.63853 },
      { file: 'ground-4', from: 0.63853, to: 0.84972 },
      { file: 'ground-right', from: 0.84972, to: 1.0 },
    ],
    under: [
      { file: 'under-0', from: 0.00233, to: 0.21408 },
      { file: 'under-1', from: 0.13306, to: 0.34481 },
      { file: 'under-2', from: 0.26301, to: 0.47476 },
      { file: 'under-3', from: 0.39451, to: 0.60626 },
      { file: 'under-4', from: 0.52369, to: 0.7388 },
      { file: 'under-5', from: 0.65597, to: 0.86772 },
      { file: 'under-6', from: 0.78566, to: 0.99741 },
    ],
    depth: 8.53, outline: 2.417,
    decks: [
      { file: 'deck-key', width: 6 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2368, height: 920,
      ground: { x: 32, y: 0, height: 313, span: 4608, chunk: 2304, stride: 329, pxPerUnit: 192.0 },
      under: { x: 32, y: 0, height: 1240, span: 3840, chunk: 3840, stride: 1256, pxPerUnit: 160.0, drop: 1.0, file: 'under-hd', atlasWidth: 3904, atlasHeight: 1256 },
      decks: [{ x: 32, y: 658, height: 262, span: 1033, chunk: 1033, stride: 0, pxPerUnit: 172.167 }],
    },
    phone: {
      file: 'platforms', width: 1408, height: 248,
      ground: { x: 32, y: 0, height: 91, span: 1344, chunk: 1344, stride: 107, pxPerUnit: 56.0 },
      under: { x: 32, y: 0, height: 372, span: 1152, chunk: 1152, stride: 388, pxPerUnit: 48.0, drop: 1.0, file: 'under', atlasWidth: 1216, atlasHeight: 388 },
      decks: [{ x: 32, y: 107, height: 140, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  volcano: {
    mist: 0xe1a398, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.11692 },
      { file: 'ground-0', from: 0.11692, to: 0.21469 },
      { file: 'ground-1', from: 0.21469, to: 0.45558 },
      { file: 'ground-2', from: 0.45558, to: 0.67615 },
      { file: 'ground-3', from: 0.67615, to: 0.77415 },
      { file: 'ground-4', from: 0.77415, to: 0.91492 },
      { file: 'ground-right', from: 0.91492, to: 1.0 },
    ],
    under: [
      { file: 'under-0', from: 0.0, to: 0.26624 },
      { file: 'under-1', from: 0.18355, to: 0.44979 },
      { file: 'under-2', from: 0.36603, to: 0.63226 },
      { file: 'under-3', from: 0.55043, to: 0.81667 },
      { file: 'under-4', from: 0.73547, to: 0.99765 },
      { file: 'under-5', from: 0.0, to: 0.26624 },
      { file: 'under-6', from: 0.18355, to: 0.44979 },
      { file: 'under-7', from: 0.36688, to: 0.63312 },
      { file: 'under-8', from: 0.55043, to: 0.81667 },
      { file: 'under-9', from: 0.73376, to: 1.0 },
    ],
    depth: 8.426, outline: 5.155,
    decks: [
      { file: 'deck-a', width: 7 },
      { file: 'deck-key', width: 5 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2560, height: 1308,
      ground: { x: 32, y: 0, height: 431, span: 4992, chunk: 2496, stride: 447, pxPerUnit: 192.0 },
      under: { x: 32, y: 0, height: 1329, span: 4160, chunk: 2080, stride: 1345, pxPerUnit: 160.0, drop: 1.0, file: 'under-hd', atlasWidth: 2144, atlasHeight: 2692 },
      decks: [{ x: 32, y: 894, height: 414, span: 1101, chunk: 1101, stride: 0, pxPerUnit: 157.286 }, { x: 1197, y: 894, height: 329, span: 960, chunk: 960, stride: 0, pxPerUnit: 192.0 }],
    },
    phone: {
      file: 'platforms', width: 1520, height: 384,
      ground: { x: 32, y: 0, height: 126, span: 1456, chunk: 1456, stride: 142, pxPerUnit: 56.0 },
      under: { x: 32, y: 0, height: 399, span: 1248, chunk: 1248, stride: 415, pxPerUnit: 48.0, drop: 1.0, file: 'under', atlasWidth: 1312, atlasHeight: 416 },
      decks: [{ x: 32, y: 142, height: 242, span: 644, chunk: 644, stride: 0, pxPerUnit: 92.0 }, { x: 740, y: 142, height: 158, span: 460, chunk: 460, stride: 0, pxPerUnit: 92.0 }],
    },
  },
};
