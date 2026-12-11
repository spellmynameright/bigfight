import assert from 'node:assert/strict';
import test from 'node:test';

/**
 * A small stand-in DOM that counts every write the HUD makes, so a test can
 * prove a quiet fight costs no DOM work at all.
 */
let writes = 0;
const log: string[] = [];
function wrote(what: string): void {
  writes += 1;
  log.push(what);
}

class FakeClassList {
  private readonly names = new Set<string>();
  constructor(private readonly owner: FakeElement) {}
  set(value: string): void {
    this.names.clear();
    for (const name of value.split(/\s+/)) if (name) this.names.add(name);
  }
  add(name: string): void {
    wrote(`${this.owner.describe()} add ${name}`);
    this.names.add(name);
  }
  remove(name: string): void {
    wrote(`${this.owner.describe()} remove ${name}`);
    this.names.delete(name);
  }
  toggle(name: string, force?: boolean): boolean {
    wrote(`${this.owner.describe()} toggle ${name}`);
    const on = force ?? !this.names.has(name);
    if (on) this.names.add(name);
    else this.names.delete(name);
    return on;
  }
  contains(name: string): boolean {
    return this.names.has(name);
  }
  toString(): string {
    return [...this.names].join(' ');
  }
}

class FakeElement {
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  readonly classList = new FakeClassList(this);
  readonly dataset: Record<string, string>;
  readonly style: Record<string, unknown>;
  private text = '';
  private isHidden = false;

  constructor(readonly tagName: string) {
    this.dataset = new Proxy({} as Record<string, string>, {
      set: (target, key, value) => {
        wrote(`${this.describe()} data-${String(key)}`);
        target[key as string] = value;
        return true;
      },
    });
    const styleTarget: Record<string, unknown> = {
      setProperty: (name: string) => wrote(`${this.describe()} style ${name}`),
    };
    this.style = new Proxy(styleTarget, {
      set: (target, key, value) => {
        wrote(`${this.describe()} style.${String(key)}`);
        target[key as string] = value;
        return true;
      },
    });
  }

  describe(): string {
    return `<${this.tagName}.${this.classList.toString().split(' ')[0] ?? ''}>`;
  }

