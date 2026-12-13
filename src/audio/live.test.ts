import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { events, type GameEvents } from '../core/events';
import type { SaveSettings } from '../data/types';
import { AudioEngine, BUS_LEVEL, busGain, moodFor, UI_SOUND } from './AudioEngine';
import { ANNOUNCER_IDS, liveLine } from './announcer';
import { Music } from './music';
import {
  hashLines, LIVE_CASES, recordEngine, recordRecipes, recordTunes, Stage, FakeContext,
  type EngineCase, type LiveFixture,
} from './scoreRecorder';
import { bossStories } from '../ui/bossStories';
import { Sfx } from './sfx';

/**
 * The game plays the live game's sound (main at 41a24ed, playbigfight.com).
 * `live.fixture.json` is what the live game's own `sfx.ts`, `music.ts` and
 * `AudioEngine.ts` ask Web Audio for, recorded call by call from that commit.
 */
const LIVE: LiveFixture = JSON.parse(readFileSync(new URL('./live.fixture.json', import.meta.url), 'utf8'));

type Settings = Pick<SaveSettings, 'volMusic' | 'volSfx' | 'volVoice' | 'monoAudio' | 'muted'>;
const DEFAULT_SETTINGS: Settings = { volMusic: 0.75, volSfx: 0.85, volVoice: 0.9, monoAudio: false, muted: false };

function firstDifference(mine: readonly string[], live: readonly string[]): string {
  const at = mine.findIndex((line, index) => line !== live[index]);
  const index = at < 0 ? Math.min(mine.length, live.length) : at;
  return `first difference at call ${index}: this build "${mine[index] ?? '(nothing)'}", live "${live[index] ?? '(nothing)'}"`;
}

test('the live fixture was recorded from the live game', () => {
  assert.equal(LIVE.source, '41a24ed82d93d506571ca4058e6e011247d253d1');
  assert.equal(Object.keys(LIVE.recipes).length, 38);
  assert.equal(Object.keys(LIVE.tunes).length, 5);
});

test('every sound recipe is the live game\'s, call for call', async () => {
  const mine = await recordRecipes((ctx, bus) => new Sfx(ctx as unknown as AudioContext, bus as unknown as GainNode) as unknown as Record<string, (...args: unknown[]) => number>);
  assert.deepEqual(Object.keys(mine), Object.keys(LIVE.recipes));
  for (const [name, lines] of Object.entries(LIVE.recipes)) {
    assert.ok(lines.length > 3, `${name} makes a sound`);
    assert.deepEqual(mine[name], lines, `${name}: ${firstDifference(mine[name]!, lines)}`);
  }
});

test('every tune is the live game\'s, second by second', async () => {
  const mine = await recordTunes((ctx, bus) => new Music(ctx as unknown as AudioContext, bus as unknown as GainNode));
  for (const [mood, seconds] of Object.entries(LIVE.tunes)) {
    const hashes = mine[mood]!.map((lines) => hashLines(lines));
    const at = hashes.findIndex((hash, index) => hash !== seconds[index]);
    assert.equal(at, -1, `the ${mood} tune differs from the live game's from second ${at}`);
  }
});

async function playCases(cases: readonly EngineCase[], settings: () => Settings = () => DEFAULT_SETTINGS) {
  return recordEngine(() => new AudioEngine(settings), events as unknown as { emit(event: string, payload: unknown): void }, cases);
}

test('every event the live game sounds plays the live game\'s sound, on the same buses at the same levels', async () => {
  const mine = await playCases(LIVE_CASES);
  for (const item of LIVE_CASES) {
    const live = LIVE.engine[item.name]!;
    assert.ok(live, `the fixture has ${item.name}`);
    assert.deepEqual(mine[item.name], live, `${item.name}: ${firstDifference(mine[item.name]!, live)}`);
  }
  // The buses: the live game's levels, at the default sliders.
  for (const line of ['s1.gain.value=1', 's2.gain.value=0.9', 's3.gain.value=0.55', 's4.gain.value=0.95', 's1->out']) {
    assert.ok(LIVE.engine.setup!.includes(line), `live setup has ${line}`);
    assert.ok(mine.setup!.includes(line), `this build's setup has ${line}`);
  }
  // Both ears: the sum passes as it is (gain 1), the folded path is closed.
  for (const line of ['s2->s5', 's3->s5', 's4->s5', 's5->s6', 's5->s7', 's6->s1', 's7->s1', 's6.gain.value=1', 's7.gain.value=0']) {
    assert.ok(mine.setup!.includes(line), `this build's setup has ${line}`);
  }
});

const POS = { x: 0, y: 1 };

