import { at, box, brass, cloud, dust, flare, gradient, ink, line, oval, paint, path, pearl, radial, repeat, ring, sky, star, wash } from './ink.mjs';

export const palette = gradient('sky', ['#2256ae', '#59b9ee', '#acf4f5', '#fff3dd', '#80b7dc'])
  + gradient('cloud', ['#fffdf4', '#ffe8d9', '#aac9ee'])
  + gradient('silk', ['#f4fff2', '#44f8d4', '#0cb2c3', '#2877b4'], 0.35)
  + gradient('coral', ['#ffedac', '#ff9366', '#ee4672', '#ac3269'])
  + gradient('wood', ['#f29765', '#ba5256', '#77365a', '#402d54'])
  + radial('haze', ['#fff2d6/0.76', '#fff8e7/0.5', '#baf3fb/0']);
const silk = paint('silk'), coral = paint('coral'), wood = paint('wood');
const cord = '#484574';

function fish(skin, fin) {
  const scales = repeat(5, i => at(i * 20 - 48, 0, 1 - i * 0.09,
    line('M0 -27Q24 -18 4 -8Q26 1 4 12Q20 22 0 29', '#fff3b8', 4)));
  return path('M-48 -31Q-19 -89 40 -52L18 -25 M-26 24Q8 69 41 45L18 20', fin, cord, 4)
    + path('M55 1Q99 -11 148 -55Q134 -17 111 0Q143 22 152 48Q101 41 55 1Z', fin, cord, 4)
    + line('M98 -1L137 -39M102 7L137 35', '#ffe790', 4)
    + path('M-110 0C-104 -59 -27 -65 36 -28L85 0C30 31 -64 72 -110 0Z', skin, cord, 5)
    + path('M-103 6Q-59 45 60 7Q-55 76 -103 6', '#fff5c8')
    + line('M-89 -31Q-49 -61 7 -37', '#fffee2', 6) + scales
    + path('M-44 4Q-21 -12 6 28Q-18 30 -44 4Z', fin, cord, 3)
    + oval(-77, -11, 19, 20, '#fffbe0', cord, 3) + oval(-81, -10, 12, 14, ink)
    + oval(-85, -16, 5, 5, 'white') + line('M-106 6Q-97 11 -90 6', cord, 3)
    + path('M116 0C191 -15 174 48 250 16C180 71 166 2 116 8', skin)
    + path('M103 3Q149 7 175 58Q144 23 104 10', '#ffdd71');
}

// A lateen sail catches the breeze above a scalloped gondola.
function skiff() {
  return line('M-90 31L-13 -171L98 22M-16 -142L-16 45', cord, 4)
    + path('M-12 -154Q119 -88 87 -6Q38 -23 -12 4Q12 -63 -12 -154Z', silk, '#4474a1', 3)
    + path('M-16 -128Q-85 -70 -75 1L-24 -15Z', pearl, '#4474a1', 3)
    + path('M-1 -128Q91 -77 80 -26Q65 -85 -1 -128 M-2 -7Q47 -40 86 -19L83 -7Q50 -22 -2 -7', '#fff5be')
    + star(40, -62, 25) + path('M-15 -170Q23 -190 62 -164L33 -161L54 -146Q26 -157 -15 -146Z', coral)
    + path('M-113 12Q10 43 110 2Q40 104 -75 64Z', wood, cord, 4)
    + line('M-111 14Q0 48 110 4', '#ffe594', 9)
    + repeat(5, i => oval(i * 26 - 57, 46 - (i - 1) ** 2, 6, 6, '#9dfff5', cord, 3))
    + path('M-60 64L-44 94L-18 70L0 94L24 67', coral);
}
function breeze(x, y, s) {
  return at(x, y, s, line('M0 0C145 23 272 -77 232 -87C202 -94 171 14 405 -54M86 13Q159 4 199 -29M308 -22L403 -42', '#f4fffb', 3), 0, 0.54);
}
export function far() {
  return sky() + oval(976, 268, 410, 410, paint('glint')) + oval(976, 268, 71, 71, '#fffadd')
    + cloud(369, 272, 1.72, 0.67) + cloud(1094, 331, 0.9, 0.85) + cloud(860, 208, 0.33, 0.7)
    + cloud(1350, 418, 1.45) + breeze(592, 273, 0.54) + breeze(1049, 196, 0.92)
    + repeat(10, i => cloud(i * 185 - 62, 578 + 59 * Math.sin(i * 0.84), 0.94 + (i % 4) * 0.28, 0.7))
    + box(0, 605, 1600, 295, paint('cloud'))
    + repeat(7, i => cloud(i * 273, 693 + Math.sin(i) * 63, 1.2 + (i % 3) * 0.56))
    + at(462, 309, 1.05, skiff(), -7, 0.73) + at(1123, 359, 0.43, skiff(), 5, 0.64)
    + at(677, 236, 0.28, skiff(), -9, 0.6)
    + line('M1210 226Q1340 430 1616 457', '#f8f5e3', 2)
    + at(1199, 221, 0.94, fish(coral, silk), 15)
    + at(1386, 162, 0.44, fish(silk, coral), 21)
    + cloud(27, 523, 1.78) + cloud(252, 664, 1.42) + cloud(1383, 623, 1.3)
    + oval(786, 587, 914, 308, paint('haze'))
    + dust(72, 95, '#ffffff');
}

