// The player can always be found: pictures and measurements of the safe look and the silhouette.
//
//   npx vite --host 127.0.0.1 --port 4336 --strictPort
//   node scripts/finish-cover.mjs --base http://127.0.0.1:4336/bigfight/ --out /tmp/finish/cover
//
//   --parts safe,cover,golem,show  what to make (default all four)
//   --old-look 1              the safe pictures in the old faded look instead (for the before column)
//
// safe: Volt standing on every stage, normal and safe (at the faintest and the strongest of the pulse), on the desk
//   and the phone. For each: how much of his body's contrast against the stage stays (at least 90%), and how many
//   pixels around him change between normal and safe (plainly different in a still).
// golem: the lava golem fighting Volt at fight size on Volcano and Finale (desk only, where the glow is): whether
//   his chest is the brightest warm thing in the frame, and how much of the glow lands on Volt's face beside him.
// show: the fight presentation's winner moment and a boss warning (the lava golem on Volcano, whose chest light is
//   the strongest beside them), the cast's glow off and on, desk and phone. For the winner burst, the confetti and
//   the warning marks' pixels: how many change by more than 3 levels with the glow on, and how many of those gain
//   more than the stage behind them gains (a halo of their own) or lose (dimmed).
// cover: Volt behind each boss and away from it, on the desk and the phone. For each: the silhouette's own pixels;
//   in the open frame, the pixels it would draw if it were switched on (0); and with the boss taken away, the pixels
//   it draws through the stage alone (0 on the desk).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i], process.argv[i + 1]);
const base = args.get('--base');
const out = args.get('--out');
if (!base || !out) {
  console.error('usage: node scripts/finish-cover.mjs --base <url> --out <dir> [--parts safe,cover] [--old-look 1]');
  process.exit(2);
}
const parts = (args.get('--parts') ?? 'safe,cover,golem,show').split(',');
const oldLook = args.get('--old-look') === '1';
const SIZES = [
  { name: 'desk', width: 1920, height: 1080, dpr: 1, quality: 'high' },
  { name: 'phone', width: 844, height: 390, dpr: 2, touch: true, quality: 'mobile' },
];
const gpuArgs = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=gl'];
const browser = await chromium.launch({ args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', ...gpuArgs] });
let failed = false;
mkdirSync(out, { recursive: true });
const rows = [];
for (const size of SIZES) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.dpr, hasTouch: !!size.touch, isMobile: !!size.touch,
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => { failed = true; console.error(`pageerror: ${error.message}`); });
  page.on('console', (message) => { if (message.type() === 'error') console.error(`console: ${message.text()}`); });
  await page.goto(`${base}?trailer`);
  await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.evaluate(installHarness);
  // A level on every stage, plus each campaign boss.
  const { stages, bosses } = await page.evaluate(() => {
    const levels = window.__bf.data.LEVELS;
    const first = new Map();
    for (const { id, stageId } of levels) if (!first.has(stageId)) first.set(stageId, id);
    return { stages: [...first], bosses: levels.filter(l => l.bossId).map(l => [l.bossId, l.id]) };
  });
  if (parts.includes('safe')) {
    for (const [stage, level] of stages) {
      await page.evaluate(id => window.__bf.preloadStage(id), stage);
      const row = await page.evaluate(([level, quality, oldLook]) => window.__cover.safe(level, quality, oldLook), [level, size.quality, oldLook]);
      save(row, `safe-${stage}-${size.name}`);
      rows.push({ part: 'safe', stage, size: size.name, ...row });
      console.log(`safe ${stage} ${size.name}: contrast kept ${row.kept.map((k) => k.toFixed(2)).join(' / ')}, changed ${row.changed.join(' / ')} px, shell ${row.shell.join(' / ')} px (faint / strong)`);
    }
  }
  if (parts.includes('cover')) {
    for (const [boss, level] of bosses) {
      await page.evaluate(id => window.__bf.preloadStage(window.__bf.data.LEVELS.find(l => l.id === id).stageId), level);
      const row = await page.evaluate(([level, quality]) => window.__cover.cover(level, quality), [level, size.quality]);
      save(row, `cover-${boss}-${size.name}`);
      rows.push({ part: 'cover', boss, size: size.name, ...row });
      console.log(`cover ${boss} ${size.name}: covered ${row.covered.shown} on, ${row.covered.pixels} px; open ${row.open.shown} on, ${row.open.pixels} px forced; stage only ${row.stageOnly.pixels} px; under a ledge ${row.ledge ? `${row.ledge.notThrough} px not through platforms, ${row.ledge.through} px through` : 'no ledge'}`);
    }
  }
  if (parts.includes('golem') && size.quality === 'high') {
    for (const stage of ['volcano', 'finale']) {
      const row = await page.evaluate((stage) => window.__cover.golem(stage), stage);
      save(row, `golem-${stage}-${size.name}`);
      rows.push({ part: 'golem', stage, size: size.name, ...row });
      console.log(`golem ${stage} ${size.name}: chest's brightest warm ${row.chest.toFixed(3)} against the rest's ${row.rest.toFixed(3)} (${row.chestFirst ? 'brightest' : 'NOT brightest'}; pale warm incl. sky ${row.paleRest.toFixed(3)}); Volt's face: all glow ${row.face.brightened} of ${row.face.pixels} px over 8 levels (mean ${row.face.mean.toFixed(2)}), the golem's own ${row.golemOnFace.brightened} px (mean ${row.golemOnFace.mean.toFixed(2)})`);
    }
  }
  if (parts.includes('show')) {
    for (const moment of ['win', 'warning']) {
      const row = await page.evaluate(([moment, quality]) => window.__cover.show(moment, quality), [moment, size.quality]);
      save(row, `show-${moment}-${size.name}`);
      rows.push({ part: 'show', moment, size: size.name, ...row });
      for (const [what, m] of Object.entries(row.marks)) {
        console.log(`show ${moment} ${size.name} ${what}: ${m.pixels} px, ${m.changed} change over 3 levels with the glow on (most ${m.most}), ${m.halo} gain a halo of their own, ${m.dimmed} dimmed`);
      }
    }
  }
  await context.close();
}
await browser.close();
writeFileSync(join(out, 'cover.json'), JSON.stringify(rows, null, 1));
process.exit(failed ? 1 : 0);

