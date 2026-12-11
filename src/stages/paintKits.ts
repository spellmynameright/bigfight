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
      { file: 'ground-left', from: 0.0, to: 0.08424 },
      { file: 'ground-0', from: 0.08424, to: 0.17671 },
      { file: 'ground-1', from: 0.17671, to: 0.27284 },
      { file: 'ground-2', from: 0.27284, to: 0.36508 },
      { file: 'ground-3', from: 0.36508, to: 0.45755 },
      { file: 'ground-4', from: 0.45755, to: 0.55023 },
      { file: 'ground-5', from: 0.55023, to: 0.6427 },
      { file: 'ground-6', from: 0.6427, to: 0.75206 },
      { file: 'ground-7', from: 0.75206, to: 0.85508 },
      { file: 'ground-right', from: 0.85508, to: 1.0 },
    ],
    decks: [
      { file: 'deck-a', width: 6 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2880, height: 1980,
      ground: { x: 32, y: 0, height: 501, span: 8448, chunk: 2816, stride: 517, pxPerUnit: 192.0 },
      decks: [{ x: 32, y: 1551, height: 427, span: 1099, chunk: 1099, stride: 0, pxPerUnit: 183.167 }],
    },
    phone: {
      file: 'platforms', width: 2528, height: 376,
      ground: { x: 32, y: 0, height: 146, span: 2464, chunk: 2464, stride: 162, pxPerUnit: 56.0 },
      decks: [{ x: 32, y: 162, height: 214, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  finale: {
    mist: 0xdec7cf, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.15552 },
      { file: 'ground-0', from: 0.15552, to: 0.27544 },
      { file: 'ground-1', from: 0.27544, to: 0.48775 },
      { file: 'ground-2', from: 0.48775, to: 0.6081 },
      { file: 'ground-3', from: 0.6081, to: 0.72759 },
      { file: 'ground-4', from: 0.72759, to: 0.89233 },
      { file: 'ground-right', from: 0.89233, to: 1.0 },
    ],
    decks: [
      { file: 'deck-key', width: 6.5 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2752, height: 1092,
      ground: { x: 32, y: 0, height: 372, span: 5376, chunk: 2688, stride: 388, pxPerUnit: 192.0 },
      decks: [{ x: 32, y: 776, height: 314, span: 1080, chunk: 1080, stride: 0, pxPerUnit: 166.154 }],
    },
    phone: {
      file: 'platforms', width: 1632, height: 300,
      ground: { x: 32, y: 0, height: 108, span: 1568, chunk: 1568, stride: 124, pxPerUnit: 56.0 },
      decks: [{ x: 32, y: 124, height: 174, span: 598, chunk: 598, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  ghostship: {
    mist: 0x78bab2, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.10786 },
      { file: 'ground-0', from: 0.10786, to: 0.1934 },
      { file: 'ground-1', from: 0.1934, to: 0.27874 },
      { file: 'ground-2', from: 0.27874, to: 0.36377 },
      { file: 'ground-3', from: 0.36377, to: 0.4671 },
      { file: 'ground-4', from: 0.4671, to: 0.56745 },
      { file: 'ground-5', from: 0.56745, to: 0.65279 },
      { file: 'ground-7', from: 0.65279, to: 0.80969 },
      { file: 'ground-8', from: 0.80969, to: 0.92063 },
      { file: 'ground-right', from: 0.92063, to: 1.0 },
    ],
    decks: [
      { file: 'deck-a', width: 6, chains: [0.09, 0.912] },
    ],
    chainWidth: 0.3,
    desktop: {
      file: 'platforms-hd', width: 3008, height: 3180,
      ground: { x: 32, y: 0, height: 979, span: 8832, chunk: 2944, stride: 995, pxPerUnit: 192.0 },
      decks: [{ x: 32, y: 2985, height: 192, span: 1152, chunk: 1152, stride: 0, pxPerUnit: 192.0 }],
      chain: { x: 1248, y: 2985, width: 58, height: 164 },
    },
    phone: {
      file: 'platforms', width: 2640, height: 396,
      ground: { x: 32, y: 0, height: 286, span: 2576, chunk: 2576, stride: 302, pxPerUnit: 56.0 },
      decks: [{ x: 32, y: 302, height: 92, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
      chain: { x: 648, y: 302, width: 28, height: 79 },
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
    decks: [
      { file: 'deck-key', width: 5.5 },
      { file: 'deck-a', width: 6 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2560, height: 1240,
      ground: { x: 32, y: 0, height: 382, span: 4992, chunk: 2496, stride: 398, pxPerUnit: 192.0 },
      decks: [{ x: 32, y: 796, height: 372, span: 878, chunk: 878, stride: 0, pxPerUnit: 159.636 }, { x: 974, y: 796, height: 444, span: 1027, chunk: 1027, stride: 0, pxPerUnit: 171.167 }],
    },
    phone: {
      file: 'platforms', width: 1520, height: 368,
      ground: { x: 32, y: 0, height: 111, span: 1456, chunk: 1456, stride: 127, pxPerUnit: 56.0 },
      decks: [{ x: 32, y: 127, height: 214, span: 506, chunk: 506, stride: 0, pxPerUnit: 92.0 }, { x: 602, y: 127, height: 239, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  ice: {
    mist: 0xcdd9e1, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.18712 },
      { file: 'ground-0', from: 0.18712, to: 0.3211 },
      { file: 'ground-1', from: 0.3211, to: 0.45427 },
      { file: 'ground-2', from: 0.45427, to: 0.58744 },
      { file: 'ground-3', from: 0.58744, to: 0.71981 },
      { file: 'ground-4', from: 0.71981, to: 0.85266 },
      { file: 'ground-right', from: 0.85266, to: 1.0 },
    ],
    decks: [
      { file: 'deck-a', width: 6 },
      { file: 'deck-key', width: 5 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2368, height: 1156,
      ground: { x: 32, y: 0, height: 404, span: 4608, chunk: 2304, stride: 420, pxPerUnit: 192.0 },
      decks: [{ x: 32, y: 840, height: 314, span: 1045, chunk: 1045, stride: 0, pxPerUnit: 174.167 }, { x: 1141, y: 840, height: 280, span: 857, chunk: 857, stride: 0, pxPerUnit: 171.4 }],
    },
    phone: {
      file: 'platforms', width: 1408, height: 300,
      ground: { x: 32, y: 0, height: 118, span: 1344, chunk: 1344, stride: 134, pxPerUnit: 56.0 },
      decks: [{ x: 32, y: 134, height: 166, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }, { x: 648, y: 134, height: 150, span: 460, chunk: 460, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  peak: {
    mist: 0xd0dadf, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.11727 },
      { file: 'ground-0', from: 0.11727, to: 0.2326 },
      { file: 'ground-1', from: 0.2326, to: 0.35362 },
      { file: 'ground-2', from: 0.35362, to: 0.59454 },
      { file: 'ground-3', from: 0.59454, to: 0.715 },
      { file: 'ground-4', from: 0.715, to: 0.8392 },
      { file: 'ground-right', from: 0.8392, to: 1.0 },
    ],
    decks: [
      { file: 'deck-a', width: 6 },
    ],
    desktop: {
      file: 'platforms-hd', width: 3904, height: 772,
      ground: { x: 32, y: 0, height: 374, span: 3840, chunk: 3840, stride: 390, pxPerUnit: 192.0 },
      decks: [{ x: 32, y: 390, height: 382, span: 1056, chunk: 1056, stride: 0, pxPerUnit: 176.0 }],
    },
    phone: {
      file: 'platforms', width: 1184, height: 328,
      ground: { x: 32, y: 0, height: 109, span: 1120, chunk: 1120, stride: 125, pxPerUnit: 56.0 },
      decks: [{ x: 32, y: 125, height: 200, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  rooftop: {
    mist: 0xc8d5e3, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.09907 },
      { file: 'ground-0', from: 0.09907, to: 0.21976 },
      { file: 'ground-1', from: 0.21976, to: 0.33754 },
      { file: 'ground-2', from: 0.33754, to: 0.51784 },
      { file: 'ground-3', from: 0.51784, to: 0.63853 },
      { file: 'ground-4', from: 0.63853, to: 0.84972 },
      { file: 'ground-right', from: 0.84972, to: 1.0 },
    ],
    decks: [
      { file: 'deck-key', width: 6 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2368, height: 1012,
      ground: { x: 32, y: 0, height: 358, span: 4608, chunk: 2304, stride: 374, pxPerUnit: 192.0 },
      decks: [{ x: 32, y: 748, height: 262, span: 1033, chunk: 1033, stride: 0, pxPerUnit: 172.167 }],
    },
    phone: {
      file: 'platforms', width: 1408, height: 260,
      ground: { x: 32, y: 0, height: 104, span: 1344, chunk: 1344, stride: 120, pxPerUnit: 56.0 },
      decks: [{ x: 32, y: 120, height: 140, span: 552, chunk: 552, stride: 0, pxPerUnit: 92.0 }],
    },
  },
  volcano: {
    mist: 0xe1a398, topPeriod: 3,
    pieces: [
      { file: 'ground-left', from: 0.0, to: 0.11668 },
      { file: 'ground-0', from: 0.11668, to: 0.21434 },
      { file: 'ground-1', from: 0.21434, to: 0.45604 },
      { file: 'ground-2', from: 0.45604, to: 0.67637 },
      { file: 'ground-3', from: 0.67637, to: 0.77439 },
      { file: 'ground-4', from: 0.77439, to: 0.91501 },
      { file: 'ground-right', from: 0.91501, to: 1.0 },
    ],
    decks: [
      { file: 'deck-a', width: 7 },
      { file: 'deck-key', width: 5 },
    ],
    desktop: {
      file: 'platforms-hd', width: 2560, height: 1360,
      ground: { x: 32, y: 0, height: 457, span: 4992, chunk: 2496, stride: 473, pxPerUnit: 192.0 },
      decks: [{ x: 32, y: 946, height: 414, span: 1101, chunk: 1101, stride: 0, pxPerUnit: 157.286 }, { x: 1197, y: 946, height: 329, span: 960, chunk: 960, stride: 0, pxPerUnit: 192.0 }],
    },
    phone: {
      file: 'platforms', width: 1520, height: 392,
      ground: { x: 32, y: 0, height: 133, span: 1456, chunk: 1456, stride: 149, pxPerUnit: 56.0 },
      decks: [{ x: 32, y: 149, height: 242, span: 644, chunk: 644, stride: 0, pxPerUnit: 92.0 }, { x: 740, y: 149, height: 158, span: 460, chunk: 460, stride: 0, pxPerUnit: 92.0 }],
    },
  },
};
