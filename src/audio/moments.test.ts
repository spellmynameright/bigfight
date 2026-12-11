import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ShowCueId } from '../core/events';
import { BOSSES, ENEMIES } from '../data/enemies';
import { TURN_DUST_GAP } from '../render/fx/motionFx';
import type { WarningShape } from '../render/warningMarks';
import { ALL_MOMENT_CUES, BOSS_ID, GROUND, STEP_CUES, TELL_SECONDS, VOICE_CUES, VOICE_OF, type BossSound } from './moments';
import { MotionCues, STRIDE, type MotionCue, type MovingFighter } from './motionCues';
import { BOSS_VOICE_GAP, isAngry, landSound, showSounds, SOLID_VOICE_GAP, TICK_GAP, Ticker, VOICE_GAP, VoiceGate } from './routing';
import { cues } from './sfx';
import { familyOf, WarningTells, type TellFamily, type TellStart } from './warningTells';

const FRAME = 1 / 60;

function shape(kind: WarningShape['kind'], progress: number, over: Partial<WarningShape> = {}): WarningShape {
  return { kind, x: 0, y: 0, w: 2, h: 1, angle: 0, dir: 1, progress, ...over } as WarningShape;
}

/** Drives warnings that fill at `rate` per second from `from`, frame by frame, and records the tells. */
function tellRig() {
  const tells = new WarningTells();
  const started: (TellStart & { at: number })[] = [];
  const stopped: { family: TellFamily; at: number }[] = [];
  let now = 0;
  const frame = (shapes: WarningShape[]) => {
    now += FRAME;
    tells.update(shapes, shapes.length, now, tell => started.push({ ...tell, at: now }), family => stopped.push({ family, at: now }));
  };
  return { tells, started, stopped, frame, time: () => now, skip: (seconds: number) => { now += seconds; } };
}

test('every warning kind belongs to the family its hit comes as', () => {
  assert.equal(familyOf(shape('dome', 0)), 'burst');
  assert.equal(familyOf(shape('spot', 0)), 'burst');
  assert.equal(familyOf(shape('charge', 0)), 'volley');
  assert.equal(familyOf(shape('safe', 0)), 'safe');
  assert.equal(familyOf(shape('ring', 0)), null);
  assert.equal(familyOf(shape('zone', 0, { angle: 0.4 })), 'volley');
  assert.equal(familyOf(shape('zone', 0, { dir: 0 })), 'burst');
  assert.equal(familyOf(shape('zone', 0, { w: 6 })), 'swoop');
  assert.equal(familyOf(shape('zone', 0, { w: 2 })), 'punch');
});

test('a tell starts so that it ends as the hit lands, where it lands', () => {
  for (const seconds of [0.9, 1.4, 2.5]) {
    const { started, stopped, frame, time } = tellRig();
    let landedAt = -1;
    for (let i = 1; i <= Math.ceil(seconds * 60) + 3; i += 1) {
      const p = Math.min(1, (i * FRAME) / seconds);
      frame([shape('zone', p, { w: 6, x: 3 }), shape('zone', p, { w: 6, x: 7 })]);
      if (p >= 1 && landedAt < 0) landedAt = time();
    }
    assert.equal(started.length, 1, `one tell for a ${seconds} s warning`);
    const tell = started[0]!;
    assert.equal(tell.family, 'swoop');
    assert.equal(tell.x, 5);
    // The tell's buffer runs TELL_SECONDS; started `offset` in, it ends at at + lead.
    assert.ok(Math.abs(tell.offset + tell.lead - TELL_SECONDS) < 1e-9);
    assert.ok(Math.abs(tell.at + tell.lead - landedAt) <= FRAME + 1e-9, `ends on the hit (${seconds} s)`);
    assert.ok(tell.offset >= 0 && tell.offset < 2 * FRAME, 'nearly the whole rise is heard');
    assert.deepEqual(stopped, [], 'a tell that reaches its hit is never cut');
  }
});

