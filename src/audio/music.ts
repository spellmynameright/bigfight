import type { GameEvents } from '../core/events';
import { hold, loadAudio } from './assets';
import { Sequencer } from './sequencer';

type MusicEvent = GameEvents['music'];
type Track = Exclude<MusicEvent['mood'], 'battle' | 'off'> | NonNullable<MusicEvent['theme']>;
const STINGS = new Set<Track>(['victory', 'defeat']);
const TRANSITION = 0.26;
const TRACK_CACHE_SIZE = 4;
const FALLBACK_GAIN = 5;

export function trackFor({ mood, theme }: MusicEvent): Track | 'off' {
  return mood === 'battle' ? theme ?? 'rooftop' : mood;
}

/** Blends the end into the opening so encoder padding and dissimilar waveforms do not click. */
export function seamlessLoop(ctx: BaseAudioContext, source: AudioBuffer): AudioBuffer {
  const padding = Math.round(source.sampleRate * 0.035);
  const fade = Math.round(source.sampleRate * 0.085);
  const body = source.length - 2 * padding - fade;
  if (body <= fade) return source;
  const loop = ctx.createBuffer(source.numberOfChannels, body, source.sampleRate);
  for (let channel = 0; channel < source.numberOfChannels; channel++) {
    const input = source.getChannelData(channel);
    const output = loop.getChannelData(channel);
    for (let i = 0; i < fade; i++) {
      const headGain = (1 - Math.cos(Math.PI * i / (fade - 1))) / 2;
      output[i] = input[padding + body + i]! * (1 - headGain) + input[padding + i]! * headGain;
    }
    output.set(input.subarray(padding + fade, padding + body), fade);
  }
  return loop;
}

interface TrackVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class Music {
  private readonly filter: BiquadFilterNode;
  private readonly duckGain: GainNode;
  private readonly fallbackGain: GainNode;
  private readonly sequencer: Sequencer;
  private readonly buffers = new Map<Track, AudioBuffer>();
  private readonly loading = new Set<Track>();
  private readonly retryAt = new Map<Track, number>();
  private active: TrackVoice | null = null;
  private key: Track | 'off' = 'off';
  private requested: MusicEvent = { mood: 'off' };
  private requestedAt = 0;
  private played = false;
  private queuedResults: MusicEvent | null = null;
  private duckUntil = 0;
  private duckLevel = 1;

  constructor(private readonly ctx: AudioContext, readonly bus: GainNode) {
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'highpass';
    this.filter.frequency.value = 26;
    this.filter.Q.value = 0.55;
    this.duckGain = ctx.createGain();
    this.fallbackGain = ctx.createGain();
    this.fallbackGain.gain.value = 0;
    this.fallbackGain.connect(this.filter).connect(this.duckGain).connect(bus);
    this.sequencer = new Sequencer(ctx, this.fallbackGain);
  }

  setMood(request: MusicEvent): void {
    const key = trackFor(request);
    if (key === 'results' && this.key !== 'off' && STINGS.has(this.key)) {
      this.queuedResults = request;
      this.load('results');
      if (this.active || this.loading.has(this.key)) return;
    }
    this.queuedResults = null;
    this.selectTrack(request, key);
  }

  private selectTrack(request: MusicEvent, key: Track | 'off'): void {
    this.requested = request;
    if (this.key !== key) {
      const now = this.ctx.currentTime;
      this.key = key;
      this.requestedAt = now;
      this.played = false;
      this.fadeOut(now);
    }
    this.refresh();
  }

  refresh(): void {
    if (this.ctx.state !== 'running') return;
    if (this.key === 'off') {
      this.setFallback('off', 0);
      return;
    }
    const buffer = this.buffers.get(this.key);
    if (buffer) {
      if (!this.played) {
        this.buffers.delete(this.key);
        this.buffers.set(this.key, buffer);
        this.startTrack(this.key, buffer);
      }
      return;
    }
    this.setFallback(this.requested.mood, FALLBACK_GAIN);
    this.load(this.key);
  }

  duck(tier: 2 | 3 | 'ko'): void {
    const now = this.ctx.currentTime;
    const peak = tier === 'ko' ? 0.34 : tier === 3 ? 0.52 : 0.72;
    const end = now + (tier === 'ko' ? 0.31 : tier === 3 ? 0.18 : 0.105);
    if (now >= this.duckUntil || peak <= this.duckLevel) {
      this.duckUntil = end;
      this.duckLevel = peak;
      hold(this.duckGain.gain, now);
      this.duckGain.gain.linearRampToValueAtTime(peak, now + 0.012);
      this.duckGain.gain.setValueAtTime(peak, end);
      this.duckGain.gain.setTargetAtTime(1, end, 0.08);
    }
    if (tier === 'ko') {
      hold(this.filter.frequency, now);
      this.filter.frequency.exponentialRampToValueAtTime(340, now + 0.018);
      this.filter.frequency.setValueAtTime(340, end);
      this.filter.frequency.setTargetAtTime(26, end, 0.10);
    }
  }

  private load(key: Track): void {
    if (this.buffers.has(key) || this.loading.has(key) || this.ctx.currentTime < (this.retryAt.get(key) ?? -1)) return;
    this.loading.add(key);
    void loadAudio(this.ctx, key).then(buffer => {
      this.buffers.set(key, STINGS.has(key) ? buffer : seamlessLoop(this.ctx, buffer));
      if (this.buffers.size > TRACK_CACHE_SIZE) {
        for (const cached of this.buffers.keys()) {
          if (cached === this.key || cached === key) continue;
          this.buffers.delete(cached);
          break;
        }
      }
      if (this.key === key) this.refresh();
    }).catch(() => {
      this.retryAt.set(key, this.ctx.currentTime + 4);
      if (this.key === key && this.queuedResults) this.finishSting();
    }).finally(() => this.loading.delete(key));
  }

  private setFallback(mood: MusicEvent['mood'], level: number): void {
    const now = this.ctx.currentTime;
    this.sequencer.setMood(mood);
    hold(this.fallbackGain.gain, now);
    this.fallbackGain.gain.linearRampToValueAtTime(level, now + TRANSITION);
  }

  private startTrack(key: Track, buffer: AudioBuffer): void {
    const now = this.ctx.currentTime;
    this.played = true;
    const loop = !STINGS.has(key);
    const offset = loop ? 0 : Math.max(0, now - this.requestedAt - 0.22);
    if (offset >= buffer.duration) {
      this.finishSting();
      return;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + (loop ? TRANSITION : 0.035));
    source.connect(gain).connect(this.filter);
    const track = { source, gain };
    this.active = track;
    source.onended = () => {
      if (this.active === track) {
        this.active = null;
        if (!loop) this.finishSting();
      }
      source.disconnect();
      gain.disconnect();
    };
    source.start(now, offset);
    this.setFallback('off', 0);
  }

  private finishSting(): void {
    const results = this.queuedResults;
    if (!results) return;
    this.queuedResults = null;
    this.selectTrack(results, 'results');
  }

  private fadeOut(now: number): void {
    const previous = this.active;
    if (!previous) return;
    hold(previous.gain.gain, now);
    previous.gain.gain.linearRampToValueAtTime(0, now + TRANSITION);
    previous.source.stop(now + TRANSITION);
    this.active = null;
  }
}
