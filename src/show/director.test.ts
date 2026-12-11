import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

/**
 * A small stand-in page that counts every write the show makes, keeps each
 * element's transform and text, and answers layout reads with fixed sizes, so
 * the director can run its real code paths outside a browser.
 */
let writes = 0;
const log: string[] = [];
function wrote(what: string): void {
  writes += 1;
  log.push(what);
}

interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }

class FakeElement {
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  readonly classes = new Set<string>();
  readonly styles = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  box: Box = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  private text = '';
  private isHidden = false;
  readonly style: Record<string, unknown>;
  readonly classList = {
    add: (n: string) => { wrote(`${this.name} add ${n}`); this.classes.add(n); },
    remove: (n: string) => { wrote(`${this.name} remove ${n}`); this.classes.delete(n); },
    toggle: (n: string, force?: boolean) => {
      wrote(`${this.name} toggle ${n}`);
      const on = force ?? !this.classes.has(n);
      if (on) this.classes.add(n);
      else this.classes.delete(n);
      return on;
    },
    contains: (n: string) => this.classes.has(n),
  };

  constructor(readonly tagName: string) {
    const target: Record<string, unknown> = {
      setProperty: (key: string, value: string) => { wrote(`${this.name} style ${key}`); this.styles.set(key, value); },
    };
    this.style = new Proxy(target, {
      set: (t, key, value) => {
        wrote(`${this.name} style.${String(key)}`);
        this.styles.set(String(key), String(value));
        t[key as string] = value;
        return true;
      },
      get: (t, key) => (key === 'setProperty' ? t.setProperty : this.styles.get(String(key)) ?? ''),
    });
  }

