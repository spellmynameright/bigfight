// Run against Vite with --base http://127.0.0.1:4326/bigfight/.
import { parseArgs } from 'node:util';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

async function baseline() {
  const { game, GameplayScreen } = window.__bf;
  const { MATCH_COUNTDOWN_FRAMES } = await import('./src/config.ts');
  const empty = () => ({ moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false,
    attackPressed: false, attackHeld: false, weaponPressed: false, weaponHeld: false,
    pausePressed: false, anyPressed: false });
  return [1, 4, 16, null].map((levelId, index) => {
    let end;
    const sources = Array.from({ length: levelId === null ? 4 : 1 }, () => ({ state: empty() }));
    const seed = 20000 + index;
    const screen = new GameplayScreen({ characterId: 'volt', levelId, seed,
      intentSource: sources[0], intentSources: sources,
      ...(levelId === null ? { match: {
        mode: 'ffa', stageId: 'rooftop', stocks: 2, crates: true, powerupIds: ['rageMode'], seed,
        players: ['volt', 'kaze', 'blaze', 'frost'].map((characterId, slot) => ({
          characterId, slot, weaponId: 'rustyPistol', sidekickId: null, nickname: '', teamId: slot + 1,
        })),
      } } : {}),
      onLevelEnd: (result) => { end = result; }, onMatchEnd: (result) => { end = result; },
    });
    const positions = [];
    screen.enter(game);
    try {
      for (let frame = 1; frame <= 7200 && !end; frame++) {
        const t = frame - MATCH_COUNTDOWN_FRAMES;
        sources.forEach(({ state }, slot) => {
          state.moveX = t < 450 ? ((Math.floor(t / 55) + slot) % 2 === 0 ? 1 : -1)
            : (slot === 3 ? 0 : 1);
          state.jumpPressed = t < 450 && (t + slot * 11) % 73 === 1;
          state.attackPressed = state.attackHeld = (t + slot * 3) % 17 === 1;
          state.weaponPressed = state.weaponHeld = (t + slot * 3) % 95 === 1;
        });
        screen.update(game, 1 / 60);
        if (screen.mobs.some((mob) => mob.alive && mob.isReturningToWave)) {
          throw new Error(`The wave guard fired in baseline fight ${levelId}`);
        }
        if (frame % 60 === 0 || end) positions.push([frame, ...screen.players.map(({ body, damage, stocks }) =>
          [body.pos.x, body.pos.y, damage, stocks])]);
      }
      if (!end) throw new Error(`Baseline fight ${levelId} did not end`);
      const { won, goldEarned, materialsEarned, goldBySlot, placements } = end;
      return { levelId, seed, positions, result: { won, goldEarned, materialsEarned, goldBySlot, placements } };
    } finally {
      screen.exit(game);
    }
  });
}

