// Pictures, layout checks and short films of every menu screen, at the six
// sizes the menus are designed for. Needs a dev server already up:
//
//   npm run dev -- --port 4328 --strictPort
//   node scripts/menu-shots.mjs --base http://127.0.0.1:4328/bigfight/ --out /tmp/menus
//
// Options:
//   --sizes 1920x1080,1280x720,1180x820,1180x660,844x390,667x375
//                                                 viewports (phones and the 1180 wide tablets get touch)
//   --states fresh,mid,all                        save states to show
//   --screens title,hub,map,mapcard,fighter,weapon,market,sidekicks,results,lose,settings,backup,online,onlinefighter,onlineweapon,onlinewait,onlineresults
//                                                 (the online screens run on a stand-in session: nothing is sent anywhere)
//   --before                                      drive the screens as they were before the rebuild
//   --check                                       measure layout and keyboard on every screen; exit 1 on a fault
//   --touch                                       every size is a touch screen at twice its pixels, as a tablet is
//   --film desk|phone                             record a walk through every screen to <out>/film-<desk|phone>.mp4
//   --walk journey                                with --film: walk the map with the arrows, shop and craft in the
//                                                 Market, then lose a real fight (<out>/film-<desk|phone>-journey.mp4)
//   --walk pages                                  with --film: the hub, a set-up page changing its picks, a trophy
//                                                 prize claimed and a look changed (<out>/film-<desk|phone>-pages.mp4)
//   --walk front                                  with --film: the title's arrival, the hub's fighter poked into a dance,
//                                                 a level picked, a fighter and weapon chosen, a fight won and its
//                                                 results show (<out>/film-<desk|phone>-front.mp4)
//   --walk win|loss                               with --film: a real level 3 fight ended by the game's own ending (a
//                                                 first clear with two fighter levels and an unlock, or a loss), then the
//                                                 whole results show; <out>/film-<desk|phone>-<walk>-marks.json holds
//                                                 when the fight's end began and when results opened
//   --walk show [--case first,plain,big,loss]     with --film: the level-clear show stepped one frame at a time at 60 fps, at
//                                                 every --sizes, from the fight's end to the buttons: a first clear of level 1
//                                                 (a fighter level, every star, a new best, four trophies), a win with
//                                                 nothing new, a first clear with three fighter levels and an unlock, a loss
//                                                 (<out>/film-<size>-show-<case>.mp4 and -marks.json)
//   --walk chest|board|level|look|break|howto     with --film: one prize's moment (a chest opened, the board's look,
//                                                 a level gained, a look lit up), a break arriving, or How To Play's
//                                                 three tabs (<out>/film-<desk|phone>-<walk>.mp4)
//   --flows [--flow quick,...]                     press through the hub locks, the save backup, the results, the map,
//                                                 the market, real offline fights and the progress pages; exit 1 on a fault
//   --skins [--fighter volt]                      capture every earned look in fights on Peak and Cavern
//
// Every page is opened in its own fresh browser profile and writes its own
// save, so the stored save of a real player is never read or touched.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const args = new Map();
const flags = new Set();
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i];
  const next = process.argv[i + 1];
  if (next !== undefined && !next.startsWith('--')) {
    args.set(key, next);
    i += 1;
  } else flags.add(key);
}
const base = args.get('--base');
const out = args.get('--out');
if (!base || !out) {
  console.error('usage: node scripts/menu-shots.mjs --base <url> --out <dir> [--sizes ..] [--states ..] [--screens ..] [--before] [--check] [--film desk|phone]');
  process.exit(2);
}
const before = flags.has('--before');
const check = flags.has('--check') || flags.has('--flows');
const flowsOnly = flags.has('--flows');
const film = args.get('--film');
const filmWalk = args.get('--walk');
// The story row's chest on the trophy board, pressed by the prize flows and the chest film.
const CHEST = '.bf-trophy-row[data-row="story"] .bf-shelf-prize [data-prize="story"]';
const MOMENT_WALKS = ['chest', 'board', 'level', 'look', 'break', 'howto'];
if (filmWalk !== undefined && !['journey', 'pages', 'front', 'win', 'loss', 'show', ...MOMENT_WALKS].includes(filmWalk)) {
  console.error(`unknown walk ${filmWalk}: the walks are journey, pages, front, win, loss, show, ${MOMENT_WALKS.join(', ')}`);
  process.exit(2);
}
// A tablet held sideways: touch and a sharp screen like a phone, the room of a small laptop.
const TABLETS = ['1180x820', '1180x660'];
const sizes = (args.get('--sizes') ?? '1920x1080,1280x720,1180x820,1180x660,844x390,667x375').split(',').map((text) => {
  const [width, height] = text.split('x').map(Number);
  const phone = width < 1000;
  return { name: text, width, height, phone, touch: phone || TABLETS.includes(text) || flags.has('--touch') };
});
const states = (args.get('--states') ?? 'fresh,mid,all').split(',');
const PAGE_SCREENS = ['quick', 'road', 'endless', 'bossRush', 'launch', 'launch-short', 'wild', 'lesson', 'trophies',
  'fighterpage', 'controls', 'controls-pad', 'controls-touch', 'pause', 'road-break', 'road-rematch', 'boss-break'];
const ALL_SCREENS = ['title', 'hub2', 'hub', 'map', 'mapcard', 'fighter', 'weapon', 'market', 'sidekicks', 'results', 'lose', 'resultslong', 'resultsendless', 'resultslaunch', 'coopresults', 'cooplose', 'settings', 'backup', 'online', 'onlinefighter', 'onlineweapon', 'onlinewait', 'onlineresults', ...PAGE_SCREENS];
const screens = (args.get('--screens') ?? ALL_SCREENS.join(',')).split(',');

mkdirSync(out, { recursive: true });
const gpuArgs = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=gl'];
const launchBrowser = () => chromium.launch({
  args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...gpuArgs],
});
let browser;
const faults = [];
const report = [];

if (flowsOnly) await runFlows(sizes[0]);
else {
  browser = await launchBrowser();
  try {
    if (flags.has('--skins')) await captureLooks(sizes[0]);
    else if (film && filmWalk === 'show') {
      for (const size of sizes) for (const kase of (args.get('--case') ?? 'first,plain,big,loss').split(',')) await recordShowFilm(size, kase);
    } else if (film) await recordFilm(film === 'phone' ? sizes.find((s) => s.phone) ?? { name: '844x390', width: 844, height: 390, phone: true } : sizes.find((s) => !s.phone) ?? { name: '1920x1080', width: 1920, height: 1080, phone: false });
    else {
      for (const size of sizes) {
        for (const state of states) await shootState(size, state);
      }
    }
  } finally {
    await browser.close();
  }
}
if (check) {
  writeFileSync(join(out, 'check.json'), JSON.stringify({ faults, report }, null, 2));
  for (const line of report) console.log(line.summary);
  if (faults.length > 0) {
    console.error(`FAIL ${faults.length} layout or keyboard faults:`);
    for (const fault of faults) console.error(`  ${fault}`);
    process.exit(1);
  }
  console.log(flowsOnly ? `PASS menu flows: ${report.length} checks, no faults` : `PASS menus: ${report.length} screens measured, no faults`);
}

async function openPage(size, state) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.touch ? 2 : 1,
    hasTouch: size.touch,
    isMobile: size.touch,
  });
  if (size.touch) await context.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }));
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    faults.push(`${size.name} ${state}: page error ${error.stack ?? error.message}`);
    console.error(`pageerror (${size.name} ${state}): ${error.message}`);
  });
  await page.goto(`${base}?trailer`);
  await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 30000 });
  // This profile is new, so the save written here is this page's own.
  await page.evaluate(async ({ state, flowsOnly }) => {
    const { freshSave } = await import('/bigfight/src/core/save.ts');
    const { LEVELS } = await import('/bigfight/src/data/levels.ts');
    const { WEAPONS } = await import('/bigfight/src/data/weapons.ts');
    const save = freshSave();
    save.settings.controlsSeen = true;
    if (state === 'mid') {
      save.levelsBeaten = 9;
      save.gold = 1240;
      save.materials = { boneShard: 6, slimeGoo: 4, ghostEssence: 3, feather: 1, energyCore: 0 };
      save.craftedWeapons.push('laserRifle', 'stickyBomb');
      const stars = [[1, 1, 1], [1, 1, 0], [1, 0, 1], [1, 1, 1], [1, 0, 0], [1, 1, 0], [1, 0, 0], [1, 1, 1], [1, 0, 0]];
      stars.forEach(([clear, noKo, fast], index) => {
        save.medals[String(index + 1)] = { clear: !!clear, noKo: !!noKo, fast: !!fast, bestFrames: fast ? 2400 + index * 300 : 0 };
      });
      save.mastery = { volt: 700, kaze: 270, grim: 90 };
      save.ownedSidekicks.push('zapDrone');
      save.equippedSidekick = 'zapDrone';
    } else if (state === 'all') {
      save.levelsBeaten = LEVELS.length;
      save.gold = 48210;
      save.materials = { boneShard: 40, slimeGoo: 32, ghostEssence: 25, feather: 18, energyCore: 12 };
      save.craftedWeapons = WEAPONS.map((weapon) => weapon.id);
      save.purchasedCharacters = ['shade', 'titan'];
      save.ownedSidekicks = ['zapDrone', 'miniDragon', 'ghostBuddy'];
      save.equippedSidekick = 'miniDragon';
      for (const level of LEVELS) save.medals[String(level.id)] = { clear: true, noKo: true, fast: true, bestFrames: 1800 + level.id * 60 };
      save.mastery = { volt: 1950, kaze: 1250, grim: 920, ace: 460, blaze: 300, nova: 160, comet: 70 };
      save.wild = ['moonJump', 'smashHour', 'crateStorm'];
      if (!flowsOnly) {
        const { WILD_FIGHTS } = await import('/bigfight/src/data/modes.ts');
        const { CHARACTERS } = await import('/bigfight/src/data/characters.ts');
        save.wild = WILD_FIGHTS.map(({ id }) => id);
        for (const { id } of CHARACTERS) save.mastery[id] ??= 60;
        save.records.quickFights = 24;
        save.records.quickBest = 4;
        save.records.quickStreak = 2;
        save.stats.goldEarned = 550;
        save.stats.kos = 27;
        save.stats.wins = 31;
        save.records.road = { volt: 54, kaze: 76, grim: 42 };
        save.records.endless = { volt: 17, kaze: 8 };
        save.records.launch = { volt: 765, kaze: 627, grim: 731, ace: 572, blaze: 511, nova: 683, comet: 621 };
        save.records.bossRushBest = save.records.bossRushCourse = 8;
        save.records.bossRushFrames = 5100;
      }
    }
    localStorage.setItem('bigfight_save_v1', JSON.stringify(save));
  }, { state, flowsOnly });
  await page.reload();
  await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 30000 });
  await page.waitForTimeout(400);
  // A source edit during a run makes the dev server reload the page; every
  // picture after it would be of the wrong screen.
  await page.evaluate(() => (window.__menuShotsPage = true));
  page.on('framenavigated', (frame) => {
    // A flow that reloads on purpose (a reload in the middle of a prize show) says so first.
    if (frame === page.mainFrame() && !page.reloadExpected) faults.push(`${size.name} ${state}: page navigated to ${frame.url()}`);
  });
  return { context, page };
}

