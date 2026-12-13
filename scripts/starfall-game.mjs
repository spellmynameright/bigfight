// Loaded only by starfall-ci in an isolated Playwright context.
import { FighterBot } from '../src/ai/FighterBot.ts';
import { SAVE_KEY, TIMESTEP } from '../src/config.ts';
import { normalizeSave } from '../src/core/save.ts';
import { islandRoute } from '../src/data/islandRoutes.ts';
import { LEVELS, WORLD_ONE_END, levelById } from '../src/data/levels.ts';
import { bankOutcome, startQuick, startEndless, startRoad, startBossRush } from '../src/flowModes.ts';
import { DEFAULT_INPUT_DELAY_FRAMES, RollbackSession } from '../src/net/RollbackSession.ts';
import { encodeInput, INPUT_BYTES, NetIntentSource } from '../src/net/inputCodec.ts';
import { simPhase } from '../src/net/simPhase.ts';
import { LoopbackHub } from '../src/net/transport.ts';
import { preloadStage } from '../src/stages/plates.ts';
import { bossStories } from '../src/ui/bossStories.ts';
import { modeAccess } from '../src/ui/modePages.ts';

const { game, flow, GameplayScreen } = window.__bf;
const { screens } = game;
const hero = { characterId: 'volt', weaponId: 'rustyPistol' };

function check(ok, label) {
  if (!ok) throw Error(label);
}

function equal(actual, expected, label) {
  const got = JSON.stringify(actual);
  const want = JSON.stringify(expected);
  check(got === want, `${label}: got ${got}, expected ${want}`);
}

// Controlled blast crossings keep local progression tests independent of bot
// skill. The game still owns all spawns, splits, KOs, respawns, drops and wins.
// Co-op below uses inputs alone, including the boss warm-up waves.
function finish(screen, lose = false) {
  check(screen instanceof GameplayScreen, 'Expected a fight');
  const { match, matchState: state } = screen;
  const stage = screen.stage.def;
  const out = fighter => { if (fighter.alive) fighter.body.pos.y = stage.blast.bottom - 10; };
  const endless = match.rules?.endless;
  let bossId;
  for (let i = 0; i < 3600 && !screen.levelEndSent; i++) {
    if (state.fightFrames && !state.ended) {
      if ((lose || endless) && state.wavesCleared === 1) {
        out(screen.players[0]);
      } else if (screen.level) {
        for (const mob of screen.mobs) out(mob);
        if (screen.boss?.alive) {
          const boss = screen.boss;
          bossId = boss.bossId;
          equal(boss.defeatThreshold, boss.bossDef.defeatThreshold * (match.rules?.bossHealthScale ?? 1), 'Boss health');
          if (boss.damage < boss.defeatThreshold) out(boss);
        }
      } else {
        for (const player of screen.players) if (player.teamId !== 1) out(player);
      }
    }
    screens.update(TIMESTEP);
  }
  check(state.ended && screen.levelEndSent, `${stage.id} stalled at wave ${state.wavesCleared}, boss ${bossId}`);
  equal(state.bossDefeated, Boolean(bossId), 'Defeated the spawned boss');
  return { stage: stage.id, bossId, waves: state.wavesCleared, frames: state.fightFrames, match };
}

