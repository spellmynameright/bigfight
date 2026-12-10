import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

// Surfaces and the fallback sky are painted on 2D canvases; the test runner has no DOM.
const gradient = { addColorStop(): void {} };
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => (key in target ? target[key] : () => gradient),
  set: (target, key, value) => { target[key] = value; return true; },
});
(globalThis as { document?: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => context }),
};

const { STAGES } = await import('../data/stages');
const { buildStage } = await import('./StageBuilder');
const { loadThemePlates, decodedPlates, preloadStage, stageDecoded, resetPlatesForTest, PLATE_LAYERS } = await import('./plates');
const { buildScenery, plateRect } = await import('./Scenery');
const { Motes, REDUCED_SHARE } = await import('./motes');
const { THEME_KITS } = await import('./themes');

type PlateImage = import('./plates').PlateImage;
const fakeImage = (url: string): PlateImage => ({ url, width: 16, height: 9 }) as unknown as PlateImage;
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test('every stage builds, marks each part as stage, and lets platform tops take shadows', async () => {
  resetPlatesForTest(async (url) => fakeImage(url));
  for (const def of STAGES) {
    const scene = new THREE.Scene();
    const stage = buildStage(def, scene);
    await stage.ready;
    let drawn = 0;
    stage.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line)) return;
      drawn += 1;
      assert.equal(object.userData.stagePart, true, `${def.id}: ${object.name} is not marked as stage`);
    });
    assert.ok(drawn > 0);
    const top = stage.group.getObjectByName('stage-top') as THREE.Mesh;
    assert.ok(top, `${def.id}: no platform top mesh`);
    assert.equal(top.receiveShadow, true);
    const motes = stage.group.children.filter((child) => child instanceof THREE.Points);
    assert.equal(motes.length, 1, `${def.id}: motes must be one draw call`);
    stage.update(1 / 60, { reducedMotion: false });
    stage.dispose();
    assert.equal(scene.children.length, 0, `${def.id}: dispose leaves the stage in the scene`);
  }
});

test('a theme\'s plates load once, are shared by repeated calls and stay decoded', async () => {
  const requested: string[] = [];
  resetPlatesForTest(async (url) => { requested.push(url); return fakeImage(url); });
  const [first, second] = await Promise.all([loadThemePlates('peak'), loadThemePlates('peak')]);
  assert.equal(first, second);
  assert.deepEqual(requested, PLATE_LAYERS.peak.map((layer) => `/backgrounds/peak/${layer}.webp`));
  assert.equal(decodedPlates('peak'), first);
  await preloadStage(STAGES.find((stage) => stage.theme === 'peak')!.id);
  assert.equal(requested.length, PLATE_LAYERS.peak.length, 'a decoded theme is not fetched again');
});

test('a failed plate rejects the preload and the next fight tries again', async () => {
  let fail = true;
  resetPlatesForTest(async (url) => {
    if (fail) throw new Error(`missing ${url}`);
    return fakeImage(url);
  });
  const stageId = STAGES.find((stage) => stage.theme === 'ice')!.id;
  await assert.rejects(preloadStage(stageId));
  assert.equal(decodedPlates('ice'), null);
  assert.equal(stageDecoded(stageId), false);
  fail = false;
  await preloadStage(stageId);
  assert.ok(decodedPlates('ice'));
  assert.equal(stageDecoded(stageId), true);
});

test('an unknown stage rejects the preload instead of throwing', async () => {
  resetPlatesForTest(async (url) => fakeImage(url));
  let pending: Promise<void> | null = null;
  assert.doesNotThrow(() => { pending = preloadStage('no-such-stage'); });
  await assert.rejects(pending!);
  assert.equal(stageDecoded('no-such-stage'), false);
});

test('a decoder that throws outright still rejects instead of escaping', async () => {
  resetPlatesForTest(() => { throw new Error('no decoder'); });
  await assert.rejects(loadThemePlates('cavern'));
});

test('only the two most recent themes stay decoded', async () => {
  resetPlatesForTest(async (url) => fakeImage(url));
  await loadThemePlates('rooftop');
  await loadThemePlates('cavern');
  await loadThemePlates('rooftop');
  await loadThemePlates('volcano');
  assert.ok(decodedPlates('rooftop'));
  assert.ok(decodedPlates('volcano'));
  assert.equal(decodedPlates('cavern'), null);
});