/** Puts one screen on top, the way the game's own flow would. */
async function show(page, screen, opts = {}) {
  if (!(await page.evaluate(() => window.__menuShotsPage === true))) {
    throw new Error(`the page reloaded before ${screen}: a source file changed during the run`);
  }
  await page.evaluate(async ({ screen, before, opts }) => {
    const B = window.__bf;
    const g = B.game;
    const flow = B.flow;
    const level = Math.min(g.save.levelsBeaten + 1, g.save.campaignSize ?? 16);
    const fighter = g.save.mastery.kaze !== undefined ? 'kaze' : 'volt';
    switch (screen) {
      case 'title':
        flow.goTitle(g);
        break;
      case 'hub':
      case 'hub2':
        flow.goModeSelect(g);
        break;
      case 'launch-short': {
        // A first throw can be short: the only best on this save is 12.3 m.
        const { ModeSetupScreen } = await import('/bigfight/src/screens/ModeSetupScreen.ts');
        g.save.records.launch = { volt: 123 };
        // Seen already, so the page is shot at rest rather than in its new-best moment.
        const memory = await import('/bigfight/src/ui/prizeMemory.ts');
        memory.noteBests(g.save, ['launch']);
        g.screens.replace(new ModeSetupScreen('launch', { stageId: 'rooftop', cpu: 4, stocks: 3, wildId: 'moonJump' },
          () => flow.goCharacterSelect(g, 1), () => flow.goModeSelect(g)));
        break;
      }
      case 'quick': case 'road': case 'endless': case 'bossRush': case 'launch': case 'wild': {
        const { ModeSetupScreen } = await import('/bigfight/src/screens/ModeSetupScreen.ts');
        if (document.querySelector('[data-mode]')) {
          const card = document.querySelector(`[data-mode="${screen}"]:not([aria-disabled="true"])`);
          card?.click();
        }
        // The fresh board shows the locked tiles even for modes that open later.
        if (document.querySelector('[data-setup]')?.dataset.setup !== screen) {
          g.screens.replace(new ModeSetupScreen(screen, { stageId: 'rooftop', cpu: 4, stocks: 3, wildId: 'moonJump' },
            () => flow.goCharacterSelect(g, 1), () => flow.goModeSelect(g)));
        }
        break;
      }
      case 'lesson':
        flow.goLessonOffer(g);
        break;
      case 'trophies': {
        // A full board shows a shelf already claimed beside shelves ready to claim.
        const { claimRow } = await import('/bigfight/src/progress/trophies.ts');
        claimRow(g.save, 'story');
        flow.goModeSelect(g);
        document.querySelector('button[aria-label^="Trophies "]').click();
        break;
      }
      case 'fighterpage':
        flow.goModeSelect(g);
        document.querySelector('button[aria-label^="Fighters"]').click();
        document.querySelector(`[data-tile-id="${fighter}"]`).click();
        document.querySelector('.bf-select-go').click();
        break;
      case 'controls': case 'controls-pad': case 'controls-touch': {
        const { ControlsScreen } = await import('/bigfight/src/screens/ControlsScreen.ts');
        const { noteDevice } = await import('/bigfight/src/input/device.ts');
        noteDevice(screen === 'controls-pad' ? 'pad' : screen === 'controls-touch' ? 'touch' : 'keys');
        flow.goModeSelect(g);
        g.screens.push(new ControlsScreen());
        break;
      }
      case 'pause': {
        const { preloadStage } = await import('/bigfight/src/stages/plates.ts');
        await preloadStage('rooftop');
        // A first desktop fight opens How To Play on top, and only the top
        // screen hears the pause key, so a player never sees pause over it.
        g.save.settings.controlsSeen = true;
        flow.startLevel(g, 1, 'volt', 'rustyPistol');
        // A fight whose stage is still decoding starts a moment later, and a
        // screen pushed before then cancels it: pause only over the fight.
        // By name: after a hot reload the app's module and a fresh import are two classes.
        for (let waited = 0; g.screens.top?.constructor?.name !== 'GameplayScreen'; waited += 50) {
          if (waited > 6000) throw new Error('the fight under the pause never started');
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        if (!g.input.isTouch) g.screens.top.opts.onPause();
        break;
      }
      case 'road-break': case 'road-rematch': case 'boss-break': {
        const { LegBreakScreen } = await import('/bigfight/src/screens/LegBreakScreen.ts');
        const mode = screen === 'boss-break' ? 'bossRush' : 'road';
        g.screens.replace(new LegBreakScreen({ mode, nextLeg: 2, totalLegs: mode === 'road' ? 6 : 5,
          retry: screen === 'road-rematch', stocks: 2, previous: { characterId: fighter },
          nextBoss: mode === 'bossRush' ? 'giantGhost' : undefined },
          () => flow.goModeSelect(g), () => flow.goModeSelect(g)));
        break;
      }
      case 'map':
        flow.goLevelMap(g);
        break;
      case 'mapcard': {
        flow.goLevelMap(g);
        // The next level's card is already open; the card of a beaten level shows its stars and best time.
        const node = document.querySelector('.bf-node-beaten:not(.bf-node-selected)') ?? document.querySelector('.bf-node-boss:not(.bf-node-selected)');
        node?.click();
        break;
      }
      case 'fighter':
        flow.goCharacterSelect(g, level);
        if (!before) document.querySelector(`[data-tile-id="${fighter}"]`)?.click();
        break;
      case 'weapon':
        if (before) flow.goWeaponSelect(g, level, fighter);
        else flow.goWeaponSelect(g, level, fighter);
        break;
      case 'market':
      case 'sidekicks': {
        const { MarketScreen } = await import('/bigfight/src/screens/MarketScreen.ts');
        g.screens.replace(new MarketScreen(() => flow.goLevelMap(g)));
        if (screen === 'sidekicks') {
          const tab = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().toUpperCase().startsWith('SIDEKICK'));
          tab?.click();
        }
        break;
      }
      case 'results':
      case 'lose': {
        const won = screen === 'results';
        const { ResultsScreen } = await import('/bigfight/src/screens/ResultsScreen.ts');
        const { applyFight } = await import('/bigfight/src/progress/apply.ts');
        const { levelById } = await import('/bigfight/src/data/levels.ts');
        const { parFramesForLevel } = await import('/bigfight/src/progress/medals.ts');
        const def = levelById(level);
        const result = {
          won,
          levelId: level,
          goldEarned: won ? def.goldReward + 34 : 41,
          materialsEarned: won ? { boneShard: 3, ghostEssence: 2, feather: 1 } : { boneShard: 1 },
        };
        // A real report on a real copy of the save: the payouts are what applyFight returns.
        const save = structuredClone(g.save);
        const payouts = applyFight(save, {
          mode: 'campaign',
          characterId: fighter,
          won,
          levelId: level,
          gold: result.goldEarned,
          materials: result.materialsEarned,
          stats: won ? { stocksLost: 0, frames: Math.max(60, parFramesForLevel(def) - 600), kos: 0, mobKos: 14 } : { stocksLost: 3, frames: 3000, mobKos: 4 },
        });
        g.save = save;
        const unlocks = won && payouts.some((p) => p.kind === 'clear') ? def.unlocks : undefined;
        const back = () => flow.goLevelMap(g);
        if (before) g.screens.replace(new ResultsScreen(result, unlocks, { onMarket: back, onContinue: back, onRetry: back }));
        else {
          g.screens.replace(new ResultsScreen({
            header: { won, characterId: fighter, mode: 'campaign', levelId: level },
            payouts,
            onNext: won && level < save.campaignSize ? back : undefined,
            onRetry: back,
            onMap: back,
            onMarket: back,
          }));
        }
        window.__menuPayouts = payouts;
        break;
      }
      case 'resultslong': {
        // The longest real payout: a first clear with three stars, two
        // mastery levels, a record, two trophies and two unlocks, from a
        // real applyFight on a save one fight short of all of it.
        const { ResultsScreen } = await import('/bigfight/src/screens/ResultsScreen.ts');
        const { applyFight } = await import('/bigfight/src/progress/apply.ts');
        const { levelById } = await import('/bigfight/src/data/levels.ts');
        const { parFramesForLevel } = await import('/bigfight/src/progress/medals.ts');
        const { MASTERY_THRESHOLDS, masteryClaimId } = await import('/bigfight/src/progress/mastery.ts');
        const { freshSave } = await import('/bigfight/src/core/save.ts');
        const def = levelById(9);
        const save = freshSave();
        save.levelsBeaten = 8;
        save.mastery.kaze = MASTERY_THRESHOLDS[5] - 5;
        for (let n = 2; n <= 4; n += 1) save.claimed.push(masteryClaimId('kaze', n));
        const payouts = applyFight(save, {
          mode: 'campaign',
          characterId: 'kaze',
          won: true,
          levelId: 9,
          gold: def.goldReward,
          materials: { boneShard: 2 },
          stats: { stocksLost: 0, frames: parFramesForLevel(def) - 600, mobKos: 12 },
        });
        g.save = save;
        const back = () => flow.goLevelMap(g);
        g.screens.replace(new ResultsScreen({
          header: { won: true, characterId: 'kaze', mode: 'campaign', levelId: 9 },
          payouts,
          onNext: back,
          onRetry: back,
          onMap: back,
          onMarket: back,
        }));
        window.__menuPayouts = payouts;
        break;
      }
      case 'resultsendless':
      case 'resultslaunch': {
        // Score modes, through the same path the game takes: a real outcome,
        // banked on a copy of the save, headed by the pages' mode header.
        const { ResultsScreen } = await import('/bigfight/src/screens/ResultsScreen.ts');
        const { applyFight } = await import('/bigfight/src/progress/apply.ts');
        const { reportFromOutcome } = await import('/bigfight/src/progress/report.ts');
        const { modeResultsHeader } = await import('/bigfight/src/ui/modePages.ts');
        const endless = screen === 'resultsendless';
        const save = structuredClone(g.save);
        save.records.endless[fighter] = 7;
        save.records.launch[fighter] = 0;
        const stats = { stocksLost: endless ? 3 : 0, frames: endless ? 9000 : 900, kos: 0, mobKos: endless ? 31 : 0, damageDealt: 0, damageTaken: 0, ringOutsTop: 0 };
        const outcome = endless
          ? { mode: 'endless', characterId: fighter, weaponId: 'rustyPistol', won: false, stats, goldEarned: 120, materialsEarned: { boneShard: 2 }, wave: 12 }
          // A first real throw: a new best, which the headline must say only once.
          : { mode: 'launch', characterId: fighter, weaponId: 'rustyPistol', won: false, stats, goldEarned: 10, materialsEarned: {}, distanceX10: 123 };
        const oldQuickBest = save.records.quickBest;
        const payouts = applyFight(save, reportFromOutcome(outcome));
        g.save = save;
        const back = () => flow.goLevelMap(g);
        g.screens.replace(new ResultsScreen({
          header: modeResultsHeader(outcome.mode, outcome, { records: save.records, payouts, oldQuickBest }),
          payouts,
          outcome,
          onRetry: back,
          onMap: back,
          onMarket: back,
        }));
        window.__menuPayouts = payouts;
        // The throw is this screen's alone: later cases (the Big Launch page) see the save's own record.
        if (!endless) g.save.records.launch[fighter] = 0;
        break;
      }
      case 'coopresults':
      case 'cooplose': {
        // An online co-op ending as the room sends it: three fighters in their
        // chosen looks after a win, or two after a loss as a guest waiting on the host.
        const { CoopResultsScreen } = await import('/bigfight/src/screens/online/CoopResultsScreen.ts');
        const won = screen === 'coopresults';
        const player = (slot, playerId, nickname, characterId, skin) => ({ playerId, slot, nickname, characterId, weaponId: 'rustyPistol', skin, team: null, claimed: true, ready: true, connected: true, danceSeq: 0 });
        const players = won
          ? [player(0, 'sam', 'SAM', 'grim', 'grim_pink'), player(1, 'me', 'RYDER', 'kaze', 'kaze_lime'), player(2, 'mia', 'MIA', 'volt')]
          : [player(0, 'sam', 'SAM', 'blaze', 'blaze_leaf'), player(1, 'me', 'RYDER', 'kaze')];
        const back = () => flow.goLevelMap(g);
        const results = new CoopResultsScreen({
          title: won ? 'LEVEL BEATEN!' : 'TRY AGAIN!',
          won,
          levelName: 'Goo Trouble',
          theme: 'cavern',
          players,
          localPlayerId: 'me',
          payouts: won ? [
            { kind: 'gold', amount: 140 },
            { kind: 'materials', materials: { slimeGoo: 4, boneShard: 2, ghostEssence: 1 } },
            { kind: 'clear', levelId: 2 },
          ] : [{ kind: 'gold', amount: 34 }],
          note: won ? 'This win counts on your map.' : 'You keep your loot.',
          onRoom: back,
          onExit: back,
        });
        g.screens.replace(results);
        if (!won) results.waitForHost();
        break;
      }
      case 'online':
      case 'onlinefighter':
      case 'onlineweapon':
      case 'onlinewait': {
        const { OnlineLobbyScreen } = await import('/bigfight/src/screens/online/OnlineLobbyScreen.ts');
        const room = screen !== 'online';
        const player = (slot, playerId, nickname, characterId, claimed) => ({ playerId, slot, nickname, characterId, weaponId: 'rustyPistol', team: null, claimed, ready: false, connected: true, danceSeq: 0 });
        let state = {
          connection: 'connected',
          playerId: 'me',
          rooms: [
            { id: 'r1', name: "SAM'S GAME", hostNickname: 'SAM', mode: 'ffa', playerCount: 2, maxPlayers: 4, stageId: 'rooftop', releaseId: 'dev' },
            { id: 'r2', name: "MIA'S GAME", hostNickname: 'MIA', mode: 'coop', playerCount: 1, maxPlayers: 4, stageId: 'cavern', releaseId: 'dev' },
          ],
          room: room ? {
            id: 'r1', code: 'K7QX', name: "SAM'S GAME", visibility: 'public', releaseId: 'dev', hostId: 'sam', phase: 'lobby',
            settings: { mode: 'ffa', stocks: 3, stageId: 'rooftop', levelId: 1 },
            players: [player(0, 'sam', 'SAM', 'grim', true), player(1, 'me', 'RYDER', null, false)],
            countdownEndsAt: null, matchId: null, pauseStartedAt: null, pausedBy: null, result: null,
          } : null,
          error: null,
        };
        // A stand-in for the lobby server: it answers the screen from memory.
        const listeners = new Set();
        const emit = () => listeners.forEach((fn) => fn(state));
        const session = {
          subscribe(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); },
          onMatch() { return () => undefined; },
          connect() {},
          refreshRooms() {},
          joinPublic() {}, joinPrivate() {}, createRoom() {},
          leaveRoom() { state = { ...state, room: null }; queueMicrotask(emit); },
          setSettings() {}, cancelCountdown() {}, startMatch() {},
          setPlayer(patch) {
            if (!state.room) return;
            state = { ...state, room: { ...state.room, players: state.room.players.map((p) => (p.playerId === 'me' ? { ...p, ...patch } : p)) } };
            queueMicrotask(emit);
          },
        };
        g.screens.replace(new OnlineLobbyScreen(session, { onBack: () => flow.goModeSelect(g), onMatch: () => undefined }));
        const press = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text)?.click();
        if (screen === 'onlineweapon' || screen === 'onlinewait') {
          await new Promise((resolve) => setTimeout(resolve, 300));
          document.querySelector('[data-tile-id="kaze"]')?.click();
          press('PICK WEAPON ▶');
        }
        if (screen === 'onlinewait') {
          await new Promise((resolve) => setTimeout(resolve, 300));
          press('LOCK IN ▶');
        }
        break;
      }
      case 'onlineresults': {
        const { OnlineResultsScreen } = await import('/bigfight/src/screens/online/OnlineResultsScreen.ts');
        const launch = { settings: { mode: 'ffa', stocks: 3, stageId: 'rooftop', levelId: 1 }, players: [{ slot: 0, nickname: 'RYDER', characterId: 'kaze', weaponId: 'rustyPistol' }, { slot: 1, nickname: 'SAM', characterId: 'grim', weaponId: 'rustyPistol' }, { slot: 2, nickname: 'MIA', characterId: 'volt', weaponId: 'rustyPistol' }] };
        const result = { placements: [0, 2, 1], kosBySlot: [3, 0, 1], goldBySlot: [40, 10, 15] };
        g.screens.replace(new OnlineResultsScreen(launch, result, 0, { onBackToRoom: () => undefined, onExitOnline: () => flow.goModeSelect(g) }));
        break;
      }
      case 'settings':
      case 'backup': {
        flow.goModeSelect(g);
        document.querySelector('button[aria-label="Settings"]').click();
        if (screen === 'backup') {
          const save = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'SAVE MY GAME');
          save?.click();
        }
        break;
      }
    }
  }, { screen, before, opts });
  if (screen === 'pause' && await page.evaluate(() => window.__bf.game.input.isTouch)) {
    // The touch surface owns the events. Its labels are pointer-transparent.
    const pause = page.locator('#touch [data-touch-block="pause"]');
    await pause.waitFor({ timeout: 6000 });
    const box = await pause.boundingBox();
    if (!box) throw new Error('No pause button on the touch surface');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.locator('.bf-pause').waitFor({ timeout: 3000 });
  }
  // Entrances finish and the results beats play out before the picture.
  // The long payout plays every beat to its natural end, no key pressed.
  const settle = screen === 'resultslong' ? 19000 : ['results', 'lose', 'resultsendless', 'resultslaunch', 'coopresults', 'cooplose', 'onlineresults'].includes(screen) ? 6500 : PAGE_SCREENS.includes(screen) ? 520 : 1600;
  await page.waitForTimeout(settle);
  // A break's call slams in, then moves up out of the way: its picture is the page at rest.
  if (['road-break', 'road-rematch', 'boss-break'].includes(screen) && !before) {
    await page.waitForFunction(() => !!document.querySelector('.bf-break-words-rest'), null, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
}

async function shootState(size, state) {
  const { context, page } = await openPage(size, state);
  try {
    for (const screen of screens) {
      if (state !== 'mid' && ['results', 'lose', 'resultsendless', 'resultslaunch', 'coopresults', 'cooplose'].includes(screen) && states.includes('mid')) continue;
      // Built from its own save, so one state pictures it; the old screen never had it.
      if (screen === 'resultslong' && (before || (state !== 'fresh' && states.includes('fresh')))) continue;
      await show(page, screen);
      const file = join(out, `${size.name}-${state}-${screen}.png`);
      await page.screenshot({ path: file });
      let measured = screen;
      if (['results', 'lose', 'resultsendless', 'resultslaunch'].includes(screen) && !before) {
        // Mid-show: one beat at a time owns the stage.
        if (check) for (const fault of await showChecks(page, size, screen)) faults.push(`${size.name} ${state} ${screen}: ${fault}`);
        // Space finishes the show at once (confirm, as the way forward would);
        // the finished screen shows every reward as one row of chips, and the buttons.
        await key(page, 'Space');
        await page.waitForTimeout(120);
        if (!(await page.evaluate(() => [...document.querySelectorAll('.bf-show-chips, .bf-rs-chips')].some((row) => row.dataset.done !== undefined)))) await key(page, 'Space');
        await page.waitForTimeout(900);
        measured = `${screen}-done`;
        await page.screenshot({ path: join(out, `${size.name}-${state}-${measured}.png`) });
      }
      if (check) await measure(page, size, state, measured);
    }
  } finally {
    await context.close();
  }
}

/**
 * Layout and keyboard faults on the top screen: a press target outside the
 * window, under another one or under the size floor; clipped text; text
 * contrast under 4.5 to 1; arrows and Enter that cannot reach every button;
 * Esc that goes back more or less than once.
 */
async function measure(page, size, state, screen) {
  const result = await page.evaluate(({ phone }) => {
    const root = [...document.getElementById('ui').children].filter((child) => child.querySelector('button')).pop();
    const out = { faults: [], minText: Infinity, maxButton: 0, cover: 0, buttons: 0, backs: 0 };
    if (!root) {
      out.faults.push('no screen root with buttons');
      return out;
    }
    const W = innerWidth;
    const H = innerHeight;
    const floor = !phone && W >= 1920 && root.matches('.bf-pages') ? 72 : 44;
    const visible = (node) => {
      const style = getComputedStyle(node);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const label = (node) => (node.getAttribute('aria-label') || node.textContent || node.className || node.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
    const pressables = [...root.querySelectorAll('button, input, select, textarea, [role="button"]')].filter((node) => visible(node) && !node.disabled);
    out.buttons = pressables.length;
    if (W <= 667 && H <= 390) {
      for (const panel of root.querySelectorAll('.bf-trophy-board, .bf-fighter-detail, .bf-control-panel')) {
        if (panel.scrollHeight > panel.clientHeight + 2) out.faults.push(`first view scrolls: ${panel.className}`);
      }
    }
    for (const node of pressables) {
      const rect = node.getBoundingClientRect();
      if (rect.left < -1 || rect.top < -1 || rect.right > W + 1 || rect.bottom > H + 1) {
        // A scroller may hold more than fits; it must be inside a scrolling box.
        let scroller = node.parentElement;
        let scrolls = false;
        while (scroller && scroller !== root.parentElement) {
          const style = getComputedStyle(scroller);
          if (/(auto|scroll)/.test(style.overflowY + style.overflowX) && (scroller.scrollHeight > scroller.clientHeight + 1 || scroller.scrollWidth > scroller.clientWidth + 1)) {
            scrolls = true;
            break;
          }
          scroller = scroller.parentElement;
        }
        if (!scrolls) out.faults.push(`outside the window: ${label(node)}`);
        continue;
      }
      if (node.tagName !== 'INPUT' || node.type !== 'checkbox') {
        if (rect.width < 43.5 || rect.height < floor - 0.5) out.faults.push(`under ${floor}px: ${label(node)} ${Math.round(rect.width)}x${Math.round(rect.height)}`);
      }
      if (node.tagName === 'BUTTON') out.maxButton = Math.max(out.maxButton, rect.height);
      // What is drawn at the middle of the target must be the target or inside it.
      const cx = Math.min(W - 1, Math.max(0, rect.left + rect.width / 2));
      const cy = Math.min(H - 1, Math.max(0, rect.top + rect.height / 2));
      // A target scrolled out of its scroller's view is reached by scrolling, not covered.
      let clip = node.parentElement;
      while (clip && clip !== root && !/(auto|scroll)/.test(getComputedStyle(clip).overflowX + getComputedStyle(clip).overflowY)) clip = clip.parentElement;
      if (clip && clip !== root) {
        const view = clip.getBoundingClientRect();
        if (cx < view.left || cx > view.right || cy < view.top || cy > view.bottom) continue;
      }
      const hit = document.elementFromPoint(cx, cy);
      if (hit && hit !== node && !node.contains(hit) && !hit.closest('label')?.contains(node)) {
        out.faults.push(`covered: ${label(node)} by ${label(hit)}`);
      }
    }
    // Text: clipped, too small, too faint.
    const parse = (color) => {
      const srgb = color.match(/color\(srgb ([^)]+)\)/);
      if (srgb) {
        const [r, g, b, a = 1] = srgb[1].split(/[ /]+/).filter(Boolean).map(Number);
        return { r: r * 255, g: g * 255, b: b * 255, a };
      }
      const m = color.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    const lum = ({ r, g, b }) => {
      const f = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    // The colours a text could sit on: a flat colour, or every stop of a
    // gradient (judged at its worst). Text over a picture is not measured
    // here: it must be outlined.
    const backgroundsOf = (node) => {
      const layers = [];
      for (let at = node; at; at = at.parentElement) {
        const style = getComputedStyle(at);
        const image = style.backgroundImage;
        if (image && image !== 'none') {
          if (/url\(/.test(image) || !/gradient/.test(image)) return null;
          const stops = (image.match(/(rgba?|color)\([^)]+\)/g) ?? []).map(parse).filter(Boolean);
          if (stops.length === 0 || stops.some((stop) => stop.a < 0.99)) return null;
          return stops.map((stop) => blend(layers, stop));
        }
        const bg = parse(style.backgroundColor);
        if (bg && bg.a > 0) {
          if (bg.a >= 0.99) return [blend(layers, bg)];
          layers.push(bg);
        }
      }
      return null;
    };
    const blend = (layers, under) => {
      let color = under;
      for (let i = layers.length - 1; i >= 0; i -= 1) {
        const top = layers[i];
        color = { r: top.r * top.a + color.r * (1 - top.a), g: top.g * top.a + color.g * (1 - top.a), b: top.b * top.a + color.b * (1 - top.a) };
      }
      return color;
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (!text.textContent.trim()) continue;
      const node = text.parentElement;
      // Words drawn inside a picture (an svg with role img) are painted with its
      // shapes, not with the page's text colours; the picture is judged by eye.
      if (!node || seen.has(node) || !visible(node) || node.closest('[aria-hidden="true"], svg[role="img"]')) continue;
      seen.add(node);
      const style = getComputedStyle(node);
      const px = parseFloat(style.fontSize);
      // Text a player reads: 22px at 1080p, the same share of a 720p window, 11px on a phone.
      const textFloor = phone ? 11 : Math.floor(22 * Math.min(W / 1920, H / 1080));
      if (px < textFloor - 0.05) out.faults.push(`text under ${textFloor}px: ${px.toFixed(1)}px "${text.textContent.trim().slice(0, 24)}" (${node.className})`);
      // Lines a child must read to know what to do (a fighter's line, points to the next level,
      // the star goals, the best time, the board's note) are body size on a phone: 13px.
      const reading = node.closest('.bf-hero-line, .bf-mastery-note, .bf-level-fact, .bf-goals-title, .bf-goal, .bf-roster-note');
      if (phone && reading && px < 12.95) out.faults.push(`reading line under 13px on a phone: ${px.toFixed(1)}px "${text.textContent.trim().slice(0, 24)}" (${reading.className})`);
      if (px < out.minText) out.minTextWhat = `${node.className || node.tagName} "${text.textContent.trim().slice(0, 20)}"`;
      out.minText = Math.min(out.minText, px);
      const rect = node.getBoundingClientRect();
      const tile = node.closest('.bf-page-tile');
      if (tile) {
        const bounds = tile.getBoundingClientRect();
        if (rect.bottom > bounds.bottom + 1 || rect.right > bounds.right + 1) {
          out.faults.push(`text outside its card: "${text.textContent.trim().slice(0, 30)}"`);
        }
      }
      if (rect.bottom < 0 || rect.top > H) continue;
      if (node.scrollWidth > node.clientWidth + 1 && style.overflow !== 'visible' && node.clientWidth > 0) out.faults.push(`clipped text: "${text.textContent.trim().slice(0, 30)}" ${node.scrollWidth}>${node.clientWidth}`);
      const fg = parse(style.color);
      // Outlined text (a stroke or a shadow ring) is judged by its outline, not its fill.
      const outlined = style.webkitTextStrokeWidth && parseFloat(style.webkitTextStrokeWidth) >= 1.5;
      if (!fg || fg.a < 0.99 && !outlined) {
        if (fg && fg.a < 0.5) out.faults.push(`faint text: "${text.textContent.trim().slice(0, 30)}"`);
        continue;
      }
      if (outlined) {
        // Outlined lettering sits on pictures: the fill must stand out from its own outline.
        const stroke = parse(style.webkitTextStrokeColor);
        if (!stroke) continue;
        const a = lum(fg);
        const b = lum(stroke);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 4.5) out.faults.push(`outline contrast ${ratio.toFixed(2)}: "${text.textContent.trim().slice(0, 30)}"`);
        continue;
      }
      const backgrounds = backgroundsOf(node);
      if (!backgrounds) continue;
      const a = lum(fg);
      const ratio = Math.min(...backgrounds.map((bg) => {
        const b = lum(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      }));
      out.minContrast = Math.min(out.minContrast ?? Infinity, ratio);
      if (ratio < 4.5) out.faults.push(`contrast ${ratio.toFixed(2)}: "${text.textContent.trim().slice(0, 30)}"`);
    }
    // Share of the window the content covers: the box around every visible
    // card, button, tile and heading.
    let left = W;
    let top = H;
    let right = 0;
    let bottom = 0;
    for (const node of root.querySelectorAll('button, h1, h2, [data-content]')) {
      if (!visible(node)) continue;
      const rect = node.getBoundingClientRect();
      left = Math.max(0, Math.min(left, rect.left));
      top = Math.max(0, Math.min(top, rect.top));
      right = Math.min(W, Math.max(right, rect.right));
      bottom = Math.min(H, Math.max(bottom, rect.bottom));
    }
    out.coverW = Math.max(0, right - left) / W;
    out.coverH = Math.max(0, bottom - top) / H;
    const backs = [...root.querySelectorAll('button')].filter((b) => visible(b) && !b.disabled && (b.dataset.back !== undefined || b.textContent.trim() === '◀'));
    out.backs = backs.length;
    return out;
  }, { phone: size.phone });
  // How tall the chosen fighter stands on screen, read from the stage's own
  // pixels: one frame drawn without the plinth, its painted rows counted.
  result.hero = await page.evaluate(() => {
    const stage = window.__bf.game.screens.top?.stage;
    if (!stage?.fighters?.length || !stage.host?.isConnected) return null;
    const canvas = stage.host.querySelector('canvas');
    if (!canvas) return null;
    for (const fighter of stage.fighters) if (fighter.plinth) fighter.plinth.visible = false;
    // The stage draws only when something moved: ask for a frame.
    stage.moved = true;
    stage.render();
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const context = copy.getContext('2d');
    context.drawImage(canvas, 0, 0);
    for (const fighter of stage.fighters) if (fighter.plinth) fighter.plinth.visible = true;
    stage.moved = true;
    stage.render();
    const { data } = context.getImageData(0, 0, copy.width, copy.height);
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < copy.height; y += 1) {
      let painted = false;
      for (let x = 0; x < copy.width; x += 2) {
        if (data[(y * copy.width + x) * 4 + 3] > 40) {
          painted = true;
          break;
        }
      }
      if (painted) {
        if (top < 0) top = y;
        bottom = y;
      }
    }
    if (top < 0) return null;
    const rect = canvas.getBoundingClientRect();
    const scale = rect.height / copy.height;
    const from = Math.max(0, rect.top + top * scale);
    // Only what shows: a card in front of the stage hides what is behind it.
    const card = stage.host.parentElement?.querySelector('.bf-hero-card, .bf-hub-hero-plate')?.getBoundingClientRect();
    const to = Math.min(innerHeight, rect.top + bottom * scale, card ? card.top : Infinity);
    return (to - from) / innerHeight;
  });
  const tag = `${size.name} ${state} ${screen}`;
  const scene = await measureScene(page, size);
  if (scene) {
    Object.assign(result, scene.numbers);
    for (const fault of scene.faults) faults.push(`${tag}: ${fault}`);
  }
  if (['fighter', 'weapon'].includes(screen) && !size.phone && result.hero !== null && result.hero < 0.45) faults.push(`${tag}: the chosen fighter stands ${Math.round(result.hero * 100)}% of the height, under 45%`);
  // A results page is a show, never a table: no table, no rows of a score sheet.
  if (['results', 'lose', 'resultslong', 'resultsendless', 'resultslaunch', 'coopresults', 'cooplose', 'onlineresults'].includes(screen)) {
    const tables = await page.evaluate(() => [...document.querySelectorAll('#ui table, #ui [role="table"], #ui [role="grid"], #ui .bf-loot-row')].filter((node) => !node.closest('.bf-leaving')).length);
    if (tables > 0) faults.push(`${tag}: a results page draws ${tables} table${tables === 1 ? '' : 's'} or score rows`);
  }
  // The front door: your own fighter stands at least half the height of the window, on every size.
  if (['hub', 'hub2'].includes(screen) && (result.hero === null || result.hero < 0.5)) faults.push(`${tag}: the hub's hero stands ${result.hero === null ? 'nowhere' : `${Math.round(result.hero * 100)}% of the height`}, under half`);
  // A break between fights is a face-off: your fighter is drawn at least half the window's height.
  if (['road-break', 'road-rematch', 'boss-break'].includes(screen) && (result.hero === null || result.hero < 0.5)) faults.push(`${tag}: the break's fighter stands ${result.hero === null ? 'nowhere' : `${Math.round(result.hero * 100)}% of the height`}, under half`);
  const pixels = await pagePixels(page);
  if (pixels) {
    result.wordContrast = pixels.lowest;
    result.emptyShare = pixels.empty;
    for (const fault of pixels.faults) faults.push(`${tag}: ${fault}`);
  }
  for (const fault of await drawnSizes(page, size, screen)) faults.push(`${tag}: ${fault}`);
  for (const fault of await showChecks(page, size, screen)) faults.push(`${tag}: ${fault}`);
  for (const fault of await stageChecks(page, size, screen)) faults.push(`${tag}: ${fault}`);
  if (['road-break', 'road-rematch', 'boss-break'].includes(screen)) for (const fault of await breakRest(page)) faults.push(`${tag}: ${fault}`);
  if (PAGE_SCREENS.includes(screen)) for (const fault of await pickedClear(page)) faults.push(`${tag}: ${fault}`);
  for (const fault of await lockedLooks(page, size, screen)) faults.push(`${tag}: ${fault}`);
  for (const fault of await cardWords(page)) faults.push(`${tag}: ${fault}`);
  if (screen === 'hub') for (const fault of await heroWeaponCheck(page)) faults.push(`${tag}: ${fault}`);
  for (const fault of result.faults) faults.push(`${tag}: ${fault}`);
  if (result.backs > 1) faults.push(`${tag}: ${result.backs} back buttons (Esc must go back exactly once)`);
  // The title starts on any key, arrows and Esc included: it has no buttons
  // to walk between and nothing to go back to.
  const title = screen === 'title';
  const keys = title ? [] : await keyboardWalk(page);
  for (const fault of keys) faults.push(`${tag}: ${fault}`);
  // Last, because it leaves the screen: one Esc goes back exactly once, or
  // stays put on a screen with no way back.
  // A back button may step inside one screen (the online lobby's views), so
  // a press of it counts as going back too.
  const esc = await escapeOnce(page);
  const wentBack = esc.navs + esc.backPresses;
  if (title || result.backs > 0) {
    if (esc.navs > 1 || esc.backPresses > 1 || wentBack === 0) faults.push(`${tag}: Esc changed screens ${esc.navs} times and pressed back ${esc.backPresses} times, expected one`);
  } else if (wentBack !== 0) faults.push(`${tag}: Esc went back on a screen with no way back`);
  report.push({
    tag,
    ...result,
    summary: `${tag.padEnd(34)}${scene ? ` flat ${Math.round(scene.numbers.flat * 100)}%, picture ${Math.round(scene.numbers.picture * 100)}%,` : ''} smallest text ${result.minText === Infinity ? '-' : `${result.minText.toFixed(1)}px (${result.minTextWhat})`}, tallest button ${Math.round(result.maxButton)}px, lowest contrast ${result.minContrast ? result.minContrast.toFixed(1) : '-'}${result.wordContrast ? ` (${result.wordContrast.toFixed(1)} on the pixels)` : ''}${result.emptyShare !== undefined ? `, empty world ${Math.round(result.emptyShare * 100)}%` : ''}, content ${Math.round(result.coverW * 100)}% wide x ${Math.round(result.coverH * 100)}% tall${result.hero ? `, hero ${Math.round(result.hero * 100)}% tall` : ''}, ${result.buttons} targets`,
  });
}

// ---- Offline pages: a page is a place, not a sheet ----
//
// Measured on the pages of the offline modes, the trophy room, the fighter
// page, the lesson offer, the breaks between fights, pause, controls and
// settings (every root marked .bf-pages). The window is sampled on a grid and
// each point is given to whatever is drawn on top there:
//   - a picture: the painted world (.bf-scene, together with whatever stands
//     in it, marked data-scene, which must have no backing of its own), the
//     fight behind pause, an image, a canvas, an SVG drawing, a painted
//     background image;
//   - a flat panel: an element whose own background is a colour or a
//     gradient at least half opaque;
//   - see-through: text and boxes with no backing, which show what is under.
// At 1920x1080 and 1280x720 flat panels may cover 30% of the window at most
// and the largest picture at least 50%. At every size no more than six like
// tiles show at once unless each has a picture of its own, no words are cut
// off by the box they sit in or covered by something drawn over them, and at
// 667x375 every bar is at least 48 px long.
async function measureScene(page, size) {
  return page.evaluate(({ W, H }) => {
    const root = [...document.getElementById('ui').children].filter((child) => child.querySelector('button')).pop();
    if (!root?.matches('.bf-pages')) return null;
    const faults = [];
    const parse = (color) => {
      const srgb = color.match(/color\(srgb ([^)]+)\)/);
      if (srgb) {
        const [r, g, b, a = 1] = srgb[1].split(/[ /]+/).filter(Boolean).map(Number);
        return { r: r * 255, g: g * 255, b: b * 255, a };
      }
      const m = color.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    const backingOf = (node) => {
      const style = getComputedStyle(node);
      const image = style.backgroundImage;
      if (image && image !== 'none') {
        if (/url\(/.test(image)) return 'picture';
        const stops = (image.match(/(rgba?|color)\([^)]+\)/g) ?? []).map(parse).filter(Boolean);
        if (stops.length && Math.min(...stops.map((stop) => stop.a)) >= 0.5) return 'flat';
      }
      const bg = parse(style.backgroundColor);
      return bg && bg.a >= 0.5 ? 'flat' : null;
    };
    for (const node of root.querySelectorAll('[data-scene]')) {
      if (backingOf(node)) faults.push(`a piece of the world has a backing of its own: ${node.className}`);
    }
    // Hit testing skips pointer-events: none, and the painted world is all of that.
    const probe = document.createElement('style');
    probe.textContent = '* { pointer-events: auto !important; }';
    document.head.appendChild(probe);
    const step = 10;
    let total = 0;
    let flat = 0;
    const groups = new Map();
    // A picture inside the painted world, or standing in it, is part of the world.
    const groupOf = (node) => {
      const world = node.closest('.bf-scene, [data-scene]');
      return world && root.contains(world) ? root : node;
    };
    const pictureOf = (node) => {
      // The game's own canvas is a picture only where a fight stands behind the page.
      if (node.id === 'game' || node.closest('#game')) return root.matches('.bf-pause') ? 'fight' : null;
      if (node.classList.contains('bf-scene') && root.contains(node)) return root;
      if (node instanceof SVGElement) return groupOf(node.ownerSVGElement ?? node);
      if (node.tagName === 'IMG') return node.complete && node.naturalWidth > 0 ? groupOf(node) : null;
      if (node.tagName === 'CANVAS') return groupOf(node);
      return null;
    };
    for (let y = step / 2; y < H; y += step) {
      for (let x = step / 2; x < W; x += step) {
        total += 1;
        for (const node of document.elementsFromPoint(x, y)) {
          if (node === document.documentElement || node === document.body || node.id === 'ui') continue;
          const style = getComputedStyle(node);
          if (style.visibility === 'hidden' || Number(style.opacity) < 0.5) continue;
          const picture = pictureOf(node);
          if (picture) {
            groups.set(picture, (groups.get(picture) ?? 0) + 1);
            break;
          }
          const backing = backingOf(node);
          if (backing === 'picture') {
            groups.set(groupOf(node), (groups.get(groupOf(node)) ?? 0) + 1);
            break;
          }
          if (backing === 'flat') {
            flat += 1;
            break;
          }
        }
      }
    }
    // The live fighter's canvas reaches past its box so a swung weapon is never
    // cut; where that canvas is see-through it covers nothing. One frame of it
    // is drawn and read back, and words count as covered by it only where it
    // is painted.
    const stage = window.__bf?.game?.screens?.top?.stage;
    const stageCanvas = stage?.host?.isConnected ? stage.host.querySelector('canvas.bf-stage-canvas') : null;
    let stagePainted = null;
    if (stageCanvas && stageCanvas.width > 0 && stageCanvas.height > 0) {
      stage.moved = true;
      stage.render();
      const copy = document.createElement('canvas');
      copy.width = stageCanvas.width;
      copy.height = stageCanvas.height;
      const context = copy.getContext('2d');
      context.drawImage(stageCanvas, 0, 0);
      const pixels = context.getImageData(0, 0, copy.width, copy.height);
      const rect = stageCanvas.getBoundingClientRect();
      const sx = pixels.width / rect.width;
      const sy = pixels.height / rect.height;
      stagePainted = (box) => {
        for (let y = box.top; y <= box.bottom; y += 2) {
          for (let x = box.left; x <= box.right; x += 2) {
            const px = Math.round((x - rect.left) * sx);
            const py = Math.round((y - rect.top) * sy);
            if (px < 0 || py < 0 || px >= pixels.width || py >= pixels.height) continue;
            if (pixels.data[(py * pixels.width + px) * 4 + 3] > 40) return true;
          }
        }
        return false;
      };
    }
    // Words: every line of text shows whole, inside its boxes and on top.
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const cut = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const words = text.textContent.trim();
      const owner = text.parentElement;
      if (!words || !owner || owner.closest('svg')) continue;
      const style = getComputedStyle(owner);
      if (style.visibility === 'hidden' || Number(style.opacity) < 0.5) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        if (line.width < 2 || line.height < 2) continue;
        // A scroller brings its words into view: past one, the line is judged
        // where the scroller shows it, and only boxes that clip can cut it.
        const at = { left: line.left, right: line.right, top: line.top, bottom: line.bottom };
        let clipped = false;
        let scrolledAway = false;
        let hiddenAway = false;
        for (let box = owner; box && box !== document.body; box = box.parentElement) {
          const boxStyle = getComputedStyle(box);
          if (boxStyle.display === 'none' || Number(boxStyle.opacity) === 0) hiddenAway = true;
          const view = box.getBoundingClientRect();
          for (const [axis, low, high, from, to] of [[boxStyle.overflowX, 'left', 'right', view.left, view.right], [boxStyle.overflowY, 'top', 'bottom', view.top, view.bottom]]) {
            if (/(auto|scroll)/.test(axis)) {
              if (at[low] < from - 1 || at[high] > to + 1) scrolledAway = true;
              const size = at[high] - at[low];
              at[low] = Math.min(Math.max(at[low], from), Math.max(from, to - size));
              at[high] = at[low] + size;
            } else if (/(hidden|clip)/.test(axis) && (at[low] < from - 1 || at[high] > to + 1)) clipped = true;
          }
        }
        if (hiddenAway) break;
        if (at.left < -1 || at.top < -1 || at.right > W + 1 || at.bottom > H + 1) clipped = true;
        // The first thing drawn over the words' middle that is not see-through covers them.
        const middle = { x: (line.left + line.right) / 2, y: (line.top + line.bottom) / 2 };
        let cover = null;
        if (!scrolledAway && middle.x >= 0 && middle.x < W && middle.y >= 0 && middle.y < H) {
          for (const node of document.elementsFromPoint(middle.x, middle.y)) {
            if (node.contains(owner) || owner.contains(node)) break;
            const nodeStyle = getComputedStyle(node);
            if (nodeStyle.visibility === 'hidden' || Number(nodeStyle.opacity) < 0.5) continue;
            if (node === stageCanvas && stagePainted && !stagePainted(line)) continue;
            if (pictureOf(node) || backingOf(node)) {
              cover = node;
              break;
            }
          }
        }
        if (clipped) cut.push(`cut off: "${words.slice(0, 40)}"`);
        else if (cover) cut.push(`covered by ${cover.tagName.toLowerCase()}.${cover.classList[0] ?? ''}: "${words.slice(0, 40)}"`);
      }
    }
    for (const fault of [...new Set(cut)]) faults.push(`words ${fault}`);
    probe.remove();
    const numbers = { flat: flat / total, picture: Math.max(0, ...groups.values()) / total };
    if (W >= 1280 && H >= 720) {
      if (numbers.flat > 0.3) faults.push(`flat panels cover ${Math.round(numbers.flat * 100)}% of the window, over 30%`);
      if (numbers.picture < 0.5) faults.push(`the largest picture covers ${Math.round(numbers.picture * 100)}% of the window, under 50%`);
    }
    // Like tiles: more than six of one kind in view must each show a picture of their own.
    const shown = (node) => {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = node.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2 || rect.right <= 0 || rect.bottom <= 0 || rect.left >= W || rect.top >= H) return false;
      for (let clip = node.parentElement; clip && clip !== root; clip = clip.parentElement) {
        if (!/(auto|scroll|hidden)/.test(getComputedStyle(clip).overflowX + getComputedStyle(clip).overflowY)) continue;
        const view = clip.getBoundingClientRect();
        if (rect.bottom <= view.top + 1 || rect.top >= view.bottom - 1 || rect.right <= view.left + 1 || rect.left >= view.right - 1) return false;
      }
      return true;
    };
    // Only pictures that show count: a hidden drawing is no picture.
    const showing = (node) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const pictureSign = (node) => {
      const parts = [];
      if (node.tagName === 'IMG' && (node.currentSrc || node.src)) parts.push(`img:${(node.currentSrc || node.src).slice(-160)}:${getComputedStyle(node).filter}`);
      if (node instanceof SVGSVGElement) parts.push(`svg:${node.innerHTML}`);
      for (const image of node.querySelectorAll('img')) if ((image.currentSrc || image.src) && showing(image)) parts.push(`img:${(image.currentSrc || image.src).slice(-160)}:${getComputedStyle(image).filter}`);
      for (const svg of node.querySelectorAll('svg')) if (!svg.ownerSVGElement && showing(svg)) parts.push(`svg:${svg.innerHTML.length}:${svg.innerHTML}`);
      for (const part of [node, ...node.querySelectorAll('*')]) {
        const image = getComputedStyle(part).backgroundImage;
        if (/url\(/.test(image) && showing(part)) parts.push(`bg:${image.slice(-160)}`);
      }
      return parts.join('|');
    };
    let likeMost = 0;
    for (const parent of [root, ...root.querySelectorAll('*')]) {
      // The shapes inside a drawing are its picture, and the steps of a meter
      // are one bar, not tiles.
      if (parent instanceof SVGElement || parent.matches('progress, [data-bar], [role="meter"], [role="progressbar"]')) continue;
      const kinds = new Map();
      const names = new Map();
      // Like tiles look alike: siblings of one tag and one size, whatever their class.
      for (const child of parent.children) {
        if (!shown(child)) continue;
        const box = child.getBoundingClientRect();
        if (box.width < 24 || box.height < 24) continue;
        const size = `${child.tagName} ${Math.round(box.width / 4) * 4}x${Math.round(box.height / 4) * 4}`;
        kinds.set(size, [...(kinds.get(size) ?? []), child]);
        if (!names.has(size)) names.set(size, `${child.tagName}.${child.classList[0] ?? ''}`);
      }
      for (const [kind, list] of kinds) {
        likeMost = Math.max(likeMost, list.length);
        if (list.length <= 6) continue;
        const signs = list.map(pictureSign);
        if (signs.some((sign) => !sign) || new Set(signs).size < signs.length) {
          faults.push(`${list.length} like tiles (${names.get(kind)}) in view without a picture of their own each`);
        }
      }
    }
    numbers.likeTiles = likeMost;
    if (W <= 667 && H <= 390) {
      for (const bar of root.querySelectorAll('progress, [data-bar]')) {
        if (!shown(bar)) continue;
        const width = bar.getBoundingClientRect().width;
        if (width < 47.5) faults.push(`bar under 48px long: ${bar.className} ${Math.round(width)}px`);
      }
    }
    return { faults, numbers };
  }, { W: size.width, H: size.height });
}

/**
 * Read off the pixels of the pages of the offline modes, the trophy room, the
 * fighter page, the breaks, How To Play, pause, settings and the lesson offer:
 *   - every word that is not outlined has 4.5 to 1 contrast with the pixels
 *     drawn behind it (a picture of the page with every word made clear is
 *     sampled under the middle of each line of words, where the letters
 *     are; 90% of those pixels must pass);
 *   - no stretch of the window over 20% of it shows only the world behind the
 *     page: the page is pictured as it is and with all of it hidden but the
 *     world, and the largest rectangle where the two match is measured (on
 *     pause, what shows behind is the stopped fight, so it is not judged).
 * Animations are held still for both pictures so the world matches itself.
 */
async function pagePixels(page) {
  const mine = await page.evaluate(() => {
    const root = [...document.getElementById('ui').children].filter((child) => child.querySelector('button')).pop();
    if (!root?.matches('.bf-setup, .bf-trophy-room, .bf-fighter-page, .bf-leg-break, .bf-controls-page, .bf-pause, .bf-settings-screen, .bf-lesson-offer')) return false;
    root.dataset.pixels = '';
    return true;
  });
  if (!mine) return null;
  const hold = await page.addStyleTag({ content: '*, *::before, *::after { animation-play-state: paused !important; transition: none !important; }' });
  const shot = async (css) => {
    const tag = css ? await page.addStyleTag({ content: css }) : null;
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const picture = (await page.screenshot()).toString('base64');
    await tag?.evaluate((node) => node.remove());
    return picture;
  };
  const top = '#ui > [data-pixels]';
  const whole = await shot(null);
  const clear = await shot(`${top} * { -webkit-text-fill-color: transparent !important; -webkit-text-stroke-color: transparent !important; text-shadow: none !important; }`);
  const world = await shot(`${top} * { visibility: hidden !important; } ${top} .bf-scene, ${top} .bf-scene * { visibility: visible !important; }`);
  await hold.evaluate((node) => node.remove());
  await page.evaluate(() => document.querySelector('#ui > [data-pixels]')?.removeAttribute('data-pixels'));
  return page.evaluate(async ({ whole, clear, world }) => {
    const load = async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, canvas.width, canvas.height);
    };
    const [asIs, wordless, worldOnly] = await Promise.all([load(whole), load(clear), load(world)]);
    const faults = [];
    const root = [...document.getElementById('ui').children].filter((child) => child.querySelector('button')).pop();
    const scale = asIs.width / innerWidth;
    const lum = (r, g, b) => {
      const lin = (v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const parse = (color) => {
      const srgb = color.match(/color\(srgb ([^)]+)\)/);
      if (srgb) {
        const [r, g, b, a = 1] = srgb[1].split(/[ /]+/).filter(Boolean).map(Number);
        return { r: r * 255, g: g * 255, b: b * 255, a };
      }
      const m = color.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    // Words against what is drawn behind them, where they are drawn on top:
    // a word scrolled out of its box or under something else is not sampled.
    const probe = document.createElement('style');
    probe.textContent = '* { pointer-events: auto !important; }';
    document.head.appendChild(probe);
    let lowest = Infinity;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const words = text.textContent.trim();
      const node = text.parentElement;
      if (!words || !node || seen.has(node) || node.closest('[aria-hidden="true"], svg[role="img"]')) continue;
      const style = getComputedStyle(node);
      if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      if (style.webkitTextStrokeWidth && parseFloat(style.webkitTextStrokeWidth) >= 1.5) continue;
      const fg = parse(style.color);
      if (!fg || fg.a < 0.99) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const ratios = [];
      const fgLum = lum(fg.r, fg.g, fg.b);
      for (const rect of range.getClientRects()) {
        if (rect.width < 2 || rect.height < 2 || rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth) continue;
        // The letters sit in the middle of their line; above and below is the line's spare room.
        const top = rect.top + rect.height * 0.2;
        const bottom = rect.bottom - rect.height * 0.2;
        const step = Math.max(1, Math.min(rect.width, bottom - top) / 5);
        for (let y = top + step / 2; y < bottom; y += step) {
          for (let x = rect.left + step / 2; x < rect.right; x += step) {
            const over = document.elementFromPoint(x, y);
            if (!over || !(over === node || node.contains(over))) continue;
            const px = Math.min(wordless.width - 1, Math.max(0, Math.round(x * scale)));
            const py = Math.min(wordless.height - 1, Math.max(0, Math.round(y * scale)));
            const at = (py * wordless.width + px) * 4;
            const back = lum(wordless.data[at], wordless.data[at + 1], wordless.data[at + 2]);
            ratios.push((Math.max(fgLum, back) + 0.05) / (Math.min(fgLum, back) + 0.05));
          }
        }
      }
      if (!ratios.length) continue;
      seen.add(node);
      ratios.sort((a, b) => a - b);
      const ratio = ratios[Math.floor(ratios.length * 0.1)];
      lowest = Math.min(lowest, ratio);
      if (ratio < 4.5) faults.push(`words on the pixels behind them ${ratio.toFixed(2)}: "${words.slice(0, 30)}"`);
    }
    probe.remove();
    // The largest stretch where the page shows only its world.
    const cell = 16;
    const cols = Math.floor(innerWidth / cell);
    const rows = Math.floor(innerHeight / cell);
    const empty = Array.from({ length: rows }, (_, row) => Array.from({ length: cols }, (_, col) => {
      let most = 0;
      for (let y = row * cell; y < (row + 1) * cell; y += 2) {
        for (let x = col * cell; x < (col + 1) * cell; x += 2) {
          const at = (Math.round(y * scale) * asIs.width + Math.round(x * scale)) * 4;
          for (let c = 0; c < 3; c += 1) most = Math.max(most, Math.abs(asIs.data[at + c] - worldOnly.data[at + c]));
        }
      }
      return most < 24;
    }));
    let best = { area: 0 };
    const heights = new Array(cols).fill(0);
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) heights[col] = empty[row][col] ? heights[col] + 1 : 0;
      const stack = [];
      for (let col = 0; col <= cols; col += 1) {
        const h = col < cols ? heights[col] : 0;
        let start = col;
        while (stack.length && stack[stack.length - 1].h >= h) {
          const { h: tall, start: from } = stack.pop();
          const area = tall * (col - from);
          if (area > best.area) best = { area, left: from, right: col, bottom: row + 1, top: row + 1 - tall };
          start = from;
        }
        stack.push({ h, start });
      }
    }
    const share = best.area / (cols * rows);
    // Pause shows the fight it stopped: the fight is what is behind it, never an empty world.
    if (share > 0.2 && !root.matches('.bf-pause')) {
      faults.push(`an empty stretch of world covers ${Math.round(share * 100)}% of the window (x ${best.left * cell} to ${best.right * cell}, y ${best.top * cell} to ${best.bottom * cell})`);
    }
    return { faults, lowest: lowest === Infinity ? null : lowest, empty: share };
  }, { whole, clear, world });
}

