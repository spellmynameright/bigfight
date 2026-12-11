// Run against Vite with: node scripts/bot-lab.mjs --base http://127.0.0.1:4325/bigfight/
// Optional: --suite hook|ladder|safety|coverage|repeat|beginner|partner|teams, --samples N.
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: options } = parseArgs({
  options: {
    base: { type: 'string' },
    suite: { type: 'string' },
    samples: { type: 'string' },
    diagnostics: { type: 'boolean' },
  },
});
const allSuites = ['hook', 'ladder', 'safety', 'coverage', 'repeat', 'beginner', 'partner', 'teams'];
const suites = options.suite ? options.suite.split(',') : allSuites;
const samples = options.samples === undefined ? undefined : Number(options.samples);
if (!options.base || suites.some((suite) => !allSuites.includes(suite)) ||
  (samples !== undefined && (!Number.isInteger(samples) || samples < 1))) {
  throw new Error('Expected --base <Vite URL>, optional --suite and positive --samples');
}
const base = new URL(options.base);
base.searchParams.set('trailer', '');
const browser = await chromium.launch({
  args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist',
    process.platform === 'darwin' ? '--use-angle=metal' : '--use-angle=gl'],
});
const pageErrors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(base.href);
  await page.waitForFunction(() => window.__bf?.game?.renderer);
  const table = await page.evaluate(async ({ suites, samples, diagnostics }) => {
    const { game, data, GameplayScreen } = window.__bf;
    game.stop();
    game.persist = () => {};
    const { FighterBot } = await import('./src/ai/FighterBot.ts');
    const { MATCH_COUNTDOWN_FRAMES } = await import('./src/config.ts');
    const { hashNumbers } = await import('./src/net/hash.ts');
    const stepsPerSecond = 60;
    const stockWindow = 4 * stepsPerSecond;
    const defaultLoadout = { characterId: 'volt', weaponId: 'rustyPistol' };
    const allPowerups = data.POWERUPS.map(({ id }) => id);
    const stages = data.STAGES.map(({ id }) => id);
    const floorFor = (stage) => stage.platforms.find((platform) => !platform.oneWay);
    const emptyState = () => ({
      moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false,
      attackPressed: false, attackHeld: false, weaponPressed: false, weaponHeld: false,
      pausePressed: false, anyPressed: false,
    });
    const hex = (number) => number.toString(16).padStart(8, '0');
    const rows = {};

    function play({
      stageId = 'rooftop', levelId, mode = levelId === undefined ? 'ffa' : 'coop',
      levels = [5, 5], stocks = 1, seed = 0xb16f, swapped = false, loadouts = [], crates = false,
      limit = 300, trackDigest = false, trackWeapons = false, hook = false,
    } = {}) {
      let finished;
      let frame = 0;
      let lastContact = MATCH_COUNTDOWN_FRAMES;
      let longestGap = 0;
      let thinkCalls = 0;
      let inputDigest = 0;
      let stateDigest = 0;
      const counts = levels.map(() => ({
        hits: 0, weaponUses: 0, weaponHits: 0, unattributedWeaponHits: 0, damage: 0, mobDamage: 0, bossDamage: 0,
        losses: 0, selfDestructs: 0, friendlyHits: 0, offstageFrames: 0, cratePickups: 0,
      }));
      const lastHit = levels.map(() => -Infinity);
      const positions = levels.map(() => []);
      const falls = [];
      const sources = levels.map((level, slot) => {
        if (level === 'walker') return {
          state: emptyState(),
          think(view) {
            const dx = view.players[1 - slot].body.pos.x - view.players[slot].body.pos.x;
            this.state.moveX = this.state.aimX = Math.sign(dx);
            this.state.attackPressed = this.state.attackHeld =
              (view.frame - MATCH_COUNTDOWN_FRAMES) % 20 === 0;
          },
        };
        if (hook) return {
          state: emptyState(),
          think() {
            if (slot !== 0) return;
            thinkCalls++;
            this.state.moveX = 1;
          },
        };
        return new FighterBot(level, seed ^ Math.imul((swapped ? 1 - slot : slot) + 1, 0x9e3779b9));
      });
      const players = levels.map((_, slot) => ({
        ...defaultLoadout, ...loadouts[slot], slot, sidekickId: null, nickname: '',
        teamId: mode === 'ffa' ? slot + 1 : mode === 'teams' ? slot % 2 + 1 : 1,
      }));
      const match = {
        mode, players, stocks, crates, powerupIds: crates ? allPowerups : [], seed,
        ...(levelId === undefined ? { stageId } : { levelId }),
      };
      const screen = new GameplayScreen({
        characterId: players[0].characterId, match, intentSources: sources, localSlot: 0,
        onLevelEnd: (result) => { finished = result; },
        onMatchEnd: (result) => { finished = result; },
      });
      const off = [
        game.events.on('hit', (hit) => {
          if (hit.victimSlot >= 0) lastHit[hit.victimSlot] = frame;
          if (hit.blocked) return;
          longestGap = Math.max(longestGap, frame - lastContact);
          lastContact = frame;
          if (hit.attackerSlot < 0) return;
          const row = counts[hit.attackerSlot];
          row.hits++;
          row.damage += hit.damage;
          if (hit.victimSlot >= 0) {
            if (players[hit.victimSlot].teamId === players[hit.attackerSlot].teamId) row.friendlyHits++;
          } else if (screen.boss?.alive &&
            Math.abs(screen.boss.body.pos.x - hit.victimPos.x) < 1e-6 &&
            Math.abs(screen.boss.body.pos.y + screen.boss.body.height / 2 - hit.victimPos.y) < 1e-6) {
            row.bossDamage += hit.damage;
          } else {
            row.mobDamage += hit.damage;
          }
        }),
        game.events.on('ko', ({ slot }) => {
          if (slot < 0) return;
          counts[slot].losses++;
          if (frame - lastHit[slot] > stockWindow) {
            counts[slot].selfDestructs++;
            if (diagnostics) falls.push({ slot, frame, lastHit: lastHit[slot], trace: [...positions[slot]] });
          }
          lastHit[slot] = -Infinity;
        }),
        game.events.on('attackStart', ({ slot, weapon }) => {
          if (slot >= 0 && weapon) counts[slot].weaponUses++;
        }),
        game.events.on('powerup', ({ pos }) => {
          // Like the spawner, attribute the crate to the first alive toucher.
          const player = screen.players.find(({ body, alive }) => alive &&
            Math.abs(body.pos.x - pos.x) <= body.halfW + 0.74 &&
            Math.abs(body.pos.y + body.height * 0.5 - pos.y) <= body.height * 0.5 + 0.74);
          if (player) counts[player.slotIndex].cratePickups++;
        }),
      ];
      screen.enter(game);
      const startX = screen.players[0].body.pos.x;
      const floor = floorFor(screen.stage.def);
      const weaponBoxes = [];
      if (trackWeapons) {
        // Coverage duels have one fighter per team. Watch the resolver's real
        // contact sets so projectile hits count even without owner-slot data.
        const submit = screen.hitResolver.submit.bind(screen.hitResolver);
        const weapons = new Map(screen.players.map(({ teamId, slotIndex, weaponDef }) => [teamId, {
          slotIndex, attacks: [weaponDef.ability.id, weaponDef.slashWave?.attack.id],
        }]));
        screen.hitResolver.submit = (box) => {
          const weapon = weapons.get(box.teamId);
          if (weapon?.attacks.includes(box.def.id)) {
            weaponBoxes.push({ slot: weapon.slotIndex, hit: box.alreadyHit, before: box.alreadyHit.size,
              attributed: box.attacker.slotIndex === weapon.slotIndex });
          }
          submit(box);
        };
      }
      try {
        const maxFrame = MATCH_COUNTDOWN_FRAMES + limit * stepsPerSecond;
        for (frame = 1; frame <= maxFrame && !finished; frame++) {
          const wasEnding = screen.levelEnding;
          screen.update(game, 1 / stepsPerSecond);
          for (const { slot, hit, before, attributed } of weaponBoxes) {
            counts[slot].weaponHits += hit.size - before;
            if (!attributed) counts[slot].unattributedWeaponHits += hit.size - before;
          }
          weaponBoxes.length = 0;
          if (trackDigest) {
            inputDigest = hashNumbers(sources.flatMap(({ state }) => [
              state.moveX, state.moveY, state.aimX, +state.jumpPressed, +state.jumpHeld,
              +state.attackPressed, +state.attackHeld, +state.weaponPressed, +state.weaponHeld,
              +state.pausePressed, +state.anyPressed,
            ]), inputDigest);
            stateDigest = hashNumbers([screen.stateDigest()], stateDigest);
          }
          if (frame <= MATCH_COUNTDOWN_FRAMES || wasEnding) continue;
          longestGap = Math.max(longestGap, frame - lastContact);
          for (const player of screen.players) {
            const { x, y } = player.body.pos;
            if (diagnostics && player.alive && frame % 6 === 0) {
              const slot = player.slotIndex;
              positions[slot].push([frame, x, y, player.body.vel.x, player.body.vel.y, player.state,
                player.jumpsUsed, sources[slot].state.moveX, sources[slot].state.jumpPressed, player.damage]);
              if (positions[slot].length > 30) positions[slot].shift();
            }
            if (player.alive && (x < floor.x - floor.w / 2 || x > floor.x + floor.w / 2 || y < floor.y - 0.2)) {
              counts[player.slotIndex].offstageFrames++;
            }
          }
        }
        const finalPositions = screen.players.map(({ body, stocks, damage, state }) =>
          ({ x: body.pos.x, y: body.pos.y, stocks, damage, state }));
        return {
          ended: !!finished, winner: finished?.placements?.[0] ?? null, won: finished?.won ?? null,
          frame: frame - 1, longestGap, counts, finalPositions,
          ...(trackDigest ? { inputDigest: hex(inputDigest), stateDigest: hex(stateDigest), finalDigest: hex(screen.stateDigest()) } : {}),
          ...(hook ? { thinkCalls, movement: screen.players[0].body.pos.x - startX } : {}),
          ...(diagnostics ? { falls } : {}),
        };
      } finally {
        off.forEach((unsubscribe) => unsubscribe());
        screen.exit(game);
      }
    }

    function mirrored(levels, variants, perVariant) {
      const matches = [];
      for (const [index, variant] of variants.entries()) {
        for (let sample = 0; sample < perVariant; sample++) {
          for (let side = 0; side <= 1; side++) {
            const test = {
              ...variant, levels: side ? levels.slice().reverse() : levels,
              seed: 0x20261 + 31 * sample + 1717 * index, swapped: !!side,
            };
            matches.push({ ...test, ...play(test) });
          }
        }
      }
      return matches;
    }

    if (suites.includes('hook')) {
      const run = play({ hook: true, limit: 1 });
      rows.hook = { calls: run.thinkCalls, movement: run.movement, pass: run.thinkCalls === 60 && run.movement > 1 };
    }
    if (suites.includes('ladder')) {
      const ids = ['rooftop', 'cavern', 'peak', 'volcano'];
      rows.ladder = [1, 3, 5, 7].map((low) => {
        const variants = ids.map((stageId, index) => {
          const loadout = [
            defaultLoadout, { characterId: 'kaze', weaponId: 'practiceSword' },
            { characterId: 'titan', weaponId: 'laserRifle' }, { characterId: 'rex', weaponId: 'magmaCannon' },
          ][index];
          return { stageId, loadouts: [loadout, loadout] };
        });
        const matches = mirrored([low, low + 2], variants, samples ?? 5);
        const strongWins = matches.filter((row) => row.winner !== null && row.levels[row.winner] === low + 2).length;
        return { levels: [low, low + 2], strongWins, total: matches.length,
          pass: strongWins / matches.length >= 0.7, matches };
      });
    }
    if (suites.includes('safety')) {
      rows.safety = stages.map((stageId, stageIndex) => {
        const matches = [];
        for (const level of [1, 3, 4, 5, 6, 7, 8, 9]) {
          for (let sample = 0; sample < (samples ?? 2); sample++) {
            const characterId = data.CHARACTERS[(sample * 3 + stageIndex + level) % data.CHARACTERS.length].id;
            const weaponId = data.WEAPONS[(sample * 3 + stageIndex + level) % data.WEAPONS.length].id;
            const loadout = { characterId, weaponId };
            const test = {
              stageId, levels: [level, level], seed: 0x1add3 + sample * 179 + level * 13 + stageIndex * 7,
              loadouts: [loadout, loadout], stocks: 2, crates: true,
            };
            matches.push({ ...test, ...play(test) });
          }
        }
        const rates = [true, false].map((easy) => {
          const relevant = matches.filter((row) => (row.levels[0] === 1) === easy).flatMap((row) => row.counts);
          const losses = relevant.reduce((total, row) => total + row.losses, 0);
          const selfDestructs = relevant.reduce((total, row) => total + row.selfDestructs, 0);
          return { levels: easy ? '1' : '3-9', losses, selfDestructs,
            pass: losses > 0 && selfDestructs / losses < (easy ? 0.15 : 0.05) };
        });
        return { stageId, rates, matches, pass: rates.every((rate) => rate.pass) };
      });
    }
    if (suites.includes('coverage')) {
      const cases = [
        ...data.CHARACTERS.map(({ id }) => ({ id, loadout: { characterId: id, weaponId: 'practiceSword' } })),
        ...data.WEAPONS.map(({ id }) => ({ id, loadout: { characterId: 'volt', weaponId: id } })),
      ];
      rows.coverage = cases.map(({ id, loadout }) => {
        const matches = [];
        for (const side of [0, 1]) {
          const loadouts = side === 0 ? [loadout, defaultLoadout] : [defaultLoadout, loadout];
          const test = { loadouts, seed: 0xc0de, swapped: !!side, stocks: 3, trackWeapons: true };
          matches.push({ side, ...test, ...play(test) });
        }
        const measured = matches.map((row) => row.counts[row.side]);
        return { id, hits: measured.map((row) => row.hits), uses: measured.map((row) => row.weaponUses),
          weaponHits: measured.map((row) => row.weaponHits),
          pass: measured.every((row) => row.hits > 0 && row.weaponUses > 0 && row.weaponHits > 0), matches };
      });
    }
    if (suites.includes('repeat')) {
      const test = { levels: [5, 9], crates: true, trackDigest: true };
      const a = play(test);
      const b = play(test);
      const changed = play({ ...test, seed: 0x1234 });
      rows.repeat = { a, b, changed, pass: a.inputDigest === b.inputDigest && a.stateDigest === b.stateDigest &&
        a.finalDigest === b.finalDigest && a.inputDigest !== changed.inputDigest };
    }
    if (suites.includes('beginner')) {
      const matches = mirrored(['walker', 1], [{ stageId: 'rooftop' }], samples ?? 5);
      const walkerWins = matches.filter((row) => row.winner !== null && row.levels[row.winner] === 'walker').length;
      rows.beginner = { walkerWins, total: matches.length, pass: walkerWins / matches.length >= 0.8, matches };
    }
    if (suites.includes('partner')) {
      rows.partner = [1, 4].map((levelId) => {
        const test = { levelId, levels: [7, 7], crates: true, stocks: 3,
          loadouts: [{ characterId: 'rex', weaponId: 'frostSaber' }, { characterId: 'volt', weaponId: 'laserRifle' }] };
        const match = play(test);
        const partner = match.counts[1];
        return { levelId, ...match, pass: partner.mobDamage > 0 && (levelId !== 4 || partner.bossDamage > 0) &&
          partner.offstageFrames === 0 && partner.selfDestructs === 0 && partner.friendlyHits === 0 };
      });
    }
    if (suites.includes('teams')) {
      rows.teams = ['ffa', 'teams'].map((mode) => {
        const match = play({ mode, levels: [5, 7, 5, 7], crates: true, stageId: 'cavern', stocks: 2 });
        return { mode, ...match, pass: match.ended && match.counts.every((row) => row.hits > 0 && row.friendlyHits === 0) };
      });
    }

    const matches = [
      ...Object.values(rows).flatMap((suite) => Array.isArray(suite)
        ? suite.flatMap((row) => row.matches ?? [row]) : suite.matches ?? []),
      ...(rows.repeat ? [rows.repeat.a, rows.repeat.b, rows.repeat.changed] : []),
    ];
    const longestGap = Math.max(0, ...matches.map((row) => row.longestGap));
    const finished = matches.filter((row) => row.ended).length;
    rows.pacing = { longestGap, finished, total: matches.length,
      pass: finished === matches.length && longestGap < 20 * stepsPerSecond };
    return rows;
  }, { suites, samples, diagnostics: options.diagnostics });
  console.log(JSON.stringify({ ...table, pageErrors }, null, 2));
  if (pageErrors.length || Object.values(table).some((suite) =>
    Array.isArray(suite) ? suite.some(({ pass }) => !pass) : !suite.pass)) process.exitCode = 1;
} finally {
  await browser.close();
}
