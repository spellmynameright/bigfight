// The mix, played and written down: muted Chromium plays a scene through the game's own audio engine
// while the silent-sound tap records what it sends to the speakers, and the page logs every sound it
// starts (name, time, rate, volume, pan, whether a voice was free), every event a sound answers to, the
// busy voices on every frame and, for each show beat, how long from the event to its first sample at
// the output. Nothing reaches a speaker. Needs a dev server up.
//
//   node scripts/audio-mix.mjs <tap.mjs> <base url> <out dir> <scene>
//
// Scenes:
//   fight    level 4 (the bone king, a painted graveyard) played to its end by a simple bot
//   endless  an Endless run on the cavern to wave 5
//   menus    the title, the hub and its pages pressed through, then a long real results screen
//   presses  every button on every menu page pressed once: which make a sound and which do not
//   crowd    four fighters and a crowd: busy voices, and the frame's cost with the new sounds on, off
//            and a placebo arm, in ABBA rounds (CPU slowed 4x, phone size, phone quality)
//   tells    each boss fought for 40 s: every warning tell's end against the moment its warning fills,
//            and a tumble before each boss (its landing and the get-up)
//   bosses   each boss fought up close with the sword until it is beaten: arrival, hurt and beaten cries
//   cold     a returning player's cold load at 6x CPU slowdown at 667x375: the title and the hub each
//            pressed on their first painted frame, and whether each press's sound was ready to start
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const [tapPath, base, out, scene] = process.argv.slice(2);
const SECONDS = { fight: 150, endless: 150, menus: 75 };
if (!tapPath || !base || !out || !['fight', 'endless', 'menus', 'presses', 'crowd', 'tells', 'bosses', 'cold'].includes(scene)) {
  console.error('usage: node scripts/audio-mix.mjs <tap.mjs> <base url> <out dir> <fight|endless|menus|presses|crowd|tells|bosses|cold>');
  process.exit(2);
}
await mkdir(out, { recursive: true });
const cdpPort = 9434;
const phone = scene === 'cold' ? { width: 667, height: 375 } : { width: 844, height: 390 };
/** In the page: logs every sound started, every event a sound answers, the busy voices and each show beat's latency. */
async function instrument() {
  const { game } = window.__bf;
  const audio = game.audio;
  const ctx = audio.ctx;
  const events = game.events;
  // The whole bank (the menu sounds land first).
  const bank = await (await import('/bigfight/src/audio/sfx.ts')).bakeEffects();
  while (audio.effects?.size !== bank.size) await new Promise((done) => setTimeout(done, 25));
  const names = new Map([...audio.effects].map(([name, buffer]) => [buffer, name]));
  const t0 = ctx.currentTime;
  const log = { sounds: [], events: [], voices: [], lifts: [], landed: [], show: [], music: [] };
  const time = () => ctx.currentTime - t0;
  let emitting = null;
  // When the first sample of a sound started at `when` leaves the output, on the page's clock: the output
  // stamp pairs the frame the device is playing now with the time it played it.
  const outputAt = (when) => {
    const stamp = ctx.getOutputTimestamp();
    return stamp.performanceTime + (when - stamp.contextTime) * 1000;
  };
  const voices = audio.voices;
  const play = voices.play.bind(voices);
  voices.play = (buffer, priority, volume, pan, rate, offset = 0) => {
    const voice = play(buffer, priority, volume, pan, rate, offset);
    const name = names.get(buffer) ?? '?';
    const entry = { name, at: time(), priority, volume, pan, rate, offset, ok: voice !== null, busy: voices.active.size };
    if (voice) {
      const when = Math.max(ctx.currentTime, voice.source.__when ?? ctx.currentTime);
      entry.startsIn = when - ctx.currentTime;
      if (emitting?.name === 'showCue') {
        log.show.push({ id: emitting.id, sound: name, latencyMs: outputAt(when) - emitting.perf, scheduledMs: (when - ctx.currentTime) * 1000 });
      }
    }
    log.sounds.push(entry);
    return voice;
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
    this.__when = when;
    if (this.context === ctx && this.buffer && this.buffer.length > 1 && !names.has(this.buffer)) {
      if (audio.music.active?.source === this || this.loop) log.music.push({ track: audio.music.key, at: time() });
      else if (audio.announcer.active === this) {
        const id = [...audio.announcer.lastStarted].find(([, at]) => at === ctx.currentTime)?.[0];
        log.sounds.push({ name: id ?? 'ann?', at: time(), voice: true, ok: true });
      }
    }
    return start.call(this, when, ...rest);
  };
  const summary = (name, p) => {
    switch (name) {
      case 'hit': return { tier: p.tier, victimSlot: p.victimSlot, attackerSlot: p.attackerSlot, victimKind: p.victimKind, blocked: p.blocked };
      case 'ko': return { slot: p.slot, stocksLeft: p.stocksLeft, kind: p.kind };
      case 'ui': return { kind: p.kind, step: p.step };
      case 'showCue': return { id: p.id };
      case 'announce': return { id: p.id, follow: p.follow };
      case 'motion': return { kind: p.kind, isPlayer: p.isPlayer };
      case 'land': return { hard: p.hard, speed: Math.round(p.speed * 10) / 10, isPlayer: p.isPlayer };
      case 'bossSpawned': case 'bossDefeated': return { boss: p.name };
      case 'music': return { mood: p.mood, theme: p.theme };
      case 'waveCleared': return { wave: p.wave };
      default: return undefined;
    }
  };
  const quiet = new Set(['warningMarks', 'screenShake', 'bossHp']);
  let familyOf = null;
  try { ({ familyOf } = await import('/bigfight/src/audio/warningTells.ts')); } catch { familyOf = null; }
  const filling = new Map();
  let lastBossHp = 1;
  const emit = events.emit.bind(events);
  events.emit = (name, payload) => {
    const outer = emitting;
    emitting = { name, id: payload?.id, perf: performance.now() };
    if (!quiet.has(name)) log.events.push({ name, at: time(), ...(summary(name, payload) ?? {}) });
    if (name === 'bossHp' && Math.abs(payload.frac - lastBossHp) > 0.05) {
      lastBossHp = payload.frac;
      log.events.push({ name, at: time(), frac: Math.round(payload.frac * 100) / 100 });
    }
    if (name === 'warningMarks' && familyOf) {
      // When each warning family's mark fills (its hit comes): drawn full, or nearly full on one frame and
      // emptied or gone on the next (the hit came in the step between, as a volley's next shot starts over).
      const now = new Map();
      for (let i = 0; i < payload.count; i += 1) {
        const shape = payload.shapes[i];
        const family = familyOf(shape);
        if (family) now.set(family, Math.max(now.get(family) ?? 0, shape.progress));
      }
      for (const [family, p] of now) {
        const was = filling.get(family) ?? 0;
        if ((p >= 0.999 && was < 0.999) || (was >= 0.8 && was < 0.999 && p < was - 0.05)) log.landed.push({ family, at: time() });
        filling.set(family, p);
      }
      for (const [family, was] of [...filling]) {
        if (now.has(family)) continue;
        if (was >= 0.8 && was < 0.999) log.landed.push({ family, at: time() });
        filling.delete(family);
      }
    }
    try { return emit(name, payload); } finally { emitting = outer; }
  };
  let lifted = false;
  const frame = () => {
    log.voices.push(voices.active.size);
    if (audio.music.isLifted !== undefined && audio.music.isLifted !== lifted) {
      lifted = audio.music.isLifted;
      log.lifts.push({ on: lifted, at: time() });
    }
  };
  window.__mix = { log, frame, time };
}

