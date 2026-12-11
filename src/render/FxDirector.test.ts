import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { HitEvent, KoEvent } from '../core/events';
import type { SaveSettings } from '../data/types';
import { STAGES } from '../data/stages';
import { CAM_FOV } from '../config';

// The damage-number atlas is painted on a 2D canvas; the test runner has no DOM.
const fakeContext = new Proxy({}, { get: () => () => {}, set: () => true });
(globalThis as { document?: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }),
};
const { EventBus } = await import('../core/events');
const { CameraRig } = await import('./CameraRig');
const { FxDirector, HAPTIC_GAP, HIT_TRAUMA } = await import('./fx/FxDirector');
const { DEFAULT_FX_SETTINGS } = await import('./fx/viewSettings');

const DT = 1 / 60;
const rooftop = STAGES.find((stage) => stage.id === 'rooftop')!;

function setup(settings: Partial<SaveSettings> = {}, vibrate: ((ms: number) => boolean) | null = null) {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(CAM_FOV, 16 / 9, 0.1, 500);
  const live = { ...DEFAULT_FX_SETTINGS, ...settings };
  const camera = new CameraRig(cam, { settings: () => live, seed: 1 });
  camera.setStage(rooftop);
  const player = { alive: true, body: { pos: { x: 0, y: 0 }, height: 1.8, halfW: 0.42 } };
  camera.follow([player], null, []);
  camera.update(DT);
  const bus = new EventBus();
  const fx = new FxDirector(scene, { camera, settings: () => live, localSlot: 0, bus, seed: 5, vibrate });
  return { scene, camera, bus, fx, live };
}

function hit(over: Partial<HitEvent> = {}): HitEvent {
  return {
    pos: { x: 0.5, y: 1 },
    damage: 12,
    kb: 0,
    victimIsPlayer: true,
    attackerIsPlayer: true,
    victimSlot: 1,
    attackerSlot: 0,
    victimPos: { x: 0.8, y: 0.9 },
    dir: { x: 1, y: 0 },
    tier: 1,
    launched: false,
    lethal: false,
    stopFrames: 6,
    blocked: false,
    color: 0x3ec5ff,
    ...over,
  } as HitEvent;
}

function ko(over: Partial<KoEvent> = {}): KoEvent {
  return { pos: { x: 25, y: 2 }, isPlayer: true, color: 0xff5a3e, slot: 1, stocksLeft: 1, side: 'right', dir: { x: 1, y: 0.2 }, ...over };
}

test('damage numbers follow the setting, live', () => {
  const { bus, fx, live } = setup();
  bus.emit('hit', hit({ damage: 14 }));
  fx.update(DT);
  assert.equal(fx.numbers.liveDigits(0.02), 2);
  live.damageNumbers = false;
  bus.emit('hit', hit({ damage: 14 }));
  fx.update(DT);
  assert.equal(fx.numbers.liveDigits(0.04), 2, 'a number was shown with damage numbers off');
  fx.dispose();
});

test('the phone buzzes for big hits and its own KO only, never twice within 120 ms, and only when allowed', () => {
  const buzzes: number[] = [];
  const { bus, fx, live } = setup({}, (ms) => { buzzes.push(ms); return true; });
  bus.emit('hit', hit({ tier: 1 }));
  assert.equal(buzzes.length, 0, 'a light hit buzzed');
  bus.emit('hit', hit({ tier: 2, kb: 20, victimSlot: 2, attackerSlot: 3 }));
  assert.equal(buzzes.length, 0, 'someone else\'s hit buzzed this phone');
  bus.emit('hit', hit({ tier: 2, kb: 20 }));
  assert.equal(buzzes.length, 1);
  bus.emit('hit', hit({ tier: 3, kb: 30 }));
  assert.equal(buzzes.length, 1, 'buzzed again within the gap');
  for (let t = 0; t < HAPTIC_GAP + DT; t += DT) fx.update(DT);
  bus.emit('ko', ko({ slot: 0 }));
  assert.equal(buzzes.length, 2, 'its own KO did not buzz');
  assert.ok(buzzes.every((ms) => ms > 0 && ms <= 80));
  live.haptics = false;
  for (let t = 0; t < 1; t += DT) fx.update(DT);
  bus.emit('hit', hit({ tier: 3, kb: 30, victimSlot: 0, attackerSlot: 1 }));
  assert.equal(buzzes.length, 2, 'buzzed with haptics off');
  fx.dispose();

  const quiet = setup({}, null);
  assert.doesNotThrow(() => quiet.bus.emit('hit', hit({ tier: 3, kb: 30 })));
  quiet.fx.dispose();
});

