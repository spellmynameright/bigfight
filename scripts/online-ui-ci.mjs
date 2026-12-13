// Full production online UI gate: two isolated browsers create/join, choose
// loadouts, launch one match, receive authoritative results, and rematch in
// the same persistent room.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const VITE_PORT = Number(process.env.BIGFIGHT_ONLINE_UI_PORT ?? 4178);
const BACKEND_PORT = Number(process.env.BIGFIGHT_ONLINE_SERVER_PORT ?? 4188);
const ARTIFACTS = process.env.BIGFIGHT_ONLINE_ARTIFACTS;
const ONLY = process.env.BIGFIGHT_ONLINE_CASE;
const ORIGIN = `http://127.0.0.1:${VITE_PORT}`;
const SOCKET = `ws://127.0.0.1:${BACKEND_PORT}/ws`;
const BASE = `${ORIGIN}/bigfight/`;
// Two simultaneous SwiftShader clients share the CI CPU. Keep both CSS
// viewports and real input paths, but use smaller backing buffers and the
// game's mobile graphics setting. Keep normal resolution for visual captures.
const softwareCI = process.platform === 'linux' && process.env.CI === 'true' && !ARTIFACTS;
const backend = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
  // Use production grace and countdown on CI so a cold page can reconnect.
  env: { ...process.env, PORT: String(BACKEND_PORT), RECONNECT_GRACE_MS: softwareCI ? '30000' : '4000', MATCH_COUNTDOWN_MS: softwareCI ? '3000' : '1000' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(VITE_PORT), '--strictPort'], {
  env: { ...process.env, VITE_MULTIPLAYER_URL: SOCKET, VITE_LOCAL_NET_TEST: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let backendOutput = '';
let viteOutput = '';
backend.stdout.on('data', (chunk) => { backendOutput += chunk.toString(); });
backend.stderr.on('data', (chunk) => { backendOutput += chunk.toString(); });
vite.stdout.on('data', (chunk) => { viteOutput += chunk.toString(); });
vite.stderr.on('data', (chunk) => { viteOutput += chunk.toString(); });

const browser = await chromium.launch({ args: [
  '--mute-audio', '--disable-background-networking',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []),
] });
let failed = false;
try {
  await waitForServers();
  if (ARTIFACTS) await mkdir(ARTIFACTS, { recursive: true });
  if (!ONLY || ONLY === 'versus') await versusPass();
  if (!ONLY || ONLY === 'coop' || ONLY === 'drop') await coopPass();
  if (!ONLY || ONLY === 'boss') await coopPass(true);
  if (!ONLY || ONLY === 'rollback') await rollbackPass();
  if (!ONLY || ONLY === 'version') await versionPass();
} catch (error) {
  failed = true;
  console.error('online-ui-ci error:', error);
  if (backendOutput) console.error(backendOutput);
  if (viteOutput) console.error(viteOutput);
} finally {
  await browser.close();
  backend.kill('SIGTERM');
  vite.kill('SIGTERM');
}

process.exit(failed ? 1 : 0);

async function versusPass() {
  const host = await makePlayer('HOST');
  await host.page.getByText('HOST GAME', { exact: true }).click();
  await host.page.getByText('PICK WEAPON ▶', { exact: true }).click();
  await host.page.getByText('LOCK IN ▶', { exact: true }).click();

  const guest = await makePlayer('GUEST');
  await guest.page.locator('.bf-online-room-row').first().click();
  // Role-scoped: the roster-bar heading can also read KAZE (the guest's
  // highlight auto-slides off the host's claimed fighter).
  await guest.page.getByRole('button', { name: 'KAZE', exact: true }).click();
  await guest.page.getByText('PICK WEAPON ▶', { exact: true }).click();
  await guest.page.getByText('PRACTICE SWORD', { exact: true }).click();
  await guest.page.getByText('LOCK IN ▶', { exact: true }).click();

  // The seat number and open label are separate elements in each player plate.
  for (const slot of [2, 3]) {
    const plate = host.page.locator(`.bf-online-player-plate.is-open[data-slot="${slot}"]`);
    await plate.getByText('P' + (slot + 1), { exact: true }).waitFor();
    await plate.getByText('OPEN', { exact: true }).waitFor();
  }
  for (const [slot, name, pick] of [[0, 'YOU', 'VOLT · RUSTY PISTOL'], [1, 'GUEST', 'KAZE · PRACTICE SWORD']]) {
    const plate = host.page.locator(`.bf-online-player-plate[data-slot="${slot}"]`);
    await plate.getByText(name, { exact: true }).waitFor();
    await plate.getByText(pick, { exact: true }).waitFor();
  }
  await picture(host.page, 'versus-lobby');
  await startFight(host, guest);
  await Promise.all([waitForTop(host.page, 'NetMatchScreen', 8_000), waitForTop(guest.page, 'NetMatchScreen', 8_000)]);

  // The gameplay result rules are tested deterministically elsewhere. This
  // forces their already-computed callback so this gate can focus on the UI,
  // server authority, and persistent-room lifecycle without a 3-stock bot run.
  await forceResult(guest.page);
  await forceResult(host.page);
  await Promise.all([waitForTop(host.page, 'OnlineResultsScreen'), waitForTop(guest.page, 'OnlineResultsScreen')]);
  assert((await host.page.locator('body').innerText()).includes('BACK TO SAME ROOM'), 'host results missing rematch');
  assert((await guest.page.locator('body').innerText()).includes('BACK TO SAME ROOM'), 'guest results missing rematch');

  await pressMoving(buttonText(host.page, 'BACK TO SAME ROOM'));
  await Promise.all([waitForTop(host.page, 'OnlineLobbyScreen'), waitForTop(guest.page, 'OnlineLobbyScreen')]);
  const rematchText = await guest.page.locator('body').innerText();
  assert(rematchText.includes('BATTLE LOBBY'), 'guest did not follow host to same room');
  assert(rematchText.includes('HOST'), 'same-room players were not preserved');

  await host.context.close();
  await guest.context.close();
  console.log('PASS  online UI create > join > loadout > match > results > same-room rematch');
}

async function waitForTop(page, name, timeout = 5_000) {
  await page.waitForFunction(
    (screenName) => window.bigfight?.screens.top?.constructor?.name === screenName,
    name,
    { timeout },
  );
}

async function forceResult(page) {
  await page.evaluate(() => {
    const net = window.bigfight?.screens.top;
    const inner = net?.inner;
    if (!inner) throw new Error('NetMatchScreen inner gameplay screen is missing');
    inner.finishVersusMatch();
  });
}

async function waitForServers() {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (backendOutput.includes(`listening on :${BACKEND_PORT}`)) {
      try {
        const response = await fetch(`http://127.0.0.1:${VITE_PORT}/bigfight/`);
        if (response.ok) return;
      } catch {
        // Still starting.
      }
    }
    if (backend.exitCode !== null) throw new Error(`Backend exited: ${backendOutput}`);
    if (vite.exitCode !== null) throw new Error(`Vite exited: ${viteOutput}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw new Error(`Servers did not start. backend=${backendOutput} vite=${viteOutput}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function makePage({ touch = false, viewport = { width: 667, height: 375 }, oldServer = false } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: 'block',
    deviceScaleFactor: softwareCI ? 0.25 : 1 });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === ORIGIN ? route.continue() : route.abort();
  });
  const wire = { sent: [], received: [], socket: null };
  await context.routeWebSocket('**/*', (route) => {
    if (route.url() !== SOCKET) {
      route.close();
      return;
    }
    wire.socket = route;
    if (oldServer) {
      route.onMessage((data) => {
        if (typeof data !== 'string' || JSON.parse(data).t !== 'hello') return;
        route.send(JSON.stringify({ t: 'protocolMismatch', expected: 4 }));
        route.close({ code: 4000, reason: 'protocol mismatch' });
      });
      return;
    }
    const server = route.connectToServer();
    route.onMessage((data) => {
      if (typeof data === 'string') wire.sent.push(JSON.parse(data));
      server.send(data);
    });
    server.onMessage((data) => {
      if (typeof data === 'string') wire.received.push(JSON.parse(data));
      route.send(data);
    });
  });
  const page = await context.newPage();
  if (softwareCI) await page.addInitScript(() => {
    // Submit a sample of frames to SwiftShader, including each new screen.
    // Keep the game loop, scene updates, rollback and both input streams live.
    function onBoot() {
      const game = window.bigfight;
      if (!game) return requestAnimationFrame(onBoot);
      const render = game.renderer.render.bind(game.renderer);
      let previous, count = 0;
      game.renderer.render = (dt) => {
        const top = game.screens.top;
        const scene = top?.inner ?? top;
        if (scene !== previous || ++count >= 30) {
          previous = scene;
          count = 0;
          render(dt);
        }
      };
    }
    requestAnimationFrame(onBoot);
  });
  if (touch) {
    const device = await context.newCDPSession(page);
    await device.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
  page.setDefaultTimeout(softwareCI ? 30_000 : 8_000);
  page.on('pageerror', (error) => { failed = true; console.error(error); });
  return { context, page, wire };
}

