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
      removeProperty: (key: string) => { wrote(`${this.name} style -${key}`); this.styles.delete(key); },
    };
    this.style = new Proxy(target, {
      set: (t, key, value) => {
        wrote(`${this.name} style.${String(key)}`);
        this.styles.set(String(key), String(value));
        t[key as string] = value;
        return true;
      },
      get: (t, key) => (key === 'setProperty' || key === 'removeProperty' ? t[key] : this.styles.get(String(key)) ?? ''),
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
  set innerHTML(_v: string) { wrote(`${this.name} html`); }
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
  /** A 2D canvas that draws nothing (the tired drops paint their picture on one). */
  getContext(): unknown {
    const context: object = new Proxy({}, { get: () => () => context, set: () => true });
    return context;
  }
}

const uiRoot = new FakeElement('div');
/** The phone's attack button, at the right of a 1920 x 1080 view. */
const attack = new FakeElement('button');
attack.box = { left: 1600, top: 760, right: 1800, bottom: 960, width: 200, height: 200 };
let touchButtons: FakeElement[] = [];
/** The phone's resting stick, when a test draws one. */
let touchStick: FakeElement | null = null;
/** HUD blocks and buttons the show must keep clear of. */
let hudBlocks: FakeElement[] = [];
/** The fighters' HUD cards, one per slot. */
let hudCards: FakeElement[] = [];
(globalThis as Record<string, unknown>).document = {
  createElement: (tag: string) => new FakeElement(tag),
  getElementById: (id: string) => (id === 'ui' ? uiRoot : null),
  querySelectorAll: (sel: string) => (sel.includes('data-hud-block]') ? hudBlocks : sel.includes('data-hud-block="card"]') ? hudCards : []),
  querySelector: (sel: string) => (sel.includes('"attack"') ? touchButtons[0] ?? null : sel.includes('.tc-stick') ? touchStick : null),
};

const ShowDirectorModule = await import('./ShowDirector');
const { CLOSE_GROUND, ShowDirector, emptyFeed } = ShowDirectorModule;
const { CLOSE_FILL, CLOSE_NEAR } = await import('./shots');
const { SLOT_COLORS } = await import('../ui/hud/readouts');
const { DEFAULT_FX_SETTINGS } = await import('../render/fx/viewSettings');
const { events } = await import('../core/events');
const { TOUCH_SEE_THROUGH } = await import('../input/touch');
const { showReady } = await import('./poses');
const { COUNT_END, END_ARRIVE_AT, LOSS_WORDS_AT, PLATE_AT, SPLASH_GONE, WINNER_AT, YOU_BACK_SECONDS, YOU_START_SECONDS } = await import('./timeline');

type Settings = typeof DEFAULT_FX_SETTINGS;

interface TestFighter {
  state?: string;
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

function setup(opts: {
  trackAction?: boolean;
  settings?: Partial<Settings>; touch?: boolean; mode?: 'ffa' | 'campaign'; characters?: string[]; skins?: string[]; shots?: string[];
  /** Where each fighter starts (default two at -4 and 4 in a versus fight, one at 0 in the campaign). */
  xs?: number[];
} = {}) {
  const settings: Settings = { ...DEFAULT_FX_SETTINGS, ...opts.settings };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
  const mode = opts.mode ?? 'ffa';
  const players = (opts.xs ?? (mode === 'ffa' ? [-4, 4] : [0])).map(fighter);
  const director = new ShowDirector({
    trackAction: opts.trackAction,
    scene, camera, stage: STAGE, settings: () => settings, touch: opts.touch ?? false, localSlot: 0, mode,
    level: null, fighters: players.map((_, slot) => ({ slot, characterId: opts.characters?.[slot] ?? 'volt', nickname: '', teamId: slot + 1, skin: opts.skins?.[slot] })),
    totalWaves: 3, endless: false, endBeat: 2.2, respawnOffsetX: () => 0, parent: uiRoot as unknown as HTMLElement,
    viewport: () => ({ width: 1920, height: 1080 }),
  }, {
    fighterShot: (id, skin) => {
      opts.shots?.push(`${id}:${skin ?? ''}`);
      return 'f.png';
    },
    bossShot: () => 'b.png',
    characterName: (id) => id.charAt(0).toUpperCase() + id.slice(1),
  });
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
  return { director, feed, players, camera, burst, step, sprites, visible, word, settings, scene };
}

/** The last KO: slot 1 knocked out past the right edge, slot 0 wins, the end beat starts. */
function endFight(t: ReturnType<typeof setup>): void {
  const loser = t.players[1]!;
  // The fight sends the ring-out as the fighter leaves, before it hides them.
  events.emit('ko', { pos: { x: 25, y: 2 }, isPlayer: true, color: loser.def.palette.glow, slot: 1, stocksLeft: 0, side: 'right', dir: { x: 1, y: 0 } } as never);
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

test('with reduced motion, flashes off and no shake: nothing of the show grows, flies or flashes, and the camera only cuts once to the winner', () => {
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
    if (!t.feed.ended) assert.ok(t.camera.position.equals(BASE), `camera moved at frame ${t.feed.frame}`);
    else cams.add(t.camera.position.toArray().map((n) => n.toFixed(4)).join(','));
  };
  /** Where the camera stood in the end beat: the fight's own, then one cut to the close shot. */
  const cams = new Set<string>();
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
    const cut = i >= Math.round(END_ARRIVE_AT * 60);
    assert.equal(t.camera.position.equals(BASE), !cut, `${cut ? 'cut to the winner' : 'the fight\'s own view'} at beat frame ${i}`);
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
  assert.equal(cams.size, 2, `the camera cut once and held (${[...cams].join(' / ')})`);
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

test('the winner plate comes only once the last KO word has gone: one big word at a time, at its own spot', () => {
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
  assert.equal(both, 0, `the plate never shares the screen with the word (${both} frames)`);
  assert.equal(first, `960px, ${Math.round(1080 * 0.2)}px`, 'where the line wants to be: across the top, with the card under it');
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
  // A tall fighter in the middle pushes the wave word to a side, where the plate is.
  const p = t.players[0]!;
  p.body.pos.y = -3;
  p.body.height = 14;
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
  p.isInvulnerable = true;
  const back = t.feed.frame;
  t.step();
  assert.equal(calls.length, 1, `posed once, on the frame it is back (${calls.length})`);
  assert.equal(calls[0]!.frame, back);
  assert.equal(calls[0]!.pose, showReady(0), 'the ready stance');
  assert.equal(calls[0]!.blend, 1, 'all at once, so no tumble frame shows');
  for (let i = 0; i < 30; i += 1) t.step();
  assert.equal(calls.length, 1, 'then the fight animates it as usual');
  // Back because its knockout was rolled back, not respawned: it keeps the pose it had.
  p.alive = false;
  p.isInvulnerable = false;
  t.step();
  p.alive = true;
  t.step();
  assert.equal(calls.length, 1, 'a rolled back knockout is not a drop-in');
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

/** The splash's box at 1920 x 1080: 4% in from each side, from 27% to 84% down. */
const SPLASH_BOX = { l: 1920 * 0.04, r: 1920 * 0.96, t: 1080 * 0.27, b: 1080 * 0.84 };

for (const crowded of [false, true]) test(`the countdown never lands on the opening splash${crowded ? ', even with no spot clear of the fighters' : ''}`, () => {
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
    const splash = t.word('sh-splash');
    const count = t.word('sh-count');
    if (splash.styles.get('visibility') !== 'visible' || count.styles.get('visibility') !== 'visible') continue;
    both += 1;
    const b = box(count);
    const a = SPLASH_BOX;
    if (a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t) hits.push(`${t.feed.frame - 1}`);
  }
  assert.ok(both > 60, `the number and the splash were up together (${both} frames)`);
  assert.deepEqual(hits, [], `the number covered the splash on frames ${hits.join(', ')}`);
  t.director.dispose();
});

test('the splash is built once with its pictures, is up from the start and gone before "1", and is never drawn again', () => {
  clearDom();
  const t = setup();
  const splash = t.word('sh-splash');
  const shown: number[] = [];
  log.length = 0;
  for (let i = 0; i < 400; i += 1) {
    t.step();
    if (splash.styles.get('visibility') === 'visible') shown.push(t.feed.frame - 1);
  }
  assert.equal(shown[0], 2, 'up on the first frame of the opening');
  assert.equal(shown[shown.length - 1], 101, 'gone at frame 102, before "1" at 114');
  assert.equal(shown.length, 100, 'up the whole time between');
  assert.deepEqual(log.filter((w) => w.includes(' src') || w.includes(' append')), [], 'no picture is made and nothing is built once the fight is running');
  t.director.dispose();
});

test("the splash's middle lines shrink where they stand as they leave, never rising into the count over them", () => {
  clearDom();
  const t = setup();
  const splash = t.word('sh-splash');
  const all = (el: FakeElement): FakeElement[] => [el, ...el.children.flatMap(all)];
  const moved: string[] = [];
  let shrank = false;
  for (let i = 0; i < 120; i += 1) {
    t.step();
    for (const el of all(splash)) {
      const look = el.styles.get('transform') ?? '';
      if (!look.startsWith('scale(')) continue;
      if (look !== /^scale\([\d.]+\)$/.exec(look)?.[0]) moved.push(`${t.feed.frame - 1} ${look}`);
      if (t.feed.frame > 90 && Number(/scale\(([\d.]+)\)/.exec(look)![1]) < 1) shrank = true;
    }
  }
  assert.deepEqual(moved, [], 'a middle line moved as it left');
  assert.ok(shrank, 'the middle lines shrink as they leave');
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

test('a boss plate with neither side clear is not shown, rather than sit over anyone', () => {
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
  let up = 0;
  for (let i = 0; i < 160; i += 1) {
    t.step();
    if (t.word('sh-boss').styles.get('visibility') === 'visible') up += 1;
  }
  hudBlocks = [];
  assert.equal(up, 0, `the plate was up over the fight for ${up} frames`);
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
  // Early on, a taken spot only moves it: the boss is right of the middle, so the plate sits on the
  // left, and a block over the left sends it to the right.
  const half = new FakeElement('div');
  half.box = { left: 0, top: 0, right: 960, bottom: 1080, width: 960, height: 1080 };
  for (let i = 0; i < 18; i += 1) t.step();
  assert.ok(up(), 'the plate is up');
  assert.ok(drawnBox(t.word('sh-boss')).r < 960, 'on the left, away from the boss');
  hudBlocks = [half];
  for (let i = 0; i < 25; i += 1) t.step();
  assert.ok(up(), 'not yet read: it stays up');
  assert.ok(drawnBox(t.word('sh-boss')).l > 960, 'on the right now');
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

test('the boss plate leaves on the first frame the boss draws a warning, and stays gone: nothing is over the fight once it acts', () => {
  clearDom();
  const t = setup();
  t.feed.frame = 400;
  t.feed.boss = lavaGolem(7) as never;
  const up = () => t.word('sh-boss').styles.get('visibility') === 'visible';
  for (let i = 0; i < 30; i += 1) t.step();
  assert.ok(up(), 'the plate is up while the boss only arrives');
  // The boss draws where its first hit will land (sent before the show's frame, as the fight does).
  events.emit('warningMarks', { shapes: [], count: 1 } as never);
  t.step();
  assert.ok(!up(), 'it left on the frame the warning was drawn');
  for (let i = 0; i < 60; i += 1) {
    t.step();
    assert.ok(!up(), `it stays gone after the warning (frame ${t.feed.frame - 1})`);
  }
  t.director.dispose();
});

test('the boss plate never sits over a wave enemy', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  t.feed.frame = 400;
  t.feed.boss = lavaGolem(7) as never;
  // Enemies up where the plate would sit on the side away from the boss, and on the boss's side too.
  const mobs = [-10, -8, -6, -4, 4, 6, 8].map((x) => {
    const mob = fighter(x);
    mob.body.pos.y = 5;
    mob.body.height = 3;
    return mob;
  });
  const hits: string[] = [];
  for (const withMobs of [false, true]) {
    t.feed.frame = 400;
    t.feed.mobs = withMobs ? mobs as never : [];
    let up = 0;
    for (let i = 0; i < 120; i += 1) {
      t.step();
      const plate = t.word('sh-boss');
      if (plate.styles.get('visibility') !== 'visible') continue;
      up += 1;
      if (withMobs && mobs.some((mob) => overlaps(drawnBox(plate), bodyBox(t.camera, mob)))) hits.push(`${t.feed.frame - 1}`);
    }
    if (!withMobs) assert.ok(up > 60, `with no enemies the plate is up where they would stand (${up} frames)`);
  }
  assert.deepEqual(hits, [], `the plate was over an enemy on frames ${hits.slice(0, 6).join(', ')}`);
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

test('a phone button fades over an enemy, any part of the boss and a warning mark, and comes back when each leaves', async () => {
  const { WarningLayer, WarningList } = await import('../render/warningMarks');
  clearDom();
  touchButtons = [attack];
  const t = setup({ touch: true });
  for (let i = 0; i < 300; i += 1) t.step();
  attack.box = { left: 1600, top: 600, right: 1800, bottom: 800, width: 200, height: 200 };
  for (let i = 0; i < 31; i += 1) t.step();
  assert.equal(attack.classes.has(TOUCH_SEE_THROUGH), false, 'solid with nothing behind it');
  // The point on the fight's plane drawn at the button's middle.
  const camera = t.camera;
  const at = () => {
    const near = new THREE.Vector3(1700 / 960 - 1, 1 - 700 / 540, 0.5).unproject(camera);
    const dir = near.sub(camera.position).normalize();
    const k = -camera.position.z / dir.z;
    return { x: camera.position.x + dir.x * k, y: camera.position.y + dir.y * k };
  };
  // The see-through is worked out on every other frame: two frames are always enough.
  const faded = (why: string) => {
    t.step();
    t.step();
    assert.equal(attack.classes.has(TOUCH_SEE_THROUGH), true, why);
  };
  const solid = (why: string) => {
    t.step();
    t.step();
    assert.equal(attack.classes.has(TOUCH_SEE_THROUGH), false, why);
  };
  // A wave enemy under the button.
  let p = at();
  const mob = { alive: true, body: { pos: { x: p.x, y: p.y - 0.3 }, halfW: 0.3, height: 0.6 } };
  t.feed.mobs = [mob as never];
  faded('faded over an enemy');
  t.feed.mobs = [];
  solid('back when the enemy has gone');
  // A boss whose body is far off, with a wing reaching under the button.
  p = at();
  const group = new THREE.Group();
  const wing = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.2));
  wing.position.set(p.x, p.y, 0);
  group.add(wing);
  // A hidden part parked far away never counts.
  const parked = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  parked.position.set(0, -1e4, 0);
  parked.visible = false;
  group.add(parked);
  t.feed.boss = {
    alive: true, bossId: 'giantEagle', state: 'idle', group,
    bossDef: { name: 'EAGLE', title: '', palette: { glow: 0xffffff } },
    body: { pos: { x: p.x - 12, y: 0 }, halfW: 1, height: 2, grounded: true },
    rig: { setPose() {} },
  } as never;
  faded('faded over the boss\'s wing');
  wing.visible = false;
  solid('back when only a hidden part is there');
  t.feed.boss = null;
  // A warning mark drawn under the button, then put away.
  p = at();
  const layer = new WarningLayer('test-marks');
  const list = new WarningList();
  list.add('zone', p.x, p.y, 0.8, 0.8);
  layer.draw(list, 1 / 60, true);
  faded('faded over a warning mark');
  layer.hide();
  solid('back when the mark is gone');
  layer.dispose();
  t.director.dispose();
  touchButtons = [];
  attack.box = { left: 1600, top: 760, right: 1800, bottom: 960, width: 200, height: 200 };
});

test('a warning mark drawn under a page box is found there, and not once it is put away', async () => {
  const { WarningLayer, WarningList } = await import('../render/warningMarks');
  const t = setup();
  for (let i = 0; i < 300; i += 1) t.step();
  // The point on the fight's plane drawn at (400, 200) on the page.
  const near = new THREE.Vector3(400 / 960 - 1, 1 - 200 / 540, 0.5).unproject(t.camera);
  const dir = near.sub(t.camera.position).normalize();
  const k = -t.camera.position.z / dir.z;
  const x = t.camera.position.x + dir.x * k;
  const y = t.camera.position.y + dir.y * k;
  assert.equal(t.director.marksOver(350, 150, 450, 250), false, 'nothing there yet');
  const layer = new WarningLayer('test-marks');
  const list = new WarningList();
  list.add('zone', x, y, 0.6, 0.6);
  layer.draw(list, 1 / 60, true);
  assert.equal(t.director.marksOver(350, 150, 450, 250), true, 'the mark is under the box');
  assert.equal(t.director.marksOver(1500, 800, 1700, 900), false, 'not under a box elsewhere');
  list.reset();
  layer.draw(list, 1 / 60, true);
  assert.equal(t.director.marksOver(350, 150, 450, 250), false, 'gone once the attack draws nothing');
  list.add('zone', x, y, 0.6, 0.6);
  layer.draw(list, 1 / 60, true);
  assert.equal(t.director.marksOver(350, 150, 450, 250), true, 'back when drawn again');
  layer.hide();
  assert.equal(t.director.marksOver(350, 150, 450, 250), false, 'gone once put away');
  layer.dispose();
  t.director.dispose();
});

/** Every show cue heard, with the fight frame it was sent on. */
function listenCues(t: () => ReturnType<typeof setup>) {
  const heard: [string, number][] = [];
  const off = events.on('showCue', ({ id }) => heard.push([id, t().feed.frame]));
  return { heard, off };
}

/** Steps through a fight's end beat, `frames` view frames of it, from `from` frames in. */
function runBeat(t: ReturnType<typeof setup>, frames: number, from = 0): void {
  for (let i = from; i < from + frames; i += 1) {
    t.feed.endBeatLeft = Math.max(0, 2.2 - i / 60);
    t.step();
  }
}

test('the held end shot is still: a shake running as the fight ends has left the camera by the time it arrives', () => {
  clearDom();
  const t = setup();
  while (t.feed.frame < 300) t.step();
  endFight(t);
  // The fight camera shakes every frame, as a ring-out's slam does: a turn and a kick.
  const shake = { pitch: 0.03, yaw: -0.02, roll: 0.04, kx: 0.5, ky: -0.4 };
  const shaken = () => {
    t.camera.rotation.set(shake.pitch, shake.yaw, shake.roll);
    t.camera.position.set(BASE.x + shake.kx, BASE.y + shake.ky, BASE.z);
  };
  const turns: number[] = [];
  const at: THREE.Vector3[] = [];
  for (let i = 0; i < 120; i += 1) {
    t.feed.endBeatLeft = Math.max(0, 2.2 - i / 60);
    // The fight camera places itself shaken, then the show runs.
    shaken();
    t.director.update(1 / 60, t.feed);
    t.feed.frame += 1;
    const r = t.camera.rotation;
    turns.push(Math.abs(r.x) + Math.abs(r.y) + Math.abs(r.z));
    at.push(t.camera.position.clone());
  }
  assert.ok(turns[0]! > 0.05, `the shake is there as the fight ends (${turns[0]!.toFixed(3)})`);
  const arrived = Math.ceil(END_ARRIVE_AT * 60) + 1;
  for (let i = arrived; i < turns.length; i += 1) {
    assert.ok(turns[i]! < 1e-9, `frame ${i} of the end beat: the held shot is still turned by ${turns[i]!.toExponential(2)}`);
    assert.ok(at[i]!.distanceTo(at[arrived]!) < 1e-6, `frame ${i}: the held shot moved ${at[i]!.distanceTo(at[arrived]!).toExponential(2)}`);
  }
  // On the way in, the turn only ever fades.
  for (let i = 1; i < arrived; i += 1) assert.ok(turns[i]! <= turns[i - 1]! + 1e-9, `frame ${i}: the turn grew on the way in`);
  t.director.dispose();
});

test('every show moment sends its cue once, on the frame it lands', () => {
  clearDom();
  let t!: ReturnType<typeof setup>;
  const cues = listenCues(() => t);
  t = setup();
  while (t.feed.frame < 300) t.step();
  t.feed.wavesCleared = 1;
  while (t.feed.frame < 400) t.step();
  const lost = t.players[1]!;
  lost.alive = false;
  lost.stocks = 2;
  while (t.feed.frame < 420) t.step();
  lost.alive = true;
  lost.isInvulnerable = true;
  while (t.feed.frame < 500) t.step();
  t.feed.boss = lavaGolem(7) as never;
  while (t.feed.frame < 600) t.step();
  t.feed.boss = null;
  endFight(t);
  runBeat(t, 140);
  cues.off();
  assert.deepEqual(cues.heard, [
    ['splash', 10],
    ['slam', 168],
    ['word', 300],
    ['dropIn', 420],
    ['bossArrive', 500],
    ['slam', 600],
    ['ringOut', 600],
    ['winner', 600 + Math.round(PLATE_AT * 60)],
  ]);
  t.director.dispose();
});

test('a moment rolled back and played again on the same frame is not cued twice; one moved to a new frame is', () => {
  clearDom();
  let t!: ReturnType<typeof setup>;
  t = setup();
  while (t.feed.frame < 300) t.step();
  const cues = listenCues(() => t);
  endFight(t);
  runBeat(t, 20);
  // The rollback: the KO is undone for a frame, then the replay brings it back on the frame it had.
  undoEnd(t);
  t.step();
  endFight(t);
  runBeat(t, 40, 21);
  const replayed = [...cues.heard];
  // A replay that lands the KO on a later frame is a new moment.
  undoEnd(t);
  t.step();
  endFight(t);
  runBeat(t, 10);
  cues.off();
  const winner = 300 + Math.round(PLATE_AT * 60);
  assert.deepEqual(replayed, [['slam', 300], ['ringOut', 300], ['winner', winner]], 'the same KO is cued once');
  assert.deepEqual(cues.heard, [['slam', 300], ['ringOut', 300], ['winner', winner], ['slam', 362], ['ringOut', 362]]);
  t.director.dispose();
});

test('cues go through the event bus, so a resim (the bus muted) sends none', () => {
  clearDom();
  let t!: ReturnType<typeof setup>;
  const cues = listenCues(() => t);
  t = setup();
  events.setSuppressed(true);
  try {
    while (t.feed.frame < 300) t.step();
    endFight(t);
    runBeat(t, 140);
  } finally {
    events.setSuppressed(false);
  }
  cues.off();
  assert.deepEqual(cues.heard, []);
  t.director.dispose();
});

test('a lost fight gets its beat: kind words, the player\'s own card, and one loss cue', () => {
  clearDom();
  let t!: ReturnType<typeof setup>;
  t = setup({ mode: 'campaign' });
  while (t.feed.frame < 300) t.step();
  const cues = listenCues(() => t);
  t.players[0]!.alive = false;
  t.players[0]!.stocks = 0;
  t.feed.ended = true;
  t.feed.won = false;
  runBeat(t, 132);
  cues.off();
  const plate = t.word('sh-plate');
  assert.equal(plate.styles.get('visibility'), 'visible');
  assert.equal(plate.children[0]!.textContent, 'SO CLOSE!');
  assert.equal(plate.children[1]!.textContent, 'YOU KEEP YOUR LOOT');
  assert.ok(plate.classes.has('is-wait'), 'drawn as the kind words, not a win');
  const panel = t.word('sh-winpanel');
  assert.equal(panel.styles.get('visibility'), 'visible', 'the player\'s card is up');
  assert.deepEqual(panel.children.map((c) => c.hidden), [false]);
  assert.deepEqual(cues.heard, [['loss', 300 + Math.round(LOSS_WORDS_AT * 60)]]);
  t.director.dispose();
});

test('the winner stands large in the world for their moment, confetti in their colour, still there as the beat ends', () => {
  clearDom();
  const t = setup();
  while (t.feed.frame < 300) t.step();
  endFight(t);
  const confetti = t.director['confetti'].points;
  const k = 2 * Math.tan(THREE.MathUtils.degToRad(t.camera.fov) / 2);
  const winner = t.players[0]!;
  let live = 0;
  let first = -1;
  let tall = 0;
  let cardShown = false;
  for (let i = 0; i < 132; i += 1) {
    runBeat(t, 1, i);
    if (confetti.position.y > -1000) {
      live += 1;
      if (first < 0) first = i;
    }
    if (i === 110) {
      // The winner's height as a share of the view, and where the camera looks.
      tall = winner.body.height / (t.camera.position.z * k);
      assert.ok(Math.abs(t.camera.position.x - winner.body.pos.x) < 0.05, `the camera is on the winner (${t.camera.position.x})`);
    }
    if (i >= 90 && t.word('sh-winpanel').styles.get('visibility') === 'visible') cardShown = true;
  }
  assert.equal(first, Math.round(WINNER_AT * 60), 'the confetti starts with the winner\'s moment');
  assert.ok(live >= 60, `the confetti flies for a beat (${live} frames)`);
  runBeat(t, 1, 132);
  assert.ok(confetti.position.y > -1000, 'the frame carried into results keeps the settled confetti');
  assert.equal(confetti.material.uniforms.uFloor!.value.x, -confetti.position.y, 'on the floor the winner stands on');
  assert.equal(confetti.material.uniforms.uColor!.value.getHex(), 0x28c7fa, 'in player 1\'s colour');
  // The fight camera stood back with the winner a tenth of the view tall; the winner's moment takes them past a third.
  assert.ok(tall > 0.35, `the winner fills the view (${tall.toFixed(2)} of its height)`);
  assert.equal(cardShown, false, 'the fighter is the picture: no card over the close shot');
  t.director.dispose();
});

test('in the close shot the end line stands over the winner, never on them, and the winner stays clear of the HUD', () => {
  const box = (el: FakeElement) => {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(el.styles.get('transform') ?? '')!;
    const k = Number(m[3]);
    const y = Number(m[2]);
    return { t: y - (el.offsetHeight * k) / 2, b: y + (el.offsetHeight * k) / 2 };
  };
  // The HUD cards along the bottom (a desktop), along the top (a phone), or a tall block over the line as well.
  for (const hud of ['bottom', 'top', 'both', 'hidden'] as const) {
    clearDom();
    const t = setup();
    const low = new FakeElement('div');
    low.box = { left: 640, top: 940, right: 1280, bottom: 1060, width: 640, height: 120 };
    const high = new FakeElement('div');
    high.box = { left: 200, top: 10, right: 1720, bottom: 260, width: 1520, height: 250 };
    // Touch buttons gone for the end beat keep their boxes but are not seen: they leave the room free.
    if (hud === 'hidden') (low as unknown as { checkVisibility: () => boolean }).checkVisibility = () => false;
    hudBlocks = hud === 'bottom' ? [low] : hud === 'top' ? [high] : hud === 'both' ? [high, low] : [high, low];
    // A big fighter (Titan's size), so the shot is as close as the room above and below allows.
    t.players[0]!.body.height = 2.3;
    while (t.feed.frame < 300) t.step();
    endFight(t);
    runBeat(t, 110);
    const w = t.players[0]!;
    const k = 2 * Math.tan(THREE.MathUtils.degToRad(t.camera.fov) / 2);
    const screenY = (y: number) => ((1 - new THREE.Vector3(w.body.pos.x, y, 0).project(t.camera).y) / 2) * 1080;
    const head = screenY(w.body.pos.y + w.body.height);
    const feet = screenY(w.body.pos.y);
    const plate = t.word('sh-plate');
    const line = box(plate);
    hudBlocks = [];
    assert.equal(plate.styles.get('visibility'), 'visible', `${hud}: the line is up`);
    assert.ok(line.b <= head, `${hud}: the line (bottom ${line.b.toFixed(0)}) is over the winner's head (${head.toFixed(0)})`);
    if (hud === 'bottom' || hud === 'both') assert.ok(feet <= 940, `${hud}: the winner's feet (${feet.toFixed(0)}) are over the HUD`);
    if (hud === 'hidden') assert.ok(feet > 940, `${hud}: hidden buttons leave the room below free (feet ${feet.toFixed(0)})`);
    if (hud !== 'bottom') assert.ok(line.t >= 260, `${hud}: the line (top ${line.t.toFixed(0)}) is under the HUD`);
    assert.ok(w.body.height / (t.camera.position.z * k) > 0.35, `${hud}: and the winner is still large`);
    t.director.dispose();
  }
});

test('with the camera kept still, the winner gets their picture card instead', () => {
  clearDom();
  const t = setup({ settings: { camera: 'steady' } });
  while (t.feed.frame < 300) t.step();
  endFight(t);
  runBeat(t, 110);
  assert.equal(t.camera.position.z, BASE.z, 'the camera has not moved');
  const panel = t.word('sh-winpanel');
  assert.equal(panel.styles.get('visibility'), 'visible');
  assert.deepEqual(panel.children.map((c) => c.hidden), [false, true], 'the winner\'s card only');
  t.director.dispose();
});

test('a lost fight with the player still standing goes close on them taking their bow', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  while (t.feed.frame < 300) t.step();
  t.feed.ended = true;
  t.feed.won = false;
  const k = 2 * Math.tan(THREE.MathUtils.degToRad(t.camera.fov) / 2);
  runBeat(t, 100);
  const me = t.players[0]!;
  assert.ok(Math.abs(t.camera.position.x - me.body.pos.x) < 0.05, 'the camera is on the player');
  assert.ok(me.body.height / (t.camera.position.z * k) > 0.35, 'and they fill the view');
  t.director.dispose();
});

test('with reduced motion the confetti still shows, standing still', () => {
  clearDom();
  const t = setup({ settings: { reducedMotion: true } });
  while (t.feed.frame < 300) t.step();
  endFight(t);
  runBeat(t, Math.round(WINNER_AT * 60) + 20);
  const confetti = t.director['confetti'].points;
  assert.ok(confetti.position.y > -1000, 'shown');
  assert.equal(confetti.material.uniforms.uMoving!.value, 0, 'not flying');
  t.director.dispose();
});

/** A boss whose rig records the arrival poses the show puts on it, by fight frame. */
function arrivingBoss(bossId: string, grounded: boolean, t: () => ReturnType<typeof setup>) {
  const poses: [number, string, number][] = [];
  return {
    ...lavaGolem(0),
    bossId,
    state: grounded ? 'idle' : 'fall',
    body: { pos: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, height: 2.4, halfW: 1, grounded },
    rig: {
      setPose: (pose: { motion?: { kind: string } }, blend: number) => {
        poses.push([t().feed.frame, pose.motion?.kind ?? '', blend]);
      },
    },
    poses,
  };
}

test('a boss plays its arrival from the moment it lands, and is back to its own moves before it can attack', () => {
  clearDom();
  let t!: ReturnType<typeof setup>;
  t = setup({ mode: 'campaign' });
  t.feed.frame = 400;
  const boss = arrivingBoss('lavaGolem', false, () => t);
  t.feed.boss = boss as never;
  for (let i = 0; i < 20; i += 1) t.step();
  boss.body.grounded = true;
  boss.state = 'landing';
  for (let i = 0; i < 100; i += 1) t.step();
  const kinds = new Set(boss.poses.filter(([f]) => f >= 420).map(([, k]) => k));
  assert.deepEqual([...kinds], ['attack'], 'the golem raises its fist (the windup, held)');
  const last = Math.max(...boss.poses.map(([f]) => f));
  assert.ok(last < 400 + 60, `the arrival is over by 1.0 s after the boss appeared (last at ${last})`);
  assert.ok(boss.poses.filter(([f]) => f > 400 + 48).every(([, , w]) => w < 1), 'handed back over its last part');
  t.director.dispose();
});

test('a flying boss arrives from the moment it appears; a boss already fighting is never posed', () => {
  clearDom();
  let t!: ReturnType<typeof setup>;
  t = setup({ mode: 'campaign' });
  t.feed.frame = 400;
  const ghost = arrivingBoss('giantGhost', false, () => t);
  t.feed.boss = ghost as never;
  t.step();
  assert.deepEqual(ghost.poses[0], [400, 'victory', 1], 'the ghost throws its arms out at once, in the air');
  for (let i = 0; i < 20; i += 1) t.step();
  const before = ghost.poses.length;
  ghost.state = 'attack';
  for (let i = 0; i < 20; i += 1) t.step();
  assert.equal(ghost.poses.length, before, 'an attack always shows as the boss plays it');
  t.director.dispose();
});

test('a fighter the camera cannot slide clear of the resting stick shows through it', () => {
  clearDom();
  const stick = new FakeElement('div');
  touchStick = stick;
  const t = setup({ touch: true });
  for (let i = 0; i < 300; i += 1) t.step();
  // Draw the stick's ring over wherever the player stands now.
  const p = t.players[0]!;
  const v = new THREE.Vector3(p.body.pos.x, p.body.pos.y + 0.8, 0).project(t.camera);
  const sx = (v.x + 1) * 960;
  const sy = (1 - v.y) * 540;
  stick.box = { left: sx - 100, top: sy - 100, right: sx + 100, bottom: sy + 100, width: 200, height: 200 };
  for (let i = 0; i < 31; i += 1) t.step();
  assert.equal(stick.classes.has(TOUCH_SEE_THROUGH), true, 'see-through while the fighter is behind it');
  stick.box = { left: -600, top: -600, right: -400, bottom: -400, width: 200, height: 200 };
  for (let i = 0; i < 31; i += 1) t.step();
  assert.equal(stick.classes.has(TOUCH_SEE_THROUGH), false, 'solid again once nobody is behind it');
  touchStick = null;
  t.director.dispose();
});

test('on a phone, a button over the splash goes see-through while it is up, and "3" and "2" stand smaller over it', () => {
  clearDom();
  attack.box = { left: 1600, top: 760, right: 1800, bottom: 960, width: 200, height: 200 };
  touchButtons = [attack];
  const t = setup({ touch: true });
  const seen = new Map<number, boolean>();
  const over = new Map<number, boolean>();
  for (let i = 0; i < 200; i += 1) {
    t.step();
    const frame = t.feed.frame - 1;
    seen.set(frame, attack.classes.has(TOUCH_SEE_THROUGH));
    over.set(frame, t.word('sh-count').classes.has('is-over'));
  }
  assert.equal(seen.get(40), true, 'see-through while the splash is up');
  assert.equal(seen.get(130), false, 'solid once it has gone');
  assert.equal(over.get(30), true, '"3" stands smaller over the splash');
  assert.equal(over.get(80), true, '"2" too');
  assert.equal(over.get(140), false, '"1" is full size');
  t.director.dispose();
  touchButtons = [];
});

/** Every visible word's lines, as drawn. */
function shownWords(t: ReturnType<typeof setup>): { cls: string[]; lines: string[] }[] {
  return t.visible().map((sprite) => ({
    cls: [...sprite.classes],
    lines: [sprite.textContent, ...sprite.children.filter((c) => !c.hidden).map((c) => c.textContent)].filter((line) => line !== ''),
  }));
}

test('a lost life is one notice, in full words, by the lives display', () => {
  const card = (left: number) => {
    const el = new FakeElement('div');
    el.box = { left, top: 900, right: left + 300, bottom: 1040, width: 300, height: 140 };
    return el;
  };
  for (const [stocks, text] of [[2, '2 LIVES LEFT'], [1, 'LAST LIFE!']] as const) {
    clearDom();
    const t = setup();
    hudCards = [card(200), card(1400)];
    t.feed.frame = 400;
    const lost = t.players[1]!;
    lost.alive = false;
    lost.stocks = stocks;
    t.feed.slots = [t.feed.slots[0]!, { eliminated: false, eliminationFrame: -1, respawnTimer: 1 }];
    for (let i = 0; i < 30; i += 1) t.step();
    const words = shownWords(t);
    hudCards = [];
    const notices = words.filter((w) => w.lines.some((line) => line.includes('LEFT') || line.includes('LIFE')));
    assert.equal(notices.length, 1, `one notice: ${JSON.stringify(notices)}`);
    assert.deepEqual(notices[0]!.lines, [text]);
    assert.ok(notices[0]!.cls.includes('sh-cardtag'), 'it sits by the lives display');
    // The card says it; the beam shows where they come back. Nothing else waits on screen.
    const marks = t.sprites().filter((s) => s.classes.has('sh-life') && s.styles.get('visibility') === 'visible');
    assert.equal(marks.length, 0, 'a bare mark waits for the drop-in beside the card\'s words');
    t.director.dispose();
  }
});

test('out while someone still fights: one line says who, and how to watch or leave', () => {
  clearDom();
  const t = setup({ characters: ['volt', 'kaze'] });
  t.feed.frame = 400;
  const out = () => shownWords(t).filter((w) => w.cls.includes('sh-out'));
  for (let i = 0; i < 5; i += 1) t.step();
  assert.equal(out().length, 0, 'nothing while the player still fights');
  const me = t.players[0]!;
  me.alive = false;
  me.stocks = 0;
  t.feed.slots = [{ eliminated: true, eliminationFrame: t.feed.frame, respawnTimer: 0 }, t.feed.slots[1]!];
  for (let i = 0; i < 5; i += 1) t.step();
  const shown = out();
  assert.equal(shown.length, 1, 'the line is up');
  assert.deepEqual(shown[0]!.lines, ["YOU'RE OUT!", 'KAZE IS STILL FIGHTING. WATCH, OR PAUSE TO LEAVE.']);
  t.feed.ended = true;
  t.feed.endBeatLeft = 2.2;
  t.step();
  assert.equal(out().length, 0, 'gone when the fight ends');
  t.director.dispose();
});

test('out in co-op (no lives left, never marked out) still gets the line', () => {
  clearDom();
  const t = setup();
  t.feed.frame = 400;
  const out = () => shownWords(t).filter((w) => w.cls.includes('sh-out'));
  const me = t.players[0]!;
  me.alive = false;
  me.stocks = 1;
  t.feed.slots = [{ eliminated: false, eliminationFrame: -1, respawnTimer: 1 }, t.feed.slots[1]!];
  for (let i = 0; i < 5; i += 1) t.step();
  assert.equal(out().length, 0, 'nothing while a life is left to come back with');
  me.stocks = 0;
  t.feed.slots = [{ eliminated: false, eliminationFrame: -1, respawnTimer: 0 }, t.feed.slots[1]!];
  for (let i = 0; i < 5; i += 1) t.step();
  const shown = out();
  assert.equal(shown.length, 1, 'the line is up');
  assert.deepEqual(shown[0]!.lines, ["YOU'RE OUT!", 'THE OTHER VOLT IS STILL FIGHTING. WATCH, OR PAUSE TO LEAVE.'], 'a teammate with your own fighter is the other one');
  t.director.dispose();
});

test('the first tired enemy of a fight gets its word once, over it', async () => {
  clearDom();
  const { addWearyMark } = await import('../render/WaveWearyMark');
  const t = setup();
  t.feed.frame = 400;
  const tiredWord = () => shownWords(t).filter((w) => w.cls.includes('sh-tired'));
  const enemy = new THREE.Group();
  t.scene.add(enemy);
  let tired = false;
  const stop = addWearyMark(enemy, 1.8, () => (tired ? 0 : null));
  for (let i = 0; i < 5; i += 1) t.step();
  assert.equal(tiredWord().length, 0, 'nothing before an enemy is tired');
  tired = true;
  const firstFrame = t.feed.frame;
  for (let i = 0; i < 10; i += 1) t.step();
  assert.deepEqual(tiredWord()[0]?.lines, ['TIRED!', 'EASY TO LAUNCH']);
  for (let i = 0; i < 3 * 60; i += 1) t.step();
  assert.equal(tiredWord().length, 0, 'gone after its time');
  tired = false;
  t.step();
  tired = true;
  for (let i = 0; i < 10; i += 1) t.step();
  assert.equal(tiredWord().length, 0, 'once per fight');
  // A rollback to before the enemy tired: the word comes again when it does.
  t.feed.frame = firstFrame - 2;
  tired = false;
  t.step();
  tired = true;
  for (let i = 0; i < 10; i += 1) t.step();
  assert.equal(tiredWord().length, 1, 'the fight replayed from before it, so it shows again');
  stop();
  t.director.dispose();
});

test('the kind words keep clear of the wave enemies still walking about, where there is room', () => {
  clearDom();
  // A row of enemies across the middle, up where the words would sit.
  const crowd = () => [-3, -1.5, 0, 1.5, 3].map((x) => {
    const mob = fighter(x);
    mob.body.pos.y = 6.6;
    return mob;
  });
  const run = (withMobs: boolean) => {
    const t = setup({ mode: 'campaign' });
    while (t.feed.frame < 300) t.step();
    const mobs = crowd();
    if (withMobs) t.feed.mobs = mobs as never;
    t.players[0]!.alive = false;
    t.players[0]!.stocks = 0;
    t.feed.ended = true;
    t.feed.won = false;
    runBeat(t, 60);
    const plate = drawnBox(t.word('sh-plate'));
    const hit = mobs.some((mob) => overlaps(plate, bodyBox(t.camera, mob as never)));
    t.director.dispose();
    return hit;
  };
  assert.equal(run(false), true, 'without the crowd in view the words would sit on it (the test can fail)');
  assert.equal(run(true), false, 'with it, they find a clear spot');
});

test('the lost card keeps clear of the wave enemies still walking about, where there is room', () => {
  clearDom();
  // A knot of enemies down on the left, where the card would sit.
  const crowd = () => [-7.2, -6.3, -5.4].map((x) => {
    const mob = fighter(x);
    mob.body.pos.y = 0.4;
    return mob;
  });
  const run = (withMobs: boolean) => {
    const t = setup({ mode: 'campaign' });
    while (t.feed.frame < 300) t.step();
    const mobs = crowd();
    if (withMobs) t.feed.mobs = mobs as never;
    t.players[0]!.alive = false;
    t.players[0]!.stocks = 0;
    t.feed.ended = true;
    t.feed.won = false;
    runBeat(t, 150);
    const panel = t.word('sh-winpanel');
    assert.equal(panel.styles.get('visibility'), 'visible', 'the card is up');
    const card = drawnBox(panel);
    const hit = mobs.some((mob) => overlaps(card, bodyBox(t.camera, mob as never)));
    t.director.dispose();
    return hit;
  };
  assert.equal(run(false), true, 'without the crowd in view the card would sit on it (the test can fail)');
  assert.equal(run(true), false, 'with it, the card finds a clear spot');
});

test('every picture of a fighter (the opening and the winner card) wears the look it fights in', () => {
  clearDom();
  const shots: string[] = [];
  const t = setup({ characters: ['volt', 'blaze'], skins: ['gold', undefined as never], shots });
  assert.ok(shots.includes('volt:gold'), `the player's pictures wear their look (${shots.join(', ')})`);
  assert.ok(shots.includes('blaze:'), 'a fighter with no look wears its own colours');
  assert.ok(!shots.includes('volt:'), 'never the player without their look');
  t.director.dispose();
});

test('Starfall knockback keeps YOU clear of the health bar and points up when the fighter climbs behind it', () => {
  clearDom();
  const bar = new FakeElement('div');
  bar.dataset.hudBlock = 'boss';
  bar.box = { left: 500, top: 16, right: 1420, bottom: 100, width: 920, height: 84 };
  const card = new FakeElement('div');
  card.dataset.hudBlock = 'card';
  card.box = { left: 20, top: 16, right: 400, bottom: 100, width: 380, height: 84 };
  const button = new FakeElement('button');
  button.box = { left: 900, top: 195, right: 1020, bottom: 275, width: 120, height: 80 };
  hudBlocks = [bar, card, button];
  const t = setup({ mode: 'campaign', trackAction: true, settings: { camera: 'steady' } });
  try {
    t.feed.frame = 600;
    const me = t.players[0]!;
    const tag = t.word('sh-you');
    me.state = 'hitstun';
    t.step();
    assert.equal(tag.styles.get('visibility'), 'visible');
    assert.equal(t.director.statusInset, 100 / 1080);
    me.state = 'launched';
    me.body.pos.y = 8;
    t.step();
    assert.equal(tag.classes.has('is-below'), true);
    assert.ok(drawnBox(tag).t > bar.box.bottom);
    assert.ok(drawnBox(tag).t > button.box.bottom, 'the locator also clears the touch control below');
    assert.equal(button.classes.has('fh--behind'), false);
    assert.equal(bar.classes.has('fh--behind'), true);
    assert.equal(card.classes.has('fh--behind'), false);
    me.body.pos.y = 0;
    t.step();
    assert.equal(tag.classes.has('is-below'), false);
    me.state = 'idle';
    t.step();
    assert.equal(bar.classes.has('fh--behind'), false);
    assert.equal(tag.styles.get('visibility'), 'hidden');
  } finally {
    hudBlocks = [];
    t.director.dispose();
  }
});

test('YOU over the player at the start, after dropping back in, and while drawn small; not otherwise', () => {
  clearDom();
  const t = setup();
  const you = () => t.word('sh-you').styles.get('visibility') === 'visible';
  while (t.feed.frame < SPLASH_GONE - 2) t.step();
  assert.equal(you(), false, 'not under the opening\'s pictures');
  while (t.feed.frame < SPLASH_GONE + 60) t.step();
  assert.equal(you(), true, 'over the player once the opening is gone');
  assert.equal(t.word('sh-you').children[0]!.textContent, 'YOU');
  while (t.feed.frame < SPLASH_GONE + Math.round(YOU_START_SECONDS * 60) + 5) t.step();
  assert.equal(you(), false, 'gone once the fight is under way');
  // Knocked out and back.
  const me = t.players[0]!;
  me.alive = false;
  t.step();
  assert.equal(you(), false, 'not while waiting to come back');
  me.alive = true;
  me.isInvulnerable = true;
  for (let i = 0; i < 30; i += 1) t.step();
  assert.equal(you(), true, 'back on the stage');
  for (let i = 0; i < Math.round(YOU_BACK_SECONDS * 60); i += 1) t.step();
  assert.equal(you(), false, 'gone again');
  // Drawn small (here: half as tall on screen), it stays.
  me.body.height = 0.5;
  for (let i = 0; i < 10; i += 1) t.step();
  assert.equal(you(), true, 'over a small fighter');
  me.body.height = 1.6;
  t.director.dispose();
});

/** A fighter whose rig has a root the show can turn, set as the rig sets it (facing right: 0, left: pi). */
/**
 * A rig with a root the show may turn, as the approved rig has it: the root holds the facing
 * (0 facing right; facing left, pi side-on or -pi drawn turned), and a child below it holds the
 * stance's own turn toward the camera (`stance`, read back as `drawnTurn`).
 */
function turnable(f: TestFighter, facing: 1 | -1, stance = 0) {
  const root = new THREE.Group();
  const base = facing === 1 ? 0 : stance > 0 ? -Math.PI : Math.PI;
  root.rotation.y = base;
  const child = new THREE.Group();
  child.rotation.y = -stance * Math.cos(base);
  root.add(child);
  Object.assign(f.rig, { root, drawnTurn: stance });
  /** How far the drawn front is off the camera's line (+z), radians. */
  const front = () => {
    const yaw = root.rotation.y + child.rotation.y;
    return Math.acos(Math.max(-1, Math.min(1, -Math.sin(yaw))));
  };
  return { root, base, front, rigUpdate: () => { root.rotation.y = base; } };
}

test('the winner and the one beside them turn to face the camera for the moment, eased in, the fight\'s facing untouched', () => {
  const { END_FRONT, END_TURN, TURN_AT, TURN_SECONDS } = ShowDirectorModule;
  for (const stance of [0, 0.6, 0.7]) {
    clearDom();
    const t = setup();
    const a = turnable(t.players[0]!, 1, stance);
    const b = turnable(t.players[1]!, -1, stance);
    const at = `stance ${stance}`;
    while (t.feed.frame < 300) t.step();
    endFight(t);
    t.players[1]!.alive = true;
    let last = a.root.rotation.y;
    let biggest = 0;
    for (let i = 0; i < 132; i += 1) {
      // The rig sets its own facing in every update before the show runs.
      a.rigUpdate();
      b.rigUpdate();
      runBeat(t, 1, i);
      biggest = Math.max(biggest, Math.abs(a.root.rotation.y - last));
      last = a.root.rotation.y;
      if (i === Math.floor(TURN_AT * 60) - 1) assert.equal(a.root.rotation.y, a.base, `${at}: not before the moment`);
    }
    // Whatever the stance had turned, the front ends the same angle off the camera's line, each side.
    assert.ok(Math.abs(a.front() - END_FRONT) < 1e-6, `${at}, facing right: front ${(a.front() * 180 / Math.PI).toFixed(2)} deg off the camera`);
    assert.ok(Math.abs(b.front() - END_FRONT) < 1e-6, `${at}, facing left: front ${(b.front() * 180 / Math.PI).toFixed(2)} deg off the camera`);
    assert.ok(Math.abs(a.root.rotation.y - (a.base - (END_TURN - stance))) < 1e-6, `${at}: only the difference is written, facing right`);
    assert.ok(Math.abs(b.root.rotation.y - (b.base + (END_TURN - stance))) < 1e-6, `${at}: and facing left`);
    const step = (END_TURN - stance) / (TURN_SECONDS * 60);
    assert.ok(biggest < step * 1.6 + 1e-9, `${at}: eased over ${TURN_SECONDS} s, never a pop (largest step ${biggest.toFixed(3)})`);
    // A frame with no rig update keeps the turn, and does not turn it twice.
    runBeat(t, 1, 131);
    assert.ok(Math.abs(a.front() - END_FRONT) < 1e-6, `${at}: held, not turned again`);
    // A finish rolled back: the rig's own facing comes back.
    undoEnd(t);
    t.step();
    assert.equal(a.root.rotation.y, a.base, `${at}: back to the fight\'s facing when the finish is undone`);
    t.director.dispose();
  }
});

test('the winner\'s burst: behind them, in their colour, from their moment to the end of the beat; still with reduced motion', () => {
  for (const reducedMotion of [false, true]) {
    clearDom();
    const t = setup({ settings: { reducedMotion } });
    const burst = t.scene.getObjectByName('show-winner-burst') as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    while (t.feed.frame < 300) t.step();
    endFight(t);
    let first = -1;
    for (let i = 0; i < 132; i += 1) {
      runBeat(t, 1, i);
      if (first < 0 && burst.position.y > -1000) first = i;
    }
    const winner = t.players[0]!;
    assert.equal(first, Math.round(WINNER_AT * 60), 'it comes with the winner\'s moment');
    assert.ok(burst.position.y > -1000, 'and stays to the end of the beat');
    assert.ok(Math.abs(burst.position.x - winner.body.pos.x) < 1e-6, 'centred on the winner');
    assert.ok(burst.position.z < 0, 'behind the fighters');
    // Tall enough to frame the close shot (70% of the view at least), never as wide as the screen.
    const viewH = 2 * Math.tan(THREE.MathUtils.degToRad(t.camera.fov) / 2) * (t.camera.position.z - burst.position.z);
    assert.ok(2 * burst.scale.y >= 0.7 * viewH, `it reaches ${(2 * burst.scale.y / viewH).toFixed(2)} of the view's height`);
    assert.ok(2 * burst.scale.x < viewH * t.camera.aspect * 0.8, 'it frames the winner, it never fills the screen');
    const u = burst.material.uniforms;
    assert.equal(u.uColor!.value.getHex(), 0x28c7fa, 'in player 1\'s colour');
    if (reducedMotion) {
      assert.equal(u.uSpin!.value, 0, 'reduced motion: it does not turn');
      assert.equal(u.uGrow!.value, 1, 'or grow');
    } else {
      assert.ok(u.uSpin!.value > 0, 'it turns slowly');
    }
    t.director.dispose();
  }
});

test('a raised hand stays under the end line: the line shrinks to stand over it, and the camera stands back only for a reach it cannot clear', () => {
  const run = (wrist: number) => {
    clearDom();
    const t = setup({ mode: 'campaign' });
    const me = t.players[0]!;
    const root = new THREE.Group();
    const elbowL = new THREE.Object3D();
    const elbowR = new THREE.Object3D();
    const socket = new THREE.Object3D();
    root.add(elbowL, elbowR);
    elbowR.add(socket);
    // An arm thrown up: the elbow at the top of the head, the wrist `wrist` above it.
    elbowL.position.set(-0.3, 1.6, 0);
    elbowR.position.set(0.3, 1.6, 0);
    socket.position.set(0, wrist, 0);
    root.updateMatrixWorld(true);
    Object.assign(me.rig, { root, joints: { foreArmL: elbowL, foreArmR: elbowR }, weaponSocket: socket });
    while (t.feed.frame < 300) t.step();
    t.feed.ended = true;
    t.feed.won = true;
    t.feed.endBeatLeft = 2.2;
    runBeat(t, 132);
    t.camera.updateMatrixWorld();
    const px = (y: number) => (1 - new THREE.Vector3(0, y, 0).project(t.camera).y) / 2 * 1080;
    const body = (px(0) - px(1.6)) / 1080;
    const hand = px(1.6 + wrist + 0.15);
    const plate = t.word('sh-plate');
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(plate.styles.get('transform') ?? '')!;
    const bottom = Number(m[2]) + (plate.offsetHeight * Number(m[3])) / 2;
    const z = t.camera.position.z;
    t.director.dispose();
    return { body, hand, bottom, z, scale: Number(m[3]) };
  };
  const plain = run(0);
  const raised = run(0.4);
  const high = run(1.6);
  for (const [name, r] of [['a fist raised', raised], ['an arm thrown high', high]] as const) {
    assert.ok(r.bottom <= r.hand + 1e-6, `${name}: the line's foot (${r.bottom.toFixed(1)} px) is over the hand (${r.hand.toFixed(1)} px)`);
  }
  assert.ok(Math.abs(raised.body - CLOSE_FILL) < 0.01, `a raised fist keeps the winner ${CLOSE_FILL} of the view (${raised.body.toFixed(3)})`);
  assert.ok(Math.abs(raised.z - plain.z) < 1e-6, 'and the camera where it was');
  assert.ok(high.z > plain.z, `a reach the shrunk line cannot clear stands the camera back (${high.z.toFixed(2)} against ${plain.z.toFixed(2)})`);
});

test('the loss message clears the returning fighter through a high reach', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  const me = t.players[0]!;
  const group = new THREE.Group();
  const socket = new THREE.Group();
  const prop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1), new THREE.MeshBasicMaterial());
  group.add(socket);
  socket.add(prop);
  socket.position.y = 2.1;
  Object.assign(me, { group });
  Object.assign(me.rig, { root: group, weaponSocket: socket, update: () => {} });
  while (t.feed.frame < 300) t.step();
  me.alive = false;
  me.stocks = 0;
  t.feed.ended = true;
  t.feed.won = false;
  runBeat(t, 132);
  t.camera.updateMatrixWorld();
  const tip = socket.localToWorld(new THREE.Vector3(0, 0.5, 0)).project(t.camera);
  const plate = t.word('sh-plate');
  const transform = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(plate.styles.get('transform') ?? '')!;
  const bottom = Number(transform[2]) + plate.offsetHeight * Number(transform[3]) / 2;
  assert.ok(bottom < (1 - tip.y) * 540, 'the full message is above the fighter');
  prop.geometry.dispose();
  prop.material.dispose();
  t.director.dispose();
});

test('a lost fight with the player already out stands their fighter back on the floor to play their own fall before the kind words, and puts it away if the finish is undone', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  const me = t.players[0]!;
  const group = new THREE.Group();
  group.visible = false;
  let updates = 0;
  const facings: number[] = [];
  const falls: [string, number, number][] = [];
  Object.assign(me, { group });
  Object.assign(me.rig, {
    update: () => { updates += 1; },
    setFacing: (f: number) => facings.push(f),
    setPose: (pose: { motion?: { kind: string; time?: number } }, blend: number) => falls.push([pose.motion?.kind ?? '', pose.motion?.time ?? -1, blend]),
  });
  while (t.feed.frame < 300) t.step();
  me.alive = false;
  me.stocks = 0;
  me.body.pos.x = 30;
  t.feed.ended = true;
  t.feed.won = false;
  const k = 2 * Math.tan(THREE.MathUtils.degToRad(t.camera.fov) / 2);
  let wordsAt = -1;
  falls.length = 0;
  for (let i = 0; i < 100; i += 1) {
    runBeat(t, 1, i);
    if (wordsAt < 0 && t.word('sh-plate').styles.get('visibility') === 'visible') wordsAt = i;
  }
  // Their own fall from the first frame of the beat (its first frames blended in), the kind words after it.
  assert.deepEqual(falls.slice(0, 5).map(([kind, time, blend]) => [kind, Math.round(time * 60), blend]),
    [['ko', 0, 0.5], ['ko', 1, 0.5], ['ko', 2, 0.5], ['ko', 3, 0.5], ['ko', 4, 1]]);
  assert.equal(falls[falls.length - 1]?.[0], 'goodSport', 'recovers into the same stance as the results');
  const recovery = falls.findIndex(([kind]) => kind === 'goodSport');
  assert.ok(recovery > 4 && recovery < wordsAt, 'the fighter recovers before the message');
  assert.ok(falls[recovery]![2] < 1 && falls[falls.length - 1]![2] === 1, 'blends out of the fall');
  assert.equal(wordsAt, Math.round(LOSS_WORDS_AT * 60), 'the kind words come once the fall has played');
  assert.equal(group.visible, true, 'their fighter is back in the picture');
  assert.equal(group.position.y, STAGE.platforms[0]!.y, 'standing on the floor');
  assert.ok(Math.abs(group.position.x - STAGE.respawnPoint.x) < 1e-6, 'in the middle of it');
  assert.ok(updates >= 99, 'playing its fall');
  assert.deepEqual(facings, [1]);
  assert.ok(Math.abs(t.camera.position.x - group.position.x) < 0.05, 'the camera is on them');
  const fill = me.body.height / ((t.camera.position.z - group.position.z) * k);
  const want = Math.min(CLOSE_FILL, me.body.height / (CLOSE_NEAR * k));
  assert.ok(Math.abs(fill - want) < 0.01, `standing fighter fills ${fill.toFixed(2)} of the view`);
  // They stand in front of the fight's plane: their feet still land on the band's floor, with floor left below them.
  t.camera.updateMatrixWorld();
  const feet = (1 - group.position.clone().project(t.camera).y) / 2;
  const band = t.director['band'] as { bottom: number };
  assert.ok(Math.abs(feet - band.bottom) < 0.01, `feet at ${feet.toFixed(3)} of the view, band bottom ${band.bottom.toFixed(3)}`);
  assert.ok(feet <= 1 - CLOSE_GROUND + 1e-3, `floor left under the feet (${feet.toFixed(3)})`);
  assert.equal(t.word('sh-plate').children[0]!.textContent, 'SO CLOSE!', 'with the kind words');
  assert.equal(me.body.pos.x, 30, 'the fight\'s own fighter is not moved');
  // Undone: back out of sight.
  t.feed.ended = false;
  t.step();
  assert.equal(group.visible, false, 'out of sight again');
  t.director.dispose();
});


test('in the close shot the end line keeps its band over the winner, even with another fighter standing up there', () => {
  clearDom();
  const t = setup();
  while (t.feed.frame < 300) t.step();
  endFight(t);
  // The other fighter stands on a ledge high up beside the winner, right where the line goes.
  const other = t.players[1]!;
  other.alive = true;
  other.body.pos.x = 0.6;
  other.body.pos.y = 1.9;
  runBeat(t, 132);
  const plate = t.word('sh-plate');
  const y = Number(/translate\([-\d.]+px, ([-\d.]+)px\)/.exec(plate.styles.get('transform') ?? '')?.[1]);
  const wordY = t.director['bandWordY'] as number;
  assert.ok(t.director['closeUp'], 'in the close shot');
  assert.ok(Math.abs(y - wordY) <= 1, `the line stays in its band (${y} against ${wordY.toFixed(0)})`);
  t.director.dispose();
});

/** A fighter the fight draws: its picture placed at its body on every step, its poses and shadow kept. */
function drawable(f: TestFighter) {
  const group = new THREE.Group();
  const poses: { kind: string; blend: number }[] = [];
  const shadows: (number | null)[] = [];
  Object.assign(f, { group });
  Object.assign(f.rig, {
    setPose: (pose: { motion?: { kind: string } }, blend: number) => poses.push({ kind: pose.motion?.kind ?? '', blend }),
    setShadow: (y: number | null) => shadows.push(y),
  });
  return { group, poses, shadows, sync: () => group.position.set(f.body.pos.x, f.body.pos.y, 0) };
}

/** One fight step for a body in the air: gravity, and a landing on the test floor (x within 10 of 0, top at 0). */
function fall(f: TestFighter): void {
  if (f.body.grounded) return;
  f.body.vel.y -= 30 / 60;
  f.body.pos.x += f.body.vel.x / 60;
  f.body.pos.y += f.body.vel.y / 60;
  if (Math.abs(f.body.pos.x) <= 10 && f.body.pos.y <= 0 && f.body.vel.y < 0) {
    f.body.pos.y = 0;
    f.body.vel.x = 0;
    f.body.vel.y = 0;
    f.body.grounded = true;
  }
}

const camV = new THREE.Vector3();

/** Where a world point is drawn, as a share of the view's height from its top. */
function fromTop(camera: THREE.PerspectiveCamera, x: number, y: number): number {
  camera.updateMatrixWorld();
  return (1 - new THREE.Vector3(x, y, 0).project(camera).y) / 2;
}

test('a winner still in the air past the edge when the fight ends is held there in a leap, large in the close shot, not falling with the fight', () => {
  // Past the right edge falling, and past the left edge still rising.
  for (const [x, y, vx, vy] of [[12, 3, 3, -6], [-13, 6, -2, 4]] as const) {
    clearDom();
    const t = setup();
    const me = t.players[0]!;
    const d = drawable(me);
    while (t.feed.frame < 300) {
      d.sync();
      t.step();
    }
    Object.assign(me.body, { grounded: false, pos: { x, y }, vel: { x: vx, y: vy } });
    endFight(t);
    const at = `from (${x}, ${y})`;
    const drawn: [number, number][] = [];
    for (let i = 0; i < 132; i += 1) {
      fall(me);
      d.sync();
      runBeat(t, 1, i);
      drawn.push([d.group.position.x, d.group.position.y]);
    }
    assert.ok(me.body.pos.y < y - 20, `${at}: the fight let them fall on (${me.body.pos.y.toFixed(1)})`);
    const [hx, hy] = drawn[drawn.length - 1]!;
    assert.ok(Math.hypot(hx - x, hy - y) < 1.3, `${at}: drawn held near where they were (${hx.toFixed(2)}, ${hy.toFixed(2)})`);
    for (const [px, py] of drawn.slice(-60)) assert.ok(Math.hypot(px - hx, py - hy) < 1e-3, `${at}: and still there, not drifting`);
    let biggest = 0;
    for (let i = 1; i < drawn.length; i += 1) biggest = Math.max(biggest, Math.hypot(drawn[i]![0] - drawn[i - 1]![0], drawn[i]![1] - drawn[i - 1]![1]));
    assert.ok(biggest < 0.2, `${at}: it glides to a stop, never a jump (largest step ${biggest.toFixed(3)})`);
    const last = d.poses[d.poses.length - 1]!;
    assert.deepEqual([last.kind, last.blend], ['jump', 1], `${at}: a leap at its top, not a stance on nothing`);
    assert.equal(d.shadows[d.shadows.length - 1], null, `${at}: no shadow with no floor under them`);
    // Large in the shot: the body CLOSE_FILL of the view, the line clear over their head.
    const head = fromTop(t.camera, hx, hy + me.body.height);
    const body = fromTop(t.camera, hx, hy) - head;
    assert.ok(Math.abs(body - CLOSE_FILL) < 0.01, `${at}: ${body.toFixed(3)} of the view tall`);
    assert.ok(Math.abs(t.camera.position.x - hx) < 0.05, `${at}: the camera is on them`);
    const plate = t.word('sh-plate');
    assert.equal(plate.styles.get('visibility'), 'visible');
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(plate.styles.get('transform') ?? '')!;
    assert.ok(Number(m[2]) + (plate.offsetHeight * Number(m[3])) / 2 <= head * 1080, `${at}: the line is over their head`);
    t.director.dispose();
  }
});

test('GAME! answers to where a held winner is drawn: the fight\'s own body put where the word stands moves it nowhere', () => {
  const ndc = new THREE.Vector3();
  const ray = new THREE.Vector3();
  let control: { transform: string; x: number; y: number }[] = [];
  // First the fight's body falls away as it does; then, every frame, it is put right under where GAME! stood.
  for (const under of [false, true]) {
    clearDom();
    const t = setup();
    const me = t.players[0]!;
    const d = drawable(me);
    while (t.feed.frame < 300) {
      d.sync();
      t.step();
    }
    Object.assign(me.body, { grounded: false, pos: { x: 12, y: 3 }, vel: { x: 0, y: 0 } });
    endFight(t);
    const seen: { transform: string; x: number; y: number }[] = [];
    let compared = 0;
    for (let i = 0; i < 40; i += 1) {
      const was = control[i];
      // From the frame after the hold begins (the winner drawn at the fight's place until then).
      if (under && was && i > 0) {
        // The world point on the fight's plane drawn at the word's centre, with this frame's camera.
        t.camera.updateMatrixWorld();
        ndc.set((was.x / 1920) * 2 - 1, 1 - (was.y / 1080) * 2, 0.5).unproject(t.camera);
        ray.copy(ndc).sub(t.camera.position).normalize();
        const k = -t.camera.position.z / ray.z;
        Object.assign(me.body, {
          grounded: false,
          pos: { x: t.camera.position.x + ray.x * k, y: t.camera.position.y + ray.y * k - me.body.height / 2 },
          vel: { x: 0, y: 0 },
        });
      } else fall(me);
      if (i === 0) d.sync();
      runBeat(t, 1, i);
      const word = t.word('sh-word');
      const transform = word.styles.get('visibility') === 'visible' ? word.styles.get('transform') ?? '' : '';
      const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(transform);
      seen.push({ transform, x: m ? Number(m[1]) : 0, y: m ? Number(m[2]) : 0 });
      if (under && was?.transform) {
        assert.equal(transform, was.transform, `beat frame ${i}: GAME! stands where it stood, the same size`);
        compared += 1;
      }
    }
    if (under) assert.ok(compared > 20, `GAME! compared on ${compared} frames`);
    else control = seen;
    t.director.dispose();
  }
});

test('over the stage: a winner who lands before their moment stands for it; one still up when it comes is held from that frame', () => {
  for (const [vy, held] of [[0, false], [14, true]] as const) {
    clearDom();
    const t = setup();
    const me = t.players[0]!;
    const d = drawable(me);
    while (t.feed.frame < 300) {
      d.sync();
      t.step();
    }
    Object.assign(me.body, { grounded: false, pos: { x: -2, y: 1.5 }, vel: { x: 0, y: vy } });
    endFight(t);
    let heldFrom = -1;
    let victoryFrom = -1;
    for (let i = 0; i < 132; i += 1) {
      fall(me);
      d.sync();
      const n = d.poses.length;
      runBeat(t, 1, i);
      const kinds = d.poses.slice(n).map((p) => p.kind);
      if (heldFrom < 0 && kinds.includes('jump')) heldFrom = i;
      if (victoryFrom < 0 && kinds.includes('victory')) victoryFrom = i;
    }
    const moment = Math.round(WINNER_AT * 60);
    if (held) {
      assert.equal(heldFrom, moment, 'still up when the moment comes: held from that frame');
      assert.equal(victoryFrom, -1, 'never a stance in the air');
      assert.equal(typeof d.shadows[d.shadows.length - 1], 'number', 'its shadow on the floor under it');
    } else {
      assert.equal(heldFrom, -1, 'down before the moment: never held');
      assert.equal(victoryFrom, moment, 'it plays its win standing, on time');
    }
    t.director.dispose();
  }
});

test('the end word stays on its side of a winner the camera carries across the screen: it never jumps under them and back', () => {
  // The lead's take: the winner past the right edge, the camera travelling in on them through the word's column.
  for (const [x, y, vx, vy] of [[12, 3, 3, -6], [-12, 3, -3, -6], [9, 4, 0, 2]] as const) {
    clearDom();
    const t = setup();
    const me = t.players[0]!;
    const d = drawable(me);
    // The word as big as the game draws it at 1920 (the fake page sizes it by its letters).
    Object.defineProperty(t.word('sh-word'), 'offsetWidth', { get: () => 880 });
    Object.defineProperty(t.word('sh-word'), 'offsetHeight', { get: () => 240 });
    while (t.feed.frame < 300) {
      d.sync();
      t.step();
    }
    Object.assign(me.body, { grounded: false, pos: { x, y }, vel: { x: vx, y: vy } });
    endFight(t);
    const at = `from (${x}, ${y})`;
    const ys: number[] = [];
    let over = 0;
    for (let i = 0; i < 132; i += 1) {
      fall(me);
      d.sync();
      runBeat(t, 1, i);
      const word = t.word('sh-word');
      if (word.styles.get('visibility') !== 'visible' || Number(word.styles.get('opacity') ?? 1) < 0.05) continue;
      const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(word.styles.get('transform') ?? '')!;
      const wy = Number(m[2]);
      ys.push(wy);
      // The word's box against where the winner is drawn.
      const half = (word.offsetHeight * Number(m[3])) / 2;
      const head = fromTop(t.camera, d.group.position.x, d.group.position.y + me.body.height) * 1080;
      const feet = fromTop(t.camera, d.group.position.x, d.group.position.y) * 1080;
      const wx = Number(m[1]);
      const halfW = (word.offsetWidth * Number(m[3])) / 2;
      camV.set(d.group.position.x, d.group.position.y, 0).project(t.camera);
      const fx = ((camV.x + 1) / 2) * 1920;
      if (Math.abs(fx - wx) < halfW && wy + half > head && wy - half < feet) over += 1;
    }
    assert.ok(ys.length > 20, `${at}: the word is up (${ys.length} frames)`);
    let biggest = 0;
    for (let i = 1; i < ys.length; i += 1) biggest = Math.max(biggest, Math.abs(ys[i]! - ys[i - 1]!));
    assert.ok(biggest < 1080 * 0.05, `${at}: the word glides, never jumps (largest step ${biggest.toFixed(0)} px)`);
    assert.equal(over, 0, `${at}: never drawn on the winner (${over} frames)`);
    t.director.dispose();
  }
});

test('two winners on one floor gather together as the camera comes to them, each large in the shot', () => {
  clearDom();
  const t = setup({ mode: 'campaign', xs: [-6, 6] });
  const ds = t.players.map(drawable);
  while (t.feed.frame < 300) {
    for (const d of ds) d.sync();
    t.step();
  }
  t.feed.ended = true;
  t.feed.won = true;
  for (let i = 0; i < 132; i += 1) {
    for (const d of ds) d.sync();
    runBeat(t, 1, i);
  }
  const [a, b] = ds.map((d) => d.group.position.x) as [number, number];
  const gap = b - a;
  assert.ok(Math.abs(gap - (0.4 * 2 + 0.45)) < 1e-6, `side by side (${gap.toFixed(3)} apart)`);
  assert.ok(Math.abs((a + b) / 2) < 1e-6, 'around where they stood together');
  assert.deepEqual(t.players.map((p) => p.body.pos.x), [-6, 6], 'the fight\'s own fighters are not moved');
  for (const x of [a, b]) {
    const tall = fromTop(t.camera, x, 0) - fromTop(t.camera, x, 1.6);
    assert.ok(tall >= 0.35, `each stands ${tall.toFixed(3)} of the view`);
  }
  t.director.dispose();
});

test('a beaten boss falls on the stage in its own defeat, its name with BEATEN! when the fall lands, and nothing over it before', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  const group = new THREE.Group();
  const kos: [string, number, number][] = [];
  let updates = 0;
  const boss = {
    alive: false, bossId: 'lavaGolem', state: 'ko', group,
    body: { pos: { x: 3, y: 4 }, height: 3, halfW: 1.2, grounded: false },
    bossDef: { name: 'Lava Golem', title: 'King of the Deep', palette: { glow: 0xff7a2a } },
    rig: {
      setPose: (pose: { motion?: { kind: string; time?: number } }, blend: number) => kos.push([pose.motion?.kind ?? '', pose.motion?.time ?? -1, blend]),
      update: () => { updates += 1; },
      setGhostOpacity: () => {},
      setShadow: () => {},
    },
  };
  // In the fight from frame 100, beaten at 300: the fight hides it.
  boss.alive = true;
  while (t.feed.frame < 300) {
    if (t.feed.frame === 100) t.feed.boss = boss as never;
    t.step();
  }
  const cues = listenCues(() => t);
  boss.alive = false;
  group.visible = false;
  kos.length = 0;
  updates = 0;
  t.feed.bossDefeated = true;
  t.feed.ended = true;
  t.feed.won = true;
  let plateAt = -1;
  let wordUp = 0;
  const ys: number[] = [];
  for (let i = 0; i < 132; i += 1) {
    runBeat(t, 1, i);
    if (i === 0) assert.equal(Math.round((t.director['bossLands' as never] as unknown as number) * 60), 60, 'the golem\'s crumble lands a second in');
    ys.push(group.position.y);
    if (plateAt < 0 && t.word('sh-plate').styles.get('visibility') === 'visible') plateAt = i;
    if (t.word('sh-word').styles.get('visibility') === 'visible') wordUp += 1;
  }
  cues.off();
  assert.equal(group.visible, true, 'drawn through its fall');
  assert.equal(ys[ys.length - 1], 0, 'on the floor at the end');
  assert.ok(ys.every((y, i) => i === 0 || y <= ys[i - 1]!), 'falling, never rising');
  assert.deepEqual(kos.slice(0, 5).map(([k, time, b]) => [k, Math.round(time * 60), b]), [['ko', 0, 0.5], ['ko', 1, 0.5], ['ko', 2, 0.5], ['ko', 3, 0.5], ['ko', 4, 1]]);
  assert.ok(updates >= 131, 'its rig is played every frame');
  assert.equal(wordUp, 0, 'no word over its fall');
  assert.equal(plateAt, 60, 'its name comes when the fall lands');
  assert.equal(t.word('sh-plate').children[0]!.textContent, 'LAVA GOLEM BEATEN!');
  assert.ok(Math.abs(t.camera.position.x - 3) < 0.05, 'the camera holds on it');
  assert.deepEqual(cues.heard, [['bossDown', 360], ['winner', 360]], 'its landing and its name are cued together, and no slam');
  assert.equal(t.scene.getObjectByName('show-winner-burst')!.position.y < -1000, true, 'no winner burst over it');
  // Undone by a rollback: hidden again.
  t.feed.ended = false;
  t.feed.won = false;
  t.step();
  assert.equal(group.visible, false);
  t.director.dispose();
});

test('a ring-out ending the fight is marked at the edge of the view where they left, in their colour, kept there while the camera moves, bigger for a harder launch', () => {
  const run = (speed: number) => {
    clearDom();
    const t = setup();
    while (t.feed.frame < 300) t.step();
    t.players[1]!.body.vel.x = speed;
    endFight(t);
    const ndc: [number, number][] = [];
    let radius = 0;
    let color = 0;
    for (let i = 0; i < 50; i += 1) {
      runBeat(t, 1, i);
      if (t.burst.position.y < -1000) continue;
      t.camera.updateMatrixWorld();
      const v = t.burst.position.clone().project(t.camera);
      ndc.push([v.x, v.y]);
      const viewH = 2 * Math.tan(THREE.MathUtils.degToRad(t.camera.fov) / 2) * (t.camera.position.z - t.burst.position.z);
      radius = t.burst.scale.x / viewH;
      color = ((t.burst as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms.uColor!.value as THREE.Color).getHex(THREE.SRGBColorSpace);
    }
    const moved = t.camera.position.distanceTo(BASE);
    t.director.dispose();
    return { ndc, radius, color, moved };
  };
  const soft = run(12);
  const hard = run(40);
  assert.equal(soft.ndc.length, 50, 'from the hit on');
  assert.ok(soft.moved > 1, 'the camera went to the winner meanwhile');
  const [x0, y0] = soft.ndc[0]!;
  assert.ok(x0 > 0.6, `at the right edge, where they left (${x0.toFixed(2)})`);
  for (const [x, y] of soft.ndc) assert.ok(Math.abs(x - x0) < 1e-4 && Math.abs(y - y0) < 1e-4, 'kept at its place on the screen');
  assert.equal(soft.color, new THREE.Color(SLOT_COLORS[1]!).getHex(), 'in the colour of the fighter who left (player 2)');
  assert.ok(hard.radius > soft.radius * 1.4, `a harder launch, a bigger mark (${soft.radius.toFixed(3)} to ${hard.radius.toFixed(3)})`);
});

test('the end line moves to stay over a hand still rising after it comes up, from the frame the hand rises, either hand', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  const me = t.players[0]!;
  const root = new THREE.Group();
  const elbowL = new THREE.Object3D();
  const elbowR = new THREE.Object3D();
  const socket = new THREE.Object3D();
  root.add(elbowL, elbowR);
  elbowR.add(socket);
  elbowL.position.set(-0.3, 1.2, 0);
  elbowR.position.set(0.3, 1.2, 0);
  root.updateMatrixWorld(true);
  // The win move throws the arm up over its first second: the wrist climbs from the elbow to 1.6 above it.
  Object.assign(me.rig, {
    root, joints: { foreArmL: elbowL, foreArmR: elbowR }, weaponSocket: socket,
    setPose: (pose: { motion?: { kind: string; time?: number } }) => {
      const up = pose.motion?.kind === 'victory' ? Math.min(1.6, (pose.motion.time ?? 0) * 1.6) : 0.05;
      socket.position.set(0, up, 0);
      // The other arm goes up with it, higher: its elbow climbs half as far as the wrist does.
      elbowL.position.set(-0.3, 1.2 + up / 2, 0);
    },
  });
  while (t.feed.frame < 300) t.step();
  t.feed.ended = true;
  t.feed.won = true;
  let checked = 0;
  for (let i = 0; i < 132; i += 1) {
    runBeat(t, 1, i);
    const plate = t.word('sh-plate');
    if (plate.styles.get('visibility') !== 'visible') continue;
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(plate.styles.get('transform') ?? '')!;
    const foot = Number(m[2]) + (plate.offsetHeight * Number(m[3])) / 2;
    const hand = fromTop(t.camera, 0.3, 1.2 + socket.position.y + 0.15) * 1080;
    assert.ok(foot <= hand + 1e-6, `beat frame ${i}: the line's foot (${foot.toFixed(1)} px) is over the hand (${hand.toFixed(1)} px)`);
    // The other hand: its elbow, a forearm as long as the weapon arm's, and the hand's room.
    const other = fromTop(t.camera, -0.3, elbowL.position.y + socket.position.y + 0.15) * 1080;
    assert.ok(foot <= other + 1e-6, `beat frame ${i}: the line's foot (${foot.toFixed(1)} px) is over the other hand (${other.toFixed(1)} px)`);
    checked += 1;
  }
  assert.ok(checked > 60, `checked while the line was up (${checked} frames)`);
  t.director.dispose();
});

test('the end line keeps clear of a sword the winner holds up, not only of the hand holding it', () => {
  clearDom();
  const t = setup({ mode: 'campaign' });
  const me = t.players[0]!;
  const root = new THREE.Group();
  const elbowL = new THREE.Object3D();
  const elbowR = new THREE.Object3D();
  const socket = new THREE.Object3D();
  // A sword held straight up from the hand: its blade 0.3 long.
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.08), new THREE.MeshBasicMaterial());
  blade.position.set(0, 0.15, 0);
  socket.add(blade);
  root.add(elbowL, elbowR);
  elbowR.add(socket);
  elbowL.position.set(-0.3, 1.2, 0);
  elbowR.position.set(0.3, 1.2, 0);
  root.updateMatrixWorld(true);
  Object.assign(me.rig, {
    root, joints: { foreArmL: elbowL, foreArmR: elbowR }, weaponSocket: socket,
    setPose: (pose: { motion?: { kind: string; time?: number } }) => {
      const up = pose.motion?.kind === 'victory' ? Math.min(0.9, (pose.motion.time ?? 0) * 1.6) : 0.05;
      socket.position.set(0, up, 0);
    },
  });
  while (t.feed.frame < 300) t.step();
  t.feed.ended = true;
  t.feed.won = true;
  const seen: { i: number; foot: number; tip: number; hand: number; scale: number }[] = [];
  for (let i = 0; i < 132; i += 1) {
    runBeat(t, 1, i);
    const plate = t.word('sh-plate');
    if (plate.styles.get('visibility') !== 'visible') continue;
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\).*scale\(([-\d.]+)\)/.exec(plate.styles.get('transform') ?? '')!;
    const foot = Number(m[2]) + (plate.offsetHeight * Number(m[3])) / 2;
    const tip = fromTop(t.camera, 0.3, 1.2 + socket.position.y + 0.3 + 0.15) * 1080;
    const hand = fromTop(t.camera, 0.3, 1.2 + socket.position.y + 0.15) * 1080;
    seen.push({ i, foot, tip, hand, scale: Number(m[3]) });
  }
  assert.ok(seen.length > 60, `checked while the line was up (${seen.length} frames)`);
  // The camera frames the hands, so the winner stays large; the line shrinks and lifts to clear the sword
  // too, and stands over its tip on every frame unless it is already as small as it may be.
  const smallest = Math.min(...seen.map((s) => s.scale));
  let pushed = 0;
  for (const s of seen) {
    assert.ok(s.foot <= s.hand + 1e-6, `beat frame ${s.i}: the line's foot (${s.foot.toFixed(1)} px) is over the hand (${s.hand.toFixed(1)} px)`);
    if (s.foot > s.tip + 1e-6) {
      assert.ok(s.scale <= smallest * 1.03, `beat frame ${s.i}: the line's foot (${s.foot.toFixed(1)} px) is under the sword's tip (${s.tip.toFixed(1)} px) while it could still shrink (scale ${s.scale.toFixed(3)}, smallest ${smallest.toFixed(3)})`);
    }
    if (s.foot <= s.tip + 1e-6 && s.foot > s.hand - 40) pushed += 1;
  }
  const cleared = seen.filter((s) => s.foot <= s.tip + 1e-6).length;
  assert.ok(cleared > seen.length / 2, `the line stands over the sword on most frames (${cleared} of ${seen.length})`);
  assert.ok(seen.some((s) => s.scale < seen[0]!.scale - 1e-3) || pushed > 0, 'the sword moved the line');
  t.director.dispose();
});

