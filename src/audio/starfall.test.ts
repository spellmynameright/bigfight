import assert from 'node:assert/strict';
import test from 'node:test';
import { TIMESTEP } from '../config';
import { events, type GameEvents } from '../core/events';
import { freshSave } from '../core/save';
import { BOSSES } from '../data/enemies';
import { LEVELS, WORLD_ONE_END } from '../data/levels';
import type { SaveSettings } from '../data/types';
import { bloomScore } from '../entities/bosses/BellBloom';
import { crabScore } from '../entities/bosses/GaleCrab';
import { owlScore } from '../entities/bosses/OrbitOwl';
import { AudioEngine } from './AudioEngine';
import { hashLines, Stage } from './scoreRecorder';

/** Capture each event's immediate schedule, before the next music scheduler tick. */
type Capture = (play: () => void) => string[];

async function fight(
  run: (capture: Capture, engine: AudioEngine, settings: SaveSettings, stage: Stage) => void | Promise<void>,
  music = true,
): Promise<void> {
  const stage = new Stage();
  stage.install();
  try {
    stage.begin(1, true);
    const { settings } = freshSave();
    const engine = new AudioEngine(() => settings);
    await stage.fire('pointerdown');
    if (music) events.emit('music', { mood: 'battle' });
    stage.end();
    await run((play) => {
      stage.begin(2);
      play();
      return stage.end();
    }, engine, settings, stage);
  } finally {
    events.setSuppressed(false);
    events.clear();
    stage.uninstall();
  }
}