async function campaign(level, lose = false) {
  const { id, stageId, bossId } = level;
  const before = game.save.levelsBeaten;
  const first = !lose && before < id;
  const gold = game.save.gold;
  await preloadStage(stageId, id);
  const reduced = game.save.settings.reducedMotion;
  const manual = bossId && !first && !lose && id === WORLD_ONE_END;
  if (manual) game.save.settings.reducedMotion = true;
  flow.startLevel(game, id, hero.characterId, hero.weaponId);
  equal(screens.top.island?.kind, islandRoute(stageId, id)?.event, 'Campaign stage event');
  let coins = 0;
  const off = game.events.on('loot', drop => { coins += drop.gold; });
  let fight;
  try { fight = finish(screens.top, lose); } finally { off(); }
  equal([fight.stage, fight.bossId, fight.waves], [stageId, bossId, lose ? 1 : level.waves.length], 'Campaign');
  if (bossId && !lose) {
    const story = screens.top;
    equal([story.cast?.bossId, story.cast?.characterId, story.cast?.skin],
      [bossId, hero.characterId, game.save.skins[hero.characterId]], 'Winner in boss story');
    const paid = localStorage.getItem(SAVE_KEY);
    equal(JSON.parse(paid).levelsBeaten, first ? id : before, 'Saved before the story');
    const controls = document.querySelector('.bf-encore-controls');
    controls.querySelector('[data-menu-first]').click();
    equal(story.index, 1, 'Next line');
    controls.querySelector('[aria-label="Replay story"]').click();
    equal(story.index, 0, 'Replayed from the start');
    const { seconds, lines } = bossStories[bossId];
    const frames = Math.round(seconds / TIMESTEP);
    if (first) {
      let panel = -1;
      const illustrated = shot => shot === 'then' || shot === 'now';
      const art = document.querySelector('.bf-encore-memory');
      const camera = story.stage.stage.camera;
      const checkIris = () => {
        check(!art.hidden && getComputedStyle(art).maskImage !== 'none', 'Soft storybook reveal');
        check(getComputedStyle(story.line.parentElement).opacity === '0', 'Clear the stage caption under the illustration');
      };
      let lastPosition;
      for (let i = 1; i < frames; i++) {
        screens.update(TIMESTEP);
        const next = lines[story.index + 1];
        const until = Math.round(((next?.[0] ?? seconds) - story.time) / TIMESTEP);
        const age = Math.round(story.shotAge / TIMESTEP);
        if ((until === 10 && illustrated(next?.[3])) || (age === 10 && illustrated(lines[story.index - 1]?.[3]))) {
          screens.render(1);
          checkIris();
        }
        if (age === 40 && !illustrated(lines[story.index][3])) {
          screens.render(1);
          check(art.hidden, 'Illustration cleared after the transition');
          check(getComputedStyle(story.line.parentElement).opacity === '1', 'Stage caption returned');
        }
        if (next && until === 1 && !illustrated(next[3]) && !illustrated(lines[story.index][3])) {
          screens.render(1);
          lastPosition = camera.position.clone();
        }
        if (panel === story.index) continue;
        panel = story.index;
        screens.render(1);
        const [, , line, shot] = lines[panel];
        const caption = document.querySelector('.bf-encore-caption');
        const memory = illustrated(shot);
        const returning = illustrated(lines[panel - 1]?.[3]);
        check(art.hidden === !(memory || returning) && caption.hidden === !line, 'Story cut and caption');
        if (lastPosition) {
          check(camera.position.distanceTo(lastPosition) < 0.02, 'Continuous camera at line change');
          lastPosition = undefined;
        }
        if (memory) {
          check(getComputedStyle(art).opacity === '1' && getComputedStyle(art).maskImage === 'none',
            'Cutaway visible on the first frame');
          const pixel = art.getContext('2d').getImageData(art.width / 2, art.height / 2, 1, 1);
          check(pixel.data[3] === 255, 'Storybook frame drawn');
        }
      }
      check(screens.top === story && story.index === lines.length - 1, 'Last line ran short');
      screens.update(TIMESTEP);
    } else if (manual) {
      for (let i = 0; i <= frames; i++) screens.update(TIMESTEP);
      equal(story.index, 0, 'Reduced motion waits for the player');
      for (let i = 0; i < lines.length; i++) controls.querySelector('[data-menu-first]').click();
    } else controls.querySelector('[data-back]').click();
    check(!document.querySelector('.bf-encore'), 'Story did not close');
    equal(localStorage.getItem(SAVE_KEY), paid, 'Story changed the reward');
    const reveal = document.querySelector('.bf-boss-clear');
    check(reveal, 'Missing boss victory transition');
    const target = first && id < LEVELS.length ? id + 1 : id;
    equal(reveal.dataset.reward, !first ? 'replay' : id === LEVELS.length ? 'complete'
      : id === WORLD_ONE_END ? 'world' : 'level', 'Map reward');
    if (manual) {
      for (let i = 0; i < 480; i++) screens.update(TIMESTEP);
      check(reveal.isConnected, 'Reduced motion waits for the player');
    }
    if (first) {
      for (let i = 0; i < 480 && reveal.isConnected; i++) screens.update(TIMESTEP);
    } else reveal.querySelector('[data-back]').click();
    check(!reveal.isConnected, 'Boss transition did not close');
    const map = document.querySelector('.bf-map-screen');
    equal(Number(map.querySelector('.bf-node-selected').dataset.level), target, 'Returned to the right tile');
    equal(map.classList.contains('bf-starfall'), target > WORLD_ONE_END, 'Returned to the right world');
    check(!map.inert && !map.querySelector('.bf-node-selected.bf-node-locked'), 'Map ready to play');
    map.querySelector('.bf-map-rewards').click();
    equal(localStorage.getItem(SAVE_KEY), paid, 'Review paid twice');
  } else check(!screens.top.cast, 'Unexpected story');
  if (manual) game.save.settings.reducedMotion = reduced;
  const { header, payouts, onNext } = screens.top.options;
  equal([header.mode, header.levelId, header.won, Boolean(onNext)],
    ['campaign', id, !lose, !lose && id < LEVELS.length], 'Results and Next');
  equal(payouts.filter(p => p.kind === 'clear').map(p => p.levelId), first ? [id] : [], 'First clear');
  const stored = JSON.parse(localStorage.getItem(SAVE_KEY));
  equal([game.save.levelsBeaten, stored.levelsBeaten], [first ? id : before, first ? id : before], 'Persisted progress');
  check(coins > 0, 'No drops collected');
  const earned = coins + (lose ? 0 : level.goldReward);
  const mastery = payouts.reduce((sum, p) => sum + (p.kind === 'mastery' ? p.gold ?? 0 : 0), 0);
  equal(payouts.find(p => p.kind === 'gold')?.amount, earned, 'Coins and bounty');
  equal(stored.gold, gold + earned + mastery, 'Persisted gold');
  if (lose) {
    check(!stored.medals[id], 'A loss awarded a medal');
  } else {
    check(stored.medals[id]?.clear, 'Missing medal');
    if (first) equal(stored.medals[id].bestFrames, fight.frames, 'Saved clear time');
    else check(!payouts.some(p => p.kind === 'trophy' || p.kind === 'stars'), 'Repeated campaign prize');
  }
}

