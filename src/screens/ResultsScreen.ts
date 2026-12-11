import { events } from '../core/events';
import { characterById } from '../data/characters';
import { levelById } from '../data/levels';
import { stageById } from '../data/stages';
import type { MaterialId, StageTheme } from '../data/types';
import type { FightOutcome } from '../match/outcome';
import type { Game } from '../Game';
import { masteryProgress } from '../progress/mastery';
import { parSecondsForLevel } from '../progress/medals';
import type { GameModeId, Payout, StarKind } from '../progress/types';
import { BeatShow, type ShowBeat } from '../ui/beatShow';
import { characterCssColor } from '../ui/cardColors';
import { el } from '../ui/dom';
import { HUB_MODES } from '../ui/hubModes';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from '../ui/icons';
import { calmMotion, counter, formatClock, formatCount, menuButton, menuRoot } from '../ui/menuKit';
import { MenuStage, type StageFighterOptions } from '../ui/menuStage';
import { modeRoute } from '../ui/modeRoutes';
import { countUp, MOTION } from '../ui/motion';
import { characterPortrait, photoNow, warmPhoto } from '../ui/portraits';
import { beatCall, beatSeconds, beatSound, LEVEL_FLIP, payoutBeats, STAR_GAP, XP_FILL, type Beat, type BeatSound } from '../ui/resultBeats';
import { resultHeadline, type Headline, type ResultSummary } from '../ui/resultHeadline';
import { loseTip } from '../ui/resultsLayout';
import { unlockPicture, unlockThumb, warmUnlock } from '../ui/unlockBeat';
import { HELD_PRESS } from '../input/menuKeys';
import type { Screen } from './Screen';

/** Who fought, in what, and how it went. Nothing else about the mode. */
export interface ResultsHeader {
  won: boolean;
  characterId: string;
  mode: GameModeId;
  levelId?: number;
  /** A mode's own score lines (Big Launch's throw, Quick Battle's wins in a row). */
  summary?: ResultSummary;
}

export interface ResultsOptions {
  header: ResultsHeader;
  /** What the fight paid, as `applyFight` returned it. */
  payouts: readonly Payout[];
  /** What a score mode's run reached: waves, bosses, road score. */
  outcome?: Pick<FightOutcome, 'wave' | 'bossesBeaten' | 'skillX10'>;
  onNext?: () => void;
  onRetry?: () => void;
  /** Back to the map (campaign) or the hub (every other mode). */
  onMap: () => void;
  onMarket?: () => void;
}

/** The win or loss moment holds this long before the first beat lands. */
const INTRO_SECONDS = 1.1;

const STAR_ORDER: readonly StarKind[] = ['clear', 'noKo', 'fast'];

/** Louder sounds win when a press lands several beats at once. */
const SOUND_RANK: Record<BeatSound, number> = { reward: 0, medal: 1, trophy: 2, unlock: 3, levelUp: 4 };

/** A loss is kind and quick: its beats play at this share of a win's length. */
const LOSS_PACE = 0.65;

/** Coins that fly from a beat's gold to the purse, and how long each flies. */
const COINS = 6;
const COIN_FLIGHT_MS = 560;

/** The gold a beat paid, which flies up into the purse once the beat has counted it. */
function goldOf(beat: Beat): number {
  if (beat.type === 'loot' || beat.type === 'mastery' || beat.type === 'trophy') return beat.gold;
  return 0;
}

/**
 * After a fight. The fight's last moment carries on: the fighter stands
 * large on their plinth in the win pose (or the good-sport bow), with the
 * headline big beside them. Then what the fight paid comes one beat at a
 * time, each alone and large beside the fighter: the loot counting up, the
 * fighter's points filling the bar and turning into every level gained (one
 * card whose number flips up), new stars landing, a new best, trophies, and
 * what opened, shown as the thing itself. Each beat then shrinks into a chip
 * in one row along the bottom, and its gold flies as coins into the purse.
 * At the end the headline is big again over the row of chips.
 *
 * The buttons are there from the first beat and go at once. A press
 * anywhere else finishes the beat on show, a second lands the rest. The pay
 * is in the save before the first beat, so leaving early never loses anything.
 * Losing keeps everything, says so, and gives one tip for next time.
 */
