// Frame cost of scripted fights: draw calls, triangles, shader programs,
// geometries, textures, and sim and render CPU time per frame (median, p95),
// on each quality tier at desktop and phone size. Needs a server already up:
//
//   npx vite --host 127.0.0.1 --port 4311 --strictPort
//   node scripts/perf.mjs --a http://127.0.0.1:4311/bigfight/
//
// Options:
//   --a <url>              the build to measure
//   --b <url>              a second build, measured in passes interleaved with
//                          the first (A B B A ...) so machine load lands on both
//   --levels 1,4,9,13,16   campaign levels to fight, or launch
//   --configs <list>       any of desk-high, desk-mobile, phone-mobile,
//                          phone-high (default all four). desk is 1920x1080
//                          at 1x CPU; phone is 844x390 touch at 6x CPU throttle
//   --frames 900           frames per fight; the first --skip are not counted
//   --skip 240             (the countdown and the first approach)
//   --passes 1             repeats per build, interleaved with --b
//   --full 4,16            also fight these levels to the end (win, loss or
//                          --full-frames) and report the shader programs at the
//                          end of the countdown and at the end of the fight
//   --full-frames 7200
//   --json <file>          write every result as JSON as well
//
// The fight is stepped by hand through the ?trailer handles, so every run sees
// the same frames. In --full runs the fighter's damage is held at zero so the
// fight reaches the boss; nothing is written to the save.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i], process.argv[i + 1]);
const urls = [args.get('--a'), args.get('--b')].filter(Boolean);
if (urls.length === 0) {
  console.error('usage: node scripts/perf.mjs --a <url> [--b <url>] [--levels ..] [--configs ..] [--frames n] [--passes n] [--full ..] [--json file]');
  process.exit(2);
}
const levels = (args.get('--levels') ?? '1,4,9,13,16').split(',').filter(Boolean).map((value) => value === 'launch' ? value : Number(value));
const fullLevels = (args.get('--full') ?? '').split(',').filter(Boolean).map((value) => value === 'launch' ? value : Number(value));
const frames = Number(args.get('--frames') ?? 900);
const skip = Number(args.get('--skip') ?? 240);
const passes = Number(args.get('--passes') ?? 1);
const fullFrames = Number(args.get('--full-frames') ?? 7200);
const CONFIGS = {
  'desk-high': { viewport: { width: 1920, height: 1080 }, dpr: 1, touch: false, throttle: 1, tier: 'high' },
  'desk-mobile': { viewport: { width: 1920, height: 1080 }, dpr: 1, touch: false, throttle: 1, tier: 'mobile' },
  'phone-mobile': { viewport: { width: 844, height: 390 }, dpr: 2, touch: true, throttle: 6, tier: 'mobile' },
  'phone-high': { viewport: { width: 844, height: 390 }, dpr: 2, touch: true, throttle: 6, tier: 'high' },
};
const configs = (args.get('--configs') ?? Object.keys(CONFIGS).join(',')).split(',');
for (const name of configs) {
  if (!CONFIGS[name]) {
    console.error(`unknown config ${name}`);
    process.exit(2);
  }
}

