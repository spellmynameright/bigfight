// npm run starfall:test [-- --plans-only | --coop=19]
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { normalizeSave } from '../src/core/save.ts';
import { LEVELS, WORLD_ONE_END } from '../src/data/levels.ts';
import { assertOnlineConfig } from '../src/match/MatchConfig.ts';
import { advanceRoad, beginRoad, planEndless, planQuick, planRoadLeg } from '../src/match/modePlans.ts';
import { buildMatchConfig } from '../src/online/OnlineSession.ts';
import { modeAccess } from '../src/ui/modePages.ts';

const { values } = parseArgs({ options: { 'plans-only': { type: 'boolean' }, coop: { type: 'string' } } });
const levels = LEVELS.slice(WORLD_ONE_END);
const islands = ['kiteport', 'clockgarden', 'moonspire'];
const bosses = ['galeCrab', 'bellBloom', 'orbitOwl'];
assert.deepEqual(levels.map(l => l.id), [17, 18, 19, 20, 21, 22, 23, 24, 25]);
assert.deepEqual(levels.map(l => l.stageId), islands.flatMap(id => [id, id, id]));
assert.deepEqual(levels.map(l => l.bossId), bosses.flatMap(id => [undefined, undefined, id]));
if (values.coop !== undefined) assert.ok(!values['plans-only'] && levels.some(l => String(l.id) === values.coop));

// Find a normal Road seed whose team leg visits the newly won stage. Keep the
// entire unlocked pool so a stage falling out of the rotation fails this test.
function roadSeed(level, access) {
  for (let seed = 0; seed < 256; seed++) {
    const request = { access, characterId: 'volt', weaponId: 'rustyPistol', difficulty: 'normal', seed };
    let state = beginRoad(request);
    const fights = [];
    for (let i = 0; i < 6; i++) {
      const fight = planRoadLeg(request, state);
      fights.push(fight);
      state = advanceRoad(state, true, 0, fight.players.filter(p => p.teamId !== 1).map(p => p.characterId));
    }
    if (fights[3].stageId !== level.stageId) continue;
    assert.equal(fights[3].mode, 'teams');
    assert.equal(fights[5].level?.bossId, level.bossId);
    assert.equal(fights[5].level?.stageId, level.stageId);
    return seed;
  }
  assert.fail(`No Road team fight in ${level.stageId}`);
}

const cases = levels.map(level => {
  const { id, stageId } = level;
  const accessAt = levelsBeaten => modeAccess(normalizeSave({ version: 2, campaignSize: LEVELS.length, levelsBeaten }));
  const players = [['kaze', 'frostSaber'], ['grim', 'energyKatana']].map(([characterId, weaponId], slot) => ({
    playerId: 'player-' + slot, slot, characterId, weaponId, nickname: characterId, team: null,
    ready: true, connected: true, claimed: true, danceSeq: 0, levelsBeaten: id - 1,
  }));
  const launch = { matchId: 'starfall-' + id, startAt: 10000, seed: 19111 + id,
    settings: { mode: 'coop', stocks: 5, levelId: id, stageId }, players };
  const match = buildMatchConfig(launch);
  assertOnlineConfig(match);
  assert.equal(match.levelId, id);
  assert.deepEqual(match.players.map(p => p.teamId), [1, 1]);
  assert.throws(() => buildMatchConfig({ ...launch, players: [players[0], { ...players[1], levelsBeaten: id - 2 }] }), /unlocked/);
  if (level.unlocks?.stageId) {
    const request = { stageId, characterId: 'volt', weaponId: 'rustyPistol', seed: id, stocks: 1, crates: false, opponents: [4] };
    for (const plan of [planQuick, planEndless]) {
      assert.throws(() => plan({ ...request, access: accessAt(id - 1) }), /stage/);
      const open = plan({ ...request, access: accessAt(id) });
      assert.equal(open.stageId ?? open.level.stageId, stageId);
    }
  }
  return { id, match, roadSeed: level.bossId ? roadSeed(level, accessAt(id)) : undefined };
});
assert.equal(cases.filter(c => c.roadSeed !== undefined).length, 3);
assert.deepEqual(levels.flatMap(l => l.unlocks?.stageId ?? []), islands);
console.log('PASS Starfall plans: 9 co-op frontiers, Quick and Endless gates, Road team and final legs', cases.flatMap(c => c.roadSeed ?? []));
if (!values['plans-only']) await play();

async function play() {
  const { createServer } = await import('vite');
  const { chromium } = await import('playwright');
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser, deadline;
  try {
    await server.listen();
    browser = await chromium.launch({ args: ['--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });
    deadline = setTimeout(() => {
      console.error('Starfall browser checks exceeded 10 minutes');
      process.exitCode = 1;
      void browser.close();
    }, 600000);
    const page = await browser.newPage({ viewport: { width: 1180, height: 660 }, hasTouch: true });
    await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }));
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack ?? error.message));
    page.on('console', msg => {
      if (/^(MobPool: cap miss|DESYNC|rollback:)/.test(msg.text())) errors.push(msg.text());
    });
    async function prepare(frame) {
      await frame.waitForFunction(() => window.__bf?.game?.renderer);
      await frame.evaluate(async () => {
        window.__bf.game.stop();
        if (navigator.maxTouchPoints <= 1 || !window.__bf.game.input.isTouch) throw Error('Expected touch controls');
        window.scenarios = await import('./scripts/starfall-game.mjs');
      });
    }
    await page.goto(server.resolvedUrls.local[0] + '?trailer&cast', { waitUntil: 'domcontentloaded' });
    await prepare(page);
    if (!values.coop) {
      for (const item of cases) {
        console.log('PASS', await page.evaluate(c => window.scenarios.offline(c), item));
        assert.deepEqual(errors, []);
      }
    }

    // Entity IDs, attack tokens, events and simPhase are module globals. A second
    // same-origin realm isolates them while allowing a synchronous loopback clock.
    await page.evaluate(() => new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.name = 'guest';
      frame.width = '1180';
      frame.height = '660';
      frame.onload = () => resolve();
      frame.src = location.href;
      document.body.append(frame);
    }));
    await prepare(page.frame({ name: 'guest' }));
    for (const item of cases) {
      if (values.coop && String(item.id) !== values.coop) continue;
      console.log('PASS', await page.evaluate(c => window.scenarios.coop(c, window.frames.guest.scenarios), item));
      assert.deepEqual(errors, []);
    }
    await page.close();
    assert.deepEqual(errors, []);
  } finally {
    clearTimeout(deadline);
    await browser?.close();
    await server.close();
  }
}
