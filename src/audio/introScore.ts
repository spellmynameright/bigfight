/** The menu transport keeps its place under an entrance. Only the current take can restore it. */
export class IntroScore {
  readonly backing: GainNode;
  private take = 0;
  private playing?: { source: AudioBufferSourceNode; volume: GainNode };
  private cached?: { id: string; buffer: Promise<AudioBuffer>; abort: AbortController };

  constructor(private ctx: AudioContext, private bus: GainNode) {
    this.backing = ctx.createGain();
    this.backing.connect(bus);
  }

  private mix(target: number): void {
    const param = this.backing.gain;
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(target, now, target ? .19 : .055);
  }

  async cue(id: string | null, offset = 0): Promise<void> {
    const take = ++this.take;
    const now = this.ctx.currentTime;
    if (this.playing) {
      const { source, volume } = this.playing;
      volume.gain.setTargetAtTime(0, now, .017);
      source.stop(now + .09);
      this.playing = undefined;
    }
    if (id === null) {
      this.mix(1);
      return;
    }
    const rescored = id === 'grim' || id === 'ace';
    if (id !== this.cached?.id) {
      this.cached?.abort.abort();
      const abort = new AbortController();
      const buffer = fetch(`${import.meta.env.BASE_URL}music/intros/${encodeURIComponent(id)}.mp3?v=${rescored ? 5 : 4}`, { signal: abort.signal })
        .then(response => {
          if (!response.ok) throw new Error('Missing score');
          return response.arrayBuffer();
        }).then(data => this.ctx.decodeAudioData(data));
      this.cached = { id, buffer, abort };
    }
    const loading = this.cached.buffer;
    try {
      const buffer = await loading;
      if (take !== this.take) return;
      // A cold download joins at the current frame, including after a skip.
      const start = offset + this.ctx.currentTime - now;
      if (start >= buffer.duration) return this.mix(1);
      const source = this.ctx.createBufferSource();
      const volume = this.ctx.createGain();
      volume.gain.value = 0;
      volume.gain.setTargetAtTime(id === 'volt' || rescored ? .96 : .72, this.ctx.currentTime, .018);
      source.buffer = buffer;
      source.connect(volume).connect(this.bus);
      source.onended = () => {
        source.disconnect();
        volume.disconnect();
        if (this.take !== take) return;
        this.playing = undefined;
        this.mix(1);
      };
      this.mix(0);
      source.start(0, start);
      this.playing = { source, volume };
    } catch {
      if (this.cached?.buffer === loading) this.cached = undefined;
      if (this.take === take) this.mix(1);
    }
  }
}
