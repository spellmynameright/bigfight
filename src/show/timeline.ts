/**
 * When each showmanship moment of a fight is on screen and how it moves, as
 * plain functions of the fight frame or of the seconds since its cause. The
 * director feeds them what the fight holds each frame, so a stepped capture,
 * a test and a rolled-back online fight all see the same picture for the same
 * state. Nothing here reads a clock or keeps state.
 */
import { MATCH_COUNTDOWN_FRAMES } from '../config';
import type { AnnouncerId } from '../audio/announcer';

export const FRAME = 1 / 60;

/** A word or plate's look this frame. `opacity` 0 means it is not shown. */
export interface Look {
  opacity: number;
  scale: number;
  /** Extra lift in multiples of the word's own height (negative is up). */
  lift: number;
}

export function look(out: Look, opacity: number, scale = 1, lift = 0): Look {
  out.opacity = opacity;
  out.scale = scale;
  out.lift = lift;
  return out;
}

export const clamp01 = (value: number): number => (value <= 0 ? 0 : value >= 1 ? 1 : value);
export const smooth = (value: number): number => {
  const x = clamp01(value);
  return x * x * (3 - 2 * x);
};
/** Ease out with a little overshoot: a punch that lands and settles. */
export const easeOutBack = (value: number): number => {
  const x = clamp01(value) - 1;
  return 1 + 2.4 * x * x * x + 1.4 * x * x;
};
const easeOut = (value: number): number => 1 - (1 - clamp01(value)) ** 3;

/** A value that rises over [a, b], holds, and falls over [c, d]. */
export function window01(t: number, a: number, b: number, c: number, d: number): number {
  if (t <= a || t >= d) return 0;
  if (t < b) return smooth((t - a) / (b - a));
  if (t <= c) return 1;
  return 1 - smooth((t - c) / (d - c));
}

// ---------------------------------------------------------------------------
// The opening (inside the countdown)
// ---------------------------------------------------------------------------

export interface CountMark {
  at: number;
  text: string;
  voice: AnnouncerId;
}

/** The countdown's words and voice lines, on the frames they have always played. */
export const COUNT_MARKS: readonly CountMark[] = [
  { at: 6, text: '3', voice: 'ann_3' },
  { at: 60, text: '2', voice: 'ann_2' },
  { at: 114, text: '1', voice: 'ann_1' },
  { at: MATCH_COUNTDOWN_FRAMES, text: 'GO!', voice: 'ann_go' },
];

/** GO! stays this many frames after the fight starts. */
export const GO_FRAMES = 54;
/** The first frame with no countdown word on screen. */
export const COUNT_END = MATCH_COUNTDOWN_FRAMES + GO_FRAMES;

/** Index of the countdown word shown at `frame`, or -1. */
export function countIndex(frame: number): number {
  for (let i = COUNT_MARKS.length - 1; i >= 0; i -= 1) {
    const mark = COUNT_MARKS[i]!;
    if (frame < mark.at) continue;
    const next = COUNT_MARKS[i + 1];
    const end = next ? next.at : mark.at + GO_FRAMES;
    return frame < end ? i : -1;
  }
  return -1;
}

/**
 * The countdown word at `frame`: each number punches in and is punched out
 * just before the next lands; GO! lands harder and is the biggest of all.
 */
export function countLook(out: Look, frame: number, reduced: boolean): Look {
  const i = countIndex(frame);
  if (i < 0) return look(out, 0);
  const mark = COUNT_MARKS[i]!;
  const go = i === COUNT_MARKS.length - 1;
  const age = frame - mark.at;
  const span = go ? GO_FRAMES : COUNT_MARKS[i + 1]!.at - mark.at;
  const outFrames = go ? 14 : 9;
  const outT = clamp01((age - (span - outFrames)) / outFrames);
  if (reduced) return look(out, clamp01(age / 6) * (1 - outT));
  const inFrames = go ? 9 : 7;
  const landing = 1 + (go ? 1.3 : 0.9) * (1 - easeOutBack(age / inFrames));
  const leaving = go ? 1 + 0.35 * easeOut(outT) : 1 - 0.45 * easeOut(outT);
  return look(out, clamp01(age / 3) * (1 - outT), landing * leaving);
}

