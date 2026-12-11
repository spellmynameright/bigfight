import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HitEvent } from '../core/events';
import { Announcer, ANNOUNCER_IDS } from './announcer';
import { AudioEngine } from './AudioEngine';
import { CACHE_SECONDS, DUCK_LEVEL, LOOP_IN, LOOP_SECONDS, Music, seamlessLoop, trackFor, type Track } from './music';
import { events } from '../core/events';
import { hitPlayback, projectileSound, stereoPosition, weaponStart } from './sfx';
import { SfxVoices, SFX_LIMIT } from './voices';
import { WEAPONS } from '../data/weapons';

class Param {
  value = 1;
  /** The last smooth return asked for: its target, when it starts and its time constant. */
  target: [number, number, number] | undefined;
  cancelAndHoldAtTime(): void {}
  cancelScheduledValues(): void {}
  linearRampToValueAtTime(value: number): void { this.value = value; }
  exponentialRampToValueAtTime(value: number): void { this.value = value; }
  setTargetAtTime(value: number, at = 0, constant = 0): void { this.value = value; this.target = [value, at, constant]; }
  setValueAtTime(value: number): void { this.value = value; }
}
class Node {
  readonly gain = new Param();
  readonly pan = new Param();
  readonly playbackRate = new Param();
  readonly frequency = new Param();
  readonly Q = new Param();
  readonly threshold = new Param();
  readonly knee = new Param();
  readonly ratio = new Param();
  readonly attack = new Param();
  readonly release = new Param();
  startAt: number | undefined;
  stopped: number | undefined;
  disconnected = false;
  onended: (() => void) | null = null;
  buffer: AudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  offset: number | undefined;
  connect(to: Node): Node { return to; }
  disconnect(): void { this.disconnected = true; }
  start(at = 0, offset?: number): void { this.startAt = at; this.offset = offset; }
  stop(at = 0): void { this.stopped = at; }
}
class Buffer {
  private readonly channels: Float32Array[];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(channel: number): Float32Array { return this.channels[channel]!; }
}
class Context extends EventTarget {
  static instances: Context[] = [];
  state = 'suspended';
  currentTime = 1;
  sampleRate = 48000;
  destination = new Node();
  gains: Node[] = [];
  sources: Node[] = [];
  compressors: Node[] = [];
  resumes = 0;
  constructor(readonly options?: AudioContextOptions) {
    super();
    Context.instances.push(this);
  }
  createGain(): Node { const node = new Node(); this.gains.push(node); return node; }
  createDynamicsCompressor(): Node { const node = new Node(); this.compressors.push(node); return node; }
  createBufferSource(): Node { const node = new Node(); this.sources.push(node); return node; }
  createStereoPanner(): Node { return new Node(); }
  createBiquadFilter(): Node { return new Node(); }
  createBuffer(...args: ConstructorParameters<typeof Buffer>): Buffer { return new Buffer(...args); }
  async resume(): Promise<void> { this.resumes++; this.changeState('running'); }
  async suspend(): Promise<void> { this.changeState('suspended'); }
  changeState(state: string): void { this.state = state; this.dispatchEvent(new Event('statechange')); }
}
const node = (): GainNode => new Node() as unknown as GainNode;
const buffer = (): AudioBuffer => new Buffer(1, 8000, 48000) as unknown as AudioBuffer;

function hit(tier: HitEvent['tier'], stopFrames: number, blocked = false): HitEvent {
  return {
    pos: { x: 8.1, y: 2.3 }, dir: { x: 0.9, y: 0.1 }, damage: 5 + 4 * tier, kb: 5 * tier,
    victimIsPlayer: true, attackerIsPlayer: true, victimSlot: 2, attackerSlot: 1,
    victimPos: { x: 8.2, y: 2.9 }, tier, launched: tier >= 2, lethal: tier === 3,
    stopFrames, blocked, victimGrounded: true, color: 2,
  };
}

test('hit variants survive copied events and use the hitstop budget', () => {
  const jab = hit(0, 2);
  assert.deepEqual(hitPlayback(jab), hitPlayback(structuredClone(jab)));
  const variants = new Set(Array.from({ length: 16 }, (_, i) => hitPlayback({ ...jab, pos: { x: i / 8, y: 2.3 } }).id));
  assert.equal(variants.size, 3);
  assert.match(hitPlayback(jab).id, /^hit0-[0-2]$/);
  assert.equal(hitPlayback(hit(0, 0, true)).id, 'shield');
  assert.ok(hitPlayback(hit(2, 3)).rate >= 0.068 * 60 / 3);
  assert.ok(hitPlayback(hit(2, 8)).rate < hitPlayback(hit(2, 3)).rate);
});

