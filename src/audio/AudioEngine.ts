import type { IAudio } from '../contracts';
import { events, type GameEvents } from '../core/events';
import type { SaveSettings, Vec2 } from '../data/types';
import { Announcer, namedAnnouncement } from './announcer';
import { BOSS_ID, bossSound, GROUND, VOICE_OF, type BossSound, type Ground } from './moments';
import { Music } from './music';
import { isAngry, landSound, showSounds, Ticker, VoiceGate } from './routing';
import { bakeEffects, bakeMenuEffects, hitPlayback, hitVariation, projectileSound, stereoPosition, weaponStart, type SoundId } from './sfx';
import { SfxVoices, type Voice } from './voices';
import { TELL_FAMILIES, WarningTells, type TellFamily, type TellStart } from './warningTells';

type AudioSettings = Pick<SaveSettings, 'volMusic' | 'volSfx' | 'volVoice' | 'monoAudio' | 'muted'>;
type WebAudioWindow = Window & { webkitAudioContext?: typeof AudioContext };
type PlaybackNavigator = Navigator & { audioSession?: { type: string } };

const MOVEMENT = 0;
const SWING = 1;
const UI = 2;
const HIT = 3;
const LOCAL_HIT = 4;
const KO = 5;

const masterLevel = 0.60;
const gestures = ['touchend', 'click', 'keydown'] as const;

const TELL_SOUND: Record<TellFamily, SoundId> = {
  burst: 'tellBurst', swoop: 'tellSwoop', volley: 'tellVolley', punch: 'tellPunch', safe: 'tellSafe',
};
function ramp(param: AudioParam, value: number, now: number): void {
  const current = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  param.linearRampToValueAtTime(value, now + 0.025);
}

