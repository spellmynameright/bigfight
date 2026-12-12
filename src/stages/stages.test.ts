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
const { loadThemePlates, decodedPlates, decodedKit, preloadStage, stageDecoded, resetPlatesForTest, PLATE_LAYERS, kitLayers } = await import('./plates');
const { PAINT_KITS } = await import('./paintKits');
const { buildScenery, plateRect, PLATE_OVERSCAN, ISLAND_OVERSCAN } = await import('./Scenery');
const { Motes, REDUCED_SHARE } = await import('./motes');
const { THEME_KITS } = await import('./themes');
const { LIVING, LIVING_PER_PLATE, SLOWEST_BREATH } = await import('./living');

type PlateImage = import('./plates').PlateImage;
const fakeImage = (url: string): PlateImage => ({ url, width: 16, height: 9 }) as unknown as PlateImage;
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
/** Either set's atlas of painted platform masses. */
const isAtlas = (url: string): boolean => /\/platforms(-hd)?\.webp$/.test(url);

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
  const stageId = STAGES.find((stage) => stage.theme === 'peak')!.id;
  await Promise.all([preloadStage(stageId), preloadStage(stageId)]);
  const kit = kitLayers('peak').map((layer) => `/backgrounds/peak/${layer}.webp`);
  assert.deepEqual(requested.slice(PLATE_LAYERS.peak.length), kit, 'the preload adds the platform art once');
  await preloadStage(stageId);
  assert.equal(requested.length, PLATE_LAYERS.peak.length + kit.length, 'a decoded theme is not fetched again');
});

/** A stage of every theme that has a painted platform kit. */
const PAINTED_STAGES = STAGES.filter((stage) => PAINT_KITS[stage.theme]);

test('a preloaded stage draws its painted platforms from the first frame, in one draw call', async () => {
  assert.ok(PAINTED_STAGES.length > 0);
  resetPlatesForTest(async (url) => fakeImage(url));
  for (const def of PAINTED_STAGES) {
    await preloadStage(def.id);
    assert.equal(stageDecoded(def.id), true, `${def.id}: decoded without its platform art`);
    const scene = new THREE.Scene();
    const stage = buildStage(def, scene);
    const paints = stage.group.children.filter((child) => child.name === 'stage-paint');
    assert.equal(paints.length, 1, `${def.id}: painted platforms must be one draw call`);
    const paint = paints[0] as THREE.Mesh;
    assert.equal(paint.userData.stagePart, true);
    const material = paint.material as THREE.ShaderMaterial;
    assert.equal(material.uniforms.map!.value.image, decodedKit(def.theme)![0]);
    const top = stage.group.getObjectByName('stage-top') as THREE.Mesh;
    assert.equal((top.material as THREE.MeshToonMaterial).map!.image, decodedKit(def.theme)![1], `${def.id}: the walking surface keeps the built texture`);
    stage.dispose();
    assert.equal(scene.children.length, 0);
  }
});

test('a device loads one set of a theme\'s platform art, the sharp one on large screens, and draws from it', async () => {
  for (const name of ['desktop', 'phone'] as const) {
    const requested: string[] = [];
    resetPlatesForTest(async (url) => { requested.push(url); return fakeImage(url); }, name);
    for (const def of PAINTED_STAGES) {
      await preloadStage(def.id);
      const set = PAINT_KITS[def.theme]![name];
      const atlases = requested.filter((url) => url.includes(`/backgrounds/${def.theme}/`) && isAtlas(url));
      assert.deepEqual(atlases, [`/backgrounds/${def.theme}/${set.file}.webp`], `${def.id}: ${name} loads ${atlases.join(', ')}`);
      const stage = buildStage(def, new THREE.Scene());
      const paint = stage.group.getObjectByName('stage-paint') as THREE.Mesh;
      const size = (paint.material as THREE.ShaderMaterial).uniforms.atlasSize!.value as THREE.Vector2;
      assert.deepEqual([size.x, size.y], [set.width, set.height], `${def.id}: ${name} draws another set's layout`);
      stage.dispose();
    }
  }
  assert.notEqual(PAINT_KITS.cavern!.desktop.file, PAINT_KITS.cavern!.phone.file);
});

