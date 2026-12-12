import assert from 'node:assert/strict';
import test from 'node:test';
import { events } from '../core/events';
import { BOSSES } from '../data/enemies';
import { LEVELS, WORLD_ONE_END } from '../data/levels';
import { AudioEngine } from './AudioEngine';
import { Stage } from './scoreRecorder';

/** Capture each event's immediate schedule, before the next music scheduler tick. */
async function fight(run: (capture: (play: () => void) => string[]) => void): Promise<void> {
  const stage = new Stage();
  stage.install();
  try {
    stage.begin(1, true);
    new AudioEngine();
    await stage.fire('pointerdown');
    events.emit('music', { mood: 'battle' });
    stage.end();
    run((play) => {
      stage.begin(2);
      play();
      return stage.end();
    });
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
