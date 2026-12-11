// Run against Vite with --base http://127.0.0.1:4326/bigfight/.
import { parseArgs } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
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
    const camera = [];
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
        if (frame % 60 === 0 || end) {
          positions.push([frame, ...screen.players.map(({ body, damage, stocks }) =>
            [body.pos.x, body.pos.y, damage, stocks])]);
          camera.push([frame, ...game.renderer.camera.position.toArray(), ...game.renderer.camera.rotation.toArray()]);
        }
      }
      if (!end) throw new Error(`Baseline fight ${levelId} did not end`);
      const { won, goldEarned, materialsEarned, goldBySlot, placements } = end;
      return { levelId, seed, positions, ...(window.launchCameraBaseline ? { camera } : {}), result: { won, goldEarned, materialsEarned, goldBySlot, placements } };
    } finally {
      screen.exit(game);
    }
  });
}

async function prepare({ phone, selected, diagnostics, buttonSize }) {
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
  const { poseIdle } = await import('./src/rigs/poses.ts');
  const { preloadStage, stageDecoded } = await import('./src/stages/plates.ts');
  const { BUTTON_SIZES } = await import('./src/input/controlSettings.ts');
  if (buttonSize) {
    game.save.settings.touchScale = BUTTON_SIZES[buttonSize];
    game.save.settings.stick = 'fixed';
  }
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

  const practice = await import('./src/match/practice.ts');
  const { LAUNCH_LIMIT, LAUNCH_PAD_EDGE } = await import('./src/data/stages.ts');
  const { freshSave } = await import('./src/core/save.ts');
  const { reportFromOutcome } = await import('./src/progress/report.ts');
  const { applyFight } = await import('./src/progress/apply.ts');
  const { assertOnlineConfig } = await import('./src/match/MatchConfig.ts');

  function driveLaunch(screen, input, strategy = 0) {
    const frame = screen.matchState.fightFrames + 1;
    const me = screen.players[0];
    const bag = screen.practiceBag;
    const dx = bag.body.pos.x - me.body.pos.x;
    const dy = bag.body.pos.y - me.body.pos.y;
    const offset = strategy === 2 ? 2.35 : 1.14;
    input.moveX = Math.max(-1, Math.min(1, (dx - offset) * 2.2));
    input.aimX = Math.sign(dx);
    input.jumpPressed = input.jumpHeld = frame > practice.WINDUP_FRAMES && Math.abs(dx) < 7 && dy > 1.8 && frame % 13 === 0;
    const close = dx > 0 && dx < 1.95 && Math.abs(dy) < 1.6;
    input.attackPressed = input.attackHeld = frame % 4 === 1 && close
      && (strategy === 1 || frame < practice.WINDUP_FRAMES - 20 || frame > practice.WINDUP_FRAMES + 30);
    input.weaponPressed = input.weaponHeld = strategy !== 1 && frame % 6 === 3 &&
      (strategy === 2 ? dx > 0 && dx < 6 && Math.abs(dy) < 1.2 : close)
      && (frame < practice.WINDUP_FRAMES - 110 || frame > practice.WINDUP_FRAMES);
  }

  function practiceFight(kind, overrides = {}, bot) {
    const match = (kind === 'launch' ? flow.planLaunch : flow.planLesson)({ ...request, ...overrides });
    return open(match, { bot, mode: kind === 'launch' ? 'launch' : 'campaign' });
  }

  function driveLesson(screen, input) {
    const me = screen.players[0];
    const bag = screen.practiceBag;
    const stage = screen.matchState.practice;
    const ready = screen.matchState.fightFrames - stage.lessonSince >= 28;
    const dx = bag.body.pos.x - me.body.pos.x;
    Object.assign(input, bare().state);
    input.aimX = Math.sign(dx);
    if (!ready && stage.lessonStep !== 0) return;
    switch (stage.lessonStep) {
      case 0: input.moveX = 1; break;
      case 1:
        input.jumpPressed = me.body.grounded || (me.jumpsUsed === 1 && me.body.vel.y < 5);
        break;
      case 2:
      case 3:
      case 4:
        input.moveX = Math.max(-1, Math.min(1, (dx - Math.sign(dx) * 1.25) * 2.2));
        if (Math.abs(dx) < 1.92 && me.body.grounded) {
          input.attackPressed = stage.lessonStep !== 3 && screen.matchState.fightFrames % 4 === 0;
          input.weaponPressed = stage.lessonStep === 3 && screen.matchState.fightFrames % 4 === 0;
        }
        break;
    }
  }

  async function practiceRepeat(kind) {
    const { screen, row, sources } = practiceFight(kind, { weaponId: 'thunderHammer' });
    const input = sources[0].state;
    const checkpoints = kind === 'launch' ? [261, 601] : [42, 110];
    const snapshots = [];
    const steps = [];
    const stepRun = () => {
      if (kind === 'launch') driveLaunch(screen, input);
      else driveLesson(screen, input);
      step(screen);
      const { fightFrames, practice: state } = screen.matchState;
      if (steps[steps.length - 1]?.step !== state.lessonStep) steps.push({ frame: fightFrames, step: state.lessonStep });
    };
    const saveCheckpoint = (phase) => {
      const snapshot = new StateIO();
      screen.writeSnapshot(snapshot);
      snapshots.push({ phase, frame: screen.matchState.fightFrames, snapshot });
    };
    try {
      step(screen, countdown);
      for (let i = 0; i < 2200 && !row.outcome; i++) {
        stepRun();
        const { fightFrames, practice: state } = screen.matchState;
        if (checkpoints.includes(fightFrames) && !snapshots.some(({ frame }) => frame === fightFrames)) {
          saveCheckpoint(fightFrames === 601 ? 'go' : kind === 'lesson' ? 'lesson' : 'wind-up');
        }
        if (kind === 'launch' && state.launched && screen.matchState.launchDistance > 1 && !snapshots.some(({ phase }) => phase === 'flight')) {
          saveCheckpoint('flight');
        }
      }
      const outcome = row.outcome;
      const original = screen.stateDigest();
      const ending = { bag: screen.practiceBag.body.pos, player: screen.players[0].body.pos,
        bagState: screen.practiceBag.state, playerState: screen.players[0].state,
        damage: screen.practiceBag.damage, sim: { ...screen.matchState.practice } };
      const last = structuredClone(ending);
      const replayed = [];
      for (const { phase, frame, snapshot } of snapshots) {
        screen.readSnapshot(snapshot);
        screen.reconcileView();
        simPhase.resimulating = true;
        game.events.setSuppressed(true);
        try {
          for (let i = 0; i < 1900 && !screen.matchState.ended; i++) stepRun();
        } finally {
          simPhase.resimulating = false;
          game.events.setSuppressed(false);
        }
        replayed.push({ phase, frame, digest: screen.stateDigest() });
      }
      return { outcome, digest: original, steps, last, snapshots: replayed,
        pass: !!outcome && replayed.every(({ digest }) => digest === original)
          && (kind === 'launch' ? replayed.length === 3 : steps.some(({ step }) => step === 5)) };
    } finally { screen.exit(game); }
  }

  function measureLaunch(weaponId, characterId, strategy, seed, bot) {
    const { screen, sources } = practiceFight('launch', { weaponId, characterId, seed }, bot);
    try {
      step(screen, countdown);
      let windDamage;
      let first;
      let postHits = 0;
      let previousDamage = 0;
      let furthest = 0;
      for (let i = 0; i <= 1800 && !screen.matchState.ended; i++) {
        if (!bot) driveLaunch(screen, sources[0].state, strategy);
        step(screen);
        const bag = screen.practiceBag;
        const { fightFrames, launchDistance, practice: phase } = screen.matchState;
        furthest = Math.max(furthest, screen.players[0].body.pos.x);
        if (fightFrames === 600) windDamage = bag.damage;
        if (fightFrames > 600 && bag.damage > previousDamage) postHits++;
        if (phase.launched && !first) first = [fightFrames, bag.damage, bag.body.vel.x, bag.body.vel.y];
        previousDamage = bag.damage;
      }
      const { launchDistance: distance, fightFrames: frames, practice: phase } = screen.matchState;
      return { distance, windDamage, first, postHits, frames, cause: phase.finish, furthest, pass: !!phase.finish };
    } finally { screen.exit(game); }
  }

  const compare = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const suites = {
    async launchRepeat() {
      const rows = [];
      for (const kind of ['launch', 'lesson']) {
        const a = await practiceRepeat(kind);
        const b = await practiceRepeat(kind);
        rows.push({ kind, a, b, pass: a.pass && b.pass && compare(a, b) });
      }
      return rows;
    },
    async launchFairness(samples) {
      const classes = selected ?? ['gun', 'melee', 'bomb', 'magic'];
      const weapons = data.WEAPONS.filter(({ id, category }) => classes.includes(id) || classes.includes(category));
      const rows = [];
      const warmUp = game.renderer.warmUp;
      game.renderer.warmUp = () => Promise.resolve();
      simPhase.resimulating = true;
      game.events.setSuppressed(true);
      try {
        for (const { id: weaponId, category: type } of weapons) for (const { id: characterId } of data.CHARACTERS) {
          const script = Array.from({ length: Math.min(samples, 3) }, (_, strategy) =>
            measureLaunch(weaponId, characterId, strategy, request.seed));
          const bots = [3, 6, 9].map((bot) => ({
            bot, ...measureLaunch(weaponId, characterId, 0, request.seed, bot),
          }));
          const distance = Math.max(...script.map((outcome) => outcome.distance), ...bots.map((outcome) => outcome.distance));
          rows.push({ type, weaponId, characterId, distance, script, bots, pass: [...script, ...bots].every((outcome) => outcome.pass) });
        }
        const classBests = new Map();
        for (const row of rows) {
          row.weaponTop = Math.max(...rows.filter((other) => other.weaponId === row.weaponId).map((other) => other.distance));
          row.weaponShare = row.weaponTop ? row.distance / row.weaponTop : 0;
          row.pass &&= row.weaponShare >= 0.6;
          const key = `${row.type}/${row.characterId}`;
          const best = classBests.get(key);
          if (!best || row.distance > best.distance) classBests.set(key, row);
        }
        for (const row of classBests.values()) {
          row.classTop = Math.max(...rows.filter((other) => other.type === row.type).map((other) => other.distance));
          row.share = row.classTop ? row.distance / row.classTop : 0;
          row.pass &&= row.share >= 0.6;
        }
        return rows;
      } finally {
        simPhase.resimulating = false;
        game.events.setSuppressed(false);
        game.renderer.warmUp = warmUp;
      }
    },
    async launchSettings() {
      const rows = [];
      for (const camera of ['dynamic', 'steady']) {
        game.save.settings.camera = camera;
        let frame = await window.modesLab.practiceScene('launch', true);
        let maxRotation = 0;
        let misses = 0;
        let flashOff = true;
        for (let i = 0; i < 1800 && !frame.state.finish; i++) {
          frame = window.modesLab.practiceFrame('launch', 1, false);
          maxRotation = Math.max(maxRotation, ...game.renderer.camera.rotation.toArray().slice(0, 3).map(Math.abs));
          if (frame.ndc.some(([x, y]) => Math.abs(x) > 1 || Math.abs(y) > 1)) misses++;
          flashOff &&= !game.save.settings.flashes;
        }
        rows.push({ camera, maxRotation, misses, flashOff, finish: frame.state.finish, readout: frame.readout,
          pass: !!frame.state.finish && frame.readout[0]?.label === 'NEW BEST!' && maxRotation === 0 && misses === 0 && flashOff });
      }
      window.modesLab.closeScene();
      return rows;
    },
    async launchRules() {
      const rows = [];
      const impact = (frame) => {
        const { screen, sources } = practiceFight('launch');
        try {
          step(screen, countdown + frame);
          const bag = screen.practiceBag;
          const player = screen.players[0];
          player.body.pos.x = -1.2;
          player.body.grounded = true;
          let seen;
          const off = game.events.on('hit', (hit) => { if (hit.attackerSlot === 0) seen = hit; });
          try {
            sources[0].state.attackPressed = true;
            step(screen);
            sources[0].state.attackPressed = false;
            for (let i = 0; i < 30 && !seen; i++) step(screen);
            return { ...seen, damage: bag.damage, velocity: [bag.body.vel.x, bag.body.vel.y],
              state: screen.matchState.practice.launched, frame: screen.matchState.fightFrames };
          } finally { off(); }
        } finally { screen.exit(game); }
      };
      const warm = impact(300);
      const launch = impact(600);
      rows.push({ name: 'quarter-knockback', warm, launch, pass: warm.damage === launch.damage && warm.damage > 0 &&
        warm.kb * 4 === launch.kb && !warm.state && launch.state && launch.tier === 3 && launch.stopFrames > warm.stopFrames });
      for (const cause of ['rest', 'limit', 'time']) {
        const { screen, row, sources } = practiceFight('launch', { weaponId: 'thunderHammer' });
        try {
          step(screen, countdown);
          const player = screen.players[0];
          const bag = screen.practiceBag;
          player.body.pos.y = -12;
          step(screen);
          const reset = { x: player.body.pos.x, y: player.body.pos.y, stocks: player.stocks };
          // The bag constrains its whole body with or without a hit that frame.
          bag.body.pos.x = LAUNCH_PAD_EDGE - bag.body.halfW - 0.02;
          bag.body.vel.x = 20;
          step(screen);
          const wall = bag.body.maxX;
          const wind = screen.matchState.launchDistance;
          bag.koReset({ x: 0, y: 0 });
          if (cause === 'limit') {
            while (!screen.matchState.practice.launched && screen.matchState.fightFrames < 720) {
              driveLaunch(screen, sources[0].state);
              step(screen);
            }
            bag.body.pos.x = LAUNCH_LIMIT + 0.1;
          }
          for (let i = 0; i < 2050 && !row.outcome; i++) {
            if (cause === 'rest') driveLaunch(screen, sources[0].state);
            if (cause === 'time') player.body.pos.x = LAUNCH_LIMIT - 2;
            step(screen);
          }
          const finish = screen.matchState.practice.finish;
          const expected = { rest: 1, limit: 2, time: 3 }[cause];
          const { outcome } = row;
          const score = outcome?.distanceX10;
          const save = freshSave();
          const report = outcome && reportFromOutcome(outcome);
          const payouts = report ? applyFight(save, report) : [];
          const banked = save.records.launch.volt ?? 0;
          rows.push({ name: cause, wall, wind, reset, finish, score, banked, payouts, outcome,
            pass: wall <= LAUNCH_PAD_EDGE && wind === 0 && reset.x === -3.4 && reset.stocks === 1
              && finish === expected && outcome?.stats.stocksLost === 0 && banked === score
              && (cause === 'time' ? score === 0 && outcome.stats.frames === 1800
                : cause === 'limit' ? score === (LAUNCH_LIMIT - LAUNCH_PAD_EDGE) * 10 : score > 0) });
        } finally { screen.exit(game); }
      }
      let refused = false;
      try {
        assertOnlineConfig({ ...quick(), rules: { launch: true } });
      } catch { refused = true; }
      rows.push({ name: 'online', pass: refused });
      return rows;
    },
    async launchFlow() {
      const rows = [];
      for (const quit of [true, false]) {
        let outcome;
        const initial = JSON.stringify(game.save);
        const waiting = flow.startLaunch(game, { ...request, weaponId: 'thunderHammer' }, {
          onFinish: (value) => { outcome = value; },
        });
        for (let i = 0; i < 10 && !(game.screens.top instanceof GameplayScreen); i++) await Promise.resolve();
        const screen = game.screens.top;
        if (!(screen instanceof GameplayScreen)) throw new Error('Launch did not start');
        const input = game.input.state;
        step(screen, countdown);
        for (let i = 0; i < (quit ? 400 : 1200) && !screen.practiceResultSent; i++) {
          driveLaunch(screen, input);
          step(screen);
        }
        if (quit) {
          input.pausePressed = true;
          step(screen);
          const button = [...document.querySelectorAll('button')].find((visible) => visible.textContent.includes('QUIT'));
          if (!button) throw new Error('Pause has no Quit control');
          button.click();
        } else if (!screen.practiceResultSent) {
          game.screens.pop();
        }
        Object.assign(input, bare().state);
        await waiting;
        const untouched = JSON.stringify(game.save) === initial;
        const payouts = outcome ? flow.bankOutcome(game, outcome) : [];
        const record = game.save.records.launch.volt ?? 0;
        rows.push({ quit, outcome, untouched, record, payouts, pass: untouched && (quit
          ? !outcome && record === 0 : outcome?.mode === 'launch' && outcome.distanceX10 === record && record > 0
            && payouts.some((item) => item.kind === 'record' && item.name === 'launch' && item.value === record)) });
        if (game.screens.top instanceof GameplayScreen) game.screens.pop();
      }
      return rows;
    },
    async lessonFlow() {
      const rows = [];
      const openingSave = JSON.stringify(game.save);
      for (const quit of [true, false]) {
        const origin = game.screens.top;
        let outcome;
        let persistence = 0;
        const priorPersist = game.persist;
        game.persist = () => { persistence++; };
        const ready = flow.startLesson(game, request, { onFinish: (value) => { outcome = value; } });
        try {
          for (let i = 0; i < 120 && game.screens.top === origin; i++) await new Promise((resolve) => setTimeout(resolve, 10));
          const screen = game.screens.top;
          if (!(screen instanceof GameplayScreen)) throw new Error('Lesson did not start');
          const input = game.input.state;
          step(screen, countdown + 490);
          const hint = document.querySelector('.bf-coach')?.classList.contains('bf-coach-reminder');
          const falsePositives = [];
          const jumpFailures = [];
          for (let i = 0; i < 1100 && !outcome && !quit; i++) {
            const number = screen.matchState.practice.lessonStep;
            if (number < 5 && !falsePositives.some(({ number: n }) => number === n)
              && screen.matchState.fightFrames - screen.matchState.practice.lessonSince >= 24) {
              Object.assign(input, bare().state);
              const player = screen.players[0];
              const previous = player.hitstopTimer;
              player.hitstopTimer = 2;
              input.moveX = 1;
              input.jumpPressed = input.attackPressed = input.weaponPressed = true;
              step(screen);
              player.hitstopTimer = previous;
              const after = screen.matchState.practice.lessonStep;
              falsePositives.push({ number, after });
            }
            driveLesson(screen, input);
            const first = screen.players[0].jumpsUsed;
            step(screen);
            if (number === 1 && first === 0 && screen.players[0].jumpsUsed === 1) {
              jumpFailures.push(screen.matchState.practice.lessonStep === 1);
            }
            await Promise.resolve();
          }
          if (quit) {
            input.pausePressed = true;
            step(screen);
            const quitButton = [...document.querySelectorAll('button')].find((button) => button.textContent.includes('QUIT'));
            if (!quitButton) throw new Error('Pause has no Quit control');
            quitButton.click();
            Object.assign(input, bare().state);
          } else if (!outcome) {
            game.screens.pop();
          }
          await ready;
          const beforeBank = game.save.lessonDone;
          if (outcome) {
            flow.bankOutcome(game, outcome);
            flow.bankOutcome(game, outcome);
          }
          rows.push({ quit, hint, outcome, falsePositives, jumpFailures, persistence,
            done: game.save.lessonDone,
            pass: hint && !beforeBank && (quit ? !outcome && !game.save.lessonDone && persistence === 0 &&
              JSON.stringify(game.save) === openingSave : outcome?.lesson === true && game.save.lessonDone === true
              && falsePositives.length === 5 && falsePositives.every(({ number, after }) => number === after)
              && jumpFailures.length >= 1 && jumpFailures.every(Boolean) && persistence === 1) });
        } finally {
          if (game.screens.top instanceof GameplayScreen) game.screens.pop();
          game.persist = priorPersist;
        }
      }
      return rows;
    },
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
      const levels = selected?.filter((arg) => /^\d+$/.test(arg)) ?? [];
      const stages = selected?.filter((arg) => !/^\d+$/.test(arg) && !arg.startsWith('pool=')) ?? [];
      const pool = Number(selected?.find((arg) => arg.startsWith('pool='))?.split('=')[1] ?? access.highestLevelBeaten);
      const unlocked = new Set(data.LEVELS.filter(({ id }) => id <= pool).map(({ unlocks }) => unlocks?.stageId));
      const poolAccess = { ...access, highestLevelBeaten: pool, unlockedStageIds: data.STAGES
        .filter(({ id, unlockedAtStart }) => unlockedAtStart || unlocked.has(id)).map(({ id }) => id) };
      for (const level of [2, 5, 9]) {
        if (levels.length && !levels.includes(String(level))) continue;
        const group = [];
        const limit = (level === 9 ? 20 : 12) * 60 * 60;
        for (let sample = 0; sample < samples; sample++) {
          for (const stage of poolAccess.unlockedStageIds) {
            if (stages.length && !stages.includes(stage)) continue;
            const match = endless({ seed: request.seed + sample * 111, stageId: stage, access: poolAccess });
            await preloadStage(stage);
            const { screen, row } = open(match, { bot: level, mode: 'endless' });
            const waveFrames = [];
            let waveStart = 0;
            let maxAlive = 0;
            let stocks = screen.localStocksLeft;
            const losses = [];
            let returns = 0;
            const initialPool = screen.mobs.length;
            const readings = [];
            const ringOuts = [];
            const actor = (mob) => [mob.def.id, mob.body.pos.x, mob.body.pos.y, mob.state, mob.brainState, mob.damage];
            const off = diagnostics ? game.events.on('ko', (event) => {
              const fighter = event.isPlayer ? screen.players[event.slot] : screen.mobs.find((mob) =>
                mob.alive && mob.body.pos.x === event.pos.x && mob.body.pos.y + mob.body.height * 0.5 === event.pos.y);
              ringOuts.push({ frame: screen.matchState.fightFrames, wave: screen.waveSpawner.currentWaveNumber,
                player: event.isPlayer, side: event.side, pos: event.pos, actor: fighter ? actor(fighter) : null,
                credited: (fighter?.lastPlayerHit ?? -1) >= 0 });
            }) : undefined;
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
                if (diagnostics && screen.matchState.frame % 120 === 0 && frames > 0) {
                  readings.push({ frame: frames, wave: wave + 1, pending: screen.waveSpawner.pendingSpawns, quiet: screen.waveSpawner.quietFrames,
                    player: actor(screen.players[0]), alive: screen.mobs.filter((mob) => mob.alive).map(actor) });
                }
                if (screen.localStocksLeft < stocks) losses.push({ wave: wave + 1, frames });
                stocks = screen.localStocksLeft;
              }
              const { fightFrames, wavesCleared } = screen.matchState;
              const wave = wavesCleared + 1;
              const maxWaveFrames = Math.max(...waveFrames, fightFrames - waveStart);
              const ended = !!row.result && stocks === 0;
              group.push({ seed: match.seed, stage, wave, stocks, ended, frames: fightFrames, waveFrames,
                finalWaveFrames: fightFrames - waveStart, maxWaveFrames, maxAlive, returns, losses,
                poolGrew: screen.mobs.length !== initialPool, digest: screen.stateDigest(),
                ...(diagnostics ? { ringOuts, readings } : {}) });
            } finally {
              off?.();
              screen.exit(game);
            }
          }
        }
        const waves = group.map(({ wave }) => wave).sort((a, b) => a - b);
        const median = (waves[Math.floor((waves.length - 1) / 2)] + waves[Math.floor(waves.length / 2)]) / 2;
        const target = group.every((run) => run.maxWaveFrames <= 90 * 60)
          && (level === 2 ? median >= 4 && waves[0] >= 4
            : group.every((run) => run.ended && run.frames <= limit) && (level !== 5 || median >= 10 && median <= 16));
        rows.push({ pool, level, median, group, pass: target && group.every((run) => !run.poolGrew && run.maxAlive <= 9) });
      }
      const middle = rows.find(({ level }) => level === 5);
      const high = rows.find(({ level }) => level === 9);
      if (middle && high) high.pass &&= high.median >= middle.median + 2;
      return rows;
    },
    async endlessCrowds() {
      const rows = [];
      await preloadStage('rooftop');
      for (const [pool, wave] of [[2, 1], [2, 8], [2, 15], [3, 3], [5, 12], [9, 15], [16, 15]]) {
        const { screen: s } = open(endless({ access: { ...access, highestLevelBeaten: pool } }), { raw: true, mode: 'endless' });
        try {
          await warmup;
          const spawner = s.waveSpawner;
          spawner.waveIndex = wave - 1;
          spawner.waveDelayTimer = 0;
          spawner.update(1 / 60);
          const roster = spawner.generated.enemies;
          const size = spawner.pendingSpawns;
          const limit = spawner.generatedProfile.activeLimit;
          for (let frame = 0; frame < 900; frame++) {
            spawner.stepMobs(s.mobs, s.ctx);
            spawner.update(1 / 60, s.ctx);
          }
          const live = s.mobs.filter(({ alive }) => alive);
          const available = limit - spawner.liveMobCount - spawner.splitReservations;
          const canFit = roster.some(({ enemyId }, i) => spawner.generatedRemaining[i] > 0
            && (data.ENEMIES.find(({ id }) => id === enemyId).splitsInto ?? 1) <= available);
          rows.push({ pool, wave, size, limit, live: live.length, pending: spawner.pendingSpawns,
            kinds: live.map(({ enemyDef }) => enemyDef.id), pass: !canFit });
        } finally {
          s.exit(game);
        }
      }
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
          const tone = s.show.waveLine;
          const stepTier = () => {
            step(s, 110);
            return { digest: s.stateDigest(), tiers: s.mobs.filter((mob) => mob.alive).map((mob) => [mob.endlessWave, mob.attackMult]) };
          };
          const before = stepTier();
          s.readSnapshot(io);
          const after = stepTier();
          checks.push({ name: 'Tier change replay', tone, before, after, bytes: io.length,
            pass: tone === 'WAVE 4 - TOUGHER ENEMIES!' && before.tiers.length > 0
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
          if (enemies.generated) {
            enemies.generatedRemaining.fill(0);
            enemies.generatedCount = 0;
          }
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
    async endlessPressure() {
      const match = endless({ stageId: 'peak' });
      await preloadStage(match.level.stageId);
      const { screen: s } = open(match, { raw: true, mode: 'endless' });
      try {
        await warmup;
        step(s, countdown);
        s.waveSpawner.waveDelayTimer = Infinity;
        const player = s.players[0];
        Object.assign(player.body.pos, { x: 3.5, y: 0 });
        const eagle = s.spawnMob(game, 'miniEagle', { x: 3.5, y: 6.5 });
        let lowest = eagle.body.pos.y;
        for (let frame = 0; frame < 130; frame++) {
          step(s);
          lowest = Math.min(lowest, eagle.body.pos.y);
        }
        eagle.koReset({ x: 0, y: 10 });
        eagle.onHit({ damage: 7, launched: true, hitstun: 0.4, angleRad: 0, kb: 18 });
        eagle.body.vel.x = 18;
        step(s, 8);
        const launchVelocity = eagle.body.vel.x;
        const checks = [{ name: 'Eagle dive and launch', lowest, launchVelocity,
          pass: lowest < 3 && launchVelocity > 17.4 }];

        // Keep the real enemy in the wave and cross the weariness threshold.
        eagle.koReset({ x: 0, y: 0 });
        s.waveSpawner.waveDelayTimer = 0;
        s.waveSpawner.update(1 / 60);
        s.waveSpawner.generatedRemaining.fill(0);
        s.waveSpawner.generatedCount = 0;
        s.waveSpawner.waveFrames = MODE_TUNING.endless.longWave.frames - 1;
        const before = eagle.weight;
        const io = new StateIO();
        s.writeSnapshot(io);
        const drawn = () => {
          game.renderer.render(1 / 60);
          const drops = game.renderer.scene.getObjectByName('endless-weary-drops');
          const count = drops?.geometry.drawRange.count;
          return { count, position: count ? Array.from(drops.geometry.getAttribute('position').array.slice(0, 3)) : [],
            pulse: count ? drops.geometry.getAttribute('pulseScale').getX(0) : null };
        };
        const weariness = () => {
          step(s);
          return { digest: s.stateDigest(), weight: eagle.weight, drawn: drawn() };
        };
        const fresh = drawn();
        const first = weariness();
        s.readSnapshot(io);
        s.reconcileView();
        const restored = eagle.weight;
        const rewound = drawn();
        const second = weariness();
        const reducedMotion = game.save.settings.reducedMotion;
        game.save.settings.reducedMotion = true;
        const still = drawn();
        game.save.settings.reducedMotion = reducedMotion;
        eagle.setEndlessWave(1);
        const reused = drawn();
        checks.push({ name: 'Long wave weariness', before, restored, first, second, fresh, rewound, still, reused,
          pass: before === restored && first.weight === before * MODE_TUNING.endless.longWave.weightScale
            && compare(first, second) && first.drawn.count === 1 && fresh.count === 0 && rewound.count === 0
            && reused.count === 0 && still.pulse === 1 });
        const concept = eagle.rig.concept;
        const animate = concept.animate.bind(concept);
        let idleTime;
        concept.animate = (time, kind) => {
          if (kind === 'ready') idleTime = time;
          animate(time, kind);
        };
        eagle.rig.setPose(poseIdle(1), 1);
        const regular = idleTime;
        eagle.tireFromLongWave();
        eagle.rig.setPose(poseIdle(1), 1);
        checks.push({ name: 'Weary idle motion', regular, weary: idleTime, pass: regular === 1 && idleTime === 0.55 });
        eagle.setEndlessWave(15);
        game.renderer.render(1 / 60);
        const marks = game.renderer.scene.getObjectByName('endless-tier-marks');
        const instances = marks?.geometry.instanceCount;
        const tile = marks?.geometry.getAttribute('tile').getY(0);
        checks.push({ name: 'Batched tier marks', instances, tile, pass: instances === 1 && tile === 2 });
        return checks;
      } finally {
        s.exit(game);
      }
    },
    async endlessSpawnFocus() {
      const match = endless({ stageId: 'ghostship' });
      await preloadStage(match.level.stageId);
      const { screen: s } = open(match, { raw: true, mode: 'endless' });
      try {
        await warmup;
        const spawner = s.waveSpawner;
        spawner.waveIndex = 3;
        spawner.waveDelayTimer = 0;
        step(s, countdown + 1);
        spawner.waveFrames = MODE_TUNING.endless.longWave.nearSpawnAfter;
        s.players[0].body.pos.x = -15;
        const before = spawner.pendingSpawns;
        spawner.update(1 / 60, s.ctx);
        const point = spawner.telegraphItem?.pos;
        const seconds = spawner.telegraphTimer;
        return [{ name: 'Delayed walk-off spawn', point, seconds, before, after: spawner.pendingSpawns,
          pass: point?.x === -9 && seconds === SPAWN_TELEGRAPH && spawner.pendingSpawns === before }];
      } finally {
        s.exit(game);
      }
    },
    async endlessWalkOffSplits() {
      const checks = [];
      for (const [stageId, wave, dir, onFloor] of [
        ['cavern', 23, -1, true],
        ['ghostship', 23, 1, true],
        ['cavern', 22, 1, false],
        ['rooftop', 23, 1, false],
      ]) {
        const match = endless({ stageId });
        await preloadStage(stageId);
        const { screen: s } = open(match, { raw: true, mode: 'endless' });
        try {
          await warmup;
          s.waveSpawner.waveIndex = wave - 1;
          s.waveSpawner.allCleared = true;
          step(s, countdown);
          const { blast, platforms } = s.stage.def;
          const floor = platforms.reduce((wide, p) => p.w > wide.w ? p : wide);
          const x = dir < 0 ? blast.left - 1 : blast.right + 1;
          const parent = s.spawnMob(game, 'magmaSlime', { x, y: 1 });
          s.checkMobBlast(game, parent);
          const children = s.mobs.filter((mob) => mob.alive && mob.enemyDef.id === 'magmaSlimeSmall');
          const spawns = children.map(({ body }) => ({ ...body.pos }));
          step(s);
          const survived = children.filter(({ alive }) => alive).length;
          const correctSide = spawns.every((pos) => Math.sign(pos.x) === dir);
          const floorAtSpawn = spawns.every((pos) => Math.abs(pos.x - floor.x) < floor.w / 2 && pos.y === floor.y + 0.25);
          const pass = !parent.alive && spawns.length === 2 && correctSide
            && floorAtSpawn === onFloor && survived === (onFloor ? 2 : 0);
          checks.push({ stageId, wave, dir, spawns, survived, pass });
        } finally {
          s.exit(game);
        }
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
  let capture;
  let observed = [];
  let currentHitFrame = -1;
  let stopCaptureEvents = () => {};
  let captureStrategy = 0;
  let cheerFrames = [];
  let launchCalls = [];
  const inkMeasure = document.createElement('canvas').getContext('2d');

  function actorHeight(rig, group) {
    const camera = game.renderer.camera;
    group.updateMatrixWorld(true);
    const point = camera.position.clone();
    let low = Infinity;
    let high = -Infinity;
    group.traverseVisible((mesh) => {
      if (!mesh.isMesh || mesh.name === 'approved-ground-shadow' || mesh === rig.weaponSocket
        || mesh.userData.outlineHull || mesh.material.transparent || mesh.parent === rig.weaponSocket) return;
      const vertices = mesh.geometry.attributes.position;
      if (!vertices) return;
      // Project the rendered mesh's vertices, including the current rigid pose.
      for (let vertex = 0; vertex < vertices.count; vertex++) {
        mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld).project(camera);
        low = Math.min(low, point.y);
        high = Math.max(high, point.y);
      }
    });
    return (high - low) / 2;
  }

  function plateCoverage(atExtreme = false) {
    const camera = game.renderer.camera;
    const plate = media.stage.group.getObjectByName('scenery-far');
    const painted = plate?.material.map.image instanceof HTMLImageElement && plate.material.opacity > .99;
    if (!painted) return -1;
    const pos = camera.position.clone();
    if (atExtreme) camera.position.x = LAUNCH_LIMIT;
    camera.updateMatrixWorld();
    plate.onBeforeRender(null, null, camera);
    const point = pos.clone();
    let margin = Infinity;
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) {
      point.set(x, y, 0).applyMatrix4(plate.matrixWorld).project(camera);
      margin = Math.min(margin, Math.sign(x) * point.x - 1, Math.sign(y) * point.y - 1);
    }
    if (atExtreme) {
      camera.position.copy(pos);
      camera.updateMatrixWorld();
    }
    return margin;
  }

  function digitHeight(display) {
    const value = display.querySelector('.bf-launch-value');
    const style = getComputedStyle(value);
    inkMeasure.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
    const ink = inkMeasure.measureText(value.textContent);
    return ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent;
  }
  function captureData() {
    const camera = game.renderer.camera;
    camera.updateMatrixWorld();
    const bag = media.practiceBag;
    const { body } = bag;
    const probe = camera.position.clone();
    const ndc = [];
    for (const x of [body.minX, body.maxX]) {
      for (const y of [body.minY, body.maxY]) ndc.push(probe.set(x, y, 0).project(camera).toArray());
    }
    const rect = document.querySelector('.bf-mode-readout-launch, .bf-coach')?.getBoundingClientRect();
    const card = document.querySelector('.fh-card[data-hud-block]');
    const cardBox = card?.getBoundingClientRect();
    const cardVisible = Boolean(cardBox?.width && cardBox?.height
      && getComputedStyle(card).visibility === 'visible' && Number(getComputedStyle(card).opacity) > 0
      && cardBox.left >= 0 && cardBox.right <= innerWidth && cardBox.top >= 0 && cardBox.bottom <= innerHeight);
    const overlap = rect && [...document.querySelectorAll('#touch button, [data-touch-block], [data-hud-block]')]
      .map((element) => element.getBoundingClientRect())
      .some((other) => other.width > 0 && other.height > 0
        && rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top);
    const fighter = media.players[0].body;
    const corners = [[fighter.minX, fighter.maxY], [fighter.maxX, fighter.minY]]
      .map(([x, y]) => probe.set(x, y, 0).project(camera).toArray());
    const coach = document.querySelector('.bf-coach')?.getBoundingClientRect();
    const coachOverlap = Boolean(coach && coach.left < (1 + corners[1][0]) * innerWidth / 2
      && coach.right > (1 + corners[0][0]) * innerWidth / 2 && coach.top < (1 - corners[1][1]) * innerHeight / 2
      && coach.bottom > (1 - corners[0][1]) * innerHeight / 2);
    return { frame: media.matchState.fightFrames, state: { ...media.matchState.practice },
      camera: camera.position.toArray(), bag: structuredClone(body.pos), damage: bag.damage,
      face: bag.bagRig.face, hit: currentHitFrame, distance: media.matchState.launchDistance,
      readout: media.modeReadout(), ndc, overlap: Boolean(overlap), coachOverlap, cardVisible,
      clip: !!rect && (rect.left < 0 || rect.right > innerWidth || rect.top < 0 || rect.bottom > innerHeight),
      tier: game.renderer.tier, touch: game.input.isTouch,
      draws: game.renderer.renderer?.info?.render?.calls, triangles: game.renderer.renderer?.info?.render?.triangles };
  }
  function renderMedia() {
    media.render(game, 1);
    const info = game.renderer.renderer?.info;
    if (info) {
      info.autoReset = false;
      info.reset();
    }
    game.renderer.render(1 / 60);
  }
  function closeMedia() {
    stopCaptureEvents();
    media?.exit(game);
    media = undefined;
  }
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
        banner: media.show?.waveLine ?? '' };
    },
    frame() { step(media); renderMedia(); },
    closeScene: closeMedia,
    async practiceScene(kind, reducedMotion = false, settings = {}) {
      return openPracticeMedia(kind, reducedMotion, settings);
    },
    async launchPresentation() {
      const rows = [];
      try {
        for (const [name, weaponId, strategy, minimum, maximum] of [
          ['short', 'rustyPistol', 2, 30, 55],
          ['middle', 'thunderHammer', 0, 64, 75],
          ['long', 'rocketLauncher', 0, 78, 130],
        ]) {
          // The first throw sets LAST for the next attempt. Every attempt chases a known BEST.
          game.save.records.launch.volt = 200;
          await openPracticeMedia('launch', false, { weaponId, strategy });
          const display = document.querySelector('.bf-mode-readout-launch');
          const metrics = { bag: 1, fighter: 1, digits: 1000, sky: 1000, farLine: 1000 };
          const countdown = [];
          const phases = new Set();
          const misses = [];
          const frameMeasures = [];
          let startInk;
          let recordInk;
          const best = media.stage.group.getObjectByName('launch-best-flag');
          const last = media.stage.group.getObjectByName('launch-last-flag');
          const stand = media.stage.group.getObjectByName('launch-grandstands');
          const cloud = media.stage.group.getObjectByName('launch-clouds');
          const skid = media.stage.group.getObjectByName('launch-skid');
          let dust = false;
          let frame = 0;
          const bestPole = best?.visible ? best.position.x : null;
          const lastPole = last?.visible ? last.position.x : undefined;
          let firstLanding;
          do {
            const input = capture.sources[0].state;
            driveLaunch(media, input, captureStrategy);
            step(media);
            const { phase } = display.dataset;
            const { state, frame: tick, overlap, clip, ndc, bag, cardVisible } = captureData();
            frame = tick;
            const camera = game.renderer.camera;
            const fighter = media.players[0];
            const target = media.practiceBag;
            const sky = plateCoverage();
            const farLine = plateCoverage(true);
            metrics.sky = Math.min(metrics.sky, sky);
            metrics.farLine = Math.min(metrics.farLine, farLine);
            if (phase === 'count') {
              const count = Number(display.querySelector('.bf-launch-value').textContent);
              if (countdown.at(-1) !== count) countdown.push(count);
            }
            phases.add(phase);
            if (phase === 'flight') {
              const actor = actorHeight(target.bagRig, target.bagRig.bodyRoot);
              const digits = digitHeight(display);
              const ink = getComputedStyle(display.querySelector('.bf-launch-value')).color;
              if (display.hasAttribute('data-passed')) recordInk = ink;
              else startInk ??= ink;
              frameMeasures.push([frame, 'flight', actor, digits]);
              metrics.bag = Math.min(metrics.bag, actor);
              metrics.digits = Math.min(metrics.digits, digits);
              if (bag.y > camera.position.y - 2 && bag.y > 4.8 && !cloud?.visible) misses.push([frame, 'clouds']);
            } else if (!state.launched) {
              const actor = actorHeight(fighter.rig, fighter.group);
              metrics.fighter = Math.min(metrics.fighter, actor);
              frameMeasures.push([frame, 'wind-up', actor]);
            }
            if (skid?.visible) dust = true;
            if (state.landed && firstLanding === undefined) firstLanding = frame;
            if (overlap || clip || !cardVisible) misses.push([frame, 'layout']);
            if (ndc.some(([x, y]) => Math.abs(x) > 1 || Math.abs(y) > 1)) misses.push([frame, 'bag clipped']);
          } while (!media.matchState.practice.finish && frame < 1810);
          const distance = media.matchState.launchDistance;
          const confetti = getComputedStyle(display.querySelector('.bf-launch-confetti')).display !== 'none';
          const finish = media.matchState.practice.finish;
          const green = display.hasAttribute('data-passed') && Boolean(startInk && recordInk && startInk !== recordInk);
          const cheers = [...cheerFrames];
          rows.push({ name, distance, frame, metrics, countdown, phases: [...phases], misses, bestPole, lastPole,
            stand: stand?.visible, dust, firstLanding, cheers, confetti, green, startInk, recordInk, launchCalls, frameMeasures,
            pass: Boolean(finish && distance >= minimum && distance <= maximum
              && compare(countdown, [3, 2, 1]) && compare(launchCalls, ['ann_3', 'ann_2', 'ann_1', 'ann_go']) && phases.has('go') && phases.has('flight') && phases.has('result')
              && stand?.visible && metrics.sky > 0 && metrics.farLine > 0
              && metrics.fighter >= (phone ? .22 : .18) && metrics.bag >= .15
              && metrics.digits >= (phone ? 60 : innerWidth >= 1920 ? 120 : 60) && !misses.length
              && best?.visible && Math.abs(bestPole - 27) < 1
              && (name === 'short' || lastPole > 40)
              && cheers.length === 1 && cheers[0] < firstLanding && confetti && green && dust) });
        }

        await openPracticeMedia('launch', true);
        while (!media.matchState.practice.finish && media.matchState.fightFrames < 1810) {
          driveLaunch(media, capture.sources[0].state);
          step(media);
        }
        const display = document.querySelector('.bf-mode-readout-launch');
        rows.push({ name: 'calm result', pass: display.hasAttribute('data-record')
          && getComputedStyle(display.querySelector('.bf-launch-confetti')).display === 'none'
          && getComputedStyle(display).animationName === 'none'
          && !media.stage.group.getObjectByName('launch-skid').visible });

        const { DamageNumbers } = await import('./src/combat/DamageNumbers.ts');
        const numbers = new DamageNumbers(game.renderer.scene);
        try {
          const hit = { x: 1.5, y: 2.9, amount: 18, dirX: 1, onLocalPlayer: false, viewHeight: 8 };
          numbers.spawn({ ...hit, tier: 2 }, 1);
          numbers.spawn({ ...hit, amount: 6, tier: 1 }, 1);
          numbers.spawn({ ...hit, amount: 8, tier: 1 }, 1.03);
          numbers.spawn({ ...hit, amount: 6, tier: 1 }, 2);
          numbers.update(1.03);
          const positions = numbers.mesh.geometry.attributes.iPos.array;
          const anchors = [0, 2, 3, 4].map((index) => [...positions.slice(index * 4, index * 4 + 2)]);
          rows.push({ name: 'stacked damage fans out', anchors, pass: compare(anchors[0], anchors[3])
            && anchors[1][0] < anchors[0][0] - .55 && anchors[2][0] > anchors[0][0] + .55
            && anchors[1][1] > anchors[0][1] && anchors[2][1] > anchors[0][1] });
        } finally { numbers.dispose(); }
      } finally { closeMedia(); }
      return rows;
    },
    practiceFrame(kind, count, render = true) {
      for (let i = 0; i < count; i++) {
        const input = capture.sources[0].state;
        if (kind === 'lesson') driveLesson(media, input);
        else driveLaunch(media, input, captureStrategy);
        step(media);
      }
      if (render) renderMedia();
      return captureData();
    },
    practiceCloseUp() {
      const camera = game.renderer.camera;
      const { x, y } = media.practiceBag.body.pos;
      const saved = camera.position.clone();
      const rotation = camera.rotation.clone();
      camera.rotation.set(0, 0, 0);
      camera.position.set(x, y + 1.15, 5.05);
      renderMedia();
      return () => { camera.position.copy(saved); camera.rotation.copy(rotation); };
    },
    practiceRender: renderMedia,
    practiceObserved: () => observed,
    startLaunchFilmAudio(firstFrame) {
      const { audio } = game;
      const sounds = [];
      const calls = audio.sound.bind(audio);
      audio.sound = (id, priority, pos, gain = 1, rate = 1) => {
        if (audio.canPlay() && audio.effects?.has(id)) {
          const pan = pos ? Math.max(-.7, Math.min(.7, pos.x * .7 / audio.panExtent)) : 0;
          sounds.push({ id, at: (media.matchState.fightFrames - firstFrame) / 60, gain, rate, pan });
        }
        calls(id, priority, pos, gain, rate);
      };
      const offAnnounce = game.events.on('announce', ({ id }) => {
        if (id) sounds.push({ id, at: (media.matchState.fightFrames - firstFrame) / 60, gain: 1, rate: 1, pan: 0 });
      });
      return async (frameCount) => {
        audio.sound = calls;
        offAnnounce();
        const rate = 48000;
        const ctx = new OfflineAudioContext(2, frameCount * rate / 60, rate);
        const master = ctx.createGain();
        master.gain.value = .6;
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -9;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = .001;
        limiter.release.value = .075;
        limiter.connect(master).connect(ctx.destination);
        for (const { id, at, gain, rate, pan } of sounds) {
          if (at < 0) continue;
          const buffer = id.startsWith('ann_') ? await audio.announcer.buffer(id) : audio.effects.get(id);
          const source = ctx.createBufferSource();
          const loudness = ctx.createGain();
          const direction = ctx.createStereoPanner();
          source.buffer = buffer;
          source.playbackRate.value = rate;
          loudness.gain.value = gain * (id.startsWith('ann_') ? game.save.settings.volVoice : game.save.settings.volSfx);
          direction.pan.value = pan;
          source.connect(loudness).connect(direction).connect(limiter);
          source.start(at);
        }
        const buffer = await ctx.startRendering();
        const wav = new Uint8Array(44 + buffer.length * 4);
        const header = new DataView(wav.buffer);
        for (const [offset, tag] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']]) {
          for (let i = 0; i < tag.length; i++) wav[offset + i] = tag.charCodeAt(i);
        }
        header.setUint32(4, wav.length - 8, true);
        header.setUint32(16, 16, true);
        header.setUint16(20, 1, true);
        header.setUint16(22, 2, true);
        header.setUint32(24, rate, true);
        header.setUint32(28, rate * 4, true);
        header.setUint16(32, 4, true);
        header.setUint16(34, 16, true);
        header.setUint32(40, wav.length - 44, true);
        for (let channel = 0; channel < 2; channel++) {
          buffer.getChannelData(channel).forEach((sample, i) => {
            header.setInt16(44 + i * 4 + channel * 2, Math.max(-1, Math.min(1, sample)) * 32767, true);
          });
        }
        return { wav: wav.toBase64(), sounds };
      };
    },
  };

  async function openPracticeMedia(kind, reducedMotion = false, { weaponId = 'thunderHammer', strategy = 0, best } = {}) {
    closeMedia();
    game.save.settings.reducedMotion = reducedMotion;
    game.save.settings.flashes = !reducedMotion;
    if (best !== undefined) game.save.records.launch.volt = best;
    await preloadStage(kind === 'lesson' ? 'rooftop' : 'launchpad');
    capture = practiceFight(kind, { weaponId });
    media = capture.screen;
    captureStrategy = strategy;
    cheerFrames = [];
    launchCalls = [];
    await Promise.all([media.stage.ready, warmup]);
    currentHitFrame = -1;
    observed = [];
    const offHit = game.events.on('hit', (hit) => {
      if (hit.tier === 3 && hit.attackerSlot === 0) currentHitFrame = media.matchState.fightFrames;
    });
    const offLand = game.events.on('land', (land) => {
      if (!land.isPlayer) observed.push({ frame: media.matchState.fightFrames, speed: land.speed, hard: land.hard });
    });
    const offUi = game.events.on('ui', ({ kind }) => {
      if (kind === 'launchCheer') cheerFrames.push(media.matchState.fightFrames);
    });
    step(media, countdown);
    const offCall = game.events.on('announce', ({ id }) => {
      if (['ann_3', 'ann_2', 'ann_1', 'ann_go'].includes(id)) launchCalls.push(id);
    });
    stopCaptureEvents = () => { offHit(); offLand(); offUi(); offCall(); };
    renderMedia();
    return captureData();
  }
}