const SCENES = {
  /** Level 4 played to its end: the wave, the bone king, his warnings, a lost stock, his angry half, the win and its results. */
  fight: async () => {
    const { game, GameplayScreen } = window.__bf;
    const { ResultsScreen } = await import('/bigfight/src/screens/ResultsScreen.ts');
    const { log, frame, time } = window.__mix;
    game.stop();
    const delay = (ms) => new Promise((done) => setTimeout(done, ms));
    const intent = { moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false, attackPressed: false, attackHeld: false,
      weaponPressed: false, weaponHeld: false, pausePressed: false, anyPressed: false };
    let ended = null;
    const players = [{ slot: 0, characterId: 'volt', weaponId: 'rustyPistol', sidekickId: null, teamId: 1, nickname: '' }];
    const match = { mode: 'campaign', levelId: 4, stocks: 3, crates: true, powerupIds: [], seed: 0xb16f, players };
    const screen = new GameplayScreen({
      characterId: 'volt', match, intentSources: [{ state: intent }],
      onLevelEnd: (result) => {
        ended = { won: result.won, at: time() };
        game.screens.replace(new ResultsScreen({ header: { won: result.won, characterId: 'volt', mode: 'campaign', levelId: 4 },
          payouts: [], onMarket: () => {}, onRetry: () => {}, onMap: () => {} }));
      },
    });
    game.events.emit('music', { mood: 'menu' });
    await delay(1500);
    game.screens.replace(screen);
    const t0 = performance.now();
    let lostStock = false;
    let angered = false;
    let bossSeen = -1;
    let after = 0;
    for (let f = 0; f < 60 * 140; f += 1) {
      // Once the fight hands over to its results, only the clock runs.
      const me = ended ? null : screen.players[0];
      const boss = me && screen.boss?.alive ? screen.boss : null;
      const target = me ? boss ?? screen.mobs.find((mob) => mob.alive) : null;
      if (boss && bossSeen < 0) bossSeen = f;
      if (target && me.alive) {
        const gap = target.body.pos.x - me.body.pos.x;
        intent.aimX = Math.sign(gap) || 1;
        intent.moveX = Math.abs(gap) > 1.5 ? Math.sign(gap) : f % 120 < 8 ? -Math.sign(gap) : 0;
        intent.jumpPressed = intent.jumpHeld = target.body.pos.y > me.body.pos.y + 1.5 && f % 30 === 0;
        intent.attackPressed = intent.attackHeld = f % 9 === 0;
        intent.weaponPressed = intent.weaponHeld = f % 41 === 0;
      }
      // The wave's skeletons get twelve seconds before they are knocked off.
      if (me && !boss && f === 60 * 14) for (const mob of screen.mobs) if (mob.alive) mob.body.pos.x = screen.stage.def.blast.right + 1;
      // The bot is not good enough to win alone: it is kept from being knocked out, except once, to lose a stock
      // down to its last; then the king's health is brought down so his angry half and the end come in time.
      if (me && !lostStock && bossSeen >= 0 && f === bossSeen + 60 * 12) {
        me.stocks = 2;
        me.body.pos.x = screen.stage.def.blast.right + 1;
        lostStock = true;
      } else if (me?.alive) me.damage = Math.min(me.damage, 40);
      if (boss && !angered && f >= bossSeen + 60 * 22 && boss.hpFrac > 0.45) {
        boss.damage = boss.defeatThreshold * 0.56;
        angered = true;
      }
      if (boss && f >= bossSeen + 60 * 40 && boss.hpFrac > 0.08) boss.damage = boss.defeatThreshold * 0.95;
      game.screens.update(1 / 60);
      frame();
      if (ended && ++after > 60 * 7) break;
      const ahead = ((f + 1) * 1000) / 60 - (performance.now() - t0);
      if (ahead > 2) await delay(ahead);
    }
    return { ended, bossSeen: bossSeen / 60, frames: log.voices.length, lostStock, angered };
  },

  /** An Endless run on the cavern to wave 5: crowds of slimes, their voices, footsteps, landings. */
  endless: async () => {
    const { game, GameplayScreen } = window.__bf;
    const plans = await import('/bigfight/src/match/modePlans.ts');
    const { log, frame, time } = window.__mix;
    game.stop();
    const delay = (ms) => new Promise((done) => setTimeout(done, ms));
    const intent = { moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false, attackPressed: false, attackHeld: false,
      weaponPressed: false, weaponHeld: false, pausePressed: false, anyPressed: false };
    const access = { unlockedFighterIds: ['volt'], ownedWeaponIds: ['practiceSword', 'rustyPistol'],
      unlockedStageIds: ['rooftop', 'graveyard', 'cavern'], highestLevelBeaten: 16, bossesBeaten: [] };
    const match = plans.planEndless({ characterId: 'volt', weaponId: 'practiceSword', seed: 4242, access, stageId: 'cavern' });
    const screen = new GameplayScreen({ characterId: 'volt', match, intentSources: [{ state: intent }], localSlot: 0,
      onLevelEnd: () => {}, onMatchEnd: () => {} });
    game.screens.replace(screen);
    const t0 = performance.now();
    const born = new Map();
    let wave5 = -1;
    for (let f = 0; f < 60 * 140; f += 1) {
      const me = screen.players[0];
      const alive = screen.mobs.filter((mob) => mob.alive);
      let target = null;
      for (const mob of alive) {
        if (!born.has(mob)) born.set(mob, f);
        if (!target || Math.abs(mob.body.pos.x - me.body.pos.x) < Math.abs(target.body.pos.x - me.body.pos.x)) target = mob;
        // A mob the bot has not beaten in eight seconds is knocked off, so the waves keep coming.
        if (f - born.get(mob) > 60 * 8) mob.body.pos.x = screen.stage.def.blast.left - 1;
      }
      if (target && me.alive) {
        const gap = target.body.pos.x - me.body.pos.x;
        intent.aimX = Math.sign(gap) || 1;
        intent.moveX = Math.abs(gap) > 1.2 ? Math.sign(gap) : 0;
        intent.jumpPressed = intent.jumpHeld = target.body.pos.y > me.body.pos.y + 1.5 && f % 30 === 0;
        intent.attackPressed = intent.attackHeld = f % 8 === 0;
      }
      if (me.alive) me.damage = Math.min(me.damage, 40);
      game.screens.update(1 / 60);
      frame();
      const wave = screen.waveSpawner?.currentWaveNumber ?? 0;
      if (wave >= 5 && wave5 < 0) wave5 = f;
      if (wave5 >= 0 && f > wave5 + 60 * 12) break;
      const ahead = ((f + 1) * 1000) / 60 - (performance.now() - t0);
      if (ahead > 2) await delay(ahead);
    }
    return { wave: screen.waveSpawner?.currentWaveNumber, wave5At: wave5 / 60, at: time(), frames: log.voices.length };
  },

  /** The title, the hub and its pages pressed through by real clicks, then a long real results screen. */
  menus: async () => {
    const { game, flow } = window.__bf;
    const { log, frame, time } = window.__mix;
    const delay = (ms) => new Promise((done) => setTimeout(done, ms));
    const sampler = setInterval(frame, 16);
    const press = async (selector, wait = 700) => {
      const button = typeof selector === 'string' ? document.querySelector(selector) : selector();
      if (!button) { log.events.push({ name: 'missing', at: time(), selector: String(selector) }); return; }
      button.click();
      await delay(wait);
    };
    const byText = (text) => () => [...document.querySelectorAll('#ui button')].find((b) => b.textContent.trim().toUpperCase().startsWith(text));
    // The top page's back button (Settings opens over the hub, whose own back goes to the title).
    const back = () => [...document.querySelectorAll('#ui .bf-back, #ui [data-back]')].pop();
    game.persist = () => {};
    game.save.lessonDone = true;
    game.save.settings.controlsSeen = true;
    flow.goTitle(game);
    await delay(2500);
    await press('#ui button, #ui .bf-title', 1800);
    if (!document.querySelector('[data-mode]')) flow.goModeSelect(game);
    await delay(1200);
    await press('[data-mode][aria-disabled="true"]', 900);
    await press('button[aria-label^="Settings"]', 1200);
    for (const toggle of [...document.querySelectorAll('.bf-switch')].slice(0, 2)) { toggle.click(); await delay(500); toggle.click(); await delay(500); }
    for (const step of [...document.querySelectorAll('.bf-step button, .bf-stepper button')].slice(0, 4)) { step.click(); await delay(220); }
    for (const seg of [...document.querySelectorAll('.bf-seg-option')].slice(0, 2)) { seg.click(); await delay(500); }
    await press(back, 1000);
    await press(byText('MARKET'), 1200);
    for (const tab of [...document.querySelectorAll('.bf-tab')].slice(0, 3)) { tab.click(); await delay(600); }
    await press('.bf-shop-tile', 700);
    await press(back, 1000);
    await press('button[aria-label^="Fighters"]', 1200);
    for (const tile of [...document.querySelectorAll('[data-tile-id]')].slice(0, 3)) { tile.click(); await delay(450); }
    await press('.bf-select-go', 1200);
    for (const tab of [...document.querySelectorAll('.bf-fighter-tabs button')]) { tab.click(); await delay(500); }
    await press(back, 1000);
    await press(back, 1000);
    // The story shelf full and its prize not yet taken, so the prize chest can be pressed.
    game.save.levelsBeaten = Math.max(16, game.save.levelsBeaten);
    game.save.medals = { ...game.save.medals, 1: { clear: true, ...(game.save.medals[1] ?? {}), noKo: true, fast: true } };
    game.save.claimed = game.save.claimed.filter((id) => !id.includes('story'));
    await press('button[aria-label^="Trophies "]', 1500);
    await press('button.bf-prize-press', 1500);
    await press(back, 1000);
    // A long real payout: a first clear with three stars, a record, mastery levels, trophies and unlocks.
    const { ResultsScreen } = await import('/bigfight/src/screens/ResultsScreen.ts');
    const { applyFight } = await import('/bigfight/src/progress/apply.ts');
    const { levelById } = await import('/bigfight/src/data/levels.ts');
    const { parFramesForLevel } = await import('/bigfight/src/progress/medals.ts');
    const { MASTERY_THRESHOLDS, masteryClaimId } = await import('/bigfight/src/progress/mastery.ts');
    const { freshSave } = await import('/bigfight/src/core/save.ts');
    const def = levelById(9);
    const save = freshSave();
    save.levelsBeaten = 8;
    save.lessonDone = true;
    save.mastery.kaze = MASTERY_THRESHOLDS[5] - 5;
    for (let n = 2; n <= 4; n += 1) save.claimed.push(masteryClaimId('kaze', n));
    const payouts = applyFight(save, { mode: 'campaign', characterId: 'kaze', won: true, levelId: 9, gold: def.goldReward,
      materials: { boneShard: 2 }, stats: { stocksLost: 0, frames: parFramesForLevel(def) - 600, mobKos: 12 } });
    game.save = save;
    game.persist = () => {};
    game.events.emit('music', { mood: 'victory' });
    await delay(1500);
    game.screens.replace(new ResultsScreen({ header: { won: true, characterId: 'kaze', mode: 'campaign', levelId: 9 }, payouts,
      onNext: () => {}, onRetry: () => {}, onMap: () => {}, onMarket: () => {} }));
    await delay(22_000);
    clearInterval(sampler);
    return { payouts: payouts.map((p) => p.kind), at: time() };
  },
};

