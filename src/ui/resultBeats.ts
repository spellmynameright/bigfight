import { characterById } from '../data/characters';
import { WILD_FIGHTS as WILD_TABLE } from '../data/modes';
import { levelById } from '../data/levels';
import { powerupById } from '../data/powerups';
import { skinById, titleById } from '../data/skins';
import { stageById } from '../data/stages';
import { TROPHIES, TROPHY_ROWS } from '../data/trophies';
import type { MaterialId, StageTheme } from '../data/types';
import { MODE_UNLOCKS, WILD_FIGHTS } from '../progress/modes';
import type { GameModeId, Payout, RecordName, StarKind } from '../progress/types';
import { HUB_MODES } from './hubModes';
import { HUB_SCENES, type HubSceneId } from './hubScenes';

/**
 * What a fight paid, as the beats the results screen plays one after
 * another. Pure data: the screen draws each beat. Every payout kind maps
 * to a beat here, and the switch is exhaustive, so a new kind of payout
 * does not compile until it has a beat.
 */

/** The menu sound a beat plays as it lands. */
export type BeatSound = 'reward' | 'medal' | 'trophy' | 'levelUp' | 'unlock';

export type Beat =
  | { type: 'loot'; gold: number; materials: Partial<Record<MaterialId, number>> }
  | { type: 'xp'; characterId: string; amount: number; total: number }
  | {
      type: 'mastery';
      characterId: string;
      /** The level the fighter ends on; every level gained in the fight is one beat. */
      level: number;
      /** Gold and materials of every level gained, added up. */
      gold: number;
      materials: Partial<Record<MaterialId, number>>;
      /** Every prize, in words, in the order the levels gave them. */
      prizes: string[];
      /** Each level gained, lowest first, with what it gave. */
      steps: MasteryStep[];
      /**
       * The fighter points that reached these levels, when the fight paid
       * them: the card fills the bar with them first, then turns into the
       * level up. One card, so the bar and the new level never disagree.
       */
      xp?: { amount: number; total: number };
    }
  | { type: 'stars'; levelId: number; kinds: StarKind[]; firstClear: boolean }
  | { type: 'record'; name: RecordName; text: string; value: string }
  | { type: 'trophy'; title: string; text: string; iconName: string; gold: number }
  | { type: 'unlock'; title: string; text: string; picture: UnlockPicture };

export type UnlockPicture =
  | { kind: 'fighter'; id: string }
  | { kind: 'stage'; theme: StageTheme }
  /** A new look, worn by the fighter who fought. */
  | { kind: 'look'; skinId: string }
  /** A way to play, as the picture on its hub card. */
  | { kind: 'mode'; id: HubSceneId }
  | { kind: 'icon'; name: string };

/** One fighter level gained, and what it gave. */
export interface MasteryStep {
  level: number;
  gold: number;
  materials: Partial<Record<MaterialId, number>>;
  prizes: string[];
  /** A new look this level opened. */
  skinId?: string;
}

/** The order beats play in: loot, experience, level up, stars, records, trophies, unlocks. */
const BEAT_ORDER: Record<Beat['type'], number> = {
  loot: 0,
  xp: 1,
  mastery: 2,
  stars: 3,
  record: 4,
  trophy: 5,
  unlock: 6,
};

export function beatSound(beat: Beat): BeatSound | null {
  switch (beat.type) {
    case 'loot':
      return 'reward';
    case 'xp':
      return null;
    case 'mastery':
      // With fighter points the level up sounds when the bar is full, not as the card lands.
      return beat.xp ? null : 'levelUp';
    case 'stars':
      // Each star plays its own medal sound as it lands.
      return null;
    case 'record':
      return 'reward';
    case 'trophy':
      return 'trophy';
    case 'unlock':
      return 'unlock';
  }
}

const RECORD_WORDS: Record<RecordName, string> = {
  time: 'Fastest time on this level',
  road: 'Best Rumble Road score',
  endless: 'Best wave reached',
  launch: 'Longest launch',
  bossRush: 'Most bosses beaten in a row',
  bossRushTime: 'Fastest Boss Rush',
};

