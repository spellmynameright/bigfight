import { at, brass, box, cloud, dust, flare, gradient, line, oval, paint, path, radial, repeat, ring, sky, star, turn, wash } from './ink.mjs';

export const palette = gradient('sky', ['#703d96', '#ed74a0', '#ffb091', '#ffe9b4', '#cb76a0'])
  + gradient('cloud', ['#ffd6bd', '#ffa299', '#be64a0'])
  + gradient('rose', ['#fff3bb', '#ff947d', '#f03e76', '#8f2969'], 0.3)
  + gradient('orchid', ['#ffd691', '#fb90b2', '#bf478e', '#762879'], -0.3)
  + gradient('jade', ['#ccffc4', '#4cdbb0', '#248290', '#493279'], 0.36)
  + gradient('bark', ['#864250', '#543360', '#332751'])
  + radial('dawn', ['#ffffcf', '#fffbbe/0.8', '#ffdbb0/0.45', '#ffc370/0'])
  + radial('haze', ['#ffeaba/0.78', '#ffd6b7/0.49', '#ffc2a0/0'])
  + radial('enamel', ['#fff6ca', '#ffdd98', '#e38668']);
const rose = paint('rose'), jade = paint('jade'), orchid = paint('orchid');
const outline = '#703365';

export function flower(color, clock = false, moving = false) {
  const petals = turn(clock ? 12 : 7, i =>
    path('M0 -24C-17 -40 -57 -94 -23 -127Q-15 -135 0 -147Q57 -117 26 -66Z', i % 2 ? color : rose, outline, 4)
    + path('M0 -49L-12 -100L0 -130L16 -105Z', '#ffe197')
    + path('M0 -62L0 -130L16 -105Z', '#ff9979')
    + line('M-21 -115Q-31 -97 -19 -81', '#fff3d4', 4));
  const face = ring(92, brass, outline, 6) + ring(79, '#b35955', '#fff4b2', 3)
    + ring(73, paint('enamel'), '#ffdc87', 4)
    + turn(12, i => path('M0 -70L5 -61L0 -52L-5 -61Z', i % 3 ? '#c35d52' : outline)
      + oval(0, -84, 3, 3, '#954750') + at(0, 0, 1, line('M0 -66V-62', '#b95d64', 2), 15))
    + ring(49, 'none', '#ffe9a7', 3)
    + (moving ? at(0, 0, 1, path('M0 -51L-9 -68H9Z', outline), -55)
      : at(0, 0, 1, path('M-4 4L-6 -27L0 -46L6 -27L4 4Z', outline), -55))
    + at(0, 0, 1, path('M0 18L-4 -33L0 -47L4 -33Z', outline), 29)
    + ring(11, brass, outline, 4) + ring(5, '#fffab0');
  return petals + (clock ? face : ring(57, brass, outline, 7) + ring(41, paint('opal'), outline, 4) + star(-8, -10, 21));
}
export function leaf() {
  return path('M0 0Q-82 -12 -63 -106Q13 -88 0 0Z', jade, '#443358', 4)
    + path('M-59 -100Q-42 -23 0 -4Q-1 -66 -59 -100', '#65dfac')
    + line('M-2 -2Q-36 -35 -55 -88M-39 -52L-49 -53M-30 -43L-26 -59', '#fff3b3', 4);
}
function vine(d, w) {
  return line(d, '#5a305b', w + 9) + line(d, '#339595', w) + line(d, '#a3ebb0', w * 0.36);
}
function garden() {
  return vine('M0 711C149 405 -190 235 -93 192C29 136 68 390 -70 340C-198 294 -48 130 0 0', 21)
    + at(9, 196, 1.31, leaf(), 59) + at(12, 435, 1.75, leaf(), 84)
    + at(-24, 363, 1.4, leaf(), -35) + at(-57, 181, 1.12, leaf(), -28);
}
function hills(y, s, color) {
  return at(0, y, `1 ${s}`, path('M0 0Q118 -182 249 -81Q318 -151 432 -76Q515 -148 637 -42Q720 -136 819 -37Q948 -155 1074 -42Q1153 -148 1288 -92Q1511 -219 1600 -80V470H0Z', color));
}
export function far() {
  return sky() + oval(923, 389, 610, 551, paint('dawn')) + oval(923, 389, 139, 139, '#fffacb')
    + repeat(7, i => cloud(i * 270, 359 + Math.sin(i * 2.1) * 101, 0.4 + (i % 3) * 0.36, 0.41))
    + wash(0.32, hills(526, 1.48, '#be668b')) + wash(0.55, hills(616, 0.82, '#d46e8c'))
    + repeat(8, i => at(194 * i + 82, 498 + 71 * Math.sin(i * 1.9), 0.17 + i % 3 * 0.095, garden() + flower(orchid), i % 2 ? -12 : 19, 0.27))
    + at(1116, 436, '-0.52 0.52', garden() + flower(orchid), 17, 0.53)
    + hills(754, 1.15, '#ad5587') + hills(855, 0.84, '#763b78')
    + at(445, 302, 1.63, garden() + flower(rose, true, true), -11, 0.96)
    + oval(805, 576, 905, 330, paint('haze')) + dust(101, 176, '#ffffc9')
    + flare(531, 199, 12) + flare(1128, 333, 10);
}
export function mid() {
  return at(40, 197, 1.35, garden(), -12)
    + at(120, 235, 0.76, flower(jade), 21) + at(187, 481, 0.54, flower(orchid), 18, 0.7)
    + at(1385, 325, 1.5, garden(), -5, 0.56)
    + at(1385, 325, 1.22, flower(orchid, true), 14, 0.83)
    + at(1422, 636, 0.45, flower(rose))
    + vine('M0 792C301 438 255 855 527 751S877 796 1148 790Q1418 753 1600 516', 21);
}
export function near() {
  const bed = vine('M-22 279C305 179 9 -32 172 -83C323 -124 296 114 188 66Q138 44 202 -3', 29)
    + repeat(9, i => at(46 + i * 46, 152 + i * i * 1.4, 0.97 + (i % 4) * 0.25, leaf(), i % 2 ? 67 : -23))
    + at(32, 10, 1.35, flower(orchid)) + at(250, 133, 0.69, flower(jade), 33) + at(376, 183, 0.37, flower(rose));
  return at(13, 662, 1.04, bed) + at(1597, 714, '-1.2 1.2', bed, 8)
    + vine('M1186 -34Q1342 208 1516 62Q1586 32 1657 193', 16)
    + at(1239, 39, 0.58, flower(jade), 37) + at(1519, 67, 1.2, leaf(), -101);
}