async function makePlayer(nickname, options = {}) {
  const player = await makePage(options);
  const { page } = player;
  await page.addInitScript((name) => {
    localStorage.setItem('bigfight_online_nickname', name);
  }, nickname);
  if (options.save || softwareCI) await page.addInitScript((seed) => {
    if (!localStorage.getItem('bigfight_save_v1')) {
      localStorage.setItem('bigfight_save_v1', JSON.stringify({ version: 2, ...seed }));
    }
  }, softwareCI ? { ...options.save, settings: { quality: 'mobile' } } : options.save);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await openOnline(page);
  await page.locator('input[aria-label="Your nickname"]').fill(nickname);
  return player;
}

async function openOnline(page) {
  // Cold Vite module transforms and first WebGL shader compilation can
  // outlast the normal interaction budget on a software renderer.
  await page.locator('.bf-title-screen').click({ timeout: 30_000 });
  const skip = page.getByText('SKIP', { exact: true });
  const online = page.getByText('ONLINE', { exact: true });
  if (await skip.or(online).first().textContent() === 'SKIP') await skip.click();
  await online.click();
}

async function versionPass() {
  const { page, context } = await makePage({ oldServer: true });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await openOnline(page);
  await page.getByText('This game updated. Refresh before joining an online fight.', { exact: true }).waitFor();
  await context.close();
  console.log('PASS  new page shows the update message when an old server refuses it');
}

