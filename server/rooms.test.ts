import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoopResultSummary } from '../shared/protocol';
import { coopLootCap, RoomDirectory, RoomError } from './rooms';

function directory() {
  let now = 1_000;
  let id = 0;
  let code = 0;
  const rooms = new RoomDirectory({
    now: () => now,
    createId: () => `room-${++id}`,
    createCode: () => `BCD${++code}`,
    createSeed: () => 12345,
  });
  return { rooms, tick: (ms: number) => { now += ms; } };
}

function ready(rooms: RoomDirectory, playerId: string, characterId: string) {
  rooms.setPlayer(playerId, { characterId, ready: true });
}

function twoPlayerLobby() {
  const { rooms } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'Alpha', visibility: 'public' });
  rooms.join({ playerId: 'b', releaseId: 'release-1', nickname: 'Bravo', roomId: room.id });
  return { rooms, room };
}

function startTwoPlayerMatch(mode: 'ffa' | 'coop' = 'ffa') {
  const { rooms, tick } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'Alpha', visibility: 'public' });
  rooms.join({ playerId: 'b', releaseId: 'release-1', nickname: 'Bravo', roomId: room.id });
  ready(rooms, 'a', 'volt');
  ready(rooms, 'b', 'kaze');
  rooms.setSettings('a', { mode });
  rooms.startCountdown('a');
  tick(3_000);
  const launch = rooms.beginMatch(room.id);
  return { rooms, tick, room, launch };
}

const coopResult: CoopResultSummary = {
  kind: 'coop', won: false, levelId: 1, gold: 12, parts: { boneShard: 2 }, frames: 409, bossDefeated: false,
  slots: [0, 1].map(() => ({ stocksLost: 3, kos: 0, mobKos: 1, damageDealt: 45.5, ringOutsTop: 0 })),
};

test('only the host can finish co-op and only with a valid result for the room', () => {
  const { rooms, room, launch } = startTwoPlayerMatch('coop');
  assert.throws(() => rooms.finishMatch('b', launch.matchId, coopResult), { code: 'notHost' });
  for (const invalid of [
    null, { placements: [0, 1], kosBySlot: [0, 0] }, { kind: 'coopStopped' },
    { ...coopResult, won: 'yes' }, { ...coopResult, levelId: 2 }, { ...coopResult, gold: -1 },
    { ...coopResult, parts: { boneShard: 0.5 } }, { ...coopResult, parts: { unknown: 1 } },
    { ...coopResult, slots: [] },
  ]) {
    assert.throws(() => rooms.finishMatch('a', launch.matchId, invalid), { code: 'invalidResult' });
    assert.equal(rooms.get(room.id)?.phase, 'match');
  }
  const ended = rooms.finishMatch('a', launch.matchId, coopResult);
  assert.deepEqual(ended.result, coopResult);
  assert.deepEqual(rooms.removePlayer('a')?.completedCoop?.match.players.map(({ playerId }) => playerId), ['a', 'b']);
  assert.deepEqual(rooms.returnToLobby('b').completedCoop?.result, coopResult);
});

test('the room passes on no more co-op loot than a fight of that length could hold', () => {
  const { rooms, tick, launch } = startTwoPlayerMatch('coop');
  tick(60_500);
  const cap = coopLootCap(60_000);
  assert.deepEqual(cap, { gold: 7_500, part: 200 });
  const ended = rooms.finishMatch('a', launch.matchId, {
    ...coopResult, won: true, gold: 9_999_999, parts: { boneShard: 9_999, slimeGoo: 3 },
  });
  assert.equal(ended.result && 'kind' in ended.result && ended.result.kind === 'coop' && ended.result.gold, cap.gold);
  const kept = ended.completedCoop?.result;
  assert.deepEqual(kept && kept.kind === 'coop' && kept.parts, { boneShard: cap.part, slimeGoo: 3 });
  assert.equal(kept && kept.kind === 'coop' && kept.gold, cap.gold);
});

test('an honest co-op result passes through the loot cap unchanged from the first second', () => {
  const { rooms, launch } = startTwoPlayerMatch('coop');
  const honest = { ...coopResult, won: true, gold: 1_500, parts: { boneShard: 20, energyCore: 1 } };
  assert.deepEqual(rooms.finishMatch('a', launch.matchId, honest).result, honest);
});

test('a disconnect gives co-op the same pause and grace path as versus, then stops the fight', () => {
  const { rooms, launch } = startTwoPlayerMatch('coop');
  assert.equal(rooms.setConnected('a', false).phase, 'paused');
  assert.equal(rooms.setConnected('a', true).phase, 'match');
  const ended = rooms.removePlayer('a');
  assert.equal(ended?.hostId, 'b');
  assert.deepEqual(ended?.result, { kind: 'coopStopped' });
  assert.deepEqual(ended?.completedCoop?.match, launch);
  assert.equal(rooms.returnToLobby('b').phase, 'lobby');
});

