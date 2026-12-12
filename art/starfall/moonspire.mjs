import { at, brass, box, dust, flare, gradient, ink, line, oval, paint, path, pearl, radial, repeat, ring, sky, star, turn, wash } from './ink.mjs';

export const palette = gradient('sky', ['#070928', '#171843', '#3949a9', '#7477df', '#43418b', '#141335'])
  + gradient('dome', ['#afffff', '#49ddd5', '#6181d6', '#673b99'], 0.33)
  + gradient('stone', ['#8585cd', '#443995', '#27235c', '#141430'], 0.23)
  + gradient('veil', ['#5558fe/0', '#67d9ff/0.15', '#53ffeb/0.64', '#78ffe3'])
  + gradient('violet', ['#ff81cd/0', '#e66eef/0.19', '#fcadf2/0.75'])
  + radial('nebula', ['#c7d5ff', '#afcfff', '#9cbdff/0.88', '#9c9fff/0.52', '#968cff/0'])
  + radial('halo', ['#fffefe', '#9fffea/0.6', '#90cbfa/0.18', '#65b5fa/0'])
  + radial('glass', ['#fff9ff', '#7ffcfa', '#59bfe9', '#8174e6', '#34276c'], 0.33, 0.26, 0.73);
const dome = paint('dome'), stone = paint('stone');
const light = '#adefff';
export function crescent() {
  return path('M27 -35A47 47 0 1 0 40 28A42 42 0 0 1 27 -35Z', brass, ink, 3)
    + line('M-16 -32Q-40 -15 -30 11', '#fffbe2', 4) + star(27, -2, 22);
}
export function lens() {
  return ring(115, stone, light, 3) + ring(107, 'none', brass, 7)
    + turn(16, i => i % 4 ? oval(0, -94, 3, 4, light) : path('M0 -114L9 -96L0 -84L-9 -96Z', brass))
    + ring(81, paint('glass'), '#cbfefa', 5)
    + turn(4, () => path('M0 -68L18 -16L0 0L-18 -16Z', '#fff9cc')
      + path('M0 -68L18 -16L0 0Z', '#ffba72')
      + path('M-13 -12L-36 -36L-9 -21Z', '#fffedb'))
    + ring(16, pearl, '#fff5b4', 3) + oval(-46, -26, 10, 15, '#fff');
}
function tower() {
  return path('M-73 0H73L95 442H-95Z', stone, ink, 5)
    + path('M-86 385L-65 8L-42 17L-49 401Z', '#7b80c9')
    + path('M-72 0C-100 -92 -20 -96 0 -173C19 -105 101 -93 72 0Z', dome, ink, 4)
    + path('M-58 -20Q-62 -84 -3 -146Q-34 -85 -28 -21Z', '#aeffef')
    + path('M11 -126Q68 -71 60 -15L49 -18Q50 -70 11 -126', '#5c55ba')
    + line('M-63 -48Q0 -27 66 -48M0 -178V-123', '#ffd982', 5)
    + at(0, -196, 0.77, crescent(), -22)
    + oval(0, -4, 101, 19, brass, ink, 4) + oval(0, -10, 98, 12, pearl)
    + repeat(3, i => at(i * 43 - 43, 26, i === 1 ? 1.1 : 0.77,
      path('M-16 102V32Q-15 12 0 0Q15 12 16 32V102Z', ink, pearl, 4) + star(0, 42, 10, light)))
    + at(0, 217, 0.58, lens()) + line('M-83 312H83M-85 324H85', brass, 7);
}
function orbit() {
  return oval(0, 0, 230, 57, 'none', '#ffedaa', 4)
    + oval(0, 0, 249, 67, 'none', light, 1.6)
    + at(188, -33, 0.2, lens()) + star(-142, 45, 22) + flare(-219, -18, 12);
}
function ribbon(color) {
  return path('M-90 -119H1850V28C1417 221 1230 -157 805 42S290 10 -90 140Z', color)
    + wash(0.6, line('M-90 140C290 10 380 241 805 42S1417 221 1850 28', light, 4));
}
export function far() {
  return sky() + oval(790, 479, 818, 402, paint('nebula'))
    + at(-60, 296, 1, ribbon(paint('violet')), -6, 0.56)
    + at(0, 158, 1, ribbon(paint('veil')), 2, 0.7)
    + at(0, 118, 1, ribbon(paint('veil')), 2, 0.49) + dust(342, 520, '#ebffff')
    + at(492, 242, 1.07, orbit(), -23, 0.77)
    + at(492, 242, 1, ring(152, paint('halo')) + ring(105, paint('glass'), '#dbfff9', 4))
    + at(492, 242, 1.34, crescent(), -27)
    + at(492, 242, 1.11, orbit(), 12, 0.82)
    + repeat(11, i => at(145 * i + 52, 540 + Math.sin(i * 3.7) * 41, 0.36 + (i % 3) * 0.09, tower(), 0, 0.29))
    + at(1109, 292, 0.86, tower(), 0, 0.58) + at(1225, 434, 0.64, tower(), 0, 0.55)
    + at(306, 431, 0.79, tower(), 0, 0.62)
    + line('M616 233L689 174L763 272L833 261L898 194', '#ecfaff', 2)
    + [[616,233],[689,174],[763,272],[833,261],[898,194]].map(([x,y], i) => flare(x, y, 7 + i)).join('')
    + oval(784, 539, 816, 328, paint('nebula')) + dust(97, 112, '#fff8b0');
}
export function mid() {
  return at(175, 328, 0.95, tower(), 0, 0.65) + at(1461, 302, 1.04, tower(), 0, 0.7)
    + at(175, 271, 0.89, orbit(), -12, 0.7)
    + at(1452, 245, 1.03, orbit(), 19, 0.62)
    + at(990, 763, '3.5 1.68', orbit(), -8, 0.48)
    + at(544, 780, '2.7 1.37', orbit(), 9, 0.5);
}
export function near() {
  return at(116, 651, 1.18, orbit(), 32, 0.82) + at(1424, 462, 1.22, orbit(), -38, 0.79)
    + at(116, 651, 1.03, lens(), 0, 0.82) + at(1424, 462, 1.11, lens(), 0, 0.92)
    + dust(799, 54, light);
}

