// Muted browser captures. Pass the path to the silent-sound CDP tap.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const [tapPath, directory, scenario = 'mix'] = process.argv.slice(2);
assert(tapPath && directory, 'Usage: node scripts/audio-probe.mjs <tap.mjs> <directory> [mix|effects|voice|music|lifecycle]');
const url = 'http://127.0.0.1:4324/bigfight/?trailer';
const cdpPort = 9434;
const duration = { mix: 24, effects: 43, voice: 41, music: 38, lifecycle: 9 }[scenario];
assert(duration, 'Unknown capture scenario');
await mkdir(directory, { recursive: true });

const browser = await chromium.launch({ args: ['--mute-audio', `--remote-debugging-port=${cdpPort}`] });
let tap;
let tapExited;
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  page.on('pageerror', error => errors.push(error.message));
  tap = spawn(process.execPath, [resolve(tapPath), String(cdpPort), String(duration), resolve(directory, `${scenario}.webm`), url], {
    env: { ...process.env, CTX: 'window.bigfight?.audio.ctx' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let waitForTap;
  const ready = new Promise(resolveReady => { waitForTap = resolveReady; });
  tap.stdout.on('data', data => {
    process.stdout.write(data);
    if (String(data).includes('tapping, context')) waitForTap();
  });
  tapExited = new Promise((resolveExit, reject) => {
    tap.once('error', reject);
    tap.once('exit', (code, signal) => code === 0 ? resolveExit() : reject(new Error(`tap exited with ${code ?? signal}`)));
  });
  void tapExited.catch(() => {});
  await page.waitForFunction(() => window.__bf?.game && window.__silent, null, { polling: 50, timeout: 20_000 });
  await page.keyboard.press('Space');
  await Promise.race([ready, tapExited]);
  const started = await page.evaluate(async (scenario) => {
    const { game, GameplayScreen } = window.__bf;
    game.stop();
    const audio = game.audio;
    const ctx = audio.ctx;
    const events = game.events;
    const logs = [];
    const references = {};
    const started = ctx.currentTime;
    const mark = (name, value) => logs.push({ name, at: ctx.currentTime - started, value });
    const delay = milliseconds => new Promise(done => setTimeout(done, milliseconds));
    const waitFor = async predicate => {
      for (let i = 0; i < 100; i++) {
        if (predicate()) return;
        await delay(20);
      }
      throw Error('Audio did not become ready');
    };

    const originalStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, ...rest) {
      if (this.context === ctx && this.buffer?.length > 1) {
        const whenRelative = Math.max(when, ctx.currentTime) - started;
        const queued = audio.announcer.active === this ? [...audio.announcer.lastStarted].find(([, at]) => at === ctx.currentTime)?.[0] : null;
        const music = audio.music.active?.source === this ? audio.music.key : null;
        const effect = [...(audio.effects ?? [])].find(([, value]) => value === this.buffer)?.[0];
        const name = effect ?? queued ?? music;
        if (name) {
          logs.push({ name, at: whenRelative, rate: this.playbackRate.value, offset });
          if (effect && (scenario === 'effects' || scenario === 'lifecycle')) {
            const key = `${name}-${this.playbackRate.value}`;
            if (!references[key]) {
              references[key] = {
                rate: this.buffer.sampleRate * this.playbackRate.value,
                samples: Array.from(this.buffer.getChannelData(0)),
              };
            }
          }
        }
      }
      originalStart.call(this, when, offset, ...rest);
    };
    const result = { logs, references, sampleRate: ctx.sampleRate };
    const { ResultsScreen } = await import('/bigfight/src/screens/ResultsScreen.ts');
    const startFight = levelId => {
      const intent = { moveX: 0, moveY: 0, jumpPressed: false, jumpHeld: false, attackPressed: false,
        attackHeld: false, weaponPressed: false, weaponHeld: false, aimX: 0, pausePressed: false, anyPressed: false };
      const players = [{ slot: 0, characterId: 'volt', weaponId: 'rustyPistol', sidekickId: null, teamId: 1, nickname: '' }];
      const match = { mode: 'campaign', levelId, stocks: 3, crates: true, powerupIds: [], seed: 0xb16f, players };
      const screen = new GameplayScreen({
        characterId: 'volt', match, intentSources: [{ state: intent }],
        onLevelEnd: result => game.screens.replace(new ResultsScreen({
          header: { won: result.won, characterId: 'volt', mode: 'campaign', levelId },
          payouts: [], onMarket: () => {}, onRetry: () => {}, onMap: () => {},
        })),
      });
      game.screens.replace(screen);
      return { screen, intent, step: () => game.screens.update(1 / 60) };
    };

    const position = { x: 0, y: 0 };
    const hit = (tier, change = {}) => events.emit('hit', {
      pos: position, damage: 4 + 5 * tier, kb: tier * 8, victimIsPlayer: false, attackerIsPlayer: true,
      victimSlot: -1, attackerSlot: 0, victimPos: position, dir: { x: 1, y: 0 },
      tier, launched: tier >= 2, lethal: tier === 3, stopFrames: [2, 4, 8, 16][tier],
      blocked: false, victimGrounded: true, color: 0xff8822, ...change,
    });
    const ko = (slot, stocksLeft) => events.emit('ko', {
      pos: position, isPlayer: slot >= 0, color: 0xff8811, slot, stocksLeft,
      side: 'left', dir: { x: -1, y: 0 },
    });

    await waitFor(() => audio.effects?.size > 0);
    if (scenario === 'mix') {
      const hits = [];
      events.on('hit', hit => hits.push({ tier: hit.tier, attacker: hit.attackerSlot, blocked: hit.blocked }));
      events.on('ko', event => mark('combat-ko', { slot: event.slot, stocksLeft: event.stocksLeft }));
      mark('menu', audio.music.key);
      events.emit('ui', { kind: 'confirm' });
      await delay(1400);

      const rooftop = startFight(1);
      // Drive the real campaign sim, including the countdown. Position the spawn
      // for repeatable contact while pressing the same input as a player.
      const { screen, intent, step } = rooftop;
      for (let frame = 0; frame < 545; frame++) {
        const me = screen.players[0];
        const foe = screen.mobs.find(mob => mob.alive);
        if (frame < 438 && foe) {
          if (hits.length === 0 && frame % 16 === 0) {
            foe.body.pos.x = me.body.pos.x + 0.9;
            foe.body.pos.y = me.body.pos.y;
          }
          const gap = foe.body.pos.x - me.body.pos.x;
          intent.aimX = Math.sign(gap);
          intent.moveX = Math.abs(gap) > 1.6 ? Math.sign(gap) : 0;
          intent.attackPressed = intent.attackHeld = frame % 9 === 0;
          intent.weaponPressed = intent.weaponHeld = frame % 39 === 0;
        }
        if (frame === 438) {
          me.stocks = 1;
          me.body.pos.x = screen.stage.def.blast.right + 1;
        }
        step();
        if (frame % 3 === 0) await delay(frame < 180 ? 47 : 25);
      }
      if (!hits.some(hit => hit.attacker === 0 && !hit.blocked)) throw Error('Campaign capture missed player hits');
      mark('level-1', hits.splice(0));

      const bossFight = startFight(4);
      for (let frame = 0; frame < 695; frame++) {
        if (!bossFight.screen.boss) {
          for (const mob of bossFight.screen.mobs) {
            if (mob.alive) mob.body.pos.x = bossFight.screen.stage.def.blast.right + 1;
          }
        }
        bossFight.step();
        if (frame % 3 === 0) await delay(frame < 180 ? 47 : 27);
      }
      mark('boss', { alive: bossFight.screen.boss?.alive, hits });
      if (!bossFight.screen.boss?.alive) throw Error('Boss capture missed the encounter');
      if (!result.logs.some(entry => entry.name === 'combat-ko' && entry.value.slot === 0 && entry.value.stocksLeft === 0)) {
        throw Error('Campaign capture missed the final stock KO');
      }
    } else if (scenario === 'effects') {
      events.emit('music', { mood: 'off' });
      game.save.settings.volVoice = 0;
      game.save.settings.volMusic = 0;
      game.audio.syncSettings();
      await delay(600);
      const play = async fn => { fn(); await delay(630); };
      for (const tier of [0, 1, 2, 3]) {
        const before = result.logs.length;
        for (let i = 0; result.logs.length - before < 3 && i < 30; i++) {
          const { hitPlayback } = await import('/bigfight/src/audio/sfx.ts');
          const pos = { x: i / 8, y: 0 };
          const stopFrames = [2, 4, 8, 16][tier];
          const event = { pos, damage: 4 + 5 * tier, kb: tier * 8, attackerSlot: 0,
            victimSlot: -1, dir: { x: 1, y: 0 }, tier, stopFrames, blocked: false };
          if (result.logs.slice(before).some(log => log.name === hitPlayback(event).id)) continue;
          await play(() => hit(tier, { pos }));
        }
      }
      await play(() => hit(0, { blocked: true }));
      await play(() => ko(-1, 0));
      await play(() => ko(0, 2));
      await play(() => ko(0, 0));
      const movement = { pos: position, isPlayer: true };
      await play(() => events.emit('jump', { ...movement, air: false }));
      await play(() => events.emit('jump', { ...movement, air: true }));
      await play(() => events.emit('land', { ...movement, speed: 11, hard: false }));
      await play(() => events.emit('land', { ...movement, speed: 22, hard: true }));
      await play(() => events.emit('respawn', { pos: position, slot: 0, color: 0 }));
      await play(() => events.emit('loot', { gold: 1 }));
      await play(() => events.emit('powerup', { pos: position, id: 'healOrb' }));
      await play(() => events.emit('crateLanded', { pos: position }));
      await play(() => events.emit('explosion', { pos: position, radius: 2 }));
      await play(() => events.emit('waveCleared', { wave: 1, totalWaves: 2 }));
      await play(() => events.emit('bossSpawned', { name: 'Skeleton King', title: '' }));
      await play(() => events.emit('bossDefeated', { name: 'Skeleton King' }));
      await play(() => events.emit('levelCleared', { levelId: 1 }));
      await play(() => events.emit('levelFailed', { levelId: 1 }));
      for (const kind of ['move', 'confirm', 'back', 'buy', 'error', 'unlock', 'reward', 'medal', 'levelUp']) {
        await play(() => events.emit('ui', { kind }));
      }
      const swing = { ...movement, slot: 0, facing: 1, combo: 0, weapon: false, color: 0 };
      for (const combo of [0, 1, 2]) await play(() => events.emit('attackStart', { ...swing, combo }));
      for (const weaponId of [undefined, 'rustyPistol', 'rocketLauncher', 'laserRifle', 'freezeWand', 'fireWave']) {
        await play(() => events.emit('attackStart', { ...swing, weapon: true, weaponId }));
      }
      for (const kind of ['bullet', 'slash', 'laser', 'rocket', 'shockwave', 'bomb', 'mine', 'bolt', 'orb', 'flame', 'freeze', 'feather']) {
        await play(() => events.emit('shoot', { kind, pos: position }));
      }
    } else if (scenario === 'voice') {
      const { ANNOUNCER_IDS } = await import('/bigfight/src/audio/announcer.ts');
      events.emit('music', { mood: 'off' });
      game.save.settings.volMusic = 0;
      game.save.settings.volSfx = 0;
      game.audio.syncSettings();
      const spoken = [];
      for (const id of ANNOUNCER_IDS) {
        const clip = await audio.announcer.buffer(id);
        const at = audio.announcer.lastStarted.get(id);
        events.emit('announce', { id });
        await waitFor(() => audio.announcer.lastStarted.get(id) !== at);
        spoken.push(id);
        await delay(Math.max(500, 1000 * clip.duration + 80));
      }
      mark('spoken', spoken);
    } else if (scenario === 'music') {
      game.save.settings.volMusic = 0.75;
      game.save.settings.volVoice = 0;
      game.save.settings.volSfx = 0;
      game.audio.syncSettings();
      await delay(900);
      for (const theme of ['rooftop', 'volcano', 'ice', 'cavern', 'graveyard', 'ghostship', 'peak', 'finale']) {
        events.emit('music', { mood: 'battle', theme });
        await waitFor(() => audio.music.active?.source.buffer === audio.music.buffers.get(theme));
        await delay(2400);
      }
      events.emit('music', { mood: 'boss' });
      await waitFor(() => audio.music.played);
      await delay(2300);
      for (const mood of ['victory', 'defeat']) {
        events.emit('music', { mood });
        events.emit('music', { mood: 'results' });
        await waitFor(() => audio.music.active?.source.buffer === audio.music.buffers.get(mood));
        await delay(3800);
      }
      mark('music-done', audio.music.key);
    } else {
      events.emit('music', { mood: 'off' });
      game.save.settings.volMusic = 0;
      game.audio.syncSettings();
      document.__probeHidden = false;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => document.__probeHidden });
      window.__audioLifecycle = { result, mark, ctx, events, game, waitFor };
      events.emit('ui', { kind: 'confirm' });
    }
    return result;
  }, scenario);
  if (scenario === 'lifecycle') {
    await page.waitForTimeout(650);
    await page.evaluate(async () => {
      const { ctx, mark, events, waitFor } = window.__audioLifecycle;
      document.__probeHidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => ctx.state === 'suspended');
      mark('hidden', ctx.state);
      events.emit('ui', { kind: 'buy' });
    });
    await page.waitForTimeout(650);
    await page.evaluate(async () => {
      const { ctx, mark, events, waitFor } = window.__audioLifecycle;
      document.__probeHidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => ctx.state === 'running');
      mark('shown', ctx.state);
      events.emit('ui', { kind: 'back' });
    });
    await page.waitForTimeout(650);
    await page.evaluate(async () => {
      const { ctx, mark, events } = window.__audioLifecycle;
      await ctx.suspend();
      mark('explicit suspend', ctx.state);
      events.emit('ui', { kind: 'unlock' });
    });
    await page.waitForTimeout(650);
    await page.mouse.click(12, 12);
    await page.evaluate(async () => {
      const { ctx, mark, events, waitFor } = window.__audioLifecycle;
      await waitFor(() => ctx.state === 'running');
      mark('gesture resume', ctx.state);
      events.emit('ui', { kind: 'error' });
      events.emit('jump', { isPlayer: true, air: true, pos: { x: 12, y: 0 } });
    });
    await page.waitForTimeout(240);
    await page.evaluate(() => {
      const { game } = window.__audioLifecycle;
      game.save.settings.muted = true;
      game.audio.syncSettings();
    });
    await page.waitForTimeout(650);
    await page.evaluate(() => window.__audioLifecycle.events.emit('ui', { kind: 'medal' }));
    await page.waitForTimeout(350);
    await page.evaluate(() => {
      const { game, events } = window.__audioLifecycle;
      game.save.settings.muted = false;
      game.save.settings.monoAudio = true;
      game.audio.syncSettings();
      events.emit('jump', { isPlayer: true, air: true, pos: { x: 12, y: 0 } });
    });
    await page.waitForTimeout(700);
    Object.assign(started, await page.evaluate(() => window.__audioLifecycle.result));
  }
  for (const [id, clip] of Object.entries(started.references)) {
    const file = Buffer.alloc(44 + clip.samples.length * 2);
    file.write('RIFF', 0); file.writeUInt32LE(file.length - 8, 4); file.write('WAVEfmt ', 8);
    file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
    const rate = Math.round(clip.rate);
    file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 2, 28);
    file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write('data', 36);
    file.writeUInt32LE(file.length - 44, 40);
    clip.samples.forEach((sample, i) => { file.writeInt16LE(Math.round(32767 * sample), 44 + i * 2); });
    await writeFile(resolve(directory, `${id}.wav`), file);
  }
  delete started.references;
  await writeFile(resolve(directory, `${scenario}.json`), JSON.stringify(started, null, 2));
  await tapExited;
  assert.deepEqual(errors, []);
  console.log(`${scenario}: ${started.logs.length} audio starts or observations at ${started.sampleRate} Hz`);
} finally {
  if (tap?.exitCode === null && tap.signalCode === null) tap.kill();
  await browser.close();
}