// Each bay of the arbor holds a different part of the clock movement.
function wheel(n) {
  return turn(n, () => path('M-19 -76L-13 -104H13L19 -76Z', brass, outline, 5))
    + ring(83, 'none', '#632c4f', 29) + ring(83, 'none', brass, 19)
    + turn(6, () => line('M0 -75V0', '#7e373f', 24) + line('M0 -75V0', '#ffbf55', 11))
    + ring(29, brass, outline, 5) + ring(16, paint('opal'));
}
function arbor(depth, mechanism, n) {
  return path(`M4 66H396L332 167Q252 192 200 ${depth}Q165 200 64 180Z`, paint('bark'), '#37234d', 7)
    + at(200, depth - 12, 0.47, leaf(), n * 23 + 144)
    + vine(`M41 110Q276 100 202 ${depth}Q164 ${depth + 49} 130 ${depth - 19}Q107 219 241 210Q330 188 353 112`, 15)
    + at(87, 161, 0.88, leaf(), -14 + n * 17)
    + at(293, 178, '-0.8 0.8', leaf(), 23 - n * 14)
    + at(200, 185, 1, mechanism)
    + box(0, 0, 400, 115, '#402341') + box(3, 5, 394, 95, paint('bark'))
    + repeat(6, i => at(i * 66 + 32, 90 + Math.cos(i + n) * 15, 0.54, leaf(), i % 2 ? 163 : 220))
    + line('M0 36Q101 111 200 38T400 36', brass, 13)
    + line('M0 39Q101 -18 200 39T400 39', '#ffa359', 6)
    + repeat(2, i => at(66 + i * 268, 65, 0.32, flower(i % 2 ? rose : orchid), i * 19 + n * 12))
    + at(200, 72, 0.58, wheel(9), n * 21);
}
export const ground = [
  ['fern', 400, arbor(198, at(0, -45, 0.48, flower(jade)), 0)],
  ['escapement', 400, arbor(352, at(0, 23, 1.07, wheel(12), 11), 1)],
  ['bud', 400, arbor(275, at(0, 23, 0.56, flower(orchid), 28), 2)],
  ['pendulum', 400, arbor(578, line('M0 19V285', brass, 24) + at(0, 278, 0.91, wheel(16))
    + at(0, 66, 1.37, flower(rose, true)), 3)],
  ['pinion', 400, arbor(239, at(-21, -8, 0.85, wheel(9), -13) + at(77, 55, 0.41, wheel(8)), 4)],
  ['blossom', 400, arbor(327, at(0, 48, 0.79, flower(jade), -15), 5)],
  ['winder', 400, arbor(224, at(0, -14, 0.59, wheel(10), 13), 6)],
];
export const decks = [['pergola', 1000,
  repeat(2, i => at(i * 500, 0, 1, path('M3 25Q229 175 497 25Z', jade, outline, 6)
    + line('M5 37Q228 110 495 37', '#ffdd88', 7)))
  + box(0, 0, 1000, 39, '#472552') + box(0, 12, 1000, 14, brass)
  + repeat(8, i => at(i * 125 + 62, 40, 0.25, flower(i % 2 ? rose : orchid), i * 17))
  + at(500, 60, 0.57, wheel(11))]];
export const top = box(0, 0, 300, 300, '#341e47') + repeat(4, i => repeat(4, j =>
  at(i * 75 + 37.5, j * 75 + 37.5, 1,
    box(-36, -36, 72, 72, '#52305e', 11) + turn(4, () => path('M0 0Q-26 -14 0 -31Q26 -14 0 0', '#673961'))
    + ring(9, '#925267', '#3f254b', 4))));
export const mist = 0xa96392;