// flowModes preloads the stage asynchronously for every leg. Step once the
// actual screen has entered, and let its outcome callback advance the run.
async function run(start, picks, expectedLegs = 1) {
  const legs = [];
  const before = structuredClone(game.save.medals);
  let outcome, timer, off;
  const played = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Error(`${start.name} stalled after ${legs.length} legs`)), 30000);
    off = game.events.on('music', ({ mood }) => {
      if (mood !== 'battle') return;
      queueMicrotask(() => {
        try {
          check(legs.length < expectedLegs, 'Unexpected extra fight');
          legs.push(finish(screens.top));
        } catch (error) { reject(error); }
      });
    });
    start(game, { ...hero, access: modeAccess(game.save), ...picks }, {
      onFinish: result => { outcome = result; },
    }).then(resolve, reject);
  });
  try { await played; } finally { clearTimeout(timer); off(); }
  equal(legs.length, expectedLegs, start.name);
  equal(outcome.stats.frames, legs.reduce((sum, leg) => sum + leg.frames, 0), 'Run time');
  check(!('levelId' in outcome), 'Local mode reported a campaign clear');
  bankOutcome(game, outcome);
  equal(game.save.medals, before, 'Local mode changed medals');
  return { legs, outcome };
}

export async function offline({ id, roadSeed }) {
  const level = levelById(id);
  const { stageId, bossId } = level;
  if (id === WORLD_ONE_END + 1) {
    game.save = normalizeSave({ version: 2, levelsBeaten: WORLD_ONE_END - 1,
      medals: { 1: { clear: true, noKo: true, fast: true, bestFrames: 1800 } } });
    await campaign(levelById(WORLD_ONE_END));
    await campaign(level, true);
  }
  await campaign(level);
  const checks = ['Campaign ' + id];
  if (level.unlocks?.stageId) {
    for (const teams of [undefined, { partnerIndex: 2 }]) {
      const { legs: [leg], outcome } = await run(startQuick, {
        stageId, seed: id, stocks: 1, crates: false, opponents: teams ? [4, 5, 6] : [4], teams,
      });
      equal([leg.stage, leg.match.mode, leg.match.players.map(p => p.teamId), outcome.mode, outcome.won, outcome.goldEarned],
        [stageId, teams ? 'teams' : 'ffa', teams ? [1, 2, 2, 1] : [1, 2], 'quick', true, 55], 'Quick Battle');
    }
    const { legs: [leg], outcome } = await run(startEndless, { stageId, seed: id });
    equal([leg.stage, outcome.mode, outcome.won, outcome.wave, outcome.stats.stocksLost, game.save.records.endless.volt],
      [stageId, 'endless', false, 1, 3, 2], 'Endless wave and record');
    checks.push(stageId + ' Quick, Teams and Endless');
  }
  if (bossId) {
    const { legs, outcome } = await run(startRoad, { seed: roadSeed, difficulty: 'normal' }, 6);
    equal([legs[3].match.mode, legs[3].stage, legs[5].stage, legs[5].bossId, outcome.mode, outcome.won, outcome.skillX10],
      ['teams', stageId, stageId, bossId, 'road', true, 70], 'Road team leg and final');
    equal(outcome.victory?.bossId, bossId, 'Road victory');
    checks.push('Road ' + bossId);
  }
  if (id === LEVELS.length) {
    const { legs, outcome } = await run(startBossRush, { seed: id }, 8);
    const course = LEVELS.filter(l => l.bossId).concat(level);
    equal(legs.map(l => [l.stage, l.bossId, l.match.stocks, l.match.rules.bossHealthScale]),
      course.map((l, i) => [l.stageId, l.bossId, Math.min(3 + i, 5), i === 7 ? 1.3 : 0.75]), 'Rush course');
    equal(outcome.legs.map(leg => leg.victory?.bossId), course.map(l => l.bossId), 'Rush stories');
    const records = game.save.records;
    equal([outcome.mode, outcome.won, outcome.bossesBeaten, outcome.runFrames, records.bossRushCourse, records.bossRushFrames],
      ['bossRush', true, 8, outcome.stats.frames, 8, outcome.stats.frames], 'Rush record');
    for (const replay of [1, WORLD_ONE_END, WORLD_ONE_END + 1, id]) await campaign(levelById(replay));
    checks.push('8-leg Boss Rush and replays of 1, 16, 17 and 25');
  }
  equal(game.save.levelsBeaten, id, 'Campaign frontier after modes');
  screens.pop();
  return checks.join(' / ');
}

