import assert from 'node:assert/strict';
import test from 'node:test';
import type { MatchLaunch, RoomPlayer } from '../../shared/protocol';
import { buildMatchConfig } from '../online/OnlineSession';
import { assertOnlineConfig } from '../match/MatchConfig';
import { withOnlineSkins } from './onlineSkins';

test('room launches become identical contiguous FFA match configs', () => {
  const config = buildMatchConfig(launch('ffa', [player(0, 'A', null), player(1, 'B', null)]));
  assert.equal(config.mode, 'ffa');
  assert.equal(config.stageId, 'rooftop');
  assert.deepEqual(config.players.map((entry) => entry.teamId), [1, 2]);
  assert.deepEqual(config.players.map((entry) => entry.characterId), ['volt', 'kaze']);
});

test('team room picks map to shared simulation team ids', () => {
  const config = buildMatchConfig(launch('teams', [player(0, 'A', 'A'), player(1, 'B', 'B')]));
  assert.deepEqual(config.players.map((entry) => entry.teamId), [1, 2]);
});

test('a slot gap is rejected before constructing the game simulation', () => {
  assert.throws(() => buildMatchConfig(launch('ffa', [player(0, 'A', null), player(2, 'B', null)])), /invalid fighter slot/);
});

test('online looks follow their slots and invalid looks use the plain fighter', () => {
  const ready = launch('ffa', [player(0, 'A', null), player(1, 'B', null)]);
  const plain = buildMatchConfig(ready);
  const colours = withOnlineSkins(plain, [
    { ...ready.players[1]!, skin: 'grandChamp' },
    { ...ready.players[0]!, skin: 'volt_pink' },
  ]);
  assert.doesNotThrow(() => assertOnlineConfig(colours));
  assert.deepEqual(colours.players.map(({ skin }) => skin), ['volt_pink', 'grandChamp']);
  const wrong = withOnlineSkins(plain, [
    { ...ready.players[0]!, skin: 'kaze_pink' },
    { ...ready.players[1]!, skin: 'unknown' },
  ]);
  assert.deepEqual(wrong.players.map(({ skin }) => skin), [undefined, undefined]);
  assert.deepEqual(plain.players.map(({ skin }) => skin), [undefined, undefined]);
});

function launch(mode: 'ffa' | 'teams', players: RoomPlayer[]): MatchLaunch {
  return {
    matchId: 'match-1',
    seed: 123,
    startAt: 10_000,
    settings: { mode, stocks: 3, stageId: 'rooftop', levelId: 1 },
    players,
  };
}

function player(slot: 0 | 1 | 2 | 3, nickname: string, team: 'A' | 'B' | null): RoomPlayer {
  return {
    playerId: `player-${slot}`,
    slot,
    nickname,
    characterId: slot === 0 ? 'volt' : 'kaze',
    weaponId: slot === 0 ? 'rustyPistol' : 'practiceSword',
    team,
    claimed: true,
    ready: true,
    connected: true,
    danceSeq: 0,
  };
}

test('a launch rechecks the whole party before building Starfall on each device', () => {
  const ready = launch('ffa', [player(0, 'A', null), player(1, 'B', null)]);
  ready.settings.stageId = 'moonspire';
  ready.players[0]!.levelsBeaten = 25;
  assert.throws(() => buildMatchConfig(ready), /unlocked/);
  ready.players[1]!.levelsBeaten = 23;
  assert.equal(buildMatchConfig(ready).stageId, 'moonspire');
  ready.settings.mode = 'coop';
  ready.settings.levelId = 25;
  assert.throws(() => buildMatchConfig(ready), /unlocked/);
  ready.players[1]!.levelsBeaten = 24;
  assert.equal(buildMatchConfig(ready).levelId, 25);
});
