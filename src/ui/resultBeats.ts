import { characterById } from '../data/characters';
import { WILD_FIGHTS as WILD_TABLE } from '../data/modes';
import { levelById, WORLD_ONE_END } from '../data/levels';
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
  | { type: 'unlock'; title: string; text: string; picture: UnlockPicture; short?: string };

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
  if (levelId === WORLD_ONE_END) {
    beats.push({ type: 'unlock', title: 'WORLD 2 OPEN!', text: 'Starfall Isles', picture: { kind: 'icon', name: 'star' } });
  }
  if (unlocks?.characterId) {
    beats.push({
      type: 'unlock',
      title: 'NEW FIGHTER!', short: characterById(unlocks.characterId).name,
      text: `${characterById(unlocks.characterId).name.toUpperCase()} joins your team!`,
      picture: { kind: 'fighter', id: unlocks.characterId },
    });
  }
  if (unlocks?.powerupId) {
    beats.push({
      type: 'unlock',
      title: 'NEW POWER-UP!', short: powerupById(unlocks.powerupId).name,
      text: `${powerupById(unlocks.powerupId).name} can drop in fights now!`,
      picture: { kind: 'icon', name: 'bolt' },
    });
  }
  if (unlocks?.stageId) {
    const stage = stageById(unlocks.stageId);
    const text = levelId > WORLD_ONE_END ? `Play ${stage.name} in other modes!` : `${stage.name} is open!`;
    beats.push({ type: 'unlock', title: 'NEW STAGE!', short: levelId > WORLD_ONE_END ? undefined : stage.name, text, picture: { kind: 'stage', theme: stage.theme } });
  }
  for (const mode of MODE_UNLOCKS) {
    if (mode.opensAfterLevel !== levelId || !hasRoute(mode.id)) continue;
    const card = HUB_MODES.find((entry) => entry.id === mode.id);
    if (!card) continue;
    const scene = HUB_SCENES.find((id) => id === mode.id);
    beats.push({ type: 'unlock', title: 'NEW WAY TO PLAY!', short: card.name, text: `${card.name} is open!`, picture: scene ? { kind: 'mode', id: scene } : { kind: 'icon', name: 'map' } });
  }
  const wild = WILD_FIGHTS.filter((fight) => fight.opensAfterLevel === levelId);
  if (wild.length > 0 && levelId > 0 && hasRoute('wild')) {
    beats.push({
      type: 'unlock',
      title: wild.length === 1 ? 'NEW WILD FIGHT!' : 'NEW WILD FIGHTS!',
      short: wild.map(fight => wildFightName(fight.id)).join(' + '),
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

/**
 * The beats as the show plays them: every trophy is one beat (cups landing on
 * one shelf), and more than two unlocks of one kind are one beat; everything
 * else plays alone. The order stays the beats' own.
 */
export function showSteps(beats: readonly Beat[]): Beat[][] {
  const steps: Beat[][] = [];
  const unlockKinds = new Map<string, number>();
  for (const beat of beats) if (beat.type === 'unlock') unlockKinds.set(beat.picture.kind, (unlockKinds.get(beat.picture.kind) ?? 0) + 1);
  let trophies: Beat[] | null = null;
  const grouped = new Map<string, Beat[]>();
  for (const beat of beats) {
    if (beat.type === 'trophy') {
      if (!trophies) {
        trophies = [];
        steps.push(trophies);
      }
      trophies.push(beat);
      continue;
    }
    if (beat.type === 'unlock' && (unlockKinds.get(beat.picture.kind) ?? 0) > 2) {
      let group = grouped.get(beat.picture.kind);
      if (!group) {
        group = [];
        grouped.set(beat.picture.kind, group);
        steps.push(group);
      }
      group.push(beat);
      continue;
    }
    steps.push([beat]);
  }
  return steps;
}

/** How the show is paced, in seconds. */
export const SHOW_TIME = {
  /** The band in the fighter's colour crossing the screen. */
  wipe: 0.3,
  /** When the first beat arrives, after the title has landed. */
  first: 0.55,
  /** From one beat leaving to the next arriving: the last beat is mostly on its way. */
  gap: 0.15,
  /** A beat travelling into its chip (14 frames). */
  leave: 14 / 60,
  /** A chip popping in where its beat landed. */
  pop: 0.2,
  /** Between new stars slamming in. */
  star: 0.18,
  /** The longest gap between cups landing on the shelf (8 frames). */
  cup: 8 / 60,
  /** The fighter points filling the bar before the first level up. */
  fill: 0.5,
  /** The longest each further level takes to fill and burst. */
  level: 0.35,
  /** The longest the show may run. */
  most: 12,
} as const;

/** The longest each kind of beat may hold, by the design. */
export const STEP_MOST: Record<Beat['type'], number> = {
  loot: 1.6,
  xp: 2.2,
  mastery: 2.2,
  stars: 1.0,
  record: 0.8,
  trophy: 1.5,
  unlock: 2.0,
};

/** Seconds a step of the show holds, from arriving to leaving for its chip. */
export function stepSeconds(step: readonly Beat[]): number {
  const beat = step[0]!;
  switch (beat.type) {
    case 'loot':
      return 1.0;
    case 'xp':
      return 1.0;
    case 'mastery': {
      const fill = beat.xp ? SHOW_TIME.fill : 0;
      return Math.min(STEP_MOST.mastery, fill + 0.3 + levelPace(beat.steps.length) * beat.steps.length + 0.15);
    }
    case 'stars':
      return Math.min(STEP_MOST.stars, 0.2 + Math.max(1, beat.kinds.length) * SHOW_TIME.star + 0.15);
    case 'record':
      return 0.7;
    case 'trophy':
      return Math.min(STEP_MOST.trophy, 0.3 + cupPace(step.length) * step.length + 0.35);
    case 'unlock':
      return step.length > 1 ? 1.6 : 1.4;
  }
}

/** Seconds each level gained takes in one continuous level beat: shorter when there are many. */
export function levelPace(levels: number): number {
  return Math.min(SHOW_TIME.level, (STEP_MOST.mastery - SHOW_TIME.fill - 0.6) / Math.max(1, levels));
}

/** Seconds between cups landing on the shelf: closer when there are many, never under 4 frames. */
export function cupPace(cups: number): number {
  return Math.max(4 / 60, Math.min(SHOW_TIME.cup, (STEP_MOST.trophy - 0.65) / Math.max(1, cups)));
}

/**
 * Seconds from the fight's last frame to the last chip settling, played
 * through without a press. `pace` shortens every hold (a loss moves on
 * sooner); `stays` is a last step that stays in place instead of leaving.
 */
export function showSeconds(steps: readonly (readonly Beat[])[], pace = 1, stays = 0): number {
  if (steps.length === 0) return SHOW_TIME.first + stays;
  const holds = steps.reduce((sum, step) => sum + stepSeconds(step) * pace, 0);
  return SHOW_TIME.first + holds + (steps.length - 1) * SHOW_TIME.gap + SHOW_TIME.leave + 4 / 60 + SHOW_TIME.pop + (stays > 0 ? SHOW_TIME.gap + stays : 0);
}