/** Each boss for 40 s of its fight: when each tell ends against when its warning fills (the hit). */
async function tells() {
  const { game, GameplayScreen } = window.__bf;
  const { TELL_SECONDS } = await import('/bigfight/src/audio/moments.ts');
  const { log, time } = window.__mix;
  game.stop();
  const delay = (ms) => new Promise((done) => setTimeout(done, ms));
  const bouts = [];
  for (const levelId of [4, 8, 12, 16]) {
    const intent = { moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false, attackPressed: false, attackHeld: false,
      weaponPressed: false, weaponHeld: false, pausePressed: false, anyPressed: false };
    const match = { mode: 'campaign', levelId, stocks: 3, crates: false, powerupIds: [], seed: 0x5eed + levelId,
      players: [{ slot: 0, characterId: 'volt', weaponId: 'rustyPistol', sidekickId: null, teamId: 1, nickname: '' }] };
    const screen = new GameplayScreen({ characterId: 'volt', match, intentSources: [{ state: intent }], onLevelEnd: () => {} });
    game.screens.replace(screen);
    const from = time();
    const firstSound = log.sounds.length;
    const firstLanding = log.landed.length;
    const t0 = performance.now();
    for (let f = 0; f < 60 * 46; f += 1) {
      if (f === 200) screen.spawnBoss(game);
      for (const mob of screen.mobs) if (mob.alive && !screen.boss) mob.body.pos.x = screen.stage.def.blast.right + 1;
      const me = screen.players[0];
      // Before each boss, the player is knocked up into a tumble: the tumble's landing and the get-up after it.
      if (f === 60 && me.alive) {
        me.onHit({ damage: 0, kb: 12, angleRad: Math.PI / 2, hitstun: 0.3, launched: true });
        me.body.grounded = false;
        me.body.pos.y += 0.3;
        me.body.vel.y = 11;
      }
      const boss = screen.boss?.alive ? screen.boss : null;
      if (boss && me.alive) {
        const gap = boss.body.pos.x - me.body.pos.x;
        intent.aimX = Math.sign(gap) || 1;
        intent.moveX = Math.abs(gap) > 4 ? Math.sign(gap) : Math.abs(gap) < 2 ? -Math.sign(gap) : 0;
        intent.weaponPressed = intent.weaponHeld = f % 30 === 0;
        intent.jumpPressed = intent.jumpHeld = f % 70 === 0;
      }
      if (me.alive) me.damage = Math.min(me.damage, 40);
      if (boss) boss.damage = Math.min(boss.damage, boss.defeatThreshold * 0.6);
      game.screens.update(1 / 60);
      const ahead = ((f + 1) * 1000) / 60 - (performance.now() - t0);
      if (ahead > 2) await delay(ahead);
    }
    const started = log.sounds.slice(firstSound).filter((s) => s.name.startsWith('tell') && s.ok);
    const landed = log.landed.slice(firstLanding);
    const family = { tellBurst: 'burst', tellSwoop: 'swoop', tellVolley: 'volley', tellPunch: 'punch', tellSafe: 'safe' };
    const rows = started.map((s) => {
      const end = s.at + s.startsIn + (TELL_SECONDS - s.offset) / s.rate;
      const hit = landed.filter((l) => l.family === family[s.name]).map((l) => l.at - end).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      return { tell: s.name, at: Math.round((s.at - from) * 100) / 100, heardSeconds: Math.round(((TELL_SECONDS - s.offset) / s.rate) * 100) / 100,
        endToHitMs: hit === undefined ? null : Math.round(hit * 1000) };
    });
    const unmatched = landed.filter((l) => !started.some((s) => family[s.name] === l.family && Math.abs(s.at + s.startsIn + (TELL_SECONDS - s.offset) - l.at) < 0.25));
    const sounds = {};
    for (const sound of log.sounds.slice(firstSound)) if (sound.ok) sounds[sound.name] = (sounds[sound.name] ?? 0) + 1;
    bouts.push({ levelId, boss: screen.boss?.bossDef?.id, sounds, tells: rows,
      warningsFilled: landed.length, filledWithoutTell: unmatched.map((l) => `${l.family}@${Math.round((l.at - from) * 10) / 10}`) });
  }
  const all = bouts.flatMap((b) => b.tells).filter((r) => r.endToHitMs !== null).map((r) => r.endToHitMs).sort((a, b) => a - b);
  return {
    bouts,
    summary: {
      tells: all.length,
      endToHitMs: all.length ? { median: all[Math.floor(all.length / 2)], p10: all[Math.floor(all.length * 0.1)], p90: all[Math.floor(all.length * 0.9)], worst: Math.max(...all.map(Math.abs)) } : null,
      families: [...new Set(bouts.flatMap((b) => b.tells.map((r) => r.tell)))],
      perBoss: bouts.map((b) => ({ boss: b.boss, tells: b.tells.length, filled: b.warningsFilled, filledWithoutTell: b.filledWithoutTell.length })),
    },
  };
}

