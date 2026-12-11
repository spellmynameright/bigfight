// Writes every baked sound cue as a WAV file, rendered by the game's own baker in a muted browser.
// Usage: node scripts/audio-bank.mjs <dev server base, e.g. http://127.0.0.1:4324/bigfight/> <directory>
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const [base, directory] = process.argv.slice(2);
assert(base && directory, 'Usage: node scripts/audio-bank.mjs <base url> <directory>');
await mkdir(directory, { recursive: true });

function wav(samples, rate) {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write('RIFF', 0); file.writeUInt32LE(file.length - 8, 4); file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write('data', 36);
  file.writeUInt32LE(file.length - 44, 40);
  samples.forEach((sample, i) => { file.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(32767 * sample))), 44 + i * 2); });
  return file;
}

const browser = await chromium.launch({ args: ['--mute-audio'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base);
  const bank = await page.evaluate(async () => {
    const { bakeEffects } = await import('/bigfight/src/audio/sfx.ts');
    const started = performance.now();
    const buffers = await bakeEffects();
    const ms = performance.now() - started;
    return { ms, clips: [...buffers].map(([id, buffer]) => ({ id, rate: buffer.sampleRate, samples: Array.from(buffer.getChannelData(0)) })) };
  });
  for (const clip of bank.clips) await writeFile(resolve(directory, `${clip.id}.wav`), wav(clip.samples, clip.rate));
  assert.deepEqual(errors, []);
  console.log(`${bank.clips.length} cues baked in ${bank.ms.toFixed(0)} ms`);
} finally {
  await browser.close();
}