export class AudioEngine implements IAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private stereo: GainNode | null = null;
  private mono: GainNode | null = null;
  private sfx: GainNode | null = null;
  private voice: GainNode | null = null;
  private effects: Map<SoundId, AudioBuffer> | null = null;
  private voices: SfxVoices | null = null;
  private music: Music | null = null;
  private announcer: Announcer | null = null;
  private mix: AudioSettings | null = null;
  private _muted = false;
  private unlocked = false;
  private needsGesture = true;
  private pausedForVisibility = false;
  private pendingMusic: GameEvents['music'] = { mood: 'off' };
  private localSlot = 0;
  private panExtent = 13;
  private ground: Ground = 'hard';
  private boss: BossSound | null = null;
  private lastStock = false;
  private angry = false;
  private readonly ticker = new Ticker();
  private readonly voiceGate = new VoiceGate();
  private readonly tells = new WarningTells();
  private readonly tellVoices = new Map<TellFamily, Voice>();

  constructor(private readonly settings: () => AudioSettings) {
    if (typeof window !== 'undefined') {
      for (const gesture of gestures) window.addEventListener(gesture, this.unlock, { capture: true, passive: true });
      // A mouse press can replace the title before its click is dispatched.
      window.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse') this.unlock();
      }, { capture: true, passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityChanged);
    }
    if (typeof OfflineAudioContext !== 'undefined') {
      // The menu sounds land first (a cold load's first press), then the whole bank.
      void bakeMenuEffects().then(buffers => { this.effects ??= buffers; }).catch(() => undefined);
      void bakeEffects().then(buffers => { this.effects = buffers; }).catch(() => undefined);
    }
    this.subscribeToEvents();
  }

  get muted(): boolean {
    return this._muted;
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    if (this.master && this.ctx) ramp(this.master.gain, muted ? 0 : masterLevel, this.ctx.currentTime);
    if (muted) this.dropOneShots();
  }

  syncSettings(): void {
    const settings = this.settings();
    const old = this.mix;
    if (this._muted !== settings.muted && old?.muted !== settings.muted) this.setMuted(settings.muted);
    const ctx = this.ctx;
    if (!ctx || !this.music || !this.sfx || !this.voice || !this.stereo || !this.mono) return;

    const now = ctx.currentTime;
    if (old?.volMusic !== settings.volMusic) ramp(this.music.bus.gain, settings.volMusic, now);
    if (old?.volSfx !== settings.volSfx) ramp(this.sfx.gain, settings.volSfx, now);
    if (old?.volVoice !== settings.volVoice) ramp(this.voice.gain, settings.volVoice, now);
    if (old?.monoAudio !== settings.monoAudio) {
      ramp(this.stereo.gain, settings.monoAudio ? 0 : 1, now);
      ramp(this.mono.gain, settings.monoAudio ? 1 : 0, now);
    }
    if (!old || old.muted !== settings.muted || old.volMusic !== settings.volMusic
      || old.volSfx !== settings.volSfx || old.volVoice !== settings.volVoice || old.monoAudio !== settings.monoAudio) {
      this.mix = { ...settings };
    }
  }

  private subscribeToEvents(): void {
    events.on('hit', hit => {
      if (!this.canPlay()) return;
      const { id, rate } = hitPlayback(hit);
      const local = hit.attackerSlot === this.localSlot || hit.victimSlot === this.localSlot;
      this.sound(id, local ? LOCAL_HIT : HIT, hit.victimPos, 1, rate);
      if (!hit.blocked && hit.tier >= 2) this.music?.duck(hit.tier === 3 ? 3 : 2);
      if (!hit.blocked && hit.victimSlot < 0 && hit.victimKind) this.hurtVoice(hit.victimKind, hit.tier, hit.victimPos, hitVariation(hit));
    });
    events.on('ko', ({ pos, slot, stocksLeft, kind }) => {
      this.sound(slot < 0 ? 'mobKo' : stocksLeft === 0 ? 'finalKo' : 'stockKo', KO, pos);
      if (slot < 0 && kind) this.beatenVoice(kind, pos);
      if (this.canPlay()) this.music?.duck('ko');
      if (slot === this.localSlot && stocksLeft === 1) {
        this.announcer?.play('ann_final-stock');
        this.lastStock = true;
        this.updateLift();
      }
    });
    events.on('jump', ({ pos, air, isPlayer }) => this.sound(air ? 'doubleJump' : 'jump', MOVEMENT, pos, isPlayer ? 1 : 0.6));
    events.on('land', ({ pos, speed, hard, isPlayer }) => {
      const strength = Math.min(1, 0.50 + speed / 24);
      this.sound(landSound(hard, speed), MOVEMENT, pos, strength * (isPlayer ? 1 : 0.64));
    });
    events.on('motion', ({ kind, pos, isPlayer, foot }) => {
      const gain = isPlayer ? 1 : 0.75;
      if (kind === 'step') this.sound(`step-${this.ground}`, MOVEMENT, pos, gain, foot ? 1.06 : 1);
      else this.sound(kind, MOVEMENT, pos, gain);
    });
    events.on('attackStart', ({ pos, combo, weapon, weaponId }) => {
      const start = combo >= 2 ? 'swing2' : combo === 1 ? 'swing1' : 'swing0';
      this.sound(weapon ? weaponStart(weaponId) : start, SWING, pos);
    });
    events.on('respawn', ({ pos }) => this.sound('respawn', UI, pos));
    events.on('shoot', ({ kind, pos }) => this.sound(projectileSound(kind), SWING, pos));
    events.on('explosion', ({ pos }) => this.sound('explosion', HIT, pos));
    events.on('loot', () => this.sound('pickup', MOVEMENT));
    events.on('powerup', ({ pos }) => this.sound('powerup', UI, pos));
    events.on('crateLanded', ({ pos }) => this.sound('crate', MOVEMENT, pos));
    events.on('waveCleared', ({ wave, totalWaves }) => {
      this.sound('waveClear', UI);
      if (wave < totalWaves) this.announcer?.play('ann_wave-clear');
    });
    events.on('ui', ({ kind, step }) => {
      if (kind !== 'tick') {
        this.sound(kind, UI);
        return;
      }
      if (!this.canPlay()) return;
      const rate = this.ticker.rate(step, this.ctx!.currentTime);
      if (rate !== null) this.sound('tick', UI, undefined, 1, rate);
    });
    events.on('showCue', ({ id }) => {
      const priority = id === 'bossArrive' || id === 'slam' ? HIT : UI;
      for (const cue of showSounds(id, this.boss)) this.sound(cue, priority);
    });
    events.on('warningMarks', ({ shapes, count }) => {
      if (!this.canPlay()) {
        this.tells.forget(this.stopTell);
        return;
      }
      this.tells.update(shapes, count, this.ctx!.currentTime, this.startTell, this.stopTell);
    });
    events.on('bossSpawned', ({ name }) => {
      this.boss = bossSound(name);
      this.angry = false;
      this.announcer?.play('ann_boss-incoming', namedAnnouncement(name));
      this.setMood({ mood: 'boss' });
      this.updateLift();
    });
    events.on('bossHp', ({ frac }) => {
      if (!this.boss || this.angry || !isAngry(this.boss, frac)) return;
      this.angry = true;
      this.updateLift();
    });
    events.on('bossDefeated', ({ name }) => {
      this.sound('bossOut', HIT);
      const boss = bossSound(name);
      if (boss) this.beatenVoice(BOSS_ID[boss]);
    });
    events.on('music', request => this.setMood(request));
    events.on('announce', ({ id, follow }) => this.announcer?.play(id, follow));
    events.on('levelCleared', () => {
      this.sound('clear', HIT);
      this.setMood({ mood: 'victory' });
      this.announcer?.play('ann_victory');
    });
    events.on('levelFailed', () => {
      this.sound('fail', HIT);
      this.setMood({ mood: 'defeat' });
      this.announcer?.play('ann_try-again');
    });
  }

  private hurtVoice(kind: string, tier: number, pos: Vec2, variation: number): void {
    const voice = VOICE_OF[kind];
    if (!voice || !this.canPlay() || !this.voiceGate.allow(kind, tier, this.ctx!.currentTime)) return;
    this.sound(`${voice[0]}Hurt`, SWING, pos, 1, voice[1] * (0.95 + 0.1 * variation));
  }

  private beatenVoice(kind: string, pos?: Vec2): void {
    const voice = VOICE_OF[kind];
    if (voice) this.sound(`${voice[0]}Beaten`, bossSound(kind) ? HIT : SWING, pos, 1, voice[1]);
  }

  private readonly startTell = ({ family, offset, x }: TellStart): void => {
    const buffer = this.effects?.get(TELL_SOUND[family]);
    if (!buffer || !this.canPlay()) return;
    const voice = this.voices?.play(buffer, UI, 1, stereoPosition({ x, y: 0 }, this.panExtent), 1, offset);
    if (voice) this.tellVoices.set(family, voice);
  };

  private readonly stopTell = (family: TellFamily): void => {
    const voice = this.tellVoices.get(family);
    if (!voice) return;
    this.tellVoices.delete(family);
    this.voices?.release(voice);
  };

  private updateLift(): void {
    this.music?.lift(this.lastStock || this.angry);
  }

  private setMood(request: GameEvents['music']): void {
    if (request.mood !== 'boss') {
      this.lastStock = false;
      this.angry = false;
    }
    if (request.mood === 'battle' && request.theme) this.ground = GROUND[request.theme];
    if (request.mood !== 'battle' && request.mood !== 'boss') this.tells.forget(this.stopTell);
    this.pendingMusic = request;
    this.localSlot = request.localSlot ?? this.localSlot;
    this.panExtent = Math.max(1, request.panExtent ?? this.panExtent);
    if (!this.needsGesture && !this.pausedForVisibility) this.music?.setMood(request);
  }

  private sound(id: SoundId, priority: number, pos?: Vec2, gain = 1, rate = 1): void {
    if (!this.canPlay()) return;
    const buffer = this.effects?.get(id);
    if (buffer) this.voices?.play(buffer, priority, gain, pos ? stereoPosition(pos, this.panExtent) : 0, rate);
  }

  private canPlay(): boolean {
    return this.ctx?.state === 'running' && !this.needsGesture && !this.pausedForVisibility && !this._muted;
  }

  private dropOneShots(): void {
    this.tells.forget(this.stopTell);
    for (const family of TELL_FAMILIES) this.tellVoices.delete(family);
    this.voices?.clear();
    this.announcer?.clear();
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const win = window as WebAudioWindow;
    const Audio = typeof AudioContext === 'undefined' ? win.webkitAudioContext : AudioContext;
    if (!Audio) return null;
    const session = (navigator as PlaybackNavigator).audioSession;
    if (session) {
      try { session.type = 'playback'; } catch { /* Some browsers restrict session types. */ }
    }

    const ctx = new Audio({ latencyHint: 'interactive' });
    const master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.075;

    const sum = ctx.createGain();
    const stereo = ctx.createGain();
    const mono = ctx.createGain();
    mono.channelCount = 1;
    mono.channelCountMode = 'explicit';
    mono.channelInterpretation = 'speakers';
    const settings = this.settings();
    stereo.gain.value = settings.monoAudio ? 0 : 1;
    mono.gain.value = settings.monoAudio ? 1 : 0;
    sum.connect(stereo).connect(limiter);
    sum.connect(mono).connect(limiter);
    master.gain.value = this._muted ? 0 : masterLevel;
    limiter.connect(master).connect(ctx.destination);

    const sfx = ctx.createGain();
    const music = ctx.createGain();
    const voice = ctx.createGain();
    sfx.gain.value = settings.volSfx;
    music.gain.value = settings.volMusic;
    voice.gain.value = settings.volVoice;
    sfx.connect(sum);
    music.connect(sum);
    voice.connect(sum);

    this.ctx = ctx;
    this.master = master;
    this.stereo = stereo;
    this.mono = mono;
    this.sfx = sfx;
    this.voice = voice;
    this.music = new Music(ctx, music);
    this.voices = new SfxVoices(ctx, sfx);
    this.announcer = new Announcer(ctx, voice, () => this.canPlay(), undefined, speaking => this.music?.voice(speaking));
    this.announcer.warmCountdown();
    this.syncSettings();
    ctx.addEventListener('statechange', () => {
      if (ctx.state === 'running' || this.pausedForVisibility) return;
      this.needsGesture = true;
      this.dropOneShots();
    });
    return ctx;
  }

  private readonly unlock = (): void => {
    if (document.hidden || (this.unlocked && !this.needsGesture && this.ctx?.state === 'running')) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return;
    this.pausedForVisibility = false;
    void ctx.resume().then(() => this.resumed(ctx), () => undefined);
    const pulse = ctx.createBufferSource();
    pulse.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    pulse.connect(ctx.destination);
    pulse.onended = () => pulse.disconnect();
    pulse.start();
    // A click handler further down the same event path may emit a menu cue.
    this.resumed(ctx);
  };

  private resumed(ctx: AudioContext): void {
    if (document.hidden || ctx.state !== 'running') return;
    this.unlocked = true;
    this.needsGesture = false;
    this.music?.setMood(this.pendingMusic);
    this.announcer?.warmAll();
  }

  private readonly visibilityChanged = (): void => {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    if (document.hidden) {
      this.pausedForVisibility = ctx.state === 'running' && !this.needsGesture;
      this.dropOneShots();
      if (this.pausedForVisibility) void ctx.suspend().catch(() => undefined);
      return;
    }
    if (!this.pausedForVisibility || this.needsGesture) return;
    void ctx.resume().then(() => {
      if (document.hidden) return;
      this.pausedForVisibility = false;
      this.resumed(ctx);
    }, () => { this.pausedForVisibility = false; this.needsGesture = true; });
  };
}