/** The opening splash that names the fight: in, held over the wide shot, gone well before "1". */
export const SPLASH_IN = 2;
export const SPLASH_OUT = 84;
export const SPLASH_GONE = 102;

/** How much of the opening's wide stage shot is in the camera (1 = all of it). */
export function wideShotWeight(frame: number): number {
  if (frame <= 22) return 1;
  return 1 - smooth((frame - 22) / 78);
}

/** Seconds into the countdown's ready pose for one fighter (staggered by slot), or -1 before it. */
export function readyPoseTime(frame: number, slot: number): number {
  const start = 30 + slot * 9;
  return frame < start ? -1 : (frame - start) * FRAME;
}

// ---------------------------------------------------------------------------
// Boss entrance
// ---------------------------------------------------------------------------

/** The boss's name plate: in, read, out. */
export const BOSS_PLATE_SECONDS = 2.8;

export function bossPlateLook(out: Look, age: number, reduced: boolean): Look {
  const shown = window01(age, 0, 0.22, BOSS_PLATE_SECONDS - 0.35, BOSS_PLATE_SECONDS);
  if (reduced || shown === 0) return look(out, shown);
  return look(out, shown, 1, 0);
}

/** The camera's one look at an arriving boss, back before its first attack can land. */
export function bossLookWeight(age: number): number {
  return window01(age, 0, 0.3, 0.62, 1);
}

// ---------------------------------------------------------------------------
// Waves and pickups
// ---------------------------------------------------------------------------

export const WAVE_SECONDS = 1.45;

/** A wave word: big for a beat, then up and out of the way. */
export function waveLook(out: Look, age: number, reduced: boolean): Look {
  if (age < 0 || age >= WAVE_SECONDS) return look(out, 0);
  const shown = window01(age, 0, 0.12, 0.95, WAVE_SECONDS);
  if (reduced) return look(out, shown);
  const landing = 1 + 0.6 * (1 - easeOutBack(age / 0.18));
  const away = smooth((age - 0.95) / (WAVE_SECONDS - 0.95));
  return look(out, shown, landing * (1 - 0.45 * away), -1.4 * away);
}

export const PICKUP_SECONDS = 2.2;
/** Seconds the pickup's name spends in the middle before it flies to the fighter. */
export const PICKUP_CENTRE = 0.32;
export const PICKUP_FLIGHT = 0.36;

/**
 * Share of the way from the middle of the screen to the fighter's tag. With
 * reduced motion the name is read big in the middle, then shows by the
 * fighter when the flight would have landed, with nothing in between.
 */
export function pickupTravel(age: number, reduced: boolean): number {
  if (reduced) return age < PICKUP_CENTRE + PICKUP_FLIGHT ? 0 : 1;
  return smooth((age - PICKUP_CENTRE) / PICKUP_FLIGHT);
}

export function pickupLook(out: Look, age: number, reduced: boolean): Look {
  if (age < 0 || age >= PICKUP_SECONDS) return look(out, 0);
  if (reduced) {
    // Fades out in the middle, then fades in by the fighter: never seen changing size.
    const land = PICKUP_CENTRE + PICKUP_FLIGHT;
    const middle = window01(age, 0, 0.08, land - 0.15, land - 0.05);
    const tag = window01(age, land, land + 0.1, PICKUP_SECONDS - 0.3, PICKUP_SECONDS);
    return look(out, Math.max(middle, tag));
  }
  const shown = window01(age, 0, 0.08, PICKUP_SECONDS - 0.3, PICKUP_SECONDS);
  const landing = 1 + 0.5 * (1 - easeOutBack(age / 0.14));
  return look(out, shown, landing);
}