function plateState(group: THREE.Group): { opacity: number[]; fallback: boolean; ready: boolean } {
  const plates = group.getObjectByName('generated-scenery')!;
  return {
    opacity: plates.children.map((mesh) => ((mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity),
    fallback: group.getObjectByName('procedural-scenery-fallback')!.visible,
    ready: Boolean(plates.userData.ready),
  };
}

test('preloaded plates are on screen from the first frame with no stand-in', async () => {
  resetPlatesForTest(async (url) => fakeImage(url));
  await loadThemePlates('graveyard');
  const group = new THREE.Group();
  const scenery = buildScenery('graveyard', THEME_KITS.graveyard, group);
  assert.deepEqual(plateState(group), { opacity: [1, 1], fallback: false, ready: true });
  await scenery.ready;
  scenery.dispose();
});

test('late plates fade in over the painted sky, and a failed load keeps the sky', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  resetPlatesForTest(async (url) => { await gate; return fakeImage(url); });
  const group = new THREE.Group();
  const late = buildScenery('finale', THEME_KITS.finale, group);
  assert.deepEqual(plateState(group), { opacity: [0, 0], fallback: true, ready: false });
  release();
  await late.ready;
  late.update(0.1);
  const midway = plateState(group);
  assert.ok(midway.opacity[0]! > 0 && midway.opacity[0]! < 1 && midway.fallback);
  for (let i = 0; i < 30; i += 1) late.update(1 / 60);
  assert.deepEqual(plateState(group), { opacity: [1, 1], fallback: false, ready: true });
  late.dispose();

  const warn = console.warn;
  console.warn = () => {};
  try {
    resetPlatesForTest(async () => { throw new Error('offline'); });
    const failed = new THREE.Group();
    const scenery = buildScenery('ghostship', THEME_KITS.ghostship, failed);
    await scenery.ready;
    for (let i = 0; i < 60; i += 1) scenery.update(1 / 60);
    assert.deepEqual(plateState(failed), { opacity: [0, 0], fallback: true, ready: false });
    scenery.dispose();
  } finally {
    console.warn = warn;
  }
  await flush();
});

test('backdrop plates cover the whole view for every camera the fight can use', () => {
  const rect = { dx: 0, dy: 0, distance: 0, width: 0, height: 0, viewWidth: 0, viewHeight: 0 };
  // The fight camera: src/render/Renderer.ts.
  const FOV = 42;
  const FAR = 200;
  let checked = 0;
  for (const layers of [2, 3]) {
    for (let index = 0; index < layers; index += 1) {
      for (const z of [10.5, 16, 24, 32]) {
        for (const aspect of [4 / 3, 16 / 10, 16 / 9, 19.5 / 9, 21 / 9]) {
          for (const x of [-26, -12, 0, 12, 26]) {
            for (const y of [-12, 0, 3, 14, 24]) {
              plateRect(rect, { x, y, z }, FOV, aspect, 1, FAR, index, layers);
              const where = `layer ${index}/${layers} camera (${x}, ${y}, ${z}) aspect ${aspect.toFixed(2)}`;
              assert.ok(Math.abs(rect.dx) + rect.viewWidth / 2 <= rect.width / 2, `${where}: a side edge shows`);
              assert.ok(Math.abs(rect.dy) + rect.viewHeight / 2 <= rect.height / 2, `${where}: a top or bottom edge shows`);
              assert.ok(rect.distance > z && rect.distance <= FAR, `${where}: plate is not behind the stage`);
              checked += 1;
            }
          }
        }
      }
    }
  }
  assert.ok(checked > 0);
});

test('reduced motion draws half the motes at half the speed', () => {
  for (const [theme, kit] of Object.entries(THEME_KITS)) {
    const motes = new Motes(kit.motes, STAGES[0]!.blast);
    motes.update(1, false);
    assert.equal(motes.drawn, kit.motes.count, theme);
    assert.equal(motes.clock, 1);
    motes.update(1, true);
    assert.equal(motes.drawn, Math.ceil(kit.motes.count * REDUCED_SHARE), theme);
    assert.ok(motes.drawn <= Math.ceil(kit.motes.count / 2));
    assert.equal(motes.clock, 1.5);
    motes.update(1, false);
    assert.equal(motes.drawn, kit.motes.count, theme);
    motes.dispose();
  }
});