function clock(frames: number): string {
  const seconds = Math.max(0, Math.round(frames / 60));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function recordValue(name: RecordName, value: number): string {
  switch (name) {
    case 'time':
    case 'bossRushTime':
      return clock(value);
    case 'road':
      return (value / 10).toFixed(1);
    case 'launch':
      return `${(value / 10).toFixed(1)} m`;
    case 'endless':
      return `Wave ${value}`;
    case 'bossRush':
      return `${value} ${value === 1 ? 'boss' : 'bosses'}`;
  }
}

export interface BeatCall {
  id: 'ann_perfect' | 'ann_new-record';
  follow?: 'ann_new-record';
  /** Whether "New record!" has now been called for this screen. */
  recordCalled: boolean;
}

/**
 * What the announcer says as a beat lands: "Perfect!" for stars won with no
 * fall (with "New record!" right after it when a record beat is still to
 * come), and "New record!" once. The launch record is called as the bag lands
 * in the fight, so the results never call it again.
 */
export function beatCall(beat: Beat, later: readonly Beat[], recordCalled: boolean): BeatCall | null {
  const called = (each: Beat): boolean => each.type === 'record' && each.name !== 'launch';
  if (beat.type === 'stars' && beat.kinds.includes('noKo')) {
    const record = !recordCalled && later.some(called);
    return record ? { id: 'ann_perfect', follow: 'ann_new-record', recordCalled: true } : { id: 'ann_perfect', recordCalled };
  }
  if (called(beat) && !recordCalled) return { id: 'ann_new-record', recordCalled: true };
  return null;
}

export function wildFightName(id: string): string {
  return WILD_TABLE.find((fight) => fight.id === id)?.name ?? 'a wild fight';
}

function addMaterials(into: Partial<Record<MaterialId, number>>, from: Partial<Record<MaterialId, number>> | undefined): void {
  for (const [id, count] of Object.entries(from ?? {}) as [MaterialId, number][]) {
    if (count > 0) into[id] = (into[id] ?? 0) + count;
  }
}

/**
 * One payout as its beat. Gold and materials come back as loot beats that
 * `payoutBeats` folds together; a clear comes back as a stars beat with no
 * new stars, which the stars payout of the same level fills in.
 */
export function payoutBeat(payout: Payout): Beat {
  switch (payout.kind) {
    case 'gold':
      return { type: 'loot', gold: payout.amount, materials: {} };
    case 'materials':
      return { type: 'loot', gold: 0, materials: { ...payout.materials } };
    case 'clear':
      return { type: 'stars', levelId: payout.levelId, kinds: [], firstClear: true };
    case 'stars':
      return { type: 'stars', levelId: payout.levelId, kinds: [...payout.kinds], firstClear: false };
    case 'wild':
      return {
        type: 'trophy',
        title: 'WILD FIGHT WON!',
        text: `You beat ${wildFightName(payout.wildId)}!`,
        iconName: 'flag',
        gold: 0,
      };
    case 'record':
      return { type: 'record', name: payout.name, text: RECORD_WORDS[payout.name], value: recordValue(payout.name, payout.value) };
    case 'xp':
      return { type: 'xp', characterId: payout.characterId, amount: payout.amount, total: payout.total };
    case 'mastery': {
      const prizes: string[] = [];
      if (payout.skinId) prizes.push(`New colour: ${skinById(payout.skinId)?.name ?? 'a new look'}`);
      if (payout.titleId) prizes.push(`New name badge: ${titleById(payout.titleId)?.name ?? 'a new badge'}`);
      if (payout.nameplate) prizes.push('A gold nameplate');
      const step: MasteryStep = { level: payout.level, gold: payout.gold ?? 0, materials: { ...(payout.materials ?? {}) }, prizes };
      if (payout.skinId) step.skinId = payout.skinId;
      return {
        type: 'mastery',
        characterId: payout.characterId,
        level: payout.level,
        gold: step.gold,
        materials: { ...step.materials },
        prizes: [...prizes],
        steps: [step],
      };
    }
    case 'trophy': {
      const tile = TROPHIES.find((trophy) => trophy.id === payout.id);
      return { type: 'trophy', title: 'NEW TROPHY!', text: tile?.name ?? 'A new trophy', iconName: 'trophy', gold: 0 };
    }
    case 'row': {
      const row = TROPHY_ROWS.find((entry) => entry.id === payout.rowId);
      return {
        type: 'trophy',
        title: 'TROPHY ROW FULL!',
        text: `You filled the ${row?.titleName ?? 'trophy'} row!`,
        iconName: 'crown',
        gold: 0,
      };
    }
    case 'rowReward':
      return {
        type: 'trophy',
        title: 'ROW PRIZE!',
        text: `New name badge: ${titleById(payout.titleId)?.name ?? 'a new badge'}`,
        iconName: 'crown',
        gold: payout.gold,
      };
    case 'board':
      return {
        type: 'unlock',
        title: 'THE WHOLE BOARD!',
        text: `New colour for every fighter: ${skinById(payout.skinId)?.name ?? 'a new look'}`,
        picture: { kind: 'look', skinId: payout.skinId },
      };
  }
}

/** What a level's first clear opens: a fighter, a power-up, a stage, ways to play. */
export function clearUnlockBeats(levelId: number, hasRoute: (mode: GameModeId) => boolean): Beat[] {
  const beats: Beat[] = [];
  const unlocks = levelById(levelId).unlocks;
  if (unlocks?.characterId) {
    beats.push({
      type: 'unlock',
      title: 'NEW FIGHTER!',
      text: `${characterById(unlocks.characterId).name.toUpperCase()} joins your team!`,
      picture: { kind: 'fighter', id: unlocks.characterId },
    });
  }
  if (unlocks?.powerupId) {
    beats.push({
      type: 'unlock',
      title: 'NEW POWER-UP!',
      text: `${powerupById(unlocks.powerupId).name} can drop in fights now!`,
      picture: { kind: 'icon', name: 'bolt' },
    });
  }
  if (unlocks?.stageId) {
    const stage = stageById(unlocks.stageId);
    beats.push({ type: 'unlock', title: 'NEW STAGE!', text: `${stage.name} is open!`, picture: { kind: 'stage', theme: stage.theme } });
  }
  for (const mode of MODE_UNLOCKS) {
    if (mode.opensAfterLevel !== levelId || !hasRoute(mode.id)) continue;
    const card = HUB_MODES.find((entry) => entry.id === mode.id);
    if (!card) continue;
    const scene = HUB_SCENES.find((id) => id === mode.id);
    beats.push({ type: 'unlock', title: 'NEW WAY TO PLAY!', text: `${card.name} is open!`, picture: scene ? { kind: 'mode', id: scene } : { kind: 'icon', name: 'map' } });
  }
  const wild = WILD_FIGHTS.filter((fight) => fight.opensAfterLevel === levelId);
  if (wild.length > 0 && levelId > 0 && hasRoute('wild')) {
    beats.push({
      type: 'unlock',
      title: wild.length === 1 ? 'NEW WILD FIGHT!' : 'NEW WILD FIGHTS!',
      text: `${wild.map((fight) => wildFightName(fight.id)).join(' and ')} ${wild.length === 1 ? 'is' : 'are'} open!`,
      picture: { kind: 'mode', id: 'wild' },
    });
  }
  return beats;
}

/**
 * Every beat a fight's payouts play, in order. Gold and materials become
 * one loot beat; a level's clear and its stars become one stars beat; every
 * fighter level gained becomes one level beat, which also carries the
 * fighter points that reached it; a first clear adds what it opens at the end.
 */
export function payoutBeats(payouts: readonly Payout[], hasRoute: (mode: GameModeId) => boolean): Beat[] {
  const beats: Beat[] = [];
  let loot: Extract<Beat, { type: 'loot' }> | null = null;
  const stars = new Map<number, Extract<Beat, { type: 'stars' }>>();
  const levels = new Map<string, Extract<Beat, { type: 'mastery' }>>();
  for (const payout of payouts) {
    const beat = payoutBeat(payout);
    if (beat.type === 'mastery') {
      const held = levels.get(beat.characterId);
      if (held) {
        held.steps.push(...beat.steps);
        held.steps.sort((a, b) => a.level - b.level);
        held.level = Math.max(held.level, beat.level);
        held.gold += beat.gold;
        addMaterials(held.materials, beat.materials);
        held.prizes = held.steps.flatMap((step) => step.prizes);
        continue;
      }
      levels.set(beat.characterId, beat);
    }
    if (beat.type === 'loot') {
      if (!loot) {
        loot = { type: 'loot', gold: 0, materials: {} };
        beats.push(loot);
      }
      loot.gold += beat.gold;
      addMaterials(loot.materials, beat.materials);
      continue;
    }
    if (beat.type === 'stars') {
      const held = stars.get(beat.levelId);
      if (held) {
        held.firstClear ||= beat.firstClear;
        for (const kind of beat.kinds) if (!held.kinds.includes(kind)) held.kinds.push(kind);
        continue;
      }
      stars.set(beat.levelId, beat);
    }
    beats.push(beat);
  }
  // Fighter points that reached a new level are that level beat's first part.
  for (const level of levels.values()) {
    const at = beats.findIndex((beat) => beat.type === 'xp' && beat.characterId === level.characterId);
    if (at < 0) continue;
    const xp = beats[at] as Extract<Beat, { type: 'xp' }>;
    level.xp = { amount: xp.amount, total: xp.total };
    beats.splice(at, 1);
  }
  for (const star of stars.values()) {
    if (star.firstClear) beats.push(...clearUnlockBeats(star.levelId, hasRoute));
  }
  // Stable sort keeps the payouts' own order inside each kind of beat.
  return beats
    .map((beat, index) => ({ beat, index }))
    .sort((a, b) => BEAT_ORDER[a.beat.type] - BEAT_ORDER[b.beat.type] || a.index - b.index)
    .map((entry) => entry.beat);
}

/** Seconds a beat holds before the next one lands. */
export function beatSeconds(beat: Beat): number {
  switch (beat.type) {
    case 'loot':
      return 1.5;
    case 'xp':
      return 1.3;
    case 'mastery':
      // The bar fills first (when points reached the level), then each extra level flips the number once more.
      return (beat.xp ? XP_FILL : 0) + 1.8 + (beat.steps.length - 1) * LEVEL_FLIP;
    case 'stars':
      return 0.7 + Math.max(1, beat.kinds.length) * STAR_GAP;
    case 'record':
      return 1.4;
    case 'trophy':
      return 1.2;
    case 'unlock':
      return 1.5;
  }
}

/** Seconds between stars landing: each plays its own medal sound. */
export const STAR_GAP = 0.45;

/** Seconds each extra level gained in one fight shows before the number flips on. */
export const LEVEL_FLIP = 0.55;

/** Seconds the fighter points take to fill the bar before a level up card turns into the level up. */
export const XP_FILL = 0.9;