test('the weapon roster maps to prepared cues and world position pans with a stage bound', () => {
  for (const weapon of WEAPONS) {
    assert.ok(weaponStart(weapon.id) !== 'weapon' || ['energyKatana', 'frostSaber'].includes(weapon.id), weapon.id);
  }
  assert.notEqual(projectileSound('laser'), projectileSound('rocket'));
  assert.equal(stereoPosition({ x: 20, y: 3 }, 10), 0.7);
  assert.ok(stereoPosition({ x: -4, y: 0 }, 12) < 0);
});

test('voices reject lower priority and steal the oldest from the weakest priority', () => {
  const ctx = new Context();
  const voices = new SfxVoices(ctx as unknown as AudioContext, node());
  for (let i = 0; i < SFX_LIMIT; i++) voices.play(buffer(), i < 2 ? 1 : 2, 1, 0, 1);
  voices.play(buffer(), 0, 1, 0, 1);
  assert.equal(ctx.sources.length, SFX_LIMIT);
  voices.play(buffer(), 5, 0.7, -0.4, 0.98);
  assert.equal(ctx.sources[0]?.stopped, 1.004);
  assert.equal(ctx.sources[1]?.stopped, undefined);
  assert.equal(ctx.sources[ctx.sources.length - 1]?.startAt, 1.004);
  assert.equal(ctx.sources[ctx.sources.length - 1]?.playbackRate.value, 0.98);
  voices.clear();
  assert.ok(ctx.sources.every(source => source.disconnected));
});

test('music selects per-theme tracks and blends the seam without a discontinuity', () => {
  assert.equal(trackFor({ mood: 'battle', theme: 'cavern' }), 'cavern');
  assert.equal(trackFor({ mood: 'battle', theme: 'ice' }), 'ice');
  assert.equal(trackFor({ mood: 'results' }), 'results');
  const ctx = new Context();
  const input = new Buffer(1, 1000, 1000);
  for (let i = 0; i < input.length; i++) input.getChannelData(0)[i] = 2 * i / input.length - 1;
  const loop = seamlessLoop(ctx as unknown as BaseAudioContext, input as unknown as AudioBuffer);
  const samples = loop.getChannelData(0);
  assert.ok(samples.length < input.length);
  assert.ok(Math.abs(samples[0]! - samples[samples.length - 1]!) < 0.003);
});

test('announcer serializes a follow-up, suppresses repeats and clears stale loads', async () => {
  const ctx = new Context();
  const drain = async () => { await Promise.resolve(); await Promise.resolve(); };
  let release: ((clip: AudioBuffer) => void) | undefined;
  const announcer = new Announcer(ctx as unknown as AudioContext, node(), () => true,
    async (_ctx, id) => id === 'ann_1' ? new Promise(resolve => { release = resolve; }) : buffer());
  announcer.play('ann_game', 'ann_player-1');
  await drain();
  assert.equal(ctx.sources.length, 1);
  announcer.play('ann_game');
  ctx.sources[0]?.onended?.();
  await drain();
  assert.equal(ctx.sources.length, 2);
  ctx.sources[1]?.onended?.();
  ctx.currentTime += 0.8;
  announcer.play('ann_game');
  await drain();
  assert.equal(ctx.sources.length, 2);
  announcer.play('ann_1');
  announcer.clear();
  release?.(buffer());
  await drain();
  assert.equal(ctx.sources.length, 2);
});

