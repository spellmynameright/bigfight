// Plays every long music track across its loop point the way the game does (Chromium's own decoder and
// AudioBufferSourceNode loop points) in an offline context, and measures the seam. Silent: nothing reaches a
// speaker. Fails when a track's loop runs past its file, the audio just past the loop end is not the audio at the
// loop start (a wrong loop length jumps the waveform, which clicks or stumbles), the level over the 3 s either side
// of the loop point (the short-term loudness window) differs by more than 1 dB, or the loop point clicks (the largest
// high-band burst within 10 ms of it is above the 99.9th percentile of the track's own).
//
//   npx tsx scripts/audio-loops.mjs [dir]   with a dir, also writes each seam's 2 s neighbourhood as a WAV
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { LOOP_IN, LOOP_SECONDS } from '../src/audio/music.ts';

const dir = process.argv[2];
const RATE = 48000;
if (dir) await mkdir(dir, { recursive: true });

function wav(samples) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((sample, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), 44 + i * 2));
  return data;
}

const browser = await chromium.launch({ args: ['--mute-audio'] });
let failed = 0;
try {
  const page = await browser.newPage();
  for (const [track, seconds] of Object.entries(LOOP_SECONDS)) {
    const file = await readFile(new URL(`../public/audio/${track}.mp3`, import.meta.url));
    const result = await page.evaluate(async ({ encoded, loopIn, seconds, rate }) => {
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer;
      const buffer = await new OfflineAudioContext(2, rate, rate).decodeAudioData(bytes);
      const ctx = new OfflineAudioContext(2, Math.round((seconds + 3) * rate), rate);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = loopIn;
      source.loopEnd = loopIn + seconds;
      source.connect(ctx.destination);
      source.start(0, loopIn);
      const rendered = await ctx.startRendering();
      // Compared below 6 kHz, where a wrong loop length shows and the encoder's own noise does not.
      const raw = Float32Array.from(buffer.getChannelData(0), (value, i) => value + buffer.getChannelData(1)[i]);
      const smooth = i => (raw[i] + raw[i + 1] + raw[i + 2] + raw[i + 3]) / 4;
      const from = Math.round(loopIn * rate);
      const to = Math.round((loopIn + seconds) * rate);
      let dot = 0;
      let start = 0;
      let end = 0;
      for (let i = 0; i < rate / 5; i++) {
        dot += smooth(from + i) * smooth(to + i);
        start += smooth(from + i) ** 2;
        end += smooth(to + i) ** 2;
      }
      const match = dot / Math.sqrt(start * end + 1e-12);
      const left = rendered.getChannelData(0);
      const right = rendered.getChannelData(1);
      const mono = Float32Array.from(left, (value, i) => (value + right[i]) / 2);
      const seam = Math.round(seconds * rate);
      const level = (from, to) => {
        let sum = 0;
        for (let i = from; i < to; i++) sum += mono[i] * mono[i];
        return 10 * Math.log10(sum / (to - from) + 1e-12);
      };
      const before = level(seam - 3 * rate, seam);
      const after = level(seam, seam + 3 * rate);
      const window = Math.round(0.002 * rate);
      const burst = new Float32Array(mono.length);
      let running = 0;
      for (let i = 2; i < mono.length; i++) {
        const high = mono[i] - 2 * mono[i - 1] + mono[i - 2];
        running += high * high;
        if (i >= window + 2) {
          const old = mono[i - window] - 2 * mono[i - window - 1] + mono[i - window - 2];
          running -= old * old;
        }
        burst[i] = running / window;
      }
      const sorted = Float32Array.from(burst).sort();
      const typical = sorted[Math.floor(sorted.length * 0.999)];
      let near = 0;
      for (let i = seam - rate / 100; i < seam + rate / 100; i++) near = Math.max(near, burst[i]);
      return {
        duration: buffer.duration, match, before, after, click: near / typical,
        neighbourhood: Array.from(mono.subarray(seam - rate, seam + rate)),
      };
    }, { encoded: file.toString('base64'), loopIn: LOOP_IN, seconds, rate: RATE });
    const step = result.after - result.before;
    const problems = [];
    if (LOOP_IN + seconds > result.duration - 0.1) problems.push(`loop ends past the file (${result.duration.toFixed(3)} s)`);
    if (!(result.match >= 0.97)) problems.push(`audio past the loop end is not the loop start (${result.match.toFixed(3)})`);
    if (Math.abs(step) > 1) problems.push(`level steps ${step.toFixed(2)} dB`);
    if (result.click >= 1) problems.push(`click ${result.click.toFixed(2)}`);
    console.log(`${track.padEnd(10)} loop ${seconds.toFixed(3)} s  file ${result.duration.toFixed(3)} s  `
      + `match ${result.match.toFixed(4)}  level ${result.before.toFixed(2)} -> ${result.after.toFixed(2)} dB  click ${result.click.toFixed(3)}  `
      + (problems.length ? `FAIL: ${problems.join(', ')}` : 'ok'));
    if (problems.length) failed++;
    if (dir) await writeFile(`${dir}/${track}-seam.wav`, wav(result.neighbourhood));
  }
} finally {
  await browser.close();
}
if (failed) {
  console.error(`${failed} track(s) failed`);
  process.exit(1);
}