/**
 * Arrows reach every enabled button: from the first focus, every button
 * reached is tried with all four arrows until nothing new turns up. A screen
 * may draw a button again as focus moves (the map's level card does); the
 * new one is known by its words and stands in for the old.
 */
/**
 * Sizes read off what is drawn, screen by screen: every stat bar on the
 * fighter and weapon boards is at least 48px long; every map stop is at least
 * 72px across at 1920x1080 (44px on phones, in between scaled to the
 * height), and there the islands' painted pixels cover at least half the
 * map's view.
 */
async function drawnSizes(page, size, screen) {
  return page.evaluate(async ({ screen, size }) => {
    const out = [];
    const shown = (node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    if (['fighter', 'weapon', 'onlinefighter', 'onlineweapon'].includes(screen)) {
      const bars = [...document.querySelectorAll('#ui .bf-hero-stat-track, #ui .bf-stat-track')].filter(shown);
      if (['fighter', 'weapon'].includes(screen) && bars.length === 0) out.push('no stat bars drawn');
      for (const bar of bars) {
        const width = bar.getBoundingClientRect().width;
        if (width < 48) out.push(`stat bar "${bar.getAttribute('aria-label') ?? bar.previousElementSibling?.textContent ?? ''}" is ${width.toFixed(0)}px long, under 48px`);
      }
    }
    // A market prize fills its tile: the drawn item spans most of the picture
    // box, and is thick enough to read (a sword is not a 1px line).
    if (screen === 'market') {
      const pictures = [...document.querySelectorAll('#ui .bf-shop-tile .bf-shop-picture')].filter(shown);
      if (pictures.length === 0) out.push('no market prizes drawn');
      await Promise.all(pictures.map((img) => img.decode().catch(() => undefined)));
      for (const img of pictures) {
        const box = img.parentElement.getBoundingClientRect();
        const side = Math.min(box.width, box.height);
        const drawn = img.getBoundingClientRect();
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(drawn.width));
        canvas.height = Math.max(1, Math.round(drawn.height));
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(img, 0, 0, canvas.width, canvas.height);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let left = canvas.width;
        let right = -1;
        let top = canvas.height;
        let bottom = -1;
        let solid = 0;
        for (let y = 0; y < canvas.height; y += 1) {
          for (let x = 0; x < canvas.width; x += 1) {
            if (data[(y * canvas.width + x) * 4 + 3] < 128) continue;
            solid += 1;
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
        }
        const name = img.closest('.bf-shop-tile')?.querySelector('.bf-shop-tile-name')?.textContent ?? '';
        const span = Math.max(right - left + 1, bottom - top + 1, 0);
        // Average thickness: the solid area over its length. An upright stick (the
        // old katana, staff and wand pictures) reads about a tenth of the tile; a
        // tipped, lit prize reads a sixth or more.
        const thick = span > 0 ? solid / span : 0;
        if (span < side * 0.62) out.push(`prize "${name}" spans ${span}px of its ${side.toFixed(0)}px tile, under 62%`);
        if (thick < Math.max(4, side * 0.14)) out.push(`prize "${name}" is ${thick.toFixed(1)}px thick on a ${side.toFixed(0)}px tile, too thin to read`);
      }
    }
    // At 1280 wide and up every star on a payout keeps its goal's words ("Win", "No lives lost", "Under 1:00").
    if (['results-done', 'resultslong'].includes(screen) && !size.phone && size.width >= 1280) {
      for (const words of document.querySelectorAll('#ui .bf-pip-words')) {
        if (!shown(words)) out.push(`star goal "${words.textContent}" has no words, only its icon`);
        else if (words.scrollWidth > words.clientWidth + 1) out.push(`star goal "${words.textContent}" is cut off`);
      }
    }
    if ((screen === 'map' || screen === 'mapcard') && document.querySelector('.bf-starfall .bf-world')) {
      const view = document.querySelector('.bf-map-view');
      const card = document.querySelector('.bf-level-card');
      if (card.scrollHeight > card.clientHeight + 1) out.push('Starfall fight details scroll');
      if (size.width >= 568 && view.scrollWidth > view.clientWidth + 1) out.push('Starfall route scrolls sideways');
      const nodes = [...view.querySelectorAll('.bf-node')];
      if (nodes.length !== 9) out.push(`Starfall shows ${nodes.length} levels`);
      for (const node of nodes) {
        const r = node.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (size.width >= 568 && hit?.closest('button') !== node) out.push(`Starfall level ${node.dataset.level} is covered`);
      }
      if (card.querySelectorAll('.bf-goal').length !== 3 || !card.querySelector('.bf-stage-hint')?.textContent) {
        out.push('Starfall is missing a goal or stage tip');
      }
    }
    if (screen === 'map' && document.querySelector('.bf-world')) {
      const floor = size.phone ? 44 : Math.max(44, 72 * (size.height / 1080));
      for (const node of document.querySelectorAll('.bf-world .bf-node')) {
        const rect = node.getBoundingClientRect();
        if (Math.min(rect.width, rect.height) < floor - 0.5) out.push(`map stop ${node.dataset.level} is ${rect.width.toFixed(0)}px, under ${floor.toFixed(0)}px`);
      }
      if (size.width === 1920 && size.height === 1080) {
        const view = document.querySelector('.bf-map-view').getBoundingClientRect();
        const scale = 0.25;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(view.width * scale);
        canvas.height = Math.round(view.height * scale);
        const context = canvas.getContext('2d');
        const islands = [...document.querySelectorAll('.bf-world .bf-island')];
        await Promise.all(islands.map((img) => img.decode().catch(() => undefined)));
        for (const img of islands) {
          const rect = img.getBoundingClientRect();
          context.drawImage(img, (rect.left - view.left) * scale, (rect.top - view.top) * scale, rect.width * scale, rect.height * scale);
        }
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let painted = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] > 40) painted += 1;
        const cover = painted / (canvas.width * canvas.height);
        if (cover < 0.5) out.push(`islands cover ${(cover * 100).toFixed(0)}% of the map, under 50%`);
      }
    }
    return out;
  }, { screen, size });
}

/**
 * Results are a show: one beat at a time owns the stage, then makes room.
 * At most one beat is large; no two beats overlap; a large beat's title and
 * number are big enough to read across the room (28px and 34px on a small
 * phone, 64px and 80px at 1920x1080); and at the end there is one row of
 * chips, on one line, clear of the buttons and the headline, with no beat
 * card left. Online, the gold you earned reads the same as your plate.
 */
async function showChecks(page, size, screen) {
  return page.evaluate(({ phone }) => {
    const out = [];
    const root = [...document.querySelectorAll('#ui .bf-show-screen')].filter((node) => !node.closest('.bf-leaving')).pop();
    if (!root) return out;
    const W = innerWidth;
    const H = innerHeight;
    const shown = (node) => {
      if (node.closest('.bf-show-leaving, .bf-show-chip-waiting')) return false;
      const style = getComputedStyle(node);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.05) return false;
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const name = (node) => node.dataset.beat ?? node.className.split(' ').find((part) => part.startsWith('bf-show-chip-')) ?? node.className.split(' ')[0];
    const overlap = (a, b, room = 2) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > room && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > room;
    const big = [...root.querySelectorAll('.bf-show-big')].filter(shown);
    if (big.length > 1) out.push(`${big.length} beats are large at once: ${big.map(name).join(', ')}`);
    // The headline says each thing once: a "Best:" line never repeats the score beside it.
    const said = [...root.querySelectorAll('.bf-show-head .bf-results-score > span, .bf-show-head .bf-results-best > span, .bf-show-head .bf-results-sub')]
      .filter(shown)
      .map((node) => node.textContent.trim().replace(/^best( [a-z]+)?:\s*/i, '').toLowerCase())
      .filter(Boolean);
    const twice = said.filter((text, index) => said.indexOf(text) !== index);
    if (twice.length > 0) out.push(`the headline says "${twice[0]}" twice`);
    const scale = Math.min(W / 1920, H / 1080);
    const titleFloor = phone ? 28 : Math.max(28, 64 * scale);
    const numberFloor = phone ? 34 : Math.max(34, 80 * scale);
    for (const beat of big) {
      const titles = beat.matches('.bf-show-head') ? [beat.querySelector('.bf-results-title')] : [...beat.querySelectorAll('.bf-show-title')];
      for (const title of titles.filter(Boolean).filter(shown)) {
        const px = parseFloat(getComputedStyle(title).fontSize);
        if (px < titleFloor - 0.5) out.push(`the ${name(beat)} beat's headline is ${px.toFixed(0)}px, under ${titleFloor.toFixed(0)}px`);
      }
      for (const number of [...beat.querySelectorAll('.bf-show-num')].filter(shown)) {
        const px = parseFloat(getComputedStyle(number).fontSize);
        if (px < numberFloor - 0.5) out.push(`the ${name(beat)} beat's number is ${px.toFixed(0)}px, under ${numberFloor.toFixed(0)}px`);
      }
    }
    // Beats: the headline, the card on stage, and each chip.
    const head = [...root.querySelectorAll('.bf-show-head')].filter(shown);
    const cards = [...root.querySelectorAll('.bf-show-card')].filter(shown);
    const chips = [...root.querySelectorAll('.bf-show-chips > .bf-show-chip')].filter(shown);
    const beats = [...head, ...cards, ...chips];
    for (let i = 0; i < beats.length; i += 1) {
      for (let j = i + 1; j < beats.length; j += 1) {
        // Cards lean a little, so their corners get a few pixels of room.
        if (overlap(beats[i].getBoundingClientRect(), beats[j].getBoundingClientRect(), 6)) out.push(`beats overlap: ${name(beats[i])} and ${name(beats[j])}`);
      }
    }
    const rows = [...root.querySelectorAll('.bf-show-chips')];
    const ended = rows.some((row) => row.dataset.done !== undefined);
    if (ended) {
      if (rows.length !== 1) out.push(`the end shows ${rows.length} rows of chips`);
      if (cards.length) out.push(`the end still shows ${cards.length} beat card${cards.length === 1 ? '' : 's'}`);
      const tops = chips.map((chip) => chip.getBoundingClientRect());
      if (tops.length) {
        const tallest = Math.max(...tops.map((rect) => rect.height));
        const spread = Math.max(...tops.map((rect) => rect.top + rect.height / 2)) - Math.min(...tops.map((rect) => rect.top + rect.height / 2));
        if (spread > tallest / 2) out.push(`the chips wrap onto ${Math.round(spread / tallest) + 1} lines`);
        for (const chip of tops) if (chip.left < -1 || chip.right > W + 1 || chip.bottom > H + 1) out.push('a chip is off the screen');
      }
      for (const chip of chips) {
        const words = chip.textContent.trim().split(/\s+/).filter((word) => /[a-z]{2,}/i.test(word));
        if (words.length > 2) out.push(`a chip reads like a sentence: "${words.join(' ').slice(0, 30)}"`);
      }
      const buttons = [...root.querySelectorAll('.bf-results-actions button, .bf-vs-actions button')].filter(shown);
      if (!buttons.length) out.push('the end has no buttons');
      for (const chip of chips) {
        for (const other of [...buttons, ...head]) {
          if (overlap(chip.getBoundingClientRect(), other.getBoundingClientRect())) out.push(`chip ${name(chip)} overlaps ${other.textContent.trim().slice(0, 20) || name(other)}`);
        }
      }
      // Online: the gold you earned at rest is the gold on your plate.
      const plate = root.querySelector('.bf-vs-you');
      if (plate) {
        const values = [...plate.querySelectorAll('.bf-vs-chip')].map((chip) => chip.getAttribute('aria-label') ?? '');
        const onPlate = Number((values.find((text) => text.endsWith('gold')) ?? '').replace(/[^0-9]/g, ''));
        const earned = Number((root.querySelector('.bf-show-chip-loot')?.textContent ?? '').replace(/[^0-9]/g, ''));
        if (onPlate !== earned) out.push(`you earned ${earned} but your plate says ${onPlate} gold`);
      }
    }
    return out;
  }, { phone: size.phone });
}

/**
 * Every live fighter's drawing on this screen: how tall each fighter stands,
 * and whether the drawing is cut by an edge (its canvas, or a box that clips
 * it) anywhere inside the window. One frame is drawn and read back.
 */
async function stageChecks(page, size, screen) {
  // The moves each screen's fighters make: a team's victory loop, or each way the results' fighter answers a beat.
  const coop = ['coopresults', 'cooplose'].includes(screen);
  const sweep = coop ? [[null, 3]] : screen === 'results' ? [['cheer', 1.1], ['hop', 1], ['dance', 1.8], ['cheer', 1.4], [null, 2.8]] : null;
  const read = await page.evaluate((sweep) => {
    const stage = window.__bf.game.screens.top?.stage;
    if (!stage?.fighters?.length || !stage.host?.isConnected) return null;
    const canvas = stage.host.querySelector('canvas.bf-stage-canvas');
    if (!canvas || canvas.getClientRects().length === 0) return null;
    const grab = () => {
      stage.moved = true;
      stage.render();
      const copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext('2d');
      context.drawImage(canvas, 0, 0);
      return context.getImageData(0, 0, copy.width, copy.height);
    };
    const rect = canvas.getBoundingClientRect();
    const full = grab();
    const sx = full.width / rect.width;
    const sy = full.height / rect.height;
    const alpha = (x, y) => full.data[(Math.min(full.height - 1, Math.max(0, Math.round(y))) * full.width + Math.min(full.width - 1, Math.max(0, Math.round(x)))) * 4 + 3];
    // The box the drawing is seen through: the canvas, cut by any box that clips it, and the window.
    let view = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    const cutBy = { left: 'its canvas', top: 'its canvas', right: 'its canvas', bottom: 'its canvas' };
    for (let node = canvas.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (!/(hidden|clip|auto|scroll)/.test(style.overflowX + style.overflowY)) continue;
      const box = node.getBoundingClientRect();
      for (const side of ['left', 'top']) if (box[side] > view[side]) { view[side] = box[side]; cutBy[side] = node.className.split(' ')[0]; }
      for (const side of ['right', 'bottom']) if (box[side] < view[side]) { view[side] = box[side]; cutBy[side] = node.className.split(' ')[0]; }
    }
    const cuts = [];
    const sides = {
      left: view.left > 1 ? Array.from({ length: 60 }, (_, i) => [view.left + 1, view.top + ((i + 0.5) / 60) * (view.bottom - view.top)]) : [],
      right: view.right < innerWidth - 1 ? Array.from({ length: 60 }, (_, i) => [view.right - 1, view.top + ((i + 0.5) / 60) * (view.bottom - view.top)]) : [],
      top: view.top > 1 ? Array.from({ length: 60 }, (_, i) => [view.left + ((i + 0.5) / 60) * (view.right - view.left), view.top + 1]) : [],
      bottom: view.bottom < innerHeight - 1 ? Array.from({ length: 60 }, (_, i) => [view.left + ((i + 0.5) / 60) * (view.right - view.left), view.bottom - 1]) : [],
    };
    for (const [side, points] of Object.entries(sides)) {
      const painted = points.filter(([x, y]) => alpha((x - rect.left) * sx, (y - rect.top) * sy) > 40).length;
      if (painted >= 2) cuts.push(`${side} (${cutBy[side]})`);
    }
    // Each fighter alone, without plinths: the rows it paints.
    const heights = [];
    for (const fighter of stage.fighters) {
      for (const other of stage.fighters) {
        other.holder.visible = other === fighter;
        if (other.plinth) other.plinth.visible = false;
      }
      if (stage.buddy) stage.buddy.holder.visible = false;
      const image = grab();
      let top = -1;
      let bottom = -1;
      for (let y = 0; y < image.height; y += 1) {
        for (let x = 0; x < image.width; x += 2) {
          if (image.data[(y * image.width + x) * 4 + 3] > 40) {
            if (top < 0) top = y;
            bottom = y;
            break;
          }
        }
      }
      heights.push(top < 0 ? 0 : (Math.min(innerHeight, rect.top + bottom / sy) - Math.max(0, rect.top + top / sy)) / innerHeight);
    }
    for (const fighter of stage.fighters) {
      fighter.holder.visible = true;
      if (fighter.plinth) fighter.plinth.visible = true;
    }
    if (stage.buddy) stage.buddy.holder.visible = true;
    // Fighters stand whole inside the window through every move they make: a weapon held out at the
    // end of a team's row, or a hop with the weapon up, may not run off the screen's side or top. The
    // canvas draws past its box, so the window's own edge (or the canvas's, if that is nearer) is
    // where such a cut shows.
    let past = null;
    if (sweep) {
      past = {};
      for (const [act, seconds] of sweep) {
       const name = act ?? 'pose';
       past[name] = { left: 0, right: 0, top: 0 };
       if (act) stage.play(act, 0, seconds);
       for (let frame = 0; frame < Math.round(seconds * 60); frame += 1) {
        stage.update(1 / 60);
        if (frame % 2 !== 0) continue;
        const image = grab();
        const painted = (x, y) => image.data[(y * image.width + x) * 4 + 3] > 40;
        const toX = (px) => Math.round((px - rect.left) * sx);
        const toY = (py) => Math.round((py - rect.top) * sy);
        const rows = [Math.max(0, toY(0)), Math.min(image.height - 1, toY(innerHeight))];
        const cols = [Math.max(0, toX(0)), Math.min(image.width - 1, toX(innerWidth))];
        const at = past[name];
        for (let x = 0; x <= Math.min(image.width - 1, Math.max(1, toX(2))); x += 1) {
          for (let y = rows[0]; y <= rows[1]; y += 2) if (painted(x, y)) { at.left = Math.max(at.left, Math.round(2 - (rect.left + x / sx)), x <= 1 && rect.left > 0 ? 1 : 0); break; }
        }
        for (let x = image.width - 1; x >= Math.max(0, Math.min(image.width - 2, toX(innerWidth - 2))); x -= 1) {
          for (let y = rows[0]; y <= rows[1]; y += 2) if (painted(x, y)) { at.right = Math.max(at.right, Math.round(rect.left + x / sx - (innerWidth - 2)), x >= image.width - 2 && rect.right < innerWidth ? 1 : 0); break; }
        }
        for (let y = 0; y <= Math.min(image.height - 1, Math.max(1, toY(2))); y += 1) {
          for (let x = cols[0]; x <= cols[1]; x += 2) if (painted(x, y)) { at.top = Math.max(at.top, Math.round(2 - (rect.top + y / sy)), y <= 1 && rect.top > 0 ? 1 : 0); break; }
        }
       }
      }
    }
    stage.moved = true;
    stage.render();
    return { cuts, heights, past };
  }, sweep);
  if (!read) return [];
  const found = read.cuts.map((side) => `the live fighters' drawing is cut at its ${side} edge`);
  // Online co-op: the whole team large, at least 45% of the height on a big screen and 40% on a phone.
  if (coop) {
    const floor = size.phone ? 0.4 : 0.45;
    const small = read.heights.filter((height) => height < floor);
    if (small.length) found.push(`co-op fighters stand ${read.heights.map((height) => `${Math.round(height * 100)}%`).join(', ')} of the height, under ${Math.round(floor * 100)}%`);
  }
  for (const [act, sides] of Object.entries(read.past ?? {})) {
    for (const [side, over] of Object.entries(sides)) {
      if (over > 0) found.push(coop ? `a co-op fighter runs ${over}px off the window's ${side} edge during the victory` : `the fighter runs ${over}px off the window's ${side} edge during ${act === 'pose' ? 'its pose' : `a ${act}`}`);
    }
  }
  return found;
}

/**
 * Nothing at the front door is grey or flat: a locked hub card shows its own
 * picture, dimmed, and a locked fighter or weapon tile shows a dark shape.
 * Read from the screen's pixels: no locked card or tile is one flat colour
 * over more than 80% of its area, and a locked card's picture keeps colour.
 */
async function lockedLooks(page, size, screen) {
  const boxes = await page.evaluate(() => [...document.querySelectorAll('#ui .bf-mode-locked, #ui .bf-tile-locked')]
    .filter((node) => !node.closest('.bf-leaving') && node.getClientRects().length > 0)
    // A card under something else (an overlay such as pause) is not what the player sees.
    .filter((node) => {
      const rect = node.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(hit && node.contains(hit));
    })
    .map((node) => {
      const rect = node.getBoundingClientRect();
      const art = node.querySelector('.bf-mode-art')?.getBoundingClientRect();
      return { card: node.matches('.bf-mode-locked'), what: node.dataset.mode ?? node.getAttribute('aria-label') ?? node.className, x: rect.left, y: rect.top, width: rect.width, height: rect.height,
        art: art ? { x: art.left - rect.left, y: art.top - rect.top, width: art.width, height: art.height } : null };
    })
    .filter((box) => box.width > 8 && box.height > 8 && box.x >= 0 && box.y >= 0 && box.x + box.width <= innerWidth && box.y + box.height <= innerHeight));
  const found = [];
  for (const box of boxes) {
    const shot = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
    const look = await page.evaluate(async ({ png, art, cssWidth }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      // Screen pixels per CSS pixel (2 on a phone).
      const dpr = width / cssWidth;
      const buckets = new Map();
      let total = 0;
      let chroma = 0;
      let artPixels = 0;
      for (let y = 1; y < height - 1; y += 1) {
        for (let x = 1; x < width - 1; x += 1) {
          const i = (y * width + x) * 4;
          // Eight levels a channel: a gradient or a dimmed picture spreads over many; a flat box sits in one.
          const key = ((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5);
          buckets.set(key, (buckets.get(key) ?? 0) + 1);
          total += 1;
          if (!art) continue;
          const cx = x / dpr;
          const cy = y / dpr;
          if (cx >= art.x && cx < art.x + art.width && cy >= art.y && cy < art.y + art.height) {
            chroma += Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
            artPixels += 1;
          }
        }
      }
      return { flat: Math.max(...buckets.values()) / total, chroma: artPixels ? chroma / artPixels : null };
    }, { png: shot.toString('base64'), art: box.art, cssWidth: box.width });
    if (look.flat > 0.8) found.push(`locked ${box.card ? 'card' : 'tile'} "${box.what}" is one flat colour over ${Math.round(look.flat * 100)}% of it`);
    if (box.card && look.chroma !== null && look.chroma < 20) found.push(`locked card "${box.what}" is grey (colour ${look.chroma.toFixed(0)} of 255)`);
  }
  return found;
}

/**
 * Words on a card are never covered: no two pieces of text on one card
 * (a chip, a name, a line, a lock's words) overlap each other.
 */
async function cardWords(page) {
  return page.evaluate(() => {
    const out = [];
    const cards = [...document.querySelectorAll('#ui .bf-mode-card, #ui .bf-vs-plate, #ui .bf-show-card, #ui .bf-tile, #ui .bf-coop-name')].filter((node) => !node.closest('.bf-leaving, .bf-show-leaving') && node.getClientRects().length > 0);
    for (const card of cards) {
      const pieces = [];
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (!text.textContent.trim()) continue;
        const style = getComputedStyle(text.parentElement);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.05) continue;
        // A text's line box can be taller than its letters (tight line heights): each piece is
        // clipped to its own element's box, which is where its letters are drawn.
        const box = text.parentElement.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const line of range.getClientRects()) {
          const rect = { left: Math.max(line.left, box.left), right: Math.min(line.right, box.right), top: Math.max(line.top, box.top), bottom: Math.min(line.bottom, box.bottom) };
          rect.height = rect.bottom - rect.top;
          if (rect.right - rect.left > 0 && rect.height > 0) pieces.push({ owner: text.parentElement, words: text.textContent.trim(), rect });
        }
      }
      // A badge drawn over a card's picture (a lock) must not sit on its words either.
      for (const badge of card.querySelectorAll('.bf-mode-lock-badge')) {
        const rect = badge.getBoundingClientRect();
        if (rect.width > 0) pieces.push({ owner: badge, words: 'lock badge', rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height } });
      }
      // Every word inside its card: a card cuts off whatever reaches past its edge.
      const edge = card.getBoundingClientRect();
      for (const piece of pieces) {
        const full = piece.owner.getBoundingClientRect();
        if (full.left < edge.left - 1 || full.right > edge.right + 1 || full.top < edge.top - 1 || full.bottom > edge.bottom + 1) out.push(`card words cut off by the card's edge: "${piece.words.slice(0, 20)}"`);
      }
      for (let i = 0; i < pieces.length; i += 1) {
        for (let j = i + 1; j < pieces.length; j += 1) {
          const a = pieces[i];
          const b = pieces[j];
          if (a.owner === b.owner) continue;
          const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
          const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
          // Line boxes of stacked lines touch; real cover is a few pixels into the letters.
          if (w > 2 && h > Math.min(a.rect.height, b.rect.height) * 0.25) out.push(`card words covered: "${a.words.slice(0, 16)}" and "${b.words.slice(0, 16)}"`);
        }
      }
    }
    return [...new Set(out)];
  });
}

/**
 * The hub hero's weapon is never drawn behind a card: every weapon in the
 * hero's hand, 600 frames each of cheers and a dance, and wherever the
 * weapon reaches over a card, the hero's drawing is on top there.
 */
async function heroWeaponCheck(page) {
  return page.evaluate(async () => {
    const top = window.__bf.game.screens.top;
    const stage = top?.stage;
    const fighter = stage?.fighters?.[0];
    if (!fighter) return ['no hub hero to check'];
    const { WEAPONS } = await import('/bigfight/src/data/weapons.ts');
    const { heroFor } = await import('/bigfight/src/ui/heroMemory.ts');
    const cards = [...document.querySelectorAll('#ui .bf-mode-card')].filter((card) => !card.closest('.bf-leaving')).map((card) => ({ id: card.dataset.mode, rect: card.getBoundingClientRect() }));
    const canvas = stage.host.querySelector('canvas');
    const out = [];
    let over = 0;
    const fidget = fighter.fidget;
    fighter.fidget = false;
    canvas.style.pointerEvents = 'auto';
    try {
      for (const weapon of WEAPONS) {
        stage.setWeapon(weapon.id);
        // The new weapon's room around the fighter is made on the next draw.
        stage.render();
        for (let frame = 0; frame < 600; frame += 1) {
          if (frame === 0 || frame === 420) stage.play('cheer');
          if (frame === 150) stage.play('dance', 0, 3.2);
          stage.update(1 / 60);
          const view = canvas.getBoundingClientRect();
          for (const point of stage.weaponPoints()) {
            const card = cards.find(({ rect }) => point.x > rect.left + 1 && point.x < rect.right - 1 && point.y > rect.top + 1 && point.y < rect.bottom - 1);
            if (!card) continue;
            over += 1;
            if (point.x < view.left || point.x > view.right || point.y < view.top || point.y > view.bottom) {
              out.push(`the ${weapon.id} is cut at the edge of its drawing over the ${card.id} card`);
              continue;
            }
            const hit = document.elementFromPoint(point.x, point.y);
            if (hit && !hit.closest('.bf-hub-hero')) out.push(`the ${weapon.id} slips behind the ${card.id} card`);
          }
        }
      }
      // Only the weapon may cross onto a card: drawn without it, the hero and its plinth
      // leave every card clear, standing and through a dance.
      stage.setWeapon(null);
      stage.render();
      for (let frame = 0; frame < 300; frame += 1) {
        if (frame === 0) stage.play('dance', 0, 3.2);
        stage.update(1 / 60);
        // Every second frame: a dance's arm crosses for only a few frames at a time.
        if (frame % 2 !== 0) continue;
        stage.moved = true;
        stage.render();
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const context = copy.getContext('2d');
        context.drawImage(canvas, 0, 0);
        const view = canvas.getBoundingClientRect();
        const sx = copy.width / view.width;
        const sy = copy.height / view.height;
        for (const card of cards) {
          const left = Math.max(view.left, card.rect.left + 2);
          const right = Math.min(view.right, card.rect.right - 2);
          const top = Math.max(view.top, card.rect.top + 2);
          const bottom = Math.min(view.bottom, card.rect.bottom - 2);
          if (right <= left || bottom <= top) continue;
          const { data } = context.getImageData(Math.floor((left - view.left) * sx), Math.floor((top - view.top) * sy), Math.max(1, Math.floor((right - left) * sx)), Math.max(1, Math.floor((bottom - top) * sy)));
          let painted = 0;
          for (let i = 3; i < data.length; i += 4) if (data[i] > 40) painted += 1;
          if (painted > 20) out.push(`the hero's body or plinth is drawn over the ${card.id} card`);
        }
      }
    } finally {
      canvas.style.pointerEvents = '';
      fighter.fidget = fidget;
      stage.setWeapon(heroFor(window.__bf.game.save).weaponId);
      stage.render();
    }
    window.__heroWeaponOver = over;
    return [...new Set(out)];
  });
}

async function keyboardWalk(page) {
  const found = await page.evaluate(() => {
    const root = [...document.getElementById('ui').children].filter((child) => child.querySelector('button')).pop();
    // A locked map stop is off the road the arrows walk (the road ends at the
    // next level, then FIGHT!); it is pressable only so a tap can say how to open it.
    const buttons = [...root.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetWidth > 0 && getComputedStyle(b).visibility !== 'hidden' && !b.matches('.bf-world .bf-node[aria-disabled="true"]'));
    const name = (b) => (b.getAttribute('aria-label') || b.textContent).trim();
    window.__walkNames = buttons.map(name);
    window.__walkFind = (walk) => {
      const tagged = document.querySelector(`[data-walk="${walk}"]`);
      if (tagged) return tagged;
      const again = [...root.querySelectorAll('button:not([data-walk])')].find((b) => name(b) === window.__walkNames[Number(walk)]);
      if (again) again.dataset.walk = walk;
      return again ?? null;
    };
    window.__walkOf = (node) => {
      if (!(node instanceof HTMLButtonElement)) return null;
      if (node.dataset.walk === undefined) {
        const walk = window.__walkNames.indexOf(name(node));
        if (walk < 0 || document.querySelector(`[data-walk="${walk}"]`)) return null;
        node.dataset.walk = String(walk);
      }
      return node.dataset.walk;
    };
    buttons.forEach((b, i) => (b.dataset.walk = String(i)));
    document.activeElement?.blur?.();
    return buttons.length;
  });
  return page.evaluate((found) => {
  const press = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true }));
  const focused = () => window.__walkOf(document.activeElement);
  const focus = (walk) => window.__walkFind(walk)?.focus();
  // The first arrow puts focus on the screen's main button.
  press('ArrowRight');
  const first = focused();
  const reached = new Set(first === null ? [] : [first]);
  const queue = [...reached];
  const mapStart = document.querySelector('.bf-node-selected')?.dataset.level;
  const reverse = { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft', ArrowUp: 'ArrowDown', ArrowDown: 'ArrowUp' };
  while (queue.length > 0) {
    const from = queue.shift();
    for (const arrow of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      focus(from);
      press(arrow);
      // Crossing worlds replaces every stop. Walk back along the same road
      // before exploring the remaining buttons of the original map.
      if (mapStart && !document.querySelector(`.bf-node[data-level="${mapStart}"]`)) {
        press(reverse[arrow]);
        if (focused() !== from) return ['cannot return to the same stop after crossing worlds'];
      }
      const at = focused();
      if (at !== null && !reached.has(at)) {
        reached.add(at);
        queue.push(at);
      }
    }
  }
  const faults = [];
  if (first === null) faults.push('no button takes focus from the arrows');
  else if (reached.size < found) {
    const missing = window.__walkNames.filter((_, walk) => !reached.has(String(walk))).map((words) => words.slice(0, 40) || '(a button with no words)');
    faults.push(`keyboard cannot reach: ${missing.join(' | ')}`);
  }
  document.querySelectorAll('[data-walk]').forEach((b) => delete b.dataset.walk);
  delete window.__walkNames;
  delete window.__walkFind;
  delete window.__walkOf;
  document.activeElement?.blur?.();
  return faults;
  }, found);
}