async function prepare({ phone, selected }) {
  const { game, data, GameplayScreen } = window.__bf;
  game.stop();
  game.persist = () => {};
  if (phone) game.renderer.setQuality('mobile');
  let warmup;
  const warmRenderer = game.renderer.warmUp.bind(game.renderer);
  game.renderer.warmUp = () => {
    warmup = warmRenderer();
    return warmup;
  };
  const title = game.screens.top;
  if (title) game.screens.pop();
  const plans = await import('./src/match/modePlans.ts');
  const { buildIntentSources } = await import('./src/match/sources.ts');
  const { FighterBot } = await import('./src/ai/FighterBot.ts');
  const { MODE_TUNING, WILD_FIGHTS } = await import('./src/data/modes.ts');
  const { preloadStage, stageDecoded } = await import('./src/stages/plates.ts');
  const { MATCH_COUNTDOWN_FRAMES: countdown, SPAWN_TELEGRAPH } = await import('./src/config.ts');
  const { StateIO } = await import('./src/net/snapshots.ts');
  const { simPhase } = await import('./src/net/simPhase.ts');
  const { fightStats } = await import('./src/match/MatchState.ts');
  const { bossById } = await import('./src/data/enemies.ts');
  const flow = await import('./src/flowModes.ts');
  const { NetMatchScreen } = await import('./src/screens/NetMatchScreen.ts');
  const weapons = data.WEAPONS.map(({ id }) => id);
  const access = {
    unlockedFighterIds: data.CHARACTERS.map(({ id }) => id), ownedWeaponIds: weapons,
    unlockedStageIds: data.STAGES.map(({ id }) => id), highestLevelBeaten: 16,
    bossesBeaten: ['skeletonKing', 'giantGhost', 'giantEagle', 'lavaGolem'],
  };
  const request = { characterId: 'volt', weaponId: 'laserRifle', seed: 86420, access };
  const bare = () => ({ state: {
    moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false, attackPressed: false,
    attackHeld: false, weaponPressed: false, weaponHeld: false, pausePressed: false, anyPressed: false,
  } });
  const quick = (overrides = {}) => plans.planQuick({
    ...request, stageId: 'rooftop', stocks: 2, crates: false, opponents: [4, 4, 4], ...overrides,
  });
  const endless = (overrides = {}) => plans.planEndless({ ...request, stageId: 'rooftop', ...overrides });
  const step = (s, count = 1) => { for (let i = 0; i < count; i++) s.update(game, 1 / 60); };
  function open(match, { bot, raw, mode, readout, fillBots } = {}) {
    const local = bare();
    const sources = raw ? match.players.map(bare) : buildIntentSources(match, local);
    if (bot) sources[0] = new FighterBot(bot, (match.seed ^ 0x9e3779b9) >>> 0);
    if (fillBots) for (let index = 1; index < sources.length; index++) {
      sources[index] = new FighterBot(3, (match.seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0);
    }
    const row = {};
    const screen = new GameplayScreen({
      match, characterId: match.players[0].characterId, intentSources: sources, fightMode: mode, readout,
      onLevelEnd: (result) => { row.result = result; }, onMatchEnd: (result) => { row.result = result; },
      onOutcome: (outcome) => { row.outcome = outcome; },
    });
    screen.enter(game);
    return { screen, row, sources };
  }

  async function play(match, bot, options = {}) {
    await preloadStage(match.level?.stageId ?? match.stageId);
    const { screen, row, sources } = open(match, { bot, mode: options.mode, fillBots: options.fillBots });
    try {
      await warmup;
      for (let frame = 0; frame < (options.maxFrames ?? 22000) && !row.result; frame++) {
        if (options.walkOut) sources[0].state.moveX = Number(frame > countdown + 800);
        step(screen);
      }
      return { ...row, wavesCleared: screen.matchState.wavesCleared, digest: screen.stateDigest(), frames: screen.matchState.fightFrames,
        stocksLeft: screen.localStocksLeft,
        pass: !!row.result && (!row.result.placements || row.result.placements.length === match.players.length
          && new Set(row.result.placements).size === match.players.length
          && row.result.placements.every((slot) => match.players[slot])) };
    } finally {
      screen.exit(game);
    }
  }

  const compare = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const suites = {
    async quick(samples) {
      const rows = [];
      for (const stageId of access.unlockedStageIds) {
        for (const [opponents, teams] of [
          [[4], undefined], [[4, 4], undefined], [[4, 4, 4], undefined],
          [[4, 4, 4], { partnerIndex: 1 }], [[4, 4], { partner: 4 }],
        ]) {
          const row = await play(quick({ stageId, opponents, teams, crates: true, seed: request.seed + rows.length }), 5);
          rows.push({ stageId, opponents, teams, ...row });
        }
      }
      return rows;
    },
    async road(samples) {
      const rows = [];
      // A campaign save at unlock has no boss. This exercises the final duel and keeps the run sample bounded.
      const lowAccess = { ...access, bossesBeaten: [], highestLevelBeaten: 3, unlockedStageIds: ['rooftop', 'cavern', 'graveyard'],
        unlockedFighterIds: ['volt', 'grim', 'ace'], ownedWeaponIds: ['rustyPistol', 'laserRifle'] };
      for (const difficulty of ['easy', 'normal', 'hard']) {
        for (let sample = 0; sample < samples; sample++) {
          const choice = { ...request, access: lowAccess, seed: request.seed + sample * 111, difficulty };
          let state = plans.beginRoad(choice);
          const legs = [];
          for (let attempt = 0; state.leg <= 6 && attempt < 30; attempt++) {
            const match = plans.planRoadLeg(choice, state);
            const row = await play(match, 5, { mode: 'road' });
            if (!row.pass) break;
            const { outcome } = row;
            const opponents = match.players.filter(({ teamId }) => teamId !== 1).map(({ characterId }) => characterId);
            legs.push({ state, opponents, won: outcome.won, lost: outcome.stats.stocksLost, frames: outcome.stats.frames });
            state = plans.advanceRoad(state, outcome.won, outcome.stats.stocksLost, opponents);
          }
          rows.push({ difficulty, sample, legs, finalSkill: state.skillX10, pass: state.leg === 7 });
        }
      }
      return rows;
    },
    async endlessStall(samples) {
      const match = endless();
      await preloadStage(match.level.stageId);
      const { screen, row } = open(match, { bot: 5, mode: 'endless' });
      await warmup;
      const readings = [];
      const actor = (fighter) => ({ id: fighter.def.id, pos: { ...fighter.body.pos }, vel: { ...fighter.body.vel },
        grounded: fighter.body.grounded, state: fighter.state, brain: fighter.brainState,
        damage: fighter.damage, stocks: fighter.stocks, intents: { ...fighter.intents } });
      try {
        for (let tick = 1; tick <= samples && !row.result; tick++) {
          step(screen);
          if (tick % 3600 === 0 || tick === samples || row.result) {
            readings.push({ tick, wave: screen.waveSpawner.currentWaveNumber, pending: screen.waveSpawner.pendingSpawns,
              player: actor(screen.players[0]), mobs: screen.mobs.filter(({ alive }) => alive).map(actor) });
          }
        }
        return [{ seed: match.seed, ...row, digest: screen.stateDigest(), readings, pass: !!row.result }];
      } finally {
        screen.exit(game);
      }
    },
    async endlessMatrix(samples) {
      const rows = [];
      for (const level of [2, 5, 9]) {
        if (selected && !selected.includes(String(level))) continue;
        const group = [];
        const limit = (level === 9 ? 20 : 12) * 60 * 60;
        for (let sample = 0; sample < samples; sample++) {
          for (const stage of access.unlockedStageIds) {
            const match = endless({ seed: request.seed + sample * 111, stageId: stage });
            await preloadStage(stage);
            const { screen, row } = open(match, { bot: level, mode: 'endless' });
            const waveFrames = [];
            let waveStart = 0;
            let maxAlive = 0;
            let stocks = screen.localStocksLeft;
            const losses = [];
            let returns = 0;
            const initialPool = screen.mobs.length;
            try {
              await warmup;
              while (!row.result && screen.matchState.frame < limit + countdown + 200) {
                step(screen);
                const wave = screen.matchState.wavesCleared;
                const frames = screen.matchState.fightFrames;
                if (wave > waveFrames.length) {
                  waveFrames.push(frames - waveStart);
                  waveStart = frames;
                }
                let alive = 0;
                for (const mob of screen.mobs) {
                  if (!mob.alive) continue;
                  alive++;
                  if (mob.returnFrames === Math.round(SPAWN_TELEGRAPH * 60) - 1) returns++;
                }
                maxAlive = Math.max(maxAlive, alive);
                if (screen.localStocksLeft < stocks) losses.push({ wave: wave + 1, frames });
                stocks = screen.localStocksLeft;
              }
              const { fightFrames, wavesCleared } = screen.matchState;
              const wave = wavesCleared + 1;
              const maxWaveFrames = Math.max(...waveFrames, fightFrames - waveStart);
              const ended = !!row.result && stocks === 0;
              group.push({ seed: match.seed, stage, wave, stocks, ended, frames: fightFrames, waveFrames,
                finalWaveFrames: fightFrames - waveStart, maxWaveFrames, maxAlive, returns, losses,
                poolGrew: screen.mobs.length !== initialPool, digest: screen.stateDigest() });
            } finally {
              screen.exit(game);
            }
          }
        }
        const waves = group.map(({ wave }) => wave).sort((a, b) => a - b);
        const median = (waves[Math.floor((waves.length - 1) / 2)] + waves[Math.floor(waves.length / 2)]) / 2;
        const target = level === 2 ? median >= 4 && waves[0] >= 2
          : group.every((run) => run.ended && run.frames <= limit && (level !== 5 || run.maxWaveFrames <= 90 * 60))
            && (level !== 5 || median >= 10 && median <= 16);
        rows.push({ level, median, group, pass: target && group.every((run) => !run.poolGrew && run.maxAlive <= 9) });
      }
      const middle = rows.find(({ level }) => level === 5);
      const high = rows.find(({ level }) => level === 9);
      if (middle && high) high.pass &&= high.median >= middle.median + 4;
      return rows;
    },
    async endlessReplay() {
      const checks = [];
      const match = endless();
      await preloadStage(match.level.stageId);
      const { screen: s } = open(match, { raw: true, mode: 'endless' });
      try {
        await warmup;
        const enemies = s.waveSpawner;
        const guardFrames = MODE_TUNING.endless.quietFrames;
        const spawnFrames = Math.round(SPAWN_TELEGRAPH * 60);
        {
          enemies.waveIndex = 3;
          s.matchState.wavesCleared = 3;
          while (!s.mobs.some((mob) => mob.alive)) step(s);
          const io = new StateIO();
          s.writeSnapshot(io);
          const tone = s.hud.bannerEl.textContent;
          const stepTier = () => {
            step(s, 110);
            return { digest: s.stateDigest(), tiers: s.mobs.filter((mob) => mob.alive).map((mob) => [mob.endlessWave, mob.attackMult]) };
          };
          const before = stepTier();
          s.readSnapshot(io);
          const after = stepTier();
          checks.push({ name: 'Tier change replay', tone, before, after, bytes: io.length,
            pass: tone === 'TOUGHER ENEMIES' && before.tiers.length > 0
              && before.tiers.every(([wave, damage]) => wave === 4 && damage > 1) && compare(before, after) });
        }
        step(s, countdown + 400);
        const remote = s.mobs.find((mob) => mob.alive);
        if (!remote) throw new Error("No active mob in Endless");
        // Keep an existing mob beyond aggro, inside the blast line, while a single fighter waits.
        const { pos, vel } = remote.body;
        const warn = [];
        const originalTelegraph = enemies.telegraph;
        enemies.telegraph = (position) => {
          warn.push({ frame: s.matchState.frame, ...position });
          originalTelegraph(position);
        };
        const p = s.players[0];
        const platform = s.stage.def.platforms.find(({ oneWay }) => !oneWay);
        const far = { x: platform.x + platform.w * 0.5 - 1, y: platform.y };
        remote.koReset(far);
        remote.damage = 37;
        remote.lastPlayerHit = 0;
        remote.brain.update = () => {};
        remote.brain.afterFighterUpdate = () => {};
        const hold = () => {
          const spawn = s.stage.def.playerSpawn;
          Object.assign(p.body.pos, spawn);
          Object.assign(p.body.vel, { x: 0, y: 0 });
          Object.assign(pos, far);
          Object.assign(vel, { x: 0, y: 0 });
          // Preserve the tracked mob while isolating the final-enemy recovery path.
          for (const other of s.mobs) if (other !== remote && other.alive) other.beginKo();
          if (enemies.generated) enemies.generatedHead = enemies.generatedCount;
          else enemies.queueHead = enemies.queue.length;
          enemies.telegraphItem = null;
        };
        hold();
        step(s);
        enemies.quietFrames = 0;
        for (let frame = 1; frame < guardFrames; frame++) {
          hold();
          step(s);
        }
        hold();
        const before = remote.returnFrames;
        step(s);
        const warning = warn.at(-1);
        const warningFrames = remote.returnFrames;
        const io = new StateIO();
        s.writeSnapshot(io);
        const stepReturn = () => {
          step(s, spawnFrames);
          return { digest: s.stateDigest(), position: { ...pos }, damage: remote.damage, credit: remote.lastPlayerHit };
        };
        const a = stepReturn();
        s.readSnapshot(io);
        const b = stepReturn();
        checks.push({ name: 'Endless guard and replay', before, warning, warningFrames, warnings: warn.length, a, b, bytes: io.length,
          pass: before === 0 && warningFrames === spawnFrames && warn.length === 1 && warning && compare(a, b) && a.damage === 37 && a.credit === 0
            && Math.abs(a.position.x - s.stage.def.playerSpawn.x) < 2 });
      } finally {
        s.exit(game);
      }
      return checks;
    },
    async waveNavigation() {
      const checks = [];
      for (const { mode, levelId, id, x, y } of [
        { mode: 'campaign', levelId: 5, id: 'ghost', x: 0, y: 0 },
        { mode: 'campaign', levelId: 16, id: 'magmaSlime', x: 0, y: 3.6 },
        { mode: 'moonWaves', id: 'slime', x: 7, y: 4 },
      ]) {
        const match = mode === 'moonWaves' ? plans.planWild({ ...request, wildId: mode })
          : { ...endless(), level: undefined, levelId, rules: undefined, stageId: undefined };
        await preloadStage(match.level?.stageId ?? data.LEVELS[levelId - 1].stageId);
        const { screen: s } = open(match, { raw: true, mode });
        try {
          await warmup;
          s.waveSpawner.allCleared = true;
          step(s, countdown);
          const fighter = s.players[0];
          const mob = s.spawnMob(game, id, { x, y: id === 'ghost' ? 4 : 0 });
          if (id === 'ghost') mob.onHit({ damage: 7, launched: true, hitstun: 0.4, angleRad: 0, kb: 10 });
          let reached = false;
          let maximumY = mob.body.pos.y;
          let firstApproach;
          for (let frame = 1; frame <= 300; frame++) {
            Object.assign(fighter.body.pos, { x, y });
            Object.assign(fighter.body.vel, { x: 0, y: 0 });
            step(s);
            maximumY = Math.max(maximumY, mob.body.pos.y);
            if (mob.brainState === 'approach') firstApproach ??= frame;
            if (id === 'ghost') reached ||= mob.state === 'attack';
            else reached ||= mob.body.grounded && mob.body.pos.y >= y;
          }
          checks.push({ mode, levelId, id, firstApproach, maximumY, reached, pass: reached });
        } finally {
          s.exit(game);
        }
      }
      return checks;
    },
    async endlessPace() {
      const rows = [];
      for (const wave of [3, 25]) {
        for (const stage of access.unlockedStageIds) {
          const match = endless({ stageId: stage });
          await preloadStage(stage);
          const { screen: s, row } = open(match, { bot: 9, mode: 'endless' });
          try {
            await warmup;
            s.waveSpawner.waveIndex = wave - 1;
            s.matchState.wavesCleared = wave - 1;
            while (!row.result && s.matchState.wavesCleared < wave && s.matchState.fightFrames < 90 * 60) step(s);
            const frames = s.matchState.fightFrames;
            rows.push({ wave, stage, frames, cleared: s.matchState.wavesCleared >= wave,
              pass: s.matchState.wavesCleared >= wave && frames >= 30 * 60 && frames <= 60 * 60 });
          } finally {
            s.exit(game);
          }
        }
      }
      return rows;
    },
    async endless(samples) {
      const rows = [];
      for (let sample = 0; sample < samples; sample++) {
        const match = endless({ seed: request.seed + sample * 111, stageId: access.unlockedStageIds[sample % 8] });
        rows.push({ sample, stage: match.level.stageId, ...await play(match, 5, { mode: 'endless', maxFrames: 90000 }) });
      }
      return rows;
    },
    async boss(samples) {
      const rows = [];
      for (let sample = 0; sample < samples; sample++) {
        const choice = { ...request, seed: request.seed + sample * 111 };
        const total = plans.bossRushLegs(choice).length;
        let state = plans.beginBossRush();
        const legs = [];
        while (!state.ended) {
          const match = plans.planBossRushLeg(choice, state);
          const row = await play(match, 7, { mode: 'bossRush', maxFrames: 36000 });
          legs.push({ boss: match.level.bossId, stockStart: state.stocks, ...row });
          if (!row.pass) break;
          state = plans.advanceBossRush(state, row.outcome.won, row.stocksLeft, row.outcome.stats.frames, total);
        }
        rows.push({ sample, state, legs, pass: state.ended });
      }
      return rows;
    },
    async wild(samples) {
      const rows = [];
      for (const { id } of WILD_FIGHTS) {
        if (selected && !selected.includes(id)) continue;
        const runs = [];
        for (let sample = 0; sample < samples; sample++) {
          const match = plans.planWild({ ...request, wildId: id, seed: request.seed + sample * 111 });
          const row = await play(match, 5, { mode: 'wild', maxFrames: 22000 });
          runs.push({ sample, ...row });
        }
        const wins = runs.filter(({ outcome }) => outcome?.won).length;
        rows.push({ id, wins, samples, runs, pass: runs.every(({ pass }) => pass) && wins / samples >= .3 && wins / samples <= .8 });
      }
      return rows;
    },
    async repeat() {
      const matches = {
        quick: quick(), road: plans.planRoadLeg({ ...request }, { leg: 4, attempt: 0, skillX10: 40, previousOpponents: [] }),
        endless: endless(), bossRush: plans.planBossRushLeg(request, plans.beginBossRush()),
        wild: plans.planWild({ ...request, wildId: 'freezeTag' }),
        campaign: { ...endless(), level: undefined, rules: undefined, levelId: 1, stageId: 'rooftop' },
        online: { ...quick({ opponents: [4] }), rules: undefined,
          players: quick({ opponents: [4] }).players.map(({ cpuLevel, ...player }) => player) },
      };
      const rows = [];
      for (const [mode, match] of Object.entries(matches)) {
        const walkOut = mode === 'endless' || mode === 'campaign';
        const options = { mode, walkOut, fillBots: mode === 'online' };
        const a = await play(match, walkOut ? undefined : 5, options);
        const b = await play(match, walkOut ? undefined : 5, options);
        rows.push({ mode, a: a.digest, b: b.digest, frames: a.frames, pass: a.pass && b.pass &&
          a.digest === b.digest && compare(a.result, b.result) });
      }
      return rows;
    },
    async rules() {
      const results = [];
      const record = (rule, actual, expected) => results.push({ rule, actual, expected, pass: compare(actual, expected) });
      const trial = (match, action) => {
        const { screen, row } = open(match, { raw: true });
        try { action(screen, row); }
        finally { screen.exit(game); }
      };
      await preloadStage('rooftop');
      const defaults = quick({ opponents: [5], stocks: 3 });
      const falls = [];
      for (const gravityScale of [0.6, 1, 1.2]) {
        trial({ ...defaults, rules: { gravityScale } }, (s) => {
          const player = s.players[0];
          player.body.pos.x = 0;
          player.body.pos.y = 5;
          player.body.grounded = false;
          step(s, countdown);
          let frames = 0;
          while (!player.body.grounded && frames < 180) { step(s); frames++; }
          falls.push(frames);
        });
      }
      results.push({ rule: 'gravity', scales: [0.6, 1, 1.2], falls,
        pass: falls[0] > falls[1] && falls[1] > falls[2] });
      for (const powerup of ['rageMode', 'freezeRay', 'giantHammer']) {
        trial({ ...defaults, rules: { startDamage: 120, powerup } }, (s) => {
          const player = s.players[0];
          const measurement = () => [
            player.damage,
            powerup === 'rageMode' ? player.attackMult > 1 : powerup === 'giantHammer' ? player.autoSwingMove
              : player.weaponDef.id === 'powerupFreezeRay',
          ];
          const values = [measurement()];
          step(s, countdown);
          for (let stock = 0; stock < 2; stock++) {
            player.body.pos.y = s.stage.def.blast.bottom - 5;
            step(s);
            for (let j = 0; !player.alive && j < 220; j++) step(s);
            values.push(measurement());
          }
          step(s, 600);
          values.push(measurement());
          record(powerup, values, [[120, true], [120, true], [120, true], [120, true]]);
        });
      }
      trial({ ...defaults, crates: true, rules: { crateInterval: 2 } }, (s) => {
        const frames = [];
        step(s, countdown);
        for (let frame = 1; frame <= 720; frame++) {
          step(s);
          if (s.powerupSpawner.slots.some((slot) => slot.active && slot.age === 0)) frames.push(frame);
        }
        record('two-second crates', frames, [120, 240, 360, 480, 600, 720]);
      });
      trial({ ...defaults, rules: { timeLimitFrames: 77 } }, (s, row) => {
        step(s, countdown + 76);
        const before = s.levelEnding;
        s.players[0].damage = 40;
        step(s);
        const endedAt = s.matchState.fightFrames;
        step(s, 180);
        record('versus time limit', [before, endedAt, row.result?.placements], [false, 77, [1, 0]]);
      });
      const bossMatch = plans.planWild({ ...request, wildId: 'beatTheClock' });
      await preloadStage(bossMatch.level.stageId);
      trial(bossMatch, (s, row) => {
        step(s, countdown + 80);
        const threshold = bossById('skeletonKing').defeatThreshold * .6;
        s.boss.damage = threshold - 1;
        step(s);
        const aliveBelow = s.boss.alive;
        s.boss.damage = threshold;
        step(s, 180);
        record('boss threshold', [s.boss.defeatThreshold, aliveBelow, row.result?.stats.bossDefeated], [threshold, true, true]);
      });
      trial({ ...bossMatch, rules: { ...bossMatch.rules, timeLimitFrames: 77 } }, (s, row) => {
        step(s, countdown + 77);
        record('level time limit', [row.result?.won, row.result?.stats.frames], [false, 77]);
      });
      return results;
    },
    async stats() {
      await preloadStage('rooftop');
      const match = quick({ opponents: [1], stocks: 2 });
      const { screen: s, row, sources } = open(match, { raw: true });
      const measured = match.players.map(() => ({ damageDealt: 0, damageTaken: 0, stocksLost: 0, kos: 0, mobKos: 0, ringOutsTop: 0 }));
      const owner = [-1, -1];
      let landed = 0;
      const off = [
        game.events.on('hit', ({ blocked, damage, attackerSlot, victimSlot }) => {
          if (blocked || victimSlot < 0) return;
          measured[victimSlot].damageTaken += damage;
          measured[attackerSlot].damageDealt += damage;
          owner[victimSlot] = attackerSlot;
          landed++;
        }),
        game.events.on('ko', ({ slot, side }) => {
          if (slot < 0) return;
          measured[slot].stocksLost++;
          if (owner[slot] >= 0) {
            measured[owner[slot]].kos++;
            if (side === 'top') measured[owner[slot]].ringOutsTop++;
          }
        }),
      ];
      try {
        step(s, countdown + 40);
        s.players[0].body.pos.x = 0;
        s.players[1].body.pos.x = 1.1;
        s.players[0].facing = 1;
        sources[0].state.attackPressed = true;
        for (let n = 0; n < 22 && !landed; n++) step(s);
        sources[0].state.attackPressed = false;
        s.players[1].body.pos.y = s.stage.def.blast.top + 1;
        step(s);
        const io = new StateIO();
        s.writeSnapshot(io);
        step(s, 110);
        const first = s.stateDigest();
        s.readSnapshot(io);
        step(s, 110);
        const second = s.stateDigest();
        s.players[1].body.pos.y = s.stage.def.blast.top + 1;
        step(s);
        step(s, 150);
        const actual = row.result?.stats.slots;
        const digest = s.stateDigest();
        const fields = Object.keys(measured[0]).map((key) => {
          s.matchState.slots[0][key] += 1;
          const changed = digest !== s.stateDigest();
          s.matchState.slots[0][key] -= 1;
          return { key, changed };
        });
        for (const key of ['fightFrames', 'wavesCleared', 'bossDefeated', 'timeLeft']) {
          const saved = s.matchState[key];
          s.matchState[key] = typeof saved === 'boolean' ? !saved : saved + 1;
          fields.push({ key, changed: digest !== s.stateDigest() });
          s.matchState[key] = saved;
        }
        return [{ actual, measured, landed, fields, snapshotBytes: io.length, first, second,
          pass: landed > 0 && compare(measured, actual) && fields.every(({ changed }) => changed) && first === second }];
      } finally {
        off.forEach((unsubscribe) => unsubscribe());
        s.exit(game);
      }
    },
    async pveStats() {
      const boss = plans.planWild({ ...request, wildId: 'beatTheClock' });
      await preloadStage(boss.level.stageId);
      const match = { ...boss, rules: { bossHealthScale: 0.6 }, level: { ...boss.level,
        waves: [{ delay: 90, enemies: [{ enemyId: 'skeleton', count: 1 }] }] } };
      const results = [];
      for (const kind of ['mob', 'boss']) {
        const trial = kind === 'mob' ? match : { ...match, level: { ...match.level, waves: [] } };
        const { screen: s, row, sources } = open(trial, { raw: true });
        let dealt = 0;
        let mobKos = 0;
        const offHit = game.events.on('hit', (hit) => {
          if (!hit.blocked && hit.attackerSlot === 0 && !hit.victimIsPlayer) dealt += hit.damage;
        });
        const offKo = game.events.on('ko', ({ isPlayer }) => { if (!isPlayer) mobKos++; });
        try {
          step(s, countdown + 72);
          const target = kind === 'mob' ? s.spawnMob(game, 'skeleton', { x: 2.8, y: 0 }) : s.boss;
          Object.assign(s.players[0].body.pos, { x: 0, y: 0 });
          Object.assign(target.body.pos, { x: 2.8, y: 0 });
          s.players[0].facing = 1;
          if (kind === 'boss') target.damage = target.defeatThreshold - 1;
          for (let frame = 0; frame < 80 && dealt === 0; frame++) {
            sources[0].state.weaponPressed = frame % 40 === 0;
            step(s);
          }
          if (kind === 'mob') {
            const io = new StateIO();
            s.writeSnapshot(io);
            const saved = s.stateDigest();
            target.lastPlayerHit = -1;
            const attributionAffectsDigest = saved !== s.stateDigest();
            s.readSnapshot(io);
            target.body.pos.y = s.stage.def.blast.top + 1;
            step(s);
            const stat = fightStats(s.matchState).slots[0];
            results.push({ kind, dealt, credited: stat.damageDealt, mobKos, creditedKos: stat.mobKos,
              attributionAffectsDigest, pass: dealt > 0 && dealt === stat.damageDealt && mobKos === 1 && stat.mobKos === 1
                && stat.ringOutsTop === 1 && attributionAffectsDigest });
          } else {
            step(s, 180);
            const stats = row.result?.stats;
            results.push({ kind, dealt, credited: stats?.slots[0].damageDealt, bossDefeated: stats?.bossDefeated,
              pass: dealt > 0 && dealt === stats?.slots[0].damageDealt && stats.bossDefeated });
          }
        } finally {
          offHit();
          offKo();
          s.exit(game);
        }
      }
      return results;
    },
    async wildRules() {
      const results = [];
      for (const { id } of WILD_FIGHTS) {
        const match = plans.planWild({ ...request, wildId: id });
        await preloadStage(match.level?.stageId ?? match.stageId);
        const { screen: s } = open(match, { raw: true, mode: 'wild' });
        const act = (trial) => {
          const positions = trial.players.map((player, index) => {
            Object.assign(player.body.pos, { x: index * 4 - 6, y: 2 });
            return player.body.pos.y;
          });
          step(trial, countdown + 1);
          return positions.map((y, index) => y - trial.players[index].body.pos.y);
        };
        try {
          await warmup;
          let measured;
          let expected;
          if (id === 'moonJump' || id === 'heavyBoots' || id === 'moonWaves') {
            const falls = act(s);
            const { screen: baseline } = open({ ...match, rules: { ...match.rules, gravityScale: 1 } }, { raw: true });
            let normal;
            try {
              await warmup;
              normal = act(baseline);
            }
            finally { baseline.exit(game); }
            const ratio = falls[0] / normal[0];
            measured = [Math.round(ratio * 10) / 10, s.waveSpawner?.totalWaves ?? 0];
            expected = [id === 'heavyBoots' ? 1.2 : .6, id === 'moonWaves' ? 6 : 0];
          } else if (id === 'smashHour') {
            measured = s.players.map(({ damage }) => damage);
            expected = [120, 120, 120, 120];
          } else if (id === 'threeOnOne') {
            measured = s.players.map(({ teamId, stocks }) => [teamId, stocks]);
            expected = [[1, 2], [2, 1], [2, 1], [2, 1]];
          } else if (id === 'rageRoom' || id === 'hammerTime' || id === 'freezeTag') {
            measured = s.players.map((player) => id === 'rageRoom' ? player.attackMult > 1 : id === 'hammerTime'
              ? player.autoSwingMove : player.weaponDef.id === 'powerupFreezeRay');
            expected = Array(match.players.length).fill(true);
          } else if (id === 'crateStorm') {
            step(s, countdown + 120);
            measured = s.powerupSpawner.slots.find((slot) => slot.active)?.age;
            expected = 0;
          } else {
            const boss = s.ensureBoss(game);
            const scale = boss.defeatThreshold / bossById(boss.bossId).defeatThreshold;
            measured = [Math.round(scale * 100) / 100, s.matchState.timeLeft, s.players.length];
            expected = id === 'beatTheClock' ? [.6, 2700, 1] : id === 'ghostHunt' ? [1.25, -1, 2] : [1.4, -1, 2];
            if (id === 'eagleStorm') {
              boss.alive = false;
              step(s, countdown + 180);
              measured.push(s.powerupSpawner.slots.find((slot) => slot.active)?.age);
              expected.push(0);
            }
          }
          results.push({ id, measured, expected, pass: compare(measured, expected) });
        } finally { s.exit(game); }
      }
      return results;
    },
    async endlessRule() {
      const match = endless({ access: { ...access, highestLevelBeaten: 2 }, stageId: 'cavern' });
      await preloadStage('cavern');
      const { screen: s } = open(match, { raw: true, mode: 'endless' });
      try {
        const bonuses = [];
        let previous = s.localStocksLeft;
        step(s, countdown);
        for (let frame = 0; s.matchState.wavesCleared < 21 && frame < 48000; frame++) {
          for (const mob of s.mobs) if (mob.alive) mob.body.pos.y = s.stage.def.blast.top + 2;
          step(s);
          if (s.localStocksLeft !== previous) {
            previous = s.localStocksLeft;
            bonuses.push([s.matchState.wavesCleared, previous]);
          }
        }
        return [{ bonuses, waves: s.matchState.wavesCleared, readout: s.modeReadout(),
          pass: compare(bonuses, [[10, 4], [20, 5]]) && s.matchState.wavesCleared === 21 && !s.levelEnding }];
      } finally { s.exit(game); }
    },
    async online() {
      const plain = quick({ opponents: [1] });
      plain.players[1].cpuLevel = undefined;
      plain.rules = undefined;
      const invalid = [
        { ...plain, rules: {} },
        { ...plain, level: endless().level },
        { ...plain, players: [{ ...plain.players[0], cpuLevel: 1 }] },
        { ...plain, players: [{ ...plain.players[0], skin: '' }] },
      ];
      return invalid.map((match) => {
        const screen = new NetMatchScreen({ match });
        try { screen.enter(undefined); return { pass: false }; }
        catch (error) {
          const message = error.message;
          return { message, pass: message === 'Online matches cannot use local match settings' };
        } finally { simPhase.netMode = false; }
      });
    },
    async flow() {
      const prior = game.screens.top;
      let outcome;
      const started = flow.startQuick(game, {
        ...request, stageId: 'rooftop', stocks: 1, crates: true, opponents: [1],
      }, { onFinish: (result) => { outcome = result; } });
      // Let the browser decode plates and hand the screen over normally.
      for (let i = 0; i < 50 && game.screens.top === prior; i++) await new Promise((resolve) => setTimeout(resolve, 10));
      const screen = game.screens.top;
      if (!(screen instanceof GameplayScreen)) return [{ pass: false, error: 'Fight did not open' }];
      const preloaded = stageDecoded('rooftop');
      step(screen, countdown);
      screen.players[1].body.pos.y = screen.stage.def.blast.bottom - 5;
      step(screen, 150);
      await started;
      return [{ preloaded, outcome, pass: preloaded && outcome.mode === 'quick' && outcome.won }];
    },
  };

  const mediaCases = {
    quick: [quick(), 'quick', [], 460],
    endless: [endless(), 'endless', [], 410],
    boss: [plans.planBossRushLeg(request, plans.beginBossRush()), 'bossRush', [{ label: 'Bosses left', value: '5' }], 430],
    road: [plans.planRoadLeg(request, { leg: 4, attempt: 0, skillX10: 50, previousOpponents: [] }),
      'road', [{ label: 'Fight', value: '4/6' }], 360],
    smash: [plans.planWild({ ...request, wildId: 'smashHour' }), 'wild', [], 255],
    hammer: [plans.planWild({ ...request, wildId: 'hammerTime' }), 'wild', [], 420],
  };
  let media;
  window.modesLab = {
    async run(name, samples) { return suites[name](samples); },
    async scene(name) {
      media?.exit(game);
      const [match, mode, readout, frames] = mediaCases[name];
      await preloadStage(match.level?.stageId ?? match.stageId);
      media = open(match, { bot: 5, mode, readout }).screen;
      step(media, frames);
      media.render(game, 1);
      game.renderer.render(1 / 60);
      const box = document.querySelector('.fh-info')?.getBoundingClientRect();
      const hud = [...document.querySelectorAll('.fh-cards, .fh-boss, .fh-hints')]
        .map((element) => element.getBoundingClientRect());
      const overlap = box && hud.some((b) => b.width && b.height && box.left < b.right && box.right > b.left
        && box.top < b.bottom && box.bottom > b.top);
      return { readout: media.modeReadout(), overlap, clip: box && (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight),
        dimensions: [innerWidth, innerHeight], tier: game.renderer.tier, touch: game.input.isTouch,
        draws: game.renderer.renderer?.info?.render?.calls, triangles: game.renderer.renderer?.info?.render?.triangles };
    },
    async endlessScene(kind) {
      media?.exit(game);
      const stageId = 'rooftop';
      const wave = kind === 'tiers' ? 1 : 15;
      const match = endless({ stageId });
      await preloadStage(stageId);
      media = open(match, kind === 'tiers' ? { raw: true, mode: 'endless' } : { bot: 9, mode: 'endless' }).screen;
      await warmup;
      if (kind === 'tiers') {
        step(media, countdown);
        for (const [index, tierWave] of [1, 4, 11, 1, 4, 11].entries()) {
          const id = index < 3 ? 'skeleton' : 'ghost';
          const enemy = media.spawnMob(game, id, { x: (index - 2.5) * 1.9 + (index >= 3 ? 0.65 : 0), y: 0 });
          enemy.setEndlessWave(tierWave);
        }
        media.players[0].group.visible = false;
        media.hud.root.style.visibility = 'hidden';
        media.readout.root.style.visibility = 'hidden';
        game.renderer.camera.position.set(0.3, 2.4, phone ? 10 : 11);
        game.renderer.camera.lookAt(0.3, 1, 0);
      } else {
        media.waveSpawner.waveIndex = wave - 1;
        media.matchState.wavesCleared = wave - 1;
        step(media, countdown + 540);
      }
      media.render(game, 1);
      game.renderer.render(1 / 60);
      return { wave, enemies: media.mobs.filter((mob) => mob.alive).map((mob) => [mob.enemyDef.id, mob.endlessWave]),
        banner: media.hud.bannerEl.textContent };
    },
    frame() { step(media); media.render(game, 1); game.renderer.render(1 / 60); },
    closeScene() { media?.exit(game); media = undefined; },
  };
}

const { values } = parseArgs({ options: {
  base: { type: 'string' }, suite: { type: 'string' }, samples: { type: 'string' }, expected: { type: 'string' },
  out: { type: 'string' }, size: { type: 'string' }, film: { type: 'boolean' }, case: { type: 'string' },
} });
const suite = values.suite ?? 'baseline';
const samples = Number(values.samples ?? (suite === 'boss' ? 10 : 20));
if (!values.base || !Number.isInteger(samples) || samples < 1) throw new Error('Expected --base and positive --samples');
const url = new URL(values.base);
url.searchParams.set('trailer', '');
const browser = await chromium.launch({ args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist',
  process.platform === 'darwin' ? '--use-angle=metal' : '--use-angle=gl'] });
