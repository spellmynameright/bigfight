import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { HitEvent, KoEvent } from '../core/events';
import type { SaveSettings, StageTheme } from '../data/types';
import { STAGES } from '../data/stages';
import { CAM_FOV } from '../config';
import { CHARACTERS } from '../data/characters';
import { hitstopFrames } from '../combat/HitResolver';

// The damage-number atlas is painted on a 2D canvas; the test runner has no DOM.
const fakeContext = new Proxy({}, { get: () => () => {}, set: () => true });
(globalThis as { document?: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }),
};
const { EventBus } = await import('../core/events');
const { CameraRig } = await import('./CameraRig');
const { FxDirector, HAPTIC_GAP, MARK_LIFE, MARK_WIDTH } = await import('./fx/FxDirector');
const { thumbZones, touchLayout } = await import('../input/touchLayout');
const { DEFAULT_FX_SETTINGS } = await import('./fx/viewSettings');
const { COLOR_ON_PLAYER, COLOR_ON_MOB } = await import('../combat/DamageNumbers');

const DT = 1 / 60;
const { fxTime: fxTimeNow } = await import('./fx/fxClock');
const rooftop = STAGES.find((stage) => stage.id === 'rooftop')!;

function setup(settings: Partial<SaveSettings> = {}, vibrate: ((ms: number) => boolean) | null = null, surface?: StageTheme) {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(CAM_FOV, 16 / 9, 0.1, 500);
  const live = { ...DEFAULT_FX_SETTINGS, ...settings };
  const camera = new CameraRig(cam, { settings: () => live, seed: 1 });
  camera.setStage(rooftop);
  const player = { alive: true, body: { pos: { x: 0, y: 0 }, height: 1.8, halfW: 0.42 } };
  camera.follow([player], null, []);
  camera.update(DT);
  const bus = new EventBus();
  const fx = new FxDirector(scene, { camera, settings: () => live, localSlot: 0, bus, seed: 5, vibrate, surface });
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
  // The scorch lies in the middle of the burst, where it shows.
  assert.equal(hard.scorch.x, hard.ring.x, `scorch at ${hard.scorch.x}, the ring at ${hard.ring.x}`);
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

/** Screens a burst is drawn on: a desk at 1920 by 1080, and two phones held sideways with their controls. */
const SCREENS = [
  { name: '1920x1080', w: 1920, h: 1080, touch: false },
  { name: '844x390', w: 844, h: 390, touch: true },
  { name: '667x375', w: 667, h: 375, touch: true },
] as const;
/** Ways out of the stage: the sides, the top, the bottom, and up past each top corner. */
const WAYS_OUT = [
  { pos: { x: 40, y: 3 }, dir: { x: 1, y: 0.15 } },
  { pos: { x: -40, y: 3 }, dir: { x: -1, y: 0.15 } },
  { pos: { x: 2, y: 30 }, dir: { x: 0.1, y: 1 } },
  { pos: { x: 1, y: -25 }, dir: { x: 0, y: -1 } },
  { pos: { x: 30, y: 25 }, dir: { x: 0.7, y: 0.7 } },
  { pos: { x: -30, y: 25 }, dir: { x: -0.7, y: 0.7 } },
] as const;

function screenSetup(screen: (typeof SCREENS)[number]) {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(CAM_FOV, screen.w / screen.h, 0.1, 500);
  const zones = thumbZones(touchLayout({ width: screen.w, height: screen.h, safe: { left: 0, top: 0, right: 0, bottom: 0 }, scale: 1, statusBottom: 0 }), screen.w, screen.h);
  const camera = new CameraRig(cam, { settings: () => DEFAULT_FX_SETTINGS, seed: 1, touch: screen.touch, thumbs: screen.touch ? () => zones : undefined });
  camera.setStage(rooftop);
  const player = { alive: true, body: { pos: { x: 0, y: 0 }, height: 1.8, halfW: 0.42 } };
  camera.follow([player], null, []);
  for (let i = 0; i < 120; i += 1) camera.update(DT);
  const bus = new EventBus();
  const fx = new FxDirector(scene, { camera, settings: () => DEFAULT_FX_SETTINGS, localSlot: 0, bus, seed: 5, vibrate: null });
  return { camera, bus, fx };
}

interface Drawn { shape: number; x: number; y: number; vx: number; vy: number; gravity: number; rot: number; w0: number; h0: number; w1: number; h1: number; life: number }

/** Records every shape a layer is given. */
function record(fields: { spawn: (spec: Drawn, now: number) => void }[]): Drawn[] {
  const made: Drawn[] = [];
  for (const field of fields) {
    const spawn = field.spawn.bind(field);
    field.spawn = (spec, now) => {
      made.push({ ...spec });
      spawn(spec, now);
    };
  }
  return made;
}

/**
 * Points over everything a burst draws, through each shape's life: round shapes at their middle and
 * around their edge at that age's size, streaks along their length. Each shape counts the same.
 */
async function footprint(made: Drawn[]): Promise<{ x: number; y: number }[]> {
  const { Shape } = await import('./fx/FxField');
  const points: { x: number; y: number }[] = [];
  for (const m of made) {
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const t = m.life * f;
      const grow = 1 - (1 - f) ** 3;
      const cx = m.x + m.vx * t;
      const cy = m.y + m.vy * t - 0.5 * m.gravity * t * t;
      const w = Math.abs(m.w0 + (m.w1 - m.w0) * grow);
      const h = Math.abs(m.h0 + (m.h1 - m.h0) * grow);
      if (m.shape === Shape.Streak) {
        for (let i = -2; i <= 2; i += 1) points.push({ x: cx + Math.cos(m.rot) * (w / 4) * i, y: cy + Math.sin(m.rot) * (w / 4) * i });
        continue;
      }
      points.push({ x: cx, y: cy });
      for (let a = 0; a < 8; a += 1) points.push({ x: cx + Math.cos((a * Math.PI) / 4) * w / 2, y: cy + Math.sin((a * Math.PI) / 4) * h / 2 });
    }
  }
  return points;
}

