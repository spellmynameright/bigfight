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
import { plateUrl } from '../stages/plates';
import { characterCssColor } from '../ui/cardColors';
import { el } from '../ui/dom';
import { HUB_MODES } from '../ui/hubModes';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from '../ui/icons';
import { calmMotion, counter, formatClock, formatCount, menuButton, menuRoot } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { modeRoute } from '../ui/modeRoutes';
import { countUp, MOTION } from '../ui/motion';
import { characterPortrait, photoInto } from '../ui/portraits';
import { beatCall, beatSeconds, beatSound, payoutBeats, STAR_GAP, type Beat, type BeatSound } from '../ui/resultBeats';
import { resultHeadline, type Headline, type ResultSummary } from '../ui/resultHeadline';
import { feedGrid, feedGrids, loseTip, type FeedGrid } from '../ui/resultsLayout';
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
const INTRO_SECONDS = 0.9;

const STAR_ORDER: readonly StarKind[] = ['clear', 'noKo', 'fast'];

/**
 * Smallest beat card, in units of the feed's font size: wide enough for a
 * title, tall enough for two lines. Small cards may be narrower.
 */
const BEAT_MIN_EM = { width: 13, compactWidth: 10, height: 3.6, gap: 0.6 };
/** Seconds a landed card takes to settle; its size is read after that. */
const SETTLE_SECONDS = 0.6;

/** Louder sounds win when a skip lands several beats at once. */
const SOUND_RANK: Record<BeatSound, number> = { reward: 0, medal: 1, trophy: 2, unlock: 3, levelUp: 4 };

interface Playing {
  beat: Beat;
  node: HTMLElement;
  /** Seconds since this beat landed. */
  age: number;
  /** Draws the beat at a point from 0 (just landed) to 1 (settled). */
  draw: (t: number) => void;
  /** Medal sounds still to play, one per new star. */
  starsLeft: number;
  /** True once the card has settled and the feed has checked it fits. */
  fitted: boolean;
  /** True once its gold has flown up into the purse. */
  flown: boolean;
}

/** A loss is kind and quick: its beats play at this share of a win's length. */
const LOSS_PACE = 0.65;

/** Coins that fly from a card's gold to the purse, and how long each flies. */
const COINS = 6;
const COIN_FLIGHT_MS = 560;

/** The gold a beat paid, which flies up into the purse when the card has counted it. */
function goldOf(beat: Beat): number {
  if (beat.type === 'loot' || beat.type === 'mastery' || beat.type === 'trophy') return beat.gold;
  return 0;
}

/** A new thing (a level, a star, a record, a trophy, something opened) gets its own short moment. */
function isNewThing(beat: Beat): boolean {
  if (beat.type === 'stars') return beat.kinds.length > 0;
  return beat.type === 'mastery' || beat.type === 'record' || beat.type === 'trophy' || beat.type === 'unlock';
}

/**
 * After a fight: a big moment with the fighter, win or lose, then what the
 * fight paid, one beat at a time in a fixed order: loot counting up, the
 * fighter's experience bar filling, a level up with its prize, new stars
 * landing on the level's pips, new records and trophies, then what opened.
 * Every gold a card counts up then flies, as coins, into the purse at the
 * top, which counts up as they land; something new (a level, a star, a
 * record, an unlock) bursts as it lands.
 * One press skips to the end. However long the list, every beat fits on
 * screen at once: the feed is a grid sized for all of them before the first
 * lands, filling down from YOU GOT at the top left. Losing shows that you keep
 * everything, what that was, and one tip for next time, never a penalty.
 */