async function coopPass(boss = false) {
  const host = await makePlayer('HOST', {
    viewport: { width: 1920, height: 1080 },
    save: {
      gold: 17, levelsBeaten: boss ? 3 : 1, mastery: { volt: 660 }, skins: { volt: 'volt_pink' }, lessonDone: true,
      claimed: [2, 3, 4, 5, 6].map((level) => `mastery:volt:${level}`),
    },
  });
  const guest = await makePlayer('GUEST', {
    viewport: { width: 844, height: 390 }, touch: true,
    save: {
      gold: 34, levelsBeaten: boss ? 3 : 0, mastery: { kaze: 150 }, skins: { kaze: 'kaze_lime' }, lessonDone: true,
      claimed: ['mastery:kaze:2', 'mastery:kaze:3'],
    },
  });
  const players = [['host', host], ['guest', guest]];
  await host.page.getByText('HOST PRIVATE', { exact: true }).click();
  await lockIn(host.page);
  const tag = host.page.locator('.bf-online-room-tag');
  const code = (await tag.innerText()).match(/CODE ([A-Z]{4})/)?.[1];
  assert(code, 'private room must show its code');
  await guest.page.getByRole('textbox', { name: 'Private room code' }).fill(code);
  await guest.page.getByText('JOIN PRIVATE', { exact: true }).click();
  await lockIn(guest.page, 'KAZE');

  await roomSetting(host.page, 'MODE').selectOption('coop');
  await roomSetting(host.page, 'STOCKS').selectOption('1');
  if (boss) {
    await roomSetting(host.page, 'LEVEL').selectOption('4');
    await startFight(host, guest);
    await Promise.all(players.map(([, player]) => rigFight(player.page, 'win')));
    await Promise.all(players.map(async ([name, player], i) => {
      const { page } = player;
      await page.locator('.bf-encore[data-boss="skeletonKing"]').waitFor({ timeout: softwareCI ? 90_000 : 40_000 });
      const cast = await page.evaluate(() => window.bigfight.screens.top.cast);
      assert(cast.characterId === ['volt', 'kaze'][i] && cast.skin === ['volt_pink', 'kaze_lime'][i],
        name + ' saw the wrong fighter or skin after the boss');
      const balance = await saveBalance(page);
      assert(balance.levels === 4 && balance.receipts.length === 1, name + ' did not bank the victory first');
      await picture(page, 'story-' + name);
      if (i === 0) {
        await buttonText(page, 'SKIP').click();
        const reveal = page.locator('.bf-boss-clear[data-reward="level"]');
        await reveal.waitFor();
        await reveal.getByText('Level 5 unlocked!', { exact: true }).waitFor();
        assert(!await page.locator('.bf-map-screen').count(), 'Co-op left the room for the solo map');
      } else await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.bf-coop-results').waitFor();
      assert(!await page.locator('.bf-encore').count(), name + ' repeated the story');
      assert(JSON.stringify(await saveBalance(page)) === JSON.stringify(balance), name + ' was paid twice');
    }));
    await sameRoom(host, guest, code);
    await host.context.close();
    await guest.context.close();
    console.log('PASS  boss win showed each local fighter and skin, banked once and returned both players after skip and reload');
    return;
  }
  if (ONLY === 'drop') {
    await roomSetting(host.page, 'LEVEL').selectOption('2');
    await checkDrop(host, guest, code, await saveBalance(guest.page));
    return;
  }

  // Keep the cavern platform map pending on the host until the launch packet.
  // This exercises the time between that packet and the shared frame zero.
  let releaseMap;
  const mapPending = new Promise((resolve) => { releaseMap = resolve; });
  let intercepted = false;
  await host.context.route('**/backgrounds/cavern/top.webp', async (route) => {
    intercepted = true;
    await mapPending;
    await route.continue();
  });
  await roomSetting(host.page, 'LEVEL').selectOption('2');
  await startFight(host, guest, async () => {
    try {
      await waitForTop(host.page, 'NetMatchScreen');
      assert(intercepted, 'test must delay a real platform image');
      assert(await host.page.evaluate(() => !window.bigfight.screens.top.inner), 'host built the stage before its map or deadline');
    } finally {
      releaseMap();
    }
  });
  for (const [name, player] of players) {
    const opening = await player.page.evaluate(() => {
      const { inner } = window.bigfight.screens.top;
      return {
        frame: inner.matchState.frame,
        paint: Boolean(inner.stage.group.getObjectByName('stage-paint')),
        glow: inner.players.map((fighter) => fighter.def.palette.glow),
      };
    });
    assert(opening.frame < 168 && opening.paint, `${name}: painted ground was missing at the opening (${JSON.stringify(opening)})`);
    assert(String(opening.glow) === String([0xf42ab7, 0xaef50a]), `${name}: both chosen palettes must reach both fighters`);
    await player.page.waitForFunction(() => window.bigfight.screens.top.inner.matchState.frame >= 20);
    await picture(player.page, `opening-looks-${name}`);
    const render = await player.page.evaluate(() => {
      const { tier, renderer: { info, domElement } } = window.bigfight.renderer;
      // The high-tier counter is reset by its final full-screen pass.
      return { tier, width: domElement.width, height: domElement.height,
        ...(tier === 'mobile' ? { calls: info.render.calls, triangles: info.render.triangles } : {}) };
    });
    console.log(`  ${name} opening frame render: ${JSON.stringify(render)}`);
  }
  const hostLaunch = host.wire.received.find((m) => m.t === 'matchStart')?.match;
  const guestLaunch = guest.wire.received.find((m) => m.t === 'matchStart')?.match;
  assert(hostLaunch && guestLaunch && hostLaunch.startAt === guestLaunch.startAt, 'players need one countdown epoch');
  console.log('PASS  both players opened on painted ground with both chosen colours');

  if (ARTIFACTS) {
    await Promise.all(players.map(async ([name, player]) => {
      await player.page.waitForFunction(() => window.bigfight.screens.top.inner.matchState.frame >= 110);
      await picture(player.page, `looks-${name}`);
    }));
  }
  await checkHelp(host, guest);

  // Ring out the first wave, then both players. The real sim creates the
  // drops and takes the loss at zero stocks; the client never calls results.
  // The first slime wave has spawned by frame 460, including its telegraphs.
  const eliminateAt = Math.max(460, ...await Promise.all(players.map(([, player]) =>
    player.page.evaluate(() => window.bigfight.screens.top.inner.matchState.frame + 120))));
  await Promise.all(players.map(([, player]) => rigFight(player.page, 'lose', eliminateAt)));
  const lossFrames = await Promise.all(players.map(([, player]) => waitForEnding(player.page, false)));
  await checkCoopResults(players, 'TRY AGAIN!', 'Goo Trouble', code, [{ gold: 17, parts: {} }, { gold: 34, parts: {} }]);
  await Promise.all(players.map(([, player]) =>
    player.page.getByText('You keep your loot.', { exact: true }).waitFor()));
  for (const [name, player] of players) await picture(player.page, `loss-${name}`);
  const loss = latestCompletion(host.wire);
  assert(lossFrames.every((frame) => frame === loss.result.frames), 'both sims must see the loss on the same frame');
  const lost = await Promise.all(players.map(([, player]) => saveBalance(player.page)));
  assert(lost[0].levels === 1 && lost[1].levels === 0, 'a loss does not change either map');
  console.log(`PASS  both players lost at frame ${loss.result.frames}, kept ${loss.result.gold} gold and ${JSON.stringify(loss.result.parts)} each`);

  // Reload the guest in results. A new page receives the server's settled
  // result and shows it again without reapplying any part of the save.
  const guestId = guest.wire.received.findLast(m => m.t === 'welcome')?.playerId;
  const beforeReload = guest.wire.received.length;
  const reloadingAt = Date.now();
  await guest.page.reload({ waitUntil: 'domcontentloaded' });
  const title = guest.page.locator('.bf-title-screen');
  const restored = guest.page.getByRole('heading', { name: 'TRY AGAIN!' });
  await restored.or(title).first().waitFor();
  assert(!await title.isVisible(), 'a results reload must reconnect before the title and hub load');
  const received = guest.wire.received.slice(beforeReload);
  assert(guestId && received.some(m => m.t === 'welcome' && m.playerId === guestId),
    'the reloaded guest must resume the same player slot');
  assert(received.some(m => m.t === 'room' && m.room.code === code &&
    m.room.completedCoop?.match.matchId === loss.match.matchId), 'guest must receive the same settled match again');
  console.log(`  guest resumed the settled match in ${Date.now() - reloadingAt}ms`);
  assert(JSON.stringify(await saveBalance(guest.page)) === JSON.stringify(lost[1]), 'opening results after reconnect paid loot twice');
  await sameRoom(host, guest, code);
  console.log('PASS  reloaded results bank once and both players rejoin the same private room');

  await startFight(host, guest);
  await Promise.all(players.map(([, player]) => rigFight(player.page, 'win')));
  const winFrames = await Promise.all(players.map(([, player]) => waitForEnding(player.page, true)));
  await checkCoopResults(players, 'LEVEL BEATEN!', 'Goo Trouble', code, lost);
  const won = await Promise.all(players.map(([, player]) => saveBalance(player.page)));
  assert(won[0].levels === 2 && won[1].levels === 0, 'only the player with this level open should clear it on their map');
  await host.page.getByText('This win counts on your map.', { exact: true }).waitFor();
  await guest.page.getByText('Beat the earlier levels to open this one on your map.', { exact: true }).waitFor();
  for (const [name, player] of players) await picture(player.page, `win-${name}`);
  const win = latestCompletion(host.wire);
  assert(winFrames.every((frame) => frame === win.result.frames), 'both sims must see the win on the same frame');
  console.log(`PASS  rematch cleared at frame ${win.result.frames}, paid ${win.result.gold} gold and ${JSON.stringify(win.result.parts)} each and kept each map correct`);

  await sameRoom(host, guest, code);
  await checkDrop(host, guest, code, won[1]);
}