test('a ring-out burst is drawn inside the picture and clear of the cards, as one shape, on a desk and on phones', async () => {
  const { Shape } = await import('./fx/FxField');
  let worst = 1;
  for (const screen of SCREENS) {
    for (const way of WAYS_OUT) {
      for (const [size, strength] of [[1, 0.7], [1, 1.3], [2, 1.3]] as const) {
        const { camera, fx } = screenSetup(screen);
        const made = record([fx.edgeBack, fx.edgeFront] as never);
        fx.koBurst(way.pos, way.dir, 0x3ec5ff, size, strength);
        const v = camera.viewRect();
        const points = await footprint(made);
        const at = { x: 0, y: 0 };
        let inside = 0;
        let clear = 0;
        for (const p of points) {
          if (p.x >= v.left && p.x <= v.right && p.y >= v.bottom && p.y <= v.top) inside += 1;
          camera.safePoint(p.x, p.y, at);
          if (Math.abs(at.x - p.x) < 1e-6 && Math.abs(at.y - p.y) < 1e-6) clear += 1;
        }
        const label = `${screen.name}, out along (${way.dir.x}, ${way.dir.y}), size ${size} at ${strength}`;
        const share = inside / points.length;
        worst = Math.min(worst, share);
        assert.ok(share >= 0.95, `${label}: ${(share * 100).toFixed(1)}% of it in the picture`);
        assert.ok(clear / points.length >= 0.9, `${label}: ${((clear / points.length) * 100).toFixed(1)}% of it clear of the cards and thumbs`);
        // One shape: nothing it draws strays far from its ring, and the ring is a fair part of the picture.
        const ring = made.find((m) => m.shape === Shape.Ring)!;
        const r = ring.w1 / 2;
        for (const p of points) assert.ok(Math.hypot(p.x - ring.x, p.y - ring.y) <= 2.6 * r, `${label}: a piece ${Math.hypot(p.x - ring.x, p.y - ring.y).toFixed(2)} from the middle, ring ${r.toFixed(2)}`);
        const share2 = ring.w1 / (v.top - v.bottom);
        assert.ok(share2 >= 0.14 && share2 <= 0.36, `${label}: the ring is ${(share2 * 100).toFixed(0)}% of the view's height`);
        fx.dispose();
      }
    }
  }
  assert.ok(worst > 0.95, `worst ${worst}`);
});

