// Drawing coordinates are 1600 by 900 on the scenery, 100 to a world unit on the platforms.
export const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
export const at = (x, y, size, art, angle = 0, alpha = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${size})" opacity="${alpha}">${art}</g>`;
export const turn = (n, draw) => repeat(n, i => at(0, 0, 1, draw(i), i * 360 / n));
export const wash = (alpha, art) => `<g opacity="${alpha}">${art}</g>`;
export const path = (d, fill, stroke = 'none', width = 1) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
export const line = (d, stroke, width) => path(d, 'none', stroke, width);
export const oval = (x, y, rx, ry, fill, stroke = 'none', width = 1) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
export const ring = (r, fill, stroke, width) => oval(0, 0, r, r, fill, stroke, width);
export const box = (x, y, width, height, fill, r = 0) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${r}" fill="${fill}"/>`;
export const paint = name => `url(#${name})`;
const stops = colors => repeat(colors.length, i => {
  const [color, alpha = 1] = colors[i].split('/');
  return `<stop offset="${i / (colors.length - 1)}" stop-color="${color}" stop-opacity="${alpha}"/>`;
});
export const gradient = (name, colors, x = 0) =>
  `<linearGradient id="${name}" x2="${x}" y2="1">${stops(colors)}</linearGradient>`;
export const radial = (name, colors, cx = 0.5, cy = 0.5, r = 0.5) =>
  `<radialGradient id="${name}" cx="${cx}" cy="${cy}" r="${r}">${stops(colors)}</radialGradient>`;
export const brass = paint('brass');
export const pearl = paint('pearl');
export const ink = '#2a224d';
export const defs = gradient('brass', ['#fffee0', '#ffdf79', '#ec8a45', '#ffc55c', '#a44946'], 0.25)
  + gradient('pearl', ['#ffffff', '#cdfcf8', '#84ddee', '#8a9fe3'], 0.25)
  + radial('glint', ['#ffffdb', '#fff9b4/0.45', '#ffcc70/0.1', '#ffd66e/0'])
  + radial('opal', ['#ffffff', '#7cfbe4', '#52b7df', '#5352b4', '#262953'], 0.32, 0.24, 0.78);
export const star = (x, y, size, color = '#fffacf') => at(x, y, size / 10,
  path('M0 -12Q1 -2 9 0Q1 2 0 12Q-1 2 -9 0Q-1 -2 0 -12', color));
export const flare = (x, y, size) => at(x, y, size / 10,
  ring(34, paint('glint')) + star(0, 0, 12, '#fffff4'));
export function dust(seed, count, color) {
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  return repeat(count, i => {
    const x = rand() * 1600, y = rand() * 900;
    return wash(rand() * 0.65 + 0.25, i % 17 === 0 ? star(x, y, 3 + rand() * 6, color)
      : oval(x, y, 0.8 + rand() * 1.6, 1.7, color));
  });
}
export const sky = () => box(0, 0, 1600, 900, paint('sky'));
export function cloud(x, y, s, alpha = 1) {
  return at(x, y, s,
    path('M-195 0Q-153 -6 -147 -20Q-134 -40 -108 -37C-99 -74 -71 -90 -46 -76C-23 -145 69 -120 71 -68Q97 -75 111 -40Q143 -43 158 -17L206 -5Q173 7 130 4Q84 30 56 16Q-6 38 -57 13Q-87 26 -114 8Z', paint('cloud'))
    + path('M-135 -28Q-120 -41 -108 -37Q-91 -93 -46 -76C-23 -145 69 -120 71 -68Q101 -74 111 -40Q138 -41 150 -26Q118 -42 104 -24Q87 -53 60 -46Q41 -98 -8 -87Q-43 -74 -50 -51Q-90 -62 -98 -29Q-119 -35 -135 -28', '#fffbea')
    + wash(0.28, path('M-151 -5Q-118 -17 -82 -10Q-51 -37 -16 -23Q19 -46 49 -28Q78 -33 95 -9L164 -6Q119 6 81 2Q49 21 16 4Q-33 23 -72 3Z', '#fff')), 0, alpha);
}
export function svg(w, h, width, height, palette, body) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${w} ${h}" stroke-linejoin="round" stroke-linecap="round"><defs>${defs}${palette}</defs>${body}</svg>`);
}