const pageErrors = [];
try {
  const viewport = values.size === 'phone' ? { width: 844, height: 390 } : { width: 1920, height: 1080 };
  const phone = values.size === 'phone';
  const page = await browser.newPage({ viewport, hasTouch: phone });
  if (phone) await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }));
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(url.href);
  await page.waitForFunction(() => window.__bf?.game?.renderer);
  if (suite === 'baseline') {
    await page.evaluate(() => { window.__bf.game.stop(); window.__bf.game.persist = () => {}; });
    const rows = await page.evaluate(baseline);
    console.log(JSON.stringify(rows, null, 2));
    if (values.expected && JSON.stringify(rows) !== JSON.stringify(JSON.parse(await readFile(values.expected, 'utf8')))) {
      throw new Error('The baseline changed');
    }
  } else {
    await page.evaluate(prepare, { phone, selected: values.case?.split(',') });
    let rows;
    if (suite === 'endlessMedia') {
      if (!values.out) throw new Error('Expected --out for endlessMedia');
      await mkdir(values.out, { recursive: true });
      rows = [];
      for (const name of ['tiers', 'wave15']) {
        const readout = await page.evaluate((kind) => window.modesLab.endlessScene(kind), name);
        await page.screenshot({ animations: 'disabled', path: join(values.out, `${values.size ?? 'desk'}-${name}.png`) });
        rows.push({ name, ...readout, pass: name === 'tiers' || readout.banner === 'WAVE 15 - BIG WAVE' });
      }
      if (values.film) {
        const frames = join(values.out, 'wave15-frames');
        await mkdir(frames, { recursive: true });
        for (let index = 0; index < 180; index++) {
          await page.evaluate(() => window.modesLab.frame());
          await page.screenshot({ path: join(frames, `${String(index).padStart(4, '0')}.jpg`), quality: 91 });
        }
      }
      await page.evaluate(() => window.modesLab.closeScene());
    } else if (suite === 'media') {
      if (!values.out) throw new Error('Expected --out for media');
      await mkdir(values.out, { recursive: true });
      rows = [];
      for (const name of ['quick', 'endless', 'boss', 'road', 'smash', 'hammer']) {
        const shot = await page.evaluate((kind) => window.modesLab.scene(kind), name);
        await page.screenshot({ path: join(values.out, `${values.size ?? 'desk'}-${name}.png`) });
        rows.push({ name, ...shot, pass: !shot.clip && !shot.overlap });
      }
      if (values.film) {
        const frames = join(values.out, 'quick-frames');
        await mkdir(frames, { recursive: true });
        await page.evaluate(() => window.modesLab.scene('quick'));
        for (let index = 0; index < 240; index++) {
          await page.evaluate(() => window.modesLab.frame());
          await page.screenshot({ path: join(frames, `${String(index).padStart(4, '0')}.jpg`), quality: 91 });
        }
      }
      await page.evaluate(() => window.modesLab.closeScene());
    } else {
      rows = await page.evaluate(({ suite, samples }) => window.modesLab.run(suite, samples), { suite, samples });
    }
    console.log(JSON.stringify({ suite, rows, pageErrors }, null, 2));
    if (rows.some(({ pass }) => !pass)) process.exitCode = 1;
  }
  if (pageErrors.length) { console.error(pageErrors); process.exitCode = 1; }
} finally {
  await browser.close();
}