/** The first tired enemy of a fight gets its word for this long, once. */
export const TIRED_SECONDS = 3;
export const TIRED_TEXT = 'TIRED!';
export const TIRED_SUB = 'EASY TO LAUNCH';

/** The tired word: pops in over the enemy, holds, fades. With reduced motion it only fades. */
export function tiredLook(out: Look, age: number, reduced: boolean): Look {
  if (age < 0 || age >= TIRED_SECONDS) return look(out, 0);
  const shown = window01(age, 0, 0.12, TIRED_SECONDS - 0.4, TIRED_SECONDS);
  if (reduced) return look(out, shown);
  return look(out, shown, 1 + 0.3 * (1 - easeOutBack(Math.min(1, age / 0.2))));
}

// ---------------------------------------------------------------------------
// The YOU tag over the player's own fighter
// ---------------------------------------------------------------------------

export const YOU_TEXT = 'YOU';
/** How long the tag stays once the opening's pictures are gone. */
export const YOU_START_SECONDS = 2.6;
/** How long it stays after the player drops back in. */
export const YOU_BACK_SECONDS = 2;
/**
 * A fighter drawn shorter than this (CSS pixels) is small, and the tag stays
 * over it for as long as it is: a four-way fight zoomed out on a phone draws
 * fighters about 40 to 60 pixels tall.
 */
export const YOU_SMALL_PX = 72;
/** The tag fades in over this much more height as the fighter shrinks toward small. */
const YOU_SMALL_BAND = 12;

/**
 * How much the YOU tag shows: at the start (from when the opening's pictures
 * are gone), after dropping back in, and whenever the fighter is small on
 * screen. Ages below zero have not happened.
 */
export function youTagOpacity(sinceStart: number, sinceBack: number, heightPx: number): number {
  const start = window01(sinceStart, 0, 0.15, YOU_START_SECONDS - 0.4, YOU_START_SECONDS);
  const back = window01(sinceBack, 0, 0.1, YOU_BACK_SECONDS - 0.3, YOU_BACK_SECONDS);
  const small = Math.min(1, Math.max(0, (YOU_SMALL_PX + YOU_SMALL_BAND - heightPx) / YOU_SMALL_BAND));
  return Math.max(start, back, small);
}

// ---------------------------------------------------------------------------
// The last KO and the winner's moment (inside the 2.2 s end beat)
// ---------------------------------------------------------------------------

/**
 * The end beat starts on the last hit. Its word ("GAME!") slams in on that frame and is gone before
 * the winner's line lands; the camera is already on its way to the winner (or to the boss that fell)
 * by `END_TRAVEL_AT` and there, eased, by `END_ARRIVE_AT`: no dead second, no cut, no slow motion.
 */
export const END_TRAVEL_AT = 0.1;
export const END_ARRIVE_AT = 0.8;
export const WORD_OUT = 0.56;
export const WORD_GONE = 0.74;
export const WINNER_AT = END_ARRIVE_AT;
export const PLATE_AT = END_ARRIVE_AT;

export function endWordLook(out: Look, age: number, reduced: boolean): Look {
  if (age < 0 || age >= WORD_GONE) return look(out, 0);
  // Already on screen on the frame of the hit itself.
  const shown = window01(age, -FRAME, reduced ? 0.12 : 0.05, WORD_OUT, WORD_GONE);
  if (reduced) return look(out, shown);
  const slam = 1 + 1.5 * (1 - easeOutBack(age / 0.16));
  const away = smooth((age - WORD_OUT) / (WORD_GONE - WORD_OUT));
  return look(out, shown, slam * (1 - 0.25 * away), -0.6 * away);
}

/** The winner's line, or a beaten boss's, from `at` seconds into the beat. */
export function winnerPlateLook(out: Look, age: number, reduced: boolean, at = PLATE_AT): Look {
  if (age < at - 1e-6) return look(out, 0);
  // On screen from its first frame, so its cue and its first sight are the same frame.
  const shown = smooth((age - at + FRAME) / 0.14);
  if (reduced) return look(out, shown);
  return look(out, shown, 1 + 0.4 * (1 - easeOutBack((age - at) / 0.2)));
}