/**
 * Each boss fought up close with the sword until it is beaten: its arrival, its hurt cries on solid hits and its
 * beaten cry. Stepped at the game's own pace (voices drain in real time).
 */
async function bosses() {
  const { game, GameplayScreen } = window.__bf;
  const { log } = window.__mix;
  game.stop();
  const delay = (ms) => new Promise((done) => setTimeout(done, ms));
  const bouts = [];
  for (const levelId of [4, 8, 12, 16]) {
    const intent = { moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false, attackPressed: false, attackHeld: false,
      weaponPressed: false, weaponHeld: false, pausePressed: false, anyPressed: false };
    const match = { mode: 'campaign', levelId, stocks: 3, crates: false, powerupIds: [], seed: 0x5eed + levelId,
      players: [{ slot: 0, characterId: 'volt', weaponId: 'practiceSword', sidekickId: null, teamId: 1, nickname: '' }] };
    const screen = new GameplayScreen({ characterId: 'volt', match, intentSources: [{ state: intent }], onLevelEnd: () => {} });
    game.screens.replace(screen);
    const firstSound = log.sounds.length;
    const t0 = performance.now();
    let beatenAt = -1;
    for (let f = 0; f < 60 * 30; f += 1) {
      if (f === 30) screen.spawnBoss(game);
      for (const mob of screen.mobs) if (mob.alive && !screen.boss) mob.body.pos.x = screen.stage.def.blast.right + 1;
      const me = screen.players[0];
      const boss = screen.boss;
      if (me.alive) me.damage = 0;
      if (boss?.alive && me.alive && f > 120) {
        // Stand at the boss's side, facing it, and swing.
        const side = me.body.pos.x <= boss.body.pos.x ? -1 : 1;
        me.body.pos.x = boss.body.pos.x + side * (boss.body.halfW + 0.9);
        me.body.pos.y = boss.body.pos.y;
        me.body.vel.x = 0;
        intent.aimX = -side;
        intent.attackPressed = intent.attackHeld = f % 9 === 0;
        if (f === 60 * 14) boss.damage = Math.max(boss.damage, boss.defeatThreshold * 0.97);
      }
      if (boss && !boss.alive && beatenAt < 0) beatenAt = f / 60;
      game.screens.update(1 / 60);
      if (beatenAt >= 0 && f / 60 > beatenAt + 2) break;
      const ahead = ((f + 1) * 1000) / 60 - (performance.now() - t0);
      if (ahead > 2) await delay(ahead);
    }
    const sounds = {};
    for (const sound of log.sounds.slice(firstSound)) if (sound.ok) sounds[sound.name] = (sounds[sound.name] ?? 0) + 1;
    bouts.push({ levelId, boss: screen.boss?.bossDef?.id, beatenAt, sounds });
  }
  return { bouts };
}