test('public rooms are discoverable and private rooms require their code', () => {
  const { rooms } = directory();
  const publicRoom = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'Alpha', visibility: 'public' });
  const privateRoom = rooms.create({ playerId: 'b', releaseId: 'release-1', nickname: 'Bravo', visibility: 'private' });
  assert.deepEqual(rooms.listPublic('release-1').map((room) => room.id), [publicRoom.id]);
  assert.equal(rooms.join({ playerId: 'c', releaseId: 'release-1', nickname: 'Charlie', roomId: publicRoom.id }).players.length, 2);
  assert.equal(rooms.join({ playerId: 'd', releaseId: 'release-1', nickname: 'Delta', code: privateRoom.code }).players.length, 2);
});

test('release mismatches fail before a player enters the room', () => {
  const { rooms } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'Alpha', visibility: 'public' });
  assert.throws(
    () => rooms.join({ playerId: 'b', releaseId: 'release-2', nickname: 'Bravo', roomId: room.id }),
    (error: unknown) => error instanceof RoomError && error.code === 'releaseMismatch',
  );
  assert.equal(rooms.get(room.id)?.players.length, 1);
});

test('a completed match returns to the same lobby with picks and players intact', () => {
  const { rooms, tick } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'Alpha', visibility: 'public' });
  rooms.join({ playerId: 'b', releaseId: 'release-1', nickname: 'Bravo', roomId: room.id });
  ready(rooms, 'a', 'volt');
  ready(rooms, 'b', 'kaze');
  const countdown = rooms.startCountdown('a');
  tick(3_000);
  const launch = rooms.beginMatch(countdown.id);
  const results = rooms.finishMatch('a', launch.matchId, { placements: [1, 0], kosBySlot: [1, 2] });
  assert.equal(results.phase, 'results');
  const lobby = rooms.returnToLobby('a');
  assert.equal(lobby.phase, 'lobby');
  assert.deepEqual(lobby.players.map((player) => player.characterId), ['volt', 'kaze']);
  assert.deepEqual(lobby.players.map((player) => player.ready), [false, false]);
  assert.equal(lobby.players.length, 2);
  assert.equal(lobby.matchId, null);
});

test('host departure migrates ownership instead of closing the room', () => {
  const { rooms } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'Alpha', visibility: 'public' });
  rooms.join({ playerId: 'b', releaseId: 'release-1', nickname: 'Bravo', roomId: room.id });
  rooms.join({ playerId: 'c', releaseId: 'release-1', nickname: 'Charlie', roomId: room.id });
  const migrated = rooms.removePlayer('a');
  assert.equal(migrated?.hostId, 'b');
  assert.deepEqual(migrated?.players.map((player) => player.playerId), ['b', 'c']);
  assert.deepEqual(migrated?.players.map((player) => player.slot), [0, 1]);
});

test('countdown requires two selected ready players and cancels on unready', () => {
  const { rooms } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'Alpha', visibility: 'public' });
  rooms.join({ playerId: 'b', releaseId: 'release-1', nickname: 'Bravo', roomId: room.id });
  assert.throws(
    () => rooms.startCountdown('a'),
    (error: unknown) => error instanceof RoomError && error.code === 'notReady',
  );
  ready(rooms, 'a', 'volt');
  ready(rooms, 'b', 'kaze');
  assert.equal(rooms.startCountdown('a').phase, 'countdown');
  assert.equal(rooms.setPlayer('b', { ready: false }).phase, 'lobby');
});

test('a second player cannot lock a claimed character and keeps their current state', () => {
  const { rooms } = twoPlayerLobby();
  ready(rooms, 'a', 'volt');
  rooms.setPlayer('b', { characterId: 'kaze' });

  assert.throws(
    () => rooms.setPlayer('b', { characterId: 'volt', ready: true }),
    (error: unknown) => error instanceof RoomError && error.code === 'characterTaken',
  );
  const player = rooms.roomForPlayer('b')?.players.find((entry) => entry.playerId === 'b');
  assert.equal(player?.characterId, 'kaze');
  assert.equal(player?.ready, false);
});

test('a second player cannot select a character claimed by a ready player', () => {
  const { rooms } = twoPlayerLobby();
  ready(rooms, 'a', 'volt');

  assert.throws(
    () => rooms.setPlayer('b', { characterId: 'volt' }),
    (error: unknown) => error instanceof RoomError && error.code === 'characterTaken',
  );
  assert.equal(rooms.roomForPlayer('b')?.players.find((player) => player.playerId === 'b')?.characterId, null);
});