async function checkDrop(host, guest, code, before) {
  // A host drop past the grace period preserves the last shared loot and the
  // room, with the remaining player now able to take everyone back.
  await startFight(host, guest);
  await Promise.all([host, guest].map(({ page }) => rigFight(page, 'drop')));
  await Promise.all([host, guest].map(({ page }) => page.waitForFunction(() =>
    window.bigfight?.screens.top?.inner?.matchState.frame > 390, null, { timeout: softwareCI ? 45_000 : 14_000 })));
  await host.context.close();
  await guest.page.getByText('HOST is reconnecting…', { exact: true }).waitFor();
  await guest.page.getByRole('heading', { name: 'FIGHT STOPPED' }).waitFor({ timeout: softwareCI ? 40_000 : 8_000 });
  const stopped = await saveBalance(guest.page);
  assert(stopped.gold > before.gold && stopped.parts.slimeGoo > (before.parts.slimeGoo ?? 0), 'a stopped fight lost confirmed drops');
  await picture(guest.page, 'drop-guest');
  await pressMoving(buttonText(guest.page, 'BACK TO SAME ROOM'));
  await guest.page.locator('.bf-online-room-tag').filter({ hasText: code }).waitFor();
  await guest.context.close();
  console.log('PASS  co-op host disconnect shows grace, banks the remaining player’s loot and hands them the same room');
}