/** Every button on every menu page pressed once, each on a fresh copy of its page. */
async function presses(page) {
  return page.evaluate(async () => {
    const { game, flow } = window.__bf;
    const delay = (ms) => new Promise((done) => setTimeout(done, ms));
    game.persist = () => {};
    const { freshSave } = await import('/bigfight/src/core/save.ts');
    const { WEAPONS } = await import('/bigfight/src/data/weapons.ts');
    const save = freshSave();
    save.lessonDone = true;
    save.settings.controlsSeen = true;
    save.levelsBeaten = 9;
    save.gold = 5000;
    save.materials = { boneShard: 9, slimeGoo: 9, ghostEssence: 9, feather: 9, energyCore: 9 };
    save.craftedWeapons = WEAPONS.slice(0, 6).map((w) => w.id);
    save.mastery = { volt: 700, kaze: 270 };
    const pages = {
      title: () => flow.goTitle(game),
      hub: () => flow.goModeSelect(game),
      map: () => flow.goLevelMap(game),
      fighters: () => flow.goCharacterSelect(game, 3),
      weapons: () => flow.goWeaponSelect(game, 3, 'volt'),
      market: () => [...document.querySelectorAll('#ui button')].find((b) => b.textContent.trim() === 'MARKET')?.click(),
      trophies: () => document.querySelector('button[aria-label^="Trophies "]')?.click(),
      fighterPage: () => { document.querySelector('button[aria-label^="Fighters"]')?.click(); document.querySelector('.bf-select-go')?.click(); },
      settings: () => document.querySelector('button[aria-label^="Settings"]')?.click(),
      controls: () => {
        document.querySelector('button[aria-label^="Settings"]')?.click();
        [...document.querySelectorAll('#ui button')].find((b) => b.textContent.trim() === 'HOW TO PLAY')?.click();
      },
    };
    const needsHub = new Set(['market', 'trophies', 'fighterPage', 'settings', 'controls']);
    // Pages that open over others: the buttons underneath are pressed on their own page, not again.
    const under = { settings: ['hub'], controls: ['hub', 'settings'] };
    const labelsOn = {};
    const emit = game.events.emit.bind(game.events);
    let during = null;
    game.events.emit = (name, payload) => {
      if (during && (name === 'ui' || name === 'announce')) during.push(name === 'ui' ? payload.kind : `announce:${payload.id}`);
      return emit(name, payload);
    };
    const result = [];
    const labelOf = (button) => (button.getAttribute('aria-label') || button.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    for (const [name, open] of Object.entries(pages)) {
      game.save = structuredClone(save);
      if (needsHub.has(name)) flow.goModeSelect(game);
      open();
      await delay(250);
      const count = document.querySelectorAll('#ui button').length;
      labelsOn[name] = new Set([...document.querySelectorAll('#ui button')].map(labelOf));
      const beneath = new Set((under[name] ?? []).flatMap((other) => [...(labelsOn[other] ?? [])]));
      for (let i = 0; i < count; i += 1) {
        game.save = structuredClone(save);
        if (needsHub.has(name)) flow.goModeSelect(game);
        open();
        await delay(120);
        const button = document.querySelectorAll('#ui button')[i];
        if (!button) continue;
        const label = labelOf(button);
        if (beneath.has(label)) continue;
        const disabled = button.disabled || button.getAttribute('aria-disabled') === 'true';
        during = [];
        button.click();
        await delay(60);
        result.push({ page: name, label, disabled, sounds: during });
        during = null;
      }
    }
    game.events.emit = emit;
    return { all: result, silent: result.filter((r) => r.sounds.length === 0).map((r) => `${r.page}: ${r.label}${r.disabled ? ' (disabled)' : ''}`) };
  });
}

/**
 * Four fighters and a crowd. First the busy voices, stepped at the game's own pace (the voices drain in real
 * time, so a fight stepped faster piles them up), with what fills them and what was turned away. Then the
 * frame's cost (update and draw) with the CPU slowed 4x on the phone quality: this lane's per-frame work on,
 * off, and a placebo arm, in ABBA quads of 60 frames.
 */
async function crowd(page, context) {
  const voices = await page.evaluate(async () => {
    const { game, GameplayScreen } = window.__bf;
    game.stop();
    game.persist = () => {};
    game.save.settings.quality = 'mobile';
    game.renderer.setQuality('mobile');
    const audio = game.audio;
    // The whole bank (the menu sounds land first).
    const bank = await (await import('/bigfight/src/audio/sfx.ts')).bakeEffects();
    while (audio.effects?.size !== bank.size) await new Promise((done) => setTimeout(done, 25));
    const names = new Map([...audio.effects].map(([name, buffer]) => [buffer, name]));
    const plans = await import('/bigfight/src/match/modePlans.ts');
    const empty = () => ({ moveX: 0, moveY: 0, aimX: 0, jumpPressed: false, jumpHeld: false, attackPressed: false, attackHeld: false,
      weaponPressed: false, weaponHeld: false, pausePressed: false, anyPressed: false });
    const access = { unlockedFighterIds: ['volt', 'kaze', 'blaze', 'frost'], ownedWeaponIds: ['practiceSword', 'rustyPistol'],
      unlockedStageIds: ['rooftop', 'graveyard', 'cavern'], highestLevelBeaten: 16, bossesBeaten: [] };
    const match = plans.planEndless({ characterId: 'volt', weaponId: 'practiceSword', seed: 99, access, stageId: 'graveyard' });
    match.players = ['volt', 'kaze', 'blaze', 'frost'].map((characterId, slot) => ({ ...match.players[0], slot, characterId, teamId: 1 }));
    const sources = match.players.map(() => ({ state: empty() }));
    const screen = new GameplayScreen({ characterId: 'volt', match, intentSources: sources, localSlot: 0, onLevelEnd: () => {}, onMatchEnd: () => {} });
    game.screens.replace(screen);
    const pool = audio.voices;
    const play = pool.play.bind(pool);
    const started = {};
    const refused = {};
    pool.play = (buffer, priority, ...rest) => {
      const voice = play(buffer, priority, ...rest);
      const name = names.get(buffer) ?? '?';
      if (voice) started[name] = (started[name] ?? 0) + 1;
      else refused[name] = (refused[name] ?? 0) + 1;
      return voice;
    };
    let f = 0;
    const drive = () => sources.forEach(({ state }, slot) => {
      state.moveX = ((Math.floor(f / 47) + slot) % 3) - 1;
      state.jumpPressed = state.jumpHeld = (f + slot * 11) % 61 === 1;
      state.attackPressed = state.attackHeld = (f + slot * 3) % 13 === 1;
      state.weaponPressed = state.weaponHeld = (f + slot * 3) % 89 === 1;
    });
    const busy = [];
    const filling = {};
    const t0 = performance.now();
    const seconds = 50;
    for (; f < 60 * seconds; f += 1) {
      drive();
      for (const player of screen.players) if (player.alive) player.damage = Math.min(player.damage, 30);
      game.screens.update(1 / 60);
      if (f >= 60 * 10) {
        busy.push(pool.active.size);
        for (const voice of pool.active) {
          const name = names.get(voice.source.buffer) ?? '?';
          filling[name] = (filling[name] ?? 0) + 1;
        }
      }
      const ahead = ((f + 1) * 1000) / 60 - (performance.now() - t0);
      if (ahead > 2) await new Promise((done) => setTimeout(done, ahead));
    }
    pool.play = play;
    window.__crowd = { screen, sources, drive: () => { drive(); f += 1; } };
    const sorted = [...busy].sort((a, b) => a - b);
    const top = (record, n) => Object.entries(record).sort((a, b) => b[1] - a[1]).slice(0, n);
    return {
      fighters: screen.players.length, crowdAlive: screen.mobs.filter((mob) => mob.alive).length,
      paceSeconds: (performance.now() - t0) / 1000, gameSeconds: seconds,
      frames: busy.length, max: sorted.at(-1), p95: sorted[Math.floor(sorted.length * 0.95)], median: sorted[Math.floor(sorted.length / 2)],
      framesAtCap: busy.filter((n) => n >= 12).length,
      filledBy: top(Object.fromEntries(Object.entries(filling).map(([k, v]) => [k, Math.round((v / busy.length) * 100) / 100])), 14),
      started: top(started, 40), refused: top(refused, 20),
    };
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const cost = await page.evaluate(async () => {
    const { game } = window.__bf;
    const { screen, drive } = window.__crowd;
    const hasNew = typeof screen.motionCues === 'object' && screen.motionCues !== null;
    // Arms: 'on' is the game as it is; 'off' takes away this lane's per-frame work (footsteps, turns and get-ups
    // read from motion, warning tells, enemy voices); 'placebo' flips a switch that nothing reads.
    const update = hasNew ? screen.motionCues.update.bind(screen.motionCues) : null;
    const emit = game.events.emit.bind(game.events);
    let arm = 'on';
    let placebo = false;
    game.events.emit = (name, payload) => {
      if (arm === 'off' && (name === 'motion' || name === 'warningMarks')) return;
      if (arm === 'off' && name === 'hit' && payload.victimKind) return emit(name, { ...payload, victimKind: undefined });
      return emit(name, payload);
    };
    const setArm = (next) => {
      arm = next;
      placebo = next === 'placebo';
      if (hasNew) screen.motionCues.update = next === 'off' ? () => {} : update;
    };
    const step = () => {
      drive();
      for (const player of screen.players) if (player.alive) player.damage = Math.min(player.damage, 30);
      const started = performance.now();
      game.screens.update(1 / 60);
      game.screens.render(1);
      game.renderer.render(1 / 60);
      return performance.now() - started;
    };
    for (let i = 0; i < 120; i += 1) step();
    const blocks = [];
    for (let round = 0; round < 16; round += 1) {
      for (const pair of [['on', 'off'], ['on', 'placebo']]) {
        const quad = [];
        for (const which of [pair[0], pair[1], pair[1], pair[0]]) {
          setArm(which);
          const block = [];
          for (let i = 0; i < 60; i += 1) block.push(step());
          block.sort((a, b) => a - b);
          quad.push(block[30]);
          await new Promise((done) => setTimeout(done, 0));
        }
        blocks.push({ arm: pair[1], base: (quad[0] + quad[3]) / 2, test: (quad[1] + quad[2]) / 2 });
      }
    }
    setArm('on');
    game.events.emit = emit;
    if (placebo) throw new Error('the placebo switch was left on');
    const median = (list) => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
    const iqr = (list) => { const s = [...list].sort((a, b) => a - b); return [s[Math.floor(s.length / 4)], s[Math.floor((3 * s.length) / 4)]]; };
    // Each contrast is the base's cost less the arm's, inside one quad: the cost of the work the arm took away.
    const contrast = (which) => blocks.filter((b) => b.arm === which).map((b) => b.base - b.test);
    const off = contrast('off');
    const still = contrast('placebo');
    const gl = game.renderer.renderer?.getContext?.();
    return {
      hasNew, tier: game.renderer.tier, renderer: gl ? gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : 'none',
      frameMs: median(blocks.map((b) => b.base)),
      newWorkMs: { median: median(off), iqr: iqr(off), n: off.length },
      placeboMs: { median: median(still), iqr: iqr(still), n: still.length },
    };
  });
  return { summary: { voices, cost } };
}

/** A cold load: when the baked sounds and the voice lines are ready, against the first press on the hub and the first hit. */
/**
 * A returning player's cold load (no cache, CPU slowed 6x, a small phone screen): the title pressed on the first
 * frame it is painted, then the hub's Settings button on the first frame the hub is painted. For each press: when
 * its sound was asked for, whether the effect was baked and the sound could start, and when the bake, the sound
 * and the voice lines were ready (milliseconds from navigation).
 */
async function coldLoad(page) {
  const watch = () => page.evaluate(() => {
    const at = () => Math.round(performance.now());
    window.__cold = { marks: {}, asked: [] };
    const cold = window.__cold;
    const wait = (test, mark) => new Promise((done) => {
      const look = () => {
        if (test()) { cold.marks[mark] ??= at(); done(); } else requestAnimationFrame(look);
      };
      look();
    });
    const audio = window.__bf.game.audio;
    const sound = audio.sound.bind(audio);
    audio.sound = (id, ...rest) => {
      cold.asked.push({ id, at: at(), baked: !!audio.effects?.get(id), running: audio.ctx?.state === 'running', canPlay: audio.canPlay() });
      return sound(id, ...rest);
    };
    void wait(() => audio.effects?.has('confirm'), 'menuEffectsBaked');
    void wait(() => audio.effects?.has('hit3-2'), 'effectsBaked');
    void wait(() => audio.ctx?.state === 'running', 'contextRunning');
    void (async () => {
      await wait(() => audio.announcer?.cache?.size > 0, 'voiceLinesAsked');
      await Promise.allSettled([...audio.announcer.cache.values()]);
      cold.marks.voiceLinesDecoded = at();
    })();
    return wait(() => document.querySelector('.bf-title-play'), 'titleBuilt');
  });
  await watch();
  // The first painted frame of the title: two animation frames after it is built.
  const painted = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(Math.round(performance.now()))))));
  const titlePainted = await painted();
  const play = await page.locator('.bf-title-play').boundingBox();
  await page.mouse.click(play.x + play.width / 2, play.y + play.height / 2);
  const titlePressed = await page.evaluate(() => Math.round(performance.now()));
  await page.waitForFunction(() => document.querySelector('button[aria-label^="Settings"]'), null, { timeout: 60_000 });
  const hubPainted = await painted();
  await page.locator('button[aria-label^="Settings"]').click();
  const hubPressed = await page.evaluate(() => Math.round(performance.now()));
  await page.waitForFunction(() => window.__cold.marks.voiceLinesDecoded, null, { timeout: 60_000 });
  const cold = await page.evaluate(() => window.__cold);
  const first = (id, after) => cold.asked.find((ask) => ask.id === id && ask.at >= after) ?? null;
  return {
    marks: { ...cold.marks, titlePainted, titlePressed, hubPainted, hubPressed },
    titlePress: first('confirm', titlePainted),
    hubPress: first('confirm', hubPainted),
    asked: cold.asked,
    // The first hit of the first fight comes at the earliest after the countdown (2.8 s from the fight's start).
    countdownSeconds: 168 / 60,
  };
}