const gpuArgs = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=gl'];
const browser = await chromium.launch({ args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', ...gpuArgs] });
const results = [];
let failed = false;

/** Starts a campaign fight on the page and leaves `window.__perf` to step it. */
async function startFight(levelId) {
  const { game, data, GameplayScreen } = window.__bf;
  game.stop();
  game.persist = () => {};
  const characters = data.CHARACTERS.map((character) => character.id);
  const weapons = data.WEAPONS.map((weapon) => weapon.id);
  const launch = levelId === 'launch';
  const characterId = launch ? 'volt' : characters[(levelId * 3) % characters.length];
  const weaponId = launch ? 'thunderHammer' : weapons[(levelId * 5) % weapons.length];
  const intent = {
    moveX: 0, moveY: 0, jumpPressed: false, jumpHeld: false, attackPressed: false,
    attackHeld: false, weaponPressed: false, weaponHeld: false, aimX: 0,
    pausePressed: false, anyPressed: false,
  };
  let ended = null;
  const { planLaunch } = launch ? await import('./src/match/practicePlans.ts') : {};
  const match = planLaunch ? planLaunch({ characterId, weaponId, seed: 0xb16f,
    access: { unlockedFighterIds: characters, ownedWeaponIds: weapons } }) : {
    mode: 'campaign', levelId, stocks: 3, crates: true, powerupIds: [], seed: 0xb16f,
    players: [{ slot: 0, characterId, weaponId, sidekickId: null, teamId: 1, nickname: '' }],
  };
  const screen = new GameplayScreen({
    characterId, match, intentSources: [{ state: intent }], localSlot: 0,
    onLevelEnd: (result) => { ended = result ?? true; }, onMatchEnd: (result) => { ended = result ?? true; },
  });
  game.screens.replace(screen);
  const info = game.renderer.renderer.info;
  info.autoReset = false;
  const perf = { screen, frame: 0, ended: () => ended };
  perf.drive = () => {
    const me = screen.players?.[0];
    const foes = (screen.mobs ?? []).filter((mob) => mob.alive);
    if (screen.practiceBag?.alive) foes.push(screen.practiceBag);
    if (screen.boss?.alive) foes.push(screen.boss);
    let dx = 0;
    let best = Infinity;
    for (const foe of foes) {
      const gap = foe.body.pos.x - (me?.body.pos.x ?? 0);
      if (Math.abs(gap) < best) { best = Math.abs(gap); dx = gap; }
    }
    const i = perf.frame;
    if (launch) {
      const frame = screen.matchState.fightFrames + 1;
      intent.moveX = Math.max(-1, Math.min(1, (dx - 1.14) * 2.2));
      intent.aimX = Math.sign(dx);
      const close = dx > 0 && dx < 1.95;
      intent.attackPressed = intent.attackHeld = close && frame % 4 === 1 && (frame < 580 || frame > 630);
      intent.weaponPressed = intent.weaponHeld = close && frame % 6 === 3 && (frame < 490 || frame > 600);
      return;
    }
    intent.moveX = Math.abs(dx) > 1.6 ? Math.sign(dx) : 0;
    intent.aimX = Math.sign(dx);
    intent.attackPressed = intent.attackHeld = i % 9 === 0;
    intent.weaponPressed = intent.weaponHeld = i % 37 === 5;
    intent.jumpPressed = intent.jumpHeld = i % 53 === 20;
  };
  // One frame as the game loop runs it, timed in its two halves.
  perf.step = () => {
    perf.drive();
    const t0 = performance.now();
    game.input.update();
    game.screens.update(1 / 60);
    const t1 = performance.now();
    info.reset();
    game.screens.render(1);
    game.renderer.render(1 / 60);
    const t2 = performance.now();
    perf.frame += 1;
    return [t1 - t0, t2 - t1, info.render.calls, info.render.triangles];
  };
  perf.programNames = () => (info.programs ?? []).map((program) => `#${program.id}`);
  // Which scene objects draw with a program, to name the ones compiled mid-fight.
  perf.programUsers = (ids) => {
    const three = game.renderer.renderer;
    const users = new Map();
    game.renderer.scene.traverse((object) => {
      const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
      for (const material of materials) {
        const id = three.properties.get(material).currentProgram?.id;
        if (!ids.includes(`#${id}`)) continue;
        let path = object.name || object.type;
        for (let node = object.parent; node && node !== game.renderer.scene && path.length < 60; node = node.parent) {
          if (node.name) path = `${node.name}/${path}`;
        }
        const label = `${material.type}${material.transparent ? ' transparent' : ''} on ${path}`;
        if (!users.has(id)) users.set(id, new Set());
        users.get(id).add(label);
      }
    });
    return [...users].map(([id, labels]) => `#${id}: ${[...labels].slice(0, 3).join(' | ')}`);
  };
  perf.counts = () => ({
    programs: info.programs?.length ?? 0,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
  });
  window.__perf = perf;
}

function quantile(values, p) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

async function openPage(context, url, config) {
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    failed = true;
    console.error(`pageerror (${url}): ${error.message}`);
  });
  await page.goto(`${url}?trailer`);
  await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  await page.evaluate((tier) => {
    const { game } = window.__bf;
    game.stop();
    game.save.settings.quality = tier;
    game.renderer.setQuality(tier);
  }, config.tier);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: config.throttle });
  return page;
}

/** One measured fight. Stepped in slices so no evaluate runs for long. */
async function measure(page, levelId) {
  await page.evaluate(startFight, levelId);
  const sim = [];
  const render = [];
  let calls = 0;
  let triangles = 0;
  let counted = 0;
  for (let done = 0; done < frames; done += 60) {
    const slice = await page.evaluate((count) => {
      const rows = [];
      for (let i = 0; i < count; i += 1) rows.push(window.__perf.step());
      return rows;
    }, Math.min(60, frames - done));
    for (let i = 0; i < slice.length; i += 1) {
      if (done + i < skip) continue;
      const [s, r, c, t] = slice[i];
      sim.push(s);
      render.push(r);
      calls += c;
      triangles += t;
      counted += 1;
    }
  }
  const counts = await page.evaluate(() => window.__perf.counts());
  return { sim, render, calls: calls / counted, triangles: triangles / counted, ...counts };
}