/** A key press as the game reads it (by code), down and up. */
async function key(page, code) {
  await page.evaluate((code) => {
    const name = code === 'Space' ? ' ' : code;
    window.dispatchEvent(new KeyboardEvent('keydown', { code, key: name, bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code, key: name, bubbles: true, cancelable: true }));
  }, code);
}

/** Counts screen changes (push, pop or replace, each counted once however it nests). */
async function countNavigations(page) {
  await page.evaluate(() => {
    const screens = window.__bf.game.screens;
    if (!screens.__counted) {
      screens.__counted = true;
      screens.__depth = 0;
      for (const method of ['push', 'pop', 'replace']) {
        const original = screens[method].bind(screens);
        screens[method] = (...rest) => {
          if (screens.__depth === 0) screens.__navs += 1;
          screens.__depth += 1;
          try {
            return original(...rest);
          } finally {
            screens.__depth -= 1;
          }
        };
      }
    }
    screens.__navs = 0;
  });
  return async () => page.evaluate(() => window.__bf.game.screens.__navs);
}

/** One Esc press, then a few frames for screens that read it in update(). */
async function escapeOnce(page) {
  const navs = await countNavigations(page);
  await page.evaluate(() => {
    document.activeElement?.blur?.();
    window.__backPresses = 0;
    if (window.__backCounter) return;
    window.__backCounter = true;
    document.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      if (button && (button.dataset.back !== undefined || button.textContent.trim() === '◀')) window.__backPresses += 1;
    }, { capture: true });
  });
  await key(page, 'Escape');
  await page.waitForTimeout(400);
  return { navs: await navs(), backPresses: await page.evaluate(() => window.__backPresses) };
}

async function clickText(page, text) {
  const found = await page.evaluate((text) => {
    const button = [...document.querySelectorAll('#ui button')].find((b) => b.textContent.trim() === text && b.offsetWidth > 0);
    button?.click();
    return Boolean(button);
  }, text);
  if (!found) throw new Error(`no button "${text}"`);
}

/**
 * Presses through what the pictures cannot show: a locked mode cannot be
 * started by click or key, a mode with no route draws no card, the save
 * backup copies and loads and refuses a damaged code, and every level prize
 * stays readable, even after advancing to the next fighter selection.
 */
async function runFlows(size) {
  const checks = [
    ['hub', hubFlow],
    ...(size.touch ? [['quick-taps', quickTapFlow]] : []),
    ['backup', backupFlow],
    ['results', resultsFlow],
    ['map', mapFlow],
    ['starfall', starfallFlow],
    ['market', marketFlow],
    ['rescues', rescueFlow],
    ...['quick', 'road', 'endless', 'bossRush', 'launch', 'wild'].map((mode) => [mode, (page) => offlineFlow(page, mode)]),
    ['lesson-learn', (page) => lessonFlow(page, true)],
    ['lesson-skip', (page) => lessonFlow(page, false)],
    ['progress-pages', progressPagesFlow],
    ['lesson-floor', lessonFloorFlow],
    ['launch-miss', missedLaunchFlow],
    ['road-rematch', roadRematchFlow],
    ['trophy-count', trophyCountFlow],
    ['prize-claim', prizeClaimFlow],
    ['prize-leave', prizeLeaveFlow],
    ['prize-reload', prizeReloadFlow],
    ['prize-double', prizeDoubleFlow],
    ['still-poses', stillPosesFlow],
    ['arrive-whole', arriveWholeFlow],
    ['press-sounds', pressSoundsFlow],
    ...['chest', 'board', 'level', 'look', 'break'].map((walk) => [`motion-${walk}`, (page, found) => motionFlow(page, walk, found)]),
    ['motion-react', reactFlow],
    ['handover', handoverFlow],
    ['show-motion', (page, found) => showMotionFlow(page, found, size)],
  ];
  for (const [name, flow] of checks) {
    if (args.has('--flow') && !args.get('--flow').split(',').includes(name)) continue;
    const state = name === 'hub' || name.startsWith('lesson') || name === 'show-motion' ? 'fresh' : ['results', 'map', 'market'].includes(name) ? 'mid' : 'all';
    const found = [];
    let evidence;
    browser = await launchBrowser();
    try {
      const { page } = await openPage(size, state);
      evidence = await flow(page, found);
    } catch (error) {
      found.push(error.stack ?? error.message);
    } finally {
      await browser.close();
    }
    for (const fault of found) faults.push(`${size.name} ${name}: ${fault}`);
    report.push({ tag: name, evidence, summary: `${name.padEnd(10)} ${found.length === 0 ? 'pass' : `${found.length} faults`}` });
  }
}

/** A whole tap can happen between updates. Exercise the browser's pointer and touch events together. */
async function quickTapFlow(page, found) {
  await page.evaluate(() => window.__bf.flow.startLevel(window.__bf.game, 1, 'volt', 'rustyPistol'));
  await waitForFight(page);
  await page.waitForFunction(() => document.querySelector('.tc-pause')?.getBoundingClientRect().width > 0);
  const buttons = await page.evaluate(() => {
    const game = window.__bf.game;
    game.stop();
    game.input.update();
    return [...document.querySelectorAll('#touch [data-touch-block]')].map((button) => {
      const box = button.getBoundingClientRect();
      return { id: button.dataset.touchBlock, x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
  });
  if (buttons.length !== 4) throw new Error(`Expected four touch buttons, found ${buttons.length}`);
  const samples = {};
  for (const { id, x, y } of buttons) {
    await page.touchscreen.tap(x, y);
    const steps = await page.evaluate(() => {
      const { input } = window.__bf.game;
      return [0, 1].map(() => {
        input.update();
        return ['attack', 'jump', 'weapon', 'pause'].filter((key) => input.state[key + 'Pressed']);
      });
    });
    samples[id] = steps;
    if (steps[0].length !== 1 || steps[0][0] !== id || steps[1].length) found.push(`${id} tap: expected one press, got ${JSON.stringify(steps)}`);
  }
  return samples;
}

async function waitForFight(page) {
  await page.waitForFunction(() => window.__bf.game.screens.top instanceof window.__bf.GameplayScreen, null, { timeout: 6000 });
  await page.evaluate(() => window.__menuWarmup);
}

/** Results are a show: Space (a confirm) finishes it at once; a second Space covers a screen that only steps. */
async function finishResults(page) {
  await page.waitForFunction(() => document.querySelector('.bf-results-screen'));
  await key(page, 'Space');
  if (!(await page.evaluate(() => [...document.querySelectorAll('.bf-show-chips, .bf-rs-chips')].some((row) => row.dataset.done !== undefined)))) await key(page, 'Space');
  await page.waitForFunction(() => [...document.querySelectorAll('.bf-show-chips, .bf-rs-chips')].some((row) => row.dataset.done !== undefined));
  await page.locator('.bf-results-actions button').first().waitFor();
}

/** Step the real match. Ring-outs shorten menu tests; practice uses the regular player intents. */
async function driveOfflineFight(page, mode) {
  await page.evaluate(async () => {
    const { game, GameplayScreen } = window.__bf;
    const { WINDUP_FRAMES } = await import('/bigfight/src/match/practice.ts');
    const screen = game.screens.top;
    if (!(screen instanceof GameplayScreen)) throw new Error('No fight on screen');
    const previous = screen.opts.onOutcome;
    const drive = { screen, windup: WINDUP_FRAMES, outcome: null };
    window.__menuDrive = drive;
    screen.opts.onOutcome = (outcome) => {
      drive.outcome = outcome;
      previous(outcome);
    };
  });
  for (let chunk = 0; chunk < 25; chunk++) {
    const outcome = await page.evaluate((mode) => {
      const { game } = window.__bf;
      const drive = window.__menuDrive;
      const { screen, windup } = drive;
      const input = game.input.state;
      const neutral = { moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false,
        attackPressed: false, attackHeld: false, weaponPressed: false, weaponHeld: false, pausePressed: false };
      const me = screen.players[0];
      for (let i = 0; i < 120 && !drive.outcome; i++) {
        Object.assign(input, neutral);
        const state = screen.matchState;
        if (mode === 'lesson' || mode === 'launch') {
          const bag = screen.practiceBag;
          const dx = bag.body.pos.x - me.body.pos.x;
          const dy = bag.body.pos.y - me.body.pos.y;
          const frame = state.fightFrames + 1;
          input.aimX = Math.sign(dx);
          if (mode === 'launch') {
            input.moveX = Math.max(-1, Math.min(1, (dx - 1.14) * 2.2));
            input.jumpPressed = input.jumpHeld = frame > windup && Math.abs(dx) < 7 && dy > 1.8 && frame % 13 === 0;
            input.attackPressed = input.attackHeld = frame % 4 === 1 && dx > 0 && dx < 1.95 && Math.abs(dy) < 1.6;
          } else {
            const step = state.practice.lessonStep;
            const ready = state.fightFrames - state.practice.lessonSince >= 28;
            if (step === 0) input.moveX = 1;
            else if (step === 1 && ready) input.jumpPressed = me.body.grounded || (me.jumpsUsed === 1 && me.body.vel.y < 5);
            else if (step >= 2 && ready) {
              input.moveX = Math.max(-1, Math.min(1, (dx - Math.sign(dx) * 1.25) * 2.2));
              if (Math.abs(dx) < 1.92 && me.body.grounded) {
                input.attackPressed = step !== 3 && frame % 4 === 1;
                input.weaponPressed = step === 3 && frame % 4 === 1;
              }
            }
          }
        } else if (state.fightFrames > 0) {
          const fall = (fighter) => { if (fighter?.alive) fighter.body.pos.y = -100; };
          if (mode === 'road-rematch' || (mode === 'endless' && state.wavesCleared > 0)) fall(me);
          else if (mode !== 'launch-miss') {
            screen.players.slice(1).filter((player) => player.teamId !== me.teamId).forEach(fall);
            screen.mobs.forEach(fall);
            fall(screen.boss);
          }
        }
        screen.update(game, 1 / 60);
      }
      Object.assign(input, neutral);
      if (drive.outcome) delete window.__menuDrive;
      return drive.outcome;
    }, mode);
    if (outcome) return outcome;
  }
  throw new Error(`Fight did not finish: ${mode}`);
}

async function offlineFlow(page, mode) {
  const notes = [];
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  await page.evaluate(async () => {
    const { game, flow } = window.__bf;
    const { masteryClaimId, masteryLevel } = await import('/bigfight/src/progress/mastery.ts');
    game.stop();
    const warm = game.renderer.warmUp.bind(game.renderer);
    game.renderer.warmUp = (...args) => (window.__menuWarmup = warm(...args));
    game.save.wild = [];
    for (const [id, xp] of Object.entries(game.save.mastery)) {
      for (let level = 2; level <= masteryLevel(xp); level++) game.save.claimed.push(masteryClaimId(id, level));
    }
    game.persist();
    flow.goModeSelect(game);
  });
  const before = await page.evaluate(() => structuredClone(window.__bf.game.save));
  await page.locator(`[data-mode="${mode}"]`).click();
  await page.locator(`[data-setup="${mode}"]`).waitFor();
  notes.push('hub → setup');
  if (mode === 'quick' || mode === 'endless') await page.locator('[data-pick="cavern"]').click();
  if (mode === 'quick') {
    await page.locator('[data-option="cpu"] [data-pick="2"]').click();
    await page.locator('[data-option="stocks"] [data-pick="2"]').click();
  }
  if (mode === 'wild') await page.locator('[data-pick="smashHour"]').click();
  await clickText(page, 'PICK FIGHTER ▶');
  await page.locator('[data-tile-id="volt"]').click();
  await page.keyboard.press('Escape');
  await page.locator(`[data-setup="${mode}"]`).waitFor();
  if (mode === 'quick' || mode === 'endless') assert(await page.locator('[data-pick="cavern"]').getAttribute('aria-pressed') === 'true', 'Back lost the stage');
  await clickText(page, 'PICK FIGHTER ▶');
  assert(await page.locator('[data-tile-id="volt"]').evaluate((node) => node.classList.contains('bf-tile-selected')), 'Back lost the fighter');
  await clickText(page, 'PICK WEAPON ▶');
  await page.locator('[data-tile-id="thunderHammer"]').click();
  await page.keyboard.press('Escape');
  await clickText(page, 'PICK WEAPON ▶');
  assert(await page.locator('[data-tile-id="thunderHammer"]').evaluate((node) => node.classList.contains('bf-tile-selected')), 'Back lost the weapon');
  await clickText(page, 'FIGHT! ▶');
  await waitForFight(page);
  const readMatch = () => page.evaluate(() => structuredClone(window.__bf.game.screens.top.match));
  const first = await readMatch();
  assert(first.players[0].characterId === 'volt' && first.players[0].weaponId === 'thunderHammer', 'Wrong local loadout');
  if (mode === 'quick') assert(first.stageId === 'cavern' && first.stocks === 2 && first.players[1].cpuLevel === 2, 'Wrong Quick Battle picks');
  if (mode === 'endless') assert(first.level.stageId === 'cavern' && first.rules.endless, 'Wrong Endless Waves picks');
  if (mode === 'wild') assert(first.stageId === 'cavern' && first.rules.startDamage === 120, 'Wrong Wild Fight rule');
  const outcomes = [];
  const fights = mode === 'road' ? 6 : mode === 'bossRush' ? 8 : 1;
  for (let leg = 0; leg < fights; leg++) {
    const outcome = await driveOfflineFight(page, mode);
    assert(outcome.mode === mode, `Started ${outcome.mode} instead of ${mode}`);
    outcomes.push({ won: outcome.won, gold: outcome.goldEarned, materials: outcome.materialsEarned, frames: outcome.stats.frames,
      waves: outcome.wave, distance: outcome.distanceX10 });
    await page.waitForFunction(() => document.querySelector('.bf-leg-break, .bf-results-screen'));
    if (await page.locator('.bf-results-screen').count()) break;
    assert(await page.locator('.bf-leg-break').innerText().then((text) => text.includes('UP NEXT') || text.includes('Up next')), 'Missing between-fight card');
    await clickText(page, 'NEXT FIGHT ▶');
    await waitForFight(page);
  }
  assert(outcomes.length === fights, 'Wrong number of fights');
  const finished = await page.evaluate(() => {
    const { game } = window.__bf;
    const { header, payouts } = game.screens.top.options;
    return { header, payouts, save: structuredClone(game.save), stored: JSON.parse(localStorage.getItem('bigfight_save_v1')) };
  });
  assert(finished.header.mode === mode && finished.header.characterId === 'volt', 'Wrong results header');
  assert(finished.payouts.some(({ kind }) => kind === 'xp'), 'Missing real fight XP payout');
  assert(finished.save.stats.fights === before.stats.fights + 1, 'Fight was not banked exactly once');
  assert(finished.stored.stats.fights === finished.save.stats.fights, 'Fight was not written to storage');
  const sumGold = finished.payouts.reduce((total, payout) => total + (payout.kind === 'gold' ? payout.amount : payout.gold ?? 0), 0);
  assert(finished.save.gold - before.gold === sumGold, 'Gold on the results does not match the save');
  for (const [material, held] of Object.entries(before.materials)) {
    const paid = finished.payouts.reduce((sum, payout) => sum + (payout.materials?.[material] ?? 0), 0);
    const pickedUp = outcomes.reduce((sum, outcome) => sum + (outcome.materials[material] ?? 0), 0);
    assert(finished.stored.materials[material] - held === paid && paid === pickedUp, `Missing ${material} from the fight`);
  }
  if (mode === 'quick') assert(finished.header.summary?.newBest
    && finished.header.summary?.best === 'Best: 1 win in a row' && finished.stored.records.quickBest === 1, 'Quick Battle streak did not bank');
  if (mode === 'wild') assert(finished.stored.wild.includes('smashHour') && finished.payouts.some(({ kind }) => kind === 'wild'), 'Wild win did not bank');
  for (const id of ['road', 'endless', 'launch']) {
    if (mode === id) assert(finished.stored.records[id].volt > 0, `No ${mode} record banked`);
  }
  if (mode === 'bossRush') assert(finished.stored.records.bossRushFrames > 0 && finished.stored.records.bossRushBest === fights, 'Boss Rush record did not bank');
  await finishResults(page);
  // The fight's points are one chip: on their own, or with the level they reached.
  assert(await page.locator('.bf-rs-chips .bf-rs-chip-level:not(.bf-rs-chip-waiting)').count() === 1, 'Results did not show the payout');
  const resultsPicture = join(out, `flow-${mode}-results.png`);
  await page.evaluate(() => {
    const { game } = window.__bf;
    for (let i = 0; i < 40; i++) game.screens.update(1 / 60);
    game.screens.render(0);
  });
  await page.waitForTimeout(440);
  await page.screenshot({ path: resultsPicture });
  // The retry button reads AGAIN after a win and TRY AGAIN after a loss: an Endless run always ends on a loss.
  const retried = await page.evaluate(() => {
    const again = document.querySelector('#ui .bf-results-again');
    again?.click();
    return Boolean(again);
  });
  assert(retried, 'No retry button on the results');
  await waitForFight(page);
  assert(JSON.stringify(await readMatch()) === JSON.stringify(first), 'Retry did not start the same match');
  await page.evaluate(() => {
    const { game } = window.__bf;
    game.input.state.pausePressed = true;
    game.screens.update(1 / 60);
    game.input.state.pausePressed = false;
  });
  await page.locator('.bf-pause').waitFor();
  // Esc is consumed before it can reopen Pause in the same update.
  await page.evaluate(() => {
    const { game } = window.__bf;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true, cancelable: true }));
    game.input.update();
    game.screens.update(1 / 60);
    document.body.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape', bubbles: true, cancelable: true }));
  });
  assert(!(await page.locator('.bf-pause').count()), 'Escape reopened Pause');
  await page.evaluate(() => {
    const { game } = window.__bf;
    game.input.state.pausePressed = true;
    game.screens.update(1 / 60);
    game.input.state.pausePressed = false;
  });
  await clickText(page, 'CONTROLS');
  assert(await page.locator('.bf-controls-page').count(), 'Pause did not open Controls');
  if (mode === 'quick') await padPress(page, 1);
  else await page.keyboard.press('Escape');
  assert(await page.locator('.bf-pause').count() && !(await page.locator('.bf-controls-page').count()), 'Controls back did not stop on Pause');
  if (mode === 'quick') {
    await padPress(page, 0);
    assert(await page.locator('.bf-pause [data-menu-first]').evaluate((node) => node === document.activeElement),
      'Controller did not focus Resume first');
    await padPress(page, 0);
    assert(!(await page.locator('.bf-pause').count()), 'Controller could not resume the fight');
    await page.evaluate(() => {
      const { game } = window.__bf;
      game.input.state.pausePressed = true;
      game.screens.update(1 / 60);
      game.input.state.pausePressed = false;
    });
  }
  await clickText(page, 'SETTINGS');
  await page.locator('.bf-settings-screen').waitFor();
  await page.keyboard.press('Escape');
  await clickText(page, 'QUIT FIGHT');
  await page.locator('.bf-hub').waitFor();
  const still = await page.evaluate(() => window.__bf.game.save.stats.fights);
  assert(still === finished.save.stats.fights, 'Quitting Retry banked another fight');

  // Finish again, then press the mode's own MENU button from Results.
  await page.locator(`[data-mode="${mode}"]`).click();
  await clickText(page, 'PICK FIGHTER ▶');
  await clickText(page, 'PICK WEAPON ▶');
  if (mode === 'launch') await page.locator('[data-tile-id="thunderHammer"]').click();
  await clickText(page, 'FIGHT! ▶');
  await waitForFight(page);
  for (let leg = 0; leg < outcomes.length; leg++) {
    await driveOfflineFight(page, mode);
    await page.waitForFunction(() => document.querySelector('.bf-leg-break, .bf-results-screen'));
    if (await page.locator('.bf-results-screen').count()) break;
    await clickText(page, 'NEXT FIGHT ▶');
    await waitForFight(page);
  }
  await finishResults(page);
  await clickText(page, 'MENU');
  await page.locator('.bf-hub').waitFor();
  notes.push(`fighter → weapon → fight × ${outcomes.length} → payouts → retry → pause → hub`);
  return { notes, first, outcomes, header: finished.header, payouts: finished.payouts, records: finished.stored.records,
    stats: finished.stored.stats, wild: finished.stored.wild, resultsPicture };
}

async function padPress(page, button) {
  await page.evaluate((button) => {
    const { game } = window.__bf;
    const previous = game.input.pad.source;
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { index: 0, id: 'Test controller', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    game.input.pad.source = () => [pad];
    game.input.update();
    buttons[button] = { pressed: true, value: 1 };
    game.input.update();
    game.screens.update(1 / 60);
    buttons[button] = { pressed: false, value: 0 };
    game.input.update();
    game.input.pad.source = previous;
  }, button);
}

async function lessonFlow(page, learn) {
  await page.evaluate(() => {
    const { game, flow } = window.__bf;
    game.stop();
    const warm = game.renderer.warmUp.bind(game.renderer);
    game.renderer.warmUp = (...args) => (window.__menuWarmup = warm(...args));
    flow.goTitle(game);
  });
  await clickText(page, 'PLAY');
  await page.locator('.bf-lesson-offer').waitFor();
  let outcome;
  if (learn) {
    await clickText(page, 'LEARN TO FIGHT');
    await waitForFight(page);
    outcome = await driveOfflineFight(page, 'lesson');
    if (!outcome.won || !outcome.lesson) throw new Error('Did not finish the lesson');
  } else await clickText(page, 'SKIP');
  await page.locator('.bf-hub').waitFor();
  if (!(await page.evaluate(() => JSON.parse(localStorage.getItem('bigfight_save_v1')).lessonDone))) throw new Error('Lesson flag was not saved');
  await page.locator('.bf-mode-screen .bf-back').click();
  await clickText(page, 'PLAY');
  await page.locator('.bf-hub').waitFor();
  await page.locator('button[aria-label="Settings"]').click();
  await clickText(page, 'PLAY THE LESSON AGAIN');
  await waitForFight(page);
  return { offered: true, learned: learn, stored: true, nextPlay: 'hub', settings: 'lesson fight', outcome };
}

async function progressPagesFlow(page) {
  await page.evaluate(() => window.__bf.flow.goModeSelect(window.__bf.game));
  await page.locator('button[aria-label^="Stars "]').click();
  await page.locator('.bf-map-screen').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('button[aria-label^="Trophies "]').click();
  if (await page.locator('.bf-trophy').count() !== 42) throw new Error('Missing trophies');
  if (!(await page.locator('.bf-trophy-earned').count()) || !(await page.locator('.bf-trophy.bf-page-locked').count())) {
    throw new Error('The board does not show both earned and locked trophies');
  }
  await page.keyboard.press('Escape');
  await page.locator('button[aria-label^="Fighters"]').click();
  await page.locator('[data-tile-id="volt"]').click();
  await clickText(page, 'SEE FIGHTER ▶');
  await page.locator('.bf-fighter-page').waitFor();
  const intro = page.locator('.bf-fighter-page .bf-topbar button', { hasText: 'INTRO' });
  await intro.click();
  await page.locator('[data-intro="volt"] .bf-intro-hero canvas').waitFor();
  await page.keyboard.press('Escape');
  if (!(await intro.evaluate(button => button === document.activeElement))) throw new Error('Intro lost fighter page focus');
  const look = page.locator('.bf-look:not([aria-disabled="true"])').nth(1);
  await look.click();
  const selected = await look.getAttribute('data-pick');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bigfight_save_v1')).skins.volt);
  if (saved !== selected || await look.getAttribute('aria-pressed') !== 'true') throw new Error('Look did not save');
  await page.keyboard.press('Escape');
  await clickText(page, 'SEE FIGHTER ▶');
  if (await look.getAttribute('aria-pressed') !== 'true') throw new Error('Coming back lost the selected look');
  return { stars: 'campaign map', trophies: 42, fighter: 'volt', selected, saved };
}

async function openOfflineTest(page, mode) {
  await page.evaluate(() => {
    const { game, flow } = window.__bf;
    game.stop();
    const warm = game.renderer.warmUp.bind(game.renderer);
    game.renderer.warmUp = (...args) => (window.__menuWarmup = warm(...args));
    if (game.save.lessonDone) flow.goModeSelect(game);
    else flow.goLessonOffer(game);
  });
  if (mode === 'lesson') {
    await clickText(page, 'LEARN TO FIGHT');
  } else {
    if (await page.locator('.bf-lesson-offer').count()) await clickText(page, 'SKIP');
    await page.locator(`[data-mode="${mode}"]`).click();
    await clickText(page, 'PICK FIGHTER ▶');
    await clickText(page, 'PICK WEAPON ▶');
    await clickText(page, 'FIGHT! ▶');
  }
  await waitForFight(page);
}

async function missedLaunchFlow(page) {
  await openOfflineTest(page, 'launch');
  const before = await page.evaluate(() => window.__bf.game.save.stats.wins);
  const outcome = await driveOfflineFight(page, 'launch-miss');
  await finishResults(page);
  const result = await page.evaluate(() => {
    const { game } = window.__bf;
    return { header: game.screens.top.options.header, wins: game.save.stats.wins };
  });
  if (outcome.distanceX10 !== 0 || result.header.won || result.wins !== before
    || result.header.summary?.score !== '0.0 m' || !result.header.summary.note.includes('The bag did not fly')) {
    throw new Error('No-throw result needs a zero score and a kind miss line');
  }
  return result.header;
}

async function roadRematchFlow(page) {
  await openOfflineTest(page, 'road');
  const outcome = await driveOfflineFight(page, 'road-rematch');
  if (outcome.won) throw new Error('Expected a lost road fight');
  const card = page.locator('.bf-leg-break');
  await card.waitFor();
  const words = await card.innerText();
  const starting = await page.evaluate(() => window.__bf.game.screens.top.info.stocks);
  if (!/rematch/i.test(words) || !words.toLowerCase().includes(`start with ${starting} lives`) || starting <= 0 || /lives left/i.test(words)) {
    throw new Error('Road rematch does not show the lives for the new attempt');
  }
  await clickText(page, 'TRY AGAIN ▶');
  await waitForFight(page);
  if (await page.evaluate(() => window.__bf.game.screens.top.localStocksLeft) !== starting) {
    throw new Error('Road rematch starts with a different life count');
  }
  return { words, starting };
}

async function trophyCountFlow(page) {
  await page.evaluate(() => {
    const { game, flow } = window.__bf;
    game.save.levelsBeaten = 4;
    game.save.medals = {};
    flow.goModeSelect(game);
  });
  await page.locator('button[aria-label^="Trophies "]').click();
  const story = await page.locator('.bf-trophy-row[data-row="story"]').innerText();
  const records = await page.locator('.bf-trophy-row[data-row="score"]').textContent();
  if (!story.toLowerCase().includes('2 of 6') || !story.includes('75 gold')) throw new Error('Trophy row needs its earned count and prize');
  if (!records.includes('25 m') || !records.includes('60 m')) throw new Error('Launch trophies need metres');
  // A full row: its prize is the seventh piece on the shelf, and pressing it pays once.
  await page.evaluate(() => {
    const { game, flow } = window.__bf;
    game.save.levelsBeaten = 16;
    game.save.medals = { 1: { clear: true, noKo: true, fast: true, bestFrames: 0 } };
    game.save.claimed = game.save.claimed.filter((id) => id !== 'row:story');
    flow.goModeSelect(game);
  });
  await page.locator('button[aria-label^="Trophies "]').click();
  const gold = () => page.evaluate(() => window.__bf.game.save.gold);
  const before = await gold();
  await page.locator('.bf-trophy-row[data-row="story"] .bf-shelf-prize [data-prize="story"]').click();
  // Any press skips the prize's show; the prize was already paid.
  await page.locator('.bf-cer-catch').click();
  const paid = (await gold()) - before;
  if (paid !== 75) throw new Error(`A row prize pays 75 gold, paid ${paid}`);
  if (!(await page.evaluate(() => window.__bf.game.save.claimed.includes('row:story')))) throw new Error('A claimed row prize must be saved');
  const claimed = page.locator('.bf-trophy-row[data-row="story"] .bf-shelf-prize.bf-prize-claimed');
  if (await claimed.count() !== 1 || !(await claimed.innerText()).includes('OPENED!')) throw new Error('A claimed prize must look claimed');
  if (await page.locator('[data-prize="story"]').count() !== 0) throw new Error('A claimed prize must not be pressable again');
  await claimed.click();
  if ((await gold()) !== before + 75) throw new Error('A row prize must pay only once');
  return { story, records, paid };
}

// ---- A prize is a moment: banked first, then shown, and any press skips ----

/** The save as it is stored, read back the way the game reads it. */
function storedSave(page) {
  return page.evaluate(async () => {
    const { loadSave } = await import('/bigfight/src/core/save.ts');
    const save = loadSave();
    return { gold: save.gold, claimed: save.claimed };
  });
}

/** The trophy room open with the story row's chest ready (and the board's look too, when `board`). */
async function openPrizes(page, board = false) {
  await page.evaluate(async (board) => {
    const { game, flow } = window.__bf;
    const { TROPHY_ROWS, rowClaimId } = await import('/bigfight/src/data/trophies.ts');
    game.save.claimed = board
      ? TROPHY_ROWS.map(({ id }) => rowClaimId(id))
      : game.save.claimed.filter((id) => id !== 'row:story' && id !== 'trophy:board');
    if (board) game.save.claimed = game.save.claimed.filter((id) => id !== 'trophy:board');
    game.persist();
    flow.goModeSelect(game);
  }, board);
  await page.locator('button[aria-label^="Trophies "]').click();
  if (board) {
    // The look waits on the last page of the board.
    for (let i = 0; i < 12 && !await page.locator('[data-prize="board"]').isVisible(); i += 1) {
      await page.locator('.bf-room-pager button').last().click();
      await page.waitForTimeout(80);
    }
  }
}

/** Times the next show from the moment its layer appears to the moment it goes. */
async function timeShows(page) {
  await page.evaluate(() => {
    const times = window.__prizeShows = [];
    new MutationObserver(() => {
      const on = !!document.querySelector('.bf-cer-layer');
      const last = times[times.length - 1];
      if (on && (!last || last.end)) times.push({ start: performance.now() });
      if (!on && last && !last.end) last.end = performance.now();
    }).observe(document.getElementById('ui'), { childList: true });
  });
}

async function prizeClaimFlow(page, found) {
  await openPrizes(page);
  await timeShows(page);
  const before = await storedSave(page);
  await page.locator(CHEST).click();
  const banked = await storedSave(page);
  if (await page.locator('.bf-cer-layer').count() !== 1) found.push('a chest opens with no show');
  if (banked.gold !== before.gold + 75 || !banked.claimed.includes('row:story')) found.push(`the chest's gold is not stored before its show (${before.gold} to ${banked.gold})`);
  await page.waitForFunction(() => !document.querySelector('.bf-cer-layer'), null, { timeout: 4000 });
  if (await page.locator('.bf-trophy-row[data-row="story"] .bf-prize-claimed').count() !== 1) found.push('the chest does not look opened after its show');
  const counter = await page.evaluate(() => document.querySelector('.bf-trophy-room [aria-label^="Gold"], .bf-trophy-room .bf-hub-counter')?.textContent ?? '');
  // The board's look, worn with the win pose, the second prize.
  await openPrizes(page, true);
  const boardBefore = await storedSave(page);
  await page.locator('[data-prize="board"]').click();
  const boardBanked = await storedSave(page);
  if (!boardBanked.claimed.includes('trophy:board')) found.push('the board look is not stored before its show');
  if (boardBanked.gold !== boardBefore.gold) found.push('the board look changed the gold');
  await page.waitForFunction(() => !document.querySelector('.bf-cer-layer'), null, { timeout: 4000 });
  if (await page.locator('.bf-trophy-room .bf-star-live canvas').count() !== 1) found.push('the board look is not shown worn after its show');
  const shows = await page.evaluate(() => window.__prizeShows.map(({ start, end }) => Math.round(end - start)));
  for (const ms of shows) if (!(ms < 3000)) found.push(`a prize show lasted ${ms} ms, 3 s or more`);
  if (shows.length !== 2) found.push(`expected 2 prize shows, saw ${shows.length}`);
  return { shows, counter: counter.trim(), gold: [before.gold, banked.gold] };
}

async function prizeLeaveFlow(page, found) {
  // Esc in the middle of a show skips it; a second Esc leaves the room.
  await openPrizes(page);
  const before = await storedSave(page);
  await page.locator(CHEST).click();
  await page.waitForTimeout(500);
  await key(page, 'Escape');
  if (await page.locator('.bf-cer-layer').count() !== 0) found.push('Esc did not skip the show');
  if (await page.locator('.bf-trophy-room').count() !== 1) found.push('the first Esc left the room instead of skipping the show');
  await key(page, 'Escape');
  await page.waitForTimeout(400);
  if (await page.locator('.bf-trophy-room:not(.bf-leaving)').count() !== 0) found.push('the second Esc did not leave the room');
  const left = await storedSave(page);
  if (left.gold !== before.gold + 75 || !left.claimed.includes('row:story')) found.push('leaving mid-show lost the chest');
  // Pulled away in the middle of a show by the game itself.
  await openPrizes(page, true);
  await page.locator('[data-prize="board"]').click();
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__bf.flow.goModeSelect(window.__bf.game));
  await page.waitForTimeout(600);
  if (await page.locator('.bf-cer-layer').count() !== 0) found.push('a show stays up after its page is gone');
  if (await page.locator('.bf-star-live').count() !== 0) found.push('the worn look stays after its page is gone');
  const gone = await storedSave(page);
  if (!gone.claimed.includes('trophy:board')) found.push('leaving mid-show lost the board look');
  return { gold: [before.gold, left.gold], board: gone.claimed.includes('trophy:board') };
}

