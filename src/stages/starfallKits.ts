// Written by art/starfall/export.mjs.
import type { PaintKit } from './paintKits';

export const STARFALL_KITS = {
  kiteport: {
    mist: 8830947,
    topPeriod: 3,
    pieces: [
      { file: 'bow', from: 0, to: 0.1230110159118727 },
      { file: 'west-winch', from: 0.1230110159118727, to: 0.25703794369645044 },
      { file: 'west-port', from: 0.25703794369645044, to: 0.40269277845777235 },
      { file: 'turbine', from: 0.40269277845777235, to: 0.5979192166462668 },
      { file: 'east-port', from: 0.5979192166462668, to: 0.7454100367197063 },
      { file: 'east-winch', from: 0.7454100367197063, to: 0.879436964504284 },
      { file: 'stern', from: 0.879436964504284, to: 1 }
    ],
    under: [],
    depth: 6.417,
    outline: 2.243,
    decks: [
      { file: 'sea-wing', width: 5.5 },
      { file: 'sun-wing', width: 4.6 }
    ],
    desktop: {
      file: 'platforms-hd',
      width: 3808,
      height: 1688,
      ground: { x: 32, y: 0, height: 1224, span: 3744, chunk: 3744, stride: 0, pxPerUnit: 144 },
      decks: [
        { x: 32, y: 1240, height: 216, span: 792, chunk: 792, stride: 0, pxPerUnit: 144 },
        { x: 32, y: 1472, height: 216, span: 662, chunk: 662, stride: 0, pxPerUnit: 143.91304347826087 }
      ]
    },
    phone: {
      file: 'platforms',
      width: 1728,
      height: 768,
      ground: { x: 32, y: 0, height: 544, span: 1664, chunk: 1664, stride: 0, pxPerUnit: 64 },
      decks: [
        { x: 32, y: 560, height: 96, span: 352, chunk: 352, stride: 0, pxPerUnit: 64 },
        { x: 32, y: 672, height: 96, span: 294, chunk: 294, stride: 0, pxPerUnit: 63.913043478260875 }
      ]
    }
  },
  clockgarden: {
    mist: 11827366,
    topPeriod: 3,
    pieces: [
      { file: 'arch', from: 0, to: 0.12375621890547264 },
      { file: 'wisteria', from: 0.12375621890547264, to: 0.22077114427860697 },
      { file: 'hibiscus', from: 0.22077114427860697, to: 0.3855721393034826 },
      { file: 'escapement', from: 0.3855721393034826, to: 0.6666666666666666 },
      { file: 'rose', from: 0.6666666666666666, to: 0.8078358208955224 },
      { file: 'vine', from: 0.8078358208955224, to: 0.875 },
      { file: 'east-arch', from: 0.875, to: 1 }
    ],
    under: [],
    depth: 7.394,
    outline: 3.604,
    decks: [
      { file: 'pergola', width: 10 }
    ],
    desktop: {
      file: 'platforms-hd',
      width: 4096,
      height: 1456,
      ground: { x: 32, y: 0, height: 1224, span: 4032, chunk: 4032, stride: 0, pxPerUnit: 144 },
      decks: [
        { x: 32, y: 1240, height: 216, span: 1440, chunk: 1440, stride: 0, pxPerUnit: 144 }
      ]
    },
    phone: {
      file: 'platforms',
      width: 1856,
      height: 656,
      ground: { x: 32, y: 0, height: 544, span: 1792, chunk: 1792, stride: 0, pxPerUnit: 64 },
      decks: [
        { x: 32, y: 560, height: 96, span: 640, chunk: 640, stride: 0, pxPerUnit: 64 }
      ]
    }
  },
  moonspire: {
    mist: 5852067,
    topPeriod: 3,
    pieces: [
      { file: 'apogee', from: 0, to: 0.16306361951822113 },
      { file: 'west-arc', from: 0.16306361951822113, to: 0.25818406423718343 },
      { file: 'equinox', from: 0.25818406423718343, to: 0.38604076590487957 },
      { file: 'astrolabe', from: 0.38604076590487957, to: 0.6151945645460161 },
      { file: 'solstice', from: 0.6151945645460161, to: 0.7770228536133416 },
      { file: 'east-arc', from: 0.7770228536133416, to: 0.8659666460778258 },
      { file: 'perigee', from: 0.8659666460778258, to: 1 }
    ],
    under: [],
    depth: 7.614,
    outline: 5.326,
    decks: [
      { file: 'transit', width: 9 },
      { file: 'crown', width: 6.5 }
    ],
    desktop: {
      file: 'platforms-hd',
      width: 3952,
      height: 1688,
      ground: { x: 32, y: 0, height: 1224, span: 3888, chunk: 3888, stride: 0, pxPerUnit: 144 },
      decks: [
        { x: 32, y: 1240, height: 216, span: 1296, chunk: 1296, stride: 0, pxPerUnit: 144 },
        { x: 32, y: 1472, height: 216, span: 936, chunk: 936, stride: 0, pxPerUnit: 144 }
      ]
    },
    phone: {
      file: 'platforms',
      width: 1792,
      height: 768,
      ground: { x: 32, y: 0, height: 544, span: 1728, chunk: 1728, stride: 0, pxPerUnit: 64 },
      decks: [
        { x: 32, y: 560, height: 96, span: 576, chunk: 576, stride: 0, pxPerUnit: 64 },
        { x: 32, y: 672, height: 96, span: 416, chunk: 416, stride: 0, pxPerUnit: 64 }
      ]
    }
  }
} satisfies Record<string, PaintKit>;