/** Each moment the live game never had, and the live sound it plays (null: nothing). */
const NEW_MOMENTS: readonly (EngineCase & { plays: string | null })[] = [
  { name: 'ui card', event: 'ui', payload: { kind: 'card' }, plays: 'ui move' },
  { name: 'ui tab', event: 'ui', payload: { kind: 'tab' }, plays: 'ui move' },
  { name: 'ui toggleOn', event: 'ui', payload: { kind: 'toggleOn' }, plays: 'ui confirm' },
  { name: 'ui toggleOff', event: 'ui', payload: { kind: 'toggleOff' }, plays: 'ui back' },
  { name: 'ui locked', event: 'ui', payload: { kind: 'locked' }, plays: 'ui back' },
  { name: 'ui reward', event: 'ui', payload: { kind: 'reward' }, plays: 'ui buy' },
  { name: 'ui medal', event: 'ui', payload: { kind: 'medal' }, plays: 'ui buy' },
  { name: 'ui levelUp', event: 'ui', payload: { kind: 'levelUp' }, plays: 'ui buy' },
  { name: 'ui trophy', event: 'ui', payload: { kind: 'trophy' }, plays: 'ui buy' },
  { name: 'ui prize', event: 'ui', payload: { kind: 'prize' }, plays: 'ui buy' },
  { name: 'ui launchCheer', event: 'ui', payload: { kind: 'launchCheer' }, plays: 'ui buy' },
  { name: 'ui tick', event: 'ui', payload: { kind: 'tick', step: 0.5 }, plays: null },
  ...ANNOUNCER_IDS.filter((id) => liveLine(id) === null)
    .map((id) => ({ name: `announce ${id}`, event: 'announce', payload: { id, follow: 'ann_player-1' }, plays: null })),
  { name: 'land', event: 'land', payload: { isPlayer: true, pos: POS, speed: 20, hard: true }, plays: null },
  ...(['step', 'skid', 'getUp'] as const).map((kind) => ({ name: `motion ${kind}`, event: 'motion', payload: { kind, pos: POS, isPlayer: true, foot: 0 }, plays: null })),
  { name: 'attackStart', event: 'attackStart', payload: { isPlayer: true, slot: 0, pos: POS, facing: 1, combo: 2, weapon: true, weaponId: 'rustyPistol', color: 1, windup: 0.1 }, plays: null },
  { name: 'respawn', event: 'respawn', payload: { slot: 0, pos: POS, color: 1 }, plays: null },
  { name: 'crateLanded', event: 'crateLanded', payload: { pos: POS }, plays: null },
  ...(['splash', 'slam', 'word', 'winner', 'loss', 'dropIn', 'bossArrive', 'ringOut', 'bossDown'] as const)
    .map((id) => ({ name: `showCue ${id}`, event: 'showCue', payload: { id }, plays: null })),
  { name: 'warningMarks', event: 'warningMarks', payload: { shapes: [], count: 0 }, plays: null },
  { name: 'bossHp', event: 'bossHp', payload: { frac: 0.2 }, plays: null },
  ...['warn', 'strike', 'recover'].map((phase) => ({
    name: `bossMove ${phase}`, event: 'bossMove', plays: null,
    payload: { bossId: 'orbitOwl', attackId: 'orbitOwlStars', phase, seconds: 0.2, pos: POS },
  })),
  { name: 'return to Starfall', event: 'starfallArrival', payload: { levelsBeaten: 17 }, plays: null },
  { name: 'bossDefeated', event: 'bossDefeated', payload: { name: 'Skeleton King' }, plays: null },
  { name: 'screenShake', event: 'screenShake', payload: { amount: 1 }, plays: null },
  { name: 'close origin', event: 'characterIntro', payload: { id: null }, plays: null },
  { name: 'music results', event: 'music', payload: { mood: 'results' }, plays: null },
];

test('moments the live game never had play nothing, or one of its own sounds exactly', async () => {
  const mine = await playCases(NEW_MOMENTS);
  for (const item of NEW_MOMENTS) {
    const expected = item.plays === null ? [] : LIVE.engine[item.plays]!;
    assert.deepEqual(mine[item.name], expected,
      `${item.name} should play ${item.plays ?? 'nothing'}: ${firstDifference(mine[item.name]!, expected)}`);
  }
});

/**
 * The live sounds no louder than the live game's light hit (a hit of 3), measured
 * from the page's own output: mean power over 1.35 s, the loudest 400 ms and the
 * loudest 50 ms are each below the light hit's (-51.3, -46.1 and -37.0 dB). The
 * pickup is level with it (within 0.2 dB either way, as the hit's noise changes);
 * unlock, error and the wave clear are 2 to 5 dB louder.
 */
const NO_LOUDER_THAN_A_LIGHT_HIT = new Set(['ui move', 'ui confirm', 'ui back', 'ui buy']);