async function prizeReloadFlow(page, found) {
  page.reloadExpected = true;
  await openPrizes(page);
  const before = await storedSave(page);
  await page.locator(CHEST).click();
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 30000 });
  const after = await storedSave(page);
  if (after.gold !== before.gold + 75) found.push(`reloading mid-show: gold ${before.gold} became ${after.gold}, not +75`);
  if (after.claimed.filter((id) => id === 'row:story').length !== 1) found.push('reloading mid-show: the chest is not stored as opened once');
  await page.evaluate(() => window.__bf.flow.goModeSelect(window.__bf.game));
  await page.locator('button[aria-label^="Trophies "]').click();
  if (await page.locator(CHEST).count() !== 0) found.push('after a reload the chest can be opened again');
  // A level shown on the fighter page is marked seen before its show, so a reload does not show it twice.
  const shownTwice = await page.evaluate(async () => {
    localStorage.removeItem('bigfight_seen_v1');
    const memory = await import('/bigfight/src/ui/prizeMemory.ts');
    const { game } = window.__bf;
    memory.seenLevel(game.save, 'volt');
    const seen = JSON.parse(localStorage.getItem('bigfight_seen_v1'));
    seen.levels.volt = 1;
    localStorage.setItem('bigfight_seen_v1', JSON.stringify(seen));
    const { FighterPageScreen } = await import('/bigfight/src/screens/FighterPageScreen.ts');
    game.screens.replace(new FighterPageScreen('volt', () => {}));
    await new Promise((done) => setTimeout(done, 500));
    const during = !!document.querySelector('.bf-cer-layer');
    return { during, level: JSON.parse(localStorage.getItem('bigfight_seen_v1')).levels.volt };
  });
  if (!shownTwice.during) found.push('a level gained shows no moment on the fighter page');
  if (!(shownTwice.level > 1)) found.push('a level is not marked seen before its show');
  await page.reload();
  await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 30000 });
  const again = await page.evaluate(async () => {
    const { FighterPageScreen } = await import('/bigfight/src/screens/FighterPageScreen.ts');
    window.__bf.game.screens.replace(new FighterPageScreen('volt', () => {}));
    await new Promise((done) => setTimeout(done, 500));
    return !!document.querySelector('.bf-cer-layer');
  });
  if (again) found.push('after a reload the same level shows again');
  return { gold: [before.gold, after.gold], level: shownTwice.level };
}

async function prizeDoubleFlow(page, found) {
  await openPrizes(page);
  const before = await storedSave(page);
  await page.locator(CHEST).dblclick();
  await key(page, 'Enter');
  await key(page, 'Enter');
  await page.waitForFunction(() => !document.querySelector('.bf-cer-layer'), null, { timeout: 4000 });
  await page.locator('.bf-trophy-row[data-row="story"] .bf-prize-claimed').click();
  const after = await storedSave(page);
  if (after.gold !== before.gold + 75) found.push(`a double press paid ${after.gold - before.gold} gold, not 75`);
  if (after.claimed.filter((id) => id === 'row:story').length !== 1) found.push('a double press stored the chest more than once');
  await openPrizes(page, true);
  const board = page.locator('[data-prize="board"]');
  await board.dblclick();
  await page.waitForFunction(() => !document.querySelector('.bf-cer-layer'), null, { timeout: 4000 });
  const end = await storedSave(page);
  if (end.claimed.filter((id) => id === 'trophy:board').length !== 1) found.push('a double press stored the board look more than once');
  return { gold: [before.gold, after.gold] };
}

async function lessonFloorFlow(page) {
  const ends = [];
  for (const x of [-8, 0, 8]) {
    await page.evaluate(() => {
      const { game, flow } = window.__bf;
      game.save.lessonDone = false;
      flow.goLessonOffer(game);
    });
    await openOfflineTest(page, 'lesson');
    const sample = await page.evaluate((x) => {
      const { game } = window.__bf;
      const screen = game.screens.top;
      const player = screen.players[0];
      const state = screen.matchState.practice;
      const bag = screen.practiceBag;
      const touch = document.getElementById('touch');
      const touchMode = game.input.isTouch;
      const hasLedge = screen.stage.colliders.oneWays.length > 0;
      player.body.pos.x = x;
      const held = new Set();
      const buttons = new Map();
      for (const name of ['jump', 'attack', 'weapon']) {
        const box = touch.querySelector(`[data-touch-block="${name}"]`).getBoundingClientRect();
        buttons.set(name, [box.x + box.width / 2, box.y + box.height / 2]);
      }
      const key = (code, on) => {
        if (held.has(code) === on) return;
        if (on) held.add(code);
        else held.delete(code);
        document.body.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
      };
      const pointer = (type, id, [clientX, clientY]) => touch.dispatchEvent(new PointerEvent(type, {
        pointerType: 'touch', pointerId: id, clientX, clientY, bubbles: true, cancelable: true,
      }));
      let moving = false;
      const stick = [120, innerHeight - 85];
      const control = (move, jump, attack, weapon) => {
        if (!touchMode) {
          key('KeyA', move < 0);
          key('KeyD', move > 0);
          key('Space', jump);
          key('KeyJ', attack);
          key('KeyK', weapon);
          return;
        }
        if (move !== 0 && !moving) {
          moving = true;
          pointer('pointerdown', 1, stick);
        }
        if (move !== 0) pointer('pointermove', 1, [stick[0] + move * 52, stick[1]]);
        else if (moving) {
          moving = false;
          pointer('pointerup', 1, stick);
        }
        [['jump', jump], ['attack', attack], ['weapon', weapon]].forEach(([name, on], index) => {
          if (held.has(name) === on) return;
          if (on) held.add(name);
          else held.delete(name);
          pointer(on ? 'pointerdown' : 'pointerup', index + 2, buttons.get(name));
        });
      };
      let landing;
      let attackCue = '';
      let weaponCue = '';
      for (let frame = 0; frame < 1600 && !screen.practiceResultSent; frame++) {
        const step = state.lessonStep;
        const since = screen.matchState.fightFrames - state.lessonSince;
        const dx = bag.body.pos.x - player.body.pos.x;
        const ready = since >= 28;
        if (step === 0) control(x > 0 ? -1 : 1, false, false, false);
        else if (step === 1 && ready) control(0, frame % 5 === 0 && (player.body.grounded || (player.jumpsUsed === 1 && player.body.vel.y < 5)), false, false);
        else if (step >= 2 && step < 5 && ready) {
          if (step === 2 && player.body.grounded && !landing) landing = [player.body.pos.x, player.body.pos.y, bag.body.pos.y];
          if (step === 2) attackCue = document.querySelector('.bf-coach-controls')?.textContent ?? '';
          if (step === 3) weaponCue = document.querySelector('.bf-coach-controls')?.textContent ?? '';
          const near = Math.abs(dx) < 1.72 && player.body.grounded;
          const move = Math.abs(dx) > 1.22 || player.facing !== Math.sign(dx) ? Math.sign(dx) : 0;
          control(move, false, near && step !== 3 && frame % 6 === 0, near && step === 3 && frame % 6 === 0);
        } else control(0, false, false, false);
        game.input.update();
        screen.update(game, 1 / 60);
      }
      control(0, false, false, false);
      return { x, touchMode, hasLedge, landing, attackCue, weaponCue, done: state.lessonStep === 5 && screen.practiceResultSent,
        step: state.lessonStep, final: [player.body.pos.x, player.body.pos.y, bag.body.pos.x, bag.body.pos.y] };
    }, x);
    if (!sample.done || sample.hasLedge || !sample.landing || Math.abs(sample.landing[1] - sample.landing[2]) > 0.12) {
      throw new Error(`Lesson did not finish from the same floor at ${x}: ${JSON.stringify(sample)}`);
    }
    const attack = sample.touchMode ? 'ATTACK' : 'LEFT CLICK';
    const weapon = sample.touchMode ? 'WEAPON' : 'RIGHT CLICK';
    if (!sample.attackCue.includes(attack) || !sample.weaponCue.includes(weapon)) {
      throw new Error(`Lesson needs named buttons: ${JSON.stringify(sample)}`);
    }
    await page.locator('.bf-hub').waitFor({ timeout: 5000 });
    ends.push(sample);
  }
  return ends;
}

async function captureLooks(size) {
  const { context, page } = await openPage(size, 'all');
  try {
    const looks = await page.evaluate(async () => {
      const { game, data } = window.__bf;
      const { skinsForCharacter } = await import('/bigfight/src/data/skins.ts');
      game.stop();
      const warm = game.renderer.warmUp.bind(game.renderer);
      game.renderer.warmUp = () => (window.__menuWarmup = warm(true));
      return data.CHARACTERS.flatMap(({ id }) => skinsForCharacter(id).map((skin) => ({ fighter: id, skin: skin.id })));
    });
    const stages = (args.get('--look-stages') ?? 'peak,cavern').split(',');
    for (const stageId of stages) for (const { fighter, skin } of looks) {
      if (args.has('--fighter') && args.get('--fighter') !== fighter) continue;
      await page.evaluate(async ({ stageId, fighter, skin }) => {
        const { game, GameplayScreen } = window.__bf;
        const { preloadStage } = await import('/bigfight/src/stages/plates.ts');
        const { COUNT_END } = await import('/bigfight/src/show/timeline.ts');
        await preloadStage(stageId);
        const match = { mode: 'ffa', stageId, stocks: 3, crates: false, powerupIds: [], seed: 12, players: [
          { slot: 0, characterId: fighter, weaponId: 'rustyPistol', skin, teamId: 1, nickname: '', sidekickId: null },
          { slot: 1, characterId: 'volt', weaponId: 'rustyPistol', cpuLevel: 2, teamId: 2, nickname: '', sidekickId: null },
        ] };
        const fight = new GameplayScreen({ characterId: fighter, match });
        game.screens.replace(fight);
        await window.__menuWarmup;
        await fight.stage.ready;
        for (let i = 0; i < COUNT_END + 20; i++) fight.update(game, 1 / 60);
        const x = fight.players[0].body.pos.x;
        game.renderer.camera.position.set(x + 6, 2.1, 8);
        game.renderer.camera.lookAt(x, 1.4, 0);
        game.renderer.render(1 / 60);
      }, { stageId, fighter, skin });
      await page.screenshot({ path: join(out, `${fighter}-${skin}-${stageId}.png`) });
    }
  } finally {
    await context.close();
  }
}

async function hubFlow(page, found) {
  const cards = () => page.evaluate(() => [...document.querySelectorAll('.bf-mode-card')].map((card) => card.dataset.mode));
  await page.evaluate(() => window.__bf.flow.goModeSelect(window.__bf.game));
  // With nothing focused the first confirm selects the main action, even when
  // the fighter's dance target takes up more room than the campaign poster.
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press('Enter');
  const first = await page.evaluate(() => document.activeElement?.dataset.mode ?? document.activeElement?.className);
  if (first !== 'campaign') found.push(`first confirm selected ${first} instead of campaign`);
  const routed = await page.evaluate(async () => {
    const { MODES } = await import('/bigfight/src/data/modes.ts');
    return Object.keys(MODES);
  });
  if ((await cards()).sort().join() !== routed.sort().join()) found.push('the hub is missing a real mode');
  const locked = await page.evaluate(() => [...document.querySelectorAll('.bf-mode-locked')].map((card) => card.dataset.mode));
  if (locked.length === 0) found.push('a fresh save shows no locked mode');
  for (const mode of locked) {
    let navs = await countNavigations(page);
    await page.evaluate((mode) => document.querySelector(`.bf-mode-card[data-mode="${mode}"]`).click(), mode);
    await page.waitForTimeout(150);
    if ((await navs()) !== 0) found.push(`locked ${mode} started by a click`);
    const hint = await page.evaluate((mode) => document.querySelector(`.bf-mode-card[data-mode="${mode}"] .bf-mode-lock-hint`)?.textContent ?? '', mode);
    if (!hint.trim()) found.push(`locked ${mode} shows no hint`);
    // Real key presses: Enter clicks a focused button natively, Space through the menu keys.
    for (const press of ['Enter', 'Space']) {
      navs = await countNavigations(page);
      await page.evaluate((mode) => document.querySelector(`.bf-mode-card[data-mode="${mode}"]`).focus(), mode);
      await page.keyboard.press(press);
      await page.waitForTimeout(150);
      if ((await navs()) !== 0) found.push(`locked ${mode} started by ${press}`);
    }
  }
  // The same press on an open mode does start it, so the count above can see a start.
  for (const press of ['Enter', 'Space']) {
    await page.evaluate(() => window.__bf.flow.goModeSelect(window.__bf.game));
    const navs = await countNavigations(page);
    await page.evaluate(() => document.querySelector('.bf-mode-card[data-mode="campaign"]').focus());
    await page.keyboard.press(press);
    await page.waitForTimeout(150);
    if ((await navs()) !== 1) found.push(`${press} on CAMPAIGN did not start it`);
  }
  // A mode with no route draws no card.
  for (const ids of [['campaign'], ['campaign', 'online'], ['campaign', 'quick', 'online']]) {
    await page.evaluate(async (ids) => {
      const routes = await import('/bigfight/src/ui/modeRoutes.ts');
      routes.clearModeRoutes();
      for (const id of ids) routes.registerModeRoute(id, () => undefined);
      window.__bf.flow.goModeSelect(window.__bf.game);
    }, ids);
    const drawn = await cards();
    const want = ['campaign', 'online', 'quick'].filter((id) => ids.includes(id));
    if (JSON.stringify(drawn) !== JSON.stringify(want)) found.push(`routes ${ids.join('+')} drew cards ${drawn.join('+') || 'none'}`);
  }
}

async function backupFlow(page, found) {
  const KEY = 'bigfight_save_v1';
  const snapshot = () => page.evaluate((KEY) => ({ memory: JSON.stringify(window.__bf.game.save), stored: localStorage.getItem(KEY) }), KEY);
  const openSettings = () => page.evaluate(async () => {
    const g = window.__bf.game;
    window.__bf.flow.goModeSelect(g);
    const { SettingsScreen } = await import('/bigfight/src/screens/SettingsScreen.ts');
    g.screens.push(new SettingsScreen(() => g.screens.pop(), () => window.__bf.flow.goModeSelect(g)));
  });
  const paste = (code) => page.evaluate((code) => {
    const box = document.querySelector('textarea[aria-label="Paste a save code"]');
    box.value = code;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }, code);
  const confirmShown = () => page.evaluate(() => Boolean(document.querySelector('.bf-confirm-card')));

  await openSettings();
  await clickText(page, 'SAVE MY GAME');
  const code = await page.evaluate(() => document.querySelector('textarea[aria-label="Your save code"]')?.value ?? '');
  if (!code.startsWith('BF2.')) found.push(`SAVE MY GAME showed no code (${code.slice(0, 12)})`);
  const expected = await page.evaluate(async (code) => {
    const { importSave } = await import('/bigfight/src/core/backup.ts');
    return JSON.stringify(importSave(code));
  }, code);
  // Play on after the backup, so the code and the game differ from here.
  await page.evaluate(() => {
    const g = window.__bf.game;
    g.save.gold += 777;
    g.save.levelsBeaten = 9;
    g.persist();
  });
  const start = await snapshot();
  if (start.memory === expected) found.push('the save did not change after the backup');

  // Cancel: the code is read and summed up, KEEP MY GAME changes nothing.
  await clickText(page, 'DONE');
  await clickText(page, 'LOAD A SAVE');
  await paste(code);
  await clickText(page, 'CHECK THE CODE');
  if (!(await confirmShown())) found.push('a good code did not ask before loading');
  const summary = await page.evaluate(() => document.querySelector('.bf-confirm-card')?.textContent ?? '');
  if (!/25 levels beaten/.test(summary)) found.push(`summary does not say what the code holds: ${summary.slice(0, 80)}`);
  await clickText(page, 'KEEP MY GAME');
  if (await confirmShown()) found.push('KEEP MY GAME left the question open');
  if (JSON.stringify(await snapshot()) !== JSON.stringify(start)) found.push('cancel changed the save');

  // Damaged codes: refused with a kind message, nothing asked, nothing written.
  const damaged = [code.slice(0, 20) + (code[20] === 'A' ? 'B' : 'A') + code.slice(21), code.slice(0, -3), 'hello', `${code}x`];
  for (const bad of damaged) {
    await paste(bad);
    await clickText(page, 'CHECK THE CODE');
    const message = await page.evaluate(() => document.querySelector('.bf-set-message-bad')?.textContent ?? '');
    if (!message) found.push(`damaged code "${bad.slice(0, 10)}..." showed no message`);
    if (await confirmShown()) found.push(`damaged code "${bad.slice(0, 10)}..." asked to load`);
    if (JSON.stringify(await snapshot()) !== JSON.stringify(start)) found.push(`damaged code "${bad.slice(0, 10)}..." changed the save`);
  }

  // DONE closes the code view and brings the three buttons back.
  await clickText(page, 'DONE');
  // Start over, then load the code back: the game comes back as it was.
  await clickText(page, 'START OVER');
  await clickText(page, 'YES, START OVER');
  const wiped = await page.evaluate(() => window.__bf.game.save.levelsBeaten);
  if (wiped !== 0) found.push(`START OVER left ${wiped} levels beaten`);
  await openSettings();
  await clickText(page, 'LOAD A SAVE');
  await paste(code);
  await clickText(page, 'CHECK THE CODE');
  await clickText(page, 'LOAD IT');
  const after = await snapshot();
  if (after.memory !== expected) found.push('the loaded game is not the saved one');
  // Every stored save carries its co-op receipt list, empty when a code has none.
  const stored = after.stored === null ? null : JSON.parse(after.stored);
  if (stored && !('coopReceipts' in JSON.parse(expected)) && Array.isArray(stored.coopReceipts) && stored.coopReceipts.length === 0) delete stored.coopReceipts;
  if (stored === null || JSON.stringify(stored) !== expected) found.push('the loaded game was not stored');
}

/**
 * With calm motion the results stage still tells the result: a win holds
 * the fight's victory pose and a loss the good-sport bow, each standing
 * still, and the two clearly different. Read off the stage's own pixels.
 */
/**
 * Every press makes a sound. On each menu screen every button and card is
 * pressed with the screen changes held back (the press runs, nothing
 * navigates), and the menu sounds it made are counted: the ones its screen
 * played during the click, and the plain one the shared rule adds after a
 * click that made none. A press with neither is silent. The evidence lists
 * the presses that had no sound of their own: the ones that were silent
 * before the shared rule.
 */
async function pressSoundsFlow(page, found) {
  const screensToPress = ['title', 'hub', 'map', 'mapcard', 'fighter', 'weapon', 'market', 'sidekicks', 'results', 'lose', 'coopresults', 'onlineresults', 'online', 'onlinefighter', 'onlineweapon', 'onlinewait', 'settings', 'trophies', 'fighterpage', 'quick', 'road', 'endless', 'bossRush', 'launch', 'wild', 'lesson', 'controls', 'pause', 'road-break'];
  const evidence = { screens: 0, pressed: 0, ownSound: 0, noOwnSound: [], silent: [] };
  for (const screen of screensToPress) {
    await show(page, screen);
    if (['results', 'lose'].includes(screen)) await finishResults(page);
    await page.waitForTimeout(150);
    const result = await page.evaluate(async () => {
      const { events } = await import('/bigfight/src/core/events.ts');
      const screens = window.__bf.game.screens;
      const held = { replace: screens.replace, push: screens.push, pop: screens.pop };
      screens.replace = () => undefined;
      screens.push = () => undefined;
      screens.pop = () => undefined;
      const ui = document.getElementById('ui');
      const root = [...ui.children].reverse().find((child) => !child.classList.contains('bf-leaving') && child.querySelector('button'));
      const shown = (node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden';
      };
      // The online card would open the lobby's real connection: its press is read from the hub's card code instead.
      const presses = root ? [...root.querySelectorAll('button, [role="button"]')].filter((node) => !node.disabled && shown(node) && node.dataset.mode !== 'online') : [];
      const rows = [];
      let during = false;
      let inside = 0;
      let after = 0;
      const off = events.on('ui', () => {
        if (during) inside += 1;
        else after += 1;
      });
      try {
        for (const node of presses) {
          if (!node.isConnected) continue;
          inside = 0;
          after = 0;
          // A screen that takes one press and then waits for its next screen
          // (stubbed here) is let go again, so each press is heard on its own.
          for (const latch of ['picked', 'started']) if (screens.top?.[latch] === true) screens.top[latch] = false;
          during = true;
          node.click();
          during = false;
          await new Promise((resolve) => setTimeout(resolve, 30));
          rows.push({ what: (node.getAttribute('aria-label') || node.textContent || node.className).trim().replace(/\s+/g, ' ').slice(0, 40), inside, after });
          // A press that opened a dialog over the screen: close it again with its own way out.
          document.querySelector('.bf-confirm [data-back], .bf-confirm .bf-back')?.click();
        }
      } finally {
        off();
        Object.assign(screens, held);
      }
      return rows;
    });
    evidence.screens += 1;
    for (const row of result) {
      evidence.pressed += 1;
      if (row.inside > 0) evidence.ownSound += 1;
      else evidence.noOwnSound.push(`${screen}: ${row.what}`);
      if (row.inside + row.after === 0) {
        evidence.silent.push(`${screen}: ${row.what}`);
        found.push(`silent press on ${screen}: "${row.what}"`);
      }
    }
  }
  if (evidence.pressed < 100) found.push(`only ${evidence.pressed} presses tried`);
  return evidence;
}

/**
 * No screen change leaves input dead. Each change is made with a real
 * click; from the press, every frame is read until every button of the
 * new screen is under the pointer where it stands (nothing over it) and at
 * least half seen. That must happen inside 250 ms. The old screen, while it
 * slides away, must take no press, and Esc right after goes back exactly
 * one screen.
 */
async function handoverFlow(page, found) {
  const evidence = [];
  const steps = [
    { from: 'title', press: '.bf-title-play', to: ['ModeSelectScreen', 'LessonOfferScreen'] },
    { from: 'hub', press: '[data-mode="campaign"]', to: 'LevelMapScreen', esc: 'ModeSelectScreen' },
    { from: 'hub', press: '.bf-topbar-action', to: 'MarketScreen', esc: 'ModeSelectScreen' },
    { from: 'hub', press: '.bf-hub-hero-plate', to: 'FighterPageScreen', esc: 'ModeSelectScreen' },
    { from: 'hub', press: 'button[aria-label^="Fighters"]', to: 'CharacterSelectScreen', esc: 'ModeSelectScreen' },
    { from: 'hub', press: '[data-mode="quick"]', to: 'ModeSetupScreen', esc: 'ModeSelectScreen' },
    { from: 'fighter', press: '.bf-select-go', to: 'WeaponSelectScreen', esc: 'CharacterSelectScreen' },
    { from: 'market', press: '.bf-back', to: ['ModeSelectScreen', 'LevelMapScreen'] },
  ];
  for (const step of steps) {
    await show(page, step.from);
    const box = await page.locator(step.press).first().boundingBox();
    if (!box) {
      found.push(`${step.from}: nothing to press at ${step.press}`);
      continue;
    }
    await page.evaluate(() => {
      const ui = document.getElementById('ui');
      const old = [...ui.children].reverse().find((child) => child.querySelector('button'));
      window.__handover = null;
      // From the moment the finger goes down (the title starts on the press itself).
      window.addEventListener('pointerdown', () => {
        const start = performance.now();
        const effective = (node) => {
          let opacity = 1;
          for (let at = node; at && at !== document.body; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
          return opacity;
        };
        let oldTook = false;
        const last = new Map();
        const frames = [];
        const probe = () => {
          frames.push(Math.round(performance.now() - start));
          const fresh = [...ui.children].reverse().find((child) => child !== old && !child.classList.contains('bf-leaving') && child.querySelector('button'));
          if (fresh) {
            const buttons = [...fresh.querySelectorAll('button')].filter((node) => {
              const r = node.getBoundingClientRect();
              const x = r.left + r.width / 2;
              const y = r.top + r.height / 2;
              return !node.disabled && r.width > 0 && x > 0 && y > 0 && x < innerWidth && y < innerHeight && getComputedStyle(node).visibility !== 'hidden';
            });
            const dead = buttons.filter((node) => {
              const r = node.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              if (hit && old && old.contains(hit)) oldTook = true;
              return !(hit && (hit === node || node.contains(hit))) || effective(node) < 0.5;
            });
            const now = Math.round(performance.now() - start);
            for (const node of dead) last.set(node, now);
            if (buttons.length > 0 && dead.length === 0) {
              const slowest = [...last.entries()].filter(([, at]) => at > 250).sort((a, b) => b[1] - a[1]).slice(0, 4)
                .map(([node, at]) => `${(node.getAttribute('aria-label') || node.textContent || node.className).trim().replace(/\s+/g, ' ').slice(0, 28)} ${at} ms`);
              window.__handover = { ms: now, buttons: buttons.length, oldTook, dead: slowest, frames: frames.slice(0, 8) };
              return;
            }
            if (performance.now() - start > 900) {
              window.__handover = { ms: Infinity, buttons: buttons.length, oldTook, dead: dead.slice(0, 4).map((node) => (node.getAttribute('aria-label') || node.textContent).trim().slice(0, 30)) };
              return;
            }
          } else if (performance.now() - start > 900) {
            window.__handover = { ms: Infinity, buttons: 0, oldTook };
            return;
          }
          requestAnimationFrame(probe);
        };
        requestAnimationFrame(probe);
      }, { capture: true, once: true });
    });
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction(() => window.__handover !== null, null, { timeout: 3000 });
    const result = await page.evaluate(() => window.__handover);
    const top = await page.evaluate(() => window.__bf.game.screens.top?.constructor.name);
    const row = { change: `${step.from} -> ${[step.to].flat()[0]}`, ms: result.ms, top, frames: result.frames };
    if (![step.to].flat().includes(top)) found.push(`${row.change}: landed on ${top}`);
    if (!(result.ms <= 250)) found.push(`${row.change}: input dead ${result.ms} ms (over 250)${result.dead ? `: ${result.dead.join(', ')}` : ''}`);
    if (result.oldTook) found.push(`${row.change}: the leaving screen was under the pointer`);
    if (step.esc) {
      await key(page, 'Escape');
      await page.waitForTimeout(120);
      row.esc = await page.evaluate(() => window.__bf.game.screens.top?.constructor.name);
      if (row.esc !== step.esc) found.push(`${row.change}: Esc went to ${row.esc}, not ${step.esc}`);
    }
    evidence.push(row);
  }
  return evidence;
}

/**
 * Screens arrive whole. Once the title has stood long enough to take the
 * pictures ahead (as a player's title does), the hub's first frame already
 * has its hero drawn and every card's picture loaded, and the map's first
 * frame has its sky and every island. Each is read in the same task that
 * opens the screen, after one step and one draw: what a player sees first.
 */
async function arriveWholeFlow(page, found) {
  await page.evaluate(() => window.__bf.flow.goTitle(window.__bf.game));
  await page.waitForTimeout(3500);
  const first = await page.evaluate(() => {
    const g = window.__bf.game;
    const loaded = (img) => img.complete && img.naturalWidth > 0;
    window.__bf.flow.goModeSelect(g);
    g.screens.update(1 / 60);
    g.screens.render(0);
    const stage = g.screens.top.stage;
    stage.moved = true;
    stage.render();
    const canvas = stage.host.querySelector('canvas.bf-stage-canvas');
    const copy = document.createElement('canvas');
    copy.width = 120;
    copy.height = 120;
    copy.getContext('2d').drawImage(canvas, 0, 0, 120, 120);
    const { data } = copy.getContext('2d').getImageData(0, 0, 120, 120);
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 40) painted += 1;
    const cards = [...document.querySelectorAll('#ui .bf-mode-card')].filter((card) => !card.closest('.bf-leaving'));
    const bare = cards.filter((card) => [...card.querySelectorAll('img')].some((img) => !loaded(img))).map((card) => card.querySelector('.bf-mode-name, h2, h3')?.textContent.trim() ?? '?');
    window.__bf.flow.goLevelMap(g);
    g.screens.update(1 / 60);
    g.screens.render(0);
    const root = [...document.querySelectorAll('#ui > *')].filter((node) => !node.classList.contains('bf-leaving')).pop();
    const sky = root?.querySelector('.bf-map-sky');
    const islands = [...(root?.querySelectorAll('.bf-island') ?? [])];
    return { hero: painted / (120 * 120), cards: cards.length, bare, sky: Boolean(sky && loaded(sky)), islands: islands.length, islandsMissing: islands.filter((img) => !loaded(img)).length };
  });
  if (first.hero < 0.02) found.push(`the hub's first frame has no hero: ${(first.hero * 100).toFixed(1)}% of its stage drawn`);
  if (first.cards === 0) found.push('the hub showed no cards');
  for (const name of first.bare) found.push(`the hub's first frame shows the "${name}" card without its picture`);
  if (!first.sky) found.push("the map's first frame has no sky");
  if (first.islands === 0 || first.islandsMissing > 0) found.push(`the map's first frame misses ${first.islandsMissing} of ${first.islands} islands`);
  return first;
}

async function stillPosesFlow(page, found) {
  const shoot = (won, online) => page.evaluate(async ({ won, online }) => {
    const g = window.__bf.game;
    g.save.settings.reducedMotion = true;
    if (online) {
      // Online results: this player (slot 0) first or last of two.
      const { OnlineResultsScreen } = await import('/bigfight/src/screens/online/OnlineResultsScreen.ts');
      const launch = { settings: { mode: 'ffa', stocks: 3, stageId: 'rooftop', levelId: 1 }, players: [{ slot: 0, nickname: 'RYDER', characterId: 'kaze', weaponId: 'rustyPistol' }, { slot: 1, nickname: 'SAM', characterId: 'grim', weaponId: 'rustyPistol' }] };
      const result = { placements: won ? [0, 1] : [1, 0], kosBySlot: [1, 1], goldBySlot: [10, 10] };
      g.screens.replace(new OnlineResultsScreen(launch, result, 0, { onBackToRoom: () => {}, onExitOnline: () => {} }));
    } else {
      const { ResultsScreen } = await import('/bigfight/src/screens/ResultsScreen.ts');
      g.screens.replace(new ResultsScreen({
        header: { won, characterId: 'kaze', mode: 'campaign', levelId: 1 },
        payouts: [{ kind: 'gold', amount: 10 }],
        onRetry: () => {},
        onMap: () => {},
      }));
    }
    const mask = () => {
      for (let i = 0; i < 6; i += 1) g.screens.update(1 / 60);
      const stage = g.screens.top.stage;
      stage.render();
      const canvas = stage.host.querySelector('canvas');
      const copy = document.createElement('canvas');
      copy.width = 96;
      copy.height = 96;
      copy.getContext('2d').drawImage(canvas, 0, 0, 96, 96);
      const { data } = copy.getContext('2d').getImageData(0, 0, 96, 96);
      return [...data].filter((_, i) => i % 4 === 3).map((alpha) => (alpha > 40 ? 1 : 0));
    };
    for (let i = 0; i < 90; i += 1) g.screens.update(1 / 60);
    const first = mask();
    for (let i = 0; i < 45; i += 1) g.screens.update(1 / 60);
    return { first, later: mask() };
  }, { won, online });
  const differ = (a, b) => a.reduce((sum, bit, i) => sum + (bit !== b[i] ? 1 : 0), 0) / a.length;
  const evidence = {};
  for (const [where, online] of [['results', false], ['online results', true]]) {
    const win = await shoot(true, online);
    const loss = await shoot(false, online);
    const seen = { winMoves: differ(win.first, win.later), lossMoves: differ(loss.first, loss.later), apart: differ(win.later, loss.later) };
    evidence[where] = seen;
    if (seen.winMoves > 0.002) found.push(`${where}: the still winner moved: ${(seen.winMoves * 100).toFixed(1)}% of the stage changed`);
    if (seen.lossMoves > 0.002) found.push(`${where}: the still good sport moved: ${(seen.lossMoves * 100).toFixed(1)}% of the stage changed`);
    if (seen.apart < 0.02) found.push(`${where}: win and loss stand the same: only ${(seen.apart * 100).toFixed(1)}% of the stage differs`);
  }
  // Calm motion keeps the Market's shine: each weapon's glint stands still on its card, not off it.
  await show(page, 'market');
  evidence.market = await page.evaluate(() => {
    const calm = document.documentElement.classList.contains('bf-calm');
    const tiles = [...document.querySelectorAll('#ui .bf-shop-tile')].filter((tile) => tile.querySelector('.bf-shop-glint'));
    const off = [];
    for (const tile of tiles) {
      const glint = tile.querySelector('.bf-shop-glint');
      const box = tile.getBoundingClientRect();
      const band = glint.getBoundingClientRect();
      const middle = band.left + band.width * 0.48;
      const still = getComputedStyle(glint).animationName === 'none';
      if (!still || middle < box.left + box.width * 0.05 || middle > box.right - box.width * 0.05) off.push(tile.querySelector('.bf-shop-tile-name')?.textContent ?? '?');
    }
    window.__bf.game.save.settings.reducedMotion = false;
    return { calm, tiles: tiles.length, off };
  });
  if (!evidence.market.calm) found.push('market: calm motion was not on');
  if (evidence.market.tiles === 0) found.push('market: no weapon glints drawn');
  for (const name of evidence.market.off) found.push(`market: with calm motion "${name}" has no still glint on its card`);
  return evidence;
}

