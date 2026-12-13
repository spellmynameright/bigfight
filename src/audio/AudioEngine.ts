import type { IAudio } from '../contracts';
import type { GameEvents } from '../core/events';
import { events } from '../core/events';
import { freshSave } from '../core/save';
import { WORLD_ONE_END } from '../data/levels';
import type { SaveSettings } from '../data/types';
import { Music, type LiveMood } from './music';
import { Sfx, STARFALL_BOSSES, type LiveUiKind, type StarfallCue } from './sfx';
import { getAnnouncerBuffer, liveLine, type LiveLine } from './announcer';

type Mood = GameEvents['music']['mood'];
type UiKind = GameEvents['ui']['kind'];
type AudioSettings = Pick<SaveSettings, 'volMusic' | 'volSfx' | 'volVoice' | 'monoAudio' | 'muted'>;
type SfxPriority = 'normal' | 'ui';
type WebAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};
type PlaybackNavigator = Navigator & { audioSession?: { type: string } };

const MAX_SFX_VOICES = 8;
const UI_SOFT_CAP = 6;
const MASTER_RAMP_SECONDS = 0.05;
const SETTING_RAMP_SECONDS = 0.025;

/** Each bus's level at the default settings. */
export const BUS_LEVEL = { sfx: 0.9, music: 0.55, voice: 0.95 } as const;

/** The sliders' starting positions: there each bus plays at its level above. */
const DEFAULTS: AudioSettings = freshSave().settings;

/** A bus's gain for a slider position: its own level at the default, scaled from there. */
export function busGain(level: number, volume: number, defaultVolume: number): number {
  const slider = Math.min(1, Math.max(0, volume));
  return defaultVolume > 0 ? level * (slider / defaultVolume) : level * slider;
}

/**
 * What each menu press plays: one of the live game's six menu sounds, or nothing.
 * The six play themselves. A newer press borrows one no louder than the live
 * game's light hit: a card or tab its move, a switch its confirm or back, a
 * locked press its back, anything earned (a reward, medal, level, trophy, prize
 * or the launch cheer) its buy. A count-up tick plays nothing.
 */
export const UI_SOUND: Record<UiKind, LiveUiKind | null> = {
  move: 'move',
  confirm: 'confirm',
  back: 'back',
  buy: 'buy',
  error: 'error',
  unlock: 'unlock',
  card: 'move',
  tab: 'move',
  toggleOn: 'confirm',
  toggleOff: 'back',
  locked: 'back',
  reward: 'buy',
  medal: 'buy',
  levelUp: 'buy',
  trophy: 'buy',
  prize: 'buy',
  launchCheer: 'buy',
  tick: null,
};

/** The tune for a music request, or null to keep the one playing (results keep the fight's ending tune). */
export function moodFor(mood: Mood): LiveMood | null {
  return mood === 'results' ? null : mood;
}

/**
 * Lazy Web Audio implementation for all procedural game audio.
 */