  get name(): string {
    return `<${this.tagName}.${[...this.classes][1] ?? [...this.classes][0] ?? ''}>`;
  }
  set className(value: string) {
    wrote(`${this.name} className`);
    this.classes.clear();
    for (const n of value.split(/\s+/)) if (n) this.classes.add(n);
  }
  get className(): string {
    return [...this.classes].join(' ');
  }
  set textContent(value: string) {
    wrote(`${this.name} text "${value}"`);
    this.text = value;
  }
  get textContent(): string {
    return this.text;
  }
  set hidden(value: boolean) {
    wrote(`${this.name} hidden`);
    this.isHidden = value;
  }
  get hidden(): boolean {
    return this.isHidden;
  }
  set src(_v: string) { wrote(`${this.name} src`); }
  set alt(_v: string) { wrote(`${this.name} alt`); }
  /** Sizes for layout: 40 px per letter of its longest line, 120 px a line. */
  get offsetWidth(): number {
    return Math.max(80, ...this.allText().map((t) => t.length * 40));
  }
  get offsetHeight(): number {
    return 120 * Math.max(1, this.allText().length);
  }
  private allText(): string[] {
    const out: string[] = [];
    if (this.text) out.push(this.text);
    for (const c of this.children) if (!c.hidden) out.push(...c.allText());
    return out;
  }
  appendChild(child: FakeElement): FakeElement {
    wrote(`${this.name} append`);
    child.parent = this;
    this.children.push(child);
    return child;
  }
  remove(): void {
    wrote(`${this.name} remove`);
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  setAttribute(name: string): void {
    wrote(`${this.name} attr ${name}`);
  }
  getBoundingClientRect(): Box {
    return this.box;
  }
  querySelector(): null {
    return null;
  }
}

const uiRoot = new FakeElement('div');
/** The phone's attack button, at the right of a 1920 x 1080 view. */
const attack = new FakeElement('button');
attack.box = { left: 1600, top: 760, right: 1800, bottom: 960, width: 200, height: 200 };
let touchButtons: FakeElement[] = [];
/** HUD blocks and buttons the show must keep clear of. */
let hudBlocks: FakeElement[] = [];
(globalThis as Record<string, unknown>).document = {
  createElement: (tag: string) => new FakeElement(tag),
  getElementById: (id: string) => (id === 'ui' ? uiRoot : null),
  querySelectorAll: (sel: string) => (sel.includes('data-hud-block]') ? hudBlocks : []),
  querySelector: (sel: string) => (sel.includes('"attack"') ? touchButtons[0] ?? null : null),
};

const { ShowDirector, emptyFeed } = await import('./ShowDirector');
const { DEFAULT_FX_SETTINGS } = await import('../render/fx/viewSettings');
const { events } = await import('../core/events');
const { TOUCH_SEE_THROUGH } = await import('../input/touch');
const { showReady } = await import('./poses');
const { COUNT_END } = await import('./timeline');

type Settings = typeof DEFAULT_FX_SETTINGS;

interface TestFighter {
  alive: boolean;
  stocks: number;
  isInvulnerable: boolean;
  body: { pos: { x: number; y: number }; vel: { x: number; y: number }; height: number; halfW: number; grounded: boolean };
  rig: { setPose(pose: unknown, blend: number): void };
  def: { name: string; palette: { glow: number } };
  poses: number;
}

function fighter(x: number): TestFighter {
  const f: TestFighter = {
    alive: true, stocks: 3, isInvulnerable: false,
    body: { pos: { x, y: 0 }, vel: { x: 0, y: 0 }, height: 1.6, halfW: 0.4, grounded: true },
    rig: { setPose: () => { f.poses += 1; } },
    def: { name: 'Volt', palette: { glow: 0x28c7fa } },
    poses: 0,
  };
  return f;
}

const STAGE = {
  platforms: [{ x: 0, y: 0, w: 20, oneWay: false }],
  blast: { left: -24, right: 24, top: 18, bottom: -10 },
  respawnPoint: { x: 0, y: 8 },
  name: 'Test Stage',
};
/** Where the fight camera puts itself every frame in these tests. */
const BASE = new THREE.Vector3(0, 3, 16);

function setup(opts: { settings?: Partial<Settings>; touch?: boolean; mode?: 'ffa' | 'campaign' } = {}) {
  const settings: Settings = { ...DEFAULT_FX_SETTINGS, ...opts.settings };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
  const mode = opts.mode ?? 'ffa';
  const players = mode === 'ffa' ? [fighter(-4), fighter(4)] : [fighter(0)];
  const director = new ShowDirector({
    scene, camera, stage: STAGE, settings: () => settings, touch: opts.touch ?? false, localSlot: 0, mode,
    level: null, fighters: players.map((_, slot) => ({ slot, characterId: 'volt', nickname: '', teamId: slot + 1 })),
    totalWaves: 3, endless: false, endBeat: 2.2, respawnOffsetX: () => 0, parent: uiRoot as unknown as HTMLElement,
    viewport: () => ({ width: 1920, height: 1080 }),
  }, { portrait: () => 'p.png', characterName: () => 'Volt' });
  const feed = emptyFeed();
  feed.players = players as never;
  feed.slots = players.map(() => ({ eliminated: false, eliminationFrame: -1, respawnTimer: 0 }));
  const burst = scene.getObjectByName('show-burst')!;
  /** One view frame: the fight camera places itself, then the show runs. */
  const step = () => {
    camera.position.copy(BASE);
    director.update(1 / 60, feed);
    feed.frame += 1;
  };
  const sprites = () => uiRoot.children[uiRoot.children.length - 1]!.children;
  const visible = () => sprites().filter((s) => s.styles.get('visibility') === 'visible');
  const word = (cls: string) => sprites().find((s) => s.classes.has(cls))!;
  return { director, feed, players, camera, burst, step, sprites, visible, word, settings };
}

/** The last KO: slot 1 knocked out past the right edge, slot 0 wins, the end beat starts. */
function endFight(t: ReturnType<typeof setup>): void {
  const loser = t.players[1]!;
  loser.alive = false;
  loser.stocks = 0;
  loser.body.pos.x = 25;
  t.feed.slots = [{ eliminated: false, eliminationFrame: -1, respawnTimer: 0 }, { eliminated: true, eliminationFrame: t.feed.frame, respawnTimer: 0 }];
  t.feed.ended = true;
  t.feed.won = true;
  t.feed.endBeatLeft = 2.2;
  t.feed.placements = [0, 1];
}

function undoEnd(t: ReturnType<typeof setup>): void {
  const loser = t.players[1]!;
  loser.alive = true;
  loser.stocks = 1;
  loser.body.pos.x = 4;
  t.feed.slots = [{ eliminated: false, eliminationFrame: -1, respawnTimer: 0 }, { eliminated: false, eliminationFrame: -1, respawnTimer: 0 }];
  t.feed.ended = false;
  t.feed.won = false;
  t.feed.endBeatLeft = 0;
  t.feed.placements = [];
}

function clearDom(): void {
  for (const c of [...uiRoot.children]) c.remove();
}

test('a quiet fight makes no page writes and moves no camera for 600 steps', () => {
  clearDom();
  const t = setup({ touch: true });
  touchButtons = [];
  for (let i = 0; i < 400; i += 1) t.step();
  writes = 0;
  log.length = 0;
  for (let i = 0; i < 600; i += 1) {
    t.step();
    assert.ok(t.camera.position.equals(BASE), `camera moved at quiet step ${i}`);
  }
  assert.equal(writes, 0, `quiet steps wrote: ${log.slice(0, 6).join(', ')}`);
  assert.ok(t.burst.position.y < -1000, 'the burst stays parked');
  t.director.dispose();
});

test('the countdown voice lines play once each, on their frames', () => {
  clearDom();
  const heard: [string, number][] = [];
  const off = events.on('announce', ({ id }) => heard.push([id, t.feed.frame]));
  const t = setup();
  for (let i = 0; i < 300; i += 1) t.step();
  off();
  assert.deepEqual(heard, [['ann_3', 6], ['ann_2', 60], ['ann_1', 114], ['ann_go', 168]]);
  t.director.dispose();
});

test('rolling back the last KO takes the word, the plate, the burst and the camera look away on that frame', () => {
  clearDom();
  const t = setup();
  for (let i = 0; i < 300; i += 1) t.step();
  endFight(t);
  for (let i = 0; i < 30; i += 1) {
    t.feed.endBeatLeft = Math.max(0, 2.2 - i / 60);
    t.step();
  }
  assert.equal(t.word('sh-word').styles.get('visibility'), 'visible', 'GAME! is up');
  assert.equal(t.word('sh-word').children[0]!.textContent, 'GAME!');
  assert.ok(t.burst.position.y > -1000, 'the burst is drawn');
  assert.ok(!t.camera.position.equals(BASE), 'the camera looks at the KO');

  // The rollback: the fight holds the state from before the KO again.
  undoEnd(t);
  t.step();
  assert.notEqual(t.word('sh-word').styles.get('visibility'), 'visible', 'GAME! gone');
  assert.notEqual(t.word('sh-plate').styles.get('visibility'), 'visible', 'plate gone');
  assert.ok(t.burst.position.y < -1000, 'burst gone');
  assert.ok(t.camera.position.equals(BASE), 'camera back on the fight');
  t.director.dispose();
});

test('rolling back a cleared wave takes its word away on that frame', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  t.feed.frame = 400;
  for (let i = 0; i < 20; i += 1) t.step();
  t.feed.wavesCleared = 1;
  for (let i = 0; i < 20; i += 1) t.step();
  assert.equal(t.word('sh-word').styles.get('visibility'), 'visible', 'the wave word is up');
  assert.equal(t.word('sh-word').children[0]!.textContent, 'WAVE 2 OF 3');

  // The rollback: the wave is not cleared after all.
  t.feed.wavesCleared = 0;
  t.step();
  assert.notEqual(t.word('sh-word').styles.get('visibility'), 'visible', 'the wave word is gone');
  t.director.dispose();
});

