// Screenshots of the running game for visual review: every menu and a scripted
// fight per level, at desktop and phone size. Needs a dev server already up:
//
//   npm run dev -- --port 4311
//   node scripts/shots.mjs --base http://127.0.0.1:4311/bigfight/ --out /tmp/shots
//
// Options:
//   --size desk|phone|both   viewport(s) to shoot (default both)
//   --only menus|fights      skip the other half
//   --levels 1,4,16          campaign levels to fight (default 1,4,9,13,16)
//   --burst 12               after the first hit of each fight, also save this
//                            many consecutive sim frames (hit feel, effects)
//
// The fight is stepped by hand through the ?trailer handles, so the pictures
// are the same on every run and a hidden window cannot stall them. Nothing is
// written to the save.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i], process.argv[i + 1]);
const base = args.get('--base');
const out = args.get('--out');
if (!base || !out) {
  console.error('usage: node scripts/shots.mjs --base <url> --out <dir> [--size ..] [--only ..] [--levels ..] [--burst n]');
  process.exit(2);
}
const only = args.get('--only') ?? '';
const burst = Number(args.get('--burst') ?? 0);
const levels = (args.get('--levels') ?? '1,4,9,13,16').split(',').map(Number);
const allSizes = {
  desk: { width: 1920, height: 1080, dpr: 1 },
  phone: { width: 844, height: 390, dpr: 2 },
};
const want = args.get('--size') ?? 'both';
const sizes = Object.entries(allSizes).filter(([name]) => want === 'both' || want === name);

mkdirSync(out, { recursive: true });
const gpuArgs = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=gl'];
const browser = await chromium.launch({
  args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', ...gpuArgs],
});
let failed = false;

for (const [name, size] of sizes) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.dpr,
    hasTouch: name === 'phone',
    isMobile: name === 'phone',
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    failed = true;
    console.error(`pageerror (${name}): ${error.message}`);
  });
  await page.goto(`${base}?trailer`);
  await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  const shot = async (label) => {
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${out}/${name}-${label}.png` });
    console.log(`shot ${name}-${label}`);
  };

  // Everything unlocked, in memory only.
  await page.evaluate(() => {
    const { game, data } = window.__bf;
    game.persist = () => {};
    game.save.levelsBeaten = data.LEVELS.length;
    game.save.gold = 4321;
    game.save.craftedWeapons = data.WEAPONS.map((weapon) => weapon.id);
    game.save.purchasedCharacters = ['shade', 'titan'];
  });

  if (only !== 'fights') {
    await shot('01-title');
    await page.evaluate(() => window.__bf.flow.goModeSelect(window.__bf.game));
    await shot('02-mode');
    await page.evaluate(() => window.__bf.flow.goLevelMap(window.__bf.game));
    await shot('03-map');
    await page.evaluate(() => window.__bf.flow.goCharacterSelect(window.__bf.game, 1));
    await shot('04-characters');
    await page.evaluate(() => window.__bf.flow.goWeaponSelect(window.__bf.game, 1, 'volt'));
    await shot('05-weapons');
    await page.evaluate(() => {
      const { game, flow, MarketScreen } = window.__bf;
      game.screens.replace(new MarketScreen(() => flow.goLevelMap(game)));
    });
    await shot('06-market');
  }

  if (only !== 'menus') {
    for (const levelId of levels) {
      await page.evaluate((levelId) => {
        const { game, data, GameplayScreen } = window.__bf;
        game.stop();
        const characters = data.CHARACTERS.map((character) => character.id);
        const weapons = data.WEAPONS.map((weapon) => weapon.id);
        const characterId = characters[(levelId * 3) % characters.length];
        const weaponId = weapons[(levelId * 5) % weapons.length];
        const intent = {
          moveX: 0, moveY: 0, jumpPressed: false, jumpHeld: false, attackPressed: false,
          attackHeld: false, weaponPressed: false, weaponHeld: false, aimX: 0,
          pausePressed: false, anyPressed: false,
        };
        const match = {
          mode: 'campaign', levelId, stocks: 3, crates: true, powerupIds: [], seed: 0xb16f,
          players: [{ slot: 0, characterId, weaponId, sidekickId: null, teamId: 1, nickname: '' }],
        };
        const screen = new GameplayScreen({
          characterId, match, intentSources: [{ state: intent }], localSlot: 0,
          onLevelEnd: () => {}, onMatchEnd: () => {},
        });
        game.screens.replace(screen);
        const shots = { screen, intent, hits: 0, frame: 0 };
        game.events.on('hit', () => { shots.hits += 1; });
        shots.step = () => {
          game.input.update();
          game.screens.update(1 / 60);
          game.screens.render(1);
          game.renderer.render(1 / 60);
          shots.frame += 1;
        };
        // Walk at the nearest foe, swing, hop and fire now and then.
        shots.drive = () => {
          const me = screen.players?.[0];
          const foes = (screen.mobs ?? []).filter((mob) => mob.alive);
          if (screen.boss?.alive) foes.push(screen.boss);
          let dx = 0;
          let best = Infinity;
          for (const foe of foes) {
            const gap = foe.body.pos.x - (me?.body.pos.x ?? 0);
            if (Math.abs(gap) < best) { best = Math.abs(gap); dx = gap; }
          }
          const i = shots.frame;
          intent.moveX = Math.abs(dx) > 1.6 ? Math.sign(dx) : 0;
          intent.aimX = Math.sign(dx);
          intent.attackPressed = intent.attackHeld = i % 9 === 0;
          intent.weaponPressed = intent.weaponHeld = i % 37 === 5;
          intent.jumpPressed = intent.jumpHeld = i % 53 === 20;
        };
        window.__shots = shots;
        for (let i = 0; i < 100; i += 1) shots.step();
      }, levelId);
      await shot(`10-L${levelId}-countdown`);

      let burstDone = burst === 0;
      for (let part = 0; part < 6; part += 1) {
        const hitAt = await page.evaluate((stopAtHit) => {
          const shots = window.__shots;
          const before = shots.hits;
          for (let i = 0; i < 110; i += 1) {
            shots.drive();
            shots.step();
            if (stopAtHit && shots.hits > before) return shots.frame;
          }
          return -1;
        }, !burstDone);
        if (hitAt >= 0) {
          for (let n = 0; n < burst; n += 1) {
            await page.screenshot({ path: `${out}/${name}-11-L${levelId}-hit${String(n).padStart(2, '0')}.png` });
            await page.evaluate(() => { window.__shots.drive(); window.__shots.step(); });
          }
          console.log(`burst ${name} L${levelId} from frame ${hitAt}`);
          burstDone = true;
        }
        await shot(`10-L${levelId}-fight${part}`);
      }
    }
  }
  await context.close();
}

await browser.close();
process.exit(failed ? 1 : 0);