test('a warning shown empty before its turn, or drawn twice a step, is still met on its beat', () => {
  // Shown empty while the move before it lands, then filling over a quarter of a second.
  const waits = tellRig();
  for (let i = 0; i < 17; i += 1) waits.frame([shape('zone', 0, { w: 6 })]);
  let landedAt = -1;
  for (let i = 1; i <= 18; i += 1) {
    const p = Math.min(1, (i * FRAME) / 0.24);
    waits.frame([shape('zone', p, { w: 6 })]);
    if (p >= 1 && landedAt < 0) landedAt = waits.time();
  }
  assert.equal(waits.started.length, 1);
  const tell = waits.started[0]!;
  assert.ok(Math.abs(tell.at + tell.lead - landedAt) <= FRAME + 1e-9, `ends on the hit, not ${Math.round((tell.at + tell.lead - landedAt) * 1000)} ms off`);
  // A screen at twice the fight's rate draws every step twice.
  const fast = new WarningTells();
  const started: (TellStart & { at: number })[] = [];
  let now = 0;
  landedAt = -1;
  for (let i = 1; i <= 2 * 60; i += 1) {
    now += FRAME / 2;
    const p = Math.min(1, (Math.ceil(i / 2) * FRAME) / 0.9);
    fast.update([shape('dome', p)], 1, now, start => started.push({ ...start, at: now }), () => undefined);
    if (p >= 1 && landedAt < 0) landedAt = now;
  }
  assert.equal(started.length, 1);
  assert.ok(Math.abs(started[0]!.at + started[0]!.lead - landedAt) <= FRAME + 1e-9);
});

test('one danger tell at a time, the safe place beside it, and gone warnings stop theirs', () => {
  const { started, stopped, frame, skip } = tellRig();
  for (let i = 1; i <= 40; i += 1) {
    const p = (i * FRAME) / 1;
    frame([shape('dome', p), shape('zone', p, { w: 2 }), shape('safe', p, { x: -4 })]);
  }
  assert.deepEqual(started.map(tell => tell.family).sort(), ['burst', 'safe']);
  // The punch warning is withdrawn before its hit: nothing of it plays. The burst is withdrawn: its tell stops.
  frame([shape('safe', 41 * FRAME)]);
  assert.deepEqual(stopped.map(stop => stop.family), ['burst']);
  // A warning that empties and fills again is a new one: its old tell stops, a new one comes.
  for (let i = 1; i <= 40; i += 1) frame([shape('safe', 0.05 + (i * FRAME) / 1.2)]);
  assert.deepEqual(stopped.map(stop => stop.family), ['burst', 'safe']);
  assert.equal(started.filter(tell => tell.family === 'safe').length, 2);
  // A pause (no frames drawn) forgets every tell, even when the same warning is drawn again after it.
  skip(0.5);
  frame([shape('safe', 0.05 + 41 / 60 / 1.2)]);
  assert.deepEqual(stopped.map(stop => stop.family), ['burst', 'safe', 'safe']);
});

test('a warning too close to its hit, or not filling, gets no tell', () => {
  const late = tellRig();
  // Drawn for the first time a tenth of a second before its hit.
  for (let i = 0; i < 8; i += 1) late.frame([shape('spot', 0.9 + i * 0.0167)]);
  assert.deepEqual(late.started, []);
  const held = tellRig();
  for (let i = 0; i < 90; i += 1) held.frame([shape('spot', 0.7)]);
  assert.deepEqual(held.started, []);
});

function runner(x: number, over: Partial<MovingFighter> = {}): MovingFighter {
  return { alive: true, faction: 'player', state: 'run', facing: 1, body: { pos: { x, y: 0 }, vel: { x: 6, y: 0 }, grounded: true }, ...over };
}

test('running fighters step once a stride, feet taking turns, and a respawn is not a stride', () => {
  const cuesOut: MotionCue[] = [];
  const motion = new MotionCues(cue => cuesOut.push(cue));
  let x = 0;
  for (let i = 0; i < 60; i += 1) {
    x += 6 * FRAME;
    motion.update([runner(x)], FRAME);
  }
  const steps = cuesOut.filter(cue => cue.kind === 'step');
  // 6 units over a second, the first stride half a stride in.
  assert.equal(steps.length, Math.floor((6 - 6 * FRAME + STRIDE * 0.5) / STRIDE));
  assert.deepEqual(steps.slice(0, 4).map(step => step.foot), [1, 0, 1, 0]);
  cuesOut.length = 0;
  motion.update([runner(x + 30)], FRAME);
  motion.update([runner(x + 30 + 0.1, { body: { pos: { x: x + 30.1, y: 3 }, vel: { x: 6, y: 0 }, grounded: false } })], FRAME);
  motion.update([runner(x + 30.2, { state: 'idle', body: { pos: { x: x + 30.2, y: 0 }, vel: { x: 0.5, y: 0 }, grounded: true } })], FRAME);
  assert.deepEqual(cuesOut, []);
});