test('the winner plate names the winner in their colour inside the end beat', () => {
  clearDom();
  const t = setup();
  for (let i = 0; i < 300; i += 1) t.step();
  endFight(t);
  t.feed.placements = [1, 0];
  t.players[1]!.alive = true;
  t.players[0]!.alive = false;
  t.feed.slots = [{ eliminated: true, eliminationFrame: t.feed.frame, respawnTimer: 0 }, { eliminated: false, eliminationFrame: -1, respawnTimer: 0 }];
  for (let i = 0; i < 132; i += 1) {
    t.feed.endBeatLeft = Math.max(0, 2.2 - i / 60);
    t.step();
  }
  const plate = t.word('sh-plate');
  assert.equal(plate.styles.get('visibility'), 'visible');
  assert.equal(plate.children[0]!.textContent, 'VOLT WINS!');
  assert.equal(plate.styles.get('--sc'), '#ff5a8a', 'player 2 pink');
  // Held on screen with nothing changing, the plate writes nothing more.
  t.feed.endBeatLeft = 0;
  t.step();
  writes = 0;
  log.length = 0;
  for (let i = 0; i < 60; i += 1) t.step();
  assert.equal(writes, 0, `a still plate wrote: ${log.slice(0, 6).join(', ')}`);
  t.director.dispose();
});

test('with reduced motion, flashes off and no shake: nothing of the show grows, flies, flashes or moves the camera', () => {
  clearDom();
  const t = setup({ settings: { reducedMotion: true, flashes: false, shakeAmount: 0 } });
  // Each time a word is up is checked on its own: a word may show again elsewhere after it has faded out.
  const transforms = new Map<string, Set<string>>();
  const scales = new Map<string, Set<string>>();
  const showings = new Map<FakeElement, number>();
  let up = new Set<FakeElement>();
  const record = () => {
    const now = new Set(t.visible());
    for (const s of up) if (!now.has(s)) showings.set(s, (showings.get(s) ?? 0) + 1);
    up = now;
    for (const s of now) {
      const key = `${s.className} (showing ${(showings.get(s) ?? 0) + 1})`;
      const tr = s.styles.get('transform') ?? '';
      const seen = transforms.get(key) ?? new Set<string>();
      seen.add(tr);
      transforms.set(key, seen);
      const size = scales.get(key) ?? new Set<string>();
      size.add(/scale\(([^)]*)\)/.exec(tr)?.[1] ?? '');
      scales.set(key, size);
    }
    assert.ok(t.camera.position.equals(BASE), `camera moved at frame ${t.feed.frame}`);
  };
  for (let i = 0; i < 300; i += 1) {
    t.step();
    record();
  }
  // A pickup taken by player 1, then the last KO and the winner.
  events.emit('powerup', { id: 'giantHammer', pos: { x: -4, y: 0.8 } });
  for (let i = 0; i < 60; i += 1) {
    t.step();
    record();
  }
  endFight(t);
  let burstGrow = -1;
  let burstSpin = -1;
  let burstStrength = 0;
  for (let i = 0; i < 132; i += 1) {
    t.feed.endBeatLeft = Math.max(0, 2.2 - i / 60);
    t.step();
    record();
    const u = (t.burst as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms;
    if (t.burst.position.y > -1000) {
      burstGrow = Math.max(burstGrow, u.uGrow!.value as number);
      burstSpin = Math.max(burstSpin, u.uSpin!.value as number);
      burstStrength = Math.max(burstStrength, u.uStrength!.value as number);
    }
  }
  // Each word sits still while it is up (none of these follow a moving fighter).
  for (const [key, seen] of transforms) assert.ok(seen.size <= 2, `${key} moved: ${[...seen].join(' / ')}`);
  for (const [key, size] of scales) assert.equal(size.size, 1, `${key} changed size: ${[...size].join(' / ')}`);
  assert.ok(scales.size >= 4, `count, card, pickup, end word and plate were all checked (${scales.size})`);
  const pickup = [...scales.keys()].filter((key) => key.includes('sh-pick'));
  assert.equal(pickup.length, 2, `the pickup name shows in the middle, then by the fighter (${pickup.join(', ')})`);
  assert.equal(burstGrow, 0, 'the burst does not grow');
  assert.equal(burstSpin, 0, 'the burst does not spin');
  assert.ok(burstStrength > 0 && burstStrength <= 0.3, `the burst is a soft tint, not a flash (${burstStrength})`);
  t.director.dispose();
});

