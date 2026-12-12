// Offline illustration source. Run node art/starfall/export.mjs with sharp 0.34.5
// available to Node. Only the resulting WebPs and strip coordinates ship.
// Unlike the keyed paintings, these have exact alpha and share a coordinate
// system, so the individual bays join directly and need no registration.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { at, svg } from './ink.mjs';
import * as kiteport from './kiteport.mjs';
import * as clockgarden from './clockgarden.mjs';
import * as moonspire from './moonspire.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const root = new URL('../../', import.meta.url);
const options = { quality: 91, smartSubsample: true };
const gutter = 32;

function dimensions(width, unit, y, height) {
  const span = Math.round(width * unit / 100);
  return { x: gutter, y, height, span, chunk: span, stride: 0, pxPerUnit: span * 100 / width };
}

async function atlas(dir, theme, width, ground, unit, file) {
  const scale = unit / 100;
  const strip = dimensions(width, unit, 0, 7 * unit);
  const decks = theme.decks.map(([, w], i) => dimensions(w, unit, strip.height + 16 + i * (unit * 1.5 + 16), unit * 1.5));
  const w = strip.span + 2 * gutter;
  const h = decks.at(-1).y + decks.at(-1).height;
  if (w > 4096 || h > 4096) throw new Error('Atlas exceeds device limits');
  const artwork = at(gutter, 0, scale, ground) + decks.map((deck, i) =>
    at(gutter, deck.y, deck.span / theme.decks[i][1], theme.decks[i][2])).join('');
  const data = await sharp(svg(w, h, w * 2, h * 2, theme.palette, artwork)).resize(w, h).ensureAlpha().raw().toBuffer();
  const alpha = (x, y) => data[(y * w + x) * 4 + 3];
  for (const band of [strip, ...decks]) {
    const rows = Math.floor(band.pxPerUnit * (band === strip ? 1 : 0.38));
    for (let x = band.x; x < band.x + band.span; x++) {
      for (let y = band.y; y < band.y + rows; y++) {
        if (alpha(x, y) < 120) throw new Error(`${file} has a hole over the collider at ${x}, ${y}`);
      }
      if (alpha(x, band.y + band.height - 1) > 128) throw new Error(`${file} cut off at ${x}`);
    }
  }
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp(options).toFile(dir + file + '.webp');
  // Same middle 2% and inner 75% as prepare-backgrounds.py's depth_and_outline.
  const bottom = Array.from({ length: strip.span }, (_, i) => {
    let y = strip.height;
    while (y && alpha(gutter + i, y - 1) < 128) y--;
    return y / unit;
  });
  const middle = bottom.slice(Math.round(strip.span * 0.49), Math.round(strip.span * 0.51));
  const inner = bottom.slice(Math.round(strip.span / 8), Math.round(strip.span * 7 / 8));
  return {
    depth: middle.reduce((a, b) => a + b, 0) / middle.length,
    outline: Math.max(...inner) - Math.min(...inner),
    set: { file, width: w, height: h, ground: strip, decks },
  };
}

async function exportTheme(name, theme) {
  const dir = new URL(`public/backgrounds/${name}/`, root);
  await mkdir(dir, { recursive: true });
  for (const layer of ['far', 'mid', 'near']) {
    const plate = svg(1600, 900, 3072, 1728, theme.palette, theme[layer]());
    const image = sharp(plate).resize(1536, 864);
    if (layer === 'far') image.removeAlpha();
    await image.webp(options).toFile(fileURLToPath(dir) + layer + '.webp');
  }
  await sharp(svg(300, 300, 1024, 1024, theme.palette, theme.top)).resize(512).removeAlpha()
    .webp(options).toFile(fileURLToPath(dir) + 'top.webp');
  const width = theme.ground.reduce((sum, [, w]) => sum + w, 0);
  const pieces = [];
  let x = 0;
  const ground = theme.ground.map(([file, w, art]) => {
    const left = x;
    x += w;
    pieces.push({ file, from: left / width, to: x / width });
    return at(left, 0, 1, art);
  }).join('');
  const desktop = await atlas(fileURLToPath(dir), theme, width, ground, 144, 'platforms-hd');
  const phone = await atlas(fileURLToPath(dir), theme, width, ground, 64, 'platforms');
  return {
    mist: theme.mist, topPeriod: 3, pieces, under: [],
    depth: +desktop.depth.toFixed(3), outline: +desktop.outline.toFixed(3),
    decks: theme.decks.map(([file, w]) => ({ file, width: w / 100 })),
    desktop: desktop.set, phone: phone.set,
  };
}

const kits = {};
for (const [name, theme] of Object.entries({ kiteport, clockgarden, moonspire })) kits[name] = await exportTheme(name, theme);
const output = JSON.stringify(kits, null, 2)
  .replace(/"([a-zA-Z]+)":/g, '$1:').replaceAll('"', "'")
  .replace(/\{\n +((?:file|x):[^{}]+?)\n +\}/g, (_, fields) => '{ ' + fields.replace(/\n +/g, ' ') + ' }');
await writeFile(new URL('src/stages/starfallKits.ts', root),
  `// Written by art/starfall/export.mjs.\nimport type { PaintKit } from './paintKits';\n\nexport const STARFALL_KITS = ${output} satisfies Record<string, PaintKit>;\n`);
