// A lost fight keeps the result it had on the step it was lost, on a step run again after a rollback too,
// and a rollback that takes the loss away takes that result with it: the fight can still be won.
// Run against a dev server: node scripts/lost-result-check.mjs --base http://localhost:5173/bigfight/
import { chromium } from 'playwright';

const at = process.argv.indexOf('--base');
if (at < 0 || !process.argv[at + 1]) throw new Error('Pass --base <the dev server address>');
const base = new URL(process.argv[at + 1]);
base.searchParams.set('trailer', '');
const browser = await chromium.launch({ args: ['--mute-audio', '--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(base.href, { waitUntil: 'load' });
await page.waitForFunction(() => window.__bf?.game?.renderer);
const row = await page.evaluate(async () => {
  const { game, GameplayScreen } = window.__bf;
  const { StateIO } = await import('/bigfight/src/net/snapshots.ts');
  const { simPhase } = await import('/bigfight/src/net/simPhase.ts');
  game.stop();
  game.persist = () => {};
  const step = (n = 1) => { for (let i = 0; i < n; i += 1) game.screens.update(1 / 60); };
  const ends = [];
  const s = new GameplayScreen({ characterId: 'volt', levelId: 1, weaponId: 'rustyPistol', onLevelEnd: (r) => ends.push(r) });
  game.screens.replace(s);
  step(220);
  const io = new StateIO();
  io.beginWrite();
  s.writeSnapshot(io);
  const out = { before: { ending: s.levelEnding, lost: s.lostResult } };
  // A loss on a step that is being run again after a rollback: no view code runs on it.
  s.beginLevelFailed(game);
  simPhase.resimulating = true;
  step(1);
  simPhase.resimulating = false;
  out.resimStep = { ending: s.levelEnding, timer: s.levelEndTimer, taken: !!s.lostResult, won: s.lostResult?.won };
  const kept = s.lostResult;
  step(10);
  out.inBeat = { same: s.lostResult === kept, timer: s.levelEndTimer, ends: ends.length };
  // The rollback takes the loss away.
  io.beginRead();
  s.readSnapshot(io);
  step(1);
  out.afterRollback = { ending: s.levelEnding, dropped: s.lostResult === null };
  // The fight is then won: its result must be the win.
  s.beginLevelCleared(game);
  step(140);
  out.win = { ends: ends.length, won: ends[0]?.won, gold: ends[0]?.goldEarned };
  return out;
});
const pass = row.before.ending === false && row.before.lost === null
  && row.resimStep.ending === true && row.resimStep.taken === true && row.resimStep.won === false && Math.abs(row.resimStep.timer - 2.2) < 1e-9
  && row.inBeat.same === true && row.inBeat.ends === 0
  && row.afterRollback.ending === false && row.afterRollback.dropped === true
  && row.win.ends === 1 && row.win.won === true;
console.log(JSON.stringify({ row, errors }, null, 1));
console.log(pass && errors.length === 0 ? 'PASS lost result: kept through the beat, dropped by a rollback' : 'FAIL lost result');
await browser.close();
process.exit(pass && errors.length === 0 ? 0 : 1);