test('the boss plate keeps the side it took when it appeared, even when the boss crosses the middle', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  t.feed.frame = 400;
  const boss = lavaGolem(7);
  t.feed.boss = boss as never;
  const xs: number[] = [];
  for (let i = 0; i < 160; i += 1) {
    boss.body.pos.x = 7 - (14 * i) / 159;
    t.step();
    const plate = t.word('sh-boss');
    if (plate.styles.get('visibility') !== 'visible') continue;
    xs.push(Number(/translate\(([-\d.]+)px/.exec(plate.styles.get('transform') ?? '')?.[1]));
  }
  assert.ok(xs.length > 100, `the plate was up (${xs.length} frames)`);
  assert.ok(xs.every((x) => x < 960), `the plate stayed on the left: ${Math.min(...xs)} to ${Math.max(...xs)}`);
  t.director.dispose();
});

function lavaGolem(x: number) {
  return {
    alive: true,
    body: { pos: { x, y: 0 }, height: 2.4, halfW: 1 },
    bossDef: { name: 'Lava Golem', title: 'King of the Deep', palette: { glow: 0xff7a2a } },
  };
}

test('the winner plate takes its own spot as the last KO word lifts away, not one pushed aside by it', () => {
  clearDom();
  const t = setup();
  for (let i = 0; i < 300; i += 1) t.step();
  endFight(t);
  let first = '';
  let both = 0;
  for (let i = 0; i < 132; i += 1) {
    t.feed.endBeatLeft = Math.max(0, 2.2 - i / 60);
    t.step();
    const word = t.word('sh-word').styles.get('visibility') === 'visible';
    const plate = t.word('sh-plate');
    if (plate.styles.get('visibility') !== 'visible') continue;
    if (word) both += 1;
    first ||= /translate\(([-\d.]+px, [-\d.]+px)\)/.exec(plate.styles.get('transform') ?? '')?.[1] ?? '';
  }
  assert.ok(both > 3, `the plate came in while the word was still lifting away (${both} frames)`);
  assert.equal(first, `960px, ${Math.round(1080 * 0.3)}px`, 'where the plate wants to be');
  t.director.dispose();
});

test('a boss that arrives during the countdown gets its plate once GO! is gone: one big word at a time', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  let both = 0;
  let plateFrom = -1;
  for (let i = 0; i < 300; i += 1) {
    if (t.feed.frame === 170) t.feed.boss = lavaGolem(7) as never;
    t.step();
    const count = t.word('sh-count').styles.get('visibility') === 'visible';
    const plate = t.word('sh-boss').styles.get('visibility') === 'visible';
    if (count && plate) both += 1;
    if (plate && plateFrom < 0) plateFrom = t.feed.frame - 1;
  }
  assert.equal(both, 0, `GO! and the boss plate were up together for ${both} frames`);
  assert.ok(plateFrom >= COUNT_END && plateFrom <= COUNT_END + 2, `the plate came in as GO! went (${plateFrom}, GO! gone at ${COUNT_END})`);
  t.director.dispose();
});