function notes(lines: string[]): number[] {
  return lines.flatMap((line) => {
    const match = /\.frequency\.setValueAtTime\(([\d.]+),/.exec(line);
    return match ? [Number(match[1])] : [];
  });
}

for (const mood of ['menu', 'victory'] as const) {
  test('the boss medal starts music immediately over the previous bar before ' + mood, () =>
    fight(async (_capture, _engine, _settings, stage) => {
      events.emit('music', { mood: 'victory' });
      await stage.advance(7.1);
      stage.begin(3);
      events.emit('music', { mood, bossClear: true });
      await stage.advance(0.14);
      const first = notes(stage.end()).map(Math.round);
      assert.ok(first.includes(659), 'opening E5 on the medal');
      stage.begin(4);
      await stage.advance(1.8);
      assert.ok(new Set(notes(stage.end())).size >= 5, 'music continues into the star flight');
    }));
}

function assertEffect(lines: string[]): void {
  const starts = lines.filter((line) => line.includes('.start('));
  assert.ok(starts.length > 0, 'scheduled a cue');
  for (const start of starts) {
    assert.ok(lines.some((line) => line.startsWith(start.split('.')[0] + '.stop(')), 'every source ends');
  }
  const outputs = lines.filter((line) => /->(s\d+|out)$/.test(line));
  assert.ok(outputs.length > 0 && outputs.every((line) => line.endsWith('->s2')), 'only the SFX bus feeds the mix');
}

const arrive = () => events.emit('starfallArrival', { levelsBeaten: WORLD_ONE_END });
const battle = () => events.emit('music', { mood: 'battle' });

// Baseline schedules from fb9f04c, including timbre, gain, timing and bus routing.
test('the original five Starfall cues keep their complete schedules', () => fight((capture) => {
  assert.equal(hashLines(capture(arrive)), '56af07ca404c58fa:2175');
  for (const [name, hash] of Object.entries({
    'Gale Crab': '84f8d769cab0f48d:1863',
    'Bell Bloom': '25252a8bc35fe773:3297',
    'Orbit Owl': 'ef8ce748d798676e:1781',
  })) {
    assert.equal(hashLines(capture(() => events.emit('bossSpawned', { name, title: '' }))), hash, name);
  }
  assert.equal(hashLines(capture(() => events.emit('levelCleared', { levelId: 25 }))), 'b110b86eac0cc4f4:4410');
}));

const warnings = [
  { bossId: 'galeCrab', score: crabScore, attackId: 'galeCrabSkitter', tones: [1050, 1650] },
  { bossId: 'bellBloom', score: bloomScore, attackId: 'bellBloomPeal', tones: [1175, 3196, 4782] },
  { bossId: 'orbitOwl', score: owlScore, attackId: 'orbitOwlEclipse', tones: [620, 1240] },
] as const;

type Move = GameEvents['bossMove'];
const move = (bossId: Move['bossId'], attackId: string, phase: Move['phase'], seconds: number) =>
  events.emit('bossMove', { bossId, attackId, phase, seconds, pos: { x: 0, y: 0 } });

for (const { bossId, score, attackId, tones } of warnings) {
  test(`${bossId} sounds only the start of ${attackId} in every attack pattern`, () => fight((capture) => {
    const seen = new Set<string>();
    for (const tier of [0, 1, 2]) for (const round of [0, 1]) {
      for (const plan of score(tier, round)) {
        const beat = plan({ tier, round, x: 0, y: 0, halfW: 1, left: -13, right: 13, floor: 0, targetX: 4, targetY: 0 });
        const id = beat.attack.id;
        seen.add(id);
        const lines = capture(() => move(bossId, id, 'warn', beat.warn * TIMESTEP));
        if (id === attackId) {
          assertEffect(lines);
          assert.deepEqual(notes(lines), tones);
          assert.ok(lines.some(line => line.endsWith('.start(t0.001)')));
          for (const line of lines) {
            const stop = /\.stop\(t([\d.]+)\)/.exec(line);
            if (stop) assert.ok(Number(stop[1]) < Math.min(0.3, beat.warn * TIMESTEP), line);
          }
        } else assert.deepEqual(lines, [], id);
        assert.deepEqual(capture(() => move(bossId, id, 'strike', beat.live * TIMESTEP)), [], id);
        assert.deepEqual(capture(() => move(bossId, id, 'recover', beat.rest * TIMESTEP)), [], id);
      }
    }
    assert.ok(seen.has(attackId), attackId);
    for (const boss of BOSSES) {
      if (boss.id !== bossId) assert.deepEqual(capture(() => move(boss.id, attackId, 'warn', 1)), [], boss.name);
    }
  }));
}

test('missed warnings stay silent and interrupted attacks never schedule a strike sound', () =>
  fight(async (capture, engine, settings, stage) => {
    const volume = settings.volSfx;
    for (const { bossId, attackId, tones } of warnings) {
      const warn = () => move(bossId, attackId, 'warn', 1);
      events.setSuppressed(true);
      assert.deepEqual(capture(warn), []);
      events.setSuppressed(false);
      engine.setMuted(true);
      assert.deepEqual(capture(warn), []);
      engine.setMuted(false);
      settings.volSfx = 0;
      engine.syncSettings();
      assert.deepEqual(capture(warn), []);
      settings.volSfx = volume / 2;
      settings.monoAudio = true;
      engine.syncSettings();
      stage.contexts[0]!.state = 'suspended';
      assert.deepEqual(capture(warn), []);
      stage.contexts[0]!.state = 'running';
      stage.begin(2);
      await stage.advance(2);
      assert.deepEqual(stage.end(), []);
      assert.deepEqual(capture(() => move(bossId, attackId, 'strike', 0.2)), []);
      for (let i = 0; i < 8; i++) events.emit('loot', { gold: 1 });
      const next = capture(warn);
      assertEffect(next);
      assert.deepEqual(notes(next), tones);
      stage.begin(2);
      await stage.advance(2);
      assert.deepEqual(stage.end(), [], 'interrupted before the strike');
    }
  }, false));

test('only the first Starfall arrival plays, even across map redraws, direct Next and retries', () => fight((capture) => {
  for (const { id } of LEVELS) {
    if (id !== WORLD_ONE_END) assert.deepEqual(capture(() => events.emit('starfallArrival', { levelsBeaten: id })), []);
  }
  events.setSuppressed(true);
  assert.deepEqual(capture(arrive), []);
  events.setSuppressed(false);
  const first = capture(arrive);
  assertEffect(first);
  assert.deepEqual(notes(first).filter((hz) => hz < 1100), [659, 880, 784]);
  assert.deepEqual(capture(arrive), []);
  battle();
  assert.deepEqual(capture(arrive), []);
}));

test('each Starfall entrance replaces the roar once, then rearms for a fresh fight', () => fight((capture) => {
  const names = ['Gale Crab', 'Bell Bloom', 'Orbit Owl'];
  const entrances = new Set<string>();
  for (const name of names) {
    const spawn = () => events.emit('bossSpawned', { name, title: '' });
    battle();
    events.setSuppressed(true);
    assert.deepEqual(capture(spawn), []);
    events.setSuppressed(false);
    const entrance = capture(spawn);
    assertEffect(entrance);
    assert.ok(!entrance.some((line) => line.endsWith('=waveShaper')), name);
    entrances.add(notes(entrance).join(','));
    assert.deepEqual(capture(() => {
      events.emit('music', { mood: 'boss' });
      events.emit('showCue', { id: 'bossArrive' });
      spawn();
    }), []);
    battle();
    assert.deepEqual(capture(spawn), entrance, name);
  }
  assert.equal(entrances.size, names.length);
  for (const boss of BOSSES) {
    if (names.includes(boss.name)) continue;
    assert.ok(capture(() => events.emit('bossSpawned', boss)).some((line) => line.endsWith('=waveShaper')), boss.name);
  }
}));

test('level 25 answers the victory call once with the arrival theme resolved, even under a full loot burst', () => fight((capture) => {
  const clear = (levelId: number) => events.emit('levelCleared', { levelId });
  for (const levelId of [0, ...LEVELS.map(({ id }) => id)]) {
    if (levelId !== 25) assert.deepEqual(capture(() => clear(levelId)), []);
  }
  battle();
  const phrase = notes(capture(arrive));
  assert.deepEqual(capture(() => {
    events.emit('levelFailed', { levelId: 25 });
    events.emit('bossDefeated', { name: 'Orbit Owl' });
    events.emit('showCue', { id: 'bossDown' });
  }), []);
  battle();
  for (let i = 0; i < 8; i++) events.emit('loot', { gold: 1 });
  events.setSuppressed(true);
  assert.deepEqual(capture(() => clear(25)), []);
  events.setSuppressed(false);
  const finale = capture(() => clear(25));
  assertEffect(finale);
  assert.deepEqual(notes(finale).slice(0, phrase.length), phrase);
  assert.ok(notes(finale).slice(phrase.length).includes(1047), 'high C completes the phrase');
  const starts = finale.flatMap((line) => {
    const match = /\.start\(t([\d.]+)/.exec(line);
    return match ? [Number(match[1])] : [];
  });
  assert.ok(Math.min(...starts) >= 0.63 && Math.min(...starts) < 0.7, 'answer just after the announcer');
  assert.deepEqual(capture(() => {
    events.emit('music', { mood: 'victory' });
    events.emit('showCue', { id: 'winner' });
    events.emit('music', { mood: 'results' });
    clear(25);
  }), []);
  battle();
  assert.deepEqual(capture(() => clear(25)), finale);
}));