export class AudioEngine implements IAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private stereo: GainNode | null = null;
  private mono: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfx: Sfx | null = null;
  private music: Music | null = null;
  private voiceBus: GainNode | null = null;
  private voiceSource: AudioBufferSourceNode | null = null;
  private voiceRequest = 0;
  private _muted = false;
  private unlockComplete = false;
  private activeSfxVoices = 0;
  private readonly playedStarfall = new Set<StarfallCue>();
  private pendingMood: LiveMood = 'off';
  private mix: AudioSettings | null = null;

  private readonly handleUnlockGesture = (): void => {
    void this.unlock();
  };

  private readonly handleVisibilityChange = (): void => {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;

    if (document.visibilityState === 'hidden') {
      if (ctx.state === 'running') void ctx.suspend().catch(() => undefined);
      return;
    }

    void ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') this.finishUnlock();
      })
      .catch(() => undefined);
  };

  /**
   * Subscribes to game events and installs browser audio unlock hooks. The
   * hooks stay for the life of the page, so a context the system interrupts
   * (a call, another app taking the speaker) starts again on the next press.
   */
  constructor(private readonly settings: () => AudioSettings = () => DEFAULTS) {
    if (typeof window !== 'undefined') {
      for (const gesture of ['pointerdown', 'keydown', 'touchend', 'click'] as const) {
        window.addEventListener(gesture, this.handleUnlockGesture, { capture: true, passive: true });
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.subscribeToEvents();
  }

  /**
   * True when all output is ramped to silence.
   */
  get muted(): boolean {
    return this._muted;
  }

  /**
   * Ramps master output without clicks and remembers the user's setting.
   */
  setMuted(muted: boolean): void {
    this._muted = muted;
    const master = this.master;
    const ctx = this.ctx;
    if (!ctx || !master) return;

    const target = muted ? 0 : 1;
    if (ctx.state !== 'running') {
      master.gain.value = target;
      return;
    }

    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(target, now + MASTER_RAMP_SECONDS);
  }

  /**
   * Follows the sound settings: mute, the three volume sliders and both ears matching.
   */
  syncSettings(): void {
    const settings = this.settings();
    const old = this.mix;
    if (this._muted !== settings.muted && old?.muted !== settings.muted) this.setMuted(settings.muted);
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.musicBus || !this.voiceBus || !this.stereo || !this.mono) return;
    if (old && old.muted === settings.muted && old.volMusic === settings.volMusic && old.volSfx === settings.volSfx
      && old.volVoice === settings.volVoice && old.monoAudio === settings.monoAudio) return;

    const now = ctx.currentTime;
    const running = ctx.state === 'running';
    const set = (param: AudioParam, value: number): void => {
      if (!running) {
        param.value = value;
        return;
      }
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(value, now + SETTING_RAMP_SECONDS);
    };
    if (old?.volSfx !== settings.volSfx) set(this.sfxBus.gain, busGain(BUS_LEVEL.sfx, settings.volSfx, DEFAULTS.volSfx));
    if (old?.volMusic !== settings.volMusic) set(this.musicBus.gain, busGain(BUS_LEVEL.music, settings.volMusic, DEFAULTS.volMusic));
    if (old?.volVoice !== settings.volVoice) set(this.voiceBus.gain, busGain(BUS_LEVEL.voice, settings.volVoice, DEFAULTS.volVoice));
    if (old?.monoAudio !== settings.monoAudio) {
      set(this.stereo.gain, settings.monoAudio ? 0 : 1);
      set(this.mono.gain, settings.monoAudio ? 1 : 0);
    }
    this.mix = { ...settings };
  }

  private subscribeToEvents(): void {
    events.on('hit', ({ damage }) => {
      this.playSfx('normal', (sfx) => sfx.hit(damage));
    });
    events.on('ko', () => {
      this.playSfx('normal', (sfx) => sfx.ko());
    });
    events.on('jump', () => {
      this.playSfx('normal', (sfx) => sfx.jump());
    });
    events.on('shoot', ({ kind }) => {
      this.playSfx('normal', (sfx) => sfx.shoot(kind));
    });
    events.on('explosion', () => {
      this.playSfx('normal', (sfx) => sfx.explode());
    });
    events.on('loot', () => {
      this.playSfx('normal', (sfx) => sfx.pickup());
    });
    events.on('powerup', () => {
      this.playSfx('normal', (sfx) => sfx.powerup());
    });
    events.on('waveCleared', () => {
      this.playSfx('normal', (sfx) => sfx.waveClear());
    });
    events.on('ui', ({ kind }) => {
      const sound = UI_SOUND[kind];
      if (sound) this.playSfx('ui', (sfx) => sfx.ui(sound));
    });
    events.on('starfallArrival', ({ levelsBeaten }) => {
      if (levelsBeaten === WORLD_ONE_END) this.playStarfall('arrival');
    });
    events.on('bossSpawned', ({ name }) => {
      const entrance = STARFALL_BOSSES.find((boss) => boss === name);
      if (entrance) this.playStarfall(entrance);
      else this.playSfx('normal', (sfx) => sfx.bossRoar());
      this.setMood('boss');
    });
    // One event per phase entry. Give the warning room even under a burst of
    // hits, and never schedule a follow-up against a predicted strike time.
    events.on('bossMove', ({ bossId, attackId, phase }) => {
      if (phase !== 'warn' || this._muted || !this.mix?.volSfx || this.ctx?.state !== 'running') return;
      if ((bossId === 'galeCrab' && attackId === 'galeCrabSkitter')
        || (bossId === 'bellBloom' && attackId === 'bellBloomPeal')
        || (bossId === 'orbitOwl' && attackId === 'orbitOwlEclipse')) {
        this.sfx?.starfall(attackId);
      }
    });
    events.on('storyCue', ({ cue }) => {
      if (!this._muted && this.mix?.volSfx) this.playSfx('normal', sfx => sfx.story(cue));
    });
    events.on('characterIntro', ({ id, offset }) => { this.music?.characterIntro(id, offset); });
    events.on('music', ({ mood, bossClear }) => {
      // Each fight opens with battle music. Visiting the map or retrying
      // reuses the same arrival, even if Next skipped the map the first time.
      if (mood === 'battle') {
        for (const cue of this.playedStarfall) {
          if (cue !== 'arrival') this.playedStarfall.delete(cue);
        }
      }
      const live = moodFor(mood);
      if (live) this.setMood(live, bossClear);
    });
    events.on('announce', ({ id }) => {
      const line = liveLine(id);
      if (line) this.playAnnouncer(line);
    });
    events.on('levelCleared', ({ levelId }) => {
      if (levelId === 25) this.playStarfall('finale');
      this.setMood('victory');
    });
    events.on('levelFailed', () => {
      this.setMood('defeat');
    });
  }

  /** These one-shots have their own place on the SFX bus so a burst of loot cannot crowd out the ending. */
  private playStarfall(cue: StarfallCue): void {
    if (!this.sfx || this.ctx?.state !== 'running' || this.playedStarfall.has(cue)) return;
    this.playedStarfall.add(cue);
    this.sfx.starfall(cue);
  }

  private playSfx(priority: SfxPriority, play: (sfx: Sfx) => number): void {
    const ctx = this.ctx;
    const sfx = this.sfx;
    if (!ctx || !sfx || ctx.state !== 'running') return;
    if (this.activeSfxVoices >= MAX_SFX_VOICES) return;
    if (priority === 'ui' && this.activeSfxVoices >= UI_SOFT_CAP) return;

    this.activeSfxVoices += 1;
    const duration = Math.max(0.03, play(sfx));
    window.setTimeout(() => {
      this.activeSfxVoices = Math.max(0, this.activeSfxVoices - 1);
    }, (duration + 0.12) * 1000);
  }

  private setMood(mood: LiveMood, bossClear = false): void {
    this.pendingMood = mood;
    if (!this.music || !this.ctx || this.ctx.state !== 'running') return;
    this.music.setMood(mood, bossClear);
  }

  private playAnnouncer(id: LiveLine): void {
    const ctx = this.ctx;
    const bus = this.voiceBus;
    if (!ctx || !bus || ctx.state !== 'running') return;
    const request = ++this.voiceRequest;
    void getAnnouncerBuffer(ctx, id).then((buffer) => {
      if (request !== this.voiceRequest || ctx.state !== 'running') return;
      try {
        this.voiceSource?.stop();
      } catch {
        // A completed source may already be stopped.
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(bus);
      source.onended = () => {
        if (this.voiceSource === source) this.voiceSource = null;
        source.disconnect();
      };
      this.voiceSource = source;
      source.start();
    }).catch(() => undefined);
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;

    const win = window as WebAudioWindow;
    const AudioContextCtor = typeof AudioContext !== 'undefined' ? AudioContext : win.webkitAudioContext;
    if (!AudioContextCtor) return null;
    const session = (navigator as PlaybackNavigator).audioSession;
    if (session) {
      try { session.type = 'playback'; } catch { /* Some browsers restrict session types. */ }
    }

    const ctx = new AudioContextCtor({ latencyHint: 'interactive' });
    const master = ctx.createGain();
    const sfxBus = ctx.createGain();
    const musicBus = ctx.createGain();
    const voiceBus = ctx.createGain();
    // Both ears: the sum goes out as it is, or folded to one channel when both ears should match.
    const sum = ctx.createGain();
    const stereo = ctx.createGain();
    const mono = ctx.createGain();
    mono.channelCount = 1;
    mono.channelCountMode = 'explicit';
    mono.channelInterpretation = 'speakers';

    const settings = this.settings();
    master.gain.value = this._muted ? 0 : 1;
    sfxBus.gain.value = busGain(BUS_LEVEL.sfx, settings.volSfx, DEFAULTS.volSfx);
    musicBus.gain.value = busGain(BUS_LEVEL.music, settings.volMusic, DEFAULTS.volMusic);
    voiceBus.gain.value = busGain(BUS_LEVEL.voice, settings.volVoice, DEFAULTS.volVoice);
    stereo.gain.value = settings.monoAudio ? 0 : 1;
    mono.gain.value = settings.monoAudio ? 1 : 0;

    sfxBus.connect(sum);
    musicBus.connect(sum);
    voiceBus.connect(sum);
    sum.connect(stereo);
    sum.connect(mono);
    stereo.connect(master);
    mono.connect(master);
    master.connect(ctx.destination);

    this.ctx = ctx;
    this.master = master;
    this.stereo = stereo;
    this.mono = mono;
    this.sfxBus = sfxBus;
    this.musicBus = musicBus;
    this.sfx = new Sfx(ctx, sfxBus);
    this.music = new Music(ctx, musicBus);
    this.voiceBus = voiceBus;
    this.mix = { ...settings };

    return ctx;
  }

  private async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return;
    if (ctx.state === 'running' && this.unlockComplete) return;

    this.playUnlockPulse(ctx);
    try {
      await ctx.resume();
    } catch {
      return;
    }

    if (ctx.state === 'running') this.finishUnlock();
  }

  private playUnlockPulse(ctx: AudioContext): void {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(this.master ?? ctx.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(0);
  }

  private finishUnlock(): void {
    if (this.unlockComplete) return;
    this.unlockComplete = true;

    if (this.pendingMood !== 'off') this.music?.setMood(this.pendingMood);
  }
}