const gpu = process.platform === 'darwin' ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] : [];
const browser = await chromium.launch({ args: ['--mute-audio', `--remote-debugging-port=${cdpPort}`, '--autoplay-policy=no-user-gesture-required', ...gpu] });
const errors = [];
let tap = null;
let tapDone = Promise.resolve();
try {
  const context = await browser.newContext({ viewport: phone });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  const url = `${base}?trailer`;

  if (scene === 'cold') {
    // A returning player: the lesson done, saved, then the page loaded again with nothing cached.
    await page.goto(url);
    await page.waitForFunction(() => window.__bf?.game, null, { timeout: 120_000 });
    await page.evaluate(() => {
      const { game } = window.__bf;
      game.save.lessonDone = true;
      game.save.settings.controlsSeen = true;
      game.persist();
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.reload();
    await page.waitForFunction(() => window.__bf?.game, null, { timeout: 120_000 });
    const result = await coldLoad(page);
    await writeFile(resolve(out, 'cold.json'), JSON.stringify({ result, errors }, null, 1));
    console.log(JSON.stringify({ marks: result.marks, titlePress: result.titlePress, hubPress: result.hubPress }, null, 1));
  } else if (scene === 'tells') {
    await page.goto(url);
    await page.waitForFunction(() => window.__bf?.game, null, { timeout: 30_000 });
    await page.mouse.click(5, 5);
    await page.evaluate(instrument);
    const result = await page.evaluate(tells);
    await writeFile(resolve(out, 'tells.json'), JSON.stringify({ result, errors }, null, 1));
    console.log(JSON.stringify(result.summary, null, 1));
  } else if (scene === 'bosses') {
    await page.goto(url);
    await page.waitForFunction(() => window.__bf?.game, null, { timeout: 30_000 });
    await page.mouse.click(5, 5);
    await page.evaluate(instrument);
    const result = await page.evaluate(bosses);
    await writeFile(resolve(out, 'bosses.json'), JSON.stringify({ result, errors }, null, 1));
    console.log(JSON.stringify(result.bouts.map((b) => ({ boss: b.boss, beatenAt: b.beatenAt,
      cries: Object.fromEntries(Object.entries(b.sounds).filter(([name]) => /Hurt|Beaten|arrive|bossIn|bossOut/.test(name))) })), null, 1));
  } else if (scene === 'presses' || scene === 'crowd') {
    await page.goto(url);
    await page.waitForFunction(() => window.__bf?.game, null, { timeout: 30_000 });
    await page.mouse.click(5, 5);
    const result = scene === 'presses' ? await presses(page) : await crowd(page, context);
    await writeFile(resolve(out, `${scene}.json`), JSON.stringify({ result, errors }, null, 1));
    console.log(JSON.stringify(scene === 'presses' ? result.silent : result.summary, null, 1));
  } else {
    tap = spawn(process.execPath, [resolve(tapPath), String(cdpPort), String(SECONDS[scene]), resolve(out, `${scene}.webm`), url], {
      env: { ...process.env, CTX: 'window.bigfight?.audio.ctx' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let ready;
    const tapping = new Promise((done) => { ready = done; });
    tap.stdout.on('data', (data) => { process.stdout.write(data); if (String(data).includes('tapping, context')) ready(); });
    tapDone = new Promise((done, fail) => tap.once('exit', (code) => (code === 0 ? done() : fail(new Error(`tap exited ${code}`)))));
    void tapDone.catch(() => {});
    await page.waitForFunction(() => window.__bf?.game && window.__silent, null, { polling: 50, timeout: 30_000 });
    await page.mouse.click(5, 5);
    await tapping;
    await page.evaluate(instrument);
    const result = await page.evaluate(SCENES[scene]);
    await tapDone;
    const log = await page.evaluate(() => window.__mix.log);
    await writeFile(resolve(out, `${scene}.json`), JSON.stringify({ result, log, errors }, null, 1));
    console.log(JSON.stringify(result, null, 1));
  }
  console.log(`page errors: ${errors.length}${errors.length ? ` ${[...new Set(errors)].join(' | ')}` : ''}`);
} finally {
  tap?.kill();
  await browser.close();
}