  set className(value: string) {
    wrote(`${this.describe()} className`);
    this.classList.set(value);
  }
  get className(): string {
    return this.classList.toString();
  }
  set textContent(value: string) {
    wrote(`${this.describe()} text "${value}"`);
    this.text = value;
    if (value === '') this.children.length = 0;
  }
  get textContent(): string {
    return this.text;
  }
  set hidden(value: boolean) {
    wrote(`${this.describe()} hidden`);
    this.isHidden = value;
  }
  get hidden(): boolean {
    return this.isHidden;
  }
  set src(_value: string) {
    wrote(`${this.describe()} src`);
  }
  set alt(_value: string) {
    wrote(`${this.describe()} alt`);
  }
  get lastElementChild(): FakeElement | null {
    return this.children[this.children.length - 1] ?? null;
  }
  appendChild(child: FakeElement): FakeElement {
    wrote(`${this.describe()} append`);
    child.parent = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(): void {
    wrote(`${this.describe()} replaceChildren`);
    this.children.length = 0;
  }
  remove(): void {
    wrote(`${this.describe()} remove`);
    if (!this.parent) return;
    const at = this.parent.children.indexOf(this);
    if (at >= 0) this.parent.children.splice(at, 1);
    this.parent = null;
  }
  setAttribute(name: string): void {
    wrote(`${this.describe()} attr ${name}`);
  }
  animate(): void {
    wrote(`${this.describe()} animate`);
  }
  append(...nodes: FakeElement[]): void {
    for (const node of nodes) this.appendChild(node);
  }
}

const uiRoot = new FakeElement('div');
(globalThis as Record<string, unknown>).document = {
  createElement: (tag: string) => new FakeElement(tag),
  createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
  getElementById: (id: string) => (id === 'ui' ? uiRoot : null),
};

const { HudView, fightCovered } = await import('./HudView');
const { events } = await import('../../core/events');

const FIGHTERS = [0, 1, 2, 3].map((slot) => ({ slot, characterId: 'brawler', nickname: '', teamId: slot % 2 }));

function makeHud(): InstanceType<typeof HudView> {
  return new HudView(
    { slot: 0, fighters: FIGHTERS, settings: () => ({ reducedMotion: false, haptics: false }) },
    { portrait: () => 'portrait.png', characterName: () => 'Brawler' },
  );
}

/** One step of a busy four-fighter boss fight in a wave level, as the fight feeds it. */
function feed(hud: InstanceType<typeof HudView>, damages: number[], boss: number, clock: string): void {
  damages.forEach((damage, slot) => hud.setPlayer(slot, damage, 3, false));
  hud.setBoss('Lava Golem', boss);
  hud.setWaves(2, 3);
  hud.setReadout([
    { label: 'TIME', value: clock },
    { label: 'WAVE', value: '2 / 3' },
  ]);
}

test('a quiet fight writes nothing to the page for 600 steps', () => {
  const hud = makeHud();
  // The first steps draw everything once (and a little float wobble in the sim).
  feed(hud, [0, 47.2, 96, 142], 0.62, '1:23');
  feed(hud, [0, 47.4, 96.1, 141.8], 0.6201, '1:23');
  writes = 0;
  log.length = 0;
  for (let step = 0; step < 600; step += 1) {
    // Damage only ever shows whole numbers, the boss bar 400 steps.
    feed(hud, [0, 47 + (step % 3) * 0.1, 96, 142], 0.62 + (step % 2) * 0.0005, '1:23');
  }
  assert.equal(writes, 0, `quiet steps wrote: ${log.slice(0, 5).join(', ')}`);
  hud.dispose();
});

test('a change writes only what changed', () => {
  const hud = makeHud();
  feed(hud, [0, 0, 0, 0], 1, '1:00');
  writes = 0;
  log.length = 0;
  hud.setPlayer(1, 12, 3, false);
  assert.deepEqual(log, ['<span.fh-num> text "12"', '<span.fh-num> animate']);

  writes = 0;
  log.length = 0;
  hud.setPlayer(1, 45, 3, false);
  assert.ok(log.includes('<div.fh-dmg> add fh-tone-1'), 'crossing 40 turns it yellow');
  assert.ok(log.includes('<div.fh-dmg> remove fh-tone-0'));

  writes = 0;
  log.length = 0;
  feed(hud, [0, 45, 0, 0], 1, '0:59');
  assert.deepEqual(log, ['<span.fh-chip-value> text "0:59"'], 'only the clock moved');
  hud.dispose();
});

test('reduced motion: the number changes colour but does not bump', () => {
  const hud = new HudView(
    { slot: 0, fighters: FIGHTERS, settings: () => ({ reducedMotion: true, haptics: false }) },
    { portrait: () => '', characterName: () => 'Brawler' },
  );
  hud.setPlayer(0, 0, 3, false);
  log.length = 0;
  hud.setPlayer(0, 50, 3, false);
  assert.ok(!log.some((line) => line.endsWith('animate')), 'no bump');
  assert.ok(log.includes('<div.fh-dmg> add fh-tone-1'), 'still changes colour');
  hud.dispose();
});

test('the wave pips count a cleared last wave', () => {
  const hud = makeHud();
  hud.setWaves(3, 3);
  log.length = 0;
  events.emit('waveCleared', { wave: 3, totalWaves: 3 });
  hud.setWaves(3, 3);
  const pipWrites = log.filter((line) => line.includes('className') || line.includes('append'));
  assert.ok(pipWrites.length > 0, 'the last pip turns done');
  hud.dispose();
});

test('the wave is shown once: the mode readout drops its wave count when the wave chip is up', () => {
  const items = [
    { label: 'Time left', value: '2:59' },
    { label: 'Wave', value: '4' },
  ];
  const withChip = makeHud();
  withChip.setWaves(4, 0);
  log.length = 0;
  withChip.setReadout(items);
  assert.ok(log.some((line) => line.includes('text "Time left"')), 'the clock is drawn');
  assert.ok(!log.some((line) => line.includes('text "Wave"')), 'no second wave count');
  withChip.dispose();

  const noChip = makeHud();
  log.length = 0;
  noChip.setReadout(items);
  assert.ok(log.some((line) => line.includes('text "Wave"')), 'with no wave chip the readout keeps its count');
  noChip.dispose();
});

test('each card\'s picture wears the look its fighter fights in', () => {
  const asked: string[] = [];
  new HudView(
    { slot: 0, fighters: [{ ...FIGHTERS[0]!, skin: 'gold' }, FIGHTERS[1]!], settings: () => ({ reducedMotion: false, haptics: false }) },
    { portrait: (id, skin) => { asked.push(`${id}:${skin ?? ''}`); return ''; }, characterName: () => 'Brawler' },
  );
  assert.deepEqual(asked, ['brawler:gold', 'brawler:']);
});

test('the key legend folds to its one chip and back, steps aside for a warning, and writes only on a change', () => {
  const hud = makeHud();
  // This HUD's own legend: the newest on the page (earlier tests' HUDs may still be there).
  const find = (node: FakeElement, name: string): FakeElement | null => {
    for (let i = node.children.length - 1; i >= 0; i -= 1) {
      const hit = find(node.children[i]!, name);
      if (hit) return hit;
    }
    return node.classList.contains(name) ? node : null;
  };
  const legend = find(uiRoot, 'fh-hints')!;
  assert.ok(legend, 'the legend is on the page');
  // The chip it folds to is marked: on keys the help key, the last of them.
  const keys = legend.children.filter((c) => c.classList.contains('fh-hint--key'));
  assert.equal(keys.length, 1, 'one chip to fold to');
  assert.equal(legend.children.indexOf(keys[0]!), legend.children.length - 1);
  assert.equal(legend.classList.contains('fh-hints--folded'), false, 'whole at the start');
  writes = 0;
  log.length = 0;
  hud.setLegend(true, true);
  assert.equal(writes, 0, 'no change, no writes');
  hud.setLegend(false, true);
  assert.equal(legend.classList.contains('fh-hints--folded'), true, 'folded');
  assert.ok(log.some((l) => l.includes('animate')), 'the fold pops in rather than jumping');
  hud.setLegend(false, false);
  assert.equal(legend.classList.contains('fh-hints--away'), true, 'out of the way of a warning');
  hud.setLegend(true, true);
  assert.equal(legend.classList.contains('fh-hints--folded'), false, 'whole again');
  assert.equal(legend.classList.contains('fh-hints--away'), false, 'back once the warning has gone');
  writes = 0;
  for (let i = 0; i < 100; i += 1) hud.setLegend(true, true);
  assert.equal(writes, 0, 'held: no writes');
  hud.dispose();
});

test('the legend counts the fight as covered only under another screen, never online inside its match screen', () => {
  const fight = {};
  const pause = {};
  const online = {};
  assert.equal(fightCovered(fight, fight, false), false, 'the fight on top: not covered');
  assert.equal(fightCovered(pause, fight, false), true, 'paused: covered, the legend shows whole');
  assert.equal(fightCovered(online, fight, true), false, 'online the match screen is on top, and the legend still folds');
});