test('unready players may select the same character', () => {
  const { rooms } = twoPlayerLobby();
  rooms.setPlayer('a', { characterId: 'volt' });
  const room = rooms.setPlayer('b', { characterId: 'volt' });

  assert.deepEqual(room.players.map((player) => player.characterId), ['volt', 'volt']);
  assert.deepEqual(room.players.map((player) => player.ready), [false, false]);
});

test('a claiming player can re-lock and re-select their own character', () => {
  const { rooms } = twoPlayerLobby();
  ready(rooms, 'a', 'volt');

  assert.doesNotThrow(() => rooms.setPlayer('a', { ready: true }));
  const room = rooms.setPlayer('a', { characterId: 'volt' });
  const player = room.players.find((entry) => entry.playerId === 'a');
  assert.equal(player?.characterId, 'volt');
  assert.equal(player?.ready, true);
});

test('unreadying alone keeps the claim; returning to the roster releases it', () => {
  const { rooms } = twoPlayerLobby();
  ready(rooms, 'a', 'volt');
  rooms.setPlayer('a', { ready: false });

  // Still claimed (a is on their loadout, just not ready) — b can't take it.
  assert.throws(
    () => rooms.setPlayer('b', { characterId: 'volt' }),
    (error: unknown) => error instanceof RoomError && error.code === 'characterTaken',
  );

  // Back to the roster (claimed=false) releases the fighter for b.
  rooms.setPlayer('a', { claimed: false, ready: false });
  rooms.setPlayer('b', { characterId: 'volt' });
  const room = rooms.setPlayer('b', { ready: true });
  const player = room.players.find((entry) => entry.playerId === 'b');
  assert.equal(player?.characterId, 'volt');
  assert.equal(player?.ready, true);
});

test('advancing past the roster (claimed) takes the fighter first come first serve', () => {
  const { rooms } = twoPlayerLobby();
  // Both may browse the same fighter freely…
  rooms.setPlayer('a', { characterId: 'volt' });
  rooms.setPlayer('b', { characterId: 'volt' });

  // …until a claims it by heading to the weapon screen.
  const claimedRoom = rooms.setPlayer('a', { claimed: true });
  assert.equal(claimedRoom.players.find((entry) => entry.playerId === 'a')?.claimed, true);

  // b still holds the highlight but can neither claim nor lock it now.
  assert.throws(
    () => rooms.setPlayer('b', { claimed: true }),
    (error: unknown) => error instanceof RoomError && error.code === 'characterTaken',
  );
  assert.throws(
    () => rooms.setPlayer('b', { characterId: 'volt', ready: true }),
    (error: unknown) => error instanceof RoomError && error.code === 'characterTaken',
  );
});

test('untrusted room settings and visibility are normalized', () => {
  const { rooms } = directory();
  const room = rooms.create({
    playerId: 'a',
    releaseId: 'release-1',
    nickname: 'Alpha',
    visibility: 'surprise' as 'public',
  });
  assert.equal(room.visibility, 'public');
  const updated = rooms.setSettings('a', { stageId: '../ghost ship!' });
  assert.equal(updated.settings.stageId, 'ghostship');
});

test('an active match pauses for a disconnected player and resumes in place', () => {
  const { rooms } = startTwoPlayerMatch();
  const paused = rooms.setConnected('b', false);
  assert.equal(paused.phase, 'paused');
  assert.equal(paused.pauseStartedAt, 4_000);
  assert.equal(paused.pausedBy, null);
  const resumed = rooms.setConnected('b', true);
  assert.equal(resumed.phase, 'match');
  assert.equal(resumed.pauseStartedAt, null);
  assert.deepEqual(resumed.players.map((player) => player.connected), [true, true]);
});

test('a player can pause an active match but cannot pause from another phase', () => {
  const { rooms, tick } = startTwoPlayerMatch();
  tick(250);
  const paused = rooms.pauseMatch('b');
  assert.equal(paused.phase, 'paused');
  assert.equal(paused.pauseStartedAt, 4_250);
  assert.equal(paused.pausedBy, 'b');
  assert.throws(
    () => rooms.pauseMatch('a'),
    (error: unknown) => error instanceof RoomError && error.code === 'invalidPhase',
  );

  const lobby = directory().rooms;
  lobby.create({ playerId: 'lobby-player', releaseId: 'release-1', nickname: 'Lobby', visibility: 'public' });
  assert.throws(
    () => lobby.pauseMatch('lobby-player'),
    (error: unknown) => error instanceof RoomError && error.code === 'invalidPhase',
  );
});