test('a wave word arriving while the boss plate is up keeps clear of it: words never land on each other', () => {
  clearDom();
  const t = setup({ mode: 'campaign', settings: { camera: 'steady' } });
  // A big fighter in the middle pushes the wave word to a side, where the plate is.
  const p = t.players[0]!;
  p.body.pos.y = -12;
  p.body.height = 32;
  t.feed.frame = 400;
  t.feed.boss = lavaGolem(7) as never;
  const box = (el: FakeElement) => {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(el.styles.get('transform') ?? '')!;
    const k = Number(m[3]);
    const x = Number(m[1]);
    const y = Number(m[2]);
    return { l: x - (el.offsetWidth * k) / 2, r: x + (el.offsetWidth * k) / 2, t: y - (el.offsetHeight * k) / 2, b: y + (el.offsetHeight * k) / 2 };
  };
  const hits: string[] = [];
  let both = 0;
  for (let i = 0; i < 160; i += 1) {
    if (t.feed.frame === 420) t.feed.wavesCleared = 1;
    t.step();
    const up = t.visible();
    const names = up.map((el) => el.className.split(' ')[1] ?? el.className);
    if (names.includes('sh-word') && names.includes('sh-boss')) both += 1;
    for (let a = 0; a < up.length; a += 1) {
      for (let b = a + 1; b < up.length; b += 1) {
        const ba = box(up[a]!);
        const bb = box(up[b]!);
        if (ba.l < bb.r && ba.r > bb.l && ba.t < bb.b && ba.b > bb.t) hits.push(`${t.feed.frame - 1} ${names[a]}/${names[b]}`);
      }
    }
  }
  assert.ok(both > 30, `the wave word and the boss plate were up together (${both} frames)`);
  assert.deepEqual(hits, [], `words landed on each other: ${hits.slice(0, 6).join(', ')}`);
  t.director.dispose();
});

test('a fighter dropping back in after a lost life starts in the ready stance, not mid tumble', () => {
  clearDom();
  const t = setup();
  for (let i = 0; i < 300; i += 1) t.step();
  const p = t.players[1]!;
  const calls: { frame: number; pose: unknown; blend: number }[] = [];
  p.rig.setPose = (pose, blend) => { calls.push({ frame: t.feed.frame, pose, blend }); };
  p.alive = false;
  for (let i = 0; i < 30; i += 1) t.step();
  assert.equal(calls.length, 0, 'nothing is posed while the fighter is out');
  p.alive = true;
  const back = t.feed.frame;
  t.step();
  assert.equal(calls.length, 1, `posed once, on the frame it is back (${calls.length})`);
  assert.equal(calls[0]!.frame, back);
  assert.equal(calls[0]!.pose, showReady(0), 'the ready stance');
  assert.equal(calls[0]!.blend, 1, 'all at once, so no tumble frame shows');
  for (let i = 0; i < 30; i += 1) t.step();
  assert.equal(calls.length, 1, 'then the fight animates it as usual');
  t.director.dispose();
});

test('a life tag waiting for the drop-in steps clear of the HUD', () => {
  clearDom();
  const t = setup();
  // A HUD block right where the drop-in point lands on screen.
  const block = new FakeElement('div');
  block.box = { left: 700, top: 100, right: 1220, bottom: 320, width: 520, height: 220 };
  hudBlocks = [block];
  t.feed.frame = 400;
  const lost = t.players[1]!;
  lost.alive = false;
  lost.stocks = 2;
  t.feed.slots = [t.feed.slots[0]!, { eliminated: false, eliminationFrame: -1, respawnTimer: 1 }];
  for (let i = 0; i < 30; i += 1) t.step();
  const tag = t.sprites().find((s) => s.classes.has('sh-life') && s.styles.get('visibility') === 'visible');
  hudBlocks = [];
  assert.ok(tag, 'the tag is up');
  const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(tag.styles.get('transform') ?? '')!;
  const x = Number(m[1]);
  const y = Number(m[2]);
  const k = Number(m[3]);
  const half = { w: (tag.offsetWidth * k) / 2, h: (tag.offsetHeight * k) / 2 };
  const clear = x + half.w <= block.box.left || x - half.w >= block.box.right || y + half.h <= block.box.top || y - half.h >= block.box.bottom;
  assert.ok(clear, `the tag at ${x}, ${y} sits on the HUD block`);
  t.director.dispose();
});

for (const crowded of [false, true]) test(`the countdown never covers the opening card${crowded ? ', even with no spot clear of the fighters' : ''}`, () => {
  clearDom();
  // A steady camera and fighters big enough to stand in every spot the number could take.
  const t = setup(crowded ? { settings: { camera: 'steady' } } : {});
  if (crowded) {
    for (const p of t.players) {
      p.body.pos.y = -12;
      p.body.height = 32;
      p.body.halfW = 30;
    }
  }
  const box = (el: FakeElement) => {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(el.styles.get('transform') ?? '')!;
    const k = Number(m[3]);
    const x = Number(m[1]);
    const y = Number(m[2]);
    return { l: x - (el.offsetWidth * k) / 2, r: x + (el.offsetWidth * k) / 2, t: y - (el.offsetHeight * k) / 2, b: y + (el.offsetHeight * k) / 2 };
  };
  const hits: string[] = [];
  let both = 0;
  for (let i = 0; i < 175; i += 1) {
    t.step();
    const card = t.word('sh-card');
    const count = t.word('sh-count');
    if (card.styles.get('visibility') !== 'visible' || count.styles.get('visibility') !== 'visible') continue;
    both += 1;
    const a = box(card);
    const b = box(count);
    if (a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t) hits.push(`${t.feed.frame - 1}`);
  }
  assert.ok(both > 60, `the number and the card were up together (${both} frames)`);
  assert.deepEqual(hits, [], `the number covered the card on frames ${hits.join(', ')}`);
  t.director.dispose();
});

