// Run against a dev server, e.g. node scripts/check-backgrounds.mjs http://localhost:5192/bigfight/
//
// npx tsx scripts/check-backgrounds.mjs readability <url> [--write] measures how well the
// lightest and the darkest fighter stand off every stage, and how every enemy's and boss's
// own colour stands off the floor, and with --write records it in src/stages/readability.json
// with a fingerprint of everything the stage draws behind them; src/stages/readability.test.ts
// holds the readings to the bars and to that fingerprint.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
if (process.argv[2] === 'readability') {
  await readability(process.argv[3] ?? 'http://localhost:5192/bigfight/', process.argv.includes('--write'));
  process.exit(0);
}
const url=process.argv[2]??'http://localhost:5192/bigfight/';
const browser=await chromium.launch({args:['--mute-audio','--enable-gpu','--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])]});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
mkdirSync('background-lab/campaign-captures',{recursive:true});
const result=[];
try {
await page.goto(url);await page.waitForFunction(()=>window.bigfight);
await page.evaluate(()=>window.bigfight.stop());
const levels = await page.evaluate(async (base) => (await import(`${base}src/data/levels.ts`)).LEVELS.map(l => l.id), new URL(url).pathname);
assert.ok(levels.length > 0);
for(const level of levels){
 await page.evaluate(async({level,base})=>{const g=window.bigfight;const{GameplayScreen}=await import(`${base}src/screens/GameplayScreen.ts`);g.screens.replace(new GameplayScreen({levelId:level,characterId:'volt',seed:12345}));},{level,base:new URL(url).pathname});
 await page.waitForFunction(()=>window.bigfight.renderer.scene.getObjectByName('generated-scenery')?.userData.ready);
 const state=await page.evaluate(()=>{const g=window.bigfight;for(let i=0;i<240;i++)g.screens.update(1/60);g.screens.render(1);g.renderer.render(1/60);const s=g.renderer.scene.getObjectByName('generated-scenery');return {layers:s.children.length,fallback:g.renderer.scene.getObjectByName('procedural-scenery-fallback').visible,sceneryGroups:g.renderer.scene.children.flatMap(c=>c.children??[]).filter(c=>c.name==='generated-scenery').length}});
 assert.equal(state.fallback,false);assert.equal(state.sceneryGroups,1);
 await page.screenshot({path:`background-lab/campaign-captures/level-${String(level).padStart(2,'0')}.png`});
 result.push({level,...state});
}
// Camera bounds, tall and ultrawide screens, and both rendering tiers.
for(const [width,height]of [[390,844],[844,390],[1920,600]]){
 await page.setViewportSize({width,height});
 for(const quality of ['mobile','high']){
 const covered=await page.evaluate(({quality})=>{const g=window.bigfight;g.renderer.setQuality(quality);g.renderer.onResize();for(const[x,y,z]of[[-24,18,16],[24,-10,30],[0,35,30]]){g.renderer.camera.position.set(x,y,z);g.renderer.render(1/60);const mesh=g.renderer.scene.getObjectByName('scenery-far'),camera=g.renderer.camera;const corners=[[-.5,-.5],[.5,.5]].map(([x,y])=>mesh.position.clone().set(x,y,0).applyMatrix4(mesh.matrixWorld).project(camera));if(corners[0].x> -1||corners[0].y> -1||corners[1].x<1||corners[1].y<1)return false}return true},{quality});
 assert.equal(covered,true,`${width}x${height} ${quality} uncovered edge`);
 }
}
// Failed asset load must leave the full existing scenery intact.
await page.route('**/backgrounds/rooftop/near.webp',r=>r.abort());
await page.evaluate(async(base)=>{const{GameplayScreen}=await import(`${base}src/screens/GameplayScreen.ts`);window.bigfight.screens.replace(new GameplayScreen({levelId:1,characterId:'volt'}));},new URL(url).pathname);
await page.waitForTimeout(250);
assert.equal(await page.evaluate(()=>window.bigfight.renderer.scene.getObjectByName('procedural-scenery-fallback').visible),true);
// Delayed loads finishing after stage disposal must not revive removed scenery.
await page.unroute('**/backgrounds/rooftop/near.webp');
await page.route('**/backgrounds/cavern/*.webp',async r=>{await new Promise(resolve=>setTimeout(resolve,250));await r.continue();});
await page.evaluate(async(base)=>{const{GameplayScreen}=await import(`${base}src/screens/GameplayScreen.ts`);const g=window.bigfight;g.screens.replace(new GameplayScreen({levelId:2,characterId:'volt'}));g.screens.replace(new GameplayScreen({levelId:1,characterId:'volt'}));},new URL(url).pathname);
await page.waitForFunction(()=>window.bigfight.renderer.scene.getObjectByName('generated-scenery')?.userData.ready);
await page.waitForTimeout(400);
assert.equal(await page.evaluate(()=>window.bigfight.renderer.scene.children.flatMap(c=>c.children??[]).filter(c=>c.name==='generated-scenery').length),1);
assert.deepEqual(errors,[]);
writeFileSync('background-lab/campaign-captures/check-results.json',JSON.stringify({levels:result,errors,cameraCoverage:'passed: 3 viewports x 2 tiers x 3 camera extremes',failedLoad:'fallback retained',lateLoad:'disposed stage stayed removed'},null,2));
console.log(result.length, 'campaign levels, stage replacement, camera coverage, both quality tiers, failed load, and late disposal: passed.');
} finally {await browser.close()}

/**
 * The readability measurement: for each stage, the lightest and the darkest
 * fighter on every place a fighter can stand (every 2 units along each
 * platform top), at the steady and the dynamic camera's widest framing, on a
 * desktop and a phone held sideways. Each fighter is drawn shown and hidden in
 * the same frame state; along its silhouette's edge each pixel scores the WCAG
 * contrast between the edge band (its darkest or lightest third, whichever
 * stands out more) and what is drawn behind it. A place where the fighter is
 * cut by the screen edge is left out.
 */
async function readability(url, write) {
  const { READ_FIGHTERS, READ_SIZES, READ_CAMERAS, MEDIAN_BAR, SHARE_BAR, READ_ENEMIES, FLOOR_BAR, FLOOR_DIFFERENCE_BAR, bossesOn, stageFingerprint } = await import('../src/stages/readability.ts');
  const { STAGES } = await import('../src/data/stages.ts');
  const base = new URL(url).pathname;
  const stages = {};
  for (const def of STAGES) stages[def.id] = { theme: def.theme, fingerprint: stageFingerprint(def.theme), readings: [], bodies: [] };
  const browser = await chromium.launch({ args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    for (const size of READ_SIZES) {
      const [width, height] = size.split('x').map(Number);
      const touch = width < 1000;
      const context = await browser.newContext(touch
        ? { viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
        : { viewport: { width, height }, deviceScaleFactor: 1 });
      if (touch) await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${url}?trailer`);
      await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 30000 });
      for (const def of STAGES) {
        const rows = await page.evaluate(measureStage, { stageId: def.id, fighters: READ_FIGHTERS, cameras: READ_CAMERAS, touch, base });
        for (const fighter of READ_FIGHTERS) {
          for (const camera of READ_CAMERAS) {
            const mine = rows.filter((row) => row.fighter === fighter && row.camera === camera && !row.cut);
            assert.ok(mine.length > 0, `${def.id} ${size}: ${fighter} was never measured at the ${camera} camera`);
            const median = mine.reduce((a, b) => (b.median < a.median ? b : a));
            const share = mine.reduce((a, b) => (b.share < a.share ? b : a));
            stages[def.id].readings.push({ size, camera, fighter, median: median.median, medianAt: [median.x, median.y], share: share.share, shareAt: [share.x, share.y] });
            const ok = median.median >= MEDIAN_BAR && share.share >= SHARE_BAR;
            console.log(`${size.padStart(9)} ${def.id.padEnd(11)} ${fighter.padEnd(6)} ${camera.padEnd(6)} ${median.median.toFixed(2)}:1 ${share.share.toFixed(1)}% ${ok ? 'ok' : 'UNDER THE BAR'}`);
          }
        }
        const groups = [{ kind: 'field', ids: [...READ_FIGHTERS, ...READ_ENEMIES] }, ...bossesOn(def.id).map((id) => ({ kind: 'boss', ids: [id] }))];
        for (const group of groups) {
          const bodies = await page.evaluate(measureBodies, { stageId: def.id, group, fighters: READ_FIGHTERS, cameras: READ_CAMERAS, touch, base });
          for (const subject of group.ids) {
            const mine = bodies.filter((row) => row.subject === subject);
            assert.ok(mine.some((row) => row.floor !== undefined), `${def.id} ${size}: ${subject} was never measured on the floor`);
            const middle = (key) => {
              const values = mine.map((row) => row[key]).filter((value) => value !== undefined).sort((a, b) => a - b);
              return values.length ? values[Math.floor(values.length / 2)] : null;
            };
            const kind = READ_FIGHTERS.includes(subject) ? 'fighter' : group.kind === 'boss' ? 'boss' : 'enemy';
            const reading = { size, subject, kind, floor: middle('floor'), floorDifference: middle('floorDifference'), band: middle('band'), bandDifference: middle('bandDifference') };
            stages[def.id].bodies.push(reading);
            const ok = reading.floor >= FLOOR_BAR || reading.floorDifference >= FLOOR_DIFFERENCE_BAR;
            console.log(`${size.padStart(9)} ${def.id.padEnd(11)} ${subject.padEnd(16)} floor ${reading.floor.toFixed(2)}:1 / ${reading.floorDifference.toFixed(0)} ${ok ? 'ok' : 'under the floor bar'}`);
          }
        }
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (write) {
    writeFileSync(new URL('../src/stages/readability.json', import.meta.url), `${JSON.stringify(stages, null, 2)}\n`);
    console.log('Wrote src/stages/readability.json.');
  }
}

/** Runs in the page: every place on one stage, each fighter alone, each camera. */
async function measureStage({ stageId, fighters, cameras, touch, base }) {
  const { game, GameplayScreen, data } = window.__bf;
  game.persist = () => {};
  game.save.levelsBeaten = data.LEVELS.length;
  game.save.settings.controlsSeen = true;
  game.stop();
  const { buildIntentSources } = await import(`${base}src/match/sources.ts`);
  const cam = await import(`${base}src/render/CameraRig.ts`);
  const plates = performance.getEntriesByType('resource').map((entry) => entry.name).find((name) => name.includes('/src/stages/plates.ts'));
  await (await import(plates ?? `${base}src/stages/plates.ts`)).preloadStage(stageId);
  const match = {
    mode: 'ffa', stageId, stocks: 3, crates: false, powerupIds: [], seed: 7,
    players: fighters.map((characterId, slot) => ({ slot, characterId, weaponId: 'practiceSword', sidekickId: null, teamId: slot + 1, nickname: '' })),
  };
  const screen = new GameplayScreen({
    characterId: fighters[0], match, intentSources: buildIntentSources(match, game.input), localSlot: 0,
    onLevelEnd: () => {}, onMatchEnd: () => {}, onOutcome: () => {},
  });
  game.screens.replace(screen);
  for (let i = 0; i < 260; i += 1) { game.screens.update(1 / 60); game.screens.render(1); }
  const renderer = game.renderer;
  const camera = renderer.camera;
  const gl = renderer.renderer.getContext();
  const stage = screen.stage.def;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const LUT = new Float32Array(256).map((_, i) => lin(i));
  const lum = (buf, i) => 0.2126 * LUT[buf[i]] + 0.7152 * LUT[buf[i + 1]] + 0.0722 * LUT[buf[i + 2]];
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const subjects = fighters.map((name, k) => ({ name, f: screen.players[k] }));
  const park = (s) => { s.f.body.pos.x = 1000; s.f.body.pos.y = 1000; s.f.group.position.set(1000, 1000, 0); };
  const put = (s, x, y) => {
    s.f.body.pos.x = x; s.f.body.pos.y = y; s.f.body.vel.x = 0; s.f.body.vel.y = 0;
    s.f.group.position.set(x, y, 0);
    s.f.group.visible = true;
  };
  // The fighter's ground shadow is not its silhouette: it casts none while measured.
  for (const s of subjects) {
    park(s);
    s.f.group.traverse((o) => {
      if (o.userData.outlineHull) o.castShadow = false;
      if (o.isMesh && o.material?.type === 'MeshBasicMaterial' && o.material.transparent && o.material.opacity < 0.5) o.visible = false;
    });
  }
  const steady = cam.steadyTarget(stage, camera.fov, camera.aspect, touch);
  let minX = Infinity, maxX = -Infinity, lowTop = Infinity, highTop = -Infinity;
  for (const p of stage.platforms) { minX = Math.min(minX, p.x - p.w / 2); maxX = Math.max(maxX, p.x + p.w / 2); lowTop = Math.min(lowTop, p.y); highTop = Math.max(highTop, p.y); }
  const far = cam.frameTarget({ minX: minX - 1, maxX: maxX + 1, feetY: lowTop, topY: highTop + 3.4, floorY: lowTop }, camera.fov, camera.aspect, touch, stage.blast, cam.CAM_NEAR, cam.CAM_FAR);
  const views = { steady, far };
  const spots = [];
  for (const p of stage.platforms) {
    const half = p.w / 2 - 0.8;
    const n = Math.max(1, Math.round(half));
    for (let k = 0; k <= n; k += 1) spots.push({ x: Math.round((p.x - half + (2 * half * k) / n) * 100) / 100, y: p.y });
  }
  const W = gl.drawingBufferWidth;
  const H = gl.drawingBufferHeight;
  const point = camera.position.clone();
  const boxOf = (s) => {
    const b = s.f.body;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of [[-1, -0.3], [1, -0.3], [-1, 1], [1, 1]].map(([sx, sy]) => [b.pos.x + sx * b.halfW * 1.8, sy < 0 ? b.pos.y + sy : b.pos.y + b.height * 1.45])) {
      point.set(x, y, 0).project(camera);
      const px = (point.x * 0.5 + 0.5) * W;
      const py = (point.y * 0.5 + 0.5) * H;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    x0 = Math.max(0, Math.floor(x0 - 12)); y0 = Math.max(0, Math.floor(y0 - 12));
    x1 = Math.min(W, Math.ceil(x1 + 12)); y1 = Math.min(H, Math.ceil(y1 + 12));
    return x1 - x0 < 4 || y1 - y0 < 4 ? null : { x0, y0, w: x1 - x0, h: y1 - y0 };
  };
  const draw = () => renderer.draw();
  const read = (r) => { const buf = new Uint8Array(r.w * r.h * 4); gl.readPixels(r.x0, r.y0, r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, buf); return buf; };
  // The fighter drawn alone, so a thing in front of it is not taken for its edge.
  const alone = (obj, r) => {
    const three = renderer.renderer;
    const tagged = [];
    obj.traverse((c) => { if (c.visible && !/shadow|blob/i.test(c.name) && !c.layers.isEnabled(31)) { c.layers.enable(31); tagged.push(c); } });
    const background = renderer.scene.background;
    renderer.scene.background = null;
    const layers = camera.layers.mask;
    camera.layers.set(30);
    three.render(renderer.scene, camera);
    const empty = read(r);
    camera.layers.set(31);
    three.render(renderer.scene, camera);
    const only = read(r);
    camera.layers.mask = layers;
    renderer.scene.background = background;
    tagged.forEach((c) => c.layers.disable(31));
    const out = new Uint8Array(r.w * r.h);
    for (let i = 0; i < r.w * r.h; i += 1) {
      const o = i * 4;
      if (Math.abs(only[o] - empty[o]) + Math.abs(only[o + 1] - empty[o + 1]) + Math.abs(only[o + 2] - empty[o + 2]) > 24) out[i] = 1;
    }
    return out;
  };
  const score = (s) => {
    const r = boxOf(s);
    if (!r) return null;
    draw();
    const shown = read(r);
    s.f.group.visible = false;
    draw();
    const hidden = read(r);
    s.f.group.visible = true;
    // Which pixels are the fighter is read without the glow pass, which spreads past the edge.
    const tier = renderer._tier;
    renderer._tier = 'shape';
    draw();
    const shownShape = read(r);
    s.f.group.visible = false;
    draw();
    const hiddenShape = read(r);
    s.f.group.visible = true;
    renderer._tier = tier;
    const full = alone(s.f.group, r);
    const { w, h } = r;
    const mask = new Uint8Array(w * h);
    let count = 0;
    for (let i = 0; i < w * h; i += 1) {
      const o = i * 4;
      if (full[i] && Math.abs(shownShape[o] - hiddenShape[o]) + Math.abs(shownShape[o + 1] - hiddenShape[o + 1]) + Math.abs(shownShape[o + 2] - hiddenShape[o + 2]) > 24) { mask[i] = 1; count += 1; }
    }
    if (count < 20) return null;
    const rad = Math.round(3 * H / 1080) + 2;
    const scores = [];
    const band = [];
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = y * w + x;
        if (!mask[i] || (full[i - 1] && full[i + 1] && full[i - w] && full[i + w]) || (x + y) % 2) continue;
        band.length = 0;
        let bg = 0;
        for (let dy = -rad; dy <= rad; dy += 1) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -rad; dx <= rad; dx += 1) {
            const xx = x + dx;
            if (xx < 0 || xx >= w || !mask[yy * w + xx]) continue;
            const o = (yy * w + xx) * 4;
            band.push(lum(shown, o));
            bg += lum(hidden, o);
          }
        }
        if (band.length < 3) continue;
        bg /= band.length;
        band.sort((a, b) => a - b);
        const third = Math.max(1, Math.floor(band.length / 3));
        let dark = 0, light = 0;
        for (let k = 0; k < third; k += 1) { dark += band[k]; light += band[band.length - 1 - k]; }
        scores.push(Math.max(ratio(dark / third, bg), ratio(light / third, bg)));
      }
    }
    if (scores.length < 10) return null;
    scores.sort((a, b) => a - b);
    return {
      median: Math.round(scores[Math.floor(scores.length / 2)] * 100) / 100,
      share: Math.round((scores.filter((v) => v >= 3).length / scores.length) * 1000) / 10,
      cut: r.x0 <= 0 || r.y0 <= 0 || r.x0 + r.w >= W || r.y0 + r.h >= H,
    };
  };
  const rows = [];
  for (const name of cameras) {
    const t = views[name];
    camera.position.set(t.x, t.y, t.dist); camera.rotation.set(0, 0, 0); camera.updateMatrixWorld();
    for (const s of subjects) {
      for (const spot of spots) {
        for (const o of subjects) park(o);
        put(s, spot.x, spot.y);
        const m = score(s);
        if (m) rows.push({ camera: name, fighter: s.name, x: spot.x, y: spot.y, ...m });
      }
    }
  }
  return rows;
}

/**
 * Runs in the page: how each body's own colour stands off the floor under it and
 * the backdrop behind it, on every place a fighter can stand, at each camera. A
 * body is drawn alone with and without its ink; its fill is what it covers
 * without ink, shrunk by two pixels at 1080 rows past its blended edge, less
 * where the ink shows over it. Its value is the fill's median luminance as played (a highlight or the
 * glow does not pass for its colour) and its colour their mean in linear light.
 * From the frame drawn with the body hidden: the floor is the walking surface
 * (the stage-top mesh) under its columns within a quarter of its height of its
 * feet, the backdrop its own pixels where no platform part is drawn.
 */
async function measureBodies({ stageId, group, fighters, cameras, touch, base }) {
  const { game, GameplayScreen, data } = window.__bf;
  game.persist = () => {};
  game.save.levelsBeaten = data.LEVELS.length;
  game.save.settings.controlsSeen = true;
  game.stop();
  const { buildIntentSources } = await import(`${base}src/match/sources.ts`);
  const cam = await import(`${base}src/render/CameraRig.ts`);
  const plates = performance.getEntriesByType('resource').map((entry) => entry.name).find((name) => name.includes('/src/stages/plates.ts'));
  await (await import(plates ?? `${base}src/stages/plates.ts`)).preloadStage(stageId);
  const boss = group.kind === 'boss';
  const match = boss
    ? { mode: 'campaign', levelId: 0, level: { id: 0, parSeconds: 0, name: 'Measure', stageId, bossId: group.ids[0], goldReward: 0, waves: [] },
      stocks: 3, crates: false, powerupIds: [], seed: 7,
      players: [{ slot: 0, characterId: fighters[0], weaponId: 'practiceSword', sidekickId: null, teamId: 1, nickname: '' }] }
    : { mode: 'ffa', stageId, stocks: 3, crates: false, powerupIds: [], seed: 7,
      players: fighters.map((characterId, slot) => ({ slot, characterId, weaponId: 'practiceSword', sidekickId: null, teamId: slot + 1, nickname: '' })) };
  const screen = new GameplayScreen({
    characterId: fighters[0], match, intentSources: buildIntentSources(match, game.input), localSlot: 0,
    onLevelEnd: () => {}, onMatchEnd: () => {}, onOutcome: () => {},
  });
  game.screens.replace(screen);
  for (let i = 0; i < 200; i += 1) { game.screens.update(1 / 60); game.screens.render(1); }
  const renderer = game.renderer;
  const camera = renderer.camera;
  const three = renderer.renderer;
  const gl = three.getContext();
  const stage = screen.stage.def;
  const subjects = [];
  const others = [];
  if (boss) {
    if (!screen.boss) screen.spawnBoss(game);
    subjects.push({ name: group.ids[0], f: screen.boss });
    others.push(...screen.players);
  } else {
    screen.players.forEach((f, k) => subjects.push({ name: fighters[k], f }));
    for (const id of group.ids.filter((id) => !fighters.includes(id))) subjects.push({ name: id, f: screen.spawnMob(game, id, { x: 0, y: 3 }) });
  }
  const parkBody = (f) => { f.body.pos.x = 1000; f.body.pos.y = 1000; f.group.position.set(1000, 1000, 0); };
  const put = (s, x, y) => {
    s.f.body.pos.x = x; s.f.body.pos.y = y; s.f.body.vel.x = 0; s.f.body.vel.y = 0;
    s.f.group.position.set(x, y, 0);
    s.f.group.visible = true;
  };
  for (const f of others) parkBody(f);
  for (const s of subjects) {
    parkBody(s.f);
    s.f.group.traverse((o) => { if (o.isMesh && o.material?.type === 'MeshBasicMaterial' && o.material.transparent && o.material.opacity < 0.5) o.visible = false; });
  }
  const steady = cam.steadyTarget(stage, camera.fov, camera.aspect, touch);
  let minX = Infinity, maxX = -Infinity, lowTop = Infinity, highTop = -Infinity;
  for (const p of stage.platforms) { minX = Math.min(minX, p.x - p.w / 2); maxX = Math.max(maxX, p.x + p.w / 2); lowTop = Math.min(lowTop, p.y); highTop = Math.max(highTop, p.y); }
  const far = cam.frameTarget({ minX: minX - 1, maxX: maxX + 1, feetY: lowTop, topY: highTop + 3.4, floorY: lowTop }, camera.fov, camera.aspect, touch, stage.blast, cam.CAM_NEAR, cam.CAM_FAR);
  const views = { steady, far };
  const spots = [];
  for (const p of stage.platforms) {
    const half = p.w / 2 - 0.8;
    const n = Math.max(1, Math.round(half));
    for (let k = 0; k <= n; k += 1) spots.push({ x: Math.round((p.x - half + (2 * half * k) / n) * 100) / 100, y: p.y });
  }
  const W = gl.drawingBufferWidth;
  const H = gl.drawingBufferHeight;
  const LUT = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const lumAt = (buf, o) => 0.2126 * LUT[buf[o]] + 0.7152 * LUT[buf[o + 1]] + 0.0722 * LUT[buf[o + 2]];
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const lab = ([r, g, b]) => {
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  };
  const difference = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  const middle = (values) => { values.sort((a, b) => a - b); return values[Math.floor(values.length / 2)]; };
  const point = camera.position.clone();
  const project = (x, y) => { point.set(x, y, 0).project(camera); return [(point.x * 0.5 + 0.5) * W, (point.y * 0.5 + 0.5) * H]; };
  const boxOf = (s) => {
    const b = s.f.body;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of [[-1, -0.6], [1, -0.6], [-1, 1.6], [1, 1.6]].map(([sx, sy]) => [b.pos.x + sx * b.halfW * 2.2, sy < 0 ? b.pos.y + sy : b.pos.y + b.height * sy])) {
      const [px, py] = project(x, y);
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    x0 = Math.max(0, Math.floor(x0 - 16)); y0 = Math.max(0, Math.floor(y0 - 16));
    x1 = Math.min(W, Math.ceil(x1 + 16)); y1 = Math.min(H, Math.ceil(y1 + 16));
    return x1 - x0 < 6 || y1 - y0 < 6 ? null : { x0, y0, w: x1 - x0, h: y1 - y0 };
  };
  const read = (r) => { const buf = new Uint8Array(r.w * r.h * 4); gl.readPixels(r.x0, r.y0, r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, buf); return buf; };
  let ColorType = null;
  renderer.scene.traverse((o) => { if (!ColorType && o.material?.color?.isColor) ColorType = o.material.color.constructor; });
  // Draws only what `keep` picks under `roots` (on layer 31) over nothing; what the scene never draws is skipped.
  const drawAlone = (roots, keep, r) => {
    const tagged = [];
    for (const root of roots) root.traverse((c) => {
      if (!c.visible || c.layers.mask === 0 || !keep(c) || c.layers.isEnabled(31)) return;
      c.layers.enable(31); tagged.push(c);
    });
    const background = renderer.scene.background;
    const clearColor = three.getClearColor(new ColorType());
    const clearAlpha = three.getClearAlpha();
    renderer.scene.background = null;
    three.setClearColor(0x000000, 0);
    const layers = camera.layers.mask;
    camera.layers.set(30);
    three.render(renderer.scene, camera);
    const empty = read(r);
    camera.layers.set(31);
    three.render(renderer.scene, camera);
    const shown = read(r);
    camera.layers.mask = layers;
    renderer.scene.background = background;
    three.setClearColor(clearColor, clearAlpha);
    tagged.forEach((c) => c.layers.disable(31));
    const mask = new Uint8Array(r.w * r.h);
    for (let i = 0; i < mask.length; i += 1) {
      const o = i * 4;
      if (Math.abs(shown[o] - empty[o]) + Math.abs(shown[o + 1] - empty[o + 1]) + Math.abs(shown[o + 2] - empty[o + 2]) + Math.abs(shown[o + 3] - empty[o + 3]) > 24) mask[i] = 1;
    }
    return { mask, pixels: shown };
  };
  const isInk = (c) => { for (let o = c; o; o = o.parent) if (o.userData?.outlineHull || o.userData?.outlineEdge) return true; return false; };
  const PLATFORM = new Set(['stage-top', 'stage-face', 'stage-lip', 'stage-under', 'stage-glow', 'stage-paint']);
  const whole = { x0: 0, y0: 0, w: W, h: H };
  const shrink = Math.max(2, Math.round(2 * H / 1080));
  const rows = [];
  for (const name of cameras) {
    const t = views[name];
    camera.position.set(t.x, t.y, t.dist); camera.rotation.set(0, 0, 0); camera.updateMatrixWorld();
    for (const s of subjects) parkBody(s.f);
    renderer.draw();
    const platform = drawAlone([screen.stage.group], (c) => c.isMesh && PLATFORM.has(c.name), whole).mask;
    const floorMask = drawAlone([screen.stage.group], (c) => c.isMesh && c.name === 'stage-top', whole).mask;
    for (const s of subjects) {
      for (const spot of spots) {
        for (const o of subjects) parkBody(o.f);
        put(s, spot.x, spot.y);
        const r = boxOf(s);
        if (!r) continue;
        renderer.draw();
        const shown = read(r);
        s.f.group.visible = false;
        renderer.draw();
        const hidden = read(r);
        s.f.group.visible = true;
        const bare = drawAlone([s.f.group], (c) => !isInk(c), r);
        const inked = drawAlone([s.f.group], () => true, r);
        const { w, h } = r;
        // The silhouette shrunk past its blended edge, less the ink seen over it (crease lines too).
        let fill = bare.mask;
        for (let k = 0; k < shrink; k += 1) {
          const next = new Uint8Array(w * h);
          for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) {
            const i = y * w + x;
            if (fill[i] && fill[i - 1] && fill[i + 1] && fill[i - w] && fill[i + w]) next[i] = 1;
          }
          fill = next;
        }
        for (let i = 0; i < w * h; i += 1) {
          const o = i * 4;
          if (fill[i] && Math.abs(bare.pixels[o] - inked.pixels[o]) + Math.abs(bare.pixels[o + 1] - inked.pixels[o + 1]) + Math.abs(bare.pixels[o + 2] - inked.pixels[o + 2]) > 24) fill[i] = 0;
        }
        const body = [0, 0, 0], back = [0, 0, 0], floor = [0, 0, 0];
        const bodyL = [], backL = [], floorL = [];
        let left = w, right = -1;
        for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
          const i = y * w + x;
          if (!fill[i]) continue;
          const o = i * 4;
          for (let c = 0; c < 3; c += 1) body[c] += LUT[shown[o + c]];
          bodyL.push(lumAt(shown, o));
          left = Math.min(left, x); right = Math.max(right, x);
          if (!platform[(r.y0 + y) * W + r.x0 + x]) { for (let c = 0; c < 3; c += 1) back[c] += LUT[hidden[o + c]]; backL.push(lumAt(hidden, o)); }
        }
        if (bodyL.length < 20) continue;
        const feet = project(s.f.body.pos.x, s.f.body.pos.y)[1];
        const reach = Math.max(3, (project(s.f.body.pos.x, s.f.body.pos.y + s.f.body.height)[1] - feet) / 4);
        for (let y = 0; y < h; y += 1) {
          if (Math.abs(r.y0 + y - feet) > reach) continue;
          for (let x = left; x <= right; x += 1) {
            if (!floorMask[(r.y0 + y) * W + r.x0 + x]) continue;
            const o = (y * w + x) * 4;
            for (let c = 0; c < 3; c += 1) floor[c] += LUT[hidden[o + c]];
            floorL.push(lumAt(hidden, o));
          }
        }
        const colour = body.map((c) => c / bodyL.length);
        const value = middle(bodyL);
        const row = { camera: name, subject: s.name, x: spot.x, y: spot.y };
        if (floorL.length >= 20) {
          row.floor = Math.round(ratio(value, middle(floorL)) * 100) / 100;
          row.floorDifference = Math.round(difference(colour, floor.map((c) => c / floorL.length)));
        }
        if (backL.length >= 20) {
          row.band = Math.round(ratio(value, middle(backL)) * 100) / 100;
          row.bandDifference = Math.round(difference(colour, back.map((c) => c / backL.length)));
        }
        rows.push(row);
      }
    }
  }
  for (const s of subjects) parkBody(s.f);
  return rows;
}