test('only the voluntary pauser can resume and receives the pause timestamps', () => {
  const { rooms, tick } = startTwoPlayerMatch();
  rooms.pauseMatch('a');
  tick(600);
  assert.throws(
    () => rooms.resumeMatch('b'),
    (error: unknown) => error instanceof RoomError && error.code === 'invalidPhase',
  );
  const { room, resumed } = rooms.resumeMatch('a');
  assert.equal(room.phase, 'match');
  assert.equal(room.pauseStartedAt, null);
  assert.equal(room.pausedBy, null);
  assert.deepEqual(resumed, { pausedAt: 4_000, resumedAt: 4_600 });
});

test('a reconnect does not dismiss a voluntary menu pause', () => {
  const { rooms } = startTwoPlayerMatch();
  rooms.pauseMatch('a');
  rooms.setConnected('b', false);
  const reconnected = rooms.setConnected('b', true);
  assert.equal(reconnected.phase, 'paused');
  assert.equal(reconnected.pauseStartedAt, 4_000);
  assert.equal(reconnected.pausedBy, 'a');
});

test('resuming a menu while a player is disconnected degrades to a connection pause', () => {
  const { rooms, tick } = startTwoPlayerMatch();
  rooms.pauseMatch('a');
  rooms.setConnected('b', false);
  tick(750);
  const degraded = rooms.resumeMatch('a');
  assert.equal(degraded.room.phase, 'paused');
  assert.equal(degraded.room.pauseStartedAt, 4_000);
  assert.equal(degraded.room.pausedBy, null);
  assert.equal(degraded.resumed, null);

  tick(250);
  const reconnected = rooms.setConnected('b', true);
  assert.equal(reconnected.phase, 'match');
  assert.equal(reconnected.pauseStartedAt, null);
});

test('forfeiting places that player last with zero KOs and ends the match', () => {
  const { rooms } = startTwoPlayerMatch();
  rooms.pauseMatch('b');
  const results = rooms.forfeitMatch('b');
  assert.equal(results.phase, 'results');
  assert.deepEqual(results.result, { placements: [0, 1], kosBySlot: [0, 0] });
  assert.equal(results.pauseStartedAt, null);
  assert.equal(results.pausedBy, null);
  assert.deepEqual(results.players.map((player) => player.ready), [false, false]);
});

test('removing a player mid-match awards results to the survivor before removal', () => {
  const { rooms } = startTwoPlayerMatch();
  const results = rooms.removePlayer('b');
  assert.equal(results?.phase, 'results');
  assert.deepEqual(results?.result, { placements: [0, 1], kosBySlot: [0, 0] });
  assert.deepEqual(results?.players.map((player) => player.playerId), ['a']);
  assert.equal(results?.players[0]?.ready, false);
});

test('removing a player from the lobby keeps the existing lobby behavior', () => {
  const { rooms } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'Alpha', visibility: 'public' });
  rooms.join({ playerId: 'b', releaseId: 'release-1', nickname: 'Bravo', roomId: room.id });
  const lobby = rooms.removePlayer('b');
  assert.equal(lobby?.phase, 'lobby');
  assert.equal(lobby?.result, null);
  assert.deepEqual(lobby?.players.map((player) => player.playerId), ['a']);
});

test('the room opens Starfall levels and stages only when every save has reached them', () => {
  const { rooms, room } = twoPlayerLobby();
  rooms.setPlayer('a', { levelsBeaten: 25 });
  for (const bad of [undefined, -1, 15, 16.9, 26, 999]) {
    rooms.setPlayer('b', { levelsBeaten: bad });
    const { settings } = rooms.setSettings('a', { mode: 'coop', levelId: 17, stageId: 'kiteport' });
    assert.deepEqual([settings.levelId, settings.stageId], [1, 'rooftop']);
  }
  for (let cleared = 16; cleared <= 25; cleared++) {
    rooms.setPlayer('b', { levelsBeaten: cleared });
    for (const levelId of [17, 18, 19, 20, 21, 22, 23, 24, 25, 26]) {
      rooms.setSettings('a', { levelId: 1 });
      assert.equal(rooms.setSettings('a', { levelId }).settings.levelId,
        levelId <= Math.min(25, cleared + 1) ? levelId : 1);
    }
    for (const [stageId, at] of [['kiteport', 17], ['clockgarden', 20], ['moonspire', 23]] as const) {
      rooms.setSettings('a', { stageId: 'rooftop' });
      assert.equal(rooms.setSettings('a', { stageId }).settings.stageId, cleared >= at ? stageId : 'rooftop');
    }
  }
  rooms.setSettings('a', { levelId: 25, stageId: 'moonspire' });
  const joined = rooms.join({ playerId: 'c', roomId: room.id, releaseId: 'release-1', nickname: 'C' });
  assert.deepEqual([joined.settings.levelId, joined.settings.stageId], [1, 'rooftop']);
  rooms.removePlayer('a');
  assert.equal(rooms.setSettings('b', { levelId: 25 }).settings.levelId, 1);
  assert.equal(rooms.setSettings('b', { levelId: 16 }).settings.levelId, 16);
});

