// Pictures and measurements of how the cast is shaded: every fighter in every
// look, every enemy, boss, sidekick and weapon at hero size and at fight size,
// a showcase scene, a four-fighter fight on every stage at desktop and phone
// size, and the probes behind the finish tests (the lit colour each part shows,
// its shadow tone, and the ink width in pixels). Needs a dev server already up:
//
//   npx vite --host 127.0.0.1 --port 4336 --strictPort
//   node scripts/finish-shots.mjs --base http://127.0.0.1:4336/bigfight/ --out /tmp/finish/after
//
// Options:
//   --parts cast,hero,fights,probe,glow   what to make (default all five)
//   --groups fighters,enemies,bosses,companions,weapons   cast groups (default all)
//   --stages rooftop,cavern,...      stages to fight on (default all eight)
//   --only kaze,volt~volt_pink       cast subjects by name (default every one)
//   --light '{"key":[-7,13,12],"rimGain":1,"shineGain":1}'   try fight-light values without a rebuild
//   --glow-off 1                     fight pictures without the cast's glow and the bloom
//
// Side by side: shoot the same parts from two or more builds, then
//
//   node scripts/finish-shots.mjs --compose /tmp/finish/before,/tmp/finish/after --out /tmp/finish/sheets
//
// Each build gets a column, labelled with its folder's name (--labels before,round1,round2 to name them).
//
// Every picture is drawn from a fixed pose, camera and step count, so two
// builds give the same frame apart from how they shade. Nothing is written to
// the save. Exits non-zero when a page error happens or a probe is out of bounds.
import { mkdirSync, readdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i], process.argv[i + 1]);
const out = args.get('--out');
const compose = args.get('--compose');
const base = args.get('--base');
if (!out || (!base && !compose)) {
  console.error('usage: node scripts/finish-shots.mjs --base <url> --out <dir> [--parts ..] [--groups ..] [--stages ..]');
  console.error('       node scripts/finish-shots.mjs --compose <beforeDir>,<afterDir> --out <dir>');
  process.exit(2);
}
const parts = (args.get('--parts') ?? 'cast,hero,fights,probe,glow').split(',');
const groups = (args.get('--groups') ?? 'fighters,enemies,bosses,companions,weapons').split(',');
const STAGES = ['rooftop', 'cavern', 'graveyard', 'ghostship', 'peak', 'finale', 'volcano', 'icekingdom'];
const stages = (args.get('--stages') ?? STAGES.join(',')).split(',');
const only = args.get('--only')?.split(',') ?? null;
const light = args.has('--light') ? JSON.parse(args.get('--light')) : null;
// The lit colours the family knows: a probe.json from the build before the finish (its `lit` rows).
const reference = args.has('--reference') ? JSON.parse(readFileSync(args.get('--reference'), 'utf8')) : null;
// 0 shows the builder's own colours (the bolder look); the game uses 1.
const wash = args.has('--wash') ? Number(args.get('--wash')) : null;
// Glow measurement only: scales the bloom's strength, to try a glow level without a rebuild.
const glowScale = args.has('--glow-scale') ? Number(args.get('--glow-scale')) : 1;
const glowOff = args.get('--glow-off') === '1';