test('an ordinary enemy out of the stage gets a small, quick mark inside the picture, and the burst is left to bigger moments', async () => {
  for (const screen of SCREENS) {
    for (const way of WAYS_OUT) {
      const { bus, camera, fx } = screenSetup(screen);
      const made = record([fx.back, fx.front] as never);
      const edge = record([fx.edgeBack, fx.edgeFront] as never);
      bus.emit('ko', ko({ ...way, slot: -1, isPlayer: false, stocksLeft: 0, color: 0xffc23e, kind: 'skeleton' }));
      const label = `${screen.name}, out along (${way.dir.x}, ${way.dir.y})`;
      assert.equal(edge.length, 0, `${label}: an enemy drew the big burst`);
      assert.ok(made.length >= 2, `${label}: ${made.length} shapes`);
      const v = camera.viewRect();
      const points = await footprint(made);
      const { Shape } = await import('./fx/FxField');
      const ring = made.find((m) => m.shape === Shape.Ring)!;
      const cx = ring.x;
      const cy = ring.y;
      const at = { x: 0, y: 0 };
      for (const p of points) {
        assert.ok(p.x >= v.left && p.x <= v.right && p.y >= v.bottom && p.y <= v.top, `${label}: a piece at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}) is off the picture`);
        camera.safePoint(p.x, p.y, at);
        assert.ok(Math.hypot(at.x - p.x, at.y - p.y) < 1e-6, `${label}: a piece is under the cards or thumbs`);
      }
      // No bigger than a fighter (1.8 tall): every piece within MARK_WIDTH / 2 of the middle.
      assert.ok(MARK_WIDTH <= 1.8);
      for (const p of points) assert.ok(Math.hypot(p.x - cx, p.y - cy) <= MARK_WIDTH / 2 + 1e-6, `${label}: a piece ${Math.hypot(p.x - cx, p.y - cy).toFixed(2)} from the middle`);
      // Gone within 0.3 s.
      assert.ok(MARK_LIFE <= 0.3);
      for (const m of made) assert.ok(m.life <= 0.3, `${label}: a piece lasts ${m.life}s`);
      for (let t = 0; t < 0.3; t += DT) fx.update(DT);
      assert.equal(fx.back.liveCount(fxTimeNow()) + fx.front.liveCount(fxTimeNow()) + fx.edgeBack.liveCount(fxTimeNow()), 0, `${label}: still on screen at 0.3 s`);
      fx.dispose();
    }
  }
});

test("the last enemy of a wave out of the stage gets the big burst, when the wave ends the next frame", async () => {
  const { Shape } = await import('./fx/FxField');
  const run = (cleared: number | null) => {
    const { bus, fx } = screenSetup(SCREENS[0]);
    const edge = record([fx.edgeBack, fx.edgeFront] as never);
    bus.emit('ko', ko({ slot: -1, isPlayer: false, stocksLeft: 0, color: 0xffc23e, dir: { x: 1, y: 0.15 }, pos: { x: 40, y: 3 } }));
    for (let frame = 1; frame <= 4; frame += 1) {
      if (frame === cleared) bus.emit('waveCleared', { wave: 1, totalWaves: 3 });
      fx.update(DT);
    }
    const ring = edge.find((m) => m.shape === Shape.Ring);
    fx.dispose();
    return ring;
  };
  const fighter = (() => {
    const { bus, fx } = screenSetup(SCREENS[0]);
    const edge = record([fx.edgeBack] as never);
    bus.emit('ko', ko({ slot: 1, stocksLeft: 1, dir: { x: 1, y: 0.15 }, pos: { x: 40, y: 3 } }));
    fx.dispose();
    return edge.find((m) => m.shape === Shape.Ring)!;
  })();
  // The wave hears its last enemy is gone on the next frame: the burst comes then, as big as a fighter's.
  const last = run(1);
  assert.ok(last, 'the last enemy of the wave got no burst');
  assert.ok(last.w1 >= fighter.w1 * 0.95, `its ring ${last.w1.toFixed(2)}, a fighter's ${fighter.w1.toFixed(2)}`);
  assert.ok(run(2), 'a wave ending two frames on is still that enemy\'s');
  // A wave that ends later was not ended by that ring-out, and an ordinary one gets none.
  assert.equal(run(4), undefined, 'a wave ending four frames later gave an old ring-out the burst');
  assert.equal(run(null), undefined, 'an ordinary enemy got the big burst');
});

