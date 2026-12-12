// Run node art/starfall/export.mjs with sharp 0.34.5. Only WebPs and the
// measured strip coordinates ship. All sheet crops are in source pixels.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { stages, props, surface } from './plates.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const source = name => fileURLToPath(new URL(name + '.png', import.meta.url));
const options = { quality: 91, smartSubsample: true };
const gutter = 32;
const clear = (width, height) => sharp({ create: { width, height, channels: 4, background: '#00000000' } });
const rect = ([left, top, width, height]) => ({ left, top, width, height });

async function scenery(name, theme, dir) {
  // Keep high-frequency detail on the decks. A little air between the camera
  // and the distant landmarks keeps the cast's ink the sharpest edge on screen.
  for (let id = theme.first; id < theme.first + 3; id++) {
    const sky = id === theme.first ? 'far' : 'sky-' + id;
    const image = sharp(source(id === theme.first ? name : sky));
    const far = image.clone().resize(1536, 864).blur(1.6).modulate({ saturation: 0.82 });
    // The observatory's deep purple masonry falls directly behind the
    // right ledge at phone aspect ratios. Let it recede into moonlit fog.
    if (name === 'moonspire') {
      const fog = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="864">
        <defs><linearGradient id="mist" x2="0" y2="1">
          <stop offset=".24" stop-color="#b8dfff" stop-opacity="0"/>
          <stop offset=".50" stop-color="#bddaff" stop-opacity=".29"/>
          <stop offset=".64" stop-color="#dddcff" stop-opacity=".42"/>
          <stop offset=".86" stop-color="#e1dfff" stop-opacity="0"/>
        </linearGradient></defs>
        <rect width="100%" height="100%" fill="url(#mist)"/>
      </svg>`);
      far.composite([{ input: fog }]);
    }
    await far.webp(options).toFile(dir + sky + '.webp');
    await image.resize(384, 216).webp(options).toFile(dir + 'card-' + id + '.webp');
  }
  for (const layer of ['mid', 'near']) {
    const items = [];
    for (const [prop, left, top, width, alpha] of theme[layer]) {
      const sprite = sharp(source('drifting')).extract(rect(props[prop])).resize(width);
      if (prop === 'cloud' && name !== 'kiteport') sprite.tint(name === 'clockgarden' ? '#ffbcc8' : '#aaa6ff');
      const { data, info } = await sprite.blur(layer === 'mid' ? 1.35 : 1.9).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * alpha);
      items.push({ input: data, raw: info, left, top });
    }
    await clear(2048, 1080).composite(items).png().toBuffer().then(pixels =>
      sharp(pixels).extract(rect([0, 0, 1536, 864])).webp(options).toFile(dir + layer + '.webp'));
  }
  await sharp(surface(theme.tiles)).webp(options).toFile(dir + 'top.webp');
  const [left, width] = theme.map;
  const picture = await sharp(source('islands')).extract(rect([left, 0, width, 724]))
    .resize(720, 720, { fit: 'contain', background: '#00000000' }).webp(options).toBuffer();
  await writeFile(new URL('../../public/menus/map/island-' + name + '.webp', import.meta.url), picture);
}

function dimensions(width, unit, y, height) {
  const span = Math.round(width * unit);
  return { x: gutter, y, height, span, chunk: span, stride: 0, pxPerUnit: span / width };
}

async function atlas(dir, name, theme, unit, file) {
  const strip = dimensions(theme.width, unit, 0, 8.5 * unit);
  let cursor = strip.height;
  const decks = theme.decks.map(([, width]) => {
    const deck = dimensions(width, unit, cursor + 16, Math.round(1.5 * unit));
    cursor = deck.y + deck.height;
    return deck;
  });
  const w = strip.span + 2 * gutter, h = cursor;
  if (w > 4096 || h > 4096) throw new Error('Atlas exceeds device limits');
  const data = Buffer.alloc(w * h * 4);
  const alpha = (x, y) => data[(y * w + x) * 4 + 3];
  for (const [index, band] of [strip, ...decks].entries()) {
    // Build long one-way bridges from two short spans, leaving headroom
    // beneath the arch. Each painting keeps its original proportions.
    const crops = index === 0 ? [theme.ground] : theme.decks[index - 1].slice(2);
    const segments = [];
    let left = 0;
    for (const [i, crop] of crops.entries()) {
      const right = Math.round(band.span * (i + 1) / crops.length);
      const input = await sharp(source(name + '-deck')).extract(rect(crop)).resize(right - left).png().toBuffer();
      segments.push({ input, left, top: 0 });
      left = right;
    }
    const { data: pixels, info } = await clear(band.span, band.height).composite(segments)
      .raw().toBuffer({ resolveWithObject: true });

    // Register the rounded end caps to the physics slab. Bleed their own
    // edge colour to the last pixel, only within the solid collision band.
    const rows = Math.ceil(band.pxPerUnit * (band === strip ? 1 : 0.38));
    for (let y = 0; y < info.height; y++) {
      const start = (w * (band.y + y) + band.x) * 4;
      const row = pixels.subarray(y * band.span * 4, (y + 1) * band.span * 4);
      row.copy(data, start);
      if (y === info.height - 1 && row.some((v, x) => x % 4 === 3 && v > 128)) throw new Error(name + ' silhouette clipped');
      if (y >= rows) continue;
      for (const [i, { left }] of segments.entries()) {
        const right = segments[i + 1]?.left ?? band.span;
        for (const d of [1, -1]) {
          const edge = d === 1 ? left : right - 1;
          let x = edge;
          while (x >= left && x < right && row[x * 4 + 3] < 247) x += d;
          if (Math.abs(edge - x) > (right - left) * 0.1) throw new Error(name + ' missing end cap');
          for (let j = edge; j !== x; j += d) row.copy(data, start + j * 4, x * 4, x * 4 + 4);
        }
      }
      for (let x = 0; x < band.span; x++) {
        if (alpha(band.x + x, band.y + y) < 128) throw new Error(name + ' hole in collision band at ' + [index, x, y]);
      }
    }
  }
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp(options).toFile(dir + file + '.webp');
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
  const dir = fileURLToPath(new URL('../../public/backgrounds/' + name + '/', import.meta.url));
  await scenery(name, theme, dir);
  const desktop = await atlas(dir, name, theme, 144, 'platforms-hd');
  const phone = await atlas(dir, name, theme, 64, 'platforms');
  const pieces = theme.names.map((file, i) => ({
    file, from: theme.bays[i] / theme.ground[2], to: theme.bays[i + 1] / theme.ground[2],
  }));
  return {
    mist: theme.mist, topPeriod: 3, pieces, under: [],
    depth: +desktop.depth.toFixed(3), outline: +desktop.outline.toFixed(3),
    decks: theme.decks.map(([file, width]) => ({ file, width })),
    desktop: desktop.set, phone: phone.set,
  };
}

const kits = {};
for (const [name, theme] of Object.entries(stages)) kits[name] = await exportTheme(name, theme);
const output = JSON.stringify(kits, null, 2)
  .replace(/"([a-zA-Z]+)":/g, '$1:').replaceAll('"', "'")
  .replace(/\{\n +((?:file|x):[^{}]+?)\n +\}/g, (_, fields) => '{ ' + fields.replace(/\n +/g, ' ') + ' }');
await writeFile(new URL('../../src/stages/starfallKits.ts', import.meta.url),
  `// Written by art/starfall/export.mjs.\nimport type { PaintKit } from './paintKits';\n\nexport const STARFALL_KITS = ${output} satisfies Record<string, PaintKit>;\n`);