test('enemies winding up wear the danger rim, two at most, each kept on its own enemy until it strikes', async () => {
  const { ENEMIES } = await import('../data/enemies');
  const { buildEnemyRig } = await import('../rigs/enemyBuilders');
  const { addOutline } = await import('../render/outline');
  const { RIM_BEHIND } = await import('../render/dangerRim');
  clearDom();
  const t = setup({ mode: 'campaign' });
  const mobs = ['skeleton', 'ghost', 'captain'].map((id, i) => {
    const rig = buildEnemyRig(ENEMIES.find((e) => e.id === id)!);
    if (!rig.root.children.some((c) => c.userData.outlineHull)) addOutline(rig.root);
    t.scene.add(rig.root);
    rig.root.position.x = -3 + i * 3;
    return { rig, alive: true, brainState: 'approach', facing: -1, group: rig.root, body: { pos: { x: -3 + i * 3, y: 0 }, height: 1.8, halfW: 0.4 } };
  });
  t.feed.mobs = mobs as never;
  t.feed.frame = 400;
  const rimOn = (m: (typeof mobs)[number]) => m.group.getObjectByName('danger-rim')?.visible === true;
  t.step();
  assert.deepEqual(mobs.map(rimOn), [false, false, false], 'a rim with nobody winding up');
  mobs[1]!.brainState = 'windup';
  t.step();
  assert.deepEqual(mobs.map(rimOn), [false, true, false], 'the ghost winding up');
  const behind = (mobs[1]!.group.getObjectByName('danger-rim') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms.behind!.value;
  assert.equal(behind, RIM_BEHIND, 'an enemy\'s rim is drawn back, so only its outer edge shows');
  mobs[0]!.brainState = 'windup';
  mobs[2]!.brainState = 'windup';
  for (let i = 0; i < 5; i += 1) t.step();
  assert.equal(mobs.filter(rimOn).length, 2, 'two at most');
  assert.equal(rimOn(mobs[1]!), true, 'the first keeps its rim');
  // It strikes: its rim goes, and the third enemy still winding up takes it.
  mobs[1]!.brainState = 'attack';
  t.step();
  assert.equal(rimOn(mobs[1]!), false, 'gone when it strikes');
  assert.deepEqual(mobs.map(rimOn), [true, false, true], 'the others both wear one');
  // Knocked out mid wind-up: gone.
  mobs[0]!.alive = false;
  t.step();
  assert.equal(rimOn(mobs[0]!), false, 'gone when it is out');
  t.director.dispose();
  for (const m of mobs) m.rig.dispose();
});

const { CameraRig, FEET_LOW_DESK, FEET_LOW_TOUCH, floorLine, viewHeight } = await import('../render/CameraRig');
const { CAM_FOV } = await import('../config');
const { STAGES } = await import('../data/stages');
const { LEVELS } = await import('../data/levels');
const { Body } = await import('../physics/Body');
const { PhysicsWorld } = await import('../physics/PhysicsWorld');
const { buildColliders } = await import('../physics/collision');
const { thumbZones, touchLayout } = await import('../input/touchLayout');
const { BOSS_CLASSES } = await import('../entities/bosses/roster');

/** The fight camera's own limit outside the shake: a share of the view per sixtieth of a second (`MAX_VIEW_STEP`). */
const VIEW_STEP = 0.025;

/**
 * A boss entrance as the fight plays it: the level's own stage, the boss built as the fight builds it and
 * dropped from where the fight drops it under the game's own physics, the player standing where given,
 * the real fight camera following them all, then the show. Returns the worst frame-to-frame move of the
 * drawn view and the lowest a standing player's feet sat, every frame from the boss's first.
 */
function bossEntrance(level: number, size: { width: number; height: number; touch: boolean }, playerX: number, walk = 0) {
  const def = LEVELS.find((l) => l.id === level)!;
  const stage = STAGES.find((s) => s.id === def.stageId)!;
  const settings = { ...DEFAULT_FX_SETTINGS };
  const camera = new THREE.PerspectiveCamera(CAM_FOV, size.width / size.height, 0.1, 500);
  const zones = size.touch
    ? thumbZones(touchLayout({ width: size.width, height: size.height, safe: { left: 0, top: 0, right: 0, bottom: 0 }, scale: 1, statusBottom: 0 }), size.width, size.height)
    : null;
  const rig = new CameraRig(camera, { settings: () => settings, touch: size.touch, seed: 7, thumbs: zones ? () => zones : undefined, localIndex: 0 });
  rig.setStage(stage);
  const director = new ShowDirector({
    scene: new THREE.Scene(), camera, stage, settings: () => settings, touch: size.touch, localSlot: 0, mode: 'campaign',
    level: def, fighters: [{ slot: 0, characterId: 'volt', nickname: '', teamId: 1 }], totalWaves: def.waves.length, endless: false,
    endBeat: 2.2, respawnOffsetX: () => 0, parent: uiRoot as unknown as HTMLElement, viewport: () => size, cameraView: () => rig.viewRect(),
  }, { fighterShot: () => 'f.png', bossShot: () => 'b.png', characterName: (id) => id });
  const body = new Body(0.42, 1.8);
  body.pos.x = playerX;
  body.pos.y = 0.5;
  const player = { alive: true, stocks: 3, isInvulnerable: false, body, rig: { setPose() {} }, def: { name: 'Volt', palette: { glow: 0x28c7fa } } };
  const Boss = BOSS_CLASSES[def.bossId!];
  const boss = new Boss(() => {}, () => null, () => {});
  const world = new PhysicsWorld();
  const colliders = buildColliders(stage);
  const feed = emptyFeed();
  feed.players = [player] as never;
  feed.slots = [{ eliminated: false, eliminationFrame: -1, respawnTimer: 0 }];
  feed.frame = 600;
  const floor = floorLine(stage)!;
  const feetLow = size.touch ? FEET_LOW_TOUCH : FEET_LOW_DESK;
  let worst = 0;
  let worstAt = -1;
  let lowest = Number.POSITIVE_INFINITY;
  let lowestAt = -1;
  let lean = 0;
  let prev: { x: number; y: number; z: number } | null = null;
  for (let i = 0; i < 240; i += 1) {
    const arrived = i >= 120;
    if (i === 120) {
      // As the fight spawns it: at the middle, the respawn point's height.
      boss.koReset({ x: 0, y: stage.respawnPoint.y });
      feed.boss = boss as never;
    }
    // Walking toward the middle as the boss comes, so the fight camera pans as fast as it may.
    if (arrived) body.vel.x = Math.abs(body.pos.x) > 2 ? -Math.sign(body.pos.x) * walk : 0;
    world.step(arrived ? [body, boss.body] : [body], colliders, 1 / 60);
    rig.follow([player] as never, arrived ? boss : null, []);
    rig.update(1 / 60);
    const fight = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
    director.update(1 / 60, feed);
    feed.frame += 1;
    const drawn = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
    if (arrived) {
      lean = Math.max(lean, Math.hypot(drawn.x - fight.x, drawn.y - fight.y, drawn.z - fight.z));
      if (prev) {
        const h = viewHeight(prev.z, camera.fov);
        const move = Math.max(Math.abs(drawn.x - prev.x) / h, Math.abs(drawn.y - prev.y) / h, Math.abs(drawn.z - prev.z) / prev.z);
        if (move > worst) {
          worst = move;
          worstAt = i - 120;
        }
      }
      if (body.pos.y >= floor - 0.05) {
        const h = viewHeight(drawn.z, camera.fov);
        const share = (body.pos.y - (drawn.y - h / 2)) / h;
        if (share < lowest) {
          lowest = share;
          lowestAt = i - 120;
        }
      }
    }
    prev = drawn;
  }
  director.dispose();
  return { worst, worstAt, lowest, lowestAt, feetLow, lean };
}

test('a boss arriving: the show\'s look toward it moves the view no faster than the fight camera may, and never puts the player\'s feet among the cards', () => {
  const sizes = [
    { width: 1920, height: 1080, touch: false },
    { width: 1180, height: 660, touch: true },
    { width: 844, height: 390, touch: true },
  ];
  let looked = 0;
  let entrances = 0;
  for (const level of [4, 8, 12, 16]) {
    for (const size of sizes) {
      for (const [x, walk] of [[-11, 0], [-8, 0], [-6, 0], [-3, 0], [0, 0], [3, 0], [6, 0], [8, 0], [11, 0], [-11, 4], [-6, 4], [6, 4], [11, 4], [-11, 8], [-6, 8], [6, 8], [11, 8]] as const) {
        clearDom();
        const r = bossEntrance(level, size, x, walk);
        const at = `level ${level}, ${size.width}x${size.height}, player at ${x}${walk ? ' walking in' : ''}`;
        assert.ok(r.worst <= VIEW_STEP + 1e-6, `${at}: the view moved ${(r.worst * 100).toFixed(1)}% in one frame (+${r.worstAt})`);
        assert.ok(r.lowest >= r.feetLow - 1e-6, `${at}: the player's feet sat ${(r.lowest * 100).toFixed(1)}% up the view (+${r.lowestAt}), under ${r.feetLow * 100}%`);
        entrances += 1;
        if (r.lean > 0.3) looked += 1;
      }
    }
  }
  // The look itself is kept where the floor leaves room for it.
  assert.ok(looked >= 60, `the show looked toward the boss in ${looked} of ${entrances} entrances`);
});

test('the fight camera cutting down to the feet line while the show looks at a boss: the drawn view comes down with it', () => {
  for (const touch of [false, true]) {
    clearDom();
    const t = setup({ mode: 'campaign', touch });
    for (let i = 0; i < 300; i += 1) t.step();
    const low = touch ? FEET_LOW_TOUCH : FEET_LOW_DESK;
    const z = 16;
    const h = viewHeight(z, t.camera.fov);
    // Where the fight camera stands with the player's feet `share` up the view.
    const at = (share: number) => 0 + h / 2 - share * h;
    t.feed.boss = lavaGolem(5) as never;
    let lowest = Number.POSITIVE_INFINITY;
    let lean = 0;
    for (let i = 0; i < 40; i += 1) {
      // Roomy at first; then the fight camera cuts to the line, as it does when it snaps to a new framing.
      t.camera.position.set(0, at(i < 24 ? 0.42 : low), z);
      t.director.update(1 / 60, t.feed);
      t.feed.frame += 1;
      const c = t.camera.position;
      if (i < 24) lean = Math.max(lean, Math.hypot(c.x, c.y - at(0.42), c.z - z));
      const share = (0 - (c.y - viewHeight(c.z, t.camera.fov) / 2)) / viewHeight(c.z, t.camera.fov);
      if (i >= 24) lowest = Math.min(lowest, share);
    }
    assert.ok(lean > 0.3, `the show leaned toward the boss before the cut (${lean.toFixed(2)})`);
    assert.ok(lowest >= low - 1e-6, `${touch ? 'touch' : 'desk'}: the player's feet sat ${(lowest * 100).toFixed(1)}% up the view after the cut, under ${low * 100}%`);
    t.director.dispose();
  }
});
