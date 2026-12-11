import assert from 'node:assert/strict';
import test from 'node:test';
import { events, type HitEvent, type HitTier } from '../core/events';
import type { InputDevice } from './device';
import { FightHaptics, PAD_RUMBLE, TICK_MS } from './haptics';

function hit(over: Partial<HitEvent> = {}): HitEvent {
  return {
    pos: { x: 0, y: 0 },
    damage: 8,
    kb: 4,
    victimIsPlayer: true,
    attackerIsPlayer: true,
    victimSlot: 1,
    attackerSlot: 0,
    victimPos: { x: 0, y: 0 },
    dir: { x: 1, y: 0 },
    tier: 0 as HitTier,
    launched: false,
    lethal: false,
    stopFrames: 4,
    blocked: false,
    victimGrounded: true,
    color: 0xffffff,
    ...over,
  };
}

function rig(device: InputDevice, haptics = true) {
  const ticks: number[] = [];
  const rumbles: number[][] = [];
  let clock = 0;
  const h = new FightHaptics({
    slot: 0,
    settings: () => ({ haptics }),
    vibrate: (ms) => ticks.push(ms),
    rumble: (i, s, w, ms) => rumbles.push([i, s, w, ms]),
    device: () => device,
    padIndex: () => 2,
    now: () => clock,
  });
  return { ticks, rumbles, h, step: (s: number) => (clock += s) };
}

test('your own hit landing ticks the phone once, briefly', () => {
  const { ticks, h, step } = rig('touch');
  events.emit('hit', hit());
  assert.deepEqual(ticks, [TICK_MS]);
  step(1);
  events.emit('hit', hit({ tier: 1 }));
  assert.deepEqual(ticks, [TICK_MS, TICK_MS]);
  h.dispose();
});

test('no tick for hits you take, blocked hits, big hits the effects already buzz, or with haptics off', () => {
  const { ticks, h, step } = rig('touch');
  events.emit('hit', hit({ attackerSlot: 1, victimSlot: 0 }));
  step(1);
  events.emit('hit', hit({ blocked: true, damage: 0 }));
  step(1);
  events.emit('hit', hit({ tier: 2 }));
  assert.deepEqual(ticks, []);
  h.dispose();
  const off = rig('touch', false);
  events.emit('hit', hit());
  assert.deepEqual(off.ticks, []);
  off.h.dispose();
});

test('hits in one quick burst tick once', () => {
  const { ticks, h, step } = rig('touch');
  events.emit('hit', hit());
  step(0.03);
  events.emit('hit', hit());
  assert.equal(ticks.length, 1);
  h.dispose();
});

test('on a pad every tier rumbles the pad in your hands', () => {
  const { ticks, rumbles, h, step } = rig('pad');
  for (const tier of [0, 1, 2, 3] as HitTier[]) {
    events.emit('hit', hit({ tier }));
    step(1);
  }
  assert.deepEqual(ticks, []);
  assert.deepEqual(rumbles, PAD_RUMBLE.map(([s, w, ms]) => [2, s, w, ms]));
  h.dispose();
});

test('keyboard players feel nothing', () => {
  const { ticks, rumbles, h } = rig('keys');
  events.emit('hit', hit());
  assert.deepEqual([ticks, rumbles], [[], []]);
  h.dispose();
});