test('a new moment that borrows a live sound borrows one no louder than a light hit', () => {
  for (const item of NEW_MOMENTS) {
    if (item.plays !== null) assert.ok(NO_LOUDER_THAN_A_LIGHT_HIT.has(item.plays), `${item.name} borrows ${item.plays}, louder than a light hit`);
  }
});

const storyCases = [...new Set(Object.values(bossStories).flatMap(s => s.sounds.map(([, cue]) => cue)))]
  .map(cue => ({ name: cue, event: 'storyCue', payload: { cue } }));

test('each boss story sound plays on the effects bus and respects the volume setting', async () => {
  const heard = await playCases(storyCases);
  const silent = await playCases(storyCases, () => ({ ...DEFAULT_SETTINGS, volSfx: 0 }));
  for (const { name } of storyCases) {
    assert.ok(heard[name]!.some(line => line.includes('.start(')), name);
    assert.deepEqual(silent[name], [], name);
  }
});

test('every event of the game is either a live sound or a listed new moment', () => {
  const live = new Set(LIVE_CASES.map((item) => item.event));
  const listed = new Set([...NEW_MOMENTS, ...storyCases].map((item) => item.event));
  const all: Record<keyof GameEvents, true> = {
    hit: true, ko: true, jump: true, land: true, attackStart: true, respawn: true, shoot: true, explosion: true,
    loot: true, crateLanded: true, powerup: true, waveCleared: true, levelCleared: true, levelFailed: true,
    bossSpawned: true, bossDefeated: true, bossHp: true, ui: true, characterIntro: true, music: true, announce: true, screenShake: true,
    storyCue: true, showCue: true, warningMarks: true, motion: true, bossMove: true, starfallArrival: true,
  };
  for (const event of Object.keys(all)) assert.ok(live.has(event) || listed.has(event), `${event} is covered`);
  for (const [kind, sound] of Object.entries(UI_SOUND)) {
    assert.ok(LIVE_CASES.some((item) => item.name === `ui ${kind}`) || NEW_MOMENTS.some((item) => item.name === `ui ${kind}`),
      `menu sound ${kind} (${sound}) is covered`);
  }
});

test('results keep the tune the fight ended on; every other request is the live tune of that name', () => {
  assert.equal(moodFor('results'), null);
  for (const mood of ['menu', 'battle', 'boss', 'victory', 'defeat', 'off'] as const) assert.equal(moodFor(mood), mood);
});

test('the announcer says only the live game\'s five lines', () => {
  const said = ANNOUNCER_IDS.filter((id) => liveLine(id) !== null);
  assert.deepEqual(said, ['ann_3', 'ann_2', 'ann_1', 'ann_go', 'ann_victory']);
});

test('the sliders play the live level at their default and scale from there; mute and both ears follow the settings', async () => {
  assert.equal(busGain(BUS_LEVEL.music, 0.75, 0.75), 0.55);
  assert.equal(busGain(BUS_LEVEL.sfx, 0.85, 0.85), 0.9);
  assert.equal(busGain(BUS_LEVEL.voice, 0.9, 0.9), 0.95);
  assert.equal(busGain(BUS_LEVEL.music, 0, 0.75), 0);
  assert.equal(busGain(BUS_LEVEL.music, 0.375, 0.75), 0.275);
  assert.equal(busGain(BUS_LEVEL.sfx, 2, 0.85), busGain(BUS_LEVEL.sfx, 1, 0.85));

  const stage = new Stage();
  stage.install();
  try {
    const settings: Settings = { ...DEFAULT_SETTINGS };
    const engine = new AudioEngine(() => settings);
    await stage.fire('pointerdown');
    const ctx = stage.contexts[0] as FakeContext;
    assert.equal(ctx.state, 'running');
    stage.begin(1);
    engine.syncSettings();
    assert.deepEqual(stage.lines, [], 'nothing moves while the settings stand still');
    settings.volMusic = 0.375;
    settings.monoAudio = true;
    settings.muted = true;
    engine.syncSettings();
    const lines = stage.end();
    assert.ok(lines.includes('s3.gain.linearRampToValueAtTime(0.275,t0.025)'), lines.join('\n'));
    assert.ok(lines.includes('s6.gain.linearRampToValueAtTime(0,t0.025)'), 'the as-is path closes');
    assert.ok(lines.includes('s7.gain.linearRampToValueAtTime(1,t0.025)'), 'the folded path opens');
    assert.ok(lines.includes('s1.gain.linearRampToValueAtTime(0,t0.05)'), 'mute ramps the master to silence');
    assert.equal(engine.muted, true);
  } finally {
    stage.uninstall();
  }
});