test('an opening card with no room in the middle steps beside it rather than cover a button', () => {
  clearDom();
  const t = setup();
  // A button down the whole middle of the view, as the attack button is on a small phone.
  const block = new FakeElement('button');
  block.box = { left: 760, top: 0, right: 1160, bottom: 1080, width: 400, height: 1080 };
  hudBlocks = [block];
  const hits: string[] = [];
  let up = 0;
  for (let i = 0; i < 140; i += 1) {
    t.step();
    const card = t.word('sh-card');
    if (card.styles.get('visibility') !== 'visible') continue;
    up += 1;
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(card.styles.get('transform') ?? '')!;
    const x = Number(m[1]);
    const half = (card.offsetWidth * Number(m[3])) / 2;
    if (x + half > block.box.left && x - half < block.box.right) hits.push(`${t.feed.frame - 1} at ${x}`);
  }
  hudBlocks = [];
  assert.ok(up > 60, `the card was up (${up} frames)`);
  assert.deepEqual(hits, [], `the card covered the button on frames ${hits.slice(0, 4).join(', ')}`);
  t.director.dispose();
});

/** A word's drawn box, read from its transform. */
function drawnBox(el: FakeElement) {
  const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(el.styles.get('transform') ?? '')!;
  const x = Number(m[1]);
  const y = Number(m[2]);
  const k = Number(m[3]);
  return { l: x - (el.offsetWidth * k) / 2, r: x + (el.offsetWidth * k) / 2, t: y - (el.offsetHeight * k) / 2, b: y + (el.offsetHeight * k) / 2, k };
}

test('a word pops only as big as it has room for: its pop never runs over the HUD', () => {
  clearDom();
  const t = setup();
  // A HUD block just above where the count settles: room for the settled word, not for the whole pop.
  const block = new FakeElement('div');
  block.box = { left: 900, top: 200, right: 1020, bottom: 300, width: 120, height: 100 };
  hudBlocks = [block];
  const hits: string[] = [];
  let biggest = 0;
  for (let i = 0; i < 230; i += 1) {
    t.step();
    const count = t.word('sh-count');
    if (count.styles.get('visibility') !== 'visible') continue;
    const b = drawnBox(count);
    biggest = Math.max(biggest, b.k);
    const r = block.box;
    if (b.l < r.right && b.r > r.left && b.t < r.bottom && b.b > r.top) hits.push(`${t.feed.frame - 1} (scale ${b.k.toFixed(2)})`);
  }
  hudBlocks = [];
  assert.deepEqual(hits, [], `the count ran over the HUD on frames ${hits.slice(0, 4).join(', ')}`);
  assert.ok(biggest > 1.1, `it still pops where it has room (biggest ${biggest.toFixed(2)})`);
  t.director.dispose();
});

test('two life tags waiting at the same drop-in point never land on each other', () => {
  clearDom();
  const t = setup();
  t.feed.frame = 400;
  for (const p of t.players) {
    p.alive = false;
    p.stocks = 1;
  }
  t.feed.slots = t.players.map(() => ({ eliminated: false, eliminationFrame: -1, respawnTimer: 1 }));
  for (let i = 0; i < 30; i += 1) t.step();
  const tags = t.sprites().filter((s) => s.classes.has('sh-life') && s.styles.get('visibility') === 'visible');
  assert.equal(tags.length, 2, 'both tags are up');
  const a = drawnBox(tags[0]!);
  const b = drawnBox(tags[1]!);
  assert.ok(!(a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t), `the tags overlap: ${JSON.stringify(a)} and ${JSON.stringify(b)}`);
  t.director.dispose();
});

/** A fighter's body on the 1920 x 1080 view, as the fight camera sees it. */
function bodyBox(camera: THREE.PerspectiveCamera, p: TestFighter) {
  camera.updateMatrixWorld();
  const b = p.body;
  const a = new THREE.Vector3(b.pos.x - b.halfW, b.pos.y, 0).project(camera);
  const c = new THREE.Vector3(b.pos.x + b.halfW, b.pos.y + b.height, 0).project(camera);
  return { l: (a.x + 1) * 960, r: (c.x + 1) * 960, t: (1 - c.y) * 540, b: (1 - a.y) * 540 };
}

const overlaps = (a: { l: number; r: number; t: number; b: number }, b: { l: number; r: number; t: number; b: number }) =>
  a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