test('audio unlock is gesture-bound, reapplied after interruption, and honors live bus controls', async () => {
  const win = Object.assign(new EventTarget(), { setInterval: () => 0 });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const session = { type: 'auto' };
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({ window: win, document: doc, navigator: { audioSession: session }, AudioContext: Context })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  try {
    Context.instances.length = 0;
    const settings = { volMusic: 0.75, volSfx: 0.85, volVoice: 0.9, monoAudio: false, muted: false };
    const engine = new AudioEngine(() => settings);
    engine.syncSettings();
    assert.equal(Context.instances.length, 0);
    win.dispatchEvent(new Event('touchend'));
    await Promise.resolve();
    const ctx = Context.instances[0]!;
    assert.equal(ctx.state, 'running');
    assert.equal(session.type, 'playback');
    assert.equal(ctx.options?.sampleRate, undefined);
    assert.equal(ctx.compressors.length, 1);
    assert.equal(ctx.sources[0]?.buffer?.length, 1);
    Object.assign(settings, { volMusic: 0.3, volSfx: 0.4, volVoice: 0.5, monoAudio: true, muted: true });
    engine.syncSettings();
    assert.deepEqual(ctx.gains.slice(0, 7).map(gain => gain.gain.value), [0, 1, 0, 1, 0.4, 0.3, 0.5]);

    ctx.changeState('interrupted');
    win.dispatchEvent(new Event('click'));
    await Promise.resolve();
    assert.equal(ctx.state, 'running');
    assert.equal(ctx.sources.length, 2);

    ctx.changeState('suspended');
    win.dispatchEvent(new Event('keydown'));
    await Promise.resolve();
    assert.equal(ctx.state, 'running');
    assert.equal(ctx.sources.length, 3);
    assert.equal(Context.instances.length, 1);

    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(ctx.state, 'suspended');
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    assert.equal(ctx.state, 'running');
    assert.equal(ctx.resumes, 4);
  } finally {
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

function withWindow<T>(run: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { setInterval: () => 0, setTimeout: () => 0 } });
  return run().finally(() => {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  });
}

function musicRig(seconds: (name: string) => number) {
  const ctx = new Context();
  ctx.state = 'running';
  const requested: string[] = [];
  const music = new Music(ctx as unknown as AudioContext, node(), async (_ctx, name) => {
    requested.push(name);
    return new Buffer(1, Math.round(seconds(name) * 100), 100) as unknown as AudioBuffer;
  });
  const drain = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
  return { ctx, music, requested, drain };
}

test('music downloads only the track each screen asks for, when it asks', () => withWindow(async () => {
  const { ctx, music, requested, drain } = musicRig(name => LOOP_SECONDS[name as Track] ?? 3.5);
  await drain();
  assert.deepEqual(requested, []);
  music.setMood({ mood: 'menu' });
  await drain();
  assert.deepEqual(requested, ['menu']);
  music.setMood({ mood: 'battle', theme: 'cavern' });
  await drain();
  assert.deepEqual(requested, ['menu', 'cavern']);
  music.setMood({ mood: 'victory' });
  await drain();
  music.setMood({ mood: 'results' });
  await drain();
  assert.deepEqual(requested, ['menu', 'cavern', 'victory', 'results']);
  ctx.sources[ctx.sources.length - 1]?.onended?.();
  music.setMood({ mood: 'menu' });
  await drain();
  assert.deepEqual(requested, ['menu', 'cavern', 'victory', 'results']);
}));

test('long tracks loop between fixed points inside their file', () => withWindow(async () => {
  const stages: Track[] = ['rooftop', 'volcano', 'ice', 'cavern', 'graveyard', 'ghostship', 'peak', 'finale', 'menu', 'boss'];
  for (const track of stages) {
    assert.ok((LOOP_SECONDS[track] ?? 0) >= 60 && (LOOP_SECONDS[track] ?? 0) <= 80, track);
  }
  const { ctx, music, drain } = musicRig(name => (LOOP_SECONDS[name as Track] ?? 24) + 0.4);
  music.setMood({ mood: 'battle', theme: 'ice' });
  await drain();
  const source = ctx.sources[ctx.sources.length - 1]!;
  assert.equal(source.loop, true);
  assert.equal(source.offset, LOOP_IN);
  assert.equal(source.loopStart, LOOP_IN);
  assert.equal(source.loopEnd, LOOP_IN + LOOP_SECONDS.ice!);
  assert.ok(source.loopEnd < source.buffer!.duration);
}));

test('decoded music stays inside its budget and keeps the menu', () => withWindow(async () => {
  const { music, requested, drain } = musicRig(name => LOOP_SECONDS[name as Track] ?? (name === 'results' ? 24 : 3.5));
  for (const mood of [{ mood: 'menu' }, { mood: 'battle', theme: 'peak' }, { mood: 'boss' }, { mood: 'menu' },
    { mood: 'battle', theme: 'peak' }] as const) {
    music.setMood(mood);
    await drain();
  }
  assert.deepEqual(requested, ['menu', 'peak', 'boss', 'peak']);
  const cached = (music as unknown as { buffers: Map<Track, AudioBuffer> }).buffers;
  assert.deepEqual([...cached.keys()].sort(), ['menu', 'peak']);
  assert.ok([...cached.values()].reduce((sum, buffer) => sum + buffer.duration, 0) <= CACHE_SECONDS);
}));

/** Seconds after `start` until a smooth return from `from` is within 0.5 dB of 1. */
function backBy(from: number, [, start, constant]: [number, number, number], now: number): number {
  const within = 1 - 10 ** (-0.5 / 20);
  return start - now + constant * Math.log((1 - from) / within);
}

test('music dips about 4 dB under the announcer, a big hit and a KO, and is back inside half a second', () => withWindow(async () => {
  const { ctx, music } = musicRig(() => 60);
  const parts = music as unknown as { voiceGain: Node; duckGain: Node; filter: Node };
  assert.ok(Math.abs(20 * Math.log10(DUCK_LEVEL) + 4) < 0.1);
  music.voice(true);
  assert.equal(parts.voiceGain.gain.value, DUCK_LEVEL);
  music.voice(false);
  assert.equal(parts.voiceGain.gain.value, 1);
  assert.ok(backBy(DUCK_LEVEL, parts.voiceGain.gain.target!, ctx.currentTime) < 0.5);
  for (const tier of [3, 'ko'] as const) {
    ctx.currentTime += 2;
    music.duck(tier);
    const [value] = parts.duckGain.gain.target!;
    assert.equal(value, 1);
    assert.ok(backBy(DUCK_LEVEL, parts.duckGain.gain.target!, ctx.currentTime) < 0.5, String(tier));
  }
  // The KO's high-pass lets go when the dip does, at the same pace.
  assert.deepEqual(parts.filter.frequency.target!.slice(1), parts.duckGain.gain.target!.slice(1));
}));

test('the track lifts and settles: kept through the boss, gone on the next track', () => withWindow(async () => {
  const { music, drain } = musicRig(() => 60);
  const parts = music as unknown as { liftHigh: Node; liftGain: Node };
  music.setMood({ mood: 'boss' });
  await drain();
  music.lift(true);
  assert.equal(music.isLifted, true);
  assert.ok(parts.liftHigh.gain.value > 0 && parts.liftGain.gain.value > 1);
  music.setMood({ mood: 'boss' });
  assert.equal(music.isLifted, true);
  music.setMood({ mood: 'battle', theme: 'peak' });
  assert.equal(music.isLifted, false);
  assert.equal(parts.liftHigh.gain.value, 0);
  assert.equal(parts.liftGain.gain.value, 1);
}));

test('the announcer says when it starts and when its last line ends, and can warm every line', async () => {
  const ctx = new Context();
  const said: boolean[] = [];
  const loaded: string[] = [];
  const drain = async () => { await Promise.resolve(); await Promise.resolve(); };
  const announcer = new Announcer(ctx as unknown as AudioContext, node(), () => true,
    async (_ctx, id) => { loaded.push(id); return buffer(); }, on => said.push(on));
  announcer.play('ann_game', 'ann_player-1');
  await drain();
  assert.deepEqual(said, [true]);
  ctx.sources[0]?.onended?.();
  await drain();
  assert.deepEqual(said, [true, true]);
  ctx.sources[1]?.onended?.();
  assert.deepEqual(said, [true, true, false]);
  announcer.play('ann_go');
  await drain();
  announcer.clear();
  assert.deepEqual(said, [true, true, false, true, false]);
  announcer.warmAll();
  assert.equal(new Set(loaded).size, ANNOUNCER_IDS.length);
});

test('a last stock or an angry boss lifts the music, and leaving the fight settles it', async () => {
  const win = Object.assign(new EventTarget(), { setInterval: () => 0, setTimeout: () => 0 });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({ window: win, document: doc, navigator: {}, AudioContext: Context })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  try {
    const engine = new AudioEngine(() => ({ volMusic: 0.75, volSfx: 0.85, volVoice: 0.9, monoAudio: false, muted: false }));
    win.dispatchEvent(new Event('click'));
    await Promise.resolve();
    const music = (engine as unknown as { music: Music }).music;
    const ko = { pos: { x: 0, y: 0 }, slot: 0, isPlayer: true, color: 0, stocksLeft: 1, side: 'left' as const, dir: { x: -1, y: 0 } };
    events.emit('music', { mood: 'battle', theme: 'peak', localSlot: 0 });
    events.emit('ko', { ...ko, slot: 1 });
    assert.equal(music.isLifted, false, 'someone else on a last stock');
    events.emit('ko', ko);
    assert.equal(music.isLifted, true);
    events.emit('music', { mood: 'results' });
    assert.equal(music.isLifted, false);
    events.emit('bossSpawned', { name: 'Giant Eagle', title: '' });
    events.emit('bossHp', { frac: 0.45 });
    assert.equal(music.isLifted, false, 'the eagle holds out to 40%');
    events.emit('bossHp', { frac: 0.39 });
    assert.equal(music.isLifted, true);
    events.emit('music', { mood: 'victory' });
    assert.equal(music.isLifted, false);
    events.emit('bossSpawned', { name: 'Lava Golem', title: '' });
    assert.equal(music.isLifted, false, 'a new boss starts calm');
  } finally {
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