const gpuArgs = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=gl'];
const browser = await chromium.launch({ args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', ...gpuArgs] });
let failed = false;
mkdirSync(out, { recursive: true });

if (compose) {
  await composeSheets(compose.split(','), out);
} else {
  if (['cast', 'hero', 'probe', 'glow'].some((part) => parts.includes(part))) await studio();
  if (parts.includes('fights')) await fights();
}
await browser.close();
process.exit(failed ? 1 : 0);

/** A page on the build with the game loop stopped and every module importable. */
async function openPage(size) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.dpr,
    hasTouch: !!size.touch,
    isMobile: !!size.touch,
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    failed = true;
    console.error(`pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') console.error(`console: ${message.text()}`);
  });
  await page.goto(`${base}?trailer`);
  await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  return { context, page };
}

/** Cast sheets, the showcase scene and the probes, drawn in a studio of their own on the build's modules. */
async function studio() {
  const { context, page } = await openPage({ width: 1920, height: 1080, dpr: 1 });
  await page.evaluate(async ([light, wash]) => {
    const { game } = window.__bf;
    game.stop();
    game.persist = () => {};
    const root = '/bigfight/src';
    // The game's own copy of three.js, at the address its modules import it from.
    const served = await (await fetch(`${root}/render/toon.ts`)).text();
    const THREE = await import(served.match(/from\s+["']([^"']*\/deps\/three\.js[^"']*)["']/)[1]);
    const presentation = await import(`${root}/render/presentation.ts`);
    const { Bloom } = await import(`${root}/render/Bloom.ts`);
    const { buildApprovedRig } = await import(`${root}/rigs/ApprovedRig.ts`);
    const { subjectById, SUBJECTS } = await import(`${root}/mockup/styles/catalog.ts`);
    const { CHARACTERS } = await import(`${root}/data/characters.ts`);
    const { ENEMIES, BOSSES } = await import(`${root}/data/enemies.ts`);
    const { WEAPONS } = await import(`${root}/data/weapons.ts`);
    const { skinsForCharacter, paletteFor } = await import(`${root}/data/skins.ts`);
    const { buildWeaponModel } = await import(`${root}/rigs/weaponBuilders.ts`);
    const { poseIdle } = await import(`${root}/rigs/poses.ts`);
    const hero = await import(`${root}/render/heroLight.ts`).catch(() => null);
    if (wash !== null) {
      const cast = await import(`${root}/render/castFinish.ts`).catch(() => null);
      if (cast?.castLight.castWash) cast.castLight.castWash.value = wash;
    }
    if (light) {
      const { castLight, FIGHT_LIGHT } = await import(`${root}/render/castFinish.ts`);
      if (light.key) { FIGHT_LIGHT.keyDir.set(...light.key).normalize(); castLight.castKeyDir.value.copy(FIGHT_LIGHT.keyDir); }
      if (light.rimGain !== undefined) castLight.castRimGain.value = light.rimGain;
      if (light.shineGain !== undefined) castLight.castShineGain.value = light.shineGain;
    }

    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:1920px;height:1080px;z-index:99999';
    document.body.appendChild(canvas);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, stencil: false });
    renderer.setPixelRatio(1);
    renderer.setSize(1920, 1080, false);
    presentation.configurePresentationRenderer(renderer);

    const height = (subject) => subject.family === 'boss'
      ? 1.8 * BOSSES.find((boss) => boss.id === subject.id).scale
      : subject.proportions?.height ?? 1.8;
    const looks = [];
    for (const character of CHARACTERS) {
      looks.push({ group: 'fighters', id: character.id, look: '', subject: subjectById(character.id) });
      for (const skin of skinsForCharacter(character.id)) {
        looks.push({ group: 'fighters', id: character.id, look: skin.id,
          subject: { ...subjectById(character.id), palette: paletteFor(character.id, skin.id) } });
      }
    }
    for (const enemy of ENEMIES) looks.push({ group: 'enemies', id: enemy.id, look: '', subject: subjectById(enemy.id) });
    for (const boss of BOSSES) looks.push({ group: 'bosses', id: boss.id, look: '', subject: subjectById(boss.id) });
    for (const subject of SUBJECTS.filter((s) => s.family === 'companion')) {
      looks.push({ group: 'companions', id: subject.id, look: '', subject });
    }
    for (const weapon of WEAPONS) looks.push({ group: 'weapons', id: weapon.id, look: '', weapon });

    /** A fresh scene lit as a fight is, or with the hero light when asked and the build has it. */
    function makeScene(background, heroLit) {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(background);
      if (heroLit && hero) {
        hero.addHeroLight(scene, renderer);
      } else {
        presentation.addPresentationLights(scene);
        presentation.addPresentationEnvironment(scene, renderer);
      }
      return scene;
    }

    function build(entry) {
      if (entry.weapon) {
        const group = buildWeaponModel(entry.weapon);
        return { root: group, dispose: () => group.traverse((node) => node.geometry?.dispose?.()) };
      }
      const rig = buildApprovedRig(entry.subject, height(entry.subject));
      rig.setPose(poseIdle(0), 1);
      rig.setShadow(null, 0);
      return { root: rig.root, rig, dispose: () => rig.dispose() };
    }

    /** Draws a subject at hero size (fills most of the frame) or at its true fight size, and returns the clip. */
    function shoot(entry, size, heroLit = false) {
      const fight = size === 'fight';
      const scene = makeScene(fight ? 0xe9e2f2 : 0x4b4fc4, heroLit);
      const made = build(entry);
      const holder = new THREE.Group();
      holder.add(made.root);
      scene.add(holder);
      if (entry.weapon) {
        made.root.rotation.set(0, fight ? 0 : -0.35, 0);
      } else {
        made.root.rotation.y = fight ? -0.35 : -Math.PI / 2 + 0.5;
      }
      holder.updateMatrixWorld(true);
      holder.traverse((node) => { if (node.isSkinnedMesh) node.computeBoundingBox(); });
      const box = new THREE.Box3();
      holder.traverse((node) => {
        if (node.isMesh && !node.userData.outlineHull && !node.userData.outlineEdge && node.visible) box.expandByObject(node, true);
      });
      const center = box.getCenter(new THREE.Vector3());
      const span = box.getSize(new THREE.Vector3());
      const camera = new THREE.PerspectiveCamera(fight ? 42 : 26, 1920 / 1080, 0.1, 200);
      // Fight size: the fight camera's 42 degree view from 23 units, where a 1.8 unit fighter is about 110 px tall.
      const distance = fight ? 23 : Math.max(span.y / 0.78, span.x * 1080 / 1920 / 0.7) / (2 * Math.tan(13 * Math.PI / 180));
      camera.position.set(center.x, center.y, center.z + distance);
      camera.lookAt(center);
      const chain = new Bloom(renderer, scene, camera);
      chain.render();
      chain.dispose();
      // The clip is the subject's own box on screen with a margin, the same in every build.
      const screen = new THREE.Box2();
      for (let i = 0; i < 8; i += 1) {
        const corner = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
        screen.expandByPoint(new THREE.Vector2((corner.x + 1) * 960, (1 - corner.y) * 540));
      }
      const margin = fight ? 14 : 40;
      const x0 = Math.max(0, Math.floor(screen.min.x - margin));
      const y0 = Math.max(0, Math.floor(screen.min.y - margin));
      const clip = { x: x0, y: y0, width: Math.min(1920, Math.ceil(screen.max.x + margin)) - x0, height: Math.min(1080, Math.ceil(screen.max.y + margin)) - y0 };
      made.dispose();
      return clip;
    }

    /**
     * Glow at hero size: the subject drawn through the high tier's chain without the bloom (A) and with it (B),
     * plus an id pass that says which mesh each pixel shows. For every light (emissive material): its colour
     * inside the part with and without the bloom, its width and how far the bloom spreads past it. For every
     * small mesh (eyes, mouths, gems, at most 2% of the subject): its contrast with what surrounds it.
     */
    // size: 'hero' fills the frame; 'fight' draws one world unit 61 px tall, as the fight camera does at 1920x1080,
    // so each subject keeps its own size against the others.
    function measureGlow(entry, glowScale = 1, size = 'hero') {
      const scene = makeScene(0x4b4fc4, false);
      const made = build(entry);
      const holder = new THREE.Group();
      holder.add(made.root);
      scene.add(holder);
      if (entry.weapon) made.root.rotation.set(0, -0.35, 0); else made.root.rotation.y = -Math.PI / 2 + 0.5;
      holder.updateMatrixWorld(true);
      holder.traverse((node) => { if (node.isSkinnedMesh) node.computeBoundingBox(); });
      const box = new THREE.Box3();
      holder.traverse((node) => {
        if (node.isMesh && !node.userData.outlineHull && !node.userData.outlineEdge && node.visible) box.expandByObject(node, true);
      });
      const center = box.getCenter(new THREE.Vector3());
      const span = box.getSize(new THREE.Vector3());
      const camera = new THREE.PerspectiveCamera(26, 1920 / 1080, 0.1, 200);
      const distance = size === 'fight' ? 1080 / (61 * 2 * Math.tan(13 * Math.PI / 180))
        : Math.max(span.y / 0.78, span.x * 1080 / 1920 / 0.7) / (2 * Math.tan(13 * Math.PI / 180));
      camera.position.set(center.x, center.y, center.z + distance);
      camera.lookAt(center);
      const W = 1920, H = 1080;
      const gl = renderer.getContext();
      const grab = () => {
        const raw = new Uint8Array(W * H * 4);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        const flipped = new Uint8Array(W * H * 4);
        for (let y = 0; y < H; y += 1) flipped.set(raw.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
        return flipped;
      };
      // Without (A) and with (B) the bloom and, where the build has it, the lights' own glow.
      const chain = new Bloom(renderer, scene, camera);
      const strength = chain.bloomPass.strength;
      const gain = chain.glowGain?.value ?? 0;
      const glowing = (on) => {
        chain.bloomPass.strength = on ? strength * glowScale : 0;
        if (chain.glowGain) chain.glowGain.value = on ? gain * glowScale : 0;
      };
      const frame = (on) => { glowing(on); chain.render(); return grab(); };
      const A = frame(false);
      const B = frame(true);
      // Every pixel of the frame the glow brightens by more than 8 levels.
      let brightened = 0;
      for (let i = 0; i < W * H; i += 1) {
        if (Math.max(B[i * 4] - A[i * 4], B[i * 4 + 1] - A[i * 4 + 1], B[i * 4 + 2] - A[i * 4 + 2]) > 8) brightened += 1;
      }

      // Id pass: every mesh flat in a colour of its own, the ink in one more, the background black.
      const meshes = [];
      const swapped = [];
      holder.traverse((node) => {
        if (!node.isMesh || !node.visible) return;
        swapped.push([node, node.material]);
        const ink = node.userData.outlineHull || node.userData.outlineEdge || node.name === 'approved-ground-shadow';
        const id = ink ? 1 : meshes.length + 2;
        if (!ink) meshes.push(node);
        const color = new THREE.Color().setRGB((id & 31) * 8 / 255, ((id >> 5) & 31) * 8 / 255, 0.5, THREE.SRGBColorSpace);
        node.material = new THREE.MeshBasicMaterial({ color, toneMapped: false, side: node.material.side, depthTest: true });
        if (ink) node.material.visible = node.name !== 'approved-ground-shadow';
      });
      const background = scene.background;
      scene.background = new THREE.Color(0, 0, 0);
      const toneMapping = renderer.toneMapping;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      renderer.toneMapping = toneMapping;
      scene.background = background;
      const ids = grab();
      for (const [node, material] of swapped) { node.material.dispose(); node.material = material; }
      const idAt = new Int32Array(W * H);
      let x0 = W, y0 = H, x1 = 0, y1 = 0;
      for (let i = 0; i < W * H; i += 1) {
        const r = ids[i * 4], g = ids[i * 4 + 1], b = ids[i * 4 + 2];
        let id = -1;
        if (r === 0 && g === 0 && b === 0) id = 0;
        else if (Math.abs(b - 128) <= 2 && r % 8 <= 1 && g % 8 <= 1) id = Math.round(r / 8) + Math.round(g / 8) * 32;
        idAt[i] = id;
        if (id !== 0) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      }
      let drawn = 0;
      for (let i = 0; i < W * H; i += 1) if (idAt[i] !== 0) drawn += 1;

      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const lab = (px, i) => {
        const r = lin(px[i * 4]), g = lin(px[i * 4 + 1]), b = lin(px[i * 4 + 2]);
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
      };
      const labLinear = ([r, g, b]) => {
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
      };
      const mean = (px, list) => {
        const sum = [0, 0, 0];
        for (const i of list) { const v = lab(px, i); sum[0] += v[0]; sum[1] += v[1]; sum[2] += v[2]; }
        return sum.map((v) => v / Math.max(1, list.length));
      };
      // Distance (in pixels, chamfer 3-4) from a set of pixels, inside the subject's box with a margin.
      const bx0 = Math.max(0, x0 - 80), by0 = Math.max(0, y0 - 80), bx1 = Math.min(W - 1, x1 + 80), by1 = Math.min(H - 1, y1 + 80);
      const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
      const distanceFrom = (inSet) => {
        const d = new Float32Array(bw * bh).fill(1e9);
        for (let y = 0; y < bh; y += 1) for (let x = 0; x < bw; x += 1) if (inSet((by0 + y) * W + bx0 + x)) d[y * bw + x] = 0;
        const pass = (y, x, dy, dx, w) => { const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= bh || xx < 0 || xx >= bw) return; const k = y * bw + x; d[k] = Math.min(d[k], d[yy * bw + xx] + w); };
        for (let y = 0; y < bh; y += 1) for (let x = 0; x < bw; x += 1) { pass(y, x, -1, 0, 3); pass(y, x, 0, -1, 3); pass(y, x, -1, -1, 4); pass(y, x, -1, 1, 4); }
        for (let y = bh - 1; y >= 0; y -= 1) for (let x = bw - 1; x >= 0; x -= 1) { pass(y, x, 1, 0, 3); pass(y, x, 0, 1, 3); pass(y, x, 1, 1, 4); pass(y, x, 1, -1, 4); }
        for (let k = 0; k < d.length; k += 1) d[k] /= 3;
        return d;
      };
      const at = (k) => (by0 + ((k / bw) | 0)) * W + bx0 + (k % bw);
      const hueOf = (v) => Math.atan2(v[2], v[1]) * 180 / Math.PI;
      const chromaOf = (v) => Math.hypot(v[1], v[2]);
      const hueGap = (a, b) => { const g = Math.abs(a - b) % 360; return g > 180 ? 360 - g : g; };

      const lampIds = new Set();
      const lamps = new Map();
      meshes.forEach((mesh, index) => {
        const m = mesh.material;
        if (m.emissive && m.emissive.getHex() !== 0 && m.emissiveIntensity > 0) {
          const key = `#${m.color.getHexString()} e${m.emissiveIntensity.toFixed(2)}`;
          if (!lamps.has(key)) lamps.set(key, new Set());
          lamps.get(key).add(index + 2);
          lampIds.add(index + 2);
        }
      });
      const lights = [];
      for (const [part, set] of lamps) {
        const inside = distanceFrom((i) => !set.has(idAt[i]));
        const outside = distanceFrom((i) => set.has(idAt[i]));
        const core = [];
        let deepest = 0;
        let count = 0;
        for (let k = 0; k < inside.length; k += 1) {
          if (!set.has(idAt[at(k)])) continue;
          count += 1;
          deepest = Math.max(deepest, inside[k]);
          if (inside[k] >= 2) core.push(at(k));
        }
        if (count < 12) continue;
        const a = mean(A, core), b = mean(B, core);
        // How far its glow spreads, with every other light turned to paint: the widest ring around the part, from
        // 1 px out, where most pixels that are not a light themselves brighten by more than 8 levels.
        const others = [];
        for (const mesh of meshes) {
          const m = mesh.material;
          if (lampIds.has(meshes.indexOf(mesh) + 2) && !set.has(meshes.indexOf(mesh) + 2) && m.emissiveIntensity > 0) { others.push([m, m.emissiveIntensity]); m.emissiveIntensity = 0; }
        }
        const lone = [frame(false), frame(true)];
        for (const [m, value] of others) m.emissiveIntensity = value;
        // The same over the cast's own paint only: how far its colour spills on the faces around it.
        const reach = (paintOnly) => {
          let widest = 0;
          for (let ring = 1; ring <= 120; ring += 1) {
            let n = 0, lit = 0;
            for (let k = 0; k < outside.length; k += 1) {
              if (outside[k] <= ring - 1 || outside[k] > ring) continue;
              const i = at(k);
              if (idAt[i] < 0 || lampIds.has(idAt[i]) || (paintOnly && idAt[i] < 2)) continue;
              n += 1;
              const [a0, b0] = lone;
              if (Math.max(b0[i * 4] - a0[i * 4], b0[i * 4 + 1] - a0[i * 4 + 1], b0[i * 4 + 2] - a0[i * 4 + 2]) > 8) lit += 1;
            }
            if (n === 0) continue;
            if (lit / n < 0.5) break;
            widest = ring;
          }
          return widest;
        };
        const halo = reach(false);
        const spill = reach(true);
        // Its hue as drawn, against its own colour as the screen shows it untouched.
        const own = labLinear(window.__finish.ownDisplay(meshes[[...set][0] - 2].material));
        const tintTurn = chromaOf(own) > 0.03 ? hueGap(hueOf(own), hueOf(a)) : 0;
        lights.push({ part, pixels: count, width: 2 * deepest, halo, spill, tintTurn, own: [own[0], chromaOf(own), hueOf(own)], hueTurn: hueGap(hueOf(a), hueOf(b)), chromaRatio: chromaOf(a) > 0.02 ? chromaOf(b) / chromaOf(a) : 1,
          a: [a[0], chromaOf(a), hueOf(a)], b: [b[0], chromaOf(b), hueOf(b)] });
      }

      const features = [];
      meshes.forEach((mesh, index) => {
        const id = index + 2;
        const own = [];
        for (let k = 0; k < bw * bh; k += 1) if (idAt[at(k)] === id) own.push(at(k));
        if (own.length < 12 || own.length > drawn * 0.02) return;
        const near = distanceFrom((i) => idAt[i] === id);
        const ring = [];
        for (let k = 0; k < near.length; k += 1) if (near[k] > 0.5 && near[k] <= 4 && idAt[at(k)] > 0) ring.push(at(k));
        if (ring.length < 12) return;
        const contrast = (px) => { const f = mean(px, own), r = mean(px, ring); return Math.hypot(f[0] - r[0], f[1] - r[1], f[2] - r[2]); };
        const ca = contrast(A), cb = contrast(B);
        if (ca < 0.04) return;
        let face = false;
        for (let up = mesh.parent; up; up = up.parent) if (up.name === 'head' || up.name === 'face' || up.name.endsWith('-head')) face = true;
        features.push({ part: `#${mesh.material.color.getHexString()}`, face, lamp: lampIds.has(id), pixels: own.length, before: ca, after: cb, loss: 1 - cb / ca });
      });
      features.sort((p, q) => q.loss - p.loss);

      // Crops of both pictures for the sheets.
      const crop = (px) => {
        const c = document.createElement('canvas');
        c.width = bw; c.height = bh;
        const ctx = c.getContext('2d');
        const image = ctx.createImageData(bw, bh);
        for (let y = 0; y < bh; y += 1) image.data.set(px.subarray(((by0 + y) * W + bx0) * 4, ((by0 + y) * W + bx0 + bw) * 4), y * bw * 4);
        for (let k = 3; k < image.data.length; k += 4) image.data[k] = 255;
        ctx.putImageData(image, 0, 0);
        return c.toDataURL('image/png');
      };
      chain.dispose();
      made.dispose();
      return { size, drawn, brightened, lights, features, imageA: crop(A), imageB: crop(B) };
    }

    const castModule = await import(`${root}/render/castFinish.ts`).catch(() => ({}));
    const glowOnPaint = castModule.GLOW_ON_PAINT;
    // A light's own colour as the screen shows it untouched: builder colour plus emission, brightest channel 1.
    const ownDisplay = (m) => {
      const e = m.emissiveIntensity;
      const own = [m.color.r + m.emissive.r * e, m.color.g + m.emissive.g * e, m.color.b + m.emissive.b * e];
      const top = Math.max(1, ...own);
      return castModule.displayOf ? castModule.displayOf(own.map((v) => v / top)) : own.map((v) => Math.min(1, v / top));
    };
    window.__finish = { THREE, renderer, looks, shoot, makeScene, build, hero: !!hero, presentation, Bloom, buildApprovedRig, subjectById, poseIdle, canvas, measureGlow, glowOnPaint, ownDisplay };
  }, [light, wash]);

  if (parts.includes('cast')) {
    const entries = await page.evaluate((groups) => window.__finish.looks
      .map((entry, index) => ({ index, group: entry.group, name: entry.look ? `${entry.id}~${entry.look}` : entry.id }))
      .filter((entry) => groups.includes(entry.group)), groups)
      .then((list) => list.filter((entry) => !only || only.includes(entry.name)));
    for (const entry of entries) {
      const dir = join(out, 'cast', entry.group);
      mkdirSync(dir, { recursive: true });
      for (const size of ['hero', 'fight']) {
        const clip = await page.evaluate(([index, size]) => window.__finish.shoot(window.__finish.looks[index], size), [entry.index, size]);
        await page.screenshot({ path: join(dir, `${entry.name}-${size}.png`), clip });
      }
    }
    console.log(`cast: ${entries.length} subjects`);
  }

  if (parts.includes('hero')) {
    mkdirSync(join(out, 'hero'), { recursive: true });
    for (const heroLit of [false, true]) {
      const has = await page.evaluate((heroLit) => {
        const f = window.__finish;
        if (heroLit && !f.hero) return false;
        const { THREE } = f;
        const scene = f.makeScene(0x5a3f9e, heroLit);
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.4, 48),
          new THREE.MeshStandardMaterial({ color: 0x6a5bb0, roughness: 0.7 }));
        plinth.position.y = -0.2;
        scene.add(plinth);
        const rigs = [['kaze', -1.55], ['volt', 0], ['grim', 1.6]].map(([id, x]) => {
          const rig = f.buildApprovedRig(f.subjectById(id), 1.8);
          rig.setPose(f.poseIdle(0), 1);
          rig.setShadow(null, 0);
          rig.root.position.x = x;
          rig.root.rotation.y = -Math.PI / 2 + (x < 0 ? 0.45 : x > 0 ? -0.45 : 0);
          scene.add(rig.root);
          return rig;
        });
        const camera = new THREE.PerspectiveCamera(26, 1920 / 1080, 0.1, 100);
        camera.position.set(0, 1.5, 10.5);
        camera.lookAt(0, 0.95, 0);
        const chain = new f.Bloom(f.renderer, scene, camera);
        chain.render();
        chain.dispose();
        for (const rig of rigs) rig.dispose();
        return true;
      }, heroLit);
      if (has) await page.screenshot({ path: join(out, 'hero', heroLit ? 'showcase-hero-light.png' : 'showcase-fight-light.png') });
    }
  }

  if (parts.includes('glow')) {
    const subjects = await page.evaluate(() => window.__finish.looks
      .map((entry, index) => ({ index, name: entry.look ? `${entry.id}~${entry.look}` : entry.id, id: entry.id }))
      .filter((entry) => ['magmaSlimeSmall', 'magmaSlime', 'lavaGolem', 'blaze', 'magmaCannon'].includes(entry.id)));
    const dir = join(out, 'glow');
    mkdirSync(dir, { recursive: true });
    const rows = [];
    for (const subject of subjects) {
      for (const size of ['hero', 'fight']) {
        const result = await page.evaluate(([index, scale, size]) => window.__finish.measureGlow(window.__finish.looks[index], scale, size), [subject.index, glowScale, size]);
        for (const [key, file] of [['imageA', 'no-bloom'], ['imageB', 'bloom']]) {
          writeFileSync(join(dir, `${subject.name}-${size}-${file}.png`), Buffer.from(result[key].split(',')[1], 'base64'));
          delete result[key];
        }
        rows.push({ name: subject.name, ...result });
      }
    }
    writeFileSync(join(dir, 'glow.json'), JSON.stringify(rows, null, 1));
    const lines = judgeGlow(rows);
    writeFileSync(join(dir, 'glow-summary.txt'), lines.join('\n') + '\n');
    for (const line of lines.slice(0, 4)) console.log(line);
  }

  if (parts.includes('probe')) {
    const probe = await page.evaluate(probeAll);
    writeFileSync(join(out, 'probe.json'), JSON.stringify(probe, null, 1));
    const lines = judgeColours(probe);
    const paintBlooms = probe.glow.filter((row) => !row.lamp && row.peak > 1.0005);
    const darkLamps = probe.glow.filter((row) => row.lamp && row.mask !== undefined && row.mask <= 0 && row.peak <= 1);
    if (paintBlooms.length || darkLamps.length) {
      failed = true;
      console.error(`probe out of bounds: paint with luminance over 1.0 ${paintBlooms.length}, lights that never reach the bloom ${darkLamps.length}`);
    }
    for (const row of probe.outline) console.log(`outline ${row.tier} ${row.label}: ${row.px.toFixed(2)} px (fighter ${row.fighterPx} px tall)`);
    writeFileSync(join(out, 'probe-summary.txt'), [
      ...lines,
      ...probe.outline.map((row) => `outline ${row.tier} ${row.label}: ${row.px.toFixed(2)} px, fighter ${row.fighterPx} px tall`),
      ...probe.glow.filter((row) => row.lamp).map((row) => `glow ${row.tier} ${row.name} ${row.part}: scene-linear luminance ${row.peak.toFixed(2)}, glow mask ${(row.mask ?? 0).toFixed(2)}`),
      `paint with luminance over 1.0 on the high tier (would bloom): ${paintBlooms.length} of ${probe.glow.filter((row) => !row.lamp).length}`,
      ...paintBlooms.slice(0, 20).map((row) => `  paint ${row.name} ${row.part}: brightest channel ${row.top.toFixed(3)}`),
    ].join('\n'));
  }
  await context.close();
}