/** The winner's picture card: slides in from the left just after the line lands. `lift` is the slide (-1 to 0). */
export function winnerPanelLook(out: Look, age: number, reduced: boolean): Look {
  return panelLook(out, age - (PLATE_AT + 0.05), reduced);
}

/** The player's card after a lost fight, just after the kind words. */
export function lossPanelLook(out: Look, age: number, reduced: boolean): Look {
  return panelLook(out, age < 0 ? -1 : age - LOSS_WORDS_AT - 0.22, reduced);
}

function panelLook(out: Look, t: number, reduced: boolean): Look {
  if (t < 0) return look(out, 0);
  const shown = smooth(t / 0.12);
  if (reduced) return look(out, shown);
  return look(out, shown, 1, -(1 - easeOutBack(t / 0.3)));
}

/**
 * How far the camera has gone to the end beat's subject (the winner, the boss that fell, or the
 * player after a lost fight): on its way by `END_TRAVEL_AT`, there by `END_ARRIVE_AT`, eased. With
 * reduced motion it does not travel: the picture changes once, when it would have arrived.
 */
export function endShotWeight(age: number, reduced = false): number {
  if (age < 0) return 0;
  if (reduced) return age >= END_ARRIVE_AT ? 1 : 0;
  return smooth((age - END_TRAVEL_AT) / (END_ARRIVE_AT - END_TRAVEL_AT));
}

/**
 * When a beaten body's fall lands, by the way it falls (`Defeat` in rigs/motionLayer.ts): the knock
 * of each defeat as drawn there. A boss's name and beaten line arrive on it, not before.
 */
export const DEFEAT_LANDS: Readonly<Record<string, number>> = {
  sit: 0.55, crumble: 1.0, topple: 1.5, fade: 1.25, flop: 0.85, splat: 0.25, collapse: 0.6,
};

/** A lost fight's kind words: after the player's own fall has landed and the camera is on them. */
export const LOSS_WORDS_AT = 0.9;

export const BURST_SECONDS = 0.95;

/** A lost fight's kind words fade in at `LOSS_WORDS_AT` and stay. */
export function lossLook(out: Look, age: number, reduced: boolean): Look {
  const t = age - LOSS_WORDS_AT;
  if (age < 0 || t < 0) return look(out, 0);
  // On screen from its first frame, so its cue and its first sight are the same frame.
  const shown = smooth((t + FRAME) / 0.25);
  if (reduced) return look(out, shown);
  return look(out, shown, 1 + 0.3 * (1 - easeOutBack(t / 0.3)));
}

// ---------------------------------------------------------------------------
// A stock is lost
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Out while others still fight
// ---------------------------------------------------------------------------

/**
 * The line for a player who is out while the fight goes on: who is still
 * fighting (by name, or how many), and how to keep watching or leave.
 */
export function outNoticeText(stillFighting: readonly string[]): { text: string; sub: string } {
  // Two of the same name read as a count, never "VOLT AND VOLT".
  const same = new Set(stillFighting).size < stillFighting.length;
  const who = stillFighting.length === 1
    ? `${stillFighting[0]} IS`
    : stillFighting.length === 2 && !same
      ? `${stillFighting[0]} AND ${stillFighting[1]} ARE`
      : `${stillFighting.length} FIGHTERS ARE`;
  return { text: "YOU'RE OUT!", sub: `${who} STILL FIGHTING. WATCH, OR PAUSE TO LEAVE.` };
}

/** "2 LIVES LEFT" by the lives display while a fighter waits to come back and while they drop back in. */
export function livesLeftText(stocks: number): string {
  return stocks === 1 ? 'LAST LIFE!' : `${stocks} LIVES LEFT`;
}