const { values } = parseArgs({ options: {
  base: { type: 'string' }, suite: { type: 'string' }, samples: { type: 'string' }, expected: { type: 'string' },
  out: { type: 'string' }, size: { type: 'string' }, device: { type: 'string' }, film: { type: 'boolean' }, case: { type: 'string' },
  diagnostics: { type: 'boolean' },
  'button-size': { type: 'string' }, 'measure-only': { type: 'boolean' }, 'flight-only': { type: 'boolean' }, 'film-start': { type: 'string' },
} });
const suite = values.suite ?? 'baseline';
const samples = Number(values.samples ?? (suite === 'boss' ? 10 : suite === 'launchFairness' ? 3 : 20));
if (!values.base || !Number.isInteger(samples) || samples < 1) throw new Error('Expected --base and positive --samples');
const url = new URL(values.base);
url.searchParams.set('trailer', '');
const browser = await chromium.launch({ args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist',
  process.platform === 'darwin' ? '--use-angle=metal' : '--use-angle=gl'] });
const pageErrors = [];
try {
  const sizes = {
    phone: { width: 844, height: 390 }, 'small-phone': { width: 667, height: 375 },
    wide: { width: 2560, height: 720 }, desk: { width: 1920, height: 1080 },
    // An 11-inch tablet in a landscape browser with its tab bar showing.
    tablet: { width: 1180, height: 660 },
  };
  const viewport = sizes[values.size ?? 'desk'];
  const phone = values.size === 'phone' || values.size === 'small-phone';
  const touch = values.device ? values.device === 'touch' : phone || values.size === 'tablet';
  const page = await browser.newPage({ viewport, hasTouch: touch });
  if (touch) await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }));
  await page.addInitScript(() => {
    // The lab uses an isolated context and cannot write a saved game.
    Storage.prototype.setItem = () => {};
    Storage.prototype.removeItem = () => {};
  });
  page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message));
  await page.goto(url.href);
  await page.waitForFunction(() => window.__bf?.game?.renderer);
  if (suite === 'baseline' || suite === 'cameraBaseline') {
    await page.evaluate((camera) => {
      window.__bf.game.stop();
      window.__bf.game.persist = () => {};
      window.launchCameraBaseline = camera;
    }, suite === 'cameraBaseline');
    const rows = await page.evaluate(baseline);
    console.log(JSON.stringify(rows, null, 2));
    if (values.expected && JSON.stringify(rows) !== JSON.stringify(JSON.parse(await readFile(values.expected, 'utf8')))) {
      throw new Error('The baseline changed');
    }
  } else {
    await page.evaluate(prepare, { phone, selected: values.case?.split(','), diagnostics: values.diagnostics, buttonSize: values['button-size'] });
    let rows;
    if (suite === 'launchPresentation') {
      await page.evaluate(() => document.fonts.load('900 90px "Barlow Condensed"', '0123456789'));
      rows = await page.evaluate(() => modesLab.launchPresentation());
    } else if (suite === 'endlessMedia') {
      if (!values.out) throw new Error('Expected --out for endlessMedia');
      await mkdir(values.out, { recursive: true });
      rows = [];
      for (const name of ['tiers', 'wave15']) {
        const readout = await page.evaluate((kind) => window.modesLab.endlessScene(kind), name);
        await page.screenshot({ animations: 'disabled', path: join(values.out, `${values.size ?? 'desk'}-${name}.png`) });
        rows.push({ name, ...readout, pass: name === 'tiers' || readout.banner === 'WAVE 15 - BIG GROUP!' });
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
    } else if (suite === 'launchMedia') {
      if (!values.out && !values['measure-only']) throw new Error('Expected --out for media');
      if (values.out) await mkdir(values.out, { recursive: true });
      rows = [];
      const prefix = [values.size ?? 'desk', values.device].filter(Boolean).join('-');
      const shot = async (name, snapshot, closeUp = false) => {
        if (!values['measure-only']) {
          if (closeUp) await page.evaluate(() => { window.restorePracticeCamera = modesLab.practiceCloseUp(); });
          await page.screenshot({ animations: 'disabled', path: join(values.out, `${prefix}-${name}.png`) });
          if (closeUp) await page.evaluate(() => window.restorePracticeCamera());
        }
        rows.push({ name, ...snapshot, pass: snapshot.cardVisible && !snapshot.clip && !snapshot.overlap && !snapshot.coachOverlap
          && snapshot.ndc.every(([x, y]) => Math.abs(x) <= 1 && Math.abs(y) <= 1) });
      };
      const advance = (kind, count = 1, render = true) => page.evaluate(
        ([kind, count, render]) => modesLab.practiceFrame(kind, count, render), [kind, count, render],
      );
      let snapshot;
      if (!values.device && !values['flight-only']) {
        snapshot = await page.evaluate(() => modesLab.practiceScene('launch'));
        await shot('pad', snapshot);
        await shot('face-calm', snapshot, true);
        snapshot = await advance('launch', 300);
        await shot('wind-up', snapshot);
        await shot('face-worried', snapshot, true);
        const layoutMisses = [];
        for (let frame = 301; frame <= 601; frame++) {
          snapshot = await advance('launch', 1, false);
          if (snapshot.overlap || snapshot.clip || !snapshot.cardVisible) layoutMisses.push(frame);
        }
        await page.evaluate(() => modesLab.practiceRender());
        await shot('go-big', snapshot);
        let landing = false;
        let midFlight = false;
        let impact = false;
        for (let i = 0; i < 1200 && !snapshot.state.finish; i++) {
          snapshot = await advance('launch', 1, false);
          if (snapshot.overlap || snapshot.clip || !snapshot.cardVisible) layoutMisses.push(snapshot.frame);
          let name;
          if (!impact && snapshot.hit === snapshot.frame) { impact = true; name = 'impact'; }
          if (!midFlight && snapshot.distance >= 18 && !snapshot.state.landed) { midFlight = true; name = 'flight'; }
          if (!landing && snapshot.state.landed) { landing = true; name = 'landing'; }
          if (snapshot.state.finish) name = 'new-best';
          if (name) {
            await page.evaluate(() => modesLab.practiceRender());
            await shot(name, snapshot);
            if (name === 'flight') await shot('face-flying', snapshot, true);
            if (name === 'landing') await shot('face-dizzy', snapshot, true);
          }
        }
        rows.push({ name: 'HUD clear through launch', layoutMisses, pass: layoutMisses.length === 0 });
        const looks = rows.map(({ name }) => name);
        const faces = rows.filter(({ name }) => name.startsWith('face-'));
        rows.push({ name: 'all four faces', pass: faces.length === 4 && faces.every(({ name, face }) => name === `face-${face}`) });
        if (!['impact', 'flight', 'landing', 'new-best'].every((name) => looks.includes(name))) {
          rows.push({ name: 'all launch beats appear', pass: false });
        }
      }
      if (values.film) {
        const folder = join(values.out, `${prefix}-frames`);
        await mkdir(folder, { recursive: true });
        snapshot = await page.evaluate(async () => {
          await modesLab.practiceScene('launch', false, { best: 470, weaponId: 'rustyPistol', strategy: 2 });
          modesLab.practiceFrame('launch', 745, false);
          return modesLab.practiceScene('launch', false, { best: 470 });
        });
        const firstFrame = Number(values['film-start'] ?? (values['flight-only'] ? 395 : 0));
        if (firstFrame) snapshot = await advance('launch', firstFrame);
        await page.keyboard.press('Shift');
        await page.waitForFunction(() => window.__bf.game.audio.canPlay() && window.__bf.game.audio.effects);
        await page.evaluate((first) => {
          window.launchFilmAudio = modesLab.startLaunchFilmAudio(first);
        }, firstFrame);
        const cdp = await page.context().newCDPSession(page);
        // Drive at 60 sim steps per second and take each frame, including the result hold.
        const cameraMisses = [];
        let frameCount = 0;
        let resultHold = 0;
        for (let i = 0; i < 1900; i++) {
          if (i) snapshot = await advance('launch');
          if (snapshot.state.finish) {
            await page.evaluate((frame) => {
              document.querySelector('.bf-mode-readout-launch').getAnimations({ subtree: true }).forEach((animation) => {
                animation.pause();
                animation.currentTime = 1000 * frame / 60;
              });
            }, resultHold++);
          }
          if (snapshot.ndc.some(([x, y]) => Math.abs(x) > 1 || Math.abs(y) > 1)) cameraMisses.push(snapshot.frame);
          frameCount += 1;
          const frame = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 86, optimizeForSpeed: true });
          await writeFile(join(folder, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(frame.data, 'base64'));
          if (resultHold >= 76) break;
        }
        await cdp.detach();
        const { wav, sounds } = await page.evaluate((frames) => window.launchFilmAudio(frames), frameCount);
        await writeFile(join(values.out, `${prefix}-audio.wav`), Buffer.from(wav, 'base64'));
        await writeFile(join(values.out, `${prefix}-cues.json`), JSON.stringify(sounds, null, 2));
        rows.push({ name: 'film camera and audio', cameraMisses, frames: frameCount,
          pass: cameraMisses.length === 0 && sounds.some(({ id }) => id === 'launchCheer')
            && sounds.some(({ id }) => id === 'ann_new-record') });
      }
      if (!values['flight-only']) {
        snapshot = await page.evaluate(() => modesLab.practiceScene('lesson'));
        await shot('lesson-1', snapshot);
        let next = 1;
        const coachMisses = [];
        for (let i = 0; i < 1200 && !snapshot.state.finish && next <= 5; i++) {
          snapshot = await advance('lesson', 1, false);
          if (snapshot.coachOverlap || snapshot.overlap || snapshot.clip || !snapshot.cardVisible) coachMisses.push(snapshot.frame);
          if (next === 5 && snapshot.state.lessonStep === 5) break;
          if (snapshot.state.lessonStep !== next || snapshot.frame - snapshot.state.lessonSince !== 23) continue;
          await page.evaluate(() => modesLab.practiceRender());
          await shot(`lesson-${next + 1}`, snapshot);
          next += 1;
        }
        rows.push({ name: 'all five lesson steps appear', coachMisses, pass: next === 5 && coachMisses.length === 0 });
      }
      await page.evaluate(() => modesLab.closeScene());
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
