import { el } from './dom';

/**
 * A results show, one beat at a time. Each beat lands alone and large in the
 * spotlight beside the fighter, holds, then shrinks into a small chip at the
 * end of one row (an icon or picture and a number, never a sentence) before
 * the next beat lands. Two beats never share the spotlight: the next one
 * lands only after the last has gone into its chip.
 *
 * One press finishes the beat on show and lands the next at once; a second
 * press lands everything that is left. Nothing is lost either way: the
 * screen's pay is already in the save before the show begins.
 *
 * With calm motion nothing moves: beats still come one at a time, but cut in
 * and out, and chips appear in place.
 */

export interface ShowBeat {
  /** Names the beat's card and chip (`bf-show-card-<kind>`, `bf-show-chip-<kind>`). */
  kind: string;
  /** Seconds the beat holds in the spotlight before it shrinks away. */
  seconds: number;
  /** What the chip says to a screen reader, in words. */
  label: string;
  /** Draws the large card; returns how it plays from 0 (just landed) to 1 (whole). */
  big: (card: HTMLElement) => (t: number) => void;
  /** Fills the small chip the beat leaves behind. */
  chip: (chip: HTMLElement) => void;
  /** Once, as the beat lands: its sound, the fighter's move. */
  land?: () => void;
  /** Each frame while it is in the spotlight, with the seconds since it landed. */
  tick?: (age: number) => void;
  /**
   * Once, when the beat is whole: `skipped` when a press ended it early or it
   * never landed at all (a press that skips to the end).
   */
  done?: (skipped: boolean) => void;
}

export interface BeatShowOptions {
  calm: boolean;
  /** Seconds the screen's own headline holds before the first beat. */
  intro: number;
  /** Multiplies every beat's hold: a loss moves on sooner. */
  pace?: number;
  /** The first beat is about to land: the headline makes room. */
  onFirst?: () => void;
  /** Every beat is in its chip. `skipped` lists the beats a press landed without playing. */
  onFinish: (skipped: readonly ShowBeat[], pressed: boolean) => void;
}

/** Ms a card takes to shrink into its chip. */
export const SHRINK_MS = 240;
/** Ms between one card leaving the spotlight and the next landing. */
export const HAND_MS = 60;
/** The smallest chip text on a phone and on a big screen, in CSS px. */
const CHIP_FLOOR = { phone: 11, desk: 14 };

interface Playing {
  beat: ShowBeat;
  card: HTMLElement;
  draw: (t: number) => void;
  age: number;
  whole: boolean;
}

export class BeatShow {
  private readonly beats: ShowBeat[];
  private next = 0;
  private playing: Playing | null = null;
  /** Seconds until the next beat may land. */
  private wait: number;
  private started = false;
  private presses = 0;
  private finished = false;
  private readonly leaving = new Set<Animation>();
  private readonly pace: number;

  constructor(
    private readonly spot: HTMLElement,
    private readonly row: HTMLElement,
    beats: readonly ShowBeat[],
    private readonly opts: BeatShowOptions,
  ) {
    this.beats = [...beats];
    this.wait = opts.intro;
    this.pace = opts.pace ?? 1;
    row.setAttribute('aria-live', 'polite');
  }

  get done(): boolean {
    return this.finished;
  }

  /** The beat in the spotlight now, if any. */
  get current(): ShowBeat | null {
    return this.playing?.beat ?? null;
  }

  update(dt: number): void {
    if (this.finished) return;
    const playing = this.playing;
    if (playing) {
      playing.age += dt;
      const hold = Math.max(0.2, playing.beat.seconds * this.pace);
      const t = this.opts.calm ? 1 : Math.min(1, playing.age / Math.max(0.2, hold - 0.3));
      playing.draw(t);
      playing.beat.tick?.(playing.age);
      if (t >= 1 && !playing.whole) {
        playing.whole = true;
        playing.beat.done?.(false);
      }
      if (playing.age >= hold) this.retire(false);
      return;
    }
    if (this.leaving.size > 0) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.landNext();
  }

  /** A press: the first finishes the beat on show, the second lands the rest. */
  press(): void {
    if (this.finished) return;
    this.presses += 1;
    if (this.presses >= 2) {
      this.skipAll();
      return;
    }
    if (this.playing) this.retire(true);
    else this.wait = 0;
    // The beat after it lands at once, without waiting for the shrink.
    for (const flight of [...this.leaving]) flight.finish();
    if (!this.finished && !this.playing) this.landNext();
  }

