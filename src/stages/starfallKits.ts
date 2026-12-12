// Written by art/starfall/export.mjs.
import type { PaintKit } from './paintKits';

export const STARFALL_KITS = {
  kiteport: {
    mist: 8830947,
    topPeriod: 3,
    pieces: [
      { file: 'bow', from: 0, to: 0.11538461538461539 },
      { file: 'west-winch', from: 0.11538461538461539, to: 0.26153846153846155 },
      { file: 'gull', from: 0.26153846153846155, to: 0.4153846153846154 },
      { file: 'keel', from: 0.4153846153846154, to: 0.5846153846153846 },
      { file: 'carp', from: 0.5846153846153846, to: 0.7384615384615385 },
      { file: 'east-winch', from: 0.7384615384615385, to: 0.8846153846153846 },
      { file: 'stern', from: 0.8846153846153846, to: 1 }
    ],
    under: [],
    depth: 5.662,
    outline: 4.438,
    decks: [
      { file: 'sea-wing', width: 5.5 },
      { file: 'sun-wing', width: 4.6 }
    ],
    desktop: {
      file: 'platforms-hd',
      width: 3808,
      height: 1472,
      ground: { x: 32, y: 0, height: 1008, span: 3744, chunk: 3744, stride: 0, pxPerUnit: 144 },
      decks: [
        { x: 32, y: 1024, height: 216, span: 792, chunk: 792, stride: 0, pxPerUnit: 144 },
        { x: 32, y: 1256, height: 216, span: 662, chunk: 662, stride: 0, pxPerUnit: 143.91304347826087 }
      ]
    },
    phone: {
      file: 'platforms',
      width: 1728,
      height: 672,
      ground: { x: 32, y: 0, height: 448, span: 1664, chunk: 1664, stride: 0, pxPerUnit: 64 },
      decks: [
        { x: 32, y: 464, height: 96, span: 352, chunk: 352, stride: 0, pxPerUnit: 64 },
        { x: 32, y: 576, height: 96, span: 294, chunk: 294, stride: 0, pxPerUnit: 63.91304347826087 }
      ]
    }
  },
  clockgarden: {
    mist: 11101074,
    topPeriod: 3,
    pieces: [
      { file: 'fern', from: 0, to: 0.14285714285714285 },
      { file: 'escapement', from: 0.14285714285714285, to: 0.2857142857142857 },
      { file: 'bud', from: 0.2857142857142857, to: 0.42857142857142855 },
      { file: 'pendulum', from: 0.42857142857142855, to: 0.5714285714285714 },
      { file: 'pinion', from: 0.5714285714285714, to: 0.7142857142857143 },
      { file: 'blossom', from: 0.7142857142857143, to: 0.8571428571428571 },
      { file: 'winder', from: 0.8571428571428571, to: 1 }
    ],
    under: [],
    depth: 6.004,
    outline: 5.097,
    decks: [
      { file: 'pergola', width: 10 }
    ],
    desktop: {
      file: 'platforms-hd',
      width: 4096,
      height: 1240,
      ground: { x: 32, y: 0, height: 1008, span: 4032, chunk: 4032, stride: 0, pxPerUnit: 144 },
      decks: [
        { x: 32, y: 1024, height: 216, span: 1440, chunk: 1440, stride: 0, pxPerUnit: 144 }
      ]
    },
    phone: {
      file: 'platforms',
      width: 1856,
      height: 560,
      ground: { x: 32, y: 0, height: 448, span: 1792, chunk: 1792, stride: 0, pxPerUnit: 64 },
      decks: [
        { x: 32, y: 464, height: 96, span: 640, chunk: 640, stride: 0, pxPerUnit: 64 }
      ]
    }
  },
  moonspire: {
    mist: 5392021,
    topPeriod: 3,
    pieces: [
      { file: 'apogee', from: 0, to: 0.1111111111111111 },
      { file: 'west-arc', from: 0.1111111111111111, to: 0.25925925925925924 },
      { file: 'equinox', from: 0.25925925925925924, to: 0.4074074074074074 },
      { file: 'meridian', from: 0.4074074074074074, to: 0.5925925925925926 },
      { file: 'solstice', from: 0.5925925925925926, to: 0.7407407407407407 },
      { file: 'east-arc', from: 0.7407407407407407, to: 0.8888888888888888 },
      { file: 'perigee', from: 0.8888888888888888, to: 1 }
    ],
    under: [],
    depth: 5.949,
    outline: 5.382,
    decks: [
      { file: 'transit', width: 9 },
      { file: 'crown', width: 6.5 }
    ],
    desktop: {
      file: 'platforms-hd',
      width: 3952,
      height: 1472,
      ground: { x: 32, y: 0, height: 1008, span: 3888, chunk: 3888, stride: 0, pxPerUnit: 144 },
      decks: [
        { x: 32, y: 1024, height: 216, span: 1296, chunk: 1296, stride: 0, pxPerUnit: 144 },
        { x: 32, y: 1256, height: 216, span: 936, chunk: 936, stride: 0, pxPerUnit: 144 }
      ]
    },
    phone: {
      file: 'platforms',
      width: 1792,
      height: 672,
      ground: { x: 32, y: 0, height: 448, span: 1728, chunk: 1728, stride: 0, pxPerUnit: 64 },
      decks: [
        { x: 32, y: 464, height: 96, span: 576, chunk: 576, stride: 0, pxPerUnit: 64 },
        { x: 32, y: 576, height: 96, span: 416, chunk: 416, stride: 0, pxPerUnit: 64 }
      ]
    }
  }
} satisfies Record<string, PaintKit>;