/**
 * In the page. Lit and shadow probes: each opaque, unlit-by-itself part of
 * every subject is drawn on a flat card turned so the key light falls on it
 * (lit band, clear of highlight and rim) or away from it (shadow band), and
 * the pixel is read back. The lit pixel should be the part's own colour
 * through the frame's tone map; the shadow pixel is judged for lightness and
 * distance from grey. The outline probe measures the ink on a fighter at
 * three camera distances on both tiers.
 */
async function probeAll() {
  const f = window.__finish;
  const { THREE } = f;
  const ACES_IN = [[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]];
  const ACES_OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];
  const mul = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
  const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
  const oetf = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  const exposure = f.renderer.toneMappingExposure;
  /** What the frame shows for a scene-linear colour on the tier that tone maps in the material. */
  const display = (rgb) => mul(ACES_OUT, mul(ACES_IN, rgb.map((c) => c * exposure / 0.6)).map(fit))
    .map((c) => Math.round(Math.min(1, Math.max(0, oetf(Math.min(1, Math.max(0, c))))) * 255));
  const toLinear = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const oklab = (bytes) => {
    const [r, g, b] = bytes.map(toLinear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return { L, chroma: Math.hypot(A, B) };
  };

  const card = document.createElement('canvas');
  const probeRenderer = new THREE.WebGLRenderer({ canvas: card, antialias: false, preserveDrawingBuffer: true });
  probeRenderer.setPixelRatio(1);
  probeRenderer.setSize(16, 16, false);
  f.presentation.configurePresentationRenderer(probeRenderer);
  const gl = probeRenderer.getContext();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  f.presentation.addPresentationLights(scene);
  f.presentation.addPresentationEnvironment(scene, probeRenderer);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  const plane = new THREE.PlaneGeometry(4, 4);
  const pixel = new Uint8Array(4);
  const read = (material, normal) => {
    const mesh = new THREE.Mesh(plane, material);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
    scene.add(mesh);
    probeRenderer.render(scene, camera);
    gl.readPixels(8, 8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    scene.remove(mesh);
    return [pixel[0], pixel[1], pixel[2]];
  };
  // Probe normals from the build's own key light (the presentation key on a build without the cast finish):
  // lit faces the camera with the key at about 0.45, clear of the highlight and the rim; shadow faces the
  // camera turned away from the key (about -0.25), still clear of the rim. Neither mirrors the sky (metal's sheen).
  const cast = await import(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => new URL(n).pathname === '/bigfight/src/render/castFinish.ts').pop() ?? '/bigfight/src/render/castFinish.ts').catch(() => null); // the copy the page runs (a hot reload adds ?t=)
  const key = new THREE.Vector3(...(cast?.CAST_KEY_DIRECTION ?? [-7, 13, 12])).normalize();
  const half = key.clone().add(new THREE.Vector3(0, 0, 1)).normalize();
  const pick = (score) => {
    let best = null;
    for (let x = -0.95; x <= 0.95; x += 0.025) {
      for (let y = -0.95; y <= 0.95; y += 0.025) {
        if (x * x + y * y >= 1) continue;
        const normal = new THREE.Vector3(x, y, Math.sqrt(1 - x * x - y * y));
        const value = score(normal);
        if (!best || value < best.value) best = { value, normal };
      }
    }
    return best.normal;
  };
  const sky = (n) => Math.max(0, 2 * n.z * n.y - 0.2) * 9;
  const LIT = pick((n) => Math.abs(n.dot(key) - 0.45) + (n.z < 0.75 ? 9 : 0) + Math.max(0, n.dot(half) - 0.85) * 9 + sky(n));
  const SHADOW = pick((n) => Math.abs(n.dot(key) + 0.25) + (n.z < 0.62 ? 9 : 0) - n.z * 0.01 + sky(n));
  const MID = pick((n) => Math.abs(n.dot(key) - 0.1) + (n.z < 0.7 ? 9 : 0) + Math.max(0, n.dot(half) - 0.85) * 9 + sky(n));

  const lit = [];
  const shadow = [];
  // A part on a head or a face (skin, eyes, brows, mouths) is held to the face rule.
  const onFace = (node) => {
    for (let at = node.parent; at; at = at.parent) {
      if (at.name === 'head' || at.name === 'face' || at.name.endsWith('-head')) return true;
    }
    return false;
  };
  for (const entry of f.looks) {
    const made = f.build(entry);
    const faces = new Set();
    made.root.traverse((node) => { if (node.isMesh && onFace(node)) faces.add(node.material); });
    const seen = new Set();
    made.root.traverse((node) => {
      if (!node.isMesh || node.userData.outlineHull || node.userData.outlineEdge) return;
      if (node.name === 'approved-ground-shadow') return;
      const material = node.material;
      if (Array.isArray(material) || seen.has(material)) return;
      if (!(material.isMeshStandardMaterial || material.isMeshToonMaterial)) return;
      seen.add(material);
      if (material.opacity < 0.96 || material.transparent) return;
      if (material.emissive && material.emissive.getHex() !== 0 && material.emissiveIntensity > 0) return;
      const name = entry.look ? `${entry.id}~${entry.look}` : entry.id;
      const part = `#${material.color.getHexString()}${material.metalness !== undefined ? ` m${material.metalness.toFixed(2)} r${material.roughness.toFixed(2)}` : ''}`;
      const want = display([material.color.r, material.color.g, material.color.b]);
      const got = read(material, LIT);
      lit.push({ name, part, group: entry.group, face: faces.has(material), want, got, error: Math.max(...want.map((v, i) => Math.abs(v - got[i]))) });
      const dark = read(material, SHADOW);
      const litLab = oklab(got);
      const shadowLab = oklab(dark);
      // A shadow is a deeper tone of the part: never near black, never grey, never lighter than the lit band.
      const floor = Math.min(litLab.L, 0.3);
      // Off grey by at least 0.03 of chroma, less only on a part near black, where no colour shows.
      const ok = shadowLab.L >= floor - 0.01 && shadowLab.L <= litLab.L + 0.01 && shadowLab.chroma >= 0.03 * Math.min(1, litLab.L / 0.3);
      shadow.push({ name, part, got: dark, mid: read(material, MID), L: shadowLab.L, litL: litLab.L, chroma: shadowLab.chroma, ok });
    });
    made.dispose();
  }

  // Glow: the brightest scene-linear luminance each emissive part reaches on the high tier (bloom takes over 1.0).
  const glow = [];
  {
    const floats = new Uint16Array(4);
    const half = (h) => {
      const s = (h & 0x8000) ? -1 : 1;
      const e = (h >> 10) & 0x1f;
      const m = h & 0x3ff;
      if (e === 0) return s * Math.pow(2, -14) * (m / 1024);
      if (e === 31) return m ? NaN : s * Infinity;
      return s * Math.pow(2, e - 15) * (1 + m / 1024);
    };
    for (const entry of f.looks.filter((e) => !e.look)) {
      const made = f.build(entry);
      const seen = new Set();
      made.root.traverse((node) => {
        if (!node.isMesh) return;
        const material = node.material;
        if (Array.isArray(material) || seen.has(material)) return;
        seen.add(material);
        if (!(material.isMeshStandardMaterial || material.isMeshToonMaterial)) return;
        const lamp = material.emissive && material.emissive.getHex() !== 0 && material.emissiveIntensity > 0;
        if (!lamp && (material.opacity < 0.96 || material.transparent)) return;
        const mesh = new THREE.Mesh(plane, material);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), LIT.clone().normalize());
        scene.add(mesh);
        // The high tier's own chain draws the scene into its half-float target; the blur is left out so the
        // value read back is what the part itself writes, the value bloom thresholds.
        const chain = new f.Bloom(probeRenderer, scene, camera);
        chain.bloomPass.render = () => {};
        chain.render();
        probeRenderer.readRenderTargetPixels(chain.sceneTarget, 8, 8, 1, 1, floats);
        chain.dispose();
        scene.remove(mesh);
        const [r, g, b, a] = [half(floats[0]), half(floats[1]), half(floats[2]), half(floats[3])];
        glow.push({ tier: 'high', lamp, name: entry.weapon ? entry.weapon.id : entry.id,
          part: `#${material.color.getHexString()} e${material.emissiveIntensity.toFixed(2)}`,
          // The glow mark in the alpha (`Bloom`): paint GLOW_ON_PAINT, a light 0; older builds marked a light below 0.
          peak: 0.2126 * r + 0.7152 * g + 0.0722 * b, top: Math.max(r, g, b),
          mask: f.glowOnPaint ? Math.min(1, Math.max(0, 1 - a / f.glowOnPaint)) : Math.max(0, -a) });
      });
      made.dispose();
    }
  }

  // Ink width: one fighter at hero, middle and fight distance, on each tier's drawing buffer.
  const outline = [];
  for (const tier of [{ name: 'desk', w: 1920, h: 1080 }, { name: 'phone', w: 1334, h: 750 }]) {
    const inkCanvas = document.createElement('canvas');
    const inkRenderer = new THREE.WebGLRenderer({ canvas: inkCanvas, antialias: false, preserveDrawingBuffer: true });
    inkRenderer.setPixelRatio(1);
    inkRenderer.setSize(tier.w, tier.h, false);
    f.presentation.configurePresentationRenderer(inkRenderer);
    const ink = inkRenderer.getContext();
    for (const [label, distance] of [['hero', 5.2], ['middle', 12], ['fight', 23]]) {
      const inkScene = new THREE.Scene();
      inkScene.background = new THREE.Color(0xffffff);
      f.presentation.addPresentationLights(inkScene);
      const rig = f.buildApprovedRig(f.subjectById('titan'), 1.8);
      rig.setPose(f.poseIdle(0), 1);
      rig.setShadow(null, 0);
      rig.root.rotation.y = -Math.PI / 2;
      inkScene.add(rig.root);
      const view = new THREE.PerspectiveCamera(42, tier.w / tier.h, 0.1, 200);
      view.position.set(0, 0.9, distance);
      view.lookAt(0, 0.9, 0);
      const hull = rig.root.children.find((child) => child.userData.outlineHull);
      const grab = () => {
        inkRenderer.render(inkScene, view);
        const bytes = new Uint8Array(tier.w * tier.h * 4);
        ink.readPixels(0, 0, tier.w, tier.h, ink.RGBA, ink.UNSIGNED_BYTE, bytes);
        return bytes;
      };
      const withInk = grab();
      if (hull) hull.visible = false;
      const without = grab();
      if (hull) hull.visible = true;
      // Ink pixels: dark where the hull draws and the background showed without it.
      const runs = [];
      let top = tier.h;
      let bottom = -1;
      for (let y = 0; y < tier.h; y += 1) {
        let row = [];
        for (let x = 0; x < tier.w; x += 1) {
          const i = (y * tier.w + x) * 4;
          const bare = without[i] > 250 && without[i + 1] > 250 && without[i + 2] > 250;
          const inked = withInk[i] + withInk[i + 1] + withInk[i + 2] < 300;
          if (!bare) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
          row.push(bare && inked ? 1 : 0);
        }
        // The first and last runs of ink outside the body on each row are the outline's width there.
        const found = [];
        let start = -1;
        for (let x = 0; x <= tier.w; x += 1) {
          if (row[x] === 1 && start < 0) start = x;
          if (row[x] !== 1 && start >= 0) { found.push(x - start); start = -1; }
        }
        if (found.length >= 2) runs.push(found[0], found[found.length - 1]);
      }
      runs.sort((a, b) => a - b);
      const px = runs.length ? runs[Math.floor(runs.length / 2)] : 0;
      outline.push({ tier: tier.name, label, distance, px, fighterPx: bottom - top + 1 });
      rig.dispose();
    }
    inkRenderer.dispose();
  }
  probeRenderer.dispose();
  return { lit, shadow, glow, outline };
}

