import { hold } from './assets';

export type Voice = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  priority: number;
};

export const SFX_LIMIT = 12;
const STEAL_FADE = 0.004;

export class SfxVoices {
  private readonly active = new Set<Voice>();
  private readonly retiring = new Set<Voice>();

  constructor(private readonly ctx: AudioContext, private readonly bus: GainNode) {}

  /** Starts a buffer (from `offset` seconds into it); null when every voice is busy with something more important. */
  play(buffer: AudioBuffer, priority: number, volume: number, pan: number, rate: number, offset = 0): Voice | null {
    const now = this.ctx.currentTime;
    let start = now;
    if (this.active.size >= SFX_LIMIT) {
      let weakest: Voice | undefined;
      for (const voice of this.active) {
        if (!weakest || voice.priority < weakest.priority) weakest = voice;
      }
      if (!weakest || weakest.priority > priority) return null;
      this.active.delete(weakest);
      this.retiring.add(weakest);
      const param = weakest.gain.gain;
      hold(param, now);
      start += STEAL_FADE;
      param.linearRampToValueAtTime(0, start);
      weakest.source.stop(start);
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    const stereo = this.ctx.createStereoPanner();
    stereo.pan.value = pan;
    source.connect(gain).connect(stereo).connect(this.bus);

    const voice = { source, gain, priority };
    this.active.add(voice);
    source.onended = () => {
      this.active.delete(voice);
      this.retiring.delete(voice);
      source.disconnect();
      gain.disconnect();
      stereo.disconnect();
    };
    source.start(start, offset);
    return voice;
  }

  /** Fades one voice out quickly (a tell whose warning went away). */
  release(voice: Voice, seconds = 0.03): void {
    if (!this.active.delete(voice)) return;
    this.retiring.add(voice);
    const now = this.ctx.currentTime;
    hold(voice.gain.gain, now);
    voice.gain.gain.linearRampToValueAtTime(0, now + seconds);
    voice.source.stop(now + seconds);
  }

  clear(): void {
    for (const voice of [...this.active, ...this.retiring]) {
      voice.source.disconnect();
      voice.source.stop();
    }
    this.active.clear();
    this.retiring.clear();
  }
}