export class ResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private head: HTMLElement | null = null;
  private actions: HTMLElement | null = null;
  private skipHint: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private show: BeatShow | null = null;
  private game: Game | null = null;
  private beats: Beat[] = [];
  /** When a pointer press skipped: the click it ends in must not press a button drawn under it. */
  private skippedAt = -Infinity;
  private calm = false;
  /** The perfect call carries the record call after it, so the two never talk over each other. */
  private recordCalled = false;
  private top: Headline | null = null;
  /** The purse's number and the gold it shows now (it starts at what the save held before this fight). */
  private purse: HTMLElement | null = null;
  private purseShown = 0;
  private purseFinal = 0;
  private readonly flights: Animation[] = [];
  /** Which payout beat each beat of the show stands for. */
  private readonly beatOf = new Map<ShowBeat, Beat>();
  private fighterOpts: StageFighterOptions = {};
  private fighterId = '';
  /** The look the fighter wears on the stage now, when a level beat dressed them in a new one. */
  private wearing: string | undefined;

  constructor(private readonly options: ResultsOptions) {}

  enter(game: Game): void {
    this.game = game;
    game.input.setGameplayControlsActive(false);
    this.calm = calmMotion(game);
    const { header } = this.options;
    const fighter = characterById(header.characterId);
    this.fighterId = fighter.id;
    const top = resultHeadline({
      won: header.won,
      mode: header.mode,
      characterId: header.characterId,
      levelId: header.levelId,
      levelName: header.levelId !== undefined ? levelById(header.levelId).name : undefined,
      modeName: HUB_MODES.find((mode) => mode.id === header.mode)?.name,
      summary: header.summary,
      outcome: this.options.outcome,
      records: game.save.records,
      payouts: this.options.payouts,
    });
    this.top = top;
    const root = menuRoot(game, `bf-results-screen bf-show-screen bf-show-headline ${top.celebrate ? 'bf-results-won' : 'bf-results-lost'}`, this.theme());
    this.root = root;
    root.style.setProperty('--hero', characterCssColor(fighter));

    const stageWrap = el('div', 'bf-show', root);
    const fighterBox = el('section', 'bf-show-fighter', stageWrap);
    fighterBox.setAttribute('aria-hidden', 'true');
    el('div', 'bf-show-burst', fighterBox);
    const stageHost = el('div', 'bf-results-stage', fighterBox);
    this.stage = new MenuStage(stageHost, { calm: this.calm, span: 1.6, fitStand: true, drawsPast: true });
    this.wearing = game.save.skins[fighter.id];
    this.fighterOpts = { pose: top.celebrate ? 'win' : 'goodSport', skin: this.wearing, ring: true, turn: -0.2 };
    this.stage.fighter(fighter.id, this.fighterOpts);
    if (top.celebrate) this.stage.play('victory', 0, INTRO_SECONDS + 0.8);

    this.beats = payoutBeats(this.options.payouts, (mode) => Boolean(modeRoute(mode)));
    // The fight's pay is already in the save: the purse starts where it stood before.
    this.purseFinal = game.save.gold;
    this.purseShown = this.calm ? this.purseFinal : Math.max(0, this.purseFinal - this.beats.reduce((sum, beat) => sum + goldOf(beat), 0));
    const purseRow = el('div', 'bf-results-purse', stageWrap);
    this.skipHint = el('p', 'bf-results-skip', purseRow);
    this.skipHint.textContent = 'Tap to skip';
    const purse = counter(purseRow, 'gold', formatCount(this.purseShown), 'Gold');
    this.purse = purse.querySelector<HTMLElement>('.bf-counter-value');

    const side = el('section', 'bf-show-side', stageWrap);
    side.dataset.content = '';
    this.head = this.drawHead(side, top);
    const spot = el('div', 'bf-show-spot', side);

    const chips = el('ol', 'bf-show-chips bf-results-feed', root);
    // The buttons are there, in their place, from the first frame: a press on
    // one while the pay is still showing finishes the show at once, and the
    // next press goes on.
    this.actions = el('div', 'bf-results-actions', root);
    this.drawActions();

    for (const beat of this.beats) this.warm(beat);
    const beats = this.beats.length > 0 ? this.beats.map((beat) => this.showBeat(beat)) : [this.nothingBeat()];
    // While the show plays, confirm and back (keys and pad) finish it; they never press a button.
    root.dataset.holdKeys = '';
    root.addEventListener(HELD_PRESS, this.onHeldPress);
    this.show = new BeatShow(spot, chips, beats, {
      calm: this.calm,
      intro: INTRO_SECONDS,
      pace: top.celebrate ? 1 : LOSS_PACE,
      onFirst: () => this.headline(false),
      onFinish: (skipped, pressed) => this.finish(skipped, pressed),
    });
    window.addEventListener('resize', this.onWindowSize);
    window.addEventListener('pointerdown', this.onSkipPress, { capture: true });
    window.addEventListener('keydown', this.onSkipKey, { capture: true });
    window.addEventListener('click', this.onSkipClick, { capture: true });
    events.emit('music', { mood: header.won ? 'victory' : 'defeat' });
  }

  private theme(): StageTheme {
    const { header } = this.options;
    if (header.levelId !== undefined) return stageById(levelById(header.levelId).stageId).theme;
    return HUB_MODES.find((mode) => mode.id === header.mode)?.theme ?? 'finale';
  }

  /** The title and what the run reached; a loss also says it keeps everything and gives a tip. */
  private drawHead(parent: HTMLElement, top: Headline): HTMLElement {
    const head = el('header', 'bf-show-head bf-show-big', parent);
    head.dataset.beat = 'head';
    el('h1', 'bf-results-title', head).textContent = top.title;
    if (top.score) {
      const score = el('p', 'bf-results-score', head);
      el('span', '', score).textContent = top.score;
      if (top.newBest && top.title !== 'NEW BEST!') el('span', 'bf-results-new', score).textContent = 'NEW BEST!';
    } else if (top.sub) el('p', 'bf-results-sub', head).textContent = top.sub;
    // A new best is the score itself: its "Best:" line would say the same thing again.
    const best = top.newBest && top.score ? undefined : top.best;
    if (best || top.note) {
      const more = el('p', 'bf-results-best', head);
      if (best) el('span', '', more).textContent = best;
      if (top.note) el('span', 'bf-results-note', more).textContent = top.note;
    }
    if (!top.celebrate) {
      const keep = el('p', 'bf-results-keep', head);
      icon('heart', 'bf-results-keep-icon', keep);
      el('span', 'bf-results-keep-title', keep).textContent = 'You keep all your loot!';
      const { header, payouts } = this.options;
      const tip = loseTip({ mode: header.mode, levelId: header.levelId }, payouts);
      const card = el('p', 'bf-results-tip', head);
      icon(tip.iconName, 'bf-results-tip-icon', card);
      el('span', 'bf-results-tip-kicker', card).textContent = 'TIP';
      el('span', 'bf-results-tip-text', card).textContent = tip.text;
    }
    return head;
  }

  /** The headline is big (before the beats and after them) or a small title over the beat on show. */
  private headline(big: boolean): void {
    const root = this.root;
    const head = this.head;
    if (!root || !head) return;
    const before = head.getBoundingClientRect();
    root.classList.toggle('bf-show-headline', big);
    root.classList.toggle('bf-show-playing', !big);
    head.classList.toggle('bf-show-big', big);
    if (this.calm) return;
    const after = head.getBoundingClientRect();
    if (after.width < 1 || after.height < 1) return;
    const scale = before.height / after.height;
    const dx = before.left + before.width / 2 - (after.left + after.width / 2);
    const dy = before.top - after.top;
    head.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, transformOrigin: 'top center' },
      { transform: 'none', transformOrigin: 'top center' },
    ], { duration: 260, easing: MOTION.curves.out });
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
    this.show?.update(dt);
  }

  render(): void {
    this.stage?.render();
  }

  private readonly onWindowSize = (): void => {
    this.show?.fit();
  };

  /** Pictures a beat will show are taken ahead, so each is there the frame its beat lands. */
  private warm(beat: Beat): void {
    if (beat.type === 'unlock') warmUnlock(beat.picture, this.fighterId);
    if (beat.type === 'xp' || (beat.type === 'mastery' && beat.xp)) warmPhoto(() => characterPortrait(beat.characterId, this.game?.save.skins[beat.characterId]));
  }

  /** Puts the fighter on the stage again, in a look of their own, and plays a move. */
  private dress(skin: string | undefined): void {
    if (!this.stage || skin === this.wearing) return;
    this.wearing = skin;
    this.stage.fighter(this.fighterId, { ...this.fighterOpts, pose: 'idle', skin });
  }

  private react(move: 'cheer' | 'dance', seconds?: number): void {
    this.stage?.play(move, 0, seconds);
  }

  /**
   * A card's gold flies up into the purse as a handful of coins; the purse
   * counts up as they arrive, with the till's sound. Calm motion and a press
   * just set the number.
   */
  private fly(card: HTMLElement | null, gold: number, skipped: boolean): void {
    const root = this.root;
    const purse = this.purse;
    if (gold <= 0 || !purse || !root) return;
    const target = this.purseShown + gold;
    const shown = this.purseShown;
    this.purseShown = target;
    if (this.calm || skipped || !card) {
      countUp(purse, target, { ms: 0, format: formatCount });
      purse.textContent = formatCount(target);
      return;
    }
    const from = card.querySelector('.bf-show-num .bf-show-num-icon') ?? card;
    const to = purse.closest('.bf-counter')?.querySelector('.bf-counter-icon') ?? purse;
    const start = from.getBoundingClientRect();
    const end = to.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    const size = Math.max(18, end.height);
    const x0 = start.left + start.width / 2 - box.left - size / 2;
    const y0 = start.top + start.height / 2 - box.top - size / 2;
    const x1 = end.left + end.width / 2 - box.left - size / 2;
    const y1 = end.top + end.height / 2 - box.top - size / 2;
    for (let i = 0; i < COINS; i += 1) {
      const coin = icon('gold', 'bf-fly-coin', root);
      coin.style.width = coin.style.height = `${size}px`;
      // Each coin bursts out a little to its own side first, then arcs up into the purse.
      const spread = (i - (COINS - 1) / 2) * size * 0.55;
      const flight = coin.animate([
        { transform: `translate(${x0}px, ${y0}px) scale(0.4)`, opacity: 0 },
        { transform: `translate(${x0 + spread}px, ${y0 - size * 1.2}px) scale(1.15)`, opacity: 1, offset: 0.3 },
        { transform: `translate(${x1}px, ${y1}px) scale(0.75)`, opacity: 1 },
      ], { duration: COIN_FLIGHT_MS, delay: i * 45, easing: 'cubic-bezier(0.45, 0, 0.7, 1)', fill: 'backwards' });
      this.flights.push(flight);
      const last = i === COINS - 1;
      flight.onfinish = () => {
        coin.remove();
        if (i === 0) {
          events.emit('ui', { kind: 'buy' });
          countUp(purse, target, { from: shown, ms: MOTION.count * 0.6 + (COINS - 1) * 45, format: formatCount });
        }
        if (last) purse.closest('.bf-counter')?.classList.add('bf-purse-full');
      };
      flight.oncancel = () => coin.remove();
    }
  }

  private announce(beat: Beat): void {
    const call = beatCall(beat, this.beats.slice(this.beats.indexOf(beat) + 1), this.recordCalled);
    if (!call) return;
    this.recordCalled = call.recordCalled;
    events.emit('announce', call.follow ? { id: call.id, follow: call.follow } : { id: call.id });
  }

  /** Every beat is in its chip: the headline is big again and the fighter cheers. */
  private finish(skipped: readonly ShowBeat[], pressed: boolean): void {
    // Coins in the air land at once: the purse shows the whole pay.
    for (const flight of this.flights.splice(0)) flight.cancel();
    this.purseShown = this.purseFinal;
    if (this.purse) {
      countUp(this.purse, this.purseFinal, { ms: 0, format: formatCount });
      this.purse.textContent = formatCount(this.purseFinal);
    }
    if (pressed && skipped.length > 0) {
      let loudest: BeatSound | null = null;
      for (const shown of skipped) {
        const beat = this.beatOf.get(shown);
        const sound = beat ? (beat.type === 'stars' && beat.kinds.length > 0 ? 'medal' : beat.type === 'mastery' ? 'levelUp' : beatSound(beat)) : null;
        if (sound && (!loudest || SOUND_RANK[sound] > SOUND_RANK[loudest])) loudest = sound;
      }
      if (loudest) events.emit('ui', { kind: loudest });
    }
    this.dress(this.game?.save.skins[this.fighterId]);
    if (this.top?.celebrate) {
      this.stage?.setPose('win');
      this.react('dance', 2.4);
    }
    this.skipHint?.remove();
    this.skipHint = null;
    if (this.root) delete this.root.dataset.holdKeys;
    this.headline(true);
    this.show?.fit();
  }

  private readonly onSkipPress = (event: PointerEvent): void => {
    if (!this.show || this.show.done || !this.game) return;
    this.skippedAt = performance.now();
    event.preventDefault();
    // A press on a button finishes the pay at once (the click it makes is
    // swallowed); a press anywhere else moves the show on by one beat.
    if (event.target instanceof Element && event.target.closest('.bf-results-actions button')) this.show.skipAll();
    else this.show.press();
  };

  /** Confirm or back from the keys or a pad while the show plays: it finishes at once. */
  private readonly onHeldPress = (): void => {
    if (!this.show || this.show.done || !this.game) return;
    this.show.skipAll();
  };

  private readonly onSkipKey = (event: KeyboardEvent): void => {
    if (!this.show || this.show.done || !this.game || event.repeat) return;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.show.press();
  };

  private readonly onSkipClick = (event: MouseEvent): void => {
    if (performance.now() - this.skippedAt > 1000) return;
    this.skippedAt = -Infinity;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private drawActions(): void {
    const actions = this.actions;
    if (!actions || actions.querySelector('button')) return;
    const { header, onNext, onRetry, onMap, onMarket } = this.options;
    const go = (fn: () => void) => () => {
      events.emit('ui', { kind: 'confirm' });
      fn();
    };
    if (header.won && onNext) {
      menuButton('NEXT LEVEL ▶', go(onNext), { tone: 'go', size: 'xl', parent: actions, className: 'bf-results-next' });
    }
    if (onRetry) {
      const loud = !(header.won && onNext);
      menuButton(this.top?.celebrate ? 'AGAIN' : 'TRY AGAIN', go(onRetry), { tone: loud ? 'go' : 'sun', size: loud ? 'xl' : 'lg', iconName: 'again', parent: actions, className: 'bf-results-again' });
    }
    if (onMarket) menuButton('MARKET', go(onMarket), { tone: 'sky', size: 'lg', iconName: 'shop', parent: actions });
    const back = menuButton(header.levelId !== undefined ? 'MAP' : 'MENU', () => {
      events.emit('ui', { kind: 'back' });
      onMap();
    }, { tone: 'plain', size: 'lg', iconName: 'map', parent: actions });
    back.dataset.back = '';
  }

  /** What a beat's chip says to a screen reader. */
  private labelOf(beat: Beat): string {
    switch (beat.type) {
      case 'loot': {
        const parts = [`${formatCount(beat.gold)} gold`];
        for (const id of MATERIAL_IDS) if ((beat.materials[id] ?? 0) > 0) parts.push(`${beat.materials[id]} ${MATERIAL_NAMES[id]}`);
        return `${this.top?.celebrate ? 'You got' : 'You keep'} ${parts.join(', ')}`;
      }
      case 'xp': return `${formatCount(beat.amount)} fighter points`;
      case 'mastery': return beat.xp ? `${formatCount(beat.xp.amount)} fighter points, fighter level ${beat.level}` : `Fighter level ${beat.level}`;
      case 'stars': return beat.kinds.length > 0 ? `${beat.kinds.length} new ${beat.kinds.length === 1 ? 'star' : 'stars'}` : 'Level clear';
      case 'record': return `New best: ${beat.text}, ${beat.value}`;
      case 'trophy': return `${beat.title} ${beat.text}`;
      case 'unlock': return `${beat.title} ${beat.text}`;
    }
  }

  /** One beat of the show: how it draws large, the chip it leaves, its sound and the fighter's move. */
  private showBeat(beat: Beat): ShowBeat {
    const gold = goldOf(beat);
    let card: HTMLElement | null = null;
    const draw = this.drawer(beat);
    const shown: ShowBeat = {
      kind: beat.type,
      seconds: beatSeconds(beat),
      label: this.labelOf(beat),
      big: (node) => {
        card = node;
        return draw.big(node);
      },
      chip: (chip) => draw.chip(chip),
      land: () => {
        const sound = beatSound(beat);
        if (sound) events.emit('ui', { kind: sound });
        this.announce(beat);
        // Each beat lands with the fighter in their own look: a new look is
        // tried on for its own beat only, not worn through the rest.
        this.dress(this.game?.save.skins[this.fighterId]);
        draw.land?.();
      },
      tick: draw.tick,
      done: (skipped) => {
        this.fly(card, gold, skipped);
        draw.done?.(skipped);
      },
    };
    this.beatOf.set(shown, beat);
    return shown;
  }

  /** A loss that earned nothing still gets a kind word. */
  private nothingBeat(): ShowBeat {
    return {
      kind: 'note',
      seconds: 1.2,
      label: 'Keep going',
      big: (card) => {
        icon('heart', 'bf-show-pic-icon', el('div', 'bf-show-pic', card));
        const words = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', words).textContent = 'KEEP GOING!';
        el('p', 'bf-show-text', words).textContent = 'Every fight makes you better.';
        return () => undefined;
      },
      chip: (chip) => icon('heart', 'bf-show-chip-icon', chip),
    };
  }

  /** The drawing for each kind of beat. A new kind fails to compile until it is drawn. */
  private drawer(beat: Beat): BeatDrawing {
    switch (beat.type) {
      case 'loot': return this.loot(beat);
      case 'xp': return this.xp(beat);
      case 'mastery': return this.levels(beat);
      case 'stars': return this.stars(beat);
      case 'record': return this.record(beat);
      case 'trophy': return this.trophy(beat);
      case 'unlock': return this.unlock(beat);
      default: {
        const unknown: never = beat;
        throw new Error(`No drawing for beat ${JSON.stringify(unknown)}`);
      }
    }
  }

  private loot(beat: Extract<Beat, { type: 'loot' }>): BeatDrawing {
    return {
      big: (card) => {
        const words = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', words).textContent = this.top?.celebrate ? 'YOU GOT' : 'YOU KEEP IT ALL!';
        const counts: ((t: number) => void)[] = [];
        if (beat.gold > 0 || Object.keys(beat.materials).length === 0) counts.push(bigNumber(words, 'gold', beat.gold, 'Gold'));
        const parts = MATERIAL_IDS.filter((id) => (beat.materials[id] ?? 0) > 0);
        if (parts.length > 0) {
          const row = el('div', 'bf-show-parts', words);
          for (const id of parts) counts.push(smallCount(row, id, beat.materials[id]!, MATERIAL_NAMES[id]));
        }
        const totals = [beat.gold, ...parts.map((id) => beat.materials[id]!)];
        let shown = -1;
        return (t) => {
          for (const count of counts) count(t);
          // A tick, climbing, each time the count goes up while it counts (not when a press settles it).
          const eased = 1 - (1 - t) ** 3;
          const sum = totals.reduce((all, total) => all + Math.round(total * eased), 0);
          if (shown >= 0 && sum > shown && t < 1) events.emit('ui', { kind: 'tick', step: eased });
          shown = sum;
        };
      },
      chip: (chip) => {
        if (beat.gold > 0) chipPair(chip, 'gold', `+${formatCount(beat.gold)}`);
        for (const id of MATERIAL_IDS) if ((beat.materials[id] ?? 0) > 0) chipPair(chip, id, `+${beat.materials[id]}`);
      },
    };
  }

  private xp(beat: Extract<Beat, { type: 'xp' }>): BeatDrawing {
    const skin = this.game?.save.skins[beat.characterId];
    const before = masteryProgress(beat.total - beat.amount);
    const after = masteryProgress(beat.total);
    // A level gained fills the bar to the top; the level beat after it shows the new level.
    const from = before.need === null ? 1 : before.earned / before.need;
    const to = after.level > before.level || after.need === null ? 1 : after.earned / after.need;
    return {
      big: (card) => {
        const face = el('img', 'bf-show-face', el('div', 'bf-show-pic bf-show-pic-fighter', card));
        face.alt = '';
        photoNow(face, () => characterPortrait(beat.characterId, skin));
        const words = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', words).textContent = 'FIGHTER POINTS';
        const count = bigNumber(words, null, beat.amount, 'Fighter points', ' XP');
        const track = el('span', 'bf-mastery-track bf-show-track', words);
        const fill = el('span', 'bf-mastery-fill', track);
        el('p', 'bf-show-text', words).textContent = `${characterById(beat.characterId).name.toUpperCase()} · Level ${before.level}`;
        return (t) => {
          count(t);
          const eased = 1 - (1 - t) ** 2;
          fill.style.setProperty('--fill', `${Math.round((from + (to - from) * eased) * 100)}%`);
        };
      },
      chip: (chip) => {
        const face = el('img', 'bf-show-chip-thumb bf-show-chip-face', chip);
        face.alt = '';
        photoNow(face, () => characterPortrait(beat.characterId, skin));
        el('span', 'bf-show-chip-value', chip).textContent = `+${formatCount(beat.amount)} XP`;
      },
    };
  }

  /**
   * Every level gained is one beat. When the fight's points reached it, the
   * card first fills the fighter's bar with them, then turns into the level
   * up on the same card. The number flips up once per level, and each
   * level's prizes join the list.
   */
  private levels(beat: Extract<Beat, { type: 'mastery' }>): BeatDrawing {
    const steps = beat.steps;
    const xp = beat.xp;
    const fill = xp ? XP_FILL : 0;
    const name = characterById(beat.characterId).name.toUpperCase();
    const skin = this.game?.save.skins[beat.characterId];
    const startLevel = Math.max(1, (steps[0]?.level ?? beat.level) - 1);
    const before = xp ? masteryProgress(xp.total - xp.amount) : null;
    const from = !before || before.need === null ? 1 : before.earned / before.need;
    let shownStep = -1;
    let title: HTMLElement | null = null;
    let words: HTMLElement | null = null;
    let points: HTMLElement | null = null;
    let count: ((t: number) => void) | null = null;
    let bar: HTMLElement | null = null;
    let line: HTMLElement | null = null;
    let number: HTMLElement | null = null;
    let list: HTMLElement | null = null;
    /** The card turns from the points filling the bar into the level up. */
    const levelUp = () => {
      if (number || !words) return;
      count?.(1);
      bar?.style.setProperty('--fill', '100%');
      if (title) title.textContent = 'LEVEL UP!';
      const big = el('p', 'bf-show-num');
      el('span', '', big).textContent = 'LEVEL ';
      number = el('span', 'bf-show-flip', big);
      number.textContent = String(startLevel);
      if (points) points.replaceWith(big);
      else words.insertBefore(big, list);
    };
    const show = (index: number, quiet: boolean) => {
      levelUp();
      if (index <= shownStep || !number || !list) return;
      for (let i = shownStep + 1; i <= index; i += 1) {
        const step = steps[i]!;
        for (const prize of stepPrizes(step)) el('li', 'bf-show-prize', list).textContent = prize;
        if (step.skinId) this.dress(step.skinId);
      }
      shownStep = index;
      number.textContent = String(steps[index]!.level);
      if (line) line.textContent = `${name} · Level ${steps[index]!.level}`;
      if (!this.calm && !quiet) number.animate([{ transform: 'scale(1.5) rotate(-8deg)' }, { transform: 'none' }], { duration: 260, easing: MOTION.curves.pop });
      // The first level sounds as the card lands, unless the bar fills first.
      if (!quiet && (index > 0 || xp)) events.emit('ui', { kind: 'levelUp' });
    };
    return {
      big: (card) => {
        if (xp) {
          const face = el('img', 'bf-show-face', el('div', 'bf-show-pic bf-show-pic-fighter', card));
          face.alt = '';
          photoNow(face, () => characterPortrait(beat.characterId, skin));
        } else icon('crown', 'bf-show-pic-icon', el('div', 'bf-show-pic', card));
        words = el('div', 'bf-show-words', card);
        title = el('h2', 'bf-show-title', words);
        if (xp) {
          title.textContent = 'FIGHTER POINTS';
          count = bigNumber(words, null, xp.amount, 'Fighter points', ' XP');
          points = words.lastElementChild as HTMLElement;
          const track = el('span', 'bf-mastery-track bf-show-track', words);
          bar = el('span', 'bf-mastery-fill', track);
          bar.style.setProperty('--fill', `${Math.round(from * 100)}%`);
          line = el('p', 'bf-show-text', words);
          line.textContent = `${name} · Level ${startLevel}`;
          count(0);
        }
        list = el('ul', 'bf-show-prizes', words);
        if (!xp) levelUp();
        return () => undefined;
      },
      land: () => {
        // With calm motion the card lands whole: the last level, nothing counting.
        if (this.calm) show(steps.length - 1, false);
        else if (!xp) show(0, false);
        this.react('dance', beatSeconds(beat));
      },
      tick: (age) => {
        if (this.calm) return;
        if (age < fill) {
          const t = age / fill;
          count?.(t);
          bar?.style.setProperty('--fill', `${Math.round((from + (1 - from) * (1 - (1 - t) ** 2)) * 100)}%`);
          return;
        }
        show(Math.min(steps.length - 1, Math.floor((age - fill) / LEVEL_FLIP)), false);
      },
      // A press that ends the beat early lands the last level quietly: the next beat's sound is the one heard.
      done: (skipped) => show(steps.length - 1, skipped),
      chip: (chip) => {
        if (xp) {
          const face = el('img', 'bf-show-chip-thumb bf-show-chip-face', chip);
          face.alt = '';
          photoNow(face, () => characterPortrait(beat.characterId, skin));
          el('span', 'bf-show-chip-value', chip).textContent = `+${formatCount(xp.amount)} XP`;
        }
        chipPair(chip, 'crown', String(beat.level));
      },
    };
  }

  private stars(beat: Extract<Beat, { type: 'stars' }>): BeatDrawing {
    const level = levelById(beat.levelId);
    const medal = this.game?.save.medals[String(beat.levelId)];
    const goal: Record<StarKind, { iconName: string; text: string }> = {
      clear: { iconName: 'flag', text: 'Win' },
      noKo: { iconName: 'heart', text: 'No lives lost' },
      fast: { iconName: 'clock', text: `Under ${formatClock(parSecondsForLevel(level))}` },
    };
    const held = (kind: StarKind) => Boolean(medal?.[kind]) || beat.kinds.includes(kind);
    const landing: { pip: HTMLElement; at: number }[] = [];
    let landed = 0;
    const span = Math.max(0.2, beatSeconds(beat) - 0.35);
    return {
      big: (card) => {
        const words = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', words).textContent = beat.kinds.length > 0 ? (beat.kinds.length === 1 ? 'NEW STAR!' : 'NEW STARS!') : 'LEVEL CLEAR!';
        const pips = el('div', 'bf-show-pips', words);
        for (const kind of STAR_ORDER) {
          const isNew = beat.kinds.includes(kind);
          const had = Boolean(medal?.[kind]) && !isNew;
          const pip = el('span', `bf-pip${had ? ' bf-pip-on' : ''}`, pips);
          pip.setAttribute('aria-label', `${goal[kind].text}: ${had || isNew ? 'star' : 'no star yet'}`);
          icon(had || isNew ? 'star' : 'starEmpty', 'bf-pip-star', pip);
          const caption = el('span', 'bf-pip-caption', pip);
          icon(goal[kind].iconName, 'bf-pip-goal', caption);
          el('span', 'bf-pip-words', caption).textContent = goal[kind].text;
          if (isNew) landing.push({ pip, at: beat.kinds.indexOf(kind) });
        }
        return (t) => {
          const age = t * span;
          for (const { pip, at } of landing) pip.classList.toggle('bf-pip-land', t >= 1 || age >= at * STAR_GAP);
        };
      },
      // Medal sounds, one per new star, STAR_GAP apart.
      tick: (age) => {
        while (landed < beat.kinds.length && age >= landed * STAR_GAP) {
          landed += 1;
          events.emit('ui', { kind: 'medal' });
        }
      },
      chip: (chip) => {
        for (const kind of STAR_ORDER) icon(held(kind) ? 'star' : 'starEmpty', `bf-show-chip-star${held(kind) ? '' : ' bf-show-chip-star-off'}`, chip);
      },
    };
  }

  private record(beat: Extract<Beat, { type: 'record' }>): BeatDrawing {
    return {
      big: (card) => {
        icon('trophy', 'bf-show-pic-icon', el('div', 'bf-show-pic', card));
        const words = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', words).textContent = 'NEW BEST!';
        el('p', 'bf-show-num', words).textContent = beat.value;
        el('p', 'bf-show-text', words).textContent = beat.text;
        return () => undefined;
      },
      land: () => this.react('cheer'),
      chip: (chip) => chipPair(chip, 'trophy', beat.value),
    };
  }

  private trophy(beat: Extract<Beat, { type: 'trophy' }>): BeatDrawing {
    return {
      big: (card) => {
        icon(beat.iconName, 'bf-show-pic-icon', el('div', 'bf-show-pic', card));
        const words = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', words).textContent = beat.title;
        el('p', 'bf-show-text', words).textContent = beat.text;
        return beat.gold > 0 ? bigNumber(words, 'gold', beat.gold, 'Gold') : () => undefined;
      },
      land: () => this.react('cheer'),
      chip: (chip) => chipPair(chip, beat.iconName, beat.gold > 0 ? `+${formatCount(beat.gold)}` : '+1'),
    };
  }

  private unlock(beat: Extract<Beat, { type: 'unlock' }>): BeatDrawing {
    return {
      big: (card) => {
        unlockPicture(card, beat.picture, this.fighterId);
        const words = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', words).textContent = beat.title;
        el('p', 'bf-show-text', words).textContent = beat.text;
        return () => undefined;
      },
      land: () => {
        if (beat.picture.kind === 'look') this.dress(beat.picture.skinId);
        this.react('cheer');
      },
      chip: (chip) => {
        unlockThumb(chip, beat.picture, this.fighterId);
        el('span', 'bf-show-chip-new', chip).textContent = 'NEW';
      },
    };
  }

  exit(): void {
    window.removeEventListener('resize', this.onWindowSize);
    window.removeEventListener('pointerdown', this.onSkipPress, { capture: true });
    window.removeEventListener('keydown', this.onSkipKey, { capture: true });
    window.removeEventListener('click', this.onSkipClick, { capture: true });
    this.root?.removeEventListener(HELD_PRESS, this.onHeldPress);
    for (const flight of this.flights.splice(0)) flight.cancel();
    this.show?.dispose();
    this.show = null;
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.head = null;
    this.purse = null;
    this.actions = null;
    this.game = null;
  }
}

