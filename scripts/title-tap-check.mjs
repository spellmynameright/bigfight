// One tap on the title opens the hub and nothing more: the tap must not also press the mode card that
// appears under the finger. Run against a dev server:
//   node scripts/title-tap-check.mjs --base http://localhost:5173/bigfight/
import { chromium } from 'playwright';

const at = process.argv.indexOf('--base');
if (at < 0 || !process.argv[at + 1]) throw new Error('Pass --base <the dev server address>');
const base = new URL(process.argv[at + 1]);
base.searchParams.set('trailer', '');

const browser = await chromium.launch({ args: ['--mute-audio', '--use-angle=metal', '--enable-gpu'] });
const rows = [];
const errors = [];
for (const [width, height] of [[844, 390], [667, 375]]) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(base.href, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__bf?.game?.screens?.top);
  // A save that has finished the lesson and opened every mode, so every hub card can be pressed.
  await page.evaluate(() => {
    const { game } = window.__bf;
    game.save.lessonDone = true;
    game.save.levelsBeaten = 16;
    game.persist();
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__bf?.game?.screens?.top?.constructor?.name === 'TitleScreen');
  await page.waitForTimeout(700);
  const play = await page.locator('.bf-title-play').boundingBox();
  const points = [
    ['the middle of Play', play.x + play.width / 2, play.y + play.height / 2],
    ['the middle of the screen', width / 2, height / 2],
    ['the right of the screen', width * 0.8, height * 0.5],
  ];
  for (const [where, x, y] of points) {
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__bf?.game?.screens?.top?.constructor?.name === 'TitleScreen');
    await page.waitForTimeout(700);
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(900);
    const top = await page.evaluate(() => window.__bf.game.screens.top.constructor.name);
    // The hub still takes a tap of its own afterwards.
    let next = null;
    if (top === 'ModeSelectScreen') {
      await page.locator('#ui button').filter({ hasText: /CAMPAIGN/i }).first().tap();
      await page.waitForTimeout(700);
      next = await page.evaluate(() => window.__bf.game.screens.top.constructor.name);
    }
    rows.push({ size: `${width}x${height}`, where, top, next, pass: top === 'ModeSelectScreen' && next !== null && next !== 'ModeSelectScreen' });
  }
  await context.close();
}
// Deliver each press and release in the same browser task, between fixed steps.
// The first packet must contain the press, the second must contain the release.
const desktop = await browser.newPage({ viewport: { width: 1180, height: 660 } });
desktop.on('pageerror', (error) => errors.push(String(error)));
await desktop.goto(base.href);
await desktop.waitForFunction(() => window.__bf?.game?.input);
const taps = await desktop.evaluate(() => {
  const game = window.__bf.game;
  game.stop();
  const input = game.input;
  const canvas = document.querySelector('#game');
  const send = (key, down) => canvas.dispatchEvent(typeof key === 'number'
    ? new MouseEvent(down ? 'mousedown' : 'mouseup', { button: key, clientX: 100, bubbles: true })
    : new KeyboardEvent(down ? 'keydown' : 'keyup', { code: key, bubbles: true, cancelable: true }));
  const results = [];
  for (const [action, keys] of Object.entries({
    attack: ['KeyJ', 'KeyZ', 0], weapon: ['KeyK', 'KeyX', 'KeyE', 'KeyQ', 2],
    jump: ['KeyW', 'Space', 'ArrowUp'], pause: ['KeyP', 'Escape'],
  })) {
    for (const key of keys) {
      input.setGameplayControlsActive(true);
      input.setAimAnchor(0);
      canvas.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, bubbles: true }));
      input.update();
      send(key, true);
      send(key, false);
      input.update();
      const pressed = input.state[action + 'Pressed'] && (action === 'pause' || input.state[action + 'Held']);
      const aim = ['jump', 'pause'].includes(action) || input.state.aimX === ([0, 2, 'KeyE', 'KeyQ'].includes(key) ? -1 : 0);
      input.update();
      const released = !input.state[action + 'Pressed'] && !input.state[action + 'Held'];
      send(key, true);
      window.dispatchEvent(new Event('blur'));
      input.update();
      const cleared = !input.state[action + 'Pressed'];
      send(key, false);
      results.push({ key, action, pressed, aim, released, cleared, pass: pressed && aim && released && cleared });
    }
  }
  return results;
});
rows.push(...taps);
await browser.close();
const pass = rows.every((row) => row.pass) && errors.length === 0;
console.log(JSON.stringify({ rows, errors }, null, 1));
console.log(pass ? 'PASS title taps and between-frame keyboard and mouse presses' : 'FAIL title tap');
process.exit(pass ? 0 : 1);
