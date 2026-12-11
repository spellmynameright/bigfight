import assert from 'node:assert/strict';
import test from 'node:test';
import { BOSSES } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { splashSpec, type SplashFighter, type SplashInput } from './splash';

const pictures = {
  fighter: (id: string, skin?: string) => (skin ? `fighter:${id}:${skin}` : `fighter:${id}`),
  boss: (id: string) => `boss:${id}`,
  name: (id: string) => ({ volt: 'Volt', comet: 'Comet', rex: 'Rex', frost: 'Frost' })[id] ?? id,
};

const level = (id: number) => LEVELS.find((l) => l.id === id)!;

function input(over: Partial<SplashInput>): SplashInput {
  return { mode: 'ffa', level: null, stageName: 'Rooftop', fighters: [], localSlot: 0, ...over };
}

const fighters = (ids: string[], teams?: number[]): SplashFighter[] =>
  ids.map((characterId, slot) => ({ slot, characterId, teamId: teams?.[slot] ?? slot + 1, cpuLevel: slot === 0 ? undefined : 3 }));

test('a two fighter versus splash: one panel a side in their colour, YOU and CPU, the right one facing left', () => {
  const spec = splashSpec(input({ fighters: fighters(['volt', 'comet']) }), pictures);
  assert.equal(spec.kind, 'versus');
  assert.deepEqual(spec.sides.map((s) => s.map((p) => [p.name, p.picture, p.color, p.tag, p.flip])), [
    [['VOLT', 'fighter:volt', '#28c7fa', 'YOU', false]],
    [['COMET', 'fighter:comet', '#ff5a8a', 'CPU', true]],
  ]);
  assert.equal(spec.stage, 'ROOFTOP');
  assert.equal(spec.teams, '');
});

test('a four fighter versus splash has a panel for each, the right half facing left', () => {
  const spec = splashSpec(input({ fighters: fighters(['volt', 'comet', 'rex', 'frost']) }), pictures);
  assert.equal(spec.sides.length, 4);
  assert.deepEqual(spec.sides.map((s) => s[0]!.flip), [false, false, true, true]);
  assert.deepEqual(spec.sides.map((s) => s[0]!.tag), ['YOU', 'CPU', 'CPU', 'CPU']);
});

test('a teams splash shows the two teams as two sides, in the team colours, named over them', () => {
  const spec = splashSpec(input({ mode: 'teams', fighters: fighters(['volt', 'comet', 'rex', 'frost'], [1, 2, 1, 2]) }), pictures);
  assert.deepEqual(spec.sides.map((s) => s.map((p) => p.name)), [['VOLT', 'REX'], ['COMET', 'FROST']]);
  assert.deepEqual(spec.sides.map((s) => s.map((p) => p.color)), [['#ff4d5e', '#ff4d5e'], ['#3d8bff', '#3d8bff']]);
  assert.equal(spec.teams, 'RED TEAM VS BLUE TEAM');
});

test('a campaign level shows LEVEL n big with its name under it, and the boss on a boss level', () => {
  const plain = splashSpec(input({ mode: 'campaign', level: level(2), fighters: fighters(['volt']) }), pictures);
  assert.equal(plain.kind, 'title');
  assert.equal(plain.title, 'LEVEL 2');
  assert.equal(plain.sub, level(2).name.toUpperCase());
  assert.equal(plain.left, 'fighter:volt');
  assert.equal(plain.right, '', 'no boss, no boss picture');
  assert.equal(plain.icon, '', 'no chip, so no icon on its own');
  assert.equal(plain.chip, '');

  const boss = splashSpec(input({ mode: 'campaign', level: level(4), fighters: fighters(['volt']) }), pictures);
  assert.equal(boss.title, 'LEVEL 4');
  assert.equal(boss.sub, 'THE BONE KING');
  assert.equal(boss.right, 'boss:skeletonKing');
  assert.equal(boss.chip, 'BOSS FIGHT!');
  assert.equal(boss.icon, 'map');
});

test('a mode fight shows the mode\'s name, colour and icon; a wild fight shows its own name with the mode over it', () => {
  const endless = splashSpec(input({ mode: 'campaign', fightMode: 'endless', level: level(1), fighters: fighters(['volt']) }), pictures);
  assert.deepEqual([endless.title, endless.chip, endless.color, endless.icon], ['ENDLESS WAVES', '', '#8b5cf6', 'skull']);

  const wild = splashSpec(input({ mode: 'campaign', fightMode: 'wild', title: 'Moon Jump', level: level(1), fighters: fighters(['volt']) }), pictures);
  assert.deepEqual([wild.title, wild.chip, wild.icon], ['MOON JUMP', 'WILD FIGHTS', 'dice']);

  // A wild fight's level is named for the fight: the line under the name is the stage, not the name again.
  const clock = splashSpec(input({
    mode: 'campaign', fightMode: 'wild', title: 'Beat the Clock', stageName: 'Graveyard', fighters: fighters(['volt']),
    level: { ...level(4), id: 0, name: 'Beat the Clock' },
  }), pictures);
  assert.deepEqual([clock.title, clock.sub, clock.chip, clock.right], ['BEAT THE CLOCK', 'SKELETON KING', 'WILD FIGHTS - BOSS FIGHT!', 'boss:skeletonKing']);
  const quiet = splashSpec(input({
    mode: 'campaign', fightMode: 'wild', title: 'Beat the Clock', stageName: 'Graveyard', fighters: fighters(['volt']),
    level: { ...level(2), id: 0, name: 'Beat the Clock' },
  }), pictures);
  assert.equal(quiet.sub, 'GRAVEYARD', 'with no boss the line under a wild fight\'s name is the stage');

  const versus = splashSpec(input({ fightMode: 'wild', title: 'Smash Hour', fighters: fighters(['volt', 'comet']) }), pictures);
  assert.equal(versus.kind, 'versus');
  assert.equal(versus.chip, 'SMASH HOUR', 'a versus wild fight names its rule beside the stage');
});

test('outside the campaign a boss fight\'s banner names the boss as its name card does, not the level', () => {
  const bossLevels = LEVELS.filter((l) => l.bossId);
  assert.ok(bossLevels.length >= 4, 'every boss level is checked');
  for (const l of bossLevels) {
    const rush = splashSpec(input({ mode: 'campaign', fightMode: 'bossRush', level: l, fighters: fighters(['volt']) }), pictures);
    const def = BOSSES.find((b) => b.id === l.bossId)!;
    assert.equal(rush.title, 'BOSS RUSH');
    assert.equal(rush.sub, def.name.toUpperCase(), `${l.name}: the banner says the boss's own name`);
    // The campaign keeps its level's name under LEVEL n: there the level is the place on the map.
    assert.equal(splashSpec(input({ mode: 'campaign', level: l, fighters: fighters(['volt']) }), pictures).sub, l.name.toUpperCase());
  }
});

test('the splash pictures wear the looks the fighters fight in', () => {
  const spec = splashSpec(input({ fighters: [{ slot: 0, characterId: 'volt', teamId: 1, skin: 'gold' }, { slot: 1, characterId: 'comet', teamId: 2, cpuLevel: 3 }] }), pictures);
  assert.deepEqual(spec.sides.map((s) => s[0]!.picture), ['fighter:volt:gold', 'fighter:comet']);
  const solo = splashSpec(input({ mode: 'campaign', level: LEVELS[0]!, fighters: [{ slot: 0, characterId: 'volt', teamId: 1, skin: 'gold' }] }), pictures);
  assert.equal(solo.left, 'fighter:volt:gold');
});