function openCoop(match, localSlot, sources) {
  simPhase.netMode = true;
  const screen = new GameplayScreen({
    match, localSlot, characterId: match.players[localSlot].characterId, intentSources: sources,
    onLevelEnd: () => { throw Error('Unconfirmed co-op callback'); },
  });
  screens.replace(screen);
  equal(screen.stage.def.id, levelById(match.levelId).stageId, 'Co-op arena');
  equal(screen.island?.kind, islandRoute(screen.stage.def.id, match.levelId)?.event, 'Co-op stage event');
  return screen;
}

function closeCoop() {
  screens.pop();
  simPhase.netMode = false;
}

// A straight-line run chooses both players' inputs exactly once. Encode and
// decode even here so button edges and axis precision agree with the wire.
// The countdown has no thinkers, so its tape entries are neutral.
function record(match, level) {
  const tapes = [[], []];
  const checkpoints = [];
  let bossStart, warning, strike;
  const sources = tapes.map((tape, slot) => {
    const bot = new FighterBot(9, match.seed + slot);
    const pad = new NetIntentSource();
    const bytes = new Uint8Array(INPUT_BYTES);
    return {
      state: pad.state,
      think(view) {
        bot.think(view);
        const input = { ...bot.state };
        if (view.boss) {
          bossStart ??= view.frame;
          // Move through the opener without stun-locking the boss. Both peers
          // must correct predictions while its target is locked.
          if (view.frame - bossStart < 200) {
            input.attackHeld = input.weaponHeld = false;
            input.moveX = (view.frame + slot * 6) % 12 < 6 ? 0.5 : -0.5;
          }
        }
        tape[view.frame - 1] = input;
        encodeInput(input, bytes, 0);
        pad.applyFrame(bytes, 0);
      },
    };
  });
  const screen = openCoop(match, 0, sources);
  const state = screen.matchState;
  const off = game.events.on('bossMove', move => {
    equal(move.bossId, level.bossId, 'Co-op boss');
    if (move.phase === 'warn') warning ??= state.frame;
    if (move.phase === 'strike') strike ??= state.frame;
  });
  try {
    for (let i = 0; i < 14400 && !screen.onlineLevelEnded; i++) {
      const waves = state.wavesCleared;
      screens.update(TIMESTEP);
      if (state.wavesCleared !== waves || state.frame === warning || state.frame === strike || screen.onlineLevelEnded) {
        checkpoints.push({ frame: state.frame, digest: screen.stateDigest() });
      }
    }
    check(screen.onlineLevelEnded, `L${level.id} stalled after ${state.wavesCleared} waves, HP ${screen.boss?.hpFrac}`);
    const result = screen.onlineLevelResult();
    equal([result.levelId, result.won, result.stats.wavesCleared, result.stats.bossDefeated, Boolean(strike)],
      [level.id, true, level.waves.length, !!level.bossId, !!level.bossId], 'Co-op clear and live strike');
    check(result.goldEarned >= level.goldReward, 'Missing co-op bounty');
    if (level.bossId) check(warning < strike, 'Boss struck without warning');
    return { tapes, checkpoints, result, warning, strike };
  } finally {
    off();
    closeCoop();
  }
}