test('eligible teammates can launch Starfall and a progress reset cancels a pending start', () => {
  const { rooms, tick } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'A', visibility: 'public' });
  rooms.join({ playerId: 'b', roomId: room.id, releaseId: 'release-1', nickname: 'B' });
  rooms.setPlayer('a', { characterId: 'volt', ready: true, levelsBeaten: 24 });
  rooms.setPlayer('b', { characterId: 'kaze', ready: true, levelsBeaten: 24 });
  rooms.setSettings('a', { mode: 'coop', levelId: 25 });
  rooms.startCountdown('a');
  assert.equal(rooms.setPlayer('b', { levelsBeaten: 0 }).phase, 'lobby');
  rooms.setPlayer('b', { levelsBeaten: 24, ready: true });
  rooms.setSettings('a', { levelId: 25 });
  rooms.startCountdown('a');
  tick(3000);
  assert.equal(rooms.beginMatch(room.id).settings.levelId, 25);
});

test('an eligible join preserves the chosen island and a boss win needs a defeated boss', () => {
  const { rooms, tick } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'A', visibility: 'public' });
  rooms.setPlayer('a', { characterId: 'volt', ready: true, levelsBeaten: 18 });
  rooms.setSettings('a', { mode: 'coop', levelId: 19 });
  const joined = rooms.join({ playerId: 'b', roomId: room.id, releaseId: 'release-1', nickname: 'B', levelsBeaten: 18 });
  assert.equal(joined.settings.levelId, 19);
  assert.equal(rooms.listPublic()[0]?.stageId, 'kiteport');
  ready(rooms, 'b', 'kaze');
  rooms.startCountdown('a');
  tick(3000);
  const launch = rooms.beginMatch(room.id);
  const win = { ...coopResult, levelId: 19, won: true };
  assert.throws(() => rooms.finishMatch('a', launch.matchId, win), { code: 'invalidResult' });
  const end = rooms.finishMatch('a', launch.matchId, { ...win, bossDefeated: true });
  assert.equal(end.completedCoop?.match.settings.levelId, 19);
});

test('a launch rejection only cancels the matching locked fight, even during a connection pause', () => {
  const { rooms, tick } = directory();
  const room = rooms.create({ playerId: 'a', releaseId: 'release-1', nickname: 'A', visibility: 'private' });
  rooms.join({ playerId: 'b', roomId: room.id, releaseId: 'release-1', nickname: 'B', levelsBeaten: 25 });
  rooms.setPlayer('a', { characterId: 'volt', ready: true, levelsBeaten: 25 });
  ready(rooms, 'b', 'kaze');
  rooms.setSettings('a', { mode: 'coop', levelId: 25 });
  rooms.startCountdown('a');
  tick(3000);
  const launch = rooms.beginMatch(room.id);
  const before = rooms.setConnected('a', false);
  const rejection = { matchId: launch.matchId, levelsBeaten: 0 };
  for (const patch of [{ levelsBeaten: 0 }, { ...rejection, matchId: 'old' }, { ...rejection, levelsBeaten: 24 }]) {
    assert.throws(() => rooms.setPlayer('b', patch), { code: 'invalidPhase' });
    assert.deepEqual(rooms.get(room.id), before);
  }
  const lobby = rooms.setPlayer('b', rejection);
  assert.equal(lobby.phase, 'lobby');
  assert.equal(lobby.pauseStartedAt, null);
  assert.equal(lobby.settings.levelId, 1);
  assert.equal(lobby.players[1]?.levelsBeaten, 0);
  assert.equal(rooms.setConnected('a', true).phase, 'lobby');
  assert.throws(() => rooms.setPlayer('b', rejection), { code: 'invalidPhase' });
  assert.throws(() => rooms.finishMatch('a', launch.matchId, {
    ...coopResult, won: true, levelId: 25, bossDefeated: true, gold: 550,
  }), { code: 'invalidPhase' });
  assert.equal(rooms.get(room.id)?.completedCoop, undefined);
});