function save(row, name) {
  for (const [key, url] of Object.entries(row.pictures)) {
    writeFileSync(join(out, `${name}-${key}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  delete row.pictures;
}

/** Runs in the page: a fight on a campaign level with only Volt, stepped by hand, and the frame read back. */
function installHarness() {
  const { game, GameplayScreen } = window.__bf;
  game.stop();
  game.persist = () => {};
  const R = game.renderer;
  const gl = R.renderer.getContext();
  const grab = () => {
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const raw = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    const px = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y += 1) px.set(raw.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    return { W, H, px };
  };
  const draw = () => { R.render(0); return grab(); };
  const picture = (frame) => {
    const canvas = document.createElement('canvas');
    canvas.width = frame.W; canvas.height = frame.H;
    const context = canvas.getContext('2d');
    const image = context.createImageData(frame.W, frame.H);
    image.data.set(frame.px);
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  };
  /** Pixels where two frames differ by more than `step` levels in any channel. */
  const differ = (a, b, step = 8) => {
    const mask = new Uint8Array(a.W * a.H);
    let count = 0;
    for (let i = 0; i < mask.length; i += 1) {
      const o = i * 4;
      if (Math.abs(a.px[o] - b.px[o]) > step || Math.abs(a.px[o + 1] - b.px[o + 1]) > step || Math.abs(a.px[o + 2] - b.px[o + 2]) > step) { mask[i] = 1; count += 1; }
    }
    return { mask, count };
  };
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lightness = (px, o) => Math.cbrt(0.2126 * lin(px[o]) + 0.7152 * lin(px[o + 1]) + 0.0722 * lin(px[o + 2]));
  /** Mean lightness gap between a figure's pixels and the stage behind them (the same pixels with it hidden). */
  const contrast = (frame, stage, mask) => {
    let sum = 0, n = 0;
    for (let i = 0; i < mask.length; i += 1) if (mask[i]) { sum += Math.abs(lightness(frame.px, i * 4) - lightness(stage.px, i * 4)); n += 1; }
    return n ? sum / n : 0;
  };

  const open = (levelId, quality, stageId) => {
    R.setQuality(quality);
    const screen = new GameplayScreen({ characterId: 'volt', levelId, seed: 0xc0e7, ...(stageId ? { stageId } : {}), onLevelEnd: () => {}, onMatchEnd: () => {} });
    game.screens.replace(screen);
    // No waves: only Volt (and the boss when there is one).
    if (screen.waveSpawner) screen.waveSpawner.update = () => {};
    return screen;
  };
  const step = (n, each) => {
    for (let i = 0; i < n; i += 1) {
      each?.();
      game.input.update();
      game.screens.update(1 / 60);
      game.screens.render(1);
    }
  };
  const hold = (fighter, x, y) => {
    fighter.body.pos.x = x;
    if (y !== undefined) fighter.body.pos.y = y;
    fighter.body.vel.x = 0;
    if (y !== undefined) fighter.body.vel.y = 0;
  };

  // OKLab of an sRGB pixel.
  const oklab = (px, o) => {
    const r = lin(px[o]), g = lin(px[o + 1]), b = lin(px[o + 2]);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  /** Mean lightness of the brightest `n` warm pixels (hue 15 to 85 degrees, clearly coloured) where `pick` says. */
  const brightestWarm = (frame, pick, n = 200, chroma = 0.1) => {
    const values = [];
    for (let i = 0; i < frame.W * frame.H; i += 1) {
      if (!pick(i)) continue;
      const [L, A, B] = oklab(frame.px, i * 4);
      const hue = Math.atan2(B, A) * 180 / Math.PI;
      if (Math.hypot(A, B) > chroma && hue >= 15 && hue <= 85) values.push(L);
    }
    values.sort((a, b) => b - a);
    const top = values.slice(0, n);
    return top.length ? top.reduce((a, b) => a + b, 0) / top.length : 0;
  };

  window.__cover = {
    show(moment, quality) {
      const screen = open(16, quality, 'volcano');
      const volt = screen.players[0];
      step(30);
      screen.spawnBoss(game);
      const boss = screen.boss;
      step(150);
      const bx = boss.body.pos.x;
      const x = bx + (bx > 0 ? -1 : 1) * (boss.body.halfW + volt.body.halfW + 0.4);
      const named = (pattern) => {
        const found = [];
        R.scene.traverse((node) => { if (pattern.test(node.name)) found.push(node); });
        return found;
      };
      const showing = (nodes) => nodes.some((node) => node.visible && node.parent);
      let marks;
      if (moment === 'win') {
        // The boss beaten through its own path; the winner moment plays out on its own.
        step(1, () => { boss.damage = boss.defeatThreshold; });
        // A third of a second into the confetti (it falls for 1.2 s from the winner's moment), the burst behind it.
        let n = 0;
        // (Parked far below while it is not falling.)
        const falling = () => named(/^show-confetti$/).some((node) => node.visible && node.position.y > -1000);
        while (n < 1500 && !falling()) { step(1); n += 1; }
        step(20);
        marks = { burst: named(/^show-winner-burst$|^show-burst$/), confetti: named(/^show-confetti$/), rings: named(/^fighter-rings$/) };
      } else {
        // Volt held beside the golem's chest until its first warning is up.
        let n = 0;
        const up = () => named(new RegExp(`^${boss.bossId}-warnings$`)).some((g) => g.children.some((c) => c.visible));
        while (n < 1200 && !up()) { step(1, () => { volt.invulnTimer = 0; hold(volt, x); }); n += 1; }
        step(8, () => { hold(volt, x); });
        marks = { warning: named(new RegExp(`^${boss.bossId}-warnings$`)), rings: named(/^fighter-rings$/) };
      }
      const bloom = R.bloom;
      const glowOff = () => {
        if (!bloom) return () => {};
        const gain = bloom.glowGain.value, halo = bloom.glowAdd.uniforms.haloGain.value;
        bloom.glowGain.value = 0; bloom.glowAdd.uniforms.haloGain.value = 0;
        return () => { bloom.glowGain.value = gain; bloom.glowAdd.uniforms.haloGain.value = halo; };
      };
      const on = draw();
      let restore = glowOff();
      const off = draw();
      restore();
      const result = {};
      for (const [what, nodes] of Object.entries(marks)) {
        const shown = nodes.map((node) => node.visible);
        nodes.forEach((node) => { node.visible = false; });
        const bareOn = draw();
        restore = glowOff();
        const bareOff = draw();
        restore();
        nodes.forEach((node, i) => { node.visible = shown[i]; });
        const mask = differ(on, bareOn, 2).mask;
        let pixels = 0, changed = 0, most = 0, halo = 0, dimmed = 0;
        for (let i = 0; i < mask.length; i += 1) {
          if (!mask[i]) continue;
          pixels += 1;
          const o = i * 4;
          let up = 0, own = 0, down = 0;
          for (let c = 0; c < 3; c += 1) {
            const lift = on.px[o + c] - off.px[o + c];
            const behind = bareOn.px[o + c] - bareOff.px[o + c];
            up = Math.max(up, Math.abs(lift));
            own = Math.max(own, lift - Math.max(behind, 0));
            down = Math.max(down, -lift);
          }
          most = Math.max(most, up);
          if (up > 3) changed += 1;
          if (own > 3) halo += 1;
          if (down > 3) dimmed += 1;
        }
        result[what] = { pixels, changed, most, halo, dimmed };
      }
      return { marks: result, pictures: { on: picture(on), off: picture(off) } };
    },

    async golem(stageId) {
      const { castUniformsOf } = await import('/bigfight/src/render/castFinish.ts');
      const screen = open(16, 'high', stageId);
      const volt = screen.players[0];
      step(30, () => { volt.invulnTimer = 9; });
      screen.spawnBoss(game);
      const boss = screen.boss;
      boss.pattern = function () { this.clearIntents(); };
      // Standing on Volt's floor (his own entrance is stopped with his pattern).
      step(150, () => { volt.invulnTimer = 9; hold(boss, 0, volt.body.pos.y); });
      const bx = boss.body.pos.x, by = boss.body.pos.y;
      // Volt just beside the golem's chest, on the stage side, where its halo would reach him.
      const side = bx > 0 ? -1 : 1;
      step(90, () => { volt.invulnTimer = 0; hold(volt, bx + side * (boss.body.halfW + volt.body.halfW + 0.15)); hold(boss, bx, by); });
      // The cast's glow alone on and off (the stage's bloom stays as it is).
      const bloom = R.bloom;
      const on = draw();
      const gain = bloom.glowGain.value;
      bloom.glowGain.value = 0;
      const off = draw();
      bloom.glowGain.value = gain;
      // The golem's own lights alone off (marked as paint, untinted): what its glow does to Volt.
      const golemLights = [];
      boss.group.traverse((node) => {
        for (const material of node.isMesh ? [node.material].flat() : []) {
          const uniforms = castUniformsOf(material);
          if (uniforms) { golemLights.push([uniforms, uniforms.castLampGain.value]); uniforms.castLampGain.value = 0; }
        }
      });
      const noGolemGlow = draw();
      for (const [uniforms, value] of golemLights) uniforms.castLampGain.value = value;
      boss.group.visible = false;
      const noBoss = draw();
      boss.group.visible = true;
      volt.group.visible = false;
      const noVolt = draw();
      volt.group.visible = true;
      // The golem and what its own light throws round it (its halo on the sky is its light too).
      const golemMask = differ(on, noBoss, 3).mask;
      const golemGlow = differ(on, noGolemGlow, 3).mask;
      for (let i = 0; i < golemMask.length; i += 1) golemMask[i] |= golemGlow[i];
      const voltMask = differ(on, noVolt, 3).mask;
      const chest = brightestWarm(on, (i) => golemMask[i] === 1);
      const rest = brightestWarm(on, (i) => golemMask[i] === 0);
      // Pale warm colour counted too (the sky of a sunset stage), for the record.
      const paleRest = brightestWarm(on, (i) => golemMask[i] === 0, 200, 0.03);
      // Volt's face: the top third of his drawn pixels.
      let top = on.H, bottom = 0;
      for (let i = 0; i < voltMask.length; i += 1) if (voltMask[i]) { const y = (i / on.W) | 0; top = Math.min(top, y); bottom = Math.max(bottom, y); }
      const faceRows = top + (bottom - top) / 3;
      const faceGain = (without) => {
        let pixels = 0, brightened = 0, sum = 0;
        for (let i = 0; i < voltMask.length; i += 1) {
          if (!voltMask[i] || ((i / on.W) | 0) > faceRows) continue;
          const o = i * 4;
          const up = Math.max(on.px[o] - without.px[o], on.px[o + 1] - without.px[o + 1], on.px[o + 2] - without.px[o + 2]);
          pixels += 1; sum += up; if (up > 8) brightened += 1;
        }
        return { pixels, brightened, mean: pixels ? sum / pixels : 0 };
      };
      return { chest, rest, paleRest, chestFirst: chest > rest, face: faceGain(off), golemOnFace: faceGain(noGolemGlow),
        pictures: { glow: picture(on), noGlow: picture(off) } };
    },

    safe(levelId, quality, oldLook) {
      const screen = open(levelId, quality);
      const volt = screen.players[0];
      // Past the opening count, when the fighters start to move.
      step(330, () => { volt.invulnTimer = 0; });
      // Use one rendered pose. A simulation step moves the gusts, stars and
      // rings, which otherwise end up in the pixel mask for Volt's body.
      const settle = (timer) => {
        window.__bf.setSafeLook(volt.rig.root, timer);
        if (oldLook) {
          // The look before: faded to 62%, no shell.
          volt.rig.setGhostOpacity(timer > 0 ? 0.62 : 1);
          const shell = volt.group.children.find((child) => child.name === 'outline-shell');
          if (shell) shell.visible = false;
        }
        return draw();
      };
      const normal = settle(0);
      // The pulse at its faintest (half a beat off a whole beat) and its strongest (a whole number of beats left).
      const faint = settle(1.0);
      const strong = settle(1.2);
      volt.group.visible = false;
      const stage = draw();
      volt.group.visible = true;
      const body = differ(normal, stage, 3).mask;
      const base = contrast(normal, stage, body);
      const kept = [faint, strong].map((frame) => contrast(frame, stage, body) / base);
      const changed = [faint, strong].map((frame) => differ(frame, normal, 24).count);
      // The shell itself: pixels around him (outside his body) that the safe look changes.
      const shell = [faint, strong].map((frame) => { const d = differ(frame, normal, 24).mask; let n = 0; for (let i = 0; i < d.length; i += 1) if (d[i] && !body[i]) n += 1; return n; });
      settle(0);
      return { kept, changed, shell, bodyPixels: body.reduce((a, b) => a + b, 0), pictures: { normal: picture(normal), safe: picture(strong), faint: picture(faint) } };
    },

    cover(levelId, quality) {
      const screen = open(levelId, quality);
      const volt = screen.players[0];
      step(30, () => { volt.invulnTimer = 9; });
      screen.spawnBoss(game);
      const boss = screen.boss;
      // The boss stays where it lands, and does not fight.
      boss.pattern = function () { this.clearIntents(); };
      step(150, () => { volt.invulnTimer = 9; hold(boss, 0); });
      const bx = boss.body.pos.x, by = boss.body.pos.y;
      const xray = volt.group.children.find((child) => child.name === 'outline-xray');
      const behind = { x: bx, y: by + Math.max(0, boss.body.height * 0.5 - volt.body.height * 0.5) };
      const away = { x: bx + 6.5 * (bx > 0 ? -1 : 1), y: undefined };
      const frame = (where, settleFrames) => {
        step(settleFrames, () => { volt.invulnTimer = 0; hold(volt, where.x, where.y); hold(boss, bx, by); });
        const shown = !!xray?.visible;
        const on = draw();
        if (xray) xray.visible = false;
        const off = draw();
        if (xray) xray.visible = true;
        const forced = draw();
        if (xray) xray.visible = shown;
        return { shown, on, off, forced };
      };
      const covered = frame(behind, 60);
      const openFrame = frame(away, 90);
      // The boss taken away, Volt back where it stood: the silhouette forced on draws through the stage alone.
      step(60, () => { volt.invulnTimer = 0; hold(volt, behind.x, behind.y); hold(boss, bx, by); });
      boss.group.visible = false;
      if (xray) xray.visible = false;
      const bare = draw();
      if (xray) xray.visible = true;
      const bareOn = draw();
      // Volt under a ledge, its slab across the top of him, the boss away: the silhouette as the boss would turn it
      // on (not through platforms: none of it should show through the slab on the desk), then as more than half
      // of him behind the stage turns it on (through platforms).
      const ledges = [...screen.stage.colliders.oneWays].sort((a, b) => (b.maxX - b.minX) - (a.maxX - a.minX));
      let ledge = null;
      if (xray && ledges.length) {
        const l = ledges[0];
        const under = { x: (l.minX + l.maxX) / 2, y: l.y - volt.body.height * 0.75 };
        step(30, () => { volt.invulnTimer = 0; hold(volt, under.x, under.y); hold(boss, bx, by); });
        boss.group.visible = false;
        xray.setCover(false, false);
        const none = draw();
        xray.setCover(true, false);
        const notThrough = draw();
        xray.setCover(true, true);
        const through = draw();
        xray.setCover(false, false);
        ledge = { notThrough: differ(notThrough, none).count, through: differ(through, none).count, picture: picture(through) };
      }
      boss.group.visible = true;
      return {
        ledge: ledge && { notThrough: ledge.notThrough, through: ledge.through },
        covered: { shown: covered.shown, pixels: differ(covered.on, covered.off).count },
        open: { shown: openFrame.shown, pixels: differ(openFrame.forced, openFrame.off).count, drawn: differ(openFrame.on, openFrame.off).count },
        stageOnly: { pixels: differ(bareOn, bare).count },
        pictures: { covered: picture(covered.on), coveredOff: picture(covered.off), open: picture(openFrame.on), ...(ledge ? { ledgeThrough: ledge.picture } : {}) },
      };
    },
  };
}