async function resultsFlow(page, found) {
  const cases = [];
  for (const [levelId, kind, how] of [[4, 'win', 'touch'], [3, 'win', 'pad'], [1, 'repeat', 'keys'], [2, 'loss', 'touch'], [16, 'win', 'keys'], [17, 'win', 'touch'], [25, 'win', 'keys']]) {
    const result = await page.evaluate(async ({ levelId, kind, how }) => {
      const g = window.__bf.game;
      const { ResultsScreen } = await import('/bigfight/src/screens/ResultsScreen.ts');
      const { freshSave } = await import('/bigfight/src/core/save.ts');
      const { applyFight } = await import('/bigfight/src/progress/apply.ts');
      const { menuConfirm } = await import('/bigfight/src/input/menuKeys.ts');
      const won = kind !== 'loss';
      const save = g.save = freshSave();
      save.levelsBeaten = levelId - 1;
      if (levelId === 3) save.mastery.kaze = 140;
      const report = {
        mode: 'campaign', levelId, characterId: 'kaze', won, gold: 41, materials: { boneShard: 3 },
        stats: { frames: 2340, stocksLost: won ? 0 : 3, mobKos: 8 },
      };
      if (kind === 'repeat') applyFight(save, report);
      const payouts = applyFight(save, report);
      const before = JSON.stringify(save);
      const clicks = [];
      const next = won && levelId < window.__bf.data.LEVELS.length;
      g.screens.replace(new ResultsScreen({
        header: { won, levelId, mode: 'campaign', characterId: 'kaze' },
        frames: report.stats.frames, payouts,
        onNext: next ? () => clicks.push('next') : undefined,
        onRetry: () => clicks.push('retry'), onMarket: () => clicks.push('market'), onMap: () => clicks.push('map'),
      }));
      const errors = [];
      const read = () => [...document.querySelectorAll('.bf-prize strong')].map(node => node.textContent);
      const first = read();
      if (levelId === 4 && (!first.includes('Comet') || !first.includes('Ghost Ship'))) errors.push('missing first-frame fighter or stage');
      if (levelId === 3 && (!first.includes('Ace') || !first.includes('Glitch Pop') || !first.includes('Lime Kaze'))) errors.push('missing fighter, dance or mastery colour');
      if (kind === 'repeat' && first.includes('Moon Slide')) errors.push('repeat clear awarded the dance twice');
      if (!won && !document.querySelector('.bf-results-tip-text')) errors.push('missing loss tip');
      if (levelId === 16 && !first.includes('Starfall Isles')) errors.push('missing World 2 unlock');
      if (levelId === 17 && !first.some(name => name.includes('other modes'))) errors.push('missing arena unlock');
      if (won && levelId === window.__bf.data.LEVELS.length && !document.querySelector('.bf-rs-next')?.textContent.includes('Campaign complete')) errors.push('missing last-level star total');
      if (document.querySelector('.bf-results-skip, .bf-rs-beat, .bf-rs[data-hold-keys]')) errors.push('still showing a reward sequence');
      const buttons = [...document.querySelectorAll('.bf-results-actions button')];
      const expected = next ? [levelId === 16 ? 'WORLD 2 ▶' : 'NEXT LEVEL ▶','AGAIN','MARKET','MAP'] : [won ? 'AGAIN' : 'TRY AGAIN','MARKET','MAP'];
      if (JSON.stringify(buttons.map(b => b.textContent.trim())) !== JSON.stringify(expected)) errors.push('wrong actions');
      for (const button of buttons) {
        const box = button.getBoundingClientRect();
        if (!button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))) errors.push('covered button ' + button.textContent);
      }
      document.querySelector('.bf-recap').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      for (let i = 0; i < 180; i++) g.screens.update(1 / 60);
      if (JSON.stringify(first) !== JSON.stringify(read()) || clicks.length) errors.push('prizes changed or advanced without a choice');
      const main = buttons[0];
      const fighter = window.__bf.data.LEVELS.find(l => l.id === levelId)?.unlocks?.characterId;
      if (fighter && kind === 'win') {
        const trigger = document.querySelector('.bf-prize-intro');
        if (!trigger) errors.push('missing fighter intro');
        else {
          trigger.click();
          const dialog = document.querySelector('.bf-market-intro');
          if (dialog?.dataset.intro !== fighter || !dialog.querySelector('canvas')) errors.push('wrong fighter intro');
          dialog?.querySelector('.bf-intro-replay')?.click();
          dialog?.querySelector('.bf-intro-done')?.click();
          if (trigger !== document.activeElement || JSON.stringify(read()) !== JSON.stringify(first) ||
              !document.querySelector('.bf-rs-stage canvas') || clicks.length) errors.push('intro lost the recap');
        }
      }
      if (how === 'touch') {
        main.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        main.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        main.click();
      } else {
        main.focus();
        if (how === 'pad') menuConfirm();
        else window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', key: 'j', bubbles: true }));
      }
      if (clicks.join() !== (next ? 'next' : 'retry')) errors.push(how + ' did not navigate exactly once');
      if (JSON.stringify(save) !== before) errors.push('the screen changed the save');
      return { first, errors, clicks };
    }, { levelId, kind, how });
    for (const error of result.errors) found.push(`Level ${levelId}: ${error}`);
    cases.push(result);
  }
  // Exercise the real campaign callbacks too. The results are still available
  // after Next Level, including after changing fighter and backing out of gear.
  await page.evaluate(async () => {
    const { game, flow } = window.__bf;
    const { freshSave } = await import('/bigfight/src/core/save.ts');
    game.save = freshSave();
    game.save.levelsBeaten = 3;
    game.save.settings.controlsSeen = true;
    flow.startLevel(game, 4, 'kaze', 'rustyPistol');
  });
  await page.waitForFunction(() => window.__bf.game.screens.top?.players?.[0]);
  await page.evaluate(() => {
    const { game } = window.__bf;
    game.screens.top.beginLevelCleared(game);
  });
  const receipt = () => page.evaluate(() => ({
    cards: [...document.querySelectorAll('.bf-prize strong')].map(node => node.textContent),
    save: JSON.stringify(window.__bf.game.save),
  }));
  const next = page.locator('.bf-results-next');
  const review = page.getByRole('button', { name: 'RESULTS', exact: true });
  await next.waitFor();
  const original = await receipt();
  if (!original.cards.includes('Comet') || !original.cards.includes('Ghost Ship')) found.push('Level 4 did not award both unlocks');
  // The green buttons pulse continuously, so their boxes never settle.
  const clickCentre = async button => {
    const box = await button.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  for (const route of ['fighter', 'gear']) {
    await clickCentre(next);
    await review.waitFor();
    if (route === 'fighter') {
      await page.getByRole('button', { name: 'COMET', exact: true }).click();
    } else {
      if (!await page.evaluate(() => window.__bf.game.screens.top.selectedId === 'comet')) found.push('Review reset the selected fighter');
      await clickCentre(page.locator('.bf-select-go'));
      await page.locator('.bf-weapon-screen .bf-back').click();
    }
    await review.click();
    await next.waitFor();
    if (JSON.stringify(await receipt()) !== JSON.stringify(original)) found.push('Changed rewards or save after returning from ' + route);
  }
  return cases;
}

// Exercise the Gamepad API through the real input manager. Geometric focus
// alone skips stops at a bend and cannot cross the gap between maps.
async function starfallFlow(page, found) {
  await page.evaluate(() => window.__bf.flow.goLevelMap(window.__bf.game));
  await page.waitForSelector('.bf-starfall .bf-world .bf-node-selected');
  const report = await page.evaluate(async () => {
    const { LEVELS, WORLD_ONE_END } = await import('/bigfight/src/data/levels.ts');
    const { PAD } = await import('/bigfight/src/input/gamepad.ts');
    const { input } = window.__bf.game;
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }));
    const pad = { index: 0, id: 'Test pad', mapping: 'standard', connected: true, axes: [0, 0, 0, 0], buttons };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    function press(key) {
      const b = buttons[key];
      b.value = 1;
      b.pressed = true;
      input.update();
      b.value = 0;
      b.pressed = false;
      input.update();
    }
    const errors = [];
    const selected = () => Number(document.querySelector('.bf-node-selected')?.dataset.level);
    const check = (id) => {
      const focused = Number(document.activeElement?.dataset?.level);
      const card = document.querySelector('.bf-level-card-kicker')?.textContent;
      if (selected() !== id || focused !== id || !card?.startsWith('LEVEL ' + id)) {
        errors.push(`Pad expected ${id}, focus ${focused}, selection ${selected()}, card ${card}`);
      }
    };
    try {
      press(PAD.A);
      check(LEVELS.length);
      for (const level of LEVELS.slice(0, -1).reverse()) {
        press(PAD.LEFT);
        check(level.id);
      }
      for (const level of LEVELS.slice(1)) {
        press(PAD.RIGHT);
        check(level.id);
      }
      press(PAD.RIGHT);
      press(PAD.UP);
      press(PAD.A);
      check(WORLD_ONE_END);
      return { errors, last: LEVELS.length };
    } finally {
      delete navigator.getGamepads;
    }
  });
  found.push(...report.errors);
  await page.locator('.bf-map-travel').click();
  const back = await page.locator('.bf-node-selected').getAttribute('data-level');
  if (Number(back) !== report.last) found.push(`Return trip selected ${back} instead of ${report.last}`);
}

/**
 * The campaign map: the painted world loads, arrows walk the path one level
 * at a time (never onto a locked one), forward off the end reaches FIGHT,
 * and Enter starts that level.
 */