export async function peer(match, localSlot, transport, tape) {
  await preloadStage(levelById(match.levelId).stageId, match.levelId);
  const sources = match.players.map(() => new NetIntentSource());
  const screen = openCoop(structuredClone(match), localSlot, sources);
  const neutral = new NetIntentSource().state;
  let sample = DEFAULT_INPUT_DELAY_FRAMES;
  const session = new RollbackSession({
    game, screen, sources, transport, localSlot, playerCount: match.players.length,
    sampleLocalInput: () => tape[sample++] ?? neutral,
    canAdvance: () => !screen.onlineLevelEnded,
  });
  return { screen, session, close: closeCoop };
}

export async function coop({ id, match }, guest) {
  const level = levelById(id);
  await preloadStage(level.stageId, id);
  const ref = record(match, level);
  const hub = new LoopbackHub();
  hub.delayMs = 125;
  const peers = [];
  try {
    peers.push(await peer(match, 0, hub.endpoint(0), ref.tapes[0]));
    peers.push(await guest.peer(match, 1, hub.endpoint(1), ref.tapes[1]));
    let frame = 0;
    let beforeStrike;
    const evidence = [];
    for (const point of ref.checkpoints) {
      for (; frame < point.frame; frame++) {
        hub.pump(1000 * TIMESTEP);
        for (const { session } of peers) session.pump(1);
      }
      // Deliver every outstanding input and hash without stepping the sim.
      hub.pump(hub.delayMs + 1);
      for (const [slot, { screen, session }] of peers.entries()) {
        session.flush();
        const where = `L${id} slot ${slot} frame ${frame}`;
        equal(session.frame, frame, where + ' stalled');
        check(session.confirmedFrame >= frame - 1, where + ' unconfirmed');
        equal(session.stats.desyncs, 0, where + ' hash mismatches');
        equal(screen.stateDigest(), point.digest, where + ' vs straight-line');
        if (frame === ref.strike) {
          equal(screen.boss?.bossId, level.bossId, where + ' live boss');
          check(session.stats.rollbacks > beforeStrike[slot], where + ' no rollback during warning');
        }
      }
      if (frame === ref.warning) beforeStrike = peers.map(p => p.session.stats.rollbacks);
      evidence.push([frame, point.digest.toString(16)]);
    }
    for (const { session, screen } of peers) {
      check(session.stats.rollbacks > 0 && session.stats.resimmedFrames > 0, 'Missing delayed-input corrections');
      check(screen.onlineLevelEnded, 'Missing co-op end beat');
      const result = screen.onlineLevelResult();
      // Snapshot writes add explicit zeros to sparse material dictionaries.
      const settled = r => ({ ...r, materialsEarned: Object.entries(r.materialsEarned).filter(([, count]) => count !== 0).sort() });
      equal(settled(result), settled(ref.result), 'Co-op settlement');
    }
    return { level: id, warning: ref.warning, strike: ref.strike, confirmed: evidence, peers: peers.map(p => p.session.stats) };
  } finally {
    for (const p of peers) p.close();
  }
}