// The bridge hangs on tapered fluted observatories and opal star lenses.
function spire(w, depth, jewel, ribs) {
  const half = w / 2;
  return at(half, 0, 1, path(`M${-half + 10} 92H${half - 10}Q85 160 0 ${depth}Q-85 160 ${-half + 10} 92Z`, stone, ink, 6)
    + repeat(ribs, i => {
      const x = (i / (ribs - 1) - 0.5) * (w - 78);
      return path(`M${x - 11} 109H${x + 10}L${x * 0.21} ${depth - 78 - Math.abs(x) * 0.47}Z`, dome);
    })
    + path(`M-17 ${depth - 71}L0 ${depth}L17 ${depth - 71}L0 ${depth - 95}Z`, brass, ink, 5)
    + at(0, 92, 1, jewel)
    + box(-half, 0, w, 111, ink) + box(-half + 5, 7, w - 10, 87, stone, 11)
    + box(-half, 86, w, 12, brass) + box(-half, 25, w, 6, light)
    + repeat(5, i => at((i - 2) * w / 5, 53, 1,
      path('M-30 0L0 -33L30 0L0 33Z', dome, ink, 5) + star(0, 0, 18)))
    + at(0, 91, 0.49, lens()));
}
export const ground = [
  ['apogee', 300, spire(300, 256, at(0, 62, 0.96, crescent(), -22), 5)],
  ['west-arc', 400, spire(400, 424, at(0, 107, 0.81, orbit(), -18), 8)],
  ['equinox', 400, spire(400, 323, at(0, 86, 0.67, lens()), 6)],
  ['meridian', 500, spire(500, 646, at(0, 172, 1.49, lens()) + at(0, 173, 1.06, orbit(), -18)
    + at(0, 355, 0.95, crescent(), -52), 11)],
  ['solstice', 400, spire(400, 342, at(0, 97, 1.44, crescent(), 12), 7)],
  ['east-arc', 400, spire(400, 481, at(0, 130, 0.82, orbit(), 24) + star(0, 164, 39), 9)],
  ['perigee', 300, spire(300, 247, at(0, 61, 0.53, lens()), 4)],
];
function arc(w, crest) {
  return box(0, 0, w, 41, ink) + box(3, 7, w - 6, 28, dome)
    + path(`M8 40Q${w / 2} 136 ${w - 8} 40Q${w / 2} 191 8 40Z`, brass, ink, 4)
    + repeat(11, i => star(31 + i * (w - 62) / 10, 25, 11))
    + at(w / 2, 69, 1, crest);
}
export const decks = [
  ['transit', 900, arc(900, at(0, 0, 0.5, lens()))],
  ['crown', 650, arc(650, at(0, 0, 1.15, crescent(), -50))],
];
export const top = box(0, 0, 300, 300, '#111139') + repeat(3, i => repeat(3, j =>
  at(i * 100 + 50, j * 100 + 50, 1,
    box(-48, -48, 96, 96, '#242450', 9) + ring(39, '#1b1c45', '#423e7d', 3)
    + star(0, 0, 27, '#404684') + ring(6, '#648bb8'))));
export const mist = 0x524695;