  /** Every beat left goes straight into its chip; the screen plays one sound for them. */
  skipAll(): void {
    if (this.finished) return;
    this.presses = Math.max(this.presses, 2);
    if (this.playing) this.retire(true);
    for (const flight of [...this.leaving]) flight.finish();
    const skipped: ShowBeat[] = [];
    if (!this.started) {
      this.started = true;
      this.opts.onFirst?.();
    }
    while (this.next < this.beats.length) {
      const beat = this.beats[this.next]!;
      this.next += 1;
      beat.done?.(true);
      this.addChip(beat, false);
      skipped.push(beat);
    }
    this.end(skipped, true);
  }

  /** Fits the chip row on one line again (after the window changes size). */
  fit(): void {
    const row = this.row;
    if (!row.isConnected) return;
    const phone = window.innerWidth < 1000;
    const floor = phone ? CHIP_FLOOR.phone : CHIP_FLOOR.desk;
    row.style.removeProperty('--chip-fs');
    // The row's own font size is the full chip size (--chip-fs-max, resolved).
    const natural = Math.round(parseFloat(getComputedStyle(row).fontSize)) || 24;
    let size = natural;
    row.style.setProperty('--chip-fs', `${size}px`);
    while (size > floor && row.scrollWidth > row.clientWidth + 1) {
      size = Math.max(floor, size - 1);
      row.style.setProperty('--chip-fs', `${size}px`);
    }
  }

  dispose(): void {
    for (const flight of [...this.leaving]) flight.cancel();
    this.leaving.clear();
    this.finished = true;
  }

  private landNext(): void {
    if (this.next >= this.beats.length) {
      this.end([], this.presses > 0);
      return;
    }
    if (!this.started) {
      this.started = true;
      this.opts.onFirst?.();
    }
    const beat = this.beats[this.next]!;
    this.next += 1;
    const card = el('div', `bf-show-card bf-show-big bf-show-card-${beat.kind}`, this.spot);
    card.dataset.beat = beat.kind;
    const draw = beat.big(card);
    this.playing = { beat, card, draw, age: 0, whole: false };
    draw(this.opts.calm ? 1 : 0);
    if (!this.opts.calm) {
      card.animate([
        { opacity: 0, transform: 'scale(0.55) rotate(-4deg)' },
        { opacity: 1, transform: 'scale(1.06) rotate(1deg)', offset: 0.6 },
        { opacity: 1, transform: 'none' },
      ], { duration: 340, easing: 'cubic-bezier(0.3, 1.4, 0.5, 1)' });
    }
    beat.land?.();
  }

  /** The beat on show shrinks into its chip; the next lands once it is gone. */
  private retire(pressed: boolean): void {
    const playing = this.playing;
    if (!playing) return;
    this.playing = null;
    playing.draw(1);
    if (!playing.whole) {
      playing.whole = true;
      playing.beat.done?.(pressed);
    }
    const { card, beat } = playing;
    card.classList.remove('bf-show-big');
    card.classList.add('bf-show-leaving');
    const chip = this.addChip(beat, !this.opts.calm && !pressed);
    this.wait = HAND_MS / 1000;
    if (this.opts.calm || pressed) {
      card.remove();
      chip.classList.remove('bf-show-chip-waiting');
      if (this.next >= this.beats.length) this.end([], pressed || this.presses > 0);
      return;
    }
    const from = card.getBoundingClientRect();
    const to = chip.getBoundingClientRect();
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const scale = Math.max(0.05, Math.min(to.width / Math.max(1, from.width), to.height / Math.max(1, from.height)));
    const flight = card.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.2 },
    ], { duration: SHRINK_MS, easing: 'cubic-bezier(0.55, 0, 0.7, 1)', fill: 'forwards' });
    this.leaving.add(flight);
    const settle = () => {
      this.leaving.delete(flight);
      card.remove();
      chip.classList.remove('bf-show-chip-waiting');
      if (!this.finished && this.next >= this.beats.length && !this.playing) this.end([], this.presses > 0);
    };
    flight.onfinish = settle;
    flight.oncancel = settle;
  }

  private addChip(beat: ShowBeat, waiting: boolean): HTMLElement {
    const chip = el('li', `bf-show-chip bf-show-chip-${beat.kind}${waiting ? ' bf-show-chip-waiting' : ''}`, this.row);
    chip.setAttribute('aria-label', beat.label);
    beat.chip(chip);
    this.fit();
    return chip;
  }

  private end(skipped: readonly ShowBeat[], pressed: boolean): void {
    if (this.finished) return;
    this.finished = true;
    // The row says the show is over (the end is the fighter, the purse, this row and the buttons).
    this.row.dataset.done = '';
    this.opts.onFinish(skipped, pressed);
  }
}