async function mapFlow(page, found) {
  const start = await page.evaluate(async () => {
    const g = window.__bf.game;
    window.__bf.flow.goLevelMap(g);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const loaded = (img) => img.complete && img.naturalWidth > 0;
    const sky = document.querySelector('.bf-map-sky');
    return {
      next: g.save.levelsBeaten + 1,
      sky: Boolean(sky && loaded(sky)),
      islands: [...document.querySelectorAll('.bf-island')].filter(loaded).length,
      nodes: document.querySelectorAll('.bf-world .bf-node').length,
      board: Boolean(document.querySelector('.bf-map-board')),
      selected: Number(document.querySelector('.bf-node-selected')?.dataset.level),
    };
  });
  if (!start.sky || start.islands !== 11 || start.board) found.push(`world drew sky ${start.sky}, ${start.islands} islands, board fallback ${start.board}`);
  if (start.nodes !== 16) found.push(`world shows ${start.nodes} levels`);
  if (start.selected !== start.next) found.push(`map opened on level ${start.selected}, next is ${start.next}`);
  const where = () => page.evaluate(() => {
    const active = document.activeElement;
    const card = document.querySelector('.bf-level-card-kicker')?.textContent ?? '';
    return {
      focus: active?.dataset?.level ? Number(active.dataset.level) : active?.classList?.contains('bf-level-card-fight') ? 'fight' : String(active?.textContent ?? '').trim().slice(0, 20),
      card: Number(card.match(/\d+/)?.[0]),
      // In the window and, on a phone, scrolled into the map's own view.
      inView: (() => {
        const rect = active?.getBoundingClientRect?.();
        const view = active?.dataset?.level ? document.querySelector('.bf-map-view').getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        return Boolean(rect && rect.left >= Math.max(0, view.left) - 1 && rect.right <= Math.min(innerWidth, view.right) + 1 && rect.top >= Math.max(0, view.top) - 1 && rect.bottom <= Math.min(innerHeight, view.bottom) + 1);
      })(),
    };
  });
  const n = start.next;
  const steps = [
    ['ArrowRight', n, n],
    ['ArrowLeft', n - 1, n - 1],
    ['ArrowLeft', n - 2, n - 2],
    ['ArrowUp', n - 3, n - 3],
    ['ArrowDown', n - 2, n - 2],
    ['ArrowRight', n - 1, n - 1],
    ['ArrowRight', n, n],
    ['ArrowRight', 'fight', n],
  ];
  for (const [press, focus, card] of steps) {
    await page.keyboard.press(press);
    await page.waitForTimeout(450);
    const at = await where();
    if (at.focus !== focus || at.card !== card) found.push(`${press} put focus on ${at.focus} with card ${at.card}, expected ${focus} with card ${card}`);
    if (!at.inView) found.push(`${press}: the focused ${at.focus} is outside the window`);
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  const started = await page.evaluate(() => {
    const top = window.__bf.game.screens.top;
    return { screen: top?.constructor?.name, level: top?.context?.levelId };
  });
  if (started.screen !== 'CharacterSelectScreen' || started.level !== n) found.push(`Enter on FIGHT opened ${started.screen} for level ${started.level}, expected level ${n}`);
}

// Exercise the live clock past combat. A line present only on the panel change is unreadable.
async function rescueFlow(page, found) {
  const issues = await page.evaluate(async () => {
    const { MarketIntro } = await import('/bigfight/src/ui/marketIntro.ts');
    const { duels } = await import('/bigfight/src/ui/originDuels.ts');
    const { origins } = await import('/bigfight/src/ui/origins.ts');
    const { CHARACTERS } = await import('/bigfight/src/data/characters.ts');
    const game = window.__bf.game;
    game.stop();
    const faults = [];
    for (const fighter of CHARACTERS) {
      const id = fighter.id;
      const intro = new MarketIntro('fighters', { ...fighter, line: fighter.tagline }, false, () => {}, false, game.save.settings);
      try {
        const caption = intro.root.querySelector('.bf-origin-caption');
        let sawFight = false, held = 0;
        for (let frame = 0; frame < 16 * 30 && intro.root.dataset.chapter; frame++) {
          intro.update(1 / 30);
          if (intro.root.dataset.chapter === 'duel' && caption.textContent === duels[id]?.line) sawFight = true;
          if (intro.root.dataset.chapter === 'turn' && caption.textContent === origins[id].after) held++;
        }
        if (duels[id] && !sawFight) faults.push(id + ' missing fight caption');
        if (held < 120) faults.push(id + ' ending visible for ' + held + ' frames at 30 fps');
      } finally {
        intro.dispose();
      }
    }
    return faults;
  });
  found.push(...issues);
}

/**
 * The market: a picked thing you cannot make yet says what is missing and
 * cannot be pressed; one you can says CRAFT on the biggest button, and
 * pressing it spends the cost, keeps it, and marks the tile YOURS.
 */
async function marketFlow(page, found) {
  const result = await page.evaluate(async () => {
    const g = window.__bf.game;
    const { MarketScreen } = await import('/bigfight/src/screens/MarketScreen.ts');
    const { weaponOffer } = await import('/bigfight/src/ui/marketOffer.ts');
    const { WEAPONS } = await import('/bigfight/src/data/weapons.ts');
    g.screens.replace(new MarketScreen(() => window.__bf.flow.goLevelMap(g)));
    await new Promise((resolve) => setTimeout(resolve, 900));
    const out = { faults: [] };
    const action = () => document.querySelector('.bf-shop-action');
    const tiles = [...document.querySelectorAll('.bf-shop-tile')];
    const offers = new Map(WEAPONS.filter((w) => !w.starter).map((w) => [w.id, weaponOffer(g.save, w)]));
    const first = document.querySelector('.bf-shop-tile.bf-tile-selected')?.dataset.item;
    if (offers.get(first)?.state !== 'ready') out.faults.push(`opened on ${first}, which is ${offers.get(first)?.state}`);
    for (const tile of tiles) {
      const want = offers.get(tile.dataset.item)?.state;
      if (!tile.classList.contains(`bf-shop-${want}`)) out.faults.push(`tile ${tile.dataset.item} is not drawn ${want}`);
    }
    // A short one: the button names what is missing and cannot be pressed.
    const short = tiles.find((tile) => offers.get(tile.dataset.item).state === 'short');
    short.click();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const shortOffer = offers.get(short.dataset.item);
    if (action().textContent.trim() !== shortOffer.word || !action().disabled || !shortOffer.word.startsWith('NEED')) out.faults.push(`short button "${action().textContent.trim()}" disabled ${action().disabled}`);
    const chips = [...document.querySelectorAll('.bf-price-item')].map((chip) => chip.getAttribute('aria-label'));
    const wantChips = shortOffer.price.map((part) => `${part.name}: you have ${part.have}, you need ${part.need}`);
    if (JSON.stringify(chips) !== JSON.stringify(wantChips)) out.faults.push(`price chips ${chips.join(' / ')}`);
    if (document.querySelectorAll('.bf-price-item .bf-price-icon').length !== chips.length) out.faults.push('a price chip has no icon');
    // A ready one: CRAFT, the biggest button on the screen.
    const ready = tiles.find((tile) => offers.get(tile.dataset.item).state === 'ready');
    const id = ready.dataset.item;
    ready.click();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const craft = action();
    const area = (b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height;
    const biggest = Math.max(...[...document.querySelectorAll('#ui button')].filter((b) => b.offsetWidth > 0 && !b.classList.contains('bf-shop-tile')).map(area));
    if (craft.textContent.trim() !== 'CRAFT' || craft.disabled) out.faults.push(`ready button "${craft.textContent.trim()}" disabled ${craft.disabled}`);
    if (area(craft) < biggest) out.faults.push('CRAFT is not the biggest button');
    const recipe = WEAPONS.find((w) => w.id === id).recipe;
    const before = structuredClone(g.save.materials);
    craft.click();
    // The board is drawn again under the new prize, but its cards stay put: none flies in again or fades.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const moving = [...document.querySelectorAll('.bf-shop-tile')].filter((card) => card.getAnimations().some((run) => run.animationName === 'bf-card-in') || Number(getComputedStyle(card).opacity) < 0.99);
    if (moving.length > 0) out.faults.push(`after CRAFT ${moving.length} cards fly in again`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const stored = JSON.parse(localStorage.getItem('bigfight_save_v1'));
    if (!g.save.craftedWeapons.includes(id) || !stored.craftedWeapons.includes(id)) out.faults.push(`${id} was not kept after CRAFT`);
    for (const [material, count] of Object.entries(recipe)) {
      if (g.save.materials[material] !== before[material] - count) out.faults.push(`${material} went ${before[material]} to ${g.save.materials[material]}, cost ${count}`);
    }
    const tile = document.querySelector(`.bf-shop-tile[data-item="${id}"]`);
    if (!tile?.classList.contains('bf-shop-owned') || !tile.classList.contains('bf-tile-selected') || !tile.textContent.includes('YOURS')) out.faults.push(`after CRAFT the tile reads "${tile?.textContent}"`);
    if (action().textContent.trim() !== 'YOURS') out.faults.push(`after CRAFT the button says "${action().textContent.trim()}"`);
    if (document.activeElement === document.body) out.faults.push('after CRAFT focus fell off the screen');
    const { CHARACTERS } = await import('/bigfight/src/data/characters.ts');
    const { SIDEKICKS } = await import('/bigfight/src/data/sidekicks.ts');
    const { menuBack, menuConfirm } = await import('/bigfight/src/input/menuKeys.ts');
    const market = document.querySelector('.bf-market-screen');
    const checkIntro = async (item, close) => {
      const dialog = document.querySelector('.bf-market-intro');
      if (!dialog) return out.faults.push(`missing Market intro for ${item.id}`);
      if (!market.inert || !dialog.contains(document.activeElement) || !dialog.querySelector('canvas') ||
          dialog.querySelector('h2')?.textContent.toUpperCase() !== item.name.toUpperCase()) {
        out.faults.push(`incorrect Market intro or focus for ${item.id}`);
      }
      const saved = localStorage.getItem('bigfight_save_v1');
      const replay = dialog.querySelector('.bf-intro-replay');
      if (!replay) out.faults.push(`missing replay for ${item.id}`);
      const skip = () => {
        if (dialog.dataset.chapter !== 'origin' || !dialog.querySelector('.bf-origin-caption')?.textContent ||
            !document.activeElement?.matches('.bf-origin-skip')) out.faults.push(`missing story for ${item.id}`);
        menuConfirm();
        if (dialog.dataset.chapter || !document.activeElement?.matches('.bf-intro-done')) {
          out.faults.push(`skip did not land on ${item.id}`);
        }
      };
      skip();
      replay?.click();
      skip();
      close();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (saved !== localStorage.getItem('bigfight_save_v1')) out.faults.push(`replay or close changed the save for ${item.id}`);
      if (dialog.isConnected || market.inert || document.activeElement?.dataset.item !== item.id ||
          !market.querySelector('.bf-shop-stage canvas.bf-stage-canvas')) out.faults.push(`did not return to ${item.id}`);
    };
    await checkIntro(WEAPONS.find((w) => w.id === id), menuBack);
    for (const key of Object.keys(g.save.materials)) g.save.materials[key] = 999;
    g.save.gold = 10000;
    const shelves = [
      [0, WEAPONS.filter((w) => !w.starter && w.id !== id), 'craftedWeapons'],
      [1, CHARACTERS.filter((c) => c.unlock.type === 'gold'), 'purchasedCharacters'],
      [2, SIDEKICKS, 'ownedSidekicks'],
    ];
    market.querySelectorAll('.bf-tab')[1].click();
    for (const [tab, items, field] of shelves) {
      g.save[field] = [];
      market.querySelectorAll('.bf-tab')[tab].click();
      for (const item of items) {
        market.querySelector(`[data-item="${item.id}"]`).click();
        const gold = g.save.gold;
        const materials = { ...g.save.materials };
        const buy = action();
        buy.click();
        buy.click();
        const saved = JSON.parse(localStorage.getItem('bigfight_save_v1'));
        const cost = item.goldCost ?? item.unlock?.cost ?? 0;
        if (saved.gold !== gold - cost || saved[field].filter((v) => v === item.id).length !== 1 ||
            Object.keys(materials).some((key) => saved.materials[key] !== materials[key] - (item.recipe?.[key] ?? 0)) ||
            (tab === 2 && saved.equippedSidekick !== item.id)) out.faults.push(`incorrect purchase for ${item.id}`);
        await checkIntro(item, menuConfirm);
      }
    }
    return out;
  });
  found.push(...result.faults);
}

/** A silent walk through every screen, filmed from the page's own frames. */
/**
 * The journey film: the hub's cards, the campaign road walked with the arrow
 * keys, the fighter board, the Market (a thing you cannot make yet, one you
 * can, crafting it, the other shelves), then a real fight lost: the fighter
 * is dropped past the stage's edge until the lives run out, and the game's
 * own end of fight opens the results.
 */
async function journeyWalk(page) {
  await show(page, 'hub');
  await page.waitForTimeout(2500);
  await show(page, 'map');
  await page.waitForTimeout(800);
  for (const press of ['ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight']) {
    await page.keyboard.press(press);
    await page.waitForTimeout(750);
  }
  await page.waitForTimeout(600);

  await show(page, 'fighter');
  for (const id of ['volt', 'grim', 'kaze']) {
    await page.evaluate((id) => document.querySelector(`[data-tile-id="${id}"]`)?.click(), id);
    await page.waitForTimeout(1100);
  }

  await show(page, 'market');
  const pick = async (state) => {
    await page.evaluate((state) => document.querySelector(`.bf-shop-tile.bf-shop-${state}:not(.bf-tile-selected)`)?.click(), state);
    await page.waitForTimeout(1300);
  };
  await pick('short');
  await pick('ready');
  await page.evaluate(() => document.querySelector('.bf-shop-action:not(:disabled)')?.click());
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.querySelector('.bf-intro-done')?.click());
  for (const tab of ['FIGHTERS', 'SIDEKICKS']) {
    await page.evaluate((tab) => [...document.querySelectorAll('.bf-tab')].find((b) => b.textContent.trim() === tab)?.click(), tab);
    await page.waitForTimeout(1500);
  }

  // A real campaign fight, lost the way a player loses: off the edge, three times.
  await page.evaluate(() => window.__bf.flow.startLevel(window.__bf.game, 3, 'kaze', 'rustyPistol'));
  await page.waitForTimeout(2500);
  const lost = await page.evaluate(async () => {
    const g = window.__bf.game;
    for (let tries = 0; tries < 40; tries += 1) {
      const top = g.screens.top;
      if (top?.constructor?.name === 'ResultsScreen') return true;
      const player = top?.players?.[0];
      const blast = top?.stage?.def?.blast;
      if (player?.alive && blast) {
        player.body.pos.y = blast.bottom - 6;
        player.body.vel.y = -20;
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    return false;
  });
  if (!lost) throw new Error('the fight did not end in a loss');
  await page.waitForTimeout(8000);
}

/**
 * The pages film, on the full save: the hub, Quick Battle changing its stage
 * and its computer player, a full trophy row's prize pressed and paid, then
 * the fighter page trying on each look.
 */
async function pagesWalk(page) {
  await show(page, 'hub');
  await page.waitForTimeout(1600);
  await show(page, 'quick');
  await page.waitForTimeout(1800);
  for (const stage of ['ghostship', 'cavern', 'volcano', 'rooftop']) {
    await page.evaluate((stage) => document.querySelector(`.bf-stage-card[data-pick="${stage}"]:not([aria-disabled="true"])`)?.click(), stage);
    await page.waitForTimeout(1400);
  }
  for (const skill of ['2', '7']) {
    await page.evaluate((skill) => document.querySelector(`[data-option="cpu"] [data-pick="${skill}"]`)?.click(), skill);
    await page.waitForTimeout(1100);
  }

  await page.evaluate(() => {
    const { game, flow } = window.__bf;
    game.save.claimed = game.save.claimed.filter((id) => id !== 'row:story');
    flow.goModeSelect(game);
    document.querySelector('button[aria-label^="Trophies "]').click();
  });
  await page.waitForTimeout(2200);
  const prize = page.locator('.bf-trophy-row[data-row="story"] .bf-shelf-prize [data-prize="story"]');
  if (await prize.count() !== 1) throw new Error('the story row has no prize to press');
  await prize.click();
  await page.waitForTimeout(2600);

  await show(page, 'fighterpage');
  await page.waitForTimeout(1800);
  const looks = await page.evaluate(() => [...document.querySelectorAll('.bf-look:not([aria-disabled="true"])')].map((card) => card.dataset.pick));
  if (looks.length < 2) throw new Error('the fighter page has fewer than two looks to try');
  for (const look of [...looks.slice(1), looks[0]]) {
    await page.evaluate((look) => document.querySelector(`.bf-look[data-pick="${look}"]`)?.click(), look);
    await page.waitForTimeout(1400);
  }
}

/**
 * The front door film: the title's arrival, Play pressed (the first lesson
 * skipped when offered), the hub's own fighter poked into a dance, the
 * campaign card, a level's FIGHT!, a fighter and a weapon picked on the
 * boards, a few seconds of the fight, the level cleared, and the whole
 * results show played out.
 */
async function frontWalk(page) {
  // A player's press: the mouse at the middle of the thing. Breathing buttons
  // never hold still, so Playwright's own click would wait on them for ever.
  const press = async (selector) => {
    const target = page.locator(selector).first();
    await target.waitFor({ state: 'visible', timeout: 15000 });
    const box = await target.boundingBox();
    if (!box) throw new Error(`front walk: ${selector} has no box`);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  await show(page, 'title');
  await page.waitForTimeout(3200);
  await press('.bf-title-play');
  await page.waitForTimeout(2600);
  // A save that has not had the first lesson is offered it first: skip it, as a player may.
  if (await page.evaluate(() => window.__bf.game.screens.top?.constructor.name === 'LessonOfferScreen')) {
    await press('.bf-lesson-skip');
    await page.waitForTimeout(2600);
  }
  await press('.bf-hub-hero-poke');
  await page.waitForTimeout(3800);
  await press('[data-mode="campaign"]');
  await page.waitForTimeout(2200);
  await press('.bf-level-card-fight');
  await page.waitForTimeout(1600);
  for (const id of ['grim', 'volt']) {
    await press(`[data-tile-id="${id}"]`);
    await page.waitForTimeout(1000);
  }
  await press('.bf-select-go');
  await page.waitForTimeout(1400);
  await press('[data-tile-id="laserRifle"]');
  await page.waitForTimeout(1000);
  await press('.bf-select-go');
  await page.waitForTimeout(3500);
  // Six seconds of the fight, then the level is cleared through the game's own
  // clear (its victory beat, then the real payout and results): a campaign
  // level is won against waves of mobs, which no script plays well.
  await page.waitForTimeout(6000);
  const won = await page.evaluate(async () => {
    const g = window.__bf.game;
    const top = g.screens.top;
    if (top?.constructor?.name !== 'GameplayScreen') return false;
    top.beginLevelCleared(g);
    for (let tries = 0; tries < 40; tries += 1) {
      if (g.screens.top?.constructor?.name === 'ResultsScreen') return g.screens.top.top?.celebrate === true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  });
  if (!won) throw new Error('the fight did not end in a win');
  await page.waitForTimeout(14000);
}

/**
 * Sets up one moment's page and returns what to do once the film runs: the
 * press that starts the moment and the wait for it to play out.
 */
async function momentWalk(page, walk) {
  const pause = (ms) => page.waitForTimeout(ms);
  if (walk === 'chest' || walk === 'board') {
    await openPrizes(page, walk === 'board');
    await pause(900);
    return async () => {
      await pause(700);
      await page.locator(walk === 'board' ? '[data-prize="board"]' : CHEST).click();
      await pause(3400);
    };
  }
  if (walk === 'level' || walk === 'look') {
    // The fighter page remembers what it has shown: forget a level, or the looks, so the moment plays.
    await page.evaluate(() => window.__bf.flow.goModeSelect(window.__bf.game));
    await pause(900);
    return async () => {
      await page.evaluate(async (walk) => {
        localStorage.removeItem('bigfight_seen_v1');
        const memory = await import('/bigfight/src/ui/prizeMemory.ts');
        const { game } = window.__bf;
        memory.seenLevel(game.save, 'volt');
        const seen = JSON.parse(localStorage.getItem('bigfight_seen_v1'));
        if (walk === 'level') seen.levels.volt = 1;
        else seen.looks = seen.looks.filter((key) => !key.startsWith('volt:'));
        localStorage.setItem('bigfight_seen_v1', JSON.stringify(seen));
        const { FighterPageScreen } = await import('/bigfight/src/screens/FighterPageScreen.ts');
        game.screens.replace(new FighterPageScreen('volt', () => {}));
      }, walk);
      await pause(4200);
    };
  }
  if (walk === 'break') {
    await page.evaluate(() => window.__bf.flow.goModeSelect(window.__bf.game));
    await pause(900);
    return async () => {
      await pause(500);
      await show(page, 'boss-break');
      await pause(3200);
    };
  }
  return async () => {
    await show(page, 'controls');
    await pause(3500);
    for (const tab of ['CONTROLLER', 'TOUCH']) {
      await page.evaluate((tab) => [...document.querySelectorAll('.bf-control-tabs button')].find((button) => button.textContent.trim() === tab)?.click(), tab);
      await pause(3000);
    }
  };
}

/**
 * A picked card on a page (raised, ringed, on top of its neighbours) covers
 * no words outside itself (a tab's label, a heading, a neighbour's name) and
 * no other button's face. Each line of words near a picked card is tested at
 * points across it, down to its last pixel; any point under the card's drawn
 * box (its lift and growth included) is a fault, and so is any button it
 * overlaps by more than 1 px each way.
 */
async function pickedClear(page) {
  return page.evaluate(() => {
    const faults = [];
    for (const card of document.querySelectorAll('#ui .bf-pic-picked')) {
      const box = card.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const walker = document.createTreeWalker(document.getElementById('ui'), NodeFilter.SHOW_TEXT);
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const holder = text.parentElement;
        if (!text.textContent.trim() || !holder || card.contains(holder) || holder.closest('.bf-sr, [aria-hidden="true"]')) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const line of range.getClientRects()) {
          if (line.width < 1 || line.right < box.left || line.left > box.right || line.bottom < box.top || line.top > box.bottom) continue;
          const shown = getComputedStyle(holder);
          if (shown.visibility === 'hidden' || Number(shown.opacity) < 0.05) continue;
          let under = 0;
          for (let i = 0; i < 12; i += 1) for (let j = 0; j < 8; j += 1) {
            const x = line.left + ((i + 0.5) / 12) * line.width;
            const y = line.top + (j / 7) * (line.height - 1);
            if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) under += 1;
          }
          if (under > 0) faults.push(`the picked ${card.className.split(' ')[0]} covers "${text.textContent.trim().slice(0, 24)}" (${Math.round((under / 96) * 100)}% of its line)`);
        }
      }
      for (const other of document.querySelectorAll('#ui button')) {
        if (card.contains(other) || other.contains(card)) continue;
        const face = other.getBoundingClientRect();
        const wide = Math.min(face.right, box.right) - Math.max(face.left, box.left);
        const tall = Math.min(face.bottom, box.bottom) - Math.max(face.top, box.top);
        if (face.width > 0 && wide > 1 && tall > 1) faults.push(`the picked ${card.className.split(' ')[0]} covers the "${(other.getAttribute('aria-label') || other.textContent).trim().slice(0, 24)}" button by ${tall.toFixed(1)} px`);
      }
    }
    return faults;
  });
}

/**
 * A break's call, once it has slammed in and moved up out of the way, covers
 * nothing of the fight to come: no part of the foe's picture and no part of
 * your fighter or the plinth. Points on a grid over the call's words are
 * tested against the foe pictures' own pixels and the stage's drawing; more
 * than 1 in 50 on a drawing is a fault.
 */
async function breakRest(page) {
  await page.waitForFunction(() => !!document.querySelector('.bf-break-words-rest'), null, { timeout: 6000 }).catch(() => {});
  // The move up is a quarter-second transition.
  await page.waitForTimeout(600);
  return page.evaluate(() => {
    const words = document.querySelector('.bf-break-words-rest');
    if (!words) return ['the call never moved out of the way'];
    const boxes = [...words.children].map((node) => node.getBoundingClientRect()).filter((box) => box.width > 0);
    const points = [];
    for (const box of boxes) {
      for (let i = 0; i < 24; i += 1) for (let j = 0; j < 6; j += 1) points.push([box.left + ((i + 0.5) / 24) * box.width, box.top + ((j + 0.5) / 6) * box.height]);
    }
    const faults = [];
    const share = (hits) => hits / points.length;
    // The foe pictures, read at their drawn size.
    for (const foe of document.querySelectorAll('.bf-break-foe')) {
      const box = foe.getBoundingClientRect();
      if (!foe.complete || box.width < 2 || box.height < 2) continue;
      const copy = document.createElement('canvas');
      copy.width = Math.round(box.width);
      copy.height = Math.round(box.height);
      const context = copy.getContext('2d');
      context.drawImage(foe, 0, 0, copy.width, copy.height);
      const { data } = context.getImageData(0, 0, copy.width, copy.height);
      const hits = points.filter(([x, y]) => {
        const px = Math.round(x - box.left);
        const py = Math.round(y - box.top);
        return px >= 0 && py >= 0 && px < copy.width && py < copy.height && data[(py * copy.width + px) * 4 + 3] > 40;
      }).length;
      if (share(hits) > 0.02) faults.push(`the call at rest covers the foe (${Math.round(share(hits) * 100)}% of its words)`);
    }
    // The stage's drawing: your fighter and the plinth.
    const stage = window.__bf.game.screens.top?.stage;
    const canvas = stage?.host?.querySelector('canvas.bf-stage-canvas');
    if (canvas) {
      stage.moved = true;
      stage.render();
      const copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext('2d');
      context.drawImage(canvas, 0, 0);
      const { data } = context.getImageData(0, 0, copy.width, copy.height);
      const rect = canvas.getBoundingClientRect();
      const hits = points.filter(([x, y]) => {
        const px = Math.round(((x - rect.left) * copy.width) / rect.width);
        const py = Math.round(((y - rect.top) * copy.height) / rect.height);
        return px >= 0 && py >= 0 && px < copy.width && py < copy.height && data[(py * copy.width + px) * 4 + 3] > 40;
      }).length;
      if (share(hits) > 0.02) faults.push(`the call at rest covers your fighter (${Math.round(share(hits) * 100)}% of its words)`);
    }
    return faults;
  });
}

/**
 * How a page's moments move, judged frame by frame while one plays (a chest
 * opened, the board's look, a level gained, a look lit up, a break arriving):
 *   - nothing arrives in one frame: it takes at least 8 frames, moves or grows
 *     on its way (never only fades) and overshoots 1.05 to 1.15 before it settles
 *     (past its place, larger than its size, or for a thing that slams down
 *     from big, smaller than its size by that much);
 *   - nothing that has settled moves or resizes by more than 1 px in a frame
 *     unless it is animating itself (something else arriving never shoves it);
 *   - two things never start arriving within 3 frames of each other.
 * Every element under #ui is read on every drawn frame: its box, its opacity
 * (with its parents'), its words, and whether it or a parent is animating.
 * Times are the frames' own, counted in sixtieths of a second (`FRAME_MS`).
 *
 * What is judged is the page's own moment. A prize's moment starts when its
 * show does (the page has arrived by then); a break's is the page arriving.
 * The screen change itself (the old screen leaving, the top bar every screen
 * shares) is the shell's and is not judged here. A thing that arrives inside
 * another moving thing moves with it and is judged as part of it; a box that
 * arrives standing still round moving pieces is judged by its pieces. A row
 * drawn again in the same place with the same words is the same thing, not
 * a new one.
 */

async function motionFlow(page, walk, found) {
  const act = await momentWalk(page, walk);
  await page.evaluate(() => {
    const ui = document.getElementById('ui');
    const ids = new WeakMap();
    const record = { on: true, frames: [], names: [], parents: [], shared: [], paints: [] };
    window.__motion = record;
    const label = (node) => {
      const words = (node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28);
      const kind = typeof node.className === 'string' ? node.className.split(' ').find((name) => name.startsWith('bf-')) ?? node.tagName.toLowerCase() : node.tagName.toLowerCase();
      return words ? `${kind} "${words}"` : kind;
    };
    const idOf = (node) => {
      let id = ids.get(node);
      if (id === undefined) {
        id = record.names.length;
        ids.set(node, id);
        record.names.push(label(node));
        record.parents.push(-1);
        // The shell's: a screen's root and the top bar every screen shares.
        record.shared.push(node.parentElement === ui || !!node.closest('.bf-topbar') ? 1 : 0);
        // Whether the box draws anything of its own (a fill, a border, a shadow, a picture), or only holds pieces.
        const style = getComputedStyle(node);
        const fill = style.backgroundColor.match(/[\d.]+/g);
        record.paints.push(/^(IMG|CANVAS|SVG|svg|VIDEO)$/.test(node.tagName) || style.backgroundImage !== 'none' || style.boxShadow !== 'none'
          || parseFloat(style.borderTopWidth) + parseFloat(style.borderLeftWidth) > 0 || (fill && fill.length === 4 && Number(fill[3]) > 0) || (fill && fill.length === 3) ? 1 : 0);
      }
      // Where it stands now: a stage's canvas moves on from screen to screen.
      if (node.parentElement && node.parentElement !== ui) record.parents[id] = idOf(node.parentElement);
      return id;
    };
    const ownWords = (node) => {
      let words = '';
      for (const child of node.childNodes) if (child.nodeType === 3) words += child.textContent;
      return words.trim();
    };
    const tick = (time) => {
      if (!record.on) return;
      // Styles first, so a piece added since the last frame has its animations.
      void document.body.offsetWidth;
      const moving = new Set();
      for (const animation of document.getAnimations()) {
        // A loop that never ends (a breath) is not the piece moving into place.
        if (animation.playState === 'running' && animation.effect?.target && animation.effect.getComputedTiming().endTime !== Infinity) moving.add(animation.effect.target);
      }
      const seen = new Map([[ui, 1]]);
      const animated = new Map([[ui, false]]);
      // The part of the window each box's children are seen through (boxes that clip cut it down).
      const view = new Map([[ui, { left: 0, top: 0, right: innerWidth, bottom: innerHeight }]]);
      const rows = [];
      for (const node of ui.querySelectorAll('*')) {
        // The old screen leaving, a reader-only line and the see-through catcher are never seen arriving.
        if (node.ownerSVGElement || node.closest('.bf-leaving-host, .bf-leaving, .bf-cer-said, .bf-cer-catch')) continue;
        const style = getComputedStyle(node);
        const shown = (seen.get(node.parentElement) ?? 1) * Number(style.opacity) * (style.visibility === 'hidden' ? 0 : 1);
        seen.set(node, shown);
        const runs = moving.has(node) || (animated.get(node.parentElement) ?? false);
        animated.set(node, runs);
        const seenThrough = view.get(node.parentElement) ?? view.get(ui);
        const whole = node.getBoundingClientRect();
        const clips = /(hidden|clip|auto|scroll)/.test(style.overflowX + style.overflowY);
        view.set(node, clips ? {
          left: Math.max(seenThrough.left, whole.left), top: Math.max(seenThrough.top, whole.top),
          right: Math.min(seenThrough.right, whole.right), bottom: Math.min(seenThrough.bottom, whole.bottom),
        } : seenThrough);
        if (shown < 0.02) continue;
        // Only the part that shows.
        const left = Math.max(whole.left, seenThrough.left);
        const top = Math.max(whole.top, seenThrough.top);
        const box = { left, top, width: Math.min(whole.right, seenThrough.right) - left, height: Math.min(whole.bottom, seenThrough.bottom) - top };
        if (box.width < 1 || box.height < 1) continue;
        rows.push([idOf(node), Math.round(box.left * 10) / 10, Math.round(box.top * 10) / 10, Math.round(box.width * 10) / 10,
          Math.round(box.height * 10) / 10, Math.round(shown * 100) / 100, moving.has(node) ? 2 : runs ? 1 : 0, ownWords(node),
          // The whole box too: how far a thing overshoots is read on its whole shape, not the part a clip shows.
          Math.round(whole.left * 10) / 10, Math.round(whole.top * 10) / 10, Math.round(whole.width * 10) / 10, Math.round(whole.height * 10) / 10]);
      }
      record.frames.push({ time, rows, show: !!ui.querySelector('.bf-cer-layer') });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  const record = await page.evaluate(() => {
    window.__motion.on = false;
    const { frames, names, parents, shared, paints } = window.__motion;
    delete window.__motion;
    return { frames, names, parents, shared, paints };
  });
  const judged = judgeMotion(record, walk === 'break' ? 'page' : 'show');
  // Kept beside the pictures, to read a fault's frames back.
  writeFileSync(join(out, `motion-${walk}-${page.viewportSize().width}x${page.viewportSize().height}.json`), JSON.stringify(record));
  for (const fault of judged.faults) found.push(fault);
  if (judged.arrivals.length === 0) found.push(`nothing arrived in the ${walk} moment: the walk did not play it`);
  return { frames: record.frames.length, seconds: +((record.frames.at(-1).time - record.frames[0].time) / 1000).toFixed(2), arrivals: judged.arrivals };
}

/**
 * The three rules above over one recording. `from` is when the moment starts:
 * `show`, the first frame a prize's show is up; `page`, the first frame.
 */
function judgeMotion({ frames, names, parents, shared, paints = [] }, from) {
  const FRAME_MS = 1000 / 60;
  const faults = [];
  const series = new Map();
  frames.forEach(({ rows }, index) => {
    for (const [id, x, y, w, h, shown, runs, words, ...whole] of rows) {
      if (!series.has(id)) series.set(id, new Map());
      const [wx = x, wy = y, ww = w, wh = h] = whole;
      series.get(id).set(index, { x, y, w, h, shown, runs, words, whole: { x: wx, y: wy, w: ww, h: wh } });
    }
  });
  const begin = from === 'show' ? Math.max(1, frames.findIndex(({ show }) => show)) : 1;
  if (from === 'show' && !frames.some(({ show }) => show)) return { faults: ['no prize show played'], arrivals: [] };
  const at = (index) => frames[index].time;
  const near = (a, b, px = 1) => Math.abs(a.x - b.x) <= px && Math.abs(a.y - b.y) <= px && Math.abs(a.w - b.w) <= px && Math.abs(a.h - b.h) <= px;
  const present = (row) => row && row.shown >= 0.05;
  const ancestors = (id) => {
    const out = [];
    for (let up = parents[id]; up !== undefined && up >= 0; up = parents[up]) out.push(up);
    return out;
  };
  // What was on the frame before, by kind: a row drawn again in its place is
  // not new (its words may have changed since its name was taken).
  const kind = (id) => names[id].split(' "')[0];
  const shownAt = (index) => {
    const out = new Map();
    for (const [id, rows] of series) {
      const row = rows.get(index);
      if (!present(row)) continue;
      if (!out.has(kind(id))) out.set(kind(id), []);
      out.get(kind(id)).push({ id, row });
    }
    return out;
  };

  // Arrivals: absent on one frame, present on the next, then settled.
  const arrivals = [];
  for (const [id, rows] of series) {
    if (shared[id]) continue;
    for (let index = begin; index < frames.length; index += 1) {
      const first = rows.get(index);
      if (!present(first) || present(rows.get(index - 1))) continue;
      const was = shownAt(index - 1).get(kind(id)) ?? [];
      if (was.some(({ id: other, row }) => other !== id && near(row, first, 2) && !present(series.get(other).get(index)))) continue;
      let settled = -1;
      for (let end = index; end < frames.length && settled < 0; end += 1) {
        const last = rows.get(end);
        if (!present(last)) break;
        // Settled: its own animation is over, and it holds still for 8 frames of time (the
        // recorder takes several rows a frame, so a pause at the top of an overshoot is not a rest).
        const until = at(end) + 8 * FRAME_MS;
        if (at(frames.length - 1) < until) break;
        let still = last.runs !== 2;
        for (let k = end + 1; k < frames.length && at(k) <= until && still; k += 1) {
          const row = rows.get(k);
          still = !!row && near(row, last) && Math.abs(row.shown - last.shown) <= 0.03;
        }
        if (still) settled = end;
      }
      if (settled < 0) continue;
      arrivals.push({ id, start: index, settled, moving: first.runs === 2 });
    }
  }
  // A thing that comes into view inside a moving thing while that one is
  // arriving is carried in by it, and is part of it. A box that arrives
  // standing still and draws nothing of its own (it only holds pieces) is
  // judged by the moving pieces that arrive in it.
  const carrying = (outer, arrival) => at(arrival.start) >= at(outer.start) - FRAME_MS && arrival.start <= outer.settled;
  const judged = arrivals.filter((arrival) => {
    const outer = arrivals.filter((other) => other !== arrival && ancestors(arrival.id).includes(other.id) && carrying(other, arrival));
    if (outer.some((other) => other.moving)) return false;
    if (!arrival.moving && outer.length > 0) return false;
    const holds = arrivals.some((other) => other !== arrival && other.moving && ancestors(other.id).includes(arrival.id));
    if (!arrival.moving && holds && !paints[arrival.id]) return false;
    return true;
  });
  for (const { id, start, settled } of judged) {
    const rows = series.get(id);
    const frameCount = Math.round((at(settled) - at(start - 1)) / FRAME_MS);
    const name = names[id];
    if (frameCount < 8) {
      faults.push(`${name} arrives in ${frameCount} frame${frameCount === 1 ? '' : 's'}, under 8`);
      continue;
    }
    // Read on whole boxes: a thing sliding in from behind a clip is not growing.
    const shape = (k) => rows.get(k)?.whole;
    const top = shape(settled);
    const begun = shape(start);
    let travelled = 0;
    let grow = 1;
    let past = 0;
    let sized = false;
    // A thing that slams down from big overshoots by going under its size.
    const shrinks = top.w > 4 && top.h > 4 && begun.w > top.w * 1.02 && begun.h > top.h * 1.02;
    // Travel is the centre's: a thing growing from its middle does not travel.
    const mid = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
    const end = mid(top);
    const dx = end.x - mid(begun).x;
    const dy = end.y - mid(begun).y;
    const span = Math.hypot(dx, dy);
    for (let k = start; k <= settled; k += 1) {
      const box = shape(k);
      if (!box) continue;
      travelled = Math.max(travelled, Math.abs(box.x - top.x), Math.abs(box.y - top.y), Math.abs(box.w - top.w), Math.abs(box.h - top.h));
      if (shrinks) grow = Math.max(grow, Math.min(top.w / box.w, top.h / box.h));
      else if (top.w > 4 && top.h > 4) grow = Math.max(grow, box.w / top.w, box.h / top.h);
      if (span > 2) past = Math.max(past, ((mid(box).x - end.x) * dx + (mid(box).y - end.y) * dy) / span / span);
      sized ||= top.w > 4 && top.h > 4 && Math.max(Math.abs(box.w / top.w - 1), Math.abs(box.h / top.h - 1)) > 0.03;
    }
    if (travelled < 1.5) {
      faults.push(`${name} only fades in`);
      continue;
    }
    // Overshoot is read in what moves it: its size when it grows or shrinks on
    // the way (a scale about any point also carries its middle along), else
    // its travel. Sampled frames can fall either side of the peak: 0.01 of
    // slack each way.
    const overshoot = sized ? grow : 1 + past;
    if (overshoot < 1.04 || overshoot > 1.16) faults.push(`${name} overshoots ${overshoot.toFixed(2)} before it settles, not 1.05 to 1.15`);
  }
  // Starts at least 3 frames apart.
  const starts = [...judged].sort((a, b) => at(a.start) - at(b.start));
  for (let k = 1; k < starts.length; k += 1) {
    const gap = (at(starts[k].start) - at(starts[k - 1].start)) / FRAME_MS;
    if (gap < 2.5) faults.push(`${names[starts[k - 1].id]} and ${names[starts[k].id]} start ${Math.round(gap)} frame${Math.round(gap) === 1 ? '' : 's'} apart, under 3`);
  }
  // Settled things stay put. A box whose own contents change (new words, a
  // piece flipping in it) is redrawn, not shoved: what sits beside it is judged.
  const busy = frames.map((_, index) => {
    const out = new Set();
    for (const [id, rows] of series) {
      const now = rows.get(index);
      const before = rows.get(index - 1);
      if (!now || !(now.runs === 2 || (before && before.words !== now.words) || (!before && present(now)))) continue;
      for (const up of ancestors(id)) out.add(up);
    }
    return out;
  });
  const shoved = new Map();
  for (const [id, rows] of series) {
    if (shared[id]) continue;
    for (let index = Math.max(7, begin); index < frames.length; index += 1) {
      const now = rows.get(index);
      const before = rows.get(index - 1);
      if (!present(now) || !present(before) || now.runs || before.runs || now.words !== before.words || near(now, before) || busy[index].has(id)) continue;
      let settled = true;
      for (let k = index - 6; k < index - 1 && settled; k += 1) {
        const a = rows.get(k);
        const b = rows.get(k + 1);
        settled = present(a) && present(b) && near(a, b, 0.5);
      }
      if (!settled) continue;
      const by = Math.max(Math.abs(now.x - before.x), Math.abs(now.y - before.y), Math.abs(now.w - before.w), Math.abs(now.h - before.h));
      shoved.set(id, Math.max(shoved.get(id) ?? 0, by));
    }
  }
  // A box whose parent was shoved moved with it: name the parent only.
  for (const [id, by] of shoved) {
    if (ancestors(id).some((up) => shoved.has(up))) continue;
    faults.push(`${names[id]} jumps ${by.toFixed(1)} px in one frame after it settled`);
  }
  return { faults, arrivals: judged.map(({ id, start, settled }) => `${names[id]} ${Math.round((at(start) - frames[0].time) / FRAME_MS)}+${Math.round((at(settled) - at(start - 1)) / FRAME_MS)}`) };
}

/**
 * A fighter on the page answers a press within 6 frames and blends into the
 * move: pressing the fighter on the fighter page (their three hits), then a
 * TRY button (the look). Each frame the stage draws, the fighter's shape is
 * read: every part's place against the middle of all of them, so the body
 * bobbing as it breathes does not count. The first drawn frame whose shape
 * moves past twice the breathing's largest change is the answer, and the
 * first frame's change must be under half the change of the move's first
 * 12 frames (a snap does it all at once). A player always
 * arrives here by pressing, so the page gets one real press first (on its
 * Looks tab, already chosen): the sound starting up on a first press is not
 * the fighter's answer. The fighter's own idle cheer is held off while it is
 * measured, and a cheer already playing is let finish: the breathing is the
 * still picture the answer is read against. How long each press's own
 * handler took is kept.
 */
async function reactFlow(page, found) {
  const FRAME_MS = 1000 / 60;
  await page.evaluate(async () => {
    const { game } = window.__bf;
    const { FighterPageScreen } = await import('/bigfight/src/screens/FighterPageScreen.ts');
    game.screens.replace(new FighterPageScreen('volt', () => {}));
  });
  await page.waitForTimeout(2500);
  await page.locator('.bf-fighter-tabs .bf-page-picked').click();
  await page.waitForTimeout(600);
  const answers = {};
  for (const [press, selector] of [['fighter', '.bf-fighter-poke'], ['TRY', '.bf-fighter-page .bf-look-try']]) {
    const read = await page.evaluate(async (selector) => {
      const stage = window.__bf.game.screens.top.stage;
      for (const fighter of stage.fighters) fighter.fidgetIn = 1e9;
      for (let wait = 0; wait < 60 && stage.fighters.some((fighter) => fighter.act); wait += 1) await new Promise((resolve) => setTimeout(resolve, 100));
      await new Promise((resolve) => setTimeout(resolve, 400));
      const canvas = stage.host.querySelector('canvas');
      const small = document.createElement('canvas');
      small.width = 240;
      small.height = Math.max(1, Math.round((240 * canvas.height) / canvas.width));
      const context = small.getContext('2d', { willReadFrequently: true });
      const shots = [];
      let lastShape = null;
      const render = stage.render;
      stage.render = function (...args) {
        const out = render.apply(this, args);
        context.clearRect(0, 0, small.width, small.height);
        context.drawImage(canvas, 0, 0, small.width, small.height);
        const { data } = context.getImageData(0, 0, small.width, small.height);
        // A call that drew nothing new reads back empty: only drawn frames count.
        let drawn = false;
        for (let i = 3; i < data.length && !drawn; i += 4) drawn = data[i] > 0;
        if (!drawn) return out;
        // The change is the fighter's shape, not the picture: every part's
        // place against the middle of all of them, so the stance's bounce (the
        // whole body moving together) reads still and an arm swinging does not.
        const rig = stage.fighters[0]?.rig;
        const parts = [];
        if (rig) {
          rig.root.updateMatrixWorld(true);
          const at = new rig.root.position.constructor();
          rig.root.traverse((node) => { if (node.isMesh) parts.push(node.getWorldPosition(at.clone())); });
        }
        const middle = parts.reduce((sum, p) => sum.add(p), parts[0]?.clone().multiplyScalar(0) ?? null);
        if (middle) middle.multiplyScalar(1 / parts.length);
        const shape = parts.map((p) => p.sub(middle));
        if (lastShape && lastShape.length === shape.length) {
          let moved = 0;
          for (let i = 0; i < shape.length; i += 1) moved += shape[i].distanceTo(lastShape[i]);
          shots.push({ time: performance.now(), change: +(moved / shape.length * 1000).toFixed(2) });
        }
        lastShape = shape;
        return out;
      };
      await new Promise((resolve) => setTimeout(resolve, 1000));
      // A TRY in a look the fighter is not wearing: the second one shown.
      const shown = [...document.querySelectorAll(selector)].filter((node) => node.getClientRects().length > 0);
      const button = shown[1] ?? shown[0];
      if (!button) { stage.render = render; return null; }
      const pressed = performance.now();
      button.click();
      const handled = performance.now() - pressed;
      await new Promise((resolve) => setTimeout(resolve, 1200));
      stage.render = render;
      return { pressed, shots, handled };
    }, selector);
    if (!read) {
      found.push(`no ${press} button to press on the fighter page`);
      continue;
    }
    const calm = read.shots.filter(({ time }) => time < read.pressed);
    const floor = Math.max(...calm.map(({ change }) => change), 0) * 2 + 0.5;
    const after = read.shots.filter(({ time }) => time >= read.pressed);
    const first = after.findIndex(({ change }) => change > floor);
    if (first < 0) {
      found.push(`the fighter does not answer the ${press} press (breathing moves its parts ${Math.max(...calm.map(({ change }) => change), 0)} a frame, the most after it ${Math.max(...after.map(({ change }) => change), 0)}, in thousandths of a unit)`);
      continue;
    }
    const frames = Math.round((after[first].time - read.pressed) / FRAME_MS);
    const move = after.slice(first, first + 12).reduce((sum, { change }) => sum + change, 0);
    const share = after[first].change / move;
    answers[press] = { frames, firstShare: +share.toFixed(2), handlerMs: +read.handled.toFixed(1), breathing: Math.max(...calm.map(({ change }) => change), 0), firstMove: after[first].change };
    if (frames > 6) found.push(`the fighter answers the ${press} press after ${frames} frames, over 6`);
    if (share >= 0.5) found.push(`the fighter snaps on the ${press} press: its first frame is ${Math.round(share * 100)}% of the move's first 12`);
  }
  return answers;
}

/**
 * The results films: a real level 3 fight on a save two levels in, ended
 * by the game's own ending, then the whole results show to its end with no
 * key pressed. `win` clears the level for the first time with every star
 * (it opens Rumble Road), its score set to 30 knock-outs of mobs and 10 of
 * fighters before the clear so the real payout carries Kaze up two fighter
 * levels whichever stars the fight earns; `loss` drops
 * the fighter off the stage until the lives run out.
 */
async function resultsWalk(page, won) {
  await page.evaluate(() => {
    const g = window.__bf.game;
    g.save.settings.controlsSeen = true;
    g.save.levelsBeaten = 2;
    g.save.mastery.kaze = 59;
    window.__bf.flow.startLevel(g, 3, 'kaze', 'rustyPistol');
  });
  await page.waitForTimeout(4500);
  // Marks for the film: when the fight's end begins and when results open, on the screencast's clock.
  await page.evaluate(() => {
    const g = window.__bf.game;
    const now = () => (performance.timeOrigin + performance.now()) / 1000;
    window.__filmMarks = { end: now() };
    const watch = () => {
      if (g.screens.top?.constructor?.name === 'ResultsScreen') window.__filmMarks.results = now();
      else requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  const ended = await page.evaluate(async (won) => {
    const g = window.__bf.game;
    if (won) {
      const top = g.screens.top;
      if (top?.constructor?.name !== 'GameplayScreen') return false;
      top.matchState.slots[0].mobKos = 30;
      top.matchState.slots[0].kos = 10;
      top.beginLevelCleared(g);
    }
    for (let tries = 0; tries < 60; tries += 1) {
      const top = g.screens.top;
      if (top?.constructor?.name === 'ResultsScreen') return top.options.header.won === won;
      const player = top?.players?.[0];
      const blast = top?.stage?.def?.blast;
      if (!won && player?.alive && blast) {
        player.body.pos.y = blast.bottom - 6;
        player.body.vel.y = -20;
      }
      await new Promise((resolve) => setTimeout(resolve, won ? 250 : 1200));
    }
    return false;
  }, won);
  if (!ended) throw new Error(`the fight did not end in a ${won ? 'win' : 'loss'}`);
  const levels = await page.evaluate(() => window.__bf.game.screens.top.options.payouts.filter((payout) => payout.kind === 'mastery').map((payout) => payout.level));
  if (won && levels.length < 2) throw new Error(`the win gained ${levels.length} fighter levels, not two`);
  const unlocks = await page.locator('.bf-prize').count();
  if (won && unlocks < 1) throw new Error('the win unlocked nothing');
  await page.waitForFunction(() => [...document.querySelectorAll('.bf-rs-chips')].some((row) => row.dataset.done !== undefined), null, { timeout: 40000 });
  await page.waitForTimeout(3000);
  return page.evaluate(() => window.__filmMarks);
}

// ---- The level-clear show, frame by frame ----
//
// The four cases of the show are real fights ended by the game's own ending,
// then the results stepped one frame at a time with the game's loop stopped,
// so every frame is the same whoever runs it and however busy the machine
// is. Each frame records every piece of the results screen (its box, how
// solid it is, whether it or a box around it is moving), the fighter's move
// and where its joints are drawn. `showMotionFaults` reads the record:
//   - nothing arrives in one frame: an entrance takes at least 8 frames and
//     swells to 1.05 to 1.15 times its size before it settles;
//   - nothing that has settled jumps: a piece at rest never moves or resizes
//     by more than 1 px in a frame unless it moves itself;
//   - nothing vanishes: a piece leaves by travelling for at least 10 frames;
//   - two things never start within 3 frames of each other;
//   - a beat on stage never covers the title, the purse, a chip or a button;
//   - the fighter answers every beat within 6 frames, moves in more than one
//     way, and never snaps between poses: no joint moves more than 3.5% of
//     the window's height in one frame and then stops dead or turns back,
//     its step changing by more than 3.5% of the height in a frame (a
//     blended move carries on, each step most of the one before);
//   - each beat holds no longer than the design gives it, and the whole show
//     ends inside its budget;
//   - beat headlines and numbers are large enough at this size, and the end
//     is at most six chips that can be read.

/** What each case is: the save it starts from, the level, and how the fight ends. */
function showCases() {
  return {
  // A first clear of level 1 on a new save, as the owner played it: a fighter
  // level, every star, a new best time and four trophies.
  first: { level: 1, characterId: 'volt', weaponId: 'rustyPistol', won: true, kos: 20, mobKos: 0, budget: 7, setup: () => {} },
  // Level 1 again with the smallest fighter, every star and a faster time already held: gold and fighter points, nothing new.
  plain: { level: 1, characterId: 'shade', weaponId: 'rustyPistol', won: true, kos: 0, mobKos: 0, budget: 12, setup: (save) => {
    save.levelsBeaten = 1;
    save.purchasedCharacters.push('shade');
    save.medals['1'] = { clear: true, noKo: true, fast: true, bestFrames: 60 };
  } },
  // The first clear of level 3 (it opens Rumble Road), three fighter levels in one fight.
  big: { level: 3, characterId: 'kaze', weaponId: 'rustyPistol', won: true, kos: 70, mobKos: 30, budget: 12, setup: (save) => {
    save.levelsBeaten = 2;
    save.mastery.kaze = 59;
    save.medals['1'] = { clear: true, noKo: true, fast: true, bestFrames: 1800 };
    save.medals['2'] = { clear: true, noKo: false, fast: false, bestFrames: 0 };
  } },
  // Level 1 lost: the last life falls off the stage.
  loss: { level: 1, characterId: 'volt', weaponId: 'rustyPistol', won: false, budget: 12, setup: () => {} },
  };
}

/** The beat area's headline and number floors (px): 28 and 34 at 667x375, 44 and 56 at 1180x660, 64 and 80 at 1920x1080. */
function beatFloors(size) {
  const h = Math.min(size.height, size.width * (1080 / 1920));
  const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
  if (h <= 660) return { title: lerp(28, 44, (h - 375) / 285), number: lerp(34, 56, (h - 375) / 285) };
  return { title: lerp(44, 64, (h - 660) / 420), number: lerp(56, 80, (h - 660) / 420) };
}

/** Puts the case's save in place and starts its real fight, the loop still running until the fight is live. */
async function startShowCase(page, kase, calm = false) {
  const spec = showCases()[kase];
  await page.evaluate(async ({ spec, calm, setupText }) => {
    const g = window.__bf.game;
    const { freshSave } = await import('/bigfight/src/core/save.ts');
    const save = freshSave();
    save.settings.controlsSeen = true;
    save.settings.reducedMotion = calm;
    // eslint-disable-next-line no-new-func
    new Function('save', `(${setupText})(save)`)(save);
    Object.assign(g.save, save);
    window.__bf.flow.startLevel(g, spec.level, spec.characterId, spec.weaponId);
  }, { spec: { ...spec, setup: undefined }, calm, setupText: spec.setup.toString() });
  await page.waitForFunction(() => {
    const top = window.__bf.game.screens.top;
    return top instanceof window.__bf.GameplayScreen && top.players?.[0]?.alive;
  }, null, { timeout: 20000 });
  await page.waitForTimeout(3200);
  await page.evaluate(() => {
    const g = window.__bf.game;
    g.stop();
    window.__showStep = () => {
      g.input.update();
      g.screens.update(1 / 60);
      g.audio.syncSettings();
      g.screens.render(0);
      g.renderer.render(1 / 60);
    };
  });
}

/** Ends the fight the game's own way: the level cleared, or the last life dropped off the stage. */
async function endShowCase(page, kase) {
  const spec = showCases()[kase];
  await page.evaluate(({ spec }) => {
    const g = window.__bf.game;
    const top = g.screens.top;
    if (spec.won) {
      top.matchState.slots[0].mobKos = spec.mobKos;
      top.matchState.slots[0].kos = spec.kos;
      top.beginLevelCleared(g);
      window.__showPush = () => {};
    } else {
      // One life left, and it falls; the drop is pushed again on every frame until the fight is over.
      top.players[0].stocks = 1;
      window.__showPush = () => {
        const now = g.screens.top;
        const player = now?.players?.[0];
        const blast = now?.stage?.def?.blast;
        if (player?.alive && blast) {
          player.body.pos.y = blast.bottom - 6;
          player.body.vel.y = -20;
        }
      };
    }
  }, { spec: { ...spec, setup: undefined } });
}

/** Installs the per-frame sampler of the results screen. */
async function installShowSampler(page) {
  await page.evaluate(() => {
    let next = 1;
    let lastJoints = null;
    let lastSteps = null;
    const id = (node) => (node.__rid ??= next++);
    const tracked = '.bf-rs-head > *, .bf-results-purse, .bf-rs-chip, [data-piece]:not(.bf-rs-beat), .bf-results-actions button, .bf-results-skip';
    window.__showSample = () => {
      const g = window.__bf.game;
      const top = g.screens.top;
      const root = document.querySelector('#ui .bf-rs');
      if (top?.constructor?.name !== 'ResultsScreen' || !root) return { results: false };
      const moving = new Map();
      const isMoving = (node) => {
        if (moving.has(node)) return moving.get(node);
        let result = false;
        if (node !== root && node.parentElement) {
          const style = node.style;
          result = Boolean(style.transform || (style.opacity && style.opacity !== '1'))
            || node.getAnimations().some((animation) => animation.playState === 'running')
            || isMoving(node.parentElement);
        }
        moving.set(node, result);
        return result;
      };
      const opacityOf = (node) => {
        let opacity = 1;
        for (let at = node; at && at !== document.body; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
        return opacity;
      };
      const items = [];
      const nodes = [...root.querySelectorAll(tracked)];
      for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const opacity = opacityOf(node);
        const shown = rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && opacity >= 0.05 && !node.closest('.bf-rs-chip-waiting');
        let up = 0;
        for (let at = node.parentElement; at && at !== root; at = at.parentElement) {
          if (at.__rid && nodes.includes(at)) { up = at.__rid; break; }
        }
        const name = node.dataset.piece ?? node.dataset.chip ?? (node.matches('button') ? node.textContent.trim() : node.className.split(' ').find((part) => part.startsWith('bf-')) ?? node.tagName);
        items.push({
          id: id(node), up, name, shown,
          r: [rect.left, rect.top, rect.width, rect.height].map((n) => Math.round(n * 10) / 10),
          o: Math.round(opacity * 100) / 100,
          m: isMoving(node),
          l: Boolean(node.closest('[data-leaves]')),
          kind: node.matches('.bf-rs-chip') ? 'chip' : node.matches('button') ? 'button' : node.closest('.bf-rs-beat') ? 'beat' : node.closest('.bf-rs-head') ? 'head' : node.matches('.bf-results-purse') ? 'purse' : node.matches('.bf-results-skip') ? 'skip' : 'other',
        });
      }
      const on = top.on;
      // Sizes of the beat on stage, read only once it stands whole.
      let sizes = null;
      if (on && !on.leaving && !isMoving(on.box)) {
        const px = (selector) => [...on.box.querySelectorAll(selector)].filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden').map((node) => parseFloat(getComputedStyle(node).fontSize));
        sizes = { beat: on.box.dataset.beat, title: px('.bf-rs-title'), number: px('.bf-rs-num') };
      }
      // The fighter: their move, and where their joints are drawn (window px).
      const stage = top.stage;
      const fighter = stage?.fighters?.[0];
      const act = fighter?.act ? { kind: fighter.act.kind, age: Math.round(fighter.act.age * 1000) / 1000 } : null;
      let jump = 0;
      let jumped = '';
      if (fighter && stage.width > 1) {
        const host = stage.host.getBoundingClientRect();
        const joints = [];
        stage.scene.updateMatrixWorld(true);
        const drawn = (node) => {
          for (let at = node; at; at = at.parent) if (!at.visible) return false;
          return true;
        };
        // The rig's joints are groups, its parts meshes: where each drawn one
        // is, named by its path from the stage's holder, so the same joint of
        // a fighter rebuilt in another look is compared with itself.
        const walk = (node, path) => {
          const seen = new Map();
          for (const child of node.children) {
            const name = child.name || child.type;
            const nth = seen.get(name) ?? 0;
            seen.set(name, nth + 1);
            const key = `${path}/${name}${nth ? `:${nth}` : ''}`;
            if ((child.isGroup || child.isMesh) && !child.isSkinnedMesh && drawn(child)) {
              const world = child.getWorldPosition(child.position.clone());
              const point = stage.project(world.x, world.y, world.z);
              if (point) joints.push([host.left + point.x, host.top + point.y, key]);
            }
            walk(child, key);
          }
        };
        walk(fighter.holder, '');
        // A snap is a big step that goes nowhere after it: a joint that moves
        // far in one frame and on the next stops dead or turns back at once (a
        // pose put down whole, a turn applied raw). A blended move carries on
        // in the same direction, each step most of the one before, and one
        // that turns round slows first.
        const steps = new Map();
        if (lastJoints) {
          const before = new Map(lastJoints.map((joint) => [joint[2], joint]));
          for (const joint of joints) {
            const was = before.get(joint[2]);
            if (!was) continue;
            const step = [joint[0] - was[0], joint[1] - was[1]];
            steps.set(joint[2], step);
            const last = lastSteps?.get(joint[2]);
            if (!last) continue;
            const size = Math.hypot(last[0], last[1]);
            if (size < 1) continue;
            const onward = (step[0] * last[0] + step[1] * last[1]) / size;
            const change = Math.hypot(step[0] - last[0], step[1] - last[1]);
            if (onward < 0.4 * size && change > 0.035 * innerHeight && size > jump) {
              jump = size;
              jumped = `${joint[2].split('/').slice(-2).join('/')} (${last.map(Math.round).join(',')} then ${step.map(Math.round).join(',')} px)`;
            }
          }
        }
        lastJoints = joints;
        lastSteps = steps;
      }
      const row = root.querySelector('.bf-rs-chips');
      const spot = root.querySelector('.bf-rs-spot')?.getBoundingClientRect();
      return {
        results: true,
        spot: spot ? [spot.left, spot.top, spot.width, spot.height].map(Math.round) : null,
        items,
        beat: on ? { name: on.box.dataset.beat, leaving: on.leaving } : null,
        sizes,
        act,
        pose: fighter?.pose ?? null,
        jump: Math.round((jump / innerHeight) * 10000) / 10000,
        jumped,
        done: row?.dataset.done !== undefined,
        flying: top.flying,
      };
    };
  });
}

/**
 * Plays a case from the fight's end to the buttons, one frame at a time.
 * `shoot(frame)` is called after each frame is drawn (the films take their
 * pictures there). Returns the results' frames and the frame they opened on.
 */
async function stepShowCase(page, kase, { calm = false, shoot = null, lead = 0, tail = 60 } = {}) {
  await startShowCase(page, kase, calm);
  await installShowSampler(page);
  for (let f = 0; f < lead; f += 1) {
    await page.evaluate(() => window.__showStep());
    if (shoot) await shoot(f);
  }
  await endShowCase(page, kase);
  const frames = [];
  let doneAt = -1;
  for (let f = lead; f < lead + 60 * 40; f += 1) {
    const sample = await page.evaluate(() => {
      window.__showPush();
      window.__showStep();
      return window.__showSample();
    });
    if (shoot) await shoot(f);
    if (!sample.results) continue;
    frames.push(sample);
    if (sample.done && sample.flying === 0 && doneAt < 0) doneAt = frames.length - 1;
    if (doneAt >= 0 && frames.length - 1 - doneAt >= tail) break;
  }
  const summary = await page.evaluate(() => {
    const top = window.__bf.game.screens.top;
    return { won: top.options?.header?.won, payouts: top.options?.payouts?.map((p) => p.kind), steps: top.steps?.map((step) => (step.kind === 'tip' ? 'tip' : step.beats.map((beat) => beat.type).join('+'))) };
  });
  return { frames, doneAt, summary };
}

/** Every rule of movement, read from one case's frames. */
function showMotionFaults(frames, { size, calm, budget, doneAt }) {
  const out = [];
  if (frames.length === 0) return ['the results never opened'];
  const byId = new Map();
  frames.forEach((frame, f) => {
    for (const item of frame.items) {
      if (!byId.has(item.id)) byId.set(item.id, { name: item.name, up: item.up, kind: item.kind, at: new Array(frames.length).fill(null) });
      byId.get(item.id).at[f] = item;
    }
  });
  const shownAt = (track, f) => Boolean(track.at[f]?.shown);
  const same = (a, b, room) => a.r.every((n, i) => Math.abs(n - b.r[i]) <= room);
  const firstShown = (track) => track.at.findIndex((item) => item?.shown);
  const starts = [];
  for (const [rid, track] of byId) {
    const fs = firstShown(track);
    if (fs < 0) continue;
    // Entrances. A piece shown on the first frame was there behind the wipe; a
    // piece shown in the same frame as the piece around it arrives with it.
    const parent = track.up ? byId.get(track.up) : null;
    const withParent = parent && firstShown(parent) === fs;
    if (fs > 0 && !withParent) {
      starts.push({ f: fs, what: `${track.name} arrives` });
      if (!calm) {
        let settled = -1;
        for (let f = fs; f < frames.length; f += 1) {
          const item = track.at[f];
          if (!item?.shown || item.l) break;
          if (!item.m) { settled = f; break; }
        }
        if (settled < 0) {
          if (!track.at.slice(fs).some((item) => item?.l)) out.push(`${track.name} arrives at frame ${fs} and never settles`);
        } else {
          const final = track.at[settled].r;
          let peak = 0;
          for (let f = fs; f <= settled; f += 1) {
            const r = track.at[f].r;
            peak = Math.max(peak, r[2] / Math.max(1, final[2]), r[3] / Math.max(1, final[3]));
          }
          if (settled - fs < 8) out.push(`${track.name} arrives in ${settled - fs} frames (frame ${fs}), under 8`);
          if (peak < 1.05 || peak > 1.15) out.push(`${track.name} swells to ${peak.toFixed(3)} of its size as it arrives (frame ${fs}), not 1.05 to 1.15`);
        }
      }
    }
    // Leaving, jumping and vanishing.
    let leaveAt = -1;
    for (let f = 1; f < frames.length; f += 1) {
      const now = track.at[f];
      const was = track.at[f - 1];
      if (now?.l && leaveAt < 0 && was?.shown && !was.l) {
        // Marked to leave, it starts when it first moves: pieces of one beat are marked together
        // and set off a few frames apart.
        leaveAt = f;
        for (let g = f; g < frames.length; g += 1) {
          const step = track.at[g];
          const prior = track.at[g - 1];
          if (!step?.shown || !prior?.shown || !same(step, prior, 0.5)) { leaveAt = g; break; }
        }
        if (!(parent && parent.at[f]?.l && !parent.at[f - 1]?.l)) starts.push({ f: leaveAt, what: `${track.name} leaves` });
      }
      if (was?.shown && was.o >= 0.5 && !now?.shown) {
        if (leaveAt < 0) out.push(`${track.name} vanishes in one frame at frame ${f}`);
        else if (f - leaveAt < 10) out.push(`${track.name} leaves in ${f - leaveAt} frames (frame ${leaveAt}), under 10`);
      }
      if (f >= 2) {
        const before = track.at[f - 2];
        const rest = was?.shown && before?.shown && !was.m && !before.m && !was.l && same(was, before, 0.5);
        if (rest && now?.shown && !now.m && !now.l && !same(now, was, 1)) {
          out.push(`${track.name} jumps at frame ${f}: ${was.r.join(',')} to ${now.r.join(',')}`);
        }
      }
      if (calm && was?.shown && now?.shown && was.m && now.m) {
        const dx = Math.abs(now.r[0] + now.r[2] / 2 - (was.r[0] + was.r[2] / 2));
        const dy = Math.abs(now.r[1] + now.r[3] / 2 - (was.r[1] + was.r[3] / 2));
        if (dx > 1 || dy > 1) out.push(`with calm motion ${track.name} travels at frame ${f}`);
      }
    }
  }
  if (!calm) {
    starts.sort((a, b) => a.f - b.f);
    for (let i = 1; i < starts.length; i += 1) {
      if (starts[i].f - starts[i - 1].f < 3) out.push(`two things start ${starts[i].f - starts[i - 1].f} frames apart at frame ${starts[i].f}: ${starts[i - 1].what}, ${starts[i].what}`);
    }
  }
  // A beat on stage never covers the head, the purse, a chip, a button or the hint to skip.
  const overlap = (a, b) => Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]) > 2 && Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]) > 2;
  const covered = new Set();
  frames.forEach((frame, f) => {
    const beat = frame.items.filter((item) => item.kind === 'beat' && item.shown && !item.l && !item.up);
    const others = frame.items.filter((item) => item.shown && ['head', 'purse', 'chip', 'button', 'skip'].includes(item.kind));
    for (const a of beat) for (const b of others) {
      const key = `${a.name}/${b.name}`;
      if (!covered.has(key) && overlap(a.r, b.r)) {
        covered.add(key);
        out.push(`the ${a.name} beat covers ${b.name} at frame ${f}: ${a.r.map(Math.round).join(',')} over ${b.r.map(Math.round).join(',')} (the beat area ${frame.spot?.join(',')})`);
      }
    }
  });
  // The fighter answers every beat within 6 frames and never snaps between poses.
  const arrivals = [];
  frames.forEach((frame, f) => {
    if (frame.beat && !frame.beat.leaving && frames[f - 1]?.beat?.name !== frame.beat.name) arrivals.push({ f, name: frame.beat.name });
  });
  const actStarts = [];
  frames.forEach((frame, f) => {
    const was = frames[f - 1]?.act;
    if (frame.act && (!was || frame.act.kind !== was.kind || frame.act.age < was.age)) actStarts.push(f);
  });
  if (!calm) {
    for (const arrival of arrivals) {
      if (!actStarts.some((f) => f >= arrival.f && f - arrival.f <= 6)) out.push(`the fighter does not answer the ${arrival.name} beat within 6 frames (frame ${arrival.f})`);
    }
    const kinds = new Set(frames.map((frame) => frame.act?.kind).filter(Boolean));
    if (arrivals.length >= 2 && kinds.size < 2) out.push(`the fighter moves only one way through the show: ${[...kinds].join(', ') || 'nothing'}`);
    const snap = frames.slice(1).reduce((best, frame, f) => (frame.jump > best.jump ? { jump: frame.jump, f: f + 1, what: frame.jumped, act: frame.act ? `${frame.act.kind} at ${frame.act.age} s` : frame.pose } : best), { jump: 0 });
    if (snap.jump > 0.035) out.push(`the fighter snaps: ${snap.what} moves ${(snap.jump * 100).toFixed(1)}% of the window's height in one frame, then stops or turns back at once (frame ${snap.f}, ${snap.act})`);
  }
  // Each beat holds no longer than the design gives it; the show ends in its budget.
  const most = { loot: 1.6, xp: 2.2, mastery: 2.2, stars: 1.0, record: 0.8, trophy: 1.5, unlock: 2.0 };
  for (const arrival of arrivals) {
    const left = frames.findIndex((frame, f) => f > arrival.f && (!frame.beat || frame.beat.leaving || frame.beat.name !== arrival.name));
    const hold = ((left < 0 ? frames.length : left) - arrival.f) / 60;
    if (most[arrival.name] && hold > most[arrival.name] + 1 / 60) out.push(`the ${arrival.name} beat holds ${hold.toFixed(2)} s, over ${most[arrival.name]} s`);
  }
  if (doneAt < 0) out.push('the show never ended');
  else if (doneAt / 60 > budget) out.push(`the show takes ${(doneAt / 60).toFixed(2)} s, over its ${budget} s`);
  // Headlines and numbers large enough, on every beat at rest.
  const floors = beatFloors(size);
  const smallest = new Map();
  for (const frame of frames) {
    if (!frame.sizes) continue;
    const seen = smallest.get(frame.sizes.beat) ?? { title: Infinity, number: Infinity };
    seen.title = Math.min(seen.title, ...frame.sizes.title);
    seen.number = Math.min(seen.number, ...frame.sizes.number);
    smallest.set(frame.sizes.beat, seen);
  }
  for (const [beat, seen] of smallest) {
    if (seen.title < floors.title - 0.5) out.push(`the ${beat} beat's headline is ${seen.title.toFixed(1)}px, under ${floors.title.toFixed(1)}px`);
    if (seen.number !== Infinity && seen.number < floors.number - 0.5) out.push(`the ${beat} beat's number is ${seen.number.toFixed(1)}px, under ${floors.number.toFixed(1)}px`);
  }
  if (!calm && arrivals.length > 0 && smallest.size === 0) out.push('no beat stood whole long enough to be read');
  return { faults: out, arrivals, starts: starts.length, doneAt };
}

/** The end of the show, at rest: at most six chips that can be read, nothing overlapping, the fighter whole and large. */
async function showEndChecks(page, size) {
  const read = await page.evaluate(({ phone }) => {
    const out = [];
    const root = document.querySelector('#ui .bf-rs');
    if (!root) return { faults: ['no results screen'] };
    const shown = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden' && Number(getComputedStyle(node).opacity) > 0.05;
    const chips = [...root.querySelectorAll('.bf-rs-chips > .bf-rs-chip')].filter(shown);
    const rows = new Set(chips.map((chip) => {
      const box = chip.getBoundingClientRect();
      return Math.round((box.top + box.height / 2) / 8);
    }));
    if (chips.length > 6) out.push(`the end shows ${chips.length} chips, over six`);
    if (rows.size > 1) out.push(`the chips stand on ${rows.size} lines`);
    const waiting = root.querySelectorAll('.bf-rs-chip-waiting').length;
    if (waiting) out.push(`${waiting} chips never filled`);
    const floorIcon = phone ? 20 : 32;
    const floorNumber = phone ? 14 : 22;
    const sizes = [];
    for (const chip of chips) {
      const iconNode = chip.querySelector('.bf-rs-chip-icon, .bf-rs-chip-face, .bf-rs-chip-star, .bf-show-chip-thumb, .bf-show-chip-icon, img, svg');
      const icon = iconNode ? iconNode.getBoundingClientRect().height : 0;
      const value = chip.querySelector('.bf-rs-chip-value');
      const number = value ? parseFloat(getComputedStyle(value).fontSize) : parseFloat(getComputedStyle(chip).fontSize);
      sizes.push({ chip: chip.dataset.chip, icon: Math.round(icon), number: Math.round(number) });
      if (icon < floorIcon - 0.5) out.push(`the ${chip.dataset.chip} chip's picture is ${icon.toFixed(0)}px, under ${floorIcon}px`);
      if (number < floorNumber - 0.5) out.push(`the ${chip.dataset.chip} chip's number is ${number.toFixed(0)}px, under ${floorNumber}px`);
      const box = chip.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1) out.push(`the ${chip.dataset.chip} chip is off the screen`);
    }
    const beats = [...root.querySelectorAll('.bf-rs-beat:not(.bf-rs-beat-tip)')].filter((node) => [...node.querySelectorAll('[data-piece]')].some(shown));
    if (beats.length) out.push(`the end still shows ${beats.length} beat${beats.length === 1 ? '' : 's'}`);
    const prizes = [...root.querySelectorAll('.bf-prize')].filter(shown);
    if (root.querySelector('.bf-results-skip, .bf-rs-beat')) out.push('the level recap still plays sequential rewards');
    for (const node of root.querySelectorAll('.bf-prizes, .bf-recap-stats, .bf-recap')) {
      if (node.scrollHeight > node.clientHeight + 2 || node.scrollWidth > node.clientWidth + 2) out.push(node.className + ' clips level rewards');
    }
    const pieces = [
      ...prizes.map(node => [node.textContent, node]),
      ...[...root.querySelectorAll('.bf-recap-heading, .bf-recap-stats, .bf-prize-panel h2')].filter(shown).map(node => [node.className, node]),
      ...[...root.querySelectorAll('.bf-rs-head > *')].filter(shown).map((node) => [node.className.split(' ')[0], node]),
      ...[...root.querySelectorAll('.bf-results-purse')].filter(shown).map((node) => ['purse', node]),
      ...chips.map((node) => [`chip ${node.dataset.chip}`, node]),
      ...[...root.querySelectorAll('.bf-results-actions button')].filter(shown).map((node) => [node.textContent.trim(), node]),
      ...[...root.querySelectorAll('.bf-results-tip')].filter(shown).map((node) => ['tip', node]),
      ...[...root.querySelectorAll('.bf-rs-next')].filter(shown).map((node) => ['next level', node]),
    ];
    for (let i = 0; i < pieces.length; i += 1) {
      for (let j = i + 1; j < pieces.length; j += 1) {
        const a = pieces[i][1].getBoundingClientRect();
        const b = pieces[j][1].getBoundingClientRect();
        const wide = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const high = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (wide > 2 && high > 2) out.push(`at the end ${pieces[i][0]} overlaps ${pieces[j][0]} by ${wide.toFixed(0)}x${high.toFixed(0)}px`);
      }
    }
    if (!root.querySelector('.bf-results-actions button')) out.push('the end has no buttons');
    return { faults: out, sizes };
  }, { phone: size.phone });
  return read;
}

/** The fighter on the results: whole, uncut by any edge, and large (55% of the height, 45% on a phone). */
async function showStandChecks(page, size) {
  const height = await page.evaluate(() => {
    const stage = window.__bf.game.screens.top?.stage;
    const canvas = stage?.host?.querySelector('canvas.bf-stage-canvas');
    if (!canvas) return null;
    const fighter = stage.fighters[0];
    const plinth = fighter.plinth;
    if (plinth) plinth.visible = false;
    stage.moved = true;
    stage.render();
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const context = copy.getContext('2d');
    context.drawImage(canvas, 0, 0);
    const { data, width, height: rows } = context.getImageData(0, 0, copy.width, copy.height);
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < width; x += 2) {
        if (data[(y * width + x) * 4 + 3] > 40) {
          if (top < 0) top = y;
          bottom = y;
          break;
        }
      }
    }
    if (plinth) plinth.visible = true;
    stage.moved = true;
    stage.render();
    const rect = canvas.getBoundingClientRect();
    const sy = rect.height / rows;
    if (top < 0) return 0;
    return (Math.min(innerHeight, rect.top + bottom * sy) - Math.max(0, rect.top + top * sy)) / innerHeight;
  });
  // Then every move the fighter makes, which moves it on from the pose it ended on.
  const found = await stageChecks(page, size, 'results');
  const floor = size.phone ? 0.45 : 0.55;
  if (height === null) found.push('no fighter drawn on the results');
  else if (height < floor) found.push(`the fighter stands ${Math.round(height * 100)}% of the height, under ${Math.round(floor * 100)}%`);
  return { faults: found, height };
}

/** The four cases, and his case with calm motion, each played through frame by frame and read. */
async function showMotionFlow(page, found, size) {
  const evidence = {};
  const cases = [...Object.keys(showCases()).map((kase) => [kase, false]), ['first', true]];
  for (const [kase, calm] of cases) {
    const name = calm ? `${kase}-calm` : kase;
    const { frames, doneAt, summary } = await stepShowCase(page, kase, { calm });
    const spec = showCases()[kase];
    if (summary.won !== spec.won) found.push(`${name}: the fight ended in a ${summary.won ? 'win' : 'loss'}`);
    const read = showMotionFaults(frames, { size, calm, budget: spec.budget, doneAt });
    for (const fault of read.faults ?? read) found.push(`${name}: ${fault}`);
    const end = await showEndChecks(page, size);
    for (const fault of end.faults) found.push(`${name} end: ${fault}`);
    const preview = page.locator('.bf-rs-next');
    if (spec.won) {
      const expected = await page.evaluate((level) => window.__bf.data.LEVELS.find((item) => item.id === level + 1)?.name, spec.level);
      if (!await preview.isVisible() || !((await preview.textContent()) ?? '').includes(expected)) found.push(`${name}: next level missing or incorrect`);
    } else if (await preview.count()) found.push(`${name}: next level shown after a loss`);
    const stand = await showStandChecks(page, size);
    for (const fault of stand.faults) found.push(`${name} stand: ${fault}`);
    evidence[name] = {
      steps: summary.steps,
      seconds: doneAt >= 0 ? +(doneAt / 60).toFixed(2) : null,
      arrivals: read.arrivals?.map((arrival) => `${arrival.name}@${arrival.f}`),
      starts: read.starts,
      snap: +Math.max(...frames.slice(1).map((frame) => frame.jump)).toFixed(4),
      fighter: stand.height === null ? null : +stand.height.toFixed(3),
      chips: end.sizes,
    };
    // Each case starts from its own page, so nothing of one case is left in the next.
    page.reloadExpected = true;
    await page.reload();
    page.reloadExpected = false;
    await page.waitForFunction(() => window.__bf?.game?.renderer, null, { timeout: 30000 });
    await page.evaluate(() => (window.__menuShotsPage = true));
  }
  return evidence;
}

/**
 * A film of one case of the show at 60 frames a second, taken one stepped
 * frame at a time: half a second of the fight, its end, and the results to
 * a second and a half after the last chip settles. Writes
 * <out>/film-<size>-show-<case>.mp4 and, beside it, -marks.json with the
 * second the results open.
 */
async function recordShowFilm(size, kase) {
  const { context, page } = await openPage(size, 'fresh');
  const tag = `film-${size.name}-show-${kase}`;
  const frames = join(out, `${tag}-frames`);
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const shoot = (f) => page.screenshot({ path: join(frames, `${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 90 });
  const lead = 30;
  const { frames: shown, doneAt, summary } = await stepShowCase(page, kase, { shoot, lead, tail: 90 });
  await context.close();
  const mp4 = join(out, `${tag}.mp4`);
  const run = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '60', '-i', join(frames, '%05d.jpg'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2:flags=lanczos:in_range=pc:out_range=tv,format=yuv420p', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-movflags', '+faststart', '-an', mp4], { stdio: 'inherit' });
  if (run.status !== 0) throw new Error('ffmpeg failed');
  // The results open on the first frame after the fight's own ending finishes.
  const marks = { end: lead / 60, results: null, done: null, steps: summary.steps };
  const opened = await countFrames(frames) - shown.length;
  marks.results = +(opened / 60).toFixed(3);
  if (doneAt >= 0) marks.done = +((opened + doneAt) / 60).toFixed(3);
  // When each beat comes on stage, for pictures of one beat handing to the next.
  marks.beats = shown.flatMap((frame, f) => (frame.beat && !frame.beat.leaving && shown[f - 1]?.beat?.name !== frame.beat.name ? [{ name: frame.beat.name, at: +((opened + f) / 60).toFixed(3), frame: opened + f }] : []));
  writeFileSync(mp4.replace(/\.mp4$/, '-marks.json'), `${JSON.stringify(marks)}\n`);
  console.log(`film ${mp4} marks ${JSON.stringify(marks)}`);
}

async function countFrames(dir) {
  const { readdirSync } = await import('node:fs');
  return readdirSync(dir).filter((name) => name.endsWith('.jpg')).length;
}

async function recordFilm(size) {
  const filmState = filmWalk === 'pages' || MOMENT_WALKS.includes(filmWalk) ? 'all' : ['win', 'loss'].includes(filmWalk) ? 'fresh' : 'mid';
  const { context, page } = await openPage(size, filmState);
  // A moment's page is set up before the film starts, so the film opens on it.
  const moment = MOMENT_WALKS.includes(filmWalk) ? await momentWalk(page, filmWalk) : null;
  const frames = join(out, `film-${size.name}${filmWalk ? `-${filmWalk}` : ''}-frames`);
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const cdp = await context.newCDPSession(page);
  const stamps = [];
  let index = 0;
  cdp.on('Page.screencastFrame', async (frame) => {
    const file = join(frames, `${String(index).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(frame.data, 'base64'));
    stamps.push({ file, t: frame.metadata.timestamp });
    index += 1;
    await cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: size.width * (size.phone ? 2 : 1), maxHeight: size.height * (size.phone ? 2 : 1), everyNthFrame: 1 });
  const walk = filmWalk ? [] : ['title', 'hub', 'map', 'mapcard', 'fighter', 'weapon', 'market', 'results', 'settings'];
  if (filmWalk === 'journey') await journeyWalk(page);
  if (filmWalk === 'pages') await pagesWalk(page);
  if (filmWalk === 'front') await frontWalk(page);
  if (moment) await moment();
  const marks = filmWalk === 'win' || filmWalk === 'loss' ? await resultsWalk(page, filmWalk === 'win') : null;
  for (const screen of walk) {
    await show(page, screen);
    if (screen === 'fighter') {
      for (const id of ['volt', 'grim', 'kaze']) {
        await page.evaluate((id) => document.querySelector(`[data-tile-id="${id}"]`)?.click(), id);
        await page.waitForTimeout(900);
      }
    }
    if (screen === 'results') await page.waitForTimeout(1500);
    await page.waitForTimeout(1200);
  }
  await cdp.send('Page.stopScreencast');
  await context.close();
  // Frames arrive when the picture changes; hold each one until the next.
  const list = [];
  for (let i = 0; i < stamps.length; i += 1) {
    const next = stamps[i + 1]?.t ?? stamps[i].t + 0.5;
    list.push(`file '${stamps[i].file}'`, `duration ${Math.max(0.001, next - stamps[i].t).toFixed(4)}`);
  }
  list.push(`file '${stamps[stamps.length - 1].file}'`);
  const listFile = join(frames, 'list.txt');
  writeFileSync(listFile, `${list.join('\n')}\n`);
  const mp4 = join(out, `film-${size.phone ? 'phone' : 'desk'}${filmWalk ? `-${filmWalk}` : ''}.mp4`);
  const scale = size.phone ? `scale=${size.width * 2}:${size.height * 2}` : `scale=${size.width}:${size.height}`;
  const run = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-vf', `${scale}:flags=lanczos:in_range=pc:out_range=tv,fps=60,format=yuv420p`, '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-movflags', '+faststart', '-an', mp4], { stdio: 'inherit' });
  if (run.status !== 0) throw new Error('ffmpeg failed');
  if (marks) {
    // Seconds into the film of each mark (the film starts at the first frame).
    const at = Object.fromEntries(Object.entries(marks).map(([name, t]) => [name, +(t - stamps[0].t).toFixed(3)]));
    writeFileSync(mp4.replace(/\.mp4$/, '-marks.json'), `${JSON.stringify(at)}\n`);
    console.log(`marks ${JSON.stringify(at)}`);
  }
  console.log(`film ${mp4} from ${stamps.length} frames`);
}