/** A fight played to its end; shader programs at the end of the countdown and at the end. */
async function fullFight(page, levelId) {
  await page.evaluate(startFight, levelId);
  // The game warms its shaders asynchronously while the countdown runs; give
  // that the moment it has in a real session before stepping on.
  await page.waitForTimeout(1500);
  const countdown = await page.evaluate(() => {
    const perf = window.__perf;
    while (perf.screen.matchState.frame < 168) perf.step();
    perf.countdownNames = new Set(perf.programNames());
    perf.users = new Map();
    return perf.counts().programs;
  });
  let state = null;
  for (let done = 0; done < fullFrames; done += 120) {
    state = await page.evaluate(() => {
      const perf = window.__perf;
      const me = perf.screen.players?.[0];
      for (let i = 0; i < 120 && !perf.ended(); i += 1) {
        if (me) me.damage = 0;
        perf.step();
      }
      const added = perf.programNames().filter((name) => !perf.countdownNames.has(name));
      // Name each new program while what draws with it is still in the scene.
      perf.users ??= new Map();
      for (const line of perf.programUsers(added.filter((id) => !perf.users.has(id)))) perf.users.set(line.split(':')[0], line);
      return {
        ended: !!perf.ended(), frame: perf.frame, boss: !!perf.screen.boss, programs: perf.counts().programs,
        added, users: [...perf.users.values()],
      };
    });
    if (state.ended) break;
  }
  return {
    countdownPrograms: countdown, endPrograms: state.programs, frames: state.frame, ended: state.ended,
    bossSeen: state.boss, added: state.added, users: state.users,
  };
}

try {
  for (const configName of configs) {
    const config = CONFIGS[configName];
    const context = await browser.newContext({
      viewport: config.viewport, deviceScaleFactor: config.dpr, hasTouch: config.touch, isMobile: config.touch,
    });
    const pages = [];
    for (const url of urls) pages.push(await openPage(context, url, config));
    const runs = new Map();
    for (let pass = 0; pass < passes; pass += 1) {
      for (const levelId of levels) {
        const order = pages.map((_, index) => index);
        if (pass % 2 === 1) order.reverse();
        for (const index of order) {
          const run = await measure(pages[index], levelId);
          const key = `${index}:${levelId}`;
          if (!runs.has(key)) runs.set(key, []);
          runs.get(key).push(run);
        }
      }
    }
    for (const [key, list] of runs) {
      const [indexText, levelText] = key.split(':');
      const index = Number(indexText);
      const levelId = levelText === 'launch' ? levelText : Number(levelText);
      const sim = list.flatMap((run) => run.sim);
      const render = list.flatMap((run) => run.render);
      const passMedians = list.map((run) => quantile(run.render, 0.5));
      const row = {
        build: index === 0 ? 'A' : 'B', config: configName, level: levelId,
        simP50: quantile(sim, 0.5), simP95: quantile(sim, 0.95),
        renderP50: quantile(render, 0.5), renderP95: quantile(render, 0.95),
        renderP50Spread: passes > 1 ? Math.max(...passMedians) - Math.min(...passMedians) : 0,
        calls: list.reduce((sum, run) => sum + run.calls, 0) / list.length,
        triangles: list.reduce((sum, run) => sum + run.triangles, 0) / list.length,
        programs: list.at(-1).programs, geometries: list.at(-1).geometries, textures: list.at(-1).textures,
        geometriesByPass: list.map((run) => run.geometries), texturesByPass: list.map((run) => run.textures),
        samples: render.length,
      };
      results.push(row);
    }
    for (const levelId of fullLevels) {
      for (let index = 0; index < pages.length; index += 1) {
        const full = await fullFight(pages[index], levelId);
        results.push({ build: index === 0 ? 'A' : 'B', config: configName, level: levelId, full });
      }
    }
    await context.close();
  }
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await browser.close();
}

const fmt = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : '-');
console.log('build config        level  sim p50  sim p95  rend p50  rend p95  spread  calls  tris    progs geoms tex');
for (const row of results) {
  if (row.full) continue;
  console.log([
    row.build.padEnd(5), row.config.padEnd(13), String(row.level).padStart(5),
    fmt(row.simP50).padStart(8), fmt(row.simP95).padStart(8), fmt(row.renderP50).padStart(9),
    fmt(row.renderP95).padStart(9), fmt(row.renderP50Spread).padStart(7), fmt(row.calls, 0).padStart(6),
    fmt(row.triangles, 0).padStart(7), String(row.programs).padStart(6), String(row.geometries).padStart(5),
    String(row.textures).padStart(4),
  ].join(' '));
}
for (const row of results) {
  if (!row.full) continue;
  const f = row.full;
  console.log(`${row.build} ${row.config} L${row.level} full fight: programs ${f.countdownPrograms} at countdown end, ${f.endPrograms} at the end (${f.frames} frames, ${f.ended ? 'ended' : 'cut off'}, boss ${f.bossSeen ? 'seen' : 'not seen'})`);
  if (f.added.length > 0) console.log(`  compiled during the fight: ${f.added.join(', ')}${f.users.length ? `; drawn by ${f.users.join('; ')}` : ' (no longer in the scene)'}`);
}
if (args.get('--json')) writeFileSync(args.get('--json'), JSON.stringify(results, null, 2));
process.exit(failed ? 1 : 0);
