import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomDirectory } from '../../server/rooms';
import type { C2S, GameMode, RoomState } from '../../shared/protocol';
import { OnlineSession } from '../online/OnlineSession';

function party(mode: GameMode) {
  let time = 1000;
  const rooms = new RoomDirectory({ now: () => time });
  const { id } = rooms.create({ playerId: 'host', nickname: 'A', visibility: 'private', releaseId: 'test' });
  rooms.join({ playerId: 'guest', nickname: 'B', roomId: id, releaseId: 'test', levelsBeaten: 25 });
  rooms.setPlayer('host', { levelsBeaten: 25, characterId: 'volt', ready: true });
  rooms.setPlayer('guest', { characterId: 'kaze', ready: true });
  rooms.setSettings('host', { mode, levelId: 25, stageId: 'moonspire' });
  const begin = () => {
    time += 3000;
    return rooms.beginMatch(id);
  };
  return { rooms, id, begin };
}

// Deliver the same messages as the lobby socket, without opening a peer connection.
function client(id: string) {
  const save = { levelsBeaten: 25 };
  const options = { url: 'ws://localhost', releaseId: 'test', levelsBeaten: () => save.levelsBeaten };
  const session = new OnlineSession(options);
  session['socket'].playerId = id;
  session['connection'] = 'connected';
  const sent: Extract<C2S, { t: 'setPlayer' }>[] = [];
  session['socket'].send = (message) => {
    if (message.t === 'setPlayer') sent.push(message);
  };
  const ready: string[] = [];
  session.onMatch((event) => {
    if (event.type === 'ready') ready.push(event.match.launch.matchId);
  });
  const receive = (room: RoomState) => session['handleMessage']({ t: 'room', room });
  const start = (match: ReturnType<RoomDirectory['beginMatch']>) => {
    Object.assign(session, {
      transportSignature: match.players.map((p) => p.slot + ':' + p.playerId).join('|'),
      transport: { peerSlots: [], close() {} },
    });
    session['handleMessage']({ t: 'matchStart', match });
  };
  return { session, save, sent, ready, receive, start };
}

test('restoring before the previous progress echo still corrects the room without flooding it', () => {
  const { rooms, id } = party('coop');
  const host = client('host');
  host.receive(rooms.setPlayer('host', { levelsBeaten: 0 }));
  host.save.levelsBeaten = 15;
  host.receive(rooms.get(id)!);
  host.receive(rooms.setPlayer('host', { levelsBeaten: 25 }));
  assert.deepEqual(host.sent.map((patch) => patch.levelsBeaten), [25, 0]);
  for (let i = 0; i < 600; i++) host.session.syncProgress();
  assert.deepEqual(host.sent.map((patch) => patch.levelsBeaten), [25, 0]);
  host.receive(rooms.setPlayer('host', host.sent[1]!));
  assert.equal(rooms.setSettings('host', { levelId: 25 }).settings.levelId, 1);
  host.save.levelsBeaten = 24;
  host.session.syncProgress();
  host.receive(rooms.setPlayer('host', host.sent[2]!));
  assert.equal(rooms.setSettings('host', { levelId: 25 }).settings.levelId, 25);
});

for (const mode of ['coop', 'teams', 'ffa'] as const) {
  for (const id of ['host', 'guest']) {
    test(mode + ' returns both players to their room if ' + id + ' restores just before launch', () => {
      const { rooms, begin } = party(mode);
      const local = client(id);
      const countdown = rooms.startCountdown('host');
      local.receive(countdown);
      local.save.levelsBeaten = mode === 'coop' ? 23 : 22;
      const launch = begin();
      local.start(launch);
      assert.deepEqual(local.ready, []);
      local.session.syncProgress();
      local.receive(rooms.get(countdown.id)!);
      assert.equal(local.sent.length, 1);
      const lobby = rooms.setPlayer(id, local.sent[0]!);
      assert.equal(lobby.phase, 'lobby');
      assert.deepEqual(lobby.players.map((p) => [p.playerId, p.characterId, p.ready]),
        [['host', 'volt', false], ['guest', 'kaze', false]]);
      assert.equal(lobby.matchId, null);
      assert.equal(lobby.result, null);
      assert.equal(lobby.completedCoop, undefined);
      assert.equal(mode === 'coop' ? lobby.settings.levelId : lobby.settings.stageId, mode === 'coop' ? 1 : 'rooftop');
      assert.throws(() => rooms.finishMatch('host', launch.matchId, {}), { code: 'invalidPhase' });
      local.receive(lobby);
      local.save.levelsBeaten = 25;
      local.session.syncProgress();
      rooms.setPlayer(id, local.sent[1]!);
      rooms.setPlayer('host', { ready: true });
      rooms.setPlayer('guest', { ready: true });
      rooms.setSettings('host', launch.settings);
      local.receive(rooms.startCountdown('host'));
      const retry = begin();
      local.save.levelsBeaten = mode === 'coop' ? 24 : 23;
      local.start(retry);
      assert.deepEqual(local.ready, [retry.matchId]);
      assert.throws(() => rooms.setPlayer(id, local.sent[0]!), { code: 'invalidPhase' });
      assert.equal(rooms.get(lobby.id)?.matchId, retry.matchId);
    });
  }

  test(mode + ' rechecks a restored save when rejoining without a launch packet', () => {
    const { rooms, begin } = party(mode);
    rooms.startCountdown('host');
    begin();
    rooms.setConnected('guest', false);
    const guest = client('guest');
    guest.save.levelsBeaten = 15;
    guest.receive(rooms.setConnected('guest', true));
    assert.equal(guest.sent.length, 1);
    const lobby = rooms.setPlayer('guest', guest.sent[0]!);
    assert.equal(lobby.phase, 'lobby');
    assert.equal(lobby.players.length, 2);
    assert.equal(lobby.result, null);
  });
}
