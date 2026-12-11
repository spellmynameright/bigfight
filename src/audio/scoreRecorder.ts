/**
 * Records what a sound asks Web Audio to do, call by call: every node made,
 * every connection, every parameter move and every start, with the times
 * counted from the moment the sound was asked for. Two recordings that match
 * line for line are the same sound sample for sample, since Web Audio renders
 * a schedule the same way every time. The noise the sounds draw from is made
 * from a seeded random number list, so it matches too.
 *
 * Used by the tests and by the tool that records the live game's own files into
 * `live.fixture.json`. Nothing in the game imports this.
 */

type Listener = (...args: unknown[]) => void;

interface Timer {
  at: number;
  run: () => void;
  every?: number;
  id: number;
}

function hashFloats(data: Float32Array): string {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return hashBytes(bytes);
}

function hashBytes(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 = Math.imul(h1 ^ bytes[i]!, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ bytes[i]!, 0x5bd1e995) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}:${bytes.length}`;
}

/** A short stable fingerprint of a list of lines. */
export function hashLines(lines: readonly string[]): string {
  return hashBytes(new TextEncoder().encode(lines.join('\n')));
}

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One fake page: a clock, timers, the window's listeners and the audio contexts made on it. */
export class Stage {
  now = 0;
  lines: string[] = [];
  private t0 = 0;
  private timers: Timer[] = [];
  private nextTimer = 1;
  private caseNodes = 0;
  private setupNodes = 0;
  private inCase = false;
  readonly listeners = new Map<string, Listener[]>();
  readonly contexts: FakeContext[] = [];
  private savedRandom = Math.random;
  private installed = false;
  private saved = new Map<string, unknown>();

  /** Puts the fake window, document and AudioContext in place of the real ones. */
  install(): void {
    if (this.installed) return;
    this.installed = true;
    const stage = this;
    const g = globalThis as Record<string, unknown>;
    for (const key of ['window', 'document', 'AudioContext', 'atob']) this.saved.set(key, g[key]);
    const win = {
      addEventListener(type: string, fn: Listener) {
        const list = stage.listeners.get(type) ?? [];
        list.push(fn);
        stage.listeners.set(type, list);
      },
      removeEventListener(type: string, fn: Listener) {
        const list = stage.listeners.get(type) ?? [];
        stage.listeners.set(type, list.filter((item) => item !== fn));
      },
      setTimeout: (run: () => void, ms = 0) => stage.timer(run, ms),
      clearTimeout: (id: number) => stage.clear(id),
      setInterval: (run: () => void, ms = 0) => stage.timer(run, ms, true),
      clearInterval: (id: number) => stage.clear(id),
    };
    g.window = win;
    g.document = {
      visibilityState: 'visible',
      hidden: false,
      addEventListener(type: string, fn: Listener) { win.addEventListener(`document:${type}`, fn); },
      removeEventListener() {},
    };
    g.AudioContext = class extends FakeContext {
      constructor() {
        super(stage);
      }
    };
    g.atob ??= (text: string) => Buffer.from(text, 'base64').toString('binary');
  }

  uninstall(): void {
    if (!this.installed) return;
    this.installed = false;
    const g = globalThis as Record<string, unknown>;
    for (const [key, value] of this.saved) {
      if (value === undefined) delete g[key];
      else g[key] = value;
    }
    Math.random = this.savedRandom;
  }

  /** Sends a window event to every listener the code added. */
  async fire(type: string): Promise<void> {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type, pointerType: 'mouse' });
    await this.settle();
  }

  /** Lets resolved promises run their callbacks. */
  async settle(): Promise<void> {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  }

  /** Starts a fresh recording: times count from now, new nodes are numbered from one, the noise is reseeded. */
  begin(seed: number, setup = false): void {
    this.inCase = !setup;
    this.lines = [];
    this.t0 = this.now;
    this.caseNodes = 0;
    Math.random = seeded(seed);
  }

  /** Ends the recording and gives its lines. */
  end(): string[] {
    this.inCase = true;
    const lines = this.lines;
    this.lines = [];
    return lines;
  }

  /** Moves the clock on in 5 ms steps, running timers as they fall due. */
  async advance(seconds: number): Promise<void> {
    const until = this.now + seconds;
    while (this.now < until - 1e-12) {
      this.now = Math.min(until, this.now + 0.005);
      for (;;) {
        const due = this.timers.filter((timer) => timer.at <= this.now + 1e-12).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;
        if (due.every !== undefined) due.at += due.every;
        else this.timers = this.timers.filter((timer) => timer !== due);
        due.run();
      }
      await this.settle();
    }
  }

  nodeName(): string {
    if (this.inCase) {
      this.caseNodes += 1;
      return `c${this.caseNodes}`;
    }
    this.setupNodes += 1;
    return `s${this.setupNodes}`;
  }

  /** A time as it reads in the log: seconds from the start of the recording. */
  time(value: number): string {
    return num(value - this.t0);
  }

  log(line: string): void {
    this.lines.push(line);
  }

  private timer(run: () => void, ms: number, repeat = false): number {
    const id = this.nextTimer;
    this.nextTimer += 1;
    const wait = Math.max(0, ms) / 1000;
    this.timers.push({ at: this.now + wait, run, id, every: repeat ? Math.max(0.001, wait) : undefined });
    return id;
  }

  private clear(id: number): void {
    this.timers = this.timers.filter((timer) => timer.id !== id);
  }
}

function num(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Math.round(value * 1e9) / 1e9;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/** Times a parameter or start call takes are counted from the recording's start; other numbers are as given. */
const TIMED: Record<string, readonly number[]> = {
  setValueAtTime: [1],
  linearRampToValueAtTime: [1],
  exponentialRampToValueAtTime: [1],
  setTargetAtTime: [1],
  cancelScheduledValues: [0],
  cancelAndHoldAtTime: [0],
};

class FakeParam {
  private current: number;
  constructor(private readonly stage: Stage, private readonly label: string, value: number) {
    this.current = value;
  }

  get value(): number {
    return this.current;
  }

  set value(value: number) {
    this.current = value;
    this.stage.log(`${this.label}.value=${num(value)}`);
  }

  private call(name: string, args: number[]): this {
    const timed = TIMED[name] ?? [];
    const shown = args.map((arg, index) => (timed.includes(index) ? `t${this.stage.time(arg)}` : num(arg)));
    this.stage.log(`${this.label}.${name}(${shown.join(',')})`);
    if (name !== 'cancelScheduledValues' && name !== 'cancelAndHoldAtTime') this.current = args[0] ?? this.current;
    return this;
  }

  setValueAtTime(value: number, at: number): this { return this.call('setValueAtTime', [value, at]); }
  linearRampToValueAtTime(value: number, at: number): this { return this.call('linearRampToValueAtTime', [value, at]); }
  exponentialRampToValueAtTime(value: number, at: number): this { return this.call('exponentialRampToValueAtTime', [value, at]); }
  setTargetAtTime(value: number, at: number, constant: number): this { return this.call('setTargetAtTime', [value, at, constant]); }
  cancelScheduledValues(at: number): this { return this.call('cancelScheduledValues', [at]); }
  cancelAndHoldAtTime(at: number): this { return this.call('cancelAndHoldAtTime', [at]); }
}

const PARAMS: Record<string, Record<string, number>> = {
  gain: { gain: 1 },
  oscillator: { frequency: 440, detune: 0 },
  biquad: { frequency: 350, Q: 1, gain: 0, detune: 0 },
  bufferSource: { playbackRate: 1, detune: 0 },
  waveShaper: {},
  compressor: { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 },
  panner: { pan: 0 },
  destination: {},
};

class FakeBuffer {
  private readonly channels: Float32Array[];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number, readonly tag?: string) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  get duration(): number {
    return this.length / this.sampleRate;
  }

  getChannelData(index: number): Float32Array {
    return this.channels[index]!;
  }

  fingerprint(): string {
    return this.tag ?? `${this.numberOfChannels}x${this.length}@${this.sampleRate}:${this.channels.map(hashFloats).join('|')}`;
  }
}

class FakeNode {
  onended: (() => void) | null = null;
  [key: string]: unknown;

  constructor(readonly stage: Stage, readonly kind: string, readonly name: string) {
    for (const [param, value] of Object.entries(PARAMS[kind] ?? {})) {
      this[param] = new FakeParam(stage, `${name}.${param}`, value);
    }
    const node = this;
    return new Proxy(this, {
      set(target, prop, value) {
        if (typeof prop === 'string' && prop !== 'onended' && !(target[prop] instanceof FakeParam)) {
          stage.log(`${node.name}.${prop}=${describe(value)}`);
        }
        (target as Record<string | symbol, unknown>)[prop] = value;
        return true;
      },
    });
  }

  connect(target: unknown, output?: number, input?: number): unknown {
    const to = target instanceof FakeParam
      ? (target as unknown as { label: string }).label
      : (target as FakeNode).name;
    const extra = output !== undefined || input !== undefined ? `[${output ?? 0},${input ?? 0}]` : '';
    this.stage.log(`${this.name}->${to}${extra}`);
    return target;
  }

  disconnect(): void {}

  start(when = 0, offset?: number, duration?: number): void {
    // Zero is "at once", whatever the clock reads.
    const parts = [when > 0 ? `t${this.stage.time(when)}` : 'now'];
    if (offset !== undefined) parts.push(num(offset));
    if (duration !== undefined) parts.push(num(duration));
    this.stage.log(`${this.name}.start(${parts.join(',')})`);
  }

  stop(when = 0): void {
    this.stage.log(`${this.name}.stop(t${this.stage.time(when)})`);
  }
}

function describe(value: unknown): string {
  if (value instanceof FakeBuffer) return `buffer(${value.fingerprint()})`;
  if (value instanceof Float32Array) return `curve(${hashFloats(value)})`;
  if (typeof value === 'number') return num(value);
  return String(value);
}

/** A stand-in AudioContext that writes every call into its stage's log. */
export class FakeContext {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  readonly sampleRate = 48000;
  readonly destination: FakeNode;

  constructor(readonly stage: Stage) {
    this.destination = new FakeNode(stage, 'destination', 'out');
    stage.contexts.push(this);
  }

  get currentTime(): number {
    return this.stage.now;
  }

  private make(kind: string, label: string): FakeNode {
    const node = new FakeNode(this.stage, kind, this.stage.nodeName());
    this.stage.log(`${node.name}=${label}`);
    return node;
  }

  createGain(): FakeNode { return this.make('gain', 'gain'); }
  createOscillator(): FakeNode { return this.make('oscillator', 'oscillator'); }
  createBiquadFilter(): FakeNode { return this.make('biquad', 'biquad'); }
  createBufferSource(): FakeNode { return this.make('bufferSource', 'bufferSource'); }
  createWaveShaper(): FakeNode { return this.make('waveShaper', 'waveShaper'); }
  createDynamicsCompressor(): FakeNode { return this.make('compressor', 'compressor'); }
  createStereoPanner(): FakeNode { return this.make('panner', 'panner'); }
  createBuffer(channels: number, length: number, rate: number): FakeBuffer {
    return new FakeBuffer(channels, length, rate);
  }

  decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    return Promise.resolve(new FakeBuffer(1, 1, this.sampleRate, `clip(${hashBytes(new Uint8Array(data))})`));
  }

  resume(): Promise<void> {
    if (this.state !== 'closed') this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    if (this.state !== 'closed') this.state = 'suspended';
    return Promise.resolve();
  }

  addEventListener(): void {}
}

/** How long a sound is followed: every sound the game makes is over by then. */
export const SOUND_SECONDS = 1.6;
/** How long a tune is followed after it is asked for. */
export const TUNE_SECONDS = 9;

type SfxLike = Record<string, (...args: unknown[]) => number>;
type MusicLike = { setMood(mood: string): void };

/** Every sound recipe of the live game's `sfx.ts`, by the call that makes it. */
export const RECIPES: readonly (readonly [string, string, ...unknown[]])[] = [
  ...[0, 1, 3, 4, 6, 9, 10, 14, 20, 25, 40].map((damage) => [`hit ${damage}`, 'hit', damage] as const),
  ['ko', 'ko'],
  ['jump', 'jump'],
  ...['gun', 'bullet', 'laser', 'rocket', 'bomb', 'feather', 'slash', 'flame', 'shockwave', 'bolt', 'freeze', 'magic', 'orb', 'GUN']
    .map((kind) => [`shoot ${kind}`, 'shoot', kind] as const),
  ['explode', 'explode'],
  ['pickup', 'pickup'],
  ['powerup', 'powerup'],
  ['waveClear', 'waveClear'],
  ['bossRoar', 'bossRoar'],
  ...['move', 'confirm', 'back', 'buy', 'error', 'unlock'].map((kind) => [`ui ${kind}`, 'ui', kind] as const),
];

/** The live game's tunes. */
export const MOODS = ['menu', 'battle', 'boss', 'victory', 'defeat'] as const;

function seedOf(name: string): number {
  let seed = 7;
  for (const char of name) seed = Math.imul(seed ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return seed;
}

/** Records each recipe alone on a fresh context: the lines it writes. */
export async function recordRecipes(
  makeSfx: (ctx: FakeContext, bus: FakeNode) => SfxLike,
): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const [name, method, ...args] of RECIPES) {
    const stage = new Stage();
    stage.install();
    try {
      stage.begin(seedOf(name));
      const ctx = new FakeContext(stage);
      ctx.state = 'running';
      const bus = ctx.createGain();
      const sfx = makeSfx(ctx, bus);
      stage.log(`call ${method}(${args.map(String).join(',')}) -> ${num(sfx[method]!(...args))}`);
      await stage.advance(SOUND_SECONDS);
      out[name] = stage.end();
    } finally {
      stage.uninstall();
    }
  }
  return out;
}

/** Records each tune alone on a fresh context: its lines, cut into one-second parts. */
export async function recordTunes(
  makeMusic: (ctx: FakeContext, bus: FakeNode) => MusicLike,
): Promise<Record<string, string[][]>> {
  const out: Record<string, string[][]> = {};
  for (const mood of MOODS) {
    const stage = new Stage();
    stage.install();
    try {
      stage.begin(seedOf(mood));
      const ctx = new FakeContext(stage);
      ctx.state = 'running';
      const bus = ctx.createGain();
      const music = makeMusic(ctx, bus);
      music.setMood(mood);
      const parts: string[][] = [];
      for (let second = 0; second < TUNE_SECONDS; second += 1) {
        await stage.advance(1);
        parts.push(stage.lines.splice(0));
      }
      stage.end();
      out[mood] = parts;
    } finally {
      stage.uninstall();
    }
  }
  return out;
}

/** One thing the game sends, as a test sends it. */
export interface EngineCase {
  readonly name: string;
  readonly event: string;
  readonly payload: Record<string, unknown>;
  /** How long to follow it (a tune needs longer than a sound). */
  readonly seconds?: number;
}

const POS = { x: 1.5, y: 2 };

function hit(damage: number, tier: 0 | 1 | 2 | 3, blocked = false): Record<string, unknown> {
  return {
    pos: POS, damage, kb: blocked ? 0 : damage * 2, victimIsPlayer: false, attackerIsPlayer: true,
    victimSlot: -1, attackerSlot: 0, victimPos: POS, dir: { x: 1, y: 0 }, tier, launched: tier >= 2,
    lethal: tier === 3, stopFrames: blocked ? 0 : 4, blocked, victimGrounded: true, color: 0xffffff,
  };
}

/**
 * Everything the live game makes a sound for, sent the way the fight and the
 * menus send it today. The live game reads only the parts it knows of each.
 */
export const LIVE_CASES: readonly EngineCase[] = [
  { name: 'hit blocked', event: 'hit', payload: hit(0, 0, true) },
  { name: 'hit light', event: 'hit', payload: hit(3, 0) },
  { name: 'hit solid', event: 'hit', payload: hit(8, 1) },
  { name: 'hit launch', event: 'hit', payload: hit(12, 2) },
  { name: 'hit ring-out', event: 'hit', payload: hit(16, 3) },
  { name: 'hit huge', event: 'hit', payload: hit(30, 3) },
  { name: 'ko fighter', event: 'ko', payload: { pos: POS, isPlayer: true, color: 1, slot: 0, stocksLeft: 2, side: 'left', dir: { x: -1, y: 0 } } },
  { name: 'ko mob', event: 'ko', payload: { pos: POS, isPlayer: false, color: 1, slot: -1, stocksLeft: 0, side: 'top', dir: { x: 0, y: 1 }, kind: 'slime' } },
  { name: 'jump', event: 'jump', payload: { isPlayer: true, pos: POS, air: false } },
  { name: 'jump air', event: 'jump', payload: { isPlayer: false, pos: POS, air: true } },
  ...['gun', 'laser', 'rocket', 'bomb', 'feather', 'slash', 'flame', 'shockwave', 'bolt', 'freeze', 'orb']
    .map((kind) => ({ name: `shoot ${kind}`, event: 'shoot', payload: { kind, pos: POS } })),
  { name: 'explosion', event: 'explosion', payload: { pos: POS, radius: 2 } },
  { name: 'loot gold', event: 'loot', payload: { gold: 5 } },
  { name: 'loot material', event: 'loot', payload: { gold: 0, material: 'feather' } },
  { name: 'powerup', event: 'powerup', payload: { id: 'speed', pos: POS } },
  { name: 'wave cleared', event: 'waveCleared', payload: { wave: 1, totalWaves: 3 } },
  ...['move', 'confirm', 'back', 'buy', 'error', 'unlock'].map((kind) => ({ name: `ui ${kind}`, event: 'ui', payload: { kind } })),
  ...['ann_3', 'ann_2', 'ann_1', 'ann_go', 'ann_victory'].map((id) => ({ name: `announce ${id}`, event: 'announce', payload: { id } })),
  { name: 'music menu', event: 'music', payload: { mood: 'menu' }, seconds: TUNE_SECONDS },
  { name: 'music battle', event: 'music', payload: { mood: 'battle', theme: 'rooftop', localSlot: 0, panExtent: 13 }, seconds: TUNE_SECONDS },
  { name: 'boss spawned', event: 'bossSpawned', payload: { name: 'Skeleton King', title: 'Lord of Bones' }, seconds: TUNE_SECONDS },
  { name: 'level cleared', event: 'levelCleared', payload: { levelId: 1 }, seconds: TUNE_SECONDS },
  { name: 'level failed', event: 'levelFailed', payload: { levelId: 2 }, seconds: TUNE_SECONDS },
  { name: 'music victory', event: 'music', payload: { mood: 'victory' }, seconds: TUNE_SECONDS },
  { name: 'music boss', event: 'music', payload: { mood: 'boss' }, seconds: TUNE_SECONDS },
  { name: 'music defeat', event: 'music', payload: { mood: 'defeat' }, seconds: TUNE_SECONDS },
  { name: 'music off', event: 'music', payload: { mood: 'off' }, seconds: TUNE_SECONDS },
];

/** A bus for events: the game's own `events`. */
export interface Bus {
  emit(event: string, payload: unknown): void;
}

/**
 * Starts an engine on a fake page (made by `create`), unlocks it with a press,
 * then sends each case in turn and records what it asks Web Audio for. The
 * first entry, `setup`, is what the engine builds when the press unlocks it.
 */
export async function recordEngine(
  create: () => unknown,
  bus: Bus,
  cases: readonly EngineCase[],
): Promise<Record<string, string[]>> {
  const stage = new Stage();
  stage.install();
  const out: Record<string, string[]> = {};
  try {
    stage.begin(seedOf('setup'), true);
    create();
    await stage.fire('pointerdown');
    await stage.advance(0.05);
    out.setup = stage.end();
    for (const item of cases) {
      stage.begin(seedOf(item.name));
      bus.emit(item.event, item.payload);
      if (item.seconds === undefined) {
        await stage.advance(SOUND_SECONDS);
        out[item.name] = stage.end();
      } else {
        // A tune is long: each second of it is kept as a fingerprint.
        const parts: string[] = [];
        for (let second = 0; second < item.seconds; second += 1) {
          await stage.advance(1);
          const lines = stage.lines.splice(0);
          parts.push(`second ${second}: ${hashLines(lines)} (${lines.length} calls)`);
        }
        stage.end();
        out[item.name] = parts;
      }
      // The sounds' own voice counts clear before the next one.
      await stage.advance(0.5);
      stage.lines = [];
    }
  } finally {
    stage.uninstall();
  }
  return out;
}

/** The shape of `live.fixture.json`. */
export interface LiveFixture {
  /** The commit of the live game these were recorded from. */
  source: string;
  recipes: Record<string, string[]>;
  /** Each tune, one fingerprint per second. */
  tunes: Record<string, string[]>;
  /** Each case of `LIVE_CASES`, and the setup, as the live engine played it. */
  engine: Record<string, string[]>;
}