test('a hard turn skids once per dust gap and a tumble gets up', () => {
  const out: MotionCue[] = [];
  const at: number[] = [];
  const motion = new MotionCues(cue => { out.push(cue); at.push(frameIndex); });
  let frameIndex = 0;
  let facing = 1;
  let turns = 0;
  for (; frameIndex < 60; frameIndex += 1) {
    if (frameIndex % 4 === 0) {
      facing = -facing;
      if (frameIndex > 0) turns += 1;
    }
    motion.update([runner(0, { facing, body: { pos: { x: 0, y: 0 }, vel: { x: 8 * -facing, y: 0 }, grounded: true } })], FRAME);
  }
  assert.ok(out.every(cue => cue.kind === 'skid'));
  // Turns every 4 frames, a skid at most every 18: the first turn and then one per gap.
  assert.equal(turns, 14);
  assert.deepEqual(at, [4, 24, 44]);
  for (let i = 1; i < at.length; i += 1) assert.ok((at[i]! - at[i - 1]!) * FRAME >= TURN_DUST_GAP - 1e-9);
  out.length = 0;
  at.length = 0;
  for (const state of ['landing', 'landing', 'landing', 'idle', 'idle']) {
    frameIndex += 1;
    motion.update([runner(0, { state, faction: 'enemy' })], FRAME);
  }
  assert.deepEqual(out.map(cue => [cue.kind, cue.isPlayer]), [['getUp', false]]);
  assert.deepEqual(at, [64], 'on the frame the tumble ends');
});

test('each landing and show beat picks its own sound, and every boss arrives with its own', () => {
  assert.equal(landSound(true, 3), 'tumbleThud');
  assert.equal(landSound(false, 18), 'hardLand');
  assert.equal(landSound(false, 4), 'softLand');
  assert.equal(landSound(false, 10), 'land');
  const ids: ShowCueId[] = ['splash', 'slam', 'word', 'winner', 'loss', 'dropIn'];
  for (const id of ids) assert.equal(showSounds(id, null).length, 1, id);
  assert.equal(new Set(ids.map(id => showSounds(id, null)[0])).size, ids.length);
  const arrivals = (Object.keys(BOSS_ID) as BossSound[]).map(boss => showSounds('bossArrive', boss));
  for (const arrival of arrivals) assert.equal(arrival[0], 'bossIn');
  assert.equal(new Set(arrivals.map(arrival => arrival[1])).size, 4);
  assert.deepEqual(showSounds('bossArrive', null), ['bossIn']);
  for (const id of [...ids, 'bossArrive' as const]) {
    for (const sound of showSounds(id, 'king')) assert.ok(sound in ALL_MOMENT_CUES || sound in cues, sound);
  }
});

test('bosses turn angry on their own line', () => {
  assert.equal(isAngry('golem', 0.51), false);
  assert.equal(isAngry('golem', 0.5), true);
  assert.equal(isAngry('eagle', 0.45), false);
  assert.equal(isAngry('eagle', 0.4), true);
  assert.equal(isAngry('king', 0), false, 'a beaten boss is not angry');
});

test('the count-up tick climbs and never piles up', () => {
  const ticker = new Ticker();
  const low = ticker.rate(0, 1);
  assert.equal(low, 1);
  assert.equal(ticker.rate(1, 1 + TICK_GAP / 2), null);
  const high = ticker.rate(1, 1 + TICK_GAP);
  assert.ok(high !== null && high > 2.9 && high < 3.5);
  const rates = [0, 0.25, 0.5, 0.75, 1].map((step, i) => ticker.rate(step, 2 + i));
  for (let i = 1; i < rates.length; i += 1) assert.ok(rates[i]! > rates[i - 1]!);
});

test('a crowd of one kind does not cry out on every hit, and a boss only on a solid one', () => {
  const gate = new VoiceGate();
  assert.equal(gate.allow('skeleton', 0, 1), true);
  assert.equal(gate.allow('skeleton', 0, 1 + VOICE_GAP / 2), false);
  assert.equal(gate.allow('slime', 0, 1 + VOICE_GAP / 2), true, 'each kind keeps its own gap');
  assert.equal(gate.allow('skeleton', 1, 1.001 + SOLID_VOICE_GAP), true);
  assert.equal(gate.allow('skeletonKing', 0, 5), false);
  assert.equal(gate.allow('skeletonKing', 2, 5), true);
  assert.equal(gate.allow('skeletonKing', 2, 5 + BOSS_VOICE_GAP / 2), false);
  assert.equal(gate.allow('trainingBag', 3, 9), false, 'the training bag has no voice');
});

test('every enemy, boss and ground has its sounds', () => {
  for (const def of [...ENEMIES, ...BOSSES]) {
    const voice = VOICE_OF[def.id];
    assert.ok(voice, def.id);
    assert.ok(`${voice[0]}Hurt` in VOICE_CUES && `${voice[0]}Beaten` in VOICE_CUES, def.id);
  }
  for (const ground of Object.values(GROUND)) assert.ok(`step-${ground}` in STEP_CUES, ground);
});
