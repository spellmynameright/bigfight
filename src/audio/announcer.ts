import { loadAudio } from './assets';

export const ANNOUNCER_IDS = [
  'ann_3', 'ann_2', 'ann_1', 'ann_go', 'ann_game', 'ann_victory', 'ann_try-again',
  'ann_final-stock', 'ann_boss-incoming', 'ann_wave-clear', 'ann_new-record', 'ann_perfect',
  'ann_player-1', 'ann_player-2', 'ann_player-3', 'ann_player-4',
  'ann_volt', 'ann_kaze', 'ann_grim', 'ann_ace', 'ann_blaze', 'ann_nova', 'ann_shade', 'ann_titan',
  'ann_comet', 'ann_rex', 'ann_frost', 'ann_skeleton-king', 'ann_giant-ghost', 'ann_giant-eagle', 'ann_lava-golem',
] as const;

export type AnnouncerId = typeof ANNOUNCER_IDS[number];
const ids: ReadonlySet<string> = new Set(ANNOUNCER_IDS);

export function namedAnnouncement(name: string): AnnouncerId | undefined {
  const id = `ann_${name.toLowerCase().replace(/ /g, '-')}`;
  return ids.has(id) ? id as AnnouncerId : undefined;
}

export function winnerAnnouncement(slot: number): AnnouncerId | undefined {
  return namedAnnouncement(`player-${slot + 1}`);
}

interface Request {
  id: AnnouncerId;
  at: number;
}

export class Announcer {
  private readonly cache = new Map<AnnouncerId, Promise<AudioBuffer>>();
  private readonly lastStarted = new Map<AnnouncerId, number>();
  private readonly pending: Request[] = [];
  private active: AudioBufferSourceNode | null = null;
  private loading: Request | null = null;

  constructor(
    private readonly ctx: AudioContext,
    private readonly bus: GainNode,
    private readonly allowed: () => boolean,
    private readonly load = loadAudio,
    /** Told when a line starts and when the last line of a run ends (the music ducks under the voice). */
    private readonly speaking: (on: boolean) => void = () => undefined,
  ) {}

  warmCountdown(): void {
    for (const id of ['ann_3', 'ann_2', 'ann_1', 'ann_go'] as const) void this.buffer(id).catch(() => undefined);
  }

  /** Fetches and decodes every line, so none is ever late the first time it is called. */
  warmAll(): void {
    for (const id of ANNOUNCER_IDS) void this.buffer(id).catch(() => undefined);
  }

  play(id: AnnouncerId | undefined, follow?: AnnouncerId): void {
    if (!id || !this.allowed()) return;
    const at = this.ctx.currentTime;
    if (at - (this.lastStarted.get(id) ?? -Infinity) < 1) return;
    if (this.loading?.id === id || this.pending.some(request => request.id === id)) return;
    this.pending.length = 0;
    this.pending.push({ id, at });
    if (follow) {
      this.pending.push({ id: follow, at });
      void this.buffer(follow).catch(() => undefined);
    }
    void this.buffer(id).catch(() => undefined);
    this.advance();
  }

  clear(): void {
    this.pending.length = 0;
    this.loading = null;
    if (this.active) this.speaking(false);
    this.active?.stop();
    this.active = null;
  }

  private buffer(id: AnnouncerId): Promise<AudioBuffer> {
    let buffer = this.cache.get(id);
    if (!buffer) {
      buffer = this.load(this.ctx, id);
      this.cache.set(id, buffer);
      void buffer.catch(() => this.cache.delete(id));
    }
    return buffer;
  }

  private advance(): void {
    if (this.active || this.loading || !this.allowed()) return;
    const next = this.pending.shift();
    if (!next) {
      this.speaking(false);
      return;
    }
    this.loading = next;
    void this.buffer(next.id).then(buffer => {
      if (this.loading !== next) return;
      this.loading = null;
      const now = this.ctx.currentTime;
      if (!this.allowed()) return;
      if (now - next.at > 1.25 || now - (this.lastStarted.get(next.id) ?? -Infinity) < 1) {
        this.advance();
        return;
      }
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.bus);
      source.onended = () => {
        source.disconnect();
        if (this.active !== source) return;
        this.active = null;
        this.advance();
      };
      this.lastStarted.set(next.id, now);
      this.active = source;
      this.speaking(true);
      source.start();
    }).catch(() => {
      if (this.loading !== next) return;
      this.loading = null;
      this.advance();
    });
  }
}
