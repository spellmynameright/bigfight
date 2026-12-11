import type { GameEvents } from '../core/events';
import { hold, loadAudio } from './assets';
import { Sequencer } from './sequencer';

type MusicEvent = GameEvents['music'];
export type Track = Exclude<MusicEvent['mood'], 'battle' | 'off'> | NonNullable<MusicEvent['theme']>;
const STINGS = new Set<Track>(['victory', 'defeat']);
const TRANSITION = 0.26;
const FALLBACK_GAIN = 5;
/** The music under a voice line, a tier 3 hit or a KO: about 4 dB down. */
export const DUCK_LEVEL = 0.63;
/** How fast the music comes back after a duck (time constant, seconds): 95% inside three of these. */
export const DUCK_RETURN = 0.07;
/** The lift on a last stock or a boss's angry phase: the top and bottom open up and the track comes forward a little. */
export const LIFT = { shelfDb: 3, lowDb: 2, gain: 1.12, rise: 1.2, fall: 0.6 } as const;
/** Decoded music kept for reuse, in seconds of audio. Two long tracks and the short ones fit; menu is kept first. */
export const CACHE_SECONDS = 150;
/** Long tracks loop from here, past any decoder priming at the head of the file. */
export const LOOP_IN = 0.05;
/**
 * Loop length of each long track in seconds. Its file holds the loop and then a copy of the loop's first 0.3 s,
 * so the audio on both sides of the loop point is the same.
 */
export const LOOP_SECONDS: Partial<Record<Track, number>> = {
  menu: 64.795465,
  rooftop: 72.000363,
  volcano: 66.462086,
  ice: 67.995283,
  cavern: 60.520295,
  graveyard: 69.146735,
  ghostship: 67.499274,
  peak: 63.528685,
  finale: 64.547188,
  boss: 65.60381,
};

type Loader = (ctx: AudioContext, name: string) => Promise<AudioBuffer>;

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
  private readonly voiceGain: GainNode;
  private readonly liftHigh: BiquadFilterNode;
  private readonly liftLow: BiquadFilterNode;
  private readonly liftGain: GainNode;
  private lifted = false;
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

  constructor(private readonly ctx: AudioContext, readonly bus: GainNode, private readonly fetchTrack: Loader = loadAudio) {
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'highpass';
    this.filter.frequency.value = 26;
    this.filter.Q.value = 0.55;
    this.duckGain = ctx.createGain();
    this.voiceGain = ctx.createGain();
    this.liftHigh = ctx.createBiquadFilter();
    this.liftHigh.type = 'highshelf';
    this.liftHigh.frequency.value = 3000;
    this.liftHigh.gain.value = 0;
    this.liftLow = ctx.createBiquadFilter();
    this.liftLow.type = 'lowshelf';
    this.liftLow.frequency.value = 120;
    this.liftLow.gain.value = 0;
    this.liftGain = ctx.createGain();
    this.fallbackGain = ctx.createGain();
    this.fallbackGain.gain.value = 0;
    this.fallbackGain.connect(this.filter).connect(this.duckGain).connect(this.voiceGain)
      .connect(this.liftHigh).connect(this.liftLow).connect(this.liftGain).connect(bus);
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
      if (key !== 'boss') this.lift(false);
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
    const peak = tier === 2 ? 0.72 : DUCK_LEVEL;
    const end = now + (tier === 'ko' ? 0.22 : tier === 3 ? 0.16 : 0.105);
    if (now >= this.duckUntil || peak <= this.duckLevel) {
      this.duckUntil = end;
      this.duckLevel = peak;
      hold(this.duckGain.gain, now);
      this.duckGain.gain.linearRampToValueAtTime(peak, now + 0.012);
      this.duckGain.gain.setValueAtTime(peak, end);
      this.duckGain.gain.setTargetAtTime(1, end, DUCK_RETURN);
    }
    if (tier === 'ko') {
      hold(this.filter.frequency, now);
      this.filter.frequency.exponentialRampToValueAtTime(340, now + 0.018);
      this.filter.frequency.setValueAtTime(340, end);
      this.filter.frequency.setTargetAtTime(26, end, DUCK_RETURN);
    }
  }

  /** Under the announcer: down while a line plays, back as it ends. */
  voice(speaking: boolean): void {
    const now = this.ctx.currentTime;
    const gain = this.voiceGain.gain;
    hold(gain, now);
    if (speaking) gain.linearRampToValueAtTime(DUCK_LEVEL, now + 0.05);
    else gain.setTargetAtTime(1, now, DUCK_RETURN);
  }

  /** The track lifts (a last stock, a boss's angry phase) or settles back. A new track always starts settled. */
  lift(on: boolean): void {
    if (this.lifted === on) return;
    this.lifted = on;
    const now = this.ctx.currentTime;
    const span = on ? LIFT.rise : LIFT.fall;
    for (const [param, value] of [
      [this.liftHigh.gain, on ? LIFT.shelfDb : 0], [this.liftLow.gain, on ? LIFT.lowDb : 0], [this.liftGain.gain, on ? LIFT.gain : 1],
    ] as const) {
      hold(param, now);
      param.linearRampToValueAtTime(value, now + span);
    }
  }

  get isLifted(): boolean {
    return this.lifted;
  }

  private load(key: Track): void {
    if (this.buffers.has(key) || this.loading.has(key) || this.ctx.currentTime < (this.retryAt.get(key) ?? -1)) return;
    this.loading.add(key);
    void this.fetchTrack(this.ctx, key).then(buffer => {
      this.buffers.set(key, STINGS.has(key) || LOOP_SECONDS[key] ? buffer : seamlessLoop(this.ctx, buffer));
      this.trimCache(key);
      if (this.key === key) this.refresh();
    }).catch(() => {
      this.retryAt.set(key, this.ctx.currentTime + 4);
      if (this.key === key && this.queuedResults) this.finishSting();
    }).finally(() => this.loading.delete(key));
  }

  /** Drops the least recently played tracks past the budget, never the one playing, just loaded, or the menu. */
  private trimCache(loaded: Track): void {
    let total = 0;
    for (const buffer of this.buffers.values()) total += buffer.duration;
    for (const cached of [...this.buffers.keys()]) {
      if (total <= CACHE_SECONDS) return;
      if (cached === this.key || cached === loaded || cached === 'menu') continue;
      total -= this.buffers.get(cached)!.duration;
      this.buffers.delete(cached);
    }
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
    const loopSeconds = LOOP_SECONDS[key];
    const offset = loopSeconds ? LOOP_IN : loop ? 0 : Math.max(0, now - this.requestedAt - 0.22);
    if (offset >= buffer.duration) {
      this.finishSting();
      return;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    if (loopSeconds) {
      source.loopStart = LOOP_IN;
      source.loopEnd = LOOP_IN + loopSeconds;
    }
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