test('a stage built before its platform art is decoded keeps the built platforms for the whole fight', async () => {
  resetPlatesForTest(async (url) => fakeImage(url));
  for (const def of PAINTED_STAGES) {
    const stage = buildStage(def, new THREE.Scene());
    assert.equal(stage.group.getObjectByName('stage-paint'), undefined, `${def.id}: painted without its art`);
    assert.ok(stage.group.getObjectByName('stage-face'), `${def.id}: no built platform faces`);
    await preloadStage(def.id);
    stage.update(1 / 60, { reducedMotion: false });
    assert.equal(stage.group.getObjectByName('stage-paint'), undefined, `${def.id}: art swapped in mid-fight`);
    stage.dispose();
  }
});

test('platform art that fails to load keeps the built platforms, never holds up the fight, and is tried again', async () => {
  const def = PAINTED_STAGES[0]!;
  let fail = true;
  const requested: string[] = [];
  resetPlatesForTest(async (url) => {
    requested.push(url);
    if (fail && isAtlas(url)) throw new Error(`missing ${url}`);
    return fakeImage(url);
  });
  const warn = console.warn;
  const warnings: unknown[] = [];
  console.warn = (...args: unknown[]) => { warnings.push(args[0]); };
  try {
    await preloadStage(def.id);
  } finally {
    console.warn = warn;
  }
  assert.equal(warnings.length, 1);
  assert.equal(stageDecoded(def.id), true, 'a failed kit still lets the fight start');
  assert.equal(decodedKit(def.theme), null);
  const stage = buildStage(def, new THREE.Scene());
  assert.equal(stage.group.getObjectByName('stage-paint'), undefined);
  stage.dispose();
  fail = false;
  const before = requested.length;
  await preloadStage(def.id);
  assert.ok(requested.slice(before).some((url) => isAtlas(url)), 'the next fight tries the art again');
  assert.ok(decodedKit(def.theme));
});