test('a hit\'s own screenShake is not counted twice, while a boss slam still shakes', () => {
  const { bus, fx, camera } = setup();
  bus.emit('hit', hit({ tier: 2, kb: 20 }));
  bus.emit('screenShake', { amount: 20 * 0.02 });
  assert.ok(Math.abs(camera.trauma - HIT_TRAUMA[2]) < 1e-9, `trauma ${camera.trauma}`);
  fx.update(DT);
  const before = camera.trauma;
  bus.emit('screenShake', { amount: 1 });
  assert.ok(camera.trauma > before + 0.3, 'a boss slam did not shake');
  fx.dispose();
});

test('effects come from a fixed pool: a flood of hits reuses it and everything is gone after its life', () => {
  const { bus, fx } = setup();
  const capacity = fx.front.capacity + fx.back.capacity;
  for (let i = 0; i < 400; i += 1) bus.emit('hit', hit({ tier: 3, kb: 30 }));
  bus.emit('ko', ko({ stocksLeft: 0 }));
  fx.update(DT);
  assert.equal(fx.front.capacity + fx.back.capacity, capacity);
  assert.ok(fx.front.liveCount(0.02) <= fx.front.capacity);
  for (let t = 0; t < 2; t += DT) fx.update(DT);
  assert.equal(fx.front.liveCount(2.1) + fx.back.liveCount(2.1), 0, 'an effect lingers after two seconds');
  assert.equal(fx.numbers.liveDigits(2.1), 0);
  fx.dispose();
});

test('a KO burst grows from a mob to a match fighter to a last stock', () => {
  const live = (size: 0 | 1 | 2): [number, number] => {
    const { fx } = setup();
    fx.koBurst({ x: 30, y: 2 }, { x: 1, y: 0 }, 0xff5a3e, size);
    const n: [number, number] = [fx.back.liveCount(0.01), fx.front.liveCount(0.01)];
    fx.dispose();
    return n;
  };
  const [mob, fighter, last] = [live(0), live(1), live(2)];
  // Behind the fighters: the streaks, a ring and the burst. In front: the debris.
  for (const layer of [0, 1]) {
    assert.ok(mob[layer]! < fighter[layer]! && fighter[layer]! < last[layer]!, `layer ${layer}: ${mob[layer]}, ${fighter[layer]}, ${last[layer]}`);
  }
});

test('the fight adds its effect meshes to the scene at once and takes them all away when it ends', () => {
  const { scene, fx } = setup();
  const meshes = scene.children.length;
  assert.equal(meshes, 4, 'back layer, front layer, shot trails and numbers');
  for (const child of scene.children) assert.equal(child.visible, true, 'a mesh hidden by visible=false is never compiled ahead');
  fx.dispose();
  assert.equal(scene.children.length, 0);
});

test('a damage number never covers the fighter: even popped in, it clears the tallest head', () => {
  for (const tier of [0, 1, 2, 3] as const) {
    const { bus, fx } = setup();
    const victimPos = { x: 0.8, y: 1.1 };
    bus.emit('hit', hit({ tier, damage: 120, kb: 30, victimPos }));
    const pos = fx.numbers.mesh.geometry.getAttribute('iPos');
    for (let i = 0; i < 3; i += 1) {
      const bottom = pos.getY(i) - (pos.getW(i) * 1.45) / 2;
      assert.ok(bottom >= victimPos.y + 1.1, `tier ${tier}: number bottom ${bottom.toFixed(2)} over a head at ${victimPos.y + 1.1}`);
    }
    fx.dispose();
  }
});

test('hit effects build up by tier: sparks in front, rings and bursts only behind for big hits', () => {
  const counts = ([0, 1, 2, 3] as const).map((tier) => {
    const { bus, fx } = setup();
    bus.emit('hit', hit({ tier, kb: tier >= 2 ? 30 : 0, damage: 4 + tier * 4 }));
    const n = { front: fx.front.liveCount(0.01), back: fx.back.liveCount(0.01) };
    fx.dispose();
    return n;
  });
  assert.equal(counts[0]!.back + counts[1]!.back, 0, 'a small hit drew a big shape');
  for (let tier = 1; tier < 4; tier += 1) {
    assert.ok(counts[tier]!.front > counts[tier - 1]!.front, `tier ${tier} front ${counts[tier]!.front}`);
  }
  assert.ok(counts[3]!.back > counts[2]!.back && counts[2]!.back > 0, `back layer ${counts[2]!.back}, ${counts[3]!.back}`);
});