/** How one kind of beat draws, large and as its chip. */
interface BeatDrawing {
  big: (card: HTMLElement) => (t: number) => void;
  chip: (chip: HTMLElement) => void;
  land?: () => void;
  tick?: (age: number) => void;
  done?: (skipped: boolean) => void;
}

/** A level's prizes in words: its gold and materials first, then what it opened. */
function stepPrizes(step: { gold: number; materials: Partial<Record<MaterialId, number>>; prizes: readonly string[] }): string[] {
  const lines: string[] = [];
  if (step.gold > 0) lines.push(`+${formatCount(step.gold)} gold`);
  for (const id of MATERIAL_IDS) if ((step.materials[id] ?? 0) > 0) lines.push(`+${step.materials[id]} ${MATERIAL_NAMES[id]}`);
  return [...lines, ...step.prizes];
}

/** The beat's number, large, counting up from zero. */
function bigNumber(parent: HTMLElement, iconName: string | null, total: number, label: string, suffix = ''): (t: number) => void {
  const row = el('p', 'bf-show-num', parent);
  row.setAttribute('aria-label', `${label}: ${formatCount(total)}`);
  if (iconName) icon(iconName, 'bf-show-num-icon', row);
  const value = el('span', 'bf-show-num-value', row);
  value.setAttribute('aria-hidden', 'true');
  return (t) => {
    const eased = 1 - (1 - t) ** 3;
    value.textContent = `+${formatCount(Math.round(total * eased))}${suffix}`;
  };
}

/** A material counted up under the big number. */
function smallCount(parent: HTMLElement, iconName: string, total: number, label: string): (t: number) => void {
  const chip = el('span', 'bf-beat-count', parent);
  chip.setAttribute('aria-label', `${label}: ${formatCount(total)}`);
  icon(iconName, 'bf-beat-count-icon', chip);
  const value = el('span', 'bf-beat-count-value', chip);
  value.setAttribute('aria-hidden', 'true');
  return (t) => {
    const eased = 1 - (1 - t) ** 3;
    value.textContent = `+${formatCount(Math.round(total * eased))}`;
  };
}

/** An icon and its number inside a chip. */
function chipPair(chip: HTMLElement, iconName: string, text: string): void {
  const pair = el('span', 'bf-show-chip-pair', chip);
  icon(iconName, 'bf-show-chip-icon', pair);
  el('span', 'bf-show-chip-value', pair).textContent = text;
}