function mast() {
  return box(-14, 0, 28, 700, wood, 9) + box(-10, 4, 6, 690, '#ffc783', 3)
    + at(0, 0, 1, ring(23, brass, cord, 5)) + repeat(5, i => box(-20, 26 + i * 8, 40, 6, '#ffecae', 3))
    + path('M-2 81C83 106 119 34 205 70L171 84L199 101C130 67 82 158 -2 137Z', coral, cord, 3)
    + line('M2 128Q62 145 127 88', '#ffd689', 6) + star(57, 110, 15)
    + path('M-6 154Q138 236 101 364Q32 340 -9 380Q16 235 -6 154Z', silk, cord, 5)
    + line('M21 201Q96 273 93 333M10 352Q47 328 99 347', '#fff2b0', 7) + star(54, 282, 24);
}
export function mid() {
  return cloud(140, 734, 2.7) + cloud(1340, 802, 2.42)
    + at(193, 146, 1.19, mast(), 11, 0.72)
    + at(1504, 268, '-1.26 1.26', mast(), -9, 0.85)
    + at(313, 364, '-0.5 0.5', fish(silk, coral), -14)
    + breeze(266, 575, 0.8) + breeze(988, 531, 0.92);
}
export function near() {
  const bunting = repeat(8, i => at(44 + i * 64, 59 + i * 8 - i * i * 5, 1,
    path('M-27 0H27L11 63L-2 45L-19 64Z', [coral, silk, brass][i % 3], cord, 3)
      + line('M-22 11H23', '#fff7c6', 5), -i * 7));
  return line('M0 53Q274 101 545 -188', cord, 7) + bunting
    + cloud(63, 827, 2.25) + cloud(1690, 807, 2.19)
    + at(1402, 644, '-0.95 0.95', fish(silk, coral), -31, 0.84)
    + flare(1343, 582, 14);
}

