// Export only the twelve cells needed in the fights. The transparent
// inset protects the neighbour's colour when the atlas mipmaps shrink.
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');
const tiles = [];
for (const [sheet, source] of ['visitors', 'elements'].entries()) {
  for (let cell = 0; cell < 6; cell++) {
    const x = cell % 3;
    const y = Math.floor(cell / 3);
    const { data, info } = await sharp(new URL(source + '.png', import.meta.url).pathname)
      .extract({ left: x * 512, top: y * 512, width: 512, height: 512 })
      .resize(304, 304).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 12) data[i] = 0;
    }
    tiles.push({ input: data, raw: info, left: x * 320 + 8, top: (y + sheet * 2) * 320 + 8 });
  }
}
await sharp({ create: { width: 960, height: 1280, channels: 4, background: '#00000000' } })
  .composite(tiles).webp({ quality: 92, smartSubsample: true })
  .toFile(new URL('../../public/backgrounds/starfall-events.webp', import.meta.url).pathname);