test('with no spot clear of every fighter, the count still keeps clear of the player\'s own fighter', () => {
  clearDom();
  const t = setup({ settings: { camera: 'steady' } });
  // Another fighter fills the whole view; the player's fighter stands right where the count would go.
  const other = t.players[1]!;
  other.body.pos.y = -12;
  other.body.height = 32;
  other.body.halfW = 30;
  const you = t.players[0]!;
  you.body.pos.x = 0;
  you.body.pos.y = 3;
  const hits: string[] = [];
  let up = 0;
  for (let i = 0; i < 215; i += 1) {
    t.step();
    const count = t.word('sh-count');
    if (count.styles.get('visibility') !== 'visible') continue;
    up += 1;
    if (overlaps(drawnBox(count), bodyBox(t.camera, you))) hits.push(`${t.feed.frame - 1}`);
  }
  assert.ok(up > 100, `the count was up (${up} frames)`);
  assert.deepEqual(hits, [], `the count covered the player's fighter on frames ${hits.slice(0, 6).join(', ')}`);
  t.director.dispose();
});

test('a boss plate with neither side clear keeps clear of the player\'s own fighter when it has room', () => {
  clearDom();
  const t = setup({ settings: { camera: 'steady' } });
  // The boss fills the right; another fighter fills the top left, a HUD block the bottom left, and
  // the player's fighter stands between them, at the height the plate would like.
  const boss = lavaGolem(12);
  boss.body.pos.y = -12;
  boss.body.height = 32;
  const other = t.players[1]!;
  other.body.pos.x = -6;
  other.body.pos.y = 5.2;
  other.body.height = 20;
  other.body.halfW = 3;
  const you = t.players[0]!;
  you.body.pos.x = -6;
  you.body.pos.y = 3;
  const block = new FakeElement('div');
  block.box = { left: 0, top: 560, right: 900, bottom: 1080, width: 900, height: 520 };
  hudBlocks = [block];
  t.feed.frame = 400;
  t.feed.boss = boss as never;
  const hits: string[] = [];
  let up = 0;
  for (let i = 0; i < 160; i += 1) {
    t.step();
    const plate = t.word('sh-boss');
    if (plate.styles.get('visibility') !== 'visible') continue;
    up += 1;
    if (overlaps(drawnBox(plate), bodyBox(t.camera, you))) hits.push(`${t.feed.frame - 1}`);
  }
  hudBlocks = [];
  assert.ok(up > 30, `the plate was up (${up} frames)`);
  assert.deepEqual(hits, [], `the plate covered the player's fighter on frames ${hits.slice(0, 6).join(', ')}`);
  t.director.dispose();
});

test('a boss plate that has been read leaves when its spot is taken, rather than jump across the screen', () => {
  clearDom();
  const t = setup();
  t.feed.frame = 400;
  t.feed.boss = lavaGolem(7) as never;
  const up = () => t.word('sh-boss').styles.get('visibility') === 'visible';
  const wall = new FakeElement('div');
  wall.box = { left: 0, top: 0, right: 1920, bottom: 1080, width: 1920, height: 1080 };
  // Early on, a taken spot only moves it.
  for (let i = 0; i < 18; i += 1) t.step();
  assert.ok(up(), 'the plate is up');
  hudBlocks = [wall];
  for (let i = 0; i < 25; i += 1) t.step();
  assert.ok(up(), 'not yet read: it stays up');
  hudBlocks = [];
  for (let i = 0; i < 40; i += 1) t.step();
  assert.ok(up(), 'still up at 1.4 s');
  // Read: the spot is taken and it leaves, and stays gone.
  hudBlocks = [wall];
  let cut = -1;
  for (let i = 0; i < 25 && cut < 0; i += 1) {
    t.step();
    if (!up()) cut = t.feed.frame - 1;
  }
  assert.ok(cut > 0, 'it left');
  hudBlocks = [];
  for (let i = 0; i < 25; i += 1) {
    t.step();
    assert.ok(!up(), `it stays gone (frame ${t.feed.frame - 1})`);
  }
  // Taken back to before it left: it is up again on that frame.
  t.feed.frame = cut - 10;
  t.step();
  assert.ok(up(), 'up again after the rewind');
  t.director.dispose();
});

test('once the card is gone, "1" and GO! sit at their own height, full size', () => {
  clearDom();
  const t = setup();
  const sizes = new Map<number, number>();
  const heights = new Map<number, number>();
  for (let i = 0; i < 215; i += 1) {
    t.step();
    const frame = t.feed.frame - 1;
    // Settled moments: the middle of "1" and of GO!, after their pop and before they leave.
    if (frame === 140 || frame === 200) {
      const count = t.word('sh-count');
      const tr = count.styles.get('transform') ?? '';
      sizes.set(frame, Number(/scale\(([-\d.]+)\)/.exec(tr)?.[1]));
      heights.set(frame, Number(/translate\([-\d.]+px, ([-\d.]+)px\)/.exec(tr)?.[1]));
    }
  }
  // Nothing is in their way here, so they sit where they want to: 36% down the view.
  assert.equal(heights.get(140), Math.round(1080 * 0.36), `"1" sits at ${heights.get(140)}`);
  assert.equal(heights.get(200), Math.round(1080 * 0.36), `GO! sits at ${heights.get(200)}`);
  assert.equal(sizes.get(140), 1, `"1" is drawn at ${sizes.get(140)}`);
  assert.ok(Math.abs(sizes.get(200)! - 1) < 0.01, `GO! is drawn at ${sizes.get(200)}`);
  t.director.dispose();
});

