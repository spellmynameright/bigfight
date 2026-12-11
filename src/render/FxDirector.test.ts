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
const { FxDirector, HAPTIC_GAP } = await import('./fx/FxDirector');
const { DEFAULT_FX_SETTINGS } = await import('./fx/viewSettings');
const { COLOR_ON_PLAYER, COLOR_ON_MOB } = await import('../combat/DamageNumbers');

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

test('a number on any fighter is red, on a mob orange, and a ring-out gold on either', () => {
  const fill = (hex: number) => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  const drawn = (over: Partial<HitEvent>) => {
    const { bus, fx } = setup();
    bus.emit('hit', hit({ damage: 7, ...over }));
    fx.update(DT);
    const c = fx.numbers.mesh.geometry.getAttribute('iColor');
    const out = new THREE.Color(c.getX(0), c.getY(0), c.getZ(0));
    fx.dispose();
    return out;
  };
  const same = (a: THREE.Color, b: THREE.Color, what: string) =>
    assert.ok(Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 1e-4, `${what}: drew ${a.getHexString()}, want ${b.getHexString()}`);
  same(drawn({ victimIsPlayer: true, victimSlot: 1 }), fill(COLOR_ON_PLAYER), 'a hit on the other fighter');
  same(drawn({ victimIsPlayer: true, victimSlot: 0, attackerSlot: 1 }), fill(COLOR_ON_PLAYER), 'a hit on this device\'s fighter');
  same(drawn({ victimIsPlayer: false, victimSlot: -1 }), fill(COLOR_ON_MOB), 'a hit on a mob');
  const gold = drawn({ victimIsPlayer: false, victimSlot: -1, tier: 3 });
  assert.ok(gold.r > 0.9 && gold.g > 0.5 && gold.b < 0.1, `a ring-out hit drew ${gold.getHexString()}`);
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

test('the sim\'s screenShake amounts drive the camera, and a hit or a KO adds no shake of its own', () => {
  const { bus, fx, camera } = setup();
  bus.emit('hit', hit({ tier: 0, damage: 3, kb: 4 }));
  bus.emit('hit', hit({ tier: 1, damage: 7, kb: 9 }));
  bus.emit('hit', hit({ tier: 2, kb: 20 }));
  bus.emit('hit', hit({ tier: 3, kb: 40, lethal: true }));
  bus.emit('ko', ko({ stocksLeft: 0 }));
  bus.emit('hit', hit({ blocked: true, tier: 0, kb: 0, damage: 0 }));
  assert.equal(camera.shaking, 0, 'an effect shook the camera on its own');
  bus.emit('screenShake', { amount: 20 * 0.02 });
  assert.equal(camera.shaking, 0.4, 'a launching hit\'s amount did not reach the camera');
  bus.emit('screenShake', { amount: 1.35 });
  assert.equal(camera.shaking, 1.35, 'a KO\'s amount did not reach the camera');
  bus.emit('screenShake', { amount: 0.08 });
  assert.equal(camera.shaking, 1.35, 'a weaker jolt cut a stronger one short');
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
  assert.equal(fx.front.liveCount(2.1) + fx.back.liveCount(2.1) + fx.edgeBack.liveCount(2.1) + fx.edgeFront.liveCount(2.1), 0, 'an effect lingers after two seconds');
  assert.equal(fx.numbers.liveDigits(2.1), 0);
  fx.dispose();
});

test('a KO burst grows from a mob to a match fighter to a last stock', () => {
  const live = (size: 0 | 1 | 2): [number, number] => {
    const { fx } = setup();
    fx.koBurst({ x: 30, y: 2 }, { x: 1, y: 0 }, 0xff5a3e, size);
    const n: [number, number] = [fx.edgeBack.liveCount(0.01), fx.edgeFront.liveCount(0.01)];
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
  assert.equal(meshes, 6, "back layer, front layer, shot trails, the knock-out burst's two layers and numbers");
  for (const child of scene.children) assert.equal(child.visible, true, 'a mesh hidden by visible=false is never compiled ahead');
  fx.dispose();
  assert.equal(scene.children.length, 0);
});

test('a damage number lands on the victim\'s head, on the frame of the hit', () => {
  for (const tier of [0, 1, 2, 3] as const) {
    for (const [victimPos, victimTop] of [[{ x: 0.8, y: 0.9 }, 1.8], [{ x: -3, y: 2.6 }, 4.2], [{ x: 2, y: 1.1 }, undefined]] as const) {
      const { bus, fx } = setup();
      bus.emit('hit', hit({ tier, damage: 3, kb: tier >= 2 ? 30 : 0, victimPos, ...(victimTop === undefined ? {} : { victimTop }) }));
      const pos = fx.numbers.mesh.geometry.getAttribute('iPos');
      const top = victimTop ?? victimPos.y + 0.9;
      const height = 2 * (top - victimPos.y);
      // The head is the top fifth of the body: the number rests on it, over the victim's middle. Its
      // lower edge is inside the head and its middle above it, so the face stays clear.
      const lower = pos.getY(0) - pos.getW(0) / 2;
      assert.ok(Math.abs(pos.getX(0) - victimPos.x) < 1e-6, `tier ${tier}: number at x ${pos.getX(0)}, victim at ${victimPos.x}`);
      assert.ok(lower <= top && lower >= top - height * 0.2, `tier ${tier}: number's lower edge at ${lower.toFixed(2)}, head ${(top - height * 0.2).toFixed(2)} to ${top}`);
      assert.ok(pos.getY(0) > top, `tier ${tier}: number's middle at ${pos.getY(0).toFixed(2)}, over the face below ${top}`);
      fx.dispose();
    }
  }
});

test('hit bursts land on the victim\'s edge: small in front for light hits, and only behind the bodies for launches and ring-outs', () => {
  const counts = ([0, 1, 2, 3] as const).map((tier) => {
    const { bus, fx } = setup();
    bus.emit('hit', hit({ tier, kb: tier >= 2 ? 30 : 0, damage: 4 + tier * 4 }));
    const n = { front: fx.front.liveCount(0.01), back: fx.back.liveCount(0.01) };
    fx.dispose();
    return n;
  });
  assert.equal(counts[0]!.front, 1, 'a light hit is one small burst in front');
  assert.equal(counts[1]!.front, 1, 'a strong hit is one small burst in front');
  assert.equal(counts[2]!.front + counts[3]!.front, 0, 'a launch or a ring-out drew over the bodies');
  for (let tier = 1; tier < 4; tier += 1) {
    assert.ok(counts[tier]!.back > counts[tier - 1]!.back, `tier ${tier} back ${counts[tier]!.back}`);
  }
});

test('a ring-out has body: smoke thrown back toward the stage, a scorch that stays after, all sized by the launch', async () => {
  const { Shape } = await import('./fx/FxField');
  const { fxTime } = await import('./fx/fxClock');
  const burst = (kb: number | null) => {
    const { bus, fx } = setup();
    const made: { shape: number; x: number; vx: number; w1: number; life: number; color: number }[] = [];
    const spawn = fx.edgeBack.spawn.bind(fx.edgeBack);
    fx.edgeBack.spawn = (spec, now) => {
      made.push({ shape: spec.shape, x: spec.x, vx: spec.vx, w1: Math.abs(spec.w1), life: spec.life, color: spec.color });
      spawn(spec, now);
    };
    if (kb !== null) bus.emit('hit', hit({ victimSlot: 1, kb, launched: true }));
    bus.emit('ko', ko({ slot: 1, dir: { x: 1, y: 0 } }));
    const puffs = made.filter((m) => m.shape === Shape.Dust);
    const jagged = made.filter((m) => m.shape === Shape.Jagged);
    const scorch = jagged.reduce((a, m) => (m.life > a.life ? m : a));
    const ring = made.find((m) => m.shape === Shape.Ring)!;
    return { fx, puffs, scorch, others: made.filter((m) => m !== scorch), ring, now: fxTime() };
  };
  const soft = burst(16);
  const hard = burst(40);
  const fell = burst(null);
  // Smoke puffs, every one moving back into the stage (the KO went right, so they move left).
  assert.ok(hard.puffs.length >= 7, `${hard.puffs.length} puffs`);
  for (const p of hard.puffs) assert.ok(p.vx < 0, `a puff moving ${p.vx}`);
  // A harder launch: more smoke, a wider ring, a bigger scorch.
  assert.ok(hard.puffs.length > soft.puffs.length, `${hard.puffs.length} puffs against ${soft.puffs.length}`);
  assert.ok(hard.ring.w1 > soft.ring.w1 * 1.5, `ring ${hard.ring.w1} against ${soft.ring.w1}`);
  assert.ok(hard.scorch.w1 > soft.scorch.w1 * 1.5, `scorch ${hard.scorch.w1} against ${soft.scorch.w1}`);
  // Out with no launch (a fall): between the two.
  assert.ok(fell.ring.w1 > soft.ring.w1 && fell.ring.w1 < hard.ring.w1, `fall ring ${fell.ring.w1}`);
  // The scorch is dark and outlasts everything else the burst made.
  const longest = Math.max(...hard.others.map((m) => m.life));
  assert.ok(hard.scorch.life >= longest + 0.5, `scorch ${hard.scorch.life}s, the rest at most ${longest}s`);
  assert.ok(new THREE.Color(hard.scorch.color).getHSL({ h: 0, s: 0, l: 0 }).l < 0.2, 'the scorch is dark');
  // The burst starts on the view's edge; the scorch lies inside it, toward the stage, where it shows.
  assert.ok(hard.scorch.x < hard.ring.x - 0.5, `scorch at ${hard.scorch.x}, the edge at ${hard.ring.x}`);
  // After the rest has gone the scorch is still there, then it goes too.
  for (let t = 0; t < longest + 0.05; t += DT) hard.fx.update(DT);
  assert.ok(hard.fx.edgeBack.liveCount(fxTime()) >= 1, 'the scorch stays after the rest');
  for (let t = 0; t < hard.scorch.life; t += DT) hard.fx.update(DT);
  assert.equal(hard.fx.edgeBack.liveCount(fxTime()), 0, 'then it has gone');
  for (const b of [soft, hard, fell]) b.fx.dispose();
});

test('a hit is a bold colour as the eye sees it, even from a pale team colour, so it holds on a snowy sky', async () => {
  const { Shape } = await import('./fx/FxField');
  const { bus, fx } = setup();
  const made: { shape: number; color: number }[] = [];
  for (const field of [fx.front, fx.back]) {
    const spawn = field.spawn.bind(field);
    field.spawn = (spec, now) => {
      made.push({ shape: spec.shape, color: spec.color });
      spawn(spec, now);
    };
  }
  // A pale sky blue, a pale pink and a deep navy: each drawn at a mid lightness, strongly coloured.
  for (const color of [0x9fdcff, 0xffc4d8, 0x10205a]) {
    made.length = 0;
    bus.emit('hit', hit({ tier: 3, color }));
    const shapes = made.filter((m) => m.shape === Shape.Star || m.shape === Shape.Ring);
    assert.ok(shapes.length >= 2, 'a burst and a ring');
    for (const m of shapes) {
      const hsl = new THREE.Color(m.color).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
      assert.ok(hsl.l >= 0.44 && hsl.l <= 0.59, `${color.toString(16)}: lightness ${hsl.l.toFixed(2)} on screen`);
      assert.ok(hsl.s >= 0.84, `${color.toString(16)}: saturation ${hsl.s.toFixed(2)} on screen`);
    }
  }
  fx.dispose();
});

test('a knock-out burst stays where it was drawn on screen while the camera travels away, then lets go', () => {
  const { bus, camera, fx } = setup();
  const player = { alive: true, body: { pos: { x: 0, y: 0 }, height: 1.8, halfW: 0.42 } };
  const made: { x: number; y: number }[] = [];
  const spawn = fx.edgeBack.spawn.bind(fx.edgeBack);
  fx.edgeBack.spawn = (spec, now) => {
    made.push({ x: spec.x, y: spec.y });
    spawn(spec, now);
  };
  bus.emit('ko', ko({ slot: 1, dir: { x: 1, y: 0 } }));
  fx.update(DT);
  const ring = made[1]!;
  const at = (v: { left: number; right: number; bottom: number; top: number }, x: number, y: number) =>
    [(x - v.left) / (v.right - v.left), (y - v.bottom) / (v.top - v.bottom)];
  const shift = fx['edgeMaterial'].uniforms.uShift!.value as THREE.Vector2;
  const start = at(camera.viewRect(), ring.x + shift.x, ring.y + shift.y);
  assert.ok(start[0]! > 0 && start[0]! < 1 && start[1]! > 0 && start[1]! < 1, `drawn inside the screen at ${start}`);
  // The camera goes off to a fighter far to the left for a second.
  player.body.pos.x = -12;
  let moved = 0;
  for (let i = 0; i < 60; i += 1) {
    camera.follow([player], null, []);
    camera.update(DT);
    fx.update(DT);
    const now = at(camera.viewRect(), ring.x + shift.x, ring.y + shift.y);
    moved = Math.max(moved, Math.abs(shift.x));
    assert.ok(Math.abs(now[0]! - start[0]!) < 1e-9 && Math.abs(now[1]! - start[1]!) < 1e-9, `frame ${i}: the burst moved on screen from ${start} to ${now}`);
  }
  assert.ok(moved > 2, `the camera did travel (the burst was carried ${moved.toFixed(2)})`);
  for (let t = 0; t < 2.2; t += DT) fx.update(DT);
  assert.equal(shift.x, 0, 'once the burst has gone its layers are back in place');
  fx.dispose();
});