/** A four-fighter fight on every stage, stepped by hand, at desktop and phone size. */
async function fights() {
  const sizes = [
    { name: 'desk', width: 1920, height: 1080, dpr: 1, quality: 'high' },
    { name: 'phone', width: 667, height: 375, dpr: 2, touch: true, quality: 'mobile' },
  ];
  mkdirSync(join(out, 'fights'), { recursive: true });
  const fightRows = [];
  for (const size of sizes) {
    const { context, page } = await openPage(size);
    for (const stageId of stages) {
      const result = await page.evaluate(async ([stageId, quality, wantViews, light]) => {
        const { game, GameplayScreen } = window.__bf;
        const THREE = await import((await (await fetch('/bigfight/src/render/toon.ts')).text()).match(/from\s+["']([^"']*\/deps\/three\.js[^"']*)["']/)[1]);
        game.stop();
        game.persist = () => {};
        game.renderer.setQuality(quality);
        const { FighterBot } = await import('/bigfight/src/ai/FighterBot.ts');
        // Two white fighters (for the pale stages), Ace and Blaze (the colours and lights the family knows).
        const roster = [['kaze', 'rustyPistol'], ['frost', 'rustyPistol'], ['ace', 'rustyPistol'], ['blaze', 'rustyPistol']];
        const players = roster.map(([characterId, weaponId], slot) => ({
          slot, characterId, weaponId, sidekickId: null, teamId: slot + 1, nickname: '',
        }));
        const sources = players.map((_, slot) => new FighterBot(4, 0x5eed ^ Math.imul(slot + 1, 0x9e3779b9)));
        const match = { mode: 'ffa', players, stocks: 3, crates: false, powerupIds: [], seed: 0xf1e7, stageId };
        const screen = new GameplayScreen({
          characterId: players[0].characterId, match, intentSources: sources, localSlot: 0,
          onLevelEnd: () => {}, onMatchEnd: () => {},
        });
        game.screens.replace(screen);
        for (let i = 0; i < 300; i += 1) {
          game.input.update();
          game.screens.update(1 / 60);
          game.screens.render(1);
        }
        game.renderer.render(1 / 60);
      // Measurements at fight size, on this frame: for each fighter, how much of it is in the shadow band and how
      // much darker that band reads, the ink and rim widths, the contact shadow under its feet and how much of its
      // outline is inked against the stage. Every pass redraws the same frame (no time passes).
      const measure = await (async () => {
        const R = game.renderer;
        const three = R.renderer;
        const cast = await import(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => new URL(n).pathname === '/bigfight/src/render/castFinish.ts').pop() ?? '/bigfight/src/render/castFinish.ts').catch(() => null); // the copy the page runs (a hot reload adds ?t=)
        // --light: the fight is lit with the values asked for, as the cast sheets are.
        if (light && cast?.castLight) {
          if (light.rimGain !== undefined) cast.castLight.castRimGain.value = light.rimGain;
          if (light.shineGain !== undefined) cast.castLight.castShineGain.value = light.shineGain;
        }
        const gl = three.getContext();
        const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
        const grab = () => {
          const raw = new Uint8Array(W * H * 4);
          gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
          const out = new Uint8Array(W * H * 4);
          for (let y = 0; y < H; y += 1) out.set(raw.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
          return out;
        };
        const draw = () => { R.render(0); return grab(); };
        const ids = roster.map(([id]) => id);
        const roots = [];
        R.scene.traverse((node) => { const at = ids.indexOf(node.name.replace(/^approved-/, '')); if (node.name.startsWith('approved-') && at >= 0) roots[at] = node; });
        const N = draw();
        let bands = null, rims = null, litOnly = null, lights = null;
        if (cast?.castLight.castView) {
          cast.castLight.castView.value = 1; bands = draw();
          cast.castLight.castView.value = 3; litOnly = draw();
          cast.castLight.castView.value = 4; lights = draw();
          cast.castLight.castView.value = 2; rims = draw();
          cast.castLight.castView.value = 0;
        }
        // The stage alone: every fighter hidden, so their shadows go too.
        for (const root of roots) if (root) root.visible = false;
        const G = draw();
        for (const root of roots) if (root) root.visible = true;

        // Id passes, drawn straight (no grade, no tone mapping): the body of each fighter in a colour of its own,
        // everything else white; then each fighter's ink alone over white.
        const swapped = [];
        // The flat stand-ins this probe made: only these are recoloured below, never a material the game owns (a hidden
        // ground blob keeps its own material, and a colour left on it would show in the picture taken after).
        const made = new Set();
        const flat = (node, color) => { swapped.push([node, node.material, node.visible]); node.material = new THREE.MeshBasicMaterial({ color, toneMapped: false, side: node.material?.side ?? THREE.FrontSide }); made.add(node.material); };
        const owner = new Map();
        roots.forEach((root, at) => root?.traverse((node) => owner.set(node, at)));
        const white = new THREE.Color(1, 1, 1);
        const background = R.scene.background;
        const fog = R.scene.fog;
        R.scene.background = white;
        R.scene.fog = null;
        const toneMapping = three.toneMapping;
        three.toneMapping = THREE.NoToneMapping;
        const restore = () => {
          for (const [node, material, visible] of swapped.reverse()) { if (node.material !== material) node.material.dispose(); node.material = material; node.visible = visible; }
          swapped.length = 0;
        };
        const plain = () => { three.setRenderTarget(null); three.render(R.scene, R.camera); return grab(); };
        R.scene.traverse((node) => {
          if (node.isPoints || node.isLine || node.isSprite) { swapped.push([node, node.material, node.visible]); node.visible = false; return; }
          if (!node.isMesh) return;
          const at = owner.get(node);
          if (at === undefined) flat(node, white);
          else if (node.userData.outlineHull || node.userData.outlineEdge || node.name === 'approved-ground-shadow') { swapped.push([node, node.material, node.visible]); node.visible = false; }
          else flat(node, new THREE.Color().setRGB((at + 1) * 40 / 255, 0, 0, THREE.SRGBColorSpace));
        });
        const BODY = plain();
        // The fighters' whole silhouettes, drawn over everything: where a fighter is hidden behind the stage.
        const depthTested = [];
        R.scene.traverse((node) => { if (node.isMesh && owner.has(node) && made.has(node.material)) { depthTested.push([node, node.renderOrder]); node.material.depthTest = false; node.renderOrder = 1e6; } });
        const WHOLE = plain();
        for (const [node, order] of depthTested) { node.material.depthTest = true; node.renderOrder = order; }
        const INK = [];
        for (let at = 0; at < roots.length; at += 1) {
          const hidden = [];
          R.scene.traverse((node) => {
            if (!node.isMesh) return;
            const own = owner.get(node);
            if ((node.userData.outlineHull) && own === at) { hidden.push([node, node.visible]); node.visible = true; }
            else if (own !== undefined && made.has(node.material)) node.material.color.set(0xffffff);
          });
          INK.push(plain());
          for (const [node, visible] of hidden) node.visible = visible;
          R.scene.traverse((node) => { const own = owner.get(node); if (node.isMesh && own !== undefined && made.has(node.material)) node.material.color.setRGB((own + 1) * 40 / 255, 0, 0, THREE.SRGBColorSpace); });
        }
        restore();
        three.toneMapping = toneMapping;
        R.scene.background = background;
        R.scene.fog = fog;

        const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
        const labAt = (px, i) => {
          const r = lin(px[i * 4]), g = lin(px[i * 4 + 1]), b = lin(px[i * 4 + 2]);
          const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
          const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
          const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
          return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
        };
        const median = (list) => { if (!list.length) return NaN; const s = [...list].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
        const bodyOf = (i) => { const r = BODY[i * 4], g = BODY[i * 4 + 1], b = BODY[i * 4 + 2]; return g < 8 && b < 8 && r > 20 && r < 230 ? Math.round(r / 40) - 1 : -1; };
        const isWhite = (px, i) => px[i * 4] > 245 && px[i * 4 + 1] > 245 && px[i * 4 + 2] > 245;
        const owners = new Int8Array(W * H);
        for (let i = 0; i < W * H; i += 1) owners[i] = bodyOf(i);
        const wholeOf = (i) => { const r = WHOLE[i * 4], g = WHOLE[i * 4 + 1], b = WHOLE[i * 4 + 2]; return g < 8 && b < 8 && r > 20 && r < 230 ? Math.round(r / 40) - 1 : -1; };
        const fighters = [];
        for (let at = 0; at < roots.length; at += 1) {
          const body = [];
          let x0 = W, x1 = -1, y0 = H, y1 = -1;
          for (let i = 0; i < W * H; i += 1) if (owners[i] === at) { body.push(i); const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
          const row = { id: ids[at], pixels: body.length, height: y1 - y0 + 1, width: x1 - x0 + 1 };
          // On the ground when the rig parks its ground shadow at its feet (`ApprovedRig.setShadow`).
          const disc = roots[at]?.getObjectByName('approved-ground-shadow');
          row.onGround = Boolean(disc?.visible) && Math.abs(disc.position.y - 0.025) < 0.05;
          fighters.push(row);
          if (body.length < 200) continue;
          const ink = new Uint8Array(W * H);
          let inkCount = 0;
          for (let i = 0; i < W * H; i += 1) if (!isWhite(INK[at], i) && owners[i] !== at) { ink[i] = 1; inkCount += 1; }
          // The fighter's outline: its body or ink pixels next to anything else. Ink width: ink area over that length.
          const inside = (i) => owners[i] === at || ink[i] === 1;
          let edge = 0, outline = 0, inked = 0;
          const contrasts = [];
          for (let y = Math.max(1, y0 - 12); y < Math.min(H - 1, y1 + 12); y += 1) {
            for (let x = Math.max(1, x0 - 12); x < Math.min(W - 1, x1 + 12); x += 1) {
              const i = y * W + x;
              if (!inside(i)) continue;
              // Next to the stage itself: outside every fighter, and drawn the same with the fighters gone (no ring,
              // shot or other figure in front of the backdrop there).
              const around = [i - 1, i + 1, i - W, i + W].filter((j) => !inside(j) && owners[j] < 0);
              if (!around.length) continue;
              edge += 1;
              // Where the feet stand on the ground the ground hides the ink, as it should: not a question of separation.
              const next = (row.onGround && y >= y1 - 2) ? undefined : around.find((j) => wholeOf(j) !== at && Math.abs(N[j * 4] - G[j * 4]) + Math.abs(N[j * 4 + 1] - G[j * 4 + 1]) + Math.abs(N[j * 4 + 2] - G[j * 4 + 2]) < 24);
              if (next === undefined) continue;
              outline += 1;
              if (ink[i]) {
                inked += 1;
                const a = labAt(N, i), b = labAt(N, next);
                contrasts.push(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
              }
            }
          }
          row.inkPx = edge ? inkCount / edge : 0;
          row.outlineInked = outline ? inked / outline : 0;
          row.outlineContrast = median(contrasts);
          row.outlineContrastLow = contrasts.length ? [...contrasts].sort((p, q) => p - q)[Math.floor(contrasts.length * 0.05)] : NaN;
          if (bands) {
            // Over the shaded part of the fighter (a light has no shadow side, ink no shading): the shadow side is the core shadow
            // and the terminator, rim included. Its drop is each pixel as drawn against the same pixel in its lit
            // band (the probe's lit view), so a dark boot is never set against a bright shirt; the rim, which lights
            // the shadow side's edge on purpose, is left out of the drop and counted on its own.
            const isLight = (i) => lights[i * 4] > 128 && lights[i * 4 + 1] > 128 && lights[i * 4 + 2] > 128;
            const isRim = (i) => rims[i * 4] > 128;
            let painted = 0, side = 0, core = 0, rimmed = 0;
            const sideDrop = [], coreDrop = [], darkDrop = [];
            for (const i of body) {
              const r = bands[i * 4], g = bands[i * 4 + 1], b = bands[i * 4 + 2];
              // Ink drawn over the body (its creases) is no band colour at all: not part of the shading.
              if (isLight(i) || Math.max(r, g, b) < 120) continue;
              painted += 1;
              if (r >= g && r >= b) continue;
              side += 1;
              if (b > g) core += 1;
              if (isRim(i)) { rimmed += 1; continue; }
              // A dark part (lit under 0.45) cannot drop 0.12 without going near black, which the shading never
              // does: its drop is kept apart.
              const lit = labAt(litOnly, i)[0];
              const drop = lit - labAt(N, i)[0];
              if (lit < 0.45) { darkDrop.push(drop); continue; }
              sideDrop.push(drop);
              if (b > g) coreDrop.push(drop);
            }
            row.paintedShare = painted / body.length;
            row.shadowShare = painted ? side / painted : 0;
            row.coreShare = painted ? core / painted : 0;
            row.rimOfSide = side ? rimmed / side : 0;
            row.shadowDrop = median(sideDrop);
            row.coreDrop = median(coreDrop);
            row.darkShare = side ? darkDrop.length / side : 0;
            row.darkDrop = median(darkDrop);
          }
          if (rims) {
            // Rim width: rim pixels over the rim's length along the outline (rim pixels touching the outline).
            let rim = 0, edge = 0;
            for (const i of body) {
              if (rims[i * 4] < 100) continue;
              rim += 1;
              if ([i - 1, i + 1, i - W, i + W].some((j) => owners[j] !== at)) edge += 1;
            }
            row.rimPx = edge ? rim / edge : 0;
          }
          // Contact shadow: below the feet, how much darker the stage reads with the fighter than without, and how
          // wide the part that is at least 0.05 darker spans, against the fighter's own width.
          const feet = y1;
          let span0 = W, span1 = -1, deepest = 0;
          for (let y = Math.max(0, feet - Math.round(row.height * 0.12)); y < Math.min(H, feet + Math.round(row.height * 0.12)); y += 1) {
            for (let x = Math.max(0, x0 - row.width); x < Math.min(W, x1 + row.width); x += 1) {
              const i = y * W + x;
              if (owners[i] >= 0 || ink[i]) continue;
              const drop = labAt(G, i)[0] - labAt(N, i)[0];
              if (drop >= 0.05) { span0 = Math.min(span0, x); span1 = Math.max(span1, x); }
              deepest = Math.max(deepest, drop);
            }
          }
          row.contactWidth = span1 >= span0 ? (span1 - span0 + 1) / row.width : 0;
          row.contactDrop = deepest;
          let groundL = [];
          for (let x = x0; x <= x1; x += 1) { const y = Math.min(H - 1, feet + 2); groundL.push(labAt(G, y * W + x)[0]); }
          row.groundL = median(groundL);
        }
        // The views themselves, for looking at (--views): the frame, the bands and the lit band alone.
        const views = {};
        if (wantViews && bands) {
          const canvas = document.createElement('canvas');
          canvas.width = W; canvas.height = H;
          const context = canvas.getContext('2d');
          for (const [name, px] of [['frame', N], ['bands', bands], ['lit', litOnly], ['rims', rims], ['lights', lights]]) {
            const image = context.createImageData(W, H);
            image.data.set(px);
            context.putImageData(image, 0, 0);
            views[name] = canvas.toDataURL('image/png');
          }
        }
        return { width: W, height: H, fighters, views };
      })();
        game.renderer.render(0);
        return measure;
      }, [stageId, size.quality, parts.includes('views'), light]);
      for (const [name, url] of Object.entries(result.views)) {
        writeFileSync(join(out, 'fights', `${stageId}-${size.name}-${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
      }
      delete result.views;
      fightRows.push({ stage: stageId, size: size.name, ...result });
      // --glow-off: the same picture with the cast's glow and the bloom taken out, to tell what they add.
      if (glowOff) await page.evaluate(() => { const bloom = window.__bf.game.renderer.bloom; if (bloom?.glowGain) bloom.glowGain.value = 0; if (bloom) bloom.bloomPass.strength = 0; });
      await page.waitForTimeout(200);
      await page.screenshot({ path: join(out, 'fights', `${stageId}-${size.name}.png`) });
      console.log(`fight ${stageId} ${size.name}`);
    }
    await context.close();
  }
  writeFileSync(join(out, 'fights', 'fight-probe.json'), JSON.stringify(fightRows, null, 1));
  const lines = judgeFights(fightRows);
  writeFileSync(join(out, 'fights', 'fight-summary.txt'), lines.join('\n') + '\n');
  for (const line of lines.slice(0, 2)) console.log(line);
}

/**
 * The finish at fight size, per fighter on the ground and on screen: the shadow band covers a fifth of it and
 * reads 0.12 darker than the lit band; ink 3 px on the desk, 2 on the phone; a rim 1.5 px wide; a contact shadow
 * as wide as 60% of it and 0.25 darker than the stage; and its outline inked against the stage all the way round.
 */
function judgeFights(rows) {
  const all = [];
  for (const row of rows) {
    for (const f of row.fighters) {
      if (f.pixels < 200) continue;
      const faults = [];
      const inkFloor = row.size === 'desk' ? 3 : 2;
      if (f.shadowShare !== undefined && f.shadowShare < 0.2) faults.push(`shadow band ${(f.shadowShare * 100).toFixed(0)}%`);
      if (f.shadowDrop !== undefined && !(f.shadowDrop >= 0.12)) faults.push(`shadow ${f.shadowDrop.toFixed(3)} darker`);
      if (f.inkPx < inkFloor) faults.push(`ink ${f.inkPx.toFixed(2)} px`);
      if (f.rimPx !== undefined && f.rimPx < 1.5) faults.push(`rim ${f.rimPx.toFixed(2)} px`);
      const grounded = f.onGround;
      if (grounded && f.contactWidth < 0.6) faults.push(`contact shadow ${(f.contactWidth * 100).toFixed(0)}% wide`);
      if (grounded && f.contactDrop < 0.25) faults.push(`contact shadow ${f.contactDrop.toFixed(3)} darker`);
      if (f.outlineInked < 0.97) faults.push(`outline ${(f.outlineInked * 100).toFixed(0)}% inked`);
      all.push({ stage: row.stage, size: row.size, ...f, grounded, faults });
    }
  }
  const bad = all.filter((f) => f.faults.length);
  if (bad.length) failed = true;
  const fmt = (v, d = 2) => (v === undefined || Number.isNaN(v) ? '-' : v.toFixed(d));
  return [
    `fight size: ${bad.length} of ${all.length} fighters out of bounds`,
    '  worst first: stage, size, fighter, px tall, shadow band share, shadow drop, ink px, rim px, contact width, contact drop, ground L, outline inked, outline contrast (5th pct)',
    ...[...bad, ...all.filter((f) => !f.faults.length)].map((f) => `  ${f.stage} ${f.size} ${f.id}: ${f.height} px, painted ${fmt(f.paintedShare * 100, 0)}%, shadow side ${fmt(f.shadowShare * 100, 0)}% drop ${fmt(f.shadowDrop, 3)} (core ${fmt(f.coreShare * 100, 0)}% drop ${fmt(f.coreDrop, 3)}, rim ${fmt(f.rimOfSide * 100, 0)}% of it, dark parts ${fmt(f.darkShare * 100, 0)}% of it drop ${fmt(f.darkDrop, 3)}), ink ${fmt(f.inkPx)}, rim ${fmt(f.rimPx)}, contact ${f.grounded ? `${fmt(f.contactWidth * 100, 0)}% ${fmt(f.contactDrop, 3)}` : 'in the air'}, ground L ${fmt(f.groundL, 3)}, inked ${fmt(f.outlineInked * 100, 0)}% (${fmt(f.outlineContrastLow, 3)})${f.faults.length ? `  OUT: ${f.faults.join(', ')}` : ''}`),
  ];
}

/** Before beside after: one sheet per cast group and size, one per stage pair, and the showcase pair. */
async function composeSheets(roots, target) {
  const labels = args.get('--labels')?.split(',') ?? roots.map((root) => root.split('/').filter(Boolean).pop());
  const after = roots.at(-1);
  const page = await (await browser.newContext({ viewport: { width: 800, height: 600 } })).newPage();
  const asData = (path) => `data:image/png;base64,${readFileSync(path).toString('base64')}`;
  const draw = async (name, cells, columns, cellW, cellH, scale, labels) => {
    const png = await page.evaluate(async ({ cells, columns, cellW, cellH, scale, labels }) => {
      const load = (src) => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = src; });
      const rows = Math.ceil(cells.length / columns);
      const head = 28;
      const canvas = document.createElement('canvas');
      canvas.width = columns * cellW * scale;
      canvas.height = rows * (cellH * scale + head);
      const c = canvas.getContext('2d');
      c.imageSmoothingEnabled = false;
      c.fillStyle = '#16161e';
      c.fillRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < cells.length; i += 1) {
        const x = (i % columns) * cellW * scale;
        const y = Math.floor(i / columns) * (cellH * scale + head);
        c.fillStyle = '#f0f0f4';
        c.font = 'bold 16px sans-serif';
        c.fillText(`${cells[i].label}  ${labels.length ? labels[i % labels.length] : ''}`, x + 6, y + 19);
        const img = cells[i].src ? await load(cells[i].src) : null;
        if (img) {
          // Fit inside the cell, keeping the picture's own proportions.
          const k = Math.min(cellW * scale / img.width, cellH * scale / img.height, cells[i].native ? scale : Infinity);
          c.drawImage(img, x + (cellW * scale - img.width * k) / 2, y + head + (cellH * scale - img.height * k), img.width * k, img.height * k);
        }
      }
      return canvas.toDataURL('image/png');
    }, { cells, columns, cellW, cellH, scale, labels });
    writeFileSync(join(target, `${name}.png`), Buffer.from(png.split(',')[1], 'base64'));
    console.log(`sheet ${name}`);
  };

  for (const group of ['fighters', 'enemies', 'bosses', 'companions', 'weapons']) {
    const dir = join(after, 'cast', group);
    if (!existsSync(dir)) continue;
    const names = [...new Set(readdirSync(dir).map((file) => file.replace(/-(hero|fight)\.png$/, '')))].sort();
    for (const [size, w, h, scale, per] of [['hero', 760, 1000, 0.32, 12], ['fight', 120, 170, 3, 16]]) {
      for (let page0 = 0; page0 < names.length; page0 += per) {
        const cells = [];
        for (const name of names.slice(page0, page0 + per)) {
          for (const root of roots) {
            const path = join(root, 'cast', group, `${name}-${size}.png`);
            cells.push({ label: name, src: existsSync(path) ? asData(path) : null, native: size === 'fight' });
          }
        }
        const suffix = names.length > per ? `-${page0 / per + 1}` : '';
        await draw(`cast-${group}-${size}${suffix}`, cells, roots.length * 4, w, h, scale, labels);
      }
    }
  }
  const fightDir = join(after, 'fights');
  if (existsSync(fightDir)) {
    for (const file of readdirSync(fightDir).filter((name) => name.endsWith('.png')).sort()) {
      const phone = file.includes('-phone');
      const cells = roots.map((root) => ({ label: file.replace('.png', ''), src: existsSync(join(root, 'fights', file)) ? asData(join(root, 'fights', file)) : null }));
      await draw(`fight-${file.replace('.png', '')}`, cells, roots.length, phone ? 1334 : 1920, phone ? 750 : 1080, phone ? 0.72 : 0.5, labels);
    }
  }
  const showcase = [];
  roots.forEach((root, index) => {
    for (const light of ['fight', 'hero']) {
      const path = join(root, 'hero', `showcase-${light}-light.png`);
      if (existsSync(path)) showcase.push({ label: `${labels[index]}, ${light} light`, src: asData(path) });
    }
  });
  if (showcase.length) await draw('showcase', showcase, Math.min(3, showcase.length), 1920, 1080, 0.5, []);
  // The glow pictures: each light without and with its bloom, one column per build.
  const glowDir = join(after, 'glow');
  if (existsSync(glowDir)) {
    const names = readdirSync(glowDir).filter((file) => file.endsWith('-bloom.png') && !file.endsWith('-no-bloom.png')).map((file) => file.replace(/-bloom\.png$/, '')).sort();
    for (let page0 = 0; page0 < names.length; page0 += 6) {
      const cells = [];
      for (const name of names.slice(page0, page0 + 6)) {
        for (const root of roots) {
          const path = join(root, 'glow', `${name}-bloom.png`);
          cells.push({ label: name, src: existsSync(path) ? asData(path) : null });
        }
      }
      await draw(`glow-${page0 / 6 + 1}`, cells, roots.length * 2, 400, 400, 1, labels);
    }
  }
}

// ---- Colour judging on the node side, in OKLab. ----

function oklabOf(bytes) {
  const lin = bytes.map((b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  const l = Math.cbrt(0.4122214708 * lin[0] + 0.5363325363 * lin[1] + 0.0514459929 * lin[2]);
  const m = Math.cbrt(0.2119034982 * lin[0] + 0.6806995451 * lin[1] + 0.1073969566 * lin[2]);
  const s = Math.cbrt(0.0883024619 * lin[0] + 0.2817188376 * lin[1] + 0.6299787005 * lin[2]);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, B), h: (Math.atan2(B, A) * 180) / Math.PI };
}
function hueGap(a, b) { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
/** Signed turn from hue a to hue b in degrees, in (-180, 180]. */
function hueTurn(a, b) { let d = (b - a) % 360; if (d > 180) d -= 360; if (d <= -180) d += 360; return d; }

/**
 * The colour rules, worst first. Lit band against the reference (the colour
 * the family knows): hue within 6 degrees (4 on a face), lightness 0.05
 * darker to 0.02 lighter (0.03 either way on a face), chroma 1.0 to 1.3 times;
 * a white stays under 0.03 chroma. Darker bands: never grey, never near black,
 * never lighter than the lit band; a warm colour deepens and turns at most 12
 * degrees toward orange, never to red (under 40) or brown; a white shades to a
 * cool tone (hue 220 to 320) no darker than 0.72.
 */
/** Glow rules: a light keeps its hue (10 degrees) and 0.8 of its chroma under the bloom, spreads no wider than a quarter of its width, and no small feature loses more than a fifth of its contrast. */
// A light's hue turns at most 3 degrees, its colour keeps 80% of its chroma, and its colour spills on the cast's
// own faces only within about a third of its size (its halo over the world may reach further).
function judgeGlow(rows) {
  const lights = rows.flatMap((row) => row.lights.map((light) => {
    const faults = [];
    const spill = light.spill ?? light.halo;
    if (light.hueTurn > 3) faults.push(`hue turned ${light.hueTurn.toFixed(1)} deg by the glow`);
    if ((light.tintTurn ?? 0) > 3) faults.push(`hue ${light.tintTurn.toFixed(1)} deg off its own colour`);
    if (light.chromaRatio < 0.8) faults.push(`chroma x${light.chromaRatio.toFixed(2)}`);
    if (spill > Math.max(2, light.width / 3)) faults.push(`spill ${spill} px over a third of ${light.width.toFixed(1)} px`);
    return { name: `${row.name} ${row.size ?? 'hero'}`, ...light, faults, score: Math.max(light.hueTurn / 3, (light.tintTurn ?? 0) / 3, (1 - light.chromaRatio) / 0.2, spill / Math.max(2, light.width / 3)) };
  })).sort((p, q) => q.score - p.score);
  // The bound is on the dark features within and around a light (eyes, seams, faces): a light part's own edge against
  // the paint its glow lands on is listed but not judged.
  const features = rows.flatMap((row) => row.features.map((feature) => ({ name: `${row.name} ${row.size ?? 'hero'}`, ...feature, faults: !feature.lamp && feature.loss > 0.2 ? [`lost ${(feature.loss * 100).toFixed(0)}% contrast`] : [] })))
    .sort((p, q) => q.loss - p.loss);
  const bad = lights.filter((l) => l.faults.length).length + features.filter((f) => f.faults.length).length;
  if (bad) failed = true;
  return [
    `glow: ${lights.filter((l) => l.faults.length).length} of ${lights.length} lights and ${features.filter((f) => f.faults.length).length} of ${features.length} small features out of bounds`,
    '  pixels the glow brightens by more than 8 levels:',
    ...rows.map((row) => `  ${row.name} ${row.size ?? 'hero'}: ${row.brightened ?? '-'}`),
    '  lights, worst first: subject, part, pixels, width, halo, without -> with bloom (L C h), hue turn, chroma ratio',
    ...lights.map((l) => `  ${l.name} ${l.part}: ${l.pixels} px, width ${l.width.toFixed(1)}, halo ${l.halo}, spill ${l.spill ?? '-'}, own ${l.own ? l.own.map((v, i) => v.toFixed(i === 2 ? 0 : 3)).join(' ') : '-'} (off ${(l.tintTurn ?? 0).toFixed(1)}), ${l.a.map((v, i) => v.toFixed(i === 2 ? 0 : 3)).join(' ')} -> ${l.b.map((v, i) => v.toFixed(i === 2 ? 0 : 3)).join(' ')}, turn ${l.hueTurn.toFixed(1)}, x${l.chromaRatio.toFixed(2)}${l.faults.length ? `  OUT: ${l.faults.join(', ')}` : ''}`),
    '  small features, worst first: subject, part, face, light, pixels, contrast without -> with bloom, loss',
    ...features.map((f) => `  ${f.name} ${f.part}${f.face ? ' face' : ''}${f.lamp ? ' light' : ''}: ${f.pixels} px, ${f.before.toFixed(3)} -> ${f.after.toFixed(3)}, loss ${(f.loss * 100).toFixed(0)}%${f.faults.length ? `  OUT: ${f.faults.join(', ')}` : ''}`),
  ];
}

function judgeColours(probe) {
  const lines = [];
  const refs = new Map((reference?.lit ?? []).map((row) => [row.part, row.got]));
  const litRows = [];
  let missing = 0;
  if (reference && wash !== 0) {
    for (const row of probe.lit) {
      const ref = refs.get(row.part);
      if (!ref) { missing += 1; continue; }
      const a = oklabOf(ref);
      const b = oklabOf(row.got);
      const white = a.C < 0.03;
      const dL = b.L - a.L;
      const dh = white ? 0 : hueGap(a.h, b.h);
      const ratio = white ? 1 : b.C / a.C;
      const faults = [];
      if (white && b.C >= 0.03) faults.push(`white gained chroma ${b.C.toFixed(3)}`);
      if (row.face ? Math.abs(dL) > 0.03 : (dL < -0.05 || dL > 0.02)) faults.push(`lightness ${dL >= 0 ? '+' : ''}${dL.toFixed(3)}`);
      if (dh > (row.face ? 4 : 6)) faults.push(`hue ${dh.toFixed(1)} deg`);
      if (!white && (ratio < 1 || ratio > 1.3)) faults.push(`chroma x${ratio.toFixed(2)}`);
      const score = Math.max(row.face ? Math.abs(dL) / 0.03 : dL < 0 ? -dL / 0.05 : dL / 0.02, dh / (row.face ? 4 : 6), white ? b.C / 0.03 : ratio < 1 ? 1 + (1 - ratio) * 10 : ratio / 1.3);
      litRows.push({ row, a, b, dL, dh, ratio, white, faults, score });
    }
    litRows.sort((x, y) => y.score - x.score);
    const bad = litRows.filter((r) => r.faults.length);
    // One line per material (a part shared by many looks is listed once, under its first look).
    const shown = new Set();
    const unique = litRows.filter((r) => { const key = `${r.row.part}${r.row.face}`; if (shown.has(key)) return false; shown.add(key); return true; });
    lines.push(`lit band against the reference: ${bad.length} of ${litRows.length} parts out of bounds (${unique.filter((r) => r.faults.length).length} of ${unique.length} materials)${missing ? `, ${missing} parts with no reference` : ''}`);
    lines.push('  worst first, one line per material: look, part, face, ref L C h -> got L C h, dL, hue, chroma ratio, faults');
    for (const r of unique.slice(0, 40)) {
      lines.push(`  ${r.row.name} ${r.row.part}${r.row.face ? ' face' : ''}: ${r.a.L.toFixed(3)} ${r.a.C.toFixed(3)} ${r.a.h.toFixed(0)} -> ${r.b.L.toFixed(3)} ${r.b.C.toFixed(3)} ${r.b.h.toFixed(0)}, dL ${r.dL.toFixed(3)}, hue ${r.dh.toFixed(1)}, x${r.ratio.toFixed(2)}${r.faults.length ? `  OUT: ${r.faults.join(', ')}` : ''}`);
    }
    if (bad.length) failed = true;
  }
  const shadowRows = probe.shadow.map((row) => {
    const lit = oklabOf(probe.lit.find((l) => l.name === row.name && l.part === row.part).got);
    const dark = oklabOf(row.got);
    const mid = row.mid ? oklabOf(row.mid) : null;
    const faults = [];
    const warm = lit.C >= 0.05 && lit.h >= 40 && lit.h <= 115;
    const white = lit.C < 0.03 && lit.L > 0.7;
    // How close the row comes to its nearest bound: 1 is at a bound, over 1 past it.
    const scores = [(0.03 * Math.min(1, lit.L / 0.3)) / Math.max(dark.C, 1e-4), (Math.min(lit.L * 0.75, 0.3) - 0.01) / Math.max(dark.L, 1e-4)];
    if (dark.C < 0.03 * Math.min(1, lit.L / 0.3)) faults.push(`grey (chroma ${dark.C.toFixed(3)})`);
    if (dark.L < Math.min(lit.L * 0.75, 0.3) - 0.01) faults.push(`near black (L ${dark.L.toFixed(3)})`);
    if (dark.L > lit.L + 0.01) faults.push('lighter than lit');
    if (warm) {
      const turn = -hueTurn(lit.h, dark.h);
      // 12 degrees at most, with one degree for the 8-bit reading.
      if (turn > 13 || turn < -3) faults.push(`warm turned ${turn.toFixed(1)} deg`);
      if (dark.h < 40) faults.push(`warm went red (hue ${dark.h.toFixed(0)})`);
      if (lit.L >= 0.6 && dark.L < 0.45) faults.push(`warm went brown (L ${dark.L.toFixed(3)})`);
      // Saturation is chroma over lightness: a dark yellow cannot hold the lit band's chroma on a screen, but it must be as vivid for its depth.
      if (dark.C / dark.L < (lit.C / lit.L) * 0.98) faults.push('warm lost saturation');
      scores.push(turn / 13, lit.L >= 0.6 ? 0.45 / dark.L : 0, ((lit.C / lit.L) * 0.98) / (dark.C / dark.L));
    }
    if (white) {
      const h = (dark.h + 360) % 360;
      if (h < 220 || h > 320) faults.push(`white shades to hue ${h.toFixed(0)}`);
      if (dark.L < 0.72) faults.push(`white shades too dark (L ${dark.L.toFixed(3)})`);
      scores.push(0.72 / dark.L, Math.abs(h - 270) / 50);
    }
    return { row, lit, dark, mid, warm, white, faults, score: Math.max(...scores) };
  }).sort((x, y) => y.score - x.score);
  const badShadows = shadowRows.filter((r) => r.faults.length);
  lines.push(`darker bands: ${badShadows.length} of ${shadowRows.length} parts out of bounds (warm ${shadowRows.filter((r) => r.warm).length}, white ${shadowRows.filter((r) => r.white).length})`);
  lines.push('  worst first (1.00 is at a bound): look, part, kind: lit L C h -> shadow L C h');
  const listed = new Set();
  for (const r of [...badShadows, ...shadowRows.filter((x) => !x.faults.length)].filter((x) => { const key = x.row.part; if (listed.has(key)) return false; listed.add(key); return true; }).slice(0, Math.max(20, badShadows.length))) {
    lines.push(`  ${r.score.toFixed(2)} ${r.row.name} ${r.row.part}${r.warm ? ' warm' : r.white ? ' white' : ''}: lit ${r.lit.L.toFixed(3)} ${r.lit.C.toFixed(3)} ${r.lit.h.toFixed(0)} -> shadow ${r.dark.L.toFixed(3)} ${r.dark.C.toFixed(3)} ${r.dark.h.toFixed(0)}${r.faults.length ? `  OUT: ${r.faults.join(', ')}` : ''}`);
  }
  if (badShadows.length) failed = true;
  for (const line of lines.slice(0, 3)) console.log(line);
  return lines;
}