export class ResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private feed: HTMLElement | null = null;
  private actions: HTMLElement | null = null;
  private skipHint: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private game: Game | null = null;
  private beats: Beat[] = [];
  private nextBeat = 0;
  private clock = 0;
  private landAt = INTRO_SECONDS;
  private current: Playing | null = null;
  private finished = false;
  /** Which of the feed's grids is up, as an index into feedGrids. */
  private gridAt = 0;
  /** When the cards drawn at the end have settled and are measured once more. */
  private settleAt = Infinity;
  /** When a pointer press skipped the beats: the click it ends in must not press a button drawn under it. */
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

  constructor(private readonly options: ResultsOptions) {}

  enter(game: Game): void {
    this.game = game;
    game.input.setGameplayControlsActive(false);
    this.calm = calmMotion(game);
    const { header } = this.options;
    const fighter = characterById(header.characterId);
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
    const root = menuRoot(game, `bf-results-screen ${top.celebrate ? 'bf-results-won' : 'bf-results-lost'}`, this.theme());
    this.root = root;
    root.style.setProperty('--hero', characterCssColor(fighter));

    const body = el('div', 'bf-results-body', root);
    const hero = el('section', 'bf-results-hero', body);
    hero.dataset.content = '';
    const banner = el('div', 'bf-results-banner', hero);
    el('h1', 'bf-results-title', banner).textContent = top.title;
    // What the run reached comes first after the title, large; then the best and a kind word.
    if (top.score) {
      const score = el('p', 'bf-results-score', banner);
      el('span', '', score).textContent = top.score;
      if (top.newBest && top.title !== 'NEW BEST!') el('span', 'bf-results-new', score).textContent = 'NEW BEST!';
    } else if (top.sub) el('p', 'bf-results-sub', banner).textContent = top.sub;
    if (top.best || top.note) {
      const more = el('p', 'bf-results-best', banner);
      if (top.best) el('span', '', more).textContent = top.best;
      if (top.note) el('span', 'bf-results-note', more).textContent = top.note;
    }
    const stageHost = el('div', 'bf-results-stage', hero);
    // Framed close so the win pose stands large.
    this.stage = new MenuStage(stageHost, { calm: this.calm, span: 1.6 });
    this.stage.fighter(fighter.id, { pose: top.celebrate ? 'win' : 'goodSport', skin: game.save.skins[fighter.id], ring: true, turn: -0.2 });

    const side = el('section', 'bf-results-side', body);
    side.dataset.content = '';
    this.beats = payoutBeats(this.options.payouts, (mode) => Boolean(modeRoute(mode)));
    // The fight's pay is already in the save: the purse starts where it stood before.
    this.purseFinal = game.save.gold;
    this.purseShown = Math.max(0, this.purseFinal - this.beats.reduce((sum, beat) => sum + goldOf(beat), 0));
    const purseRow = el('div', 'bf-results-purse', side);
    const purse = counter(purseRow, 'gold', formatCount(this.calm ? this.purseFinal : this.purseShown), 'Gold');
    this.purse = purse.querySelector<HTMLElement>('.bf-counter-value');
    if (this.calm) this.purseShown = this.purseFinal;
    if (!top.celebrate) this.drawKeep(side);
    this.feed = el('ol', 'bf-results-feed', side);
    this.feed.setAttribute('aria-live', 'polite');
    if (!top.celebrate) this.drawTip(side);
    this.skipHint = el('p', 'bf-results-skip', side);
    this.skipHint.textContent = 'Tap or press a key to skip';
    this.actions = el('div', 'bf-results-actions', root);

    root.classList.toggle('bf-results-many', this.beats.length > 4);
    if (this.beats.length === 0) this.drawNothing();
    this.layoutFeed();
    window.addEventListener('resize', this.layoutFeed);

    window.addEventListener('pointerdown', this.onSkipPress, { capture: true });
    window.addEventListener('keydown', this.onSkipKey, { capture: true });
    window.addEventListener('click', this.onSkipClick, { capture: true });
    events.emit('music', { mood: 'results' });
  }

  private theme(): StageTheme {
    const { header } = this.options;
    if (header.levelId !== undefined) return stageById(levelById(header.levelId).stageId).theme;
    return HUB_MODES.find((mode) => mode.id === header.mode)?.theme ?? 'finale';
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
    this.clock += dt;
    if (this.finished) {
      if (this.clock >= this.settleAt) {
        this.settleAt = Infinity;
        this.layoutFeed();
      }
      return;
    }
    const playing = this.current;
    if (playing) {
      playing.age += dt;
      if (!playing.fitted && (this.calm || playing.age >= SETTLE_SECONDS)) {
        playing.fitted = true;
        this.tightenFeed();
      }
      const t = this.calm ? 1 : Math.min(1, playing.age / Math.max(0.2, this.seconds(playing.beat) - 0.35));
      playing.draw(t);
      if (t >= 1) this.fly(playing);
      this.playStars(playing);
    }
    if (this.clock < this.landAt) return;
    if (this.nextBeat >= this.beats.length) {
      this.finish(false);
      return;
    }
    const beat = this.beats[this.nextBeat]!;
    this.nextBeat += 1;
    if (playing) {
      playing.draw(1);
      this.fly(playing);
    }
    this.current = this.land(beat);
    const sound = beatSound(beat);
    if (sound) events.emit('ui', { kind: sound });
    this.announce(beat);
    this.landAt = this.clock + this.seconds(beat);
  }

  /** How long a beat holds: a loss moves on sooner. */
  private seconds(beat: Beat): number {
    return beatSeconds(beat) * (this.top?.celebrate === false ? LOSS_PACE : 1);
  }

  /**
   * A card's gold flies up into the purse as a handful of coins; the purse
   * counts up as they arrive, with the till's sound. Calm motion, a skip
   * and a card with no gold just set the number.
   */
  private fly(playing: Playing): void {
    if (playing.flown) return;
    playing.flown = true;
    const gold = goldOf(playing.beat);
    const root = this.root;
    const purse = this.purse;
    // Calm motion shows the whole purse from the start, and a skip has already set it.
    if (gold <= 0 || !purse || !root || this.calm || this.finished) return;
    const target = this.purseShown + gold;
    const from = playing.node.querySelector('.bf-beat-count .bf-beat-count-icon') ?? playing.node;
    const to = purse.closest('.bf-counter')?.querySelector('.bf-counter-icon') ?? purse;
    const start = from.getBoundingClientRect();
    const end = to.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    const size = Math.max(18, end.height);
    const x0 = start.left + start.width / 2 - box.left - size / 2;
    const y0 = start.top + start.height / 2 - box.top - size / 2;
    const x1 = end.left + end.width / 2 - box.left - size / 2;
    const y1 = end.top + end.height / 2 - box.top - size / 2;
    const shown = this.purseShown;
    this.purseShown = target;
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

  render(): void {
    this.stage?.render();
  }

  /** Medal sounds, one per new star, STAR_GAP apart. */
  private playStars(playing: Playing): void {
    if (playing.beat.type !== 'stars') return;
    const landed = playing.beat.kinds.length - playing.starsLeft;
    if (playing.starsLeft > 0 && playing.age >= landed * STAR_GAP) {
      playing.starsLeft -= 1;
      events.emit('ui', { kind: 'medal' });
    }
  }

  private announce(beat: Beat): void {
    const call = beatCall(beat, this.beats.slice(this.nextBeat), this.recordCalled);
    if (!call) return;
    this.recordCalled = call.recordCalled;
    events.emit('announce', call.follow ? { id: call.id, follow: call.follow } : { id: call.id });
  }

  /** One press skips to the end: every beat drawn settled, one sound for the lot. */
  private finish(skipped: boolean): void {
    if (this.finished) return;
    this.finished = true;
    let loudest: BeatSound | null = null;
    const consider = (beat: Beat) => {
      const sound = beat.type === 'stars' && beat.kinds.length > 0 ? 'medal' : beatSound(beat);
      if (sound && (!loudest || SOUND_RANK[sound] > SOUND_RANK[loudest])) loudest = sound;
    };
    if (this.current) {
      this.current.draw(1);
      if (this.current.starsLeft > 0) consider(this.current.beat);
    }
    // Coins in the air land at once: the purse shows the whole pay.
    for (const flight of this.flights.splice(0)) flight.cancel();
    this.purseShown = this.purseFinal;
    if (this.purse) {
      countUp(this.purse, this.purseFinal, { ms: 0, format: formatCount });
      this.purse.textContent = formatCount(this.purseFinal);
    }
    while (this.nextBeat < this.beats.length) {
      const beat = this.beats[this.nextBeat]!;
      this.nextBeat += 1;
      this.land(beat).draw(1);
      consider(beat);
    }
    if (skipped && loudest) events.emit('ui', { kind: loudest });
    this.current = null;
    this.skipHint?.remove();
    this.skipHint = null;
    this.drawActions();
    // The hint's room goes to the beats. The cards drawn just now are
    // measured again once their landing has settled.
    this.layoutFeed();
    this.settleAt = this.clock + SETTLE_SECONDS;
  }

  private readonly onSkipPress = (event: PointerEvent): void => {
    if (this.finished || !this.game) return;
    this.skippedAt = performance.now();
    event.preventDefault();
    this.finish(true);
  };

  private readonly onSkipKey = (event: KeyboardEvent): void => {
    if (this.finished || !this.game || event.repeat) return;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.finish(true);
  };

  private readonly onSkipClick = (event: MouseEvent): void => {
    if (performance.now() - this.skippedAt > 1000) return;
    this.skippedAt = -Infinity;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private drawActions(): void {
    const actions = this.actions;
    if (!actions) return;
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

  /**
   * Lays the feed out so every beat shows whole at once, with no scrolling.
   * While the show plays, the grid is a guess from how many beats there are,
   * made tighter if a landed card spills over. Once every card is drawn the
   * real cards decide: the roomiest grid in which none spills over.
   */
  private readonly layoutFeed = (): void => {
    const feed = this.feed;
    if (!feed || !feed.isConnected) return;
    const { grids, guess } = this.feedChoices(feed);
    this.fitFrom(feed, grids, this.finished ? 0 : guess);
  };

  /** A landed card that spills over moves the feed to a tighter grid, never a looser one. */
  private tightenFeed(): void {
    const feed = this.feed;
    if (!feed || !feed.isConnected) return;
    const { grids } = this.feedChoices(feed);
    this.fitFrom(feed, grids, Math.min(this.gridAt, grids.length - 1));
  }

  private feedChoices(feed: HTMLElement): { grids: FeedGrid[]; guess: number } {
    const count = Math.max(1, this.beats.length);
    const style = getComputedStyle(feed);
    const em = parseFloat(style.fontSize) || 16;
    const width = feed.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = feed.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const grids = feedGrids(count, width, BEAT_MIN_EM.width * em, BEAT_MIN_EM.gap * em, BEAT_MIN_EM.compactWidth * em);
    const estimate = feedGrid(count, width, height, BEAT_MIN_EM.width * em, BEAT_MIN_EM.height * em, BEAT_MIN_EM.gap * em);
    const guess = grids.findIndex((grid) => grid.columns === estimate.columns && grid.compact === estimate.compact);
    return { grids, guess: Math.max(0, guess) };
  }

  /**
   * Tries each grid from `from` on and keeps the first in which nothing
   * spills over; when every one spills, the one that spills least.
   */
  private fitFrom(feed: HTMLElement, grids: readonly FeedGrid[], from: number): void {
    const apply = (at: number): number => {
      this.gridAt = at;
      const grid = grids[at]!;
      feed.style.setProperty('--cols', String(grid.columns));
      feed.style.setProperty('--rows', String(grid.rows));
      feed.classList.toggle('bf-results-feed-grid', grid.columns > 1);
      feed.classList.toggle('bf-results-feed-compact', grid.compact);
      return spillOf(feed);
    };
    let best = from;
    let least = Infinity;
    for (let at = from; at < grids.length; at += 1) {
      const spill = apply(at);
      if (spill === 0) return;
      if (spill < least) {
        least = spill;
        best = at;
      }
    }
    apply(best);
  }

  /** A loss keeps everything: said first, in big words. */
  private drawKeep(parent: HTMLElement): void {
    const keep = el('div', 'bf-results-keep', parent);
    icon('heart', 'bf-results-keep-icon', keep);
    const words = el('div', 'bf-results-keep-words', keep);
    el('h2', 'bf-results-keep-title', words).textContent = 'YOU KEEP EVERYTHING!';
    el('p', 'bf-results-keep-text', words).textContent = 'All the gold, stuff and XP from this fight are yours.';
  }

  /** One tip for next time, matched to the fight when the header can tell. */
  private drawTip(parent: HTMLElement): void {
    const { header, payouts } = this.options;
    const tip = loseTip({ mode: header.mode, levelId: header.levelId }, payouts);
    const card = el('div', 'bf-results-tip', parent);
    icon(tip.iconName, 'bf-results-tip-icon', card);
    const words = el('div', 'bf-results-tip-words', card);
    el('span', 'bf-results-tip-kicker', words).textContent = 'TIP';
    el('p', 'bf-results-tip-text', words).textContent = tip.text;
  }

  /** A loss that earned nothing still gets a kind word. */
  private drawNothing(): void {
    if (!this.feed) return;
    const node = el('li', 'bf-beat bf-beat-note', this.feed);
    icon('heart', 'bf-beat-icon', node);
    const words = el('div', 'bf-beat-words', node);
    el('h2', 'bf-beat-title', words).textContent = 'KEEP GOING!';
    el('p', 'bf-beat-text', words).textContent = 'Every fight makes you better.';
  }

  /** Adds a beat's card to the feed; returns how to draw it over time. */
  private land(beat: Beat): Playing {
    const feed = this.feed!;
    const node = el('li', `bf-beat bf-beat-${beat.type}`, feed);
    node.style.setProperty('--i', String(feed.childElementCount));
    const playing: Playing = {
      beat,
      node,
      age: 0,
      draw: this.drawer(node, beat),
      starsLeft: beat.type === 'stars' ? beat.kinds.length : 0,
      fitted: false,
      flown: false,
    };
    if (isNewThing(beat)) node.classList.add('bf-beat-big');
    playing.draw(this.calm ? 1 : 0);
    return playing;
  }

  /** The card drawing for each kind of beat. A new kind fails to compile until it is drawn. */
  private drawer(node: HTMLElement, beat: Beat): (t: number) => void {
    switch (beat.type) {
      case 'loot': return this.drawLoot(node, beat);
      case 'xp': return this.drawXp(node, beat);
      case 'mastery': return this.drawMastery(node, beat);
      case 'stars': return this.drawStars(node, beat);
      case 'record': return this.drawRecord(node, beat);
      case 'trophy': return this.drawTrophy(node, beat);
      case 'unlock': return this.drawUnlock(node, beat);
      default: {
        const unknown: never = beat;
        throw new Error(`No drawing for beat ${JSON.stringify(unknown)}`);
      }
    }
  }

  private title(node: HTMLElement, text: string): HTMLElement {
    const words = el('div', 'bf-beat-words', node);
    el('h2', 'bf-beat-title', words).textContent = text;
    return words;
  }

  /** Counters that count up from zero: gold first, then each material. */
  private countRow(parent: HTMLElement, gold: number, materials: Partial<Record<MaterialId, number>>): (t: number) => void {
    const row = el('div', 'bf-beat-counts', parent);
    const parts: { value: HTMLElement; total: number }[] = [];
    const add = (iconName: string, total: number, label: string) => {
      const chip = el('span', 'bf-beat-count', row);
      chip.setAttribute('aria-label', `${label}: ${formatCount(total)}`);
      icon(iconName, 'bf-beat-count-icon', chip);
      const value = el('span', 'bf-beat-count-value', chip);
      value.setAttribute('aria-hidden', 'true');
      parts.push({ value, total });
    };
    if (gold > 0) add('gold', gold, 'Gold');
    for (const id of MATERIAL_IDS) {
      const count = materials[id] ?? 0;
      if (count > 0) add(id, count, MATERIAL_NAMES[id]);
    }
    let shown = -1;
    return (t) => {
      const eased = 1 - (1 - t) ** 3;
      let sum = 0;
      for (const part of parts) {
        const value = Math.round(part.total * eased);
        part.value.textContent = `+${formatCount(value)}`;
        sum += value;
      }
      // A tick, climbing, each time the count goes up while it counts (not when a skip settles it).
      if (shown >= 0 && sum > shown && t < 1) events.emit('ui', { kind: 'tick', step: eased });
      shown = sum;
    };
  }

  private drawLoot(node: HTMLElement, beat: Extract<Beat, { type: 'loot' }>): (t: number) => void {
    const words = this.title(node, this.top?.celebrate ? 'YOU GOT' : 'YOU KEEP');
    return this.countRow(words, beat.gold, beat.materials);
  }

  private drawXp(node: HTMLElement, beat: Extract<Beat, { type: 'xp' }>): (t: number) => void {
    const face = el('img', 'bf-beat-face', node);
    face.alt = '';
    const skin = this.game?.save.skins[beat.characterId];
    photoInto(face, () => characterPortrait(beat.characterId, skin));
    const words = this.title(node, `+${formatCount(beat.amount)} XP`);
    const before = masteryProgress(beat.total - beat.amount);
    const after = masteryProgress(beat.total);
    const label = el('p', 'bf-beat-text', words);
    const track = el('span', 'bf-mastery-track', words);
    const fill = el('span', 'bf-mastery-fill', track);
    const name = characterById(beat.characterId).name.toUpperCase();
    // A level up fills the bar to the top; the level up beat that follows shows the new level.
    const from = before.need === null ? 1 : before.earned / before.need;
    const to = after.level > before.level || after.need === null ? 1 : after.earned / after.need;
    return (t) => {
      const eased = 1 - (1 - t) ** 2;
      fill.style.setProperty('--fill', `${Math.round((from + (to - from) * eased) * 100)}%`);
      label.textContent = `${name} · Level ${before.level} · Fill the bar!`;
    };
  }

  private drawMastery(node: HTMLElement, beat: Extract<Beat, { type: 'mastery' }>): (t: number) => void {
    const badge = el('span', 'bf-mastery-badge bf-beat-badge', node);
    icon('crown', 'bf-mastery-icon', badge);
    el('span', 'bf-mastery-level', badge).textContent = String(beat.level);
    const words = this.title(node, 'LEVEL UP!');
    el('p', 'bf-beat-text', words).textContent = `${characterById(beat.characterId).name.toUpperCase()} is fighter level ${beat.level}!`;
    const counts = beat.gold > 0 || Object.keys(beat.materials).length > 0 ? this.countRow(words, beat.gold, beat.materials) : null;
    for (const prize of beat.prizes) el('p', 'bf-beat-prize', words).textContent = prize;
    return (t) => counts?.(t);
  }

  private drawStars(node: HTMLElement, beat: Extract<Beat, { type: 'stars' }>): (t: number) => void {
    const level = levelById(beat.levelId);
    // The banner beside the feed already names the level.
    this.title(node, beat.kinds.length > 0 ? (beat.kinds.length === 1 ? 'NEW STAR!' : 'NEW STARS!') : 'LEVEL CLEAR!');
    const medal = this.game?.save.medals[String(beat.levelId)];
    const pips = el('div', 'bf-beat-pips', node);
    const goal: Record<StarKind, { iconName: string; text: string }> = {
      clear: { iconName: 'flag', text: 'Win' },
      noKo: { iconName: 'heart', text: 'No lives lost' },
      fast: { iconName: 'clock', text: `Under ${formatClock(parSecondsForLevel(level))}` },
    };
    const landing: { pip: HTMLElement; at: number }[] = [];
    for (const kind of STAR_ORDER) {
      const isNew = beat.kinds.includes(kind);
      const held = Boolean(medal?.[kind]) && !isNew;
      const pip = el('span', `bf-pip${held ? ' bf-pip-on' : ''}`, pips);
      pip.setAttribute('aria-label', `${goal[kind].text}: ${held || isNew ? 'star' : 'no star yet'}`);
      icon(held || isNew ? 'star' : 'starEmpty', 'bf-pip-star', pip);
      const caption = el('span', 'bf-pip-caption', pip);
      icon(goal[kind].iconName, 'bf-pip-goal', caption);
      el('span', 'bf-pip-words', caption).textContent = goal[kind].text;
      if (isNew) landing.push({ pip, at: beat.kinds.indexOf(kind) });
    }
    const span = Math.max(0.2, beatSeconds(beat) - 0.35);
    return (t) => {
      const age = t * span;
      for (const { pip, at } of landing) pip.classList.toggle('bf-pip-land', t >= 1 || age >= at * STAR_GAP);
    };
  }

  private drawRecord(node: HTMLElement, beat: Extract<Beat, { type: 'record' }>): (t: number) => void {
    icon('trophy', 'bf-beat-icon', node);
    const words = this.title(node, 'NEW RECORD!');
    el('p', 'bf-beat-text', words).textContent = beat.text;
    el('p', 'bf-beat-value', words).textContent = beat.value;
    return () => undefined;
  }

  private drawTrophy(node: HTMLElement, beat: Extract<Beat, { type: 'trophy' }>): (t: number) => void {
    icon(beat.iconName, 'bf-beat-icon', node);
    const words = this.title(node, beat.title);
    el('p', 'bf-beat-text', words).textContent = beat.text;
    return beat.gold > 0 ? this.countRow(words, beat.gold, {}) : () => undefined;
  }

  private drawUnlock(node: HTMLElement, beat: Extract<Beat, { type: 'unlock' }>): (t: number) => void {
    const picture = beat.picture;
    if (picture.kind === 'fighter') {
      const face = el('img', 'bf-beat-face', node);
      face.alt = '';
      node.style.setProperty('--card', characterCssColor(characterById(picture.id)));
      photoInto(face, () => characterPortrait(picture.id));
    } else if (picture.kind === 'stage') {
      const plate = el('img', 'bf-beat-plate', node);
      plate.alt = '';
      plate.src = plateUrl(picture.theme, 'far');
    } else {
      icon(picture.name, 'bf-beat-icon', node);
    }
    const words = this.title(node, beat.title);
    el('p', 'bf-beat-text', words).textContent = beat.text;
    return () => undefined;
  }

  exit(): void {
    window.removeEventListener('resize', this.layoutFeed);
    window.removeEventListener('pointerdown', this.onSkipPress, { capture: true });
    window.removeEventListener('keydown', this.onSkipKey, { capture: true });
    window.removeEventListener('click', this.onSkipClick, { capture: true });
    for (const flight of this.flights.splice(0)) flight.cancel();
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.purse = null;
    this.feed = null;
    this.actions = null;
    this.game = null;
  }
}

/** True when a card's words run past its edge or the cards run past the feed's bottom. */
/** Pixels the feed and its cards spill over by, added up; 0 when every card shows whole. */
function spillOf(feed: HTMLElement): number {
  const over = (node: Element): number => {
    const down = node.scrollHeight - node.clientHeight;
    const across = node.scrollWidth - node.clientWidth;
    return (down > 1 ? down : 0) + (across > 1 ? across : 0);
  };
  let spill = over(feed);
  for (const card of feed.children) spill += over(card);
  return spill;
}