test('a held swing has just its attached stroke while a bare combo still gets an arc', () => {
  const { bus, fx } = setup();
  const hit = { pos: { x: 0, y: 1 }, weapon: false, isPlayer: true, slot: 0, facing: 1 as const,
    color: 0xffdd33, combo: 2, windup: 0.1 };
  bus.emit('attackStart', { ...hit, heldSweep: true });
  bus.emit('shoot', { pos: hit.pos, kind: 'slash', color: 0x22ddff });
  assert.equal(fx.back.liveCount(fxTimeNow() + 0.11), 0);
  bus.emit('attackStart', hit);
  assert.equal(fx.back.liveCount(fxTimeNow() + 0.11), 1);
  fx.dispose();
});

test('ranged attacks mark the actual release, never a melee sweep during windup', () => {
  const { bus, fx } = setup();
  const pos = { x: 0, y: 1 };
  bus.emit('attackStart', { pos, weapon: true, isPlayer: true, slot: 0, facing: 1, color: 0xffdd33,
    projectile: true, combo: 0, windup: 0.1 });
  assert.equal(fx.back.liveCount(fxTimeNow() + 0.11), 0);
  bus.emit('shoot', { pos, kind: 'bolt', color: 0x22ddff });
  assert.equal(fx.back.liveCount(fxTimeNow() + 0.02), 1);
  assert.equal(fx.back.liveCount(fxTimeNow() + 0.2), 0);
  fx.dispose();
});

test('hard landings kick up material in every arena, with only dust in reduced motion', () => {
  for (const theme of new Set(STAGES.map((stage) => stage.theme))) {
    for (const reducedMotion of [true, false]) {
      const { bus, fx } = setup({ reducedMotion }, null, theme);
      bus.emit('land', { pos: { x: 0, y: 0 }, speed: 22, hard: true, isPlayer: true });
      assert.equal(fx.front.liveCount(fxTimeNow() + 0.02), 2);
      assert.equal(fx.back.liveCount(fxTimeNow() + 0.02), reducedMotion ? 0 : 6, theme);
      assert.equal(fx.back.liveCount(fxTimeNow() + 0.8), 0);
      fx.dispose();
    }
  }
});

test('a three-hit string keeps each damage number legible through the last impact', () => {
  for (const { combo } of CHARACTERS) {
    const intervals = combo.slice(0, 2).map((move, i) =>
      hitstopFrames(move.damage) + Math.round((move.active + combo[i + 1]!.windup) / DT) + move.linkFrames!);
    const { bus, fx } = setup();
    try {
      bus.emit('hit', hit({ damage: 3 }));
      for (const frames of intervals) {
        for (let i = 0; i < frames; i++) fx.update(DT);
        bus.emit('hit', hit({ damage: 4 }));
      }
      const pos = fx.numbers.mesh.geometry.getAttribute('iPos');
      for (let i = 1; i < 3; i++) {
        const dx = Math.abs(pos.getX(i) - pos.getX(i - 1));
        assert.ok(dx > pos.getW(i), 'consecutive numbers overlap after ' + intervals[i - 1] + ' frames');
      }
    } finally { fx.dispose(); }
  }
});

test('vertical hits leave the space between the fighters clear on either side', () => {
  for (const side of [-1, 1] as const) {
    const { bus, fx } = setup();
    bus.emit('hit', hit({ damage: 6, numberSide: side, victimPos: { x: 0, y: 1 } }));
    const pos = fx.numbers.mesh.geometry.getAttribute('iPos');
    assert.ok(pos.getX(0) * side > .7);
    fx.dispose();
  }
});

test('a blade and its wave landing on the same tick have separate damage numbers', () => {
  const { bus, fx } = setup();
  try {
    fx.update(DT);
    bus.emit('hit', hit({ damage: 13 }));
    bus.emit('hit', hit({ damage: 6 }));
    const pos = fx.numbers.mesh.geometry.getAttribute('iPos');
    assert.ok(Math.abs(pos.getX(2) - pos.getX(0)) > pos.getW(0), 'wave covers blade damage');
  } finally { fx.dispose(); }
});