test('a stage is not decoded while its platform art is still loading', async () => {
  const def = PAINTED_STAGES[0]!;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  resetPlatesForTest(async (url) => {
    if (isAtlas(url)) await gate;
    return fakeImage(url);
  });
  const preload = preloadStage(def.id);
  await loadThemePlates(def.theme);
  await flush();
  assert.equal(stageDecoded(def.id), false);
  release();
  await preload;
  assert.equal(stageDecoded(def.id), true);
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

/** A plate's living-thing uniforms, as its shader would be given them. */
function livingOf(mesh: THREE.Mesh): { time: number; source: string; key: string } {
  const material = mesh.material as THREE.MeshBasicMaterial;
  const shader = { uniforms: {} as Record<string, { value: unknown }>, fragmentShader: THREE.ShaderLib.basic.fragmentShader, vertexShader: '' };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return { time: shader.uniforms.uLiveTime!.value as number, source: shader.fragmentShader, key: material.customProgramCacheKey() };
}

test('each stage\'s backdrop holds two slow living things, none faster than a slow breath', () => {
  for (const def of STAGES) {
    const plates = LIVING[def.theme];
    const things = new Set<string>();
    for (const [layer, effects] of Object.entries(plates)) {
      assert.ok(PLATE_LAYERS[def.theme].includes(layer), `${def.theme}: no ${layer} plate`);
      assert.ok(effects.length <= LIVING_PER_PLATE, `${def.theme} ${layer}: ${effects.length} living things on one plate`);
      for (const e of effects) {
        things.add('hue' in e ? `${e.kind} ${e.hue}` : `${e.kind} ${e.area}`);
        if (e.kind === 'glow') {
          assert.ok(e.period >= SLOWEST_BREATH && e.amount <= 0.2, `${def.theme}: a glow of ${e.amount} every ${e.period} s`);
        } else if (e.kind === 'spin') {
          const [x0, y0, x1, y1] = e.area;
          assert.ok(e.period >= SLOWEST_BREATH && x0 >= 0 && y0 >= 0 && x1 <= 1 && y1 <= 1 && x1 > x0);
          assert.ok(Math.abs((x1 - x0) * 16 - (y1 - y0) * 9) < 1e-6, `${def.theme}: the dial is not round`);
        } else if (e.kind === 'sway') {
          assert.ok(e.period >= SLOWEST_BREATH && Math.hypot(...e.offset) <= 0.005, `${def.theme}: a sway of ${e.offset} every ${e.period} s`);
        } else {
          // The pattern passes any one point at most once a slow breath.
          const passes = Math.abs(e.velocity[0] * e.scale[0]) + Math.abs(e.velocity[1] * e.scale[1]);
          assert.ok(passes <= 1 / SLOWEST_BREATH, `${def.theme}: a ${e.kind} passing ${passes.toFixed(2)} times a second`);
          assert.ok(e.amount <= 0.3, `${def.theme}: a ${e.kind} of ${e.amount}`);
        }
      }
    }
    assert.equal(things.size, 2, `${def.theme}: ${things.size} living things`);
  }
});

test('living things move with render time, hold still under reduced motion, and share one shader', async () => {
  resetPlatesForTest(async (url) => fakeImage(url));
  await loadThemePlates('volcano');
  const keys = new Set<string>();
  const group = new THREE.Group();
  const scenery = buildScenery('volcano', THEME_KITS.volcano, group);
  const far = group.getObjectByName('scenery-far') as THREE.Mesh;
  assert.equal(livingOf(far).time, 0);
  scenery.update(2, true);
  assert.equal(livingOf(far).time, 0, 'reduced motion moved the living things');
  scenery.update(2);
  assert.equal(livingOf(far).time, 2);
  const { source } = livingOf(far);
  assert.ok(source.includes('uLiveTime') && source.includes('texture2D(map, liveUv)') && !source.includes('#include <map_fragment>'),
    'the plate shader lost its living things');
  scenery.dispose();
  for (const theme of Object.keys(PLATE_LAYERS) as (keyof typeof PLATE_LAYERS)[]) {
    const g = new THREE.Group();
    const s = buildScenery(theme === 'launch' ? 'rooftop' : theme, THEME_KITS[theme === 'launch' ? 'rooftop' : theme], g, undefined, theme);
    const layers = g.getObjectByName('generated-scenery')!.children;
    s.update(0.5);
    s.update(2, true);
    for (const mesh of layers) {
      const state = livingOf(mesh as THREE.Mesh);
      assert.equal(state.time, 0.5, `${theme} ${mesh.name} should advance only with motion enabled`);
      keys.add(state.key);
    }
    s.dispose();
  }
  assert.equal(keys.size, 1, 'plates compile different shaders');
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
              for (const overscan of [PLATE_OVERSCAN, ISLAND_OVERSCAN]) {
                plateRect(rect, { x, y, z }, FOV, aspect, 1, FAR, index, layers, overscan);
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

test('Starfall visits load nine distinct skies and share the deck between visits', async () => {
  const { LEVELS, WORLD_ONE_END } = await import('../data/levels');
  const skies = new Set<string>();
  const requested: string[] = [];
  resetPlatesForTest(async url => { requested.push(url); return fakeImage(url); });
  for (const level of LEVELS.filter(level => level.id > WORLD_ONE_END)) {
    const def = STAGES.find(stage => stage.id === level.stageId)!;
    assert.equal(stageDecoded(def.id, level.id), false, level.name);
    await Promise.all([preloadStage(def.id, level.id), preloadStage(def.id, level.id)]);
    const stage = buildStage(def, new THREE.Scene(), level.id);
    await stage.ready;
    const sky = stage.group.getObjectByName('scenery-far') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    const url = (sky.material.map!.image as { url: string }).url;
    assert.equal(skies.has(url), false, level.name);
    skies.add(url);
    assert.equal(requested.filter(file => file === url).length, 1);
    assert.equal(requested.filter(file => file.includes('/' + def.theme + '/platforms')).length, 1);
    for (const layer of ['mid', 'near']) {
      assert.equal(requested.filter(file => file.endsWith('/' + def.theme + '/' + layer + '.webp')).length, 1, level.name);
    }
    assert.ok(stageDecoded(def.id, level.id));
    stage.dispose();
  }
  assert.equal(skies.size, 9);
  assert.equal(requested.filter(url => url.endsWith('/starfall-events.webp')).length, 1);
});