// Rope-lashed pier, hung from two silk wings with a wind turbine at the keel.
function turbine() {
  return ring(100, ink, brass, 9) + ring(89, '#21315b', '#5599b6', 4)
    + repeat(7, i => at(0, 0, 1, path('M-11 3Q-54 -19 -24 -76L12 -81Q-13 -38 13 -1Z', silk, ink, 3)
      + line('M-15 -19Q-26 -38 -14 -66', '#c6fff1', 3), i * 360 / 7))
    + ring(26, brass, ink, 5) + ring(15, paint('opal'));
}
function pier(width, support, flag, ornament) {
  const x = width / 2;
  const strut = at(x, 0, 1, line(`M${20 - x} 89L0 ${support}L${x - 20} 89`, ink, 42)
    + line(`M${20 - x} 89L0 ${support}L${x - 20} 89`, '#9e5055', 23)
    + line(`M0 83V${support + 41}`, ink, 73)
    + line(`M0 83V${support + 41}`, '#ba5d55', 51)
    + line(`M-13 92V${support + 42}`, '#fbad6c', 9)
    + repeat(4, i => box(-43, support - 13 + i * 10, 86, 9, brass, 4)));
  return strut + at(x, 118, 1, path(`M${-x + 9} 0Q-108 35 0 17Q88 45 ${x - 9} 0L0 ${support - 96}Z`, flag, ink, 6)
    + line(`M${-x + 49} 22L0 ${support - 120}L${x - 49} 22`, '#ffe59b', 6))
    + box(0, 0, width, 126, ink) + box(4, 9, width - 8, 93, wood, 7)
    + repeat(3, i => line(`M0 ${i * 32 + 17}h${width}`, '#783653', 5))
    + repeat(8, i => at(26 + i * (width - 86) / 8, 24 + (i * 37) % 66, 1,
      path('M0 0Q31 -6 68 1L25 3Z', '#faaf76'), i % 2 ? 3 : -3))
    + box(0, 100, width, 14, brass) + repeat(2, i => at(i ? width - 24 : 24, 0, 1,
      box(-21, 0, 42, 131, ink, 4) + box(-14, 3, 28, 124, brass, 4)
      + repeat(3, j => oval(0, 29 + 34 * j, 8, 8, '#492748'))))
    + at(x, 108, 1, ornament);
}
const reel = (color, a) => at(0, 0, 1, ring(58, color, ink, 7) + ring(49, 'none', brass, 6)
  + path('M0 -39L29 0L0 40L-29 0Z', pearl, ink, 4) + path('M0 -37V37L26 0Z', brass), a);
export const ground = [
  ['bow', 300, pier(300, 178, coral, reel(silk, -35))],
  ['west-winch', 380, pier(380, 305, silk, at(0, 42, 0.79, turbine()))],
  ['gull', 400, pier(400, 217, coral, at(0, 31, 0.58, fish(silk, coral), -12))],
  ['keel', 440, pier(440, 492, silk, at(0, 103, 1.58, turbine()) + at(0, 326, 0.61, reel(coral, 0)))],
  ['carp', 400, pier(400, 265, silk, at(0, 32, '-0.59 0.59', fish(coral, silk), 9))],
  ['east-winch', 380, pier(380, 332, coral, at(0, 56, 0.9, turbine(), 25))],
  ['stern', 300, pier(300, 193, silk, reel(coral, 35))],
];
function wing(w, color) {
  return path(`M3 26H${w - 3}Q${w * 0.75} 86 ${w / 2} 94Q${w * 0.25} 86 3 26Z`, color, ink, 6)
    + box(0, 0, w, 40, ink) + box(4, 8, w - 8, 24, wood)
    + repeat(11, i => box(i * (w - 14) / 10, 0, 14, 39, brass, 3))
    + at(w / 2, 47, 0.71, reel(color, 0))
    + repeat(2, i => at(i ? w : 0, 0, i ? '-1 1' : 1, path('M63 33L160 61L121 33Z', '#fffac9')));
}
export const decks = [['sea-wing', 550, wing(550, silk)], ['sun-wing', 460, wing(460, coral)]];
export const top = box(0, 0, 300, 300, '#214364') + repeat(6, i => at(0, 50 * i, 1,
  box(0, 1, 300, 46, i % 2 ? '#376585' : '#305876') + box(0, 1, 300, 4, '#548294')
  + line('M12 28Q82 37 187 22T286 31M26 17H97M145 37H222', '#244864', 3)
  + at(50 + i * 89 % 210, 0, 1, box(0, 0, 5, 50, '#192a50') + oval(-11, 24, 5, 5, '#9a8682'))));
export const mist = 0x86bfe3;