test('a new count word takes a fresh spot: "1" does not keep the spot "2" was pushed to', () => {
  clearDom();
  const t = setup({ settings: { camera: 'steady' } });
  const p = t.players[0]!;
  const where = () => {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(t.word('sh-count').styles.get('transform') ?? '')!;
    return { x: Number(m[1]), y: Number(m[2]) };
  };
  let twoAt = { x: 0, y: 0 };
  for (let i = 0; i < 145; i += 1) {
    const frame = t.feed.frame;
    // While "2" is up, a fighter stands where the count wants to be; it is gone before "1".
    if (frame === 60) {
      p.body.pos.x = 0;
      p.body.pos.y = 4;
    }
    if (frame === 112) p.body.pos.y = -40;
    t.step();
    if (frame === 100) twoAt = where();
  }
  const oneAt = where();
  assert.notDeepEqual(twoAt, { x: 960, y: Math.round(1080 * 0.36) }, `"2" was pushed off its spot (${JSON.stringify(twoAt)})`);
  assert.deepEqual(oneAt, { x: 960, y: Math.round(1080 * 0.36) }, `"1" is back where the count wants to be (${JSON.stringify(oneAt)})`);
  t.director.dispose();
});

test('a big fighter in the middle: "1" and GO! stand beside it at full size', () => {
  clearDom();
  const t = setup({ mode: 'campaign', settings: { camera: 'steady' } });
  const p = t.players[0]!;
  p.body.pos.y = -12;
  p.body.height = 32;
  // The fighter's box on screen, as the show sees it (body, plus a quarter of its height of reach).
  t.camera.position.copy(BASE);
  t.camera.updateMatrixWorld();
  const reach = p.body.height * 0.25;
  const v = new THREE.Vector3(p.body.pos.x - p.body.halfW - reach, 0, 0).project(t.camera);
  const left = (v.x + 1) * 960;
  v.set(p.body.pos.x + p.body.halfW + reach, 0, 0).project(t.camera);
  const right = (v.x + 1) * 960;
  const seen = new Map<number, { x: number; w: number; scale: number }>();
  for (let i = 0; i < 215; i += 1) {
    t.step();
    const frame = t.feed.frame - 1;
    if (frame === 140 || frame === 200) {
      const count = t.word('sh-count');
      const tr = count.styles.get('transform') ?? '';
      const m = /translate\(([-\d.]+)px, [-\d.]+px\).*scale\(([-\d.]+)\)/.exec(tr)!;
      seen.set(frame, { x: Number(m[1]), w: count.offsetWidth, scale: Number(m[2]) });
    }
  }
  for (const [frame, c] of seen) {
    assert.ok(Math.abs(c.scale - 1) < 0.01, `frame ${frame}: drawn at ${c.scale}`);
    const l = c.x - (c.w * c.scale) / 2;
    const r = c.x + (c.w * c.scale) / 2;
    assert.ok(r <= left || l >= right, `frame ${frame}: ${l}..${r} is beside the fighter at ${left}..${right}`);
    assert.ok(l >= 0 && r <= 1920, `frame ${frame}: on screen`);
  }
  assert.equal(seen.size, 2);
  t.director.dispose();
});

test('a phone button goes see-through only while a fighter is behind it, writing only on the change', () => {
  clearDom();
  touchButtons = [attack];
  const t = setup({ touch: true });
  for (let i = 0; i < 300; i += 1) t.step();
  assert.equal(attack.classes.has(TOUCH_SEE_THROUGH), false);
  // Put player 2 where the attack button is drawn.
  const p = t.players[1]!;
  const v = new THREE.Vector3();
  let best = 0;
  let bestD = Infinity;
  for (let x = -20; x <= 20; x += 0.05) {
    t.camera.position.copy(BASE);
    t.camera.updateMatrixWorld();
    v.set(x, 0.8, 0).project(t.camera);
    const d = Math.abs((v.x + 1) * 960 - 1700);
    if (d < bestD) { bestD = d; best = x; }
  }
  p.body.pos.x = best;
  v.set(best, 0, 0).project(t.camera);
  const screenY = (1 - v.y) * 540;
  attack.box = { left: 1600, top: screenY - 150, right: 1800, bottom: screenY + 50, width: 200, height: 200 };
  for (let i = 0; i < 31; i += 1) t.step();
  assert.equal(attack.classes.has(TOUCH_SEE_THROUGH), true, 'see-through while behind it');
  writes = 0;
  log.length = 0;
  for (let i = 0; i < 60; i += 1) t.step();
  assert.equal(log.filter((l) => l.includes(TOUCH_SEE_THROUGH)).length, 0, 'no rewrite while it stays');
  p.body.pos.x = 4;
  t.step();
  assert.equal(attack.classes.has(TOUCH_SEE_THROUGH), false, 'solid again the frame they leave');
  t.director.dispose();
  touchButtons = [];
});