async function lockIn(page, fighter) {
  if (fighter) await page.getByRole('button', { name: fighter, exact: true }).click();
  await buttonText(page, 'PICK WEAPON ▶').click();
  await buttonText(page, 'LOCK IN ▶').click();
}

async function startFight(host, guest, beforeOpening) {
  // Locking in sets ready on the server. The waiting screen can render
  // once before the acknowledgement arrives, so never toggle that first frame.
  await Promise.all([host, guest].map(({ page }) => buttonText(page, 'READY!').waitFor()));
  await buttonText(host.page, 'START MATCH').click();
  if (beforeOpening) await beforeOpening();
  try {
    await Promise.all([host, guest].map(({ page }) =>
      page.waitForFunction(() => Boolean(window.bigfight?.screens.top?.inner), null, { polling: 50 })));
  } catch (error) {
    const rooms = [host, guest].map(({ wire }) => wire.received.findLast((m) => m.t === 'room')?.room);
    console.error('Last room states before launch:', rooms.map((room) => ({
      phase: room?.phase, players: room?.players.map(({ nickname, ready, connected }) => ({ nickname, ready, connected })),
    })));
    throw error;
  }
}

async function checkHelp(host, guest) {
  await host.page.keyboard.press('Shift+Slash');
  await assertLiveHelp(host.page, guest.page);
  await picture(host.page, 'help-host');
  await host.page.keyboard.press('Escape');
  await host.page.getByRole('heading', { name: 'HOW TO PLAY' }).waitFor({ state: 'hidden' });
  assert(!await host.page.getByRole('heading', { name: 'PAUSED' }).isVisible(), 'Esc closed help and paused the fight');
  await host.page.keyboard.press('Shift+Slash');
  await host.page.getByRole('heading', { name: 'HOW TO PLAY' }).waitFor();
  await host.page.keyboard.press('Shift+Slash');
  await host.page.getByRole('heading', { name: 'HOW TO PLAY' }).waitFor({ state: 'hidden' });

  const touchPause = guest.page.locator('[data-touch-block="pause"]');
  await touchPause.waitFor();
  const pauseBox = await touchPause.boundingBox();
  assert(pauseBox, 'the touch pause button has a hit area');
  const touch = await guest.context.newCDPSession(guest.page);
  const point = { x: pauseBox.x + pauseBox.width / 2, y: pauseBox.y + pauseBox.height / 2 };
  const howTo = buttonText(guest.page, 'HOW TO PLAY');
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  try { await howTo.waitFor(); }
  finally { await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
  await howTo.click();
  await assertLiveHelp(guest.page, host.page);
  await picture(guest.page, 'help-guest');
  await guest.page.getByRole('button', { name: 'Back', exact: true }).click();
  await guest.page.getByRole('heading', { name: 'HOW TO PLAY' }).waitFor({ state: 'hidden' });
  await touchPause.waitFor();
  console.log('PASS  keyboard and touch help keep both sims running and each back action closes once');
}

async function assertLiveHelp(page, peer) {
  await page.getByRole('heading', { name: 'HOW TO PLAY' }).waitFor();
  await page.getByText('The fight keeps going while you read.', { exact: true }).waitFor();
  await Promise.all([page, peer].map(async (p) => {
    const frame = await p.evaluate(() => window.bigfight.screens.top.inner.matchState.frame);
    await p.waitForFunction((from) => window.bigfight?.screens.top?.inner?.matchState.frame > from + 8, frame);
  }));
}

async function rigFight(page, scenario, eliminateAt = 0) {
  await page.evaluate(({ scenario, eliminateAt }) => {
    const screen = window.bigfight.screens.top.inner;
    const blastStep = screen.checkMobBlast.bind(screen);
    const update = screen.update.bind(screen);
    screen.checkMobBlast = (game, mob) => {
      if (mob.alive && (scenario === 'win' || screen.matchState.wavesCleared === 0)) {
        mob.body.pos.y = screen.stage.def.blast.bottom - 100;
      }
      blastStep(game, mob);
    };
    screen.update = (game, dt) => {
      if (scenario === 'win' && screen.boss?.alive && screen.boss.damage < screen.boss.defeatThreshold) {
        screen.boss.body.pos.y = screen.stage.def.blast.bottom - 10;
      }
      if (scenario === 'lose' && screen.matchState.frame === eliminateAt) {
        for (const fighter of screen.players) fighter.body.pos.y = screen.stage.def.blast.bottom - 100;
      }
      update(game, dt);
    };
  }, { scenario, eliminateAt });
}

async function waitForEnding(page, won) {
  const frame = await page.waitForFunction((won) => {
    const inner = window.bigfight?.screens.top?.inner;
    return inner?.levelEnding && inner.levelWon === won && (won || inner.players.every((fighter) => fighter.stocks === 0))
      && inner.matchState.fightFrames;
  }, won, { timeout: softwareCI ? 60_000 : won ? 18_000 : 9_000 });
  return frame.jsonValue();
}

async function checkCoopResults(players, title, level, code, before) {
  await Promise.all(players.map(async ([name, player], index) => {
    await player.page.getByRole('heading', { name: title, exact: true }).waitFor();
    await player.page.getByText(level, { exact: true }).waitFor();
    const completion = latestCompletion(player.wire);
    assert(completion && completion.result.kind === 'coop', `${name}: a solo restart cannot stand in for the room’s result`);
    assert(player.wire.received.find((m) => m.t === 'room' && m.room.code === code), `${name}: the room code changed`);
    const save = await saveBalance(player.page);
    assert(save.gold === before[index].gold + completion.result.gold && completion.result.gold > 0,
      `${name}: gold should be banked once (save ${JSON.stringify(save)}, result ${JSON.stringify(completion.result)})`);
    assert(completion.result.parts.slimeGoo > 0, `${name}: fight should earn material drops`);
    for (const [id, count] of Object.entries(save.parts)) {
      assert(count === (before[index].parts[id] ?? 0) + (completion.result.parts[id] ?? 0),
        `${name}: ${id} should be banked once`);
    }
    assert(save.receipts.filter((id) => id === completion.match.matchId).length === 1, `${name}: expected one save receipt`);
  }));
  const [a, b] = players.map(([, player]) => latestCompletion(player.wire));
  assert(JSON.stringify(a) === JSON.stringify(b), 'the host and guest must receive the same result');
}

async function sameRoom(host, guest, code) {
  await pressMoving(buttonText(host.page, 'BACK TO SAME ROOM'));
  for (const [{ page }, names] of [[host, ['YOU', 'GUEST']], [guest, ['HOST', 'YOU']]]) {
    await page.locator('.bf-online-room-tag').filter({ hasText: code }).waitFor();
    for (const [slot, name] of names.entries()) {
      await page.locator(`.bf-online-player-plate[data-slot="${slot}"]`).getByText(name, { exact: true }).waitFor();
    }
  }
  // Returning from results clears both ready flags, unlike the initial lock-in.
  for (const { page } of [guest, host]) await buttonText(page, 'READY?').click();
}

function latestCompletion(wire) {
  return wire.received.findLast((m) => m.t === 'room' && m.room.completedCoop)?.room.completedCoop;
}

async function saveBalance(page) {
  return page.evaluate(() => {
    const { gold, materials, levelsBeaten, coopReceipts } = JSON.parse(localStorage.getItem('bigfight_save_v1'));
    return { gold, parts: materials ?? {}, levels: levelsBeaten, receipts: (coopReceipts ?? []).map((entry) => entry.matchId) };
  });
}

function buttonText(page, name) {
  return page.getByRole('button', { name, exact: true });
}

/**
 * Presses a button that never holds still (the big green button breathes):
 * a real click at its middle once it shows, without waiting for it to stop.
 */
async function pressMoving(button) {
  await button.waitFor();
  await button.click({ force: true });
}

function roomSetting(page, name) {
  return page.locator('.bf-online-setting').filter({ has: page.getByText(name, { exact: true }) }).locator('select');
}

async function picture(page, name) {
  if (ARTIFACTS) await page.screenshot({ path: join(ARTIFACTS, name + '.png'), animations: 'disabled' });
}

async function rollbackPass() {
  const { page, context } = await makePage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.bigfight?.screens?.top);
  const state = await page.evaluate(async () => {
    const { NetMatchScreen } = await import('/bigfight/src/screens/NetMatchScreen.ts');
    const { preloadStage } = await import('/bigfight/src/stages/plates.ts');
    const game = window.bigfight;
    game.stop();
    // This test steps without render time between rounds. Let the renderer
    // finish warming each scene before replacing and disposing of it.
    const warmUp = game.renderer.warmUp.bind(game.renderer);
    let warmed;
    game.renderer.warmUp = (...args) => (warmed = warmUp(...args));
    await preloadStage('rooftop');
    let receive;
    const transport = {
      localSlot: 0, peerSlots: [1],
      send() {}, broadcast() {}, close() {}, onPeerChange() {},
      onMessage(fn) { receive = fn; },
      stats: () => ({ connected: true, path: 'local', rttMs: 0, jitterMs: 0 }),
    };
    const tuning = { inputDelayFrames: 3, rollbackWindowFrames: 15 };
    const players = ['volt', 'kaze'].map((characterId, slot) => ({
      slot, characterId, teamId: 1, nickname: characterId, weaponId: 'rustyPistol', sidekickId: null,
    }));
    const callbacks = [];
    let now = 0;
    const options = {
      match: { players, mode: 'coop', levelId: 1, stocks: 1, seed: 5, crates: false, powerupIds: [] },
      localSlot: 0, transport, startEpochMs: 0, tuning, nowMs: () => now,
      onMatchEnd: () => callbacks.push('versus'),
      onLevelEnd: (result) => callbacks.push(result),
    };
    const wrapper = new NetMatchScreen(options);
    game.screens.replace(wrapper);
    await warmed;
    const sim = wrapper.inner;
    const session = wrapper.session;
    const update = sim.update.bind(sim);
    const placeAtEdge = 190;
    sim.update = (g, dt) => {
      // A repeat-last prediction rings both out. The late input avoids it.
      if (sim.matchState.frame === placeAtEdge && !session.sources[1].state.moveX) {
        for (const player of sim.players) player.body.pos.y = sim.stage.def.blast.bottom - 100;
      }
      update(g, dt);
    };

    const send = (frame, move = 0) => {
      const packet = new Uint8Array(10);
      packet.set([1, 1], 0);
      new DataView(packet.buffer).setUint32(2, frame, true);
      packet.set([1, 0, move, 0], 6);
      receive(1, 'game', packet);
    };
    for (let frame = 0; frame < placeAtEdge; frame++) {
      send(frame);
      session.pump();
    }
    session.pump();
    const predicted = sim.levelEnding && !sim.levelWon && Boolean(sim.lostResult)
      && sim.players.every((player) => player.stocks === 0);
    send(placeAtEdge, 127);
    session.flush();
    const restored = !sim.levelEnding && sim.lostResult === null && sim.players.every((player) => player.stocks === 1);
    for (let frame = placeAtEdge + 1; frame < placeAtEdge + 145; frame++) {
      send(frame);
      now = (frame + 1.1) * 1000 / 60;
      wrapper.pacer.onRender();
      game.screens.update(1 / 60);
    }
    const sameFight = game.screens.top === wrapper;
    const late = new NetMatchScreen({
      ...options, match: { ...options.match, levelId: 2 },
      startEpochMs: 10_000, nowMs: () => 9_900,
    });
    game.screens.replace(late);
    const stage = late.inner?.stage?.group;
    const usedBuiltStage = stage && !stage.getObjectByName('stage-paint');
    await preloadStage('cavern');
    await warmed;
    const keptBuiltStage = late.inner?.stage?.group === stage && !stage?.getObjectByName('stage-paint');
    game.screens.pop();
    return { predicted, restored, rollbacks: session.stats.rollbacks, callbacks, sameFight, usedBuiltStage, keptBuiltStage };
  });
  await context.close();
  assert(state.predicted && state.restored && state.rollbacks > 0 && state.callbacks.length === 0 && state.sameFight,
    `rolled-back co-op loss must never reach results or restart: ${JSON.stringify(state)}`);
  console.log(`PASS  predicted co-op loss was rolled back from real input; no results or solo restart (${state.rollbacks} rollback)`);
  assert(state.usedBuiltStage && state.keptBuiltStage, 'art past the deadline must leave the built stage in place for the fight');
  console.log('PASS  art past the build deadline leaves the built platforms for the fight');
}
