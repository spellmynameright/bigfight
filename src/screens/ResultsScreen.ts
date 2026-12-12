import { equippedDance } from '../../shared/dances';
import { events } from '../core/events';
import { characterById } from '../data/characters';
import { LEVELS, levelById, WORLD_ONE_END } from '../data/levels';
import { stageById } from '../data/stages';
import type { StageTheme } from '../data/types';
import type { FightOutcome } from '../match/outcome';
import type { Game } from '../Game';
import { HELD_PRESS } from '../input/menuKeys';
import { masteryProgress } from '../progress/mastery';
import { plateUrl } from '../stages/plates';
import { parSecondsForLevel, starTotals } from '../progress/medals';
import type { GameModeId, Payout, StarKind } from '../progress/types';
import { characterCssColor } from '../ui/cardColors';
import { el } from '../ui/dom';
import { HUB_MODES } from '../ui/hubModes';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from '../ui/icons';
import { takeLastFrame } from '../ui/lastFrame';
import { fighterIntro } from '../ui/marketIntro';
import { calmMotion, counter, formatClock, formatCount, menuButton, menuRoot } from '../ui/menuKit';
import { MenuStage, type StageAct, type StageFighterOptions } from '../ui/menuStage';
import { modeRoute } from '../ui/modeRoutes';
import { bossPortrait, characterPortrait, photoNow, warmPhoto } from '../ui/portraits';
import {
  beatCall, beatSound, cupPace, levelPace, payoutBeats, SHOW_TIME, showSteps, stepSeconds, type Beat, type BeatSound,
} from '../ui/resultBeats';
import { resultHeadline, type Headline, type ResultSummary } from '../ui/resultHeadline';
import { loseTip } from '../ui/resultsLayout';
import {
  ARRIVE_SECONDS, arrive, bump, coins, countTo, land, LEAST_PEAK, middleOf, pop, ShowClock, travel, waitToArrive, Wipe,
} from '../ui/resultShow';
import { unlockPicture, unlockThumb, warmUnlock } from '../ui/unlockBeat';
import '../ui/results.css';
import { drawRewards, levelRecap } from '../ui/levelRecap';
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
  frames?: number;
  /** What the fight paid, as `applyFight` returned it. */
  payouts: readonly Payout[];
  /** What a score mode's run reached: waves, bosses, road score. */
  outcome?: Pick<FightOutcome, 'wave' | 'bossesBeaten' | 'skillX10'>;
  /** The weapon the fighter held, so they hold it on both sides of the wipe. */
  weaponId?: string;
  onNext?: () => void;
  onRetry?: () => void;
  /** Back to the map (campaign) or the hub (every other mode). */
  onMap: () => void;
  onMarket?: () => void;
}

/** A positive reward reads as a gain even on the first frame of its count. */
function rewardCount(total: number, t: number): number {
  return total > 0 ? 1 + countTo(total - 1, t) : 0;
}

const STAR_ORDER: readonly StarKind[] = ['clear', 'noKo', 'fast'];

/** Louder sounds win when a press lands several beats at once. */
const SOUND_RANK: Record<BeatSound, number> = { reward: 0, medal: 1, trophy: 2, unlock: 3, levelUp: 4 };

/** A loss is kind and quick: its beats hold this share of a win's time. */
const LOSS_PACE = 0.8;

/** The fight's director holds its winner this far (seconds) into the victory move; the results carry on from there. */
const FIGHT_VICTORY_TIME = 1.5;
/** The same move's own raise, which the stage counts from. */
const STAGE_RAISE_TIME = 0.9;

/** Frames between the pieces of one beat leaving, and between a piece leaving and the next arriving. */
const STAGGER = 4 / 60;
/** A press sends the beat on show into its chip this quickly (10 frames). */
const FAST_LEAVE = 10 / 60;
/** How long a loss's tip takes to settle once it has arrived. */
const TIP_SECONDS = 0.9;

/** The chips of the end, in their order: never more than six. */
type ChipKey = 'gold' | 'loot' | 'level' | 'stars' | 'best' | 'trophies' | 'unlocks';

interface Chip {
  key: ChipKey;
  node: HTMLElement;
  shown: boolean;
  value: HTMLElement | null;
}

/** One step of the show: beats that play as one, or a loss's tip, which stays. */
type Step = { kind: 'beats'; beats: Beat[] } | { kind: 'tip' };

/** A piece of a beat, and the chip it travels into when the beat leaves. */
interface Piece {
  node: HTMLElement;
  to: ChipKey;
  /** The new best riding into the stars' chip: its tag shows when it lands. */
  best?: boolean;
}

/** How a step plays inside its box once it has arrived. */
interface Drawing {
  pieces: Piece[];
  /** Each frame on stage, with the seconds since it arrived. */
  play: (age: number) => void;
  /** Everything at its end: counts whole, every star and cup in place. */
  settle: () => void;
  /** Gold this step pays into the purse, and where its coins leave from. */
  gold: number;
  goldFrom?: () => Element | null;
  /** The gold was paid while the beat played (the loot's coins stream to the purse). */
  paid?: () => boolean;
  stays?: boolean;
}

interface OnStage {
  step: Step;
  box: HTMLElement;
  drawing: Drawing;
  at: number;
  hold: number;
  leaving: boolean;
}

/**
 * After a fight. The fight's last picture is wiped away by a slanted band in
 * the fighter's colour, and behind it the fighter already stands large on
 * their plinth, in the same victory pose (or the good-sport bow) the fight
 * left them in. The title lands on the band's trailing edge.
 *
 * Then what the fight paid comes one beat at a time, each alone and large in
 * the beat area, each a picture of its own: coins bursting from the plinth
 * and counting up, one bar of fighter points bursting into every level
 * gained, the stars slamming in, a ribbon for a new best, every trophy as a
 * cup on one shelf, and what opened, as the thing itself. Each beat travels
 * into its chip in one row under the title (never more than six chips), its
 * gold streaming into the purse, and the fighter reacts to every one.
 *
 * The buttons are there, in place, from the first frame. A press anywhere
 * finishes the beat on show; a second lands the rest; a press on a button
 * lands the rest at once and the next press goes on. The pay is in the save
 * before the first beat, so leaving early never loses anything. Losing keeps
 * everything, says so, and ends on one tip for next time.
 */
export class ResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private side: HTMLElement | null = null;
  private spot: HTMLElement | null = null;
  private row: HTMLElement | null = null;
  private actions: HTMLElement | null = null;
  private skipHint: HTMLElement | null = null;
  /** The stage's size the hint was last stood for. */
  private hintAt = '';
  private stage: MenuStage | null = null;
  private stageHost: HTMLElement | null = null;
  private wipe: Wipe | null = null;
  private game: Game | null = null;
  private readonly clock = new ShowClock();
  private calm = false;
  private top: Headline | null = null;
  private beats: Beat[] = [];
  private steps: Step[] = [];
  private index = 0;
  private on: OnStage | null = null;
  private nextAt: number | null = null;
  private endAt = Infinity;
  private flying = 0;
  private presses = 0;
  private finished = false;
  /** When a pointer press skipped: the click it ends in must not press a button drawn under it. */
  private skippedAt = -Infinity;
  /** The perfect call carries the record call after it, so the two never talk over each other. */
  private recordCalled = false;
  private readonly chips = new Map<ChipKey, Chip>();
  /** The purse's number and the gold it shows now (it starts at what the save held before this fight). */
  private purse: HTMLElement | null = null;
  private purseShown = 0;
  private purseFinal = 0;
  /** Gold paid so far this show: the gold chip's number. */
  private goldPaid = 0;
  private unlocksLanded = 0;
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
    const root = menuRoot(game, `bf-results-screen bf-rs ${top.celebrate ? 'bf-results-won' : 'bf-results-lost'}`, this.theme(), header.levelId);
    this.root = root;
    root.style.setProperty('--hero', characterCssColor(fighter));

    // The fighter, large on the left, in the pose the fight left them in.
    const fighterBox = el('section', 'bf-rs-fighter', root);
    fighterBox.setAttribute('aria-hidden', 'true');
    el('div', 'bf-rs-burst', fighterBox);
    this.stageHost = el('div', 'bf-rs-stage', fighterBox);
    // Keep the loadout so the fighter's default props stay stowed through the dance.
    const weaponId = this.options.weaponId ?? null;
    // The room over the head follows the fighter's own height, so a small fighter stands as large as a tall one.
    const tall = fighter.proportions.height / 1.8;
    this.stage = new MenuStage(this.stageHost, { calm: this.calm, span: 1.6, fov: 12, fitStand: true, drawsPast: true, movesInside: true, headRoom: (weaponId ? 0.88 : 0.84) * tall });
    this.wearing = game.save.skins[fighter.id];
    this.fighterOpts = top.celebrate
      ? { pose: 'victory', danceId: equippedDance(game.save), skin: this.wearing, weaponId, ring: true, turn: -0.2, plinth: 0.6, plinthHeight: 0.58, already: true, phase: FIGHT_VICTORY_TIME - STAGE_RAISE_TIME }
      : { pose: 'goodSport', skin: this.wearing, weaponId, ring: true, turn: -0.2, plinth: 0.6, plinthHeight: 0.58, already: true, phase: 1 };
    this.stage.fighter(fighter.id, this.fighterOpts);

    // The right part: purse, title, the chips' row and the beat area.
    const side = el('section', 'bf-rs-side', root);
    this.side = side;
    if (header.mode === 'campaign' && header.levelId !== undefined) {
      this.showLevel(game, root, side, top, header.levelId);
      return;
    }
    const topRow = el('div', 'bf-rs-top', side);
    const purseRow = el('div', 'bf-results-purse', topRow);
    this.beats = payoutBeats(this.options.payouts, (mode) => Boolean(modeRoute(mode)));
    this.steps = showSteps(this.beats).map((beats) => ({ kind: 'beats', beats }));
    if (!top.celebrate) this.steps.push({ kind: 'tip' });
    const totalGold = this.beats.reduce((sum, beat) => sum + goldOf(beat), 0);
    this.purseFinal = game.save.gold;
    this.purseShown = Math.max(0, this.purseFinal - totalGold);
    const purse = counter(purseRow, 'gold', formatCount(this.purseFinal), 'Gold');
    this.purse = purse.querySelector<HTMLElement>('.bf-counter-value');

    const head = this.drawHead(side, top);
    this.row = el('ol', 'bf-rs-chips', side);
    this.row.setAttribute('aria-live', 'polite');
    this.buildChips(totalGold);
    this.spot = el('div', 'bf-rs-spot', side);
    // On the front of the plinth, where no beat reaches (see placeHint).
    this.skipHint = el('p', 'bf-results-skip', fighterBox);
    this.skipHint.textContent = 'Tap to skip';

    // The buttons are there, in their place, from the first frame: a press on
    // one while the pay is still showing finishes the show at once, and the
    // next press goes on.
    this.actions = el('div', 'bf-results-actions', root);
    this.drawActions();

    // Every size is final before the first frame: nothing moves later because something arrived.
    this.fit(head);
    if (this.purse) {
      this.purse.style.minWidth = `${this.purse.offsetWidth}px`;
      this.purse.textContent = formatCount(this.purseShown);
    }
    for (const beat of this.beats) this.warm(beat);

    // The fight's last picture, wiped away; the title lands on the band's trailing edge.
    const last = takeLastFrame();
    let landAt = 0.08;
    if (last) {
      this.wipe = new Wipe(root, last, SHOW_TIME.wipe, this.calm);
      const box = head.firstElementChild?.getBoundingClientRect();
      if (box && !this.calm) landAt = Wipe.passes(box.left + box.width / 2, box.top + box.height / 2, innerWidth, innerHeight, SHOW_TIME.wipe);
      events.emit('ui', { kind: 'card' });
    }
    const pieces = [...head.children] as HTMLElement[];
    pieces.forEach((piece, i) => {
      if (i === 0) land(this.clock, piece, landAt, { calm: this.calm });
      else arrive(this.clock, piece, landAt + 0.12 + (i - 1) * 0.1, { calm: this.calm, rise: 10 });
    });
    this.nextAt = this.steps.length > 0 ? SHOW_TIME.first : null;
    if (this.steps.length === 0) this.endAt = SHOW_TIME.first;

    // While the show plays, confirm and back (keys and pad) finish it; they never press a button.
    root.dataset.holdKeys = '';
    root.addEventListener(HELD_PRESS, this.onHeldPress);
    window.addEventListener('resize', this.onWindowSize);
    window.addEventListener('pointerdown', this.onSkipPress, { capture: true });
    window.addEventListener('keydown', this.onSkipKey, { capture: true });
    window.addEventListener('click', this.onSkipClick, { capture: true });
    events.emit('music', { mood: header.won ? 'victory' : 'defeat' });
  }

  /** Level prizes stay under the score until the player chooses a destination. */
  private showLevel(game: Game, root: HTMLElement, side: HTMLElement, top: Headline, id: number): void {
    this.finished = true;
    root.classList.add('bf-level-end');
    side.classList.add('bf-recap');
    const recap = levelRecap(this.options.payouts);
    this.beats = recap.beats;
    const wallet = el('div', 'bf-results-purse bf-recap-wallet', root);
    counter(wallet, 'gold', formatCount(game.save.gold), 'Gold');
    const header = el('header', 'bf-recap-heading', side);
    el('div', 'bf-recap-location', header).textContent = `Level ${id} · ${levelById(id).name}`;
    const title = el('h1', 'bf-results-title', header);
    title.textContent = top.title;
    const score = el('div', 'bf-recap-score', header);
    if (top.celebrate) {
      const stars = el('span', 'bf-recap-stars', score);
      const held = game.save.medals[String(id)];
      stars.setAttribute('aria-label', STAR_ORDER.filter(k => held?.[k]).length + ' of 3 level stars');
      for (const kind of STAR_ORDER) icon(held?.[kind] ? 'star' : 'starEmpty', '', stars);
      this.stage?.dance(this.fighterOpts.danceId!, true);
    } else {
      el('span', 'bf-results-keep', score).textContent = 'You keep your loot!';
    }
    const record = recap.beats.find(b => b.type === 'record' && b.name === 'time');
    const frames = this.options.frames;
    if (frames || record?.type === 'record') {
      const timer = el('span', 'bf-recap-time', score);
      icon('clock', '', timer);
      el('span', '', timer).textContent = record?.type === 'record' ? 'New best ' + record.value : formatClock((frames ?? 0) / 60);
    }
    drawRewards(side, recap, this.fighterId, fighterIntro(game, root, this.stage!, true));
    this.spot = el('div', 'bf-recap-footer', top.celebrate ? root.querySelector<HTMLElement>('.bf-rs-fighter')! : side);
    if (top.celebrate) this.showNextLevel();
    else this.tip(this.spot);
    this.actions = el('div', 'bf-results-actions', root);
    this.drawActions();
    const last = takeLastFrame();
    if (last) this.wipe = new Wipe(root, last, SHOW_TIME.wipe, this.calm);
    land(this.clock, title, 0.06, { calm: this.calm });
    events.emit('music', { mood: top.celebrate ? 'victory' : 'defeat' });
    const stars = recap.beats.find(b => b.type === 'stars');
    const call = (stars && beatCall(stars, recap.beats, false)) || (record && beatCall(record, [], false));
    if (call) events.emit('announce', call.follow ? { id: call.id, follow: call.follow } : { id: call.id });
    events.emit('ui', { kind: recap.prizes.length ? 'unlock' : recap.level ? 'levelUp' : stars ? 'medal' : 'reward' });
  }

  private theme(): StageTheme {
    const { header } = this.options;
    if (header.levelId !== undefined) return stageById(levelById(header.levelId).stageId).theme;
    return HUB_MODES.find((mode) => mode.id === header.mode)?.theme ?? 'finale';
  }

  /** The title and what the run reached; a loss also says it keeps everything. Each line arrives in turn. */
  private drawHead(parent: HTMLElement, top: Headline): HTMLElement {
    const head = el('header', 'bf-rs-head', parent);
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
    }
    return head;
  }

  /**
   * Sizes everything once, before the first frame: the title to the width it
   * has, the chips to one row, and every number that counts to the room its
   * last value needs.
   */
  private fit(head: HTMLElement): void {
    const title = head.querySelector<HTMLElement>('.bf-results-title');
    const side = this.side;
    if (title && side) {
      title.style.fontSize = '';
      // On a phone the purse sits at the end of the title's line: the title fits beside it.
      const purse = side.querySelector<HTMLElement>('.bf-rs-top');
      const beside = purse !== null && getComputedStyle(purse).position === 'absolute';
      const room = side.clientWidth - (beside ? purse.offsetWidth + 10 : 0);
      title.style.maxWidth = beside ? `${room}px` : '';
      const wide = title.scrollWidth;
      if (wide > room && wide > 0) title.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(title).fontSize) * (room / wide) * 0.98)}px`;
    }
    const row = this.row;
    if (row) {
      row.style.removeProperty('--rs-chip-fit');
      for (const chip of this.chips.values()) if (chip.value) chip.value.style.minWidth = '';
      let size = Math.round(parseFloat(getComputedStyle(row).fontSize)) || 20;
      while (size > 11 && row.scrollWidth > row.clientWidth + 1) {
        size -= 1;
        row.style.setProperty('--rs-chip-fit', `${size}px`);
      }
      for (const chip of this.chips.values()) if (chip.value) chip.value.style.minWidth = `${chip.value.offsetWidth}px`;
    }
  }

  update(_game: Game, dt: number): void {
    this.clock.update(dt);
    this.wipe?.draw(this.clock.now);
    this.stage?.update(dt);
    this.placeHint();
    this.advance();
  }

  /** Stands the hint to skip on the front of the plinth, once per size of the stage. */
  private placeHint(): void {
    const hint = this.skipHint;
    const host = this.stageHost;
    if (!hint || !host || !this.stage) return;
    const size = `${host.clientWidth}x${host.clientHeight}`;
    if (size === this.hintAt) return;
    const front = this.stage.plinthFront();
    if (!front) return;
    this.hintAt = size;
    hint.style.setProperty('--x', `${host.offsetLeft + front.x}px`);
    hint.style.setProperty('--y', `${host.offsetTop + front.y}px`);
  }

  render(): void {
    this.stage?.render();
  }

  private readonly onWindowSize = (): void => {
    const head = this.side?.querySelector<HTMLElement>('.bf-rs-head');
    if (head) this.fit(head);
  };

  /** The show's own clock moves it on: a beat leaves when its time is up, the next arrives, the end comes. */
  private advance(): void {
    if (this.finished) return;
    const now = this.clock.now;
    const on = this.on;
    if (on && !on.leaving) {
      on.drawing.play(Math.min(now - on.at, on.hold));
      if (now - on.at >= on.hold && !on.drawing.stays) this.leave(on, false);
    }
    if (this.nextAt !== null && now >= this.nextAt) {
      this.nextAt = null;
      this.arriveNext();
    }
    if (this.index >= this.steps.length && this.nextAt === null && this.flying === 0 && now >= this.endAt) this.end([], this.presses > 0);
  }

  private arriveNext(): void {
    const step = this.steps[this.index];
    if (!step || !this.spot) return;
    this.index += 1;
    const box = el('div', `bf-rs-beat bf-rs-beat-${stepKind(step)}`, this.spot);
    box.dataset.beat = stepKind(step);
    box.dataset.piece = `beat-${this.index}`;
    const drawing = this.draw(step, box);
    const at = this.clock.now;
    const pace = this.top?.celebrate ? 1 : LOSS_PACE;
    const hold = step.kind === 'tip' ? TIP_SECONDS : stepSeconds(step.beats) * pace;
    this.on = { step, box, drawing, at, hold, leaving: false };
    arrive(this.clock, box, at, { calm: this.calm, rise: 14, peak: this.roomToSwell(box) });
    if (step.kind === 'beats') {
      const sound = stepSound(step.beats);
      if (sound) events.emit('ui', { kind: sound });
      for (const beat of step.beats) this.announce(beat);
      // Each beat lands with the fighter in their own look: a new look is tried on for its own beat only.
      if (!step.beats.some((beat) => beat.type === 'unlock' && beat.picture.kind === 'look')) this.dress(this.game?.save.skins[this.fighterId]);
    }
    this.react(step);
    drawing.play(0);
    if (drawing.stays) {
      this.endAt = at + ARRIVE_SECONDS + 0.05;
      this.nextAt = null;
    }
  }

  /**
   * How far a beat may swell as it arrives (about the middle of its area)
   * before it reaches the chips above it or the buttons below: a tall beat
   * swells less, never under LEAST_PEAK.
   */
  private roomToSwell(box: HTMLElement): number {
    const area = box.getBoundingClientRect();
    let top = Infinity;
    let bottom = -Infinity;
    for (const child of Array.from(box.children)) {
      const rect = child.getBoundingClientRect();
      if (rect.height === 0) continue;
      top = Math.min(top, rect.top);
      bottom = Math.max(bottom, rect.bottom);
    }
    if (!Number.isFinite(top)) return 1.1;
    const middle = area.top + area.height / 2;
    const ceiling = (this.row?.getBoundingClientRect().bottom ?? area.top) + 3;
    const floor = (this.actions?.getBoundingClientRect().top ?? area.bottom) - 3;
    const up = middle - top > 1 ? (middle - ceiling) / (middle - top) : Infinity;
    const down = bottom - middle > 1 ? (floor - middle) / (bottom - middle) : Infinity;
    return Math.max(LEAST_PEAK, Math.min(1.1, up, down));
  }

  /** The beat on show travels into its chips: its gold streams to the purse, the next beat comes. */
  private leave(on: OnStage, fast: boolean): void {
    on.leaving = true;
    on.drawing.settle();
    this.pay(on, false);
    const now = this.clock.now;
    let left = on.drawing.pieces.length;
    on.drawing.pieces.forEach((piece, i) => {
      const chip = this.chips.get(piece.to);
      if (!chip) {
        left -= 1;
        return;
      }
      this.flying += 1;
      piece.node.dataset.leaves = piece.to;
      travel(this.clock, piece.node, chip.node, now + i * STAGGER, fast ? FAST_LEAVE : SHOW_TIME.leave, this.calm, () => {
        this.flying -= 1;
        piece.node.style.visibility = 'hidden';
        this.landChip(piece.to, piece.best);
        left -= 1;
        if (left <= 0) on.box.remove();
      });
    });
    if (left <= 0) on.box.remove();
    if (this.on === on) this.on = null;
    const last = (on.drawing.pieces.length - 1) * STAGGER;
    if (this.index < this.steps.length) this.nextAt = now + (this.calm ? 4 / 60 : fast ? last + 3 / 60 : last + SHOW_TIME.gap - STAGGER);
    else this.endAt = now + last + (fast ? FAST_LEAVE : SHOW_TIME.leave) + SHOW_TIME.pop;
  }

  /** A chip takes what travelled into it: it pops in the first time, swells after. */
  private landChip(key: ChipKey, best = false): void {
    const chip = this.chips.get(key);
    if (!chip) return;
    if (key === 'unlocks' && chip.value) {
      this.unlocksLanded = Math.min(this.unlocksLanded + 1, Number(chip.node.dataset.count ?? 1));
      chip.value.textContent = String(this.unlocksLanded);
    }
    if (key === 'stars' && best) chip.node.querySelector('.bf-rs-chip-tag-waiting')?.classList.remove('bf-rs-chip-tag-waiting');
    if (key === 'gold' && chip.value) chip.value.textContent = `+${formatCount(this.goldPaid)}`;
    if (!chip.shown) {
      chip.shown = true;
      chip.node.classList.remove('bf-rs-chip-waiting');
      pop(this.clock, chip.node, this.clock.now, this.calm);
    } else bump(this.clock, chip.node, this.clock.now, this.calm, 1.1);
  }

  /** A step's gold goes into the purse: as coins from where it shows, or at once. */
  private pay(on: OnStage, instant: boolean): void {
    const drawing = on.drawing;
    if (drawing.gold <= 0 || drawing.paid?.()) return;
    this.payGold(drawing.gold, instant ? null : drawing.goldFrom?.() ?? null, on.step);
  }

  private payGold(gold: number, from: Element | null, step: Step): void {
    const purse = this.purse;
    const root = this.root;
    if (gold <= 0 || !purse || !root) return;
    const shown = this.purseShown;
    const target = this.purseShown + gold;
    this.purseShown = target;
    this.goldPaid += gold;
    const goldChip = this.chips.get('gold');
    const fromLoot = step.kind === 'beats' && step.beats[0]?.type === 'loot';
    const settleChip = () => {
      if (!goldChip) return;
      if (goldChip.shown || !fromLoot) this.landChip('gold');
    };
    const to = purse.closest('.bf-counter')?.querySelector('.bf-counter-icon') ?? purse;
    if (this.calm || !from) {
      purse.textContent = formatCount(target);
      settleChip();
      return;
    }
    const box = root.getBoundingClientRect();
    const start = middleOf(from.getBoundingClientRect(), box);
    const end = middleOf(to.getBoundingClientRect(), box);
    const size = Math.max(18, to.getBoundingClientRect().height);
    const counterNode = purse.closest<HTMLElement>('.bf-counter') ?? purse;
    coins(this.clock, root, () => icon('gold'), start, end, {
      at: this.clock.now,
      count: 6,
      seconds: 0.4,
      size,
      spread: size * 0.5,
      lift: size * 1.5,
      landed: (i) => {
        if (i !== 0) return;
        events.emit('ui', { kind: 'buy' });
        bump(this.clock, counterNode, this.clock.now, this.calm, 1.18);
        this.clock.add(this.clock.now, 0.3, (t) => {
          purse.textContent = formatCount(shown + countTo(gold, t));
        });
        settleChip();
      },
    });
  }

  /** Every beat is in its chip: the fighter dances and the buttons are all that is left to press. */
  private end(skipped: readonly Step[], pressed: boolean): void {
    if (this.finished) return;
    this.finished = true;
    if (this.row) this.row.dataset.done = '';
    this.purseShown = this.purseFinal;
    if (this.purse) this.purse.textContent = formatCount(this.purseFinal);
    if (pressed && skipped.length > 0) {
      let loudest: BeatSound | null = null;
      for (const step of skipped) {
        if (step.kind !== 'beats') continue;
        for (const beat of step.beats) {
          const sound = beat.type === 'stars' && beat.kinds.length > 0 ? 'medal' : beat.type === 'mastery' ? 'levelUp' : beatSound(beat);
          if (sound && (!loudest || SOUND_RANK[sound] > SOUND_RANK[loudest])) loudest = sound;
        }
      }
      if (loudest) events.emit('ui', { kind: loudest });
    }
    this.dress(this.game?.save.skins[this.fighterId]);
    if (this.top?.celebrate) this.stage?.dance(this.fighterOpts.danceId!, true);
    // The hint has nothing left to skip: it sinks away over 12 frames.
    const hint = this.skipHint;
    this.skipHint = null;
    if (hint) {
      this.clock.add(this.clock.now, 12 / 60, (t) => {
        hint.style.opacity = String(1 - t);
        if (!this.calm) hint.style.transform = `translateY(${(t * t * 12).toFixed(2)}px)`;
      }, () => hint.remove());
    }
    if (this.root) delete this.root.dataset.holdKeys;
  }

  /** Preview the next destination below the prizes. */
  private showNextLevel(): void {
    const { header, onNext } = this.options;
    if (!this.spot || !this.game || header.mode !== 'campaign' || !header.won || header.levelId === undefined) return;
    const nextId = header.levelId + 1;
    const next = LEVELS.find((level) => level.id === nextId);
    if (next && !onNext) return;
    const card = el('div', 'bf-rs-next', this.spot);
    const stage = stageById((next ?? levelById(header.levelId)).stageId);
    card.style.backgroundImage = `url("${plateUrl(stage.theme, 'card', next?.id ?? header.levelId)}")`;
    const words = el('div', 'bf-rs-next-words', card);
    if (next) {
      el('span', '', words).textContent = header.levelId === WORLD_ONE_END
        ? 'World 2 · Starfall Isles' : `Up next · Level ${next.id}${next.bossId ? ' · Boss fight' : ''}`;
      el('strong', '', words).textContent = next.name;
      const bossId = next.bossId;
      if (bossId) {
        const boss = el('img', '', card);
        boss.alt = '';
        photoNow(boss, () => bossPortrait(bossId));
      }
    } else {
      const { earned, possible } = starTotals(this.game.save);
      el('span', '', words).textContent = 'Campaign complete';
      el('strong', '', words).textContent = `${earned} of ${possible} stars`;
    }

  }

  /** A press: the first finishes the beat on show (it goes into its chip at once), the second lands the rest. */
  private press(): void {
    if (this.finished) return;
    this.presses += 1;
    if (this.presses >= 2) {
      this.skipAll();
      return;
    }
    const on = this.on;
    if (on && !on.leaving && !on.drawing.stays) this.leave(on, true);
    else if (this.nextAt !== null) this.nextAt = this.clock.now;
  }

  /** Every beat left goes straight into its chip; the screen plays one sound for them. */
  private skipAll(): void {
    if (this.finished) return;
    this.presses = Math.max(this.presses, 2);
    this.wipe?.end();
    const on = this.on;
    if (on && !on.leaving && !on.drawing.stays) {
      on.drawing.settle();
      this.pay(on, true);
      on.leaving = true;
      on.box.remove();
      for (const piece of on.drawing.pieces) this.landChip(piece.to, piece.best);
      this.on = null;
    }
    this.clock.finishAll();
    const skipped: Step[] = [];
    while (this.index < this.steps.length) {
      const step = this.steps[this.index]!;
      this.index += 1;
      skipped.push(step);
      if (step.kind === 'tip') {
        // The tip stays: it is drawn in place, whole.
        const box = el('div', 'bf-rs-beat bf-rs-beat-tip', this.spot ?? undefined);
        box.dataset.beat = 'tip';
        this.draw(step, box).settle();
        continue;
      }
      const gold = step.beats.reduce((sum, beat) => sum + goldOf(beat), 0);
      this.payGold(gold, null, step);
      const best = step.beats.some((beat) => beat.type === 'record');
      for (const key of chipKeys(step.beats, this.hasStars())) this.landChip(key, best);
    }
    this.clock.finishAll();
    this.nextAt = null;
    this.end(skipped, true);
  }

  private hasStars(): boolean {
    return this.beats.some((beat) => beat.type === 'stars');
  }

  private readonly onSkipPress = (event: PointerEvent): void => {
    if (this.finished || !this.game) return;
    this.skippedAt = performance.now();
    event.preventDefault();
    // A press on a button finishes the pay at once (the click it makes is
    // swallowed); a press anywhere else moves the show on by one beat.
    if (event.target instanceof Element && event.target.closest('.bf-results-actions button')) this.skipAll();
    else this.press();
  };

  /** Confirm or back from the keys or a pad while the show plays: it finishes at once. */
  private readonly onHeldPress = (): void => {
    if (this.finished || !this.game) return;
    this.skipAll();
  };

  private readonly onSkipKey = (event: KeyboardEvent): void => {
    if (this.finished || !this.game || event.repeat) return;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.press();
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
      menuButton(header.levelId === WORLD_ONE_END ? 'WORLD 2 ▶' : 'NEXT LEVEL ▶', go(onNext), { tone: 'go', size: 'xl', parent: actions, className: 'bf-results-next' }).dataset.menuFirst = '';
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

  /** Pictures a beat will show are taken ahead, so each is there the frame its beat lands. */
  private warm(beat: Beat): void {
    if (beat.type === 'unlock') warmUnlock(beat.picture, this.fighterId);
    if (beat.type === 'xp' || beat.type === 'mastery') warmPhoto(() => characterPortrait(beat.characterId, this.game?.save.skins[beat.characterId]));
  }

  /** Puts the fighter on the stage again in a look of their own, carrying on from the same moment. */
  private dress(skin: string | undefined): void {
    if (!this.stage || skin === this.wearing) return;
    this.wearing = skin;
    this.stage.fighter(this.fighterId, { ...this.fighterOpts, skin });
  }

  /** The fighter answers every beat as it lands, blending into a move of its own. */
  private react(step: Step): void {
    const play = (move: StageAct, seconds?: number) => this.stage?.play(move, 0, seconds);
    if (step.kind === 'tip') {
      play('hop', 0.6);
      return;
    }
    switch (step.beats[0]!.type) {
      case 'loot': play('cheer', 1.1); break;
      case 'xp': play('cheer', 1.1); break;
      case 'mastery': play('dance', stepSeconds(step.beats)); break;
      // Hops on the spot while the stars slam in.
      case 'stars': play('hop', stepSeconds(step.beats)); break;
      case 'record': play('cheer', 0.9); break;
      case 'trophy': play('dance', stepSeconds(step.beats) + 0.2); break;
      case 'unlock': play('cheer', 1.4); break;
    }
  }

  private announce(beat: Beat): void {
    const call = beatCall(beat, this.beats.slice(this.beats.indexOf(beat) + 1), this.recordCalled);
    if (!call) return;
    this.recordCalled = call.recordCalled;
    events.emit('announce', call.follow ? { id: call.id, follow: call.follow } : { id: call.id });
  }

  // ---- the chips ----

  /** Every chip of the end, in its slot from the start, unseen until its beat lands in it. */
  private buildChips(totalGold: number): void {
    const row = this.row;
    if (!row) return;
    const beats = this.beats;
    const add = (key: ChipKey, label: string): Chip => {
      const node = el('li', `bf-rs-chip bf-rs-chip-${key}${this.calm ? '' : ' bf-rs-chip-waiting'}`, row);
      node.dataset.chip = key;
      node.setAttribute('aria-label', label);
      const chip: Chip = { key, node, shown: this.calm, value: null };
      this.chips.set(key, chip);
      return chip;
    };
    const value = (chip: Chip, text: string) => {
      chip.value = el('span', 'bf-rs-chip-value', chip.node);
      chip.value.textContent = text;
    };
    if (totalGold > 0) {
      const chip = add('gold', `${formatCount(totalGold)} gold`);
      icon('gold', 'bf-rs-chip-icon', chip.node);
      value(chip, `+${formatCount(totalGold)}`);
    }
    const materials = new Map<string, number>();
    for (const beat of beats) {
      if (beat.type !== 'loot' && beat.type !== 'mastery') continue;
      for (const id of MATERIAL_IDS) if ((beat.materials[id] ?? 0) > 0) materials.set(id, (materials.get(id) ?? 0) + beat.materials[id]!);
    }
    if (materials.size > 0) {
      const count = [...materials.values()].reduce((sum, n) => sum + n, 0);
      const chip = add('loot', [...materials].map(([id, n]) => `${n} ${MATERIAL_NAMES[id as keyof typeof MATERIAL_NAMES]}`).join(', '));
      const stack = el('span', 'bf-rs-chip-stack', chip.node);
      for (const id of [...materials.keys()].slice(0, 3)) icon(id, 'bf-rs-chip-icon', stack);
      value(chip, `+${count}`);
    }
    const level = beats.find((beat) => beat.type === 'mastery') ?? beats.find((beat) => beat.type === 'xp');
    if (level && (level.type === 'mastery' || level.type === 'xp')) {
      const words = level.type === 'mastery' ? `Fighter level ${level.level}` : `${formatCount(level.amount)} fighter points`;
      const chip = add('level', words);
      const face = el('img', 'bf-rs-chip-face', chip.node);
      face.alt = '';
      photoNow(face, () => characterPortrait(level.characterId, this.game?.save.skins[level.characterId]));
      value(chip, level.type === 'mastery' ? `LV ${level.level}` : `+${formatCount(level.amount)} XP`);
    }
    const stars = beats.find((beat) => beat.type === 'stars');
    const record = beats.find((beat) => beat.type === 'record');
    if (stars && stars.type === 'stars') {
      const medal = this.game?.save.medals[String(stars.levelId)];
      const held = STAR_ORDER.filter((kind) => Boolean(medal?.[kind]) || stars.kinds.includes(kind));
      const chip = add('stars', `${held.length} of 3 stars${record && record.type === 'record' ? `, new best ${record.value}` : ''}`);
      chip.node.classList.add('bf-show-chip-stars');
      for (const kind of STAR_ORDER) icon(held.includes(kind) ? 'star' : 'starEmpty', `bf-rs-chip-star${held.includes(kind) ? '' : ' bf-rs-chip-star-off'}`, chip.node);
      if (record) el('span', `bf-rs-chip-tag${this.calm ? '' : ' bf-rs-chip-tag-waiting'}`, chip.node).textContent = 'BEST';
    } else if (record && record.type === 'record') {
      const chip = add('best', `New best: ${record.text}, ${record.value}`);
      icon(record.name === 'time' || record.name === 'bossRushTime' ? 'clock' : 'trophy', 'bf-rs-chip-icon', chip.node);
      value(chip, record.value);
    }
    const trophies = beats.filter((beat) => beat.type === 'trophy');
    if (trophies.length > 0) {
      const chip = add('trophies', `${trophies.length} ${trophies.length === 1 ? 'trophy' : 'trophies'}`);
      icon('trophy', 'bf-rs-chip-icon', chip.node);
      value(chip, String(trophies.length));
    }
    const unlocks = beats.filter((beat) => beat.type === 'unlock');
    const first = unlocks[0];
    if (first && first.type === 'unlock') {
      const chip = add('unlocks', `${unlocks.length} new ${unlocks.length === 1 ? 'thing' : 'things'} to play with`);
      chip.node.dataset.count = String(unlocks.length);
      unlockThumb(chip.node, first.picture, this.fighterId);
      value(chip, String(unlocks.length));
    }
  }

  // ---- the beats ----

  /** The drawing for each step. A new kind of beat fails to compile until it is drawn. */
  private draw(step: Step, box: HTMLElement): Drawing {
    if (step.kind === 'tip') return this.tip(box);
    const beat = step.beats[0]!;
    switch (beat.type) {
      case 'loot': return this.loot(beat, box);
      case 'xp':
      case 'mastery': return this.levels(beat, box);
      case 'stars': return this.stars(beat, box);
      case 'record': return this.record(beat, box);
      case 'trophy': return this.trophies(step.beats as Extract<Beat, { type: 'trophy' }>[], box);
      case 'unlock': return this.unlocks(step.beats as Extract<Beat, { type: 'unlock' }>[], box);
      default: {
        const unknown: never = beat;
        throw new Error(`No drawing for beat ${JSON.stringify(unknown)}`);
      }
    }
  }

  /**
   * The loot: coins burst up from the plinth into one big number that counts
   * up, then stream into the purse; the materials count up under it.
   */
  private loot(beat: Extract<Beat, { type: 'loot' }>, box: HTMLElement): Drawing {
    const pieces: Piece[] = [];
    const main = el('div', 'bf-rs-piece', box);
    main.dataset.piece = 'loot-gold';
    el('h2', 'bf-rs-title', main).textContent = this.top?.celebrate ? 'YOU GOT' : 'YOU KEEP IT ALL!';
    let count: (t: number) => void = () => undefined;
    let coinIcon: Element | null = null;
    if (beat.gold > 0) {
      const big = bigNumber(main, 'gold', beat.gold, 'Gold');
      count = big.count;
      coinIcon = big.icon;
    }
    pieces.push({ node: main, to: beat.gold > 0 ? 'gold' : 'loot' });
    const parts = MATERIAL_IDS.filter((id) => (beat.materials[id] ?? 0) > 0);
    const counts: ((t: number) => void)[] = [];
    if (parts.length > 0) {
      const row = el('div', 'bf-rs-parts', box);
      row.dataset.piece = 'loot-parts';
      for (const id of parts) counts.push(smallCount(row, id, beat.materials[id]!, MATERIAL_NAMES[id]));
      pieces.push({ node: row, to: 'loot' });
    }
    let burst = false;
    let paid = false;
    let shown = -1;
    const total = beat.gold + parts.reduce((sum, id) => sum + beat.materials[id]!, 0);
    const show = (t: number, quiet: boolean) => {
      count(t);
      for (const each of counts) each(t);
      const sum = countTo(total, t);
      // A tick, climbing, each time the count goes up while it counts.
      if (!quiet && shown >= 0 && sum > shown && t < 1) events.emit('ui', { kind: 'tick', step: t });
      shown = sum;
    };
    const drawing: Drawing = {
      pieces,
      gold: beat.gold,
      goldFrom: () => coinIcon,
      paid: () => paid,
      play: (age) => {
        if (!burst && age >= 0.03 && coinIcon) {
          burst = true;
          this.burstFromPlinth(coinIcon);
        }
        show((age - 0.12) / 0.45, false);
        if (!paid && age >= 0.6) {
          paid = true;
          this.payGold(beat.gold, coinIcon, { kind: 'beats', beats: [beat] });
        }
      },
      settle: () => {
        show(1, true);
        if (!paid) {
          paid = true;
          this.payGold(beat.gold, null, { kind: 'beats', beats: [beat] });
        }
      },
    };
    show(0, true);
    return drawing;
  }

  /** Coins burst up out of the plinth into the loot's big number. */
  private burstFromPlinth(target: Element): void {
    const root = this.root;
    const stage = this.stage;
    const host = this.stageHost;
    if (this.calm || !root || !stage || !host) return;
    const plinth = stage.project(0, 0.05, 0.6);
    if (!plinth) return;
    const box = root.getBoundingClientRect();
    const hostBox = host.getBoundingClientRect();
    const from = { x: hostBox.left + plinth.x - box.left, y: hostBox.top + plinth.y - box.top };
    const to = middleOf(target.getBoundingClientRect(), box);
    const size = Math.max(18, target.getBoundingClientRect().height * 0.7);
    coins(this.clock, root, () => icon('gold'), from, to, { at: this.clock.now, count: 8, seconds: 0.42, size, spread: size * 0.9, lift: size * 2.2 });
  }

  /**
   * Fighter points: one big bar fills; when it is full it bursts, the level
   * number flips and that level's gifts land under it; for every further
   * level it fills and bursts again, all in one beat, then settles at the
   * points the fighter has now.
   */
  private levels(beat: Extract<Beat, { type: 'xp' | 'mastery' }>, box: HTMLElement): Drawing {
    const characterId = beat.characterId;
    const xp = beat.type === 'xp' ? { amount: beat.amount, total: beat.total } : beat.xp;
    const steps = beat.type === 'mastery' ? beat.steps : [];
    const before = xp ? masteryProgress(xp.total - xp.amount) : null;
    const after = xp ? masteryProgress(xp.total) : null;
    const fraction = (p: ReturnType<typeof masteryProgress> | null) => (!p || p.need === null ? 1 : p.earned / p.need);
    const from = fraction(before);
    const end = steps.length > 0 ? (after && after.level === steps[steps.length - 1]!.level ? fraction(after) : 0) : fraction(after);
    const startLevel = steps.length > 0 ? Math.max(1, steps[0]!.level - 1) : (after?.level ?? 1);
    const fill = xp && steps.length > 0 ? SHOW_TIME.fill : 0;
    const per = levelPace(steps.length);

    const piece = el('div', 'bf-rs-piece bf-rs-piece-wide', box);
    piece.dataset.piece = 'level';
    const title = el('h2', 'bf-rs-title', piece);
    title.textContent = steps.length > 0 && !xp ? 'LEVEL UP!' : 'FIGHTER POINTS';
    const line = el('div', 'bf-rs-level', piece);
    const face = el('img', 'bf-rs-level-face', line);
    face.alt = '';
    photoNow(face, () => characterPortrait(characterId, this.game?.save.skins[characterId]));
    const number = el('p', 'bf-rs-num', line);
    number.setAttribute('aria-label', `${characterById(characterId).name}: level ${steps.length > 0 ? steps[steps.length - 1]!.level : startLevel}`);
    el('span', '', number).textContent = 'LEVEL ';
    const flip = el('span', 'bf-rs-flip', number);
    flip.textContent = String(startLevel);
    const bar = el('div', 'bf-rs-bar', piece);
    const barFill = el('div', 'bf-rs-bar-fill', bar);
    const flash = el('div', 'bf-rs-bar-flash', bar);
    // The points count up inside the bar they fill.
    const points = el('span', 'bf-rs-xp', bar);
    const amount = xp?.amount ?? 0;
    points.textContent = xp ? `+${formatCount(amount)} XP` : '';
    const setBar = (f: number) => barFill.style.setProperty('--fill', Math.max(0, Math.min(1, f)).toFixed(4));
    setBar(from);
    // Every gift has its place under the bar from the start, so landing one moves nothing.
    const gifts = el('ul', 'bf-rs-gifts', piece);
    const giftsOf: HTMLElement[][] = steps.map((step, i) => stepPrizes(step).map((words, k) => {
      const gift = el('li', 'bf-rs-gift', gifts);
      gift.dataset.piece = `gift-${i}-${k}`;
      gift.textContent = words;
      waitToArrive(gift);
      return gift;
    }));
    let burst = -1;
    const flipTo = (level: number, quiet: boolean) => {
      flip.textContent = String(level);
      if (this.calm || quiet) return;
      this.clock.add(this.clock.now, 0.2, (t) => {
        flip.style.transform = t >= 1 ? '' : `scaleY(${(0.2 + 0.8 * t + 0.25 * Math.sin(Math.PI * t)).toFixed(3)})`;
      });
      this.clock.add(this.clock.now, 0.28, (t) => {
        flash.style.opacity = t >= 1 ? '0' : String(0.85 * (1 - t));
      });
    };
    const reach = (i: number, quiet: boolean) => {
      while (burst < i) {
        burst += 1;
        const step = steps[burst]!;
        if (burst === 0) title.textContent = 'LEVEL UP!';
        flipTo(step.level, quiet);
        giftsOf[burst]!.forEach((gift, k) => {
          if (quiet) gift.style.opacity = '';
          else arrive(this.clock, gift, this.clock.now + (k + 1) * STAGGER, { calm: this.calm, rise: 8 });
        });
        if (step.skinId) this.dress(step.skinId);
        if (!quiet) {
          // Without fighter points the first level up sounds as the beat lands (its own sound).
          if (burst > 0 || xp) events.emit('ui', { kind: 'levelUp' });
          this.stage?.play('cheer', 0, Math.max(0.6, per + 0.2));
        }
      }
    };
    const show = (age: number, quiet: boolean) => {
      if (steps.length === 0) {
        const t = Math.min(1, age / 0.6);
        if (xp) points.textContent = `+${formatCount(rewardCount(amount, t))} XP`;
        setBar(from + (end - from) * (1 - (1 - t) ** 2));
        return;
      }
      if (age < fill) {
        const t = age / fill;
        if (xp) points.textContent = `+${formatCount(rewardCount(amount, t))} XP`;
        setBar(from + (1 - from) * (1 - (1 - t) ** 2));
        return;
      }
      if (xp) points.textContent = `+${formatCount(amount)} XP`;
      const into = age - fill;
      const index = Math.min(steps.length - 1, Math.floor(into / per));
      reach(index, quiet);
      const local = Math.min(1, (into - index * per) / per);
      if (index < steps.length - 1) setBar(local);
      else setBar(end * (1 - (1 - Math.min(1, (into - index * per) / 0.35)) ** 2));
    };
    show(0, true);
    if (steps.length > 0 && !xp) reach(0, false);
    return {
      pieces: [{ node: piece, to: 'level' }],
      gold: beat.type === 'mastery' ? beat.gold : 0,
      goldFrom: () => gifts.querySelector('.bf-rs-gift') ?? bar,
      play: (age) => show(age, false),
      settle: () => {
        if (steps.length > 0) reach(steps.length - 1, true);
        for (const list of giftsOf) for (const gift of list) {
          gift.style.opacity = '';
          gift.style.transform = '';
        }
        if (xp) points.textContent = `+${formatCount(amount)} XP`;
        setBar(end);
        flash.style.opacity = '0';
      },
    };
  }

  /** The stars: three big stars, each new one slamming into its place in turn. */
  private stars(beat: Extract<Beat, { type: 'stars' }>, box: HTMLElement): Drawing {
    const level = levelById(beat.levelId);
    const medal = this.game?.save.medals[String(beat.levelId)];
    const goal: Record<StarKind, { iconName: string; text: string }> = {
      clear: { iconName: 'flag', text: 'Win' },
      noKo: { iconName: 'heart', text: 'No lives lost' },
      fast: { iconName: 'clock', text: `Under ${formatClock(parSecondsForLevel(level))}` },
    };
    const piece = el('div', 'bf-rs-piece', box);
    piece.dataset.piece = 'stars';
    const fresh = STAR_ORDER.filter((kind) => beat.kinds.includes(kind));
    el('h2', 'bf-rs-title', piece).textContent = fresh.length === 0 ? 'LEVEL CLEAR!' : fresh.length === 1 ? 'NEW STAR!' : `${fresh.length} NEW STARS!`;
    const row = el('div', 'bf-rs-stars', piece);
    const slams: HTMLElement[] = [];
    for (const kind of STAR_ORDER) {
      const isNew = beat.kinds.includes(kind);
      const had = Boolean(medal?.[kind]) && !isNew;
      const slot = el('div', 'bf-rs-star-slot', row);
      slot.setAttribute('aria-label', `${goal[kind].text}: ${had || isNew ? 'star' : 'no star yet'}`);
      icon(had ? 'star' : 'starEmpty', had ? 'bf-rs-star-hole bf-rs-star-had' : 'bf-rs-star-hole', slot);
      if (isNew) {
        const star = icon('star', 'bf-rs-star', slot);
        star.dataset.piece = `star-${kind}`;
        waitToArrive(star);
        slams.push(star);
      }
      const caption = el('span', 'bf-rs-star-caption', slot);
      icon(goal[kind].iconName, 'bf-rs-star-goal', caption);
      el('span', '', caption).textContent = goal[kind].text;
    }
    let landed = 0;
    const size = () => slams[0]?.getBoundingClientRect().height ?? 60;
    return {
      pieces: [{ node: piece, to: 'stars' }],
      gold: 0,
      play: (age) => {
        while (landed < slams.length && age >= 0.25 + landed * SHOW_TIME.star) {
          arrive(this.clock, slams[landed]!, this.clock.now, { calm: this.calm, rise: -size() * 0.9 });
          events.emit('ui', { kind: 'medal' });
          landed += 1;
        }
      },
      settle: () => {
        for (const star of slams) {
          star.style.opacity = '';
          star.style.transform = '';
        }
        landed = slams.length;
      },
    };
  }

  /** A new best: a ribbon right across the beat area. */
  private record(beat: Extract<Beat, { type: 'record' }>, box: HTMLElement): Drawing {
    const ribbon = el('div', 'bf-rs-ribbon', box);
    ribbon.dataset.piece = 'best';
    el('h2', 'bf-rs-title', ribbon).textContent = 'NEW BEST!';
    el('p', 'bf-rs-num', ribbon).textContent = beat.value;
    el('p', 'bf-rs-text', ribbon).textContent = beat.text;
    return { pieces: [{ node: ribbon, to: this.hasStars() ? 'stars' : 'best', best: true }], gold: 0, play: () => undefined, settle: () => undefined };
  }

  /** Every trophy in one beat: cups landing on one shelf, each with its name. */
  private trophies(beats: Extract<Beat, { type: 'trophy' }>[], box: HTMLElement): Drawing {
    const piece = el('div', 'bf-rs-piece', box);
    piece.dataset.piece = 'trophies';
    const one = beats.length === 1 ? beats[0]! : null;
    el('h2', 'bf-rs-title', piece).textContent = one ? one.title : `${beats.length} NEW TROPHIES!`;
    const shelf = el('div', 'bf-rs-shelf', piece);
    shelf.style.setProperty('--cup-scale', beats.length <= 4 ? '1.3' : beats.length <= 6 ? '1.0' : '0.8');
    const cups = beats.map((beat, i) => {
      const cup = el('div', 'bf-rs-cup', shelf);
      cup.dataset.piece = `cup-${i}`;
      icon(beat.iconName, 'bf-rs-cup-icon', cup);
      el('span', 'bf-rs-cup-name', cup).textContent = beat.text;
      waitToArrive(cup);
      return cup;
    });
    const gap = cupPace(beats.length);
    let landed = 0;
    return {
      pieces: [{ node: piece, to: 'trophies' }],
      gold: beats.reduce((sum, beat) => sum + beat.gold, 0),
      goldFrom: () => shelf,
      play: (age) => {
        while (landed < cups.length && age >= 0.3 + landed * gap) {
          const cup = cups[landed]!;
          arrive(this.clock, cup, this.clock.now, { calm: this.calm, rise: -cup.offsetHeight * 0.5 });
          if (landed > 0) events.emit('ui', { kind: 'tick', step: landed / cups.length });
          landed += 1;
        }
      },
      settle: () => {
        for (const cup of cups) {
          cup.style.opacity = '';
          cup.style.transform = '';
        }
        landed = cups.length;
      },
    };
  }

  /** What opened, shown as the thing itself, large; more than two of one kind together. */
  private unlocks(beats: Extract<Beat, { type: 'unlock' }>[], box: HTMLElement): Drawing {
    const piece = el('div', 'bf-rs-piece', box);
    piece.dataset.piece = 'unlock';
    const one = beats.length === 1 ? beats[0]! : null;
    if (one) {
      const row = el('div', 'bf-rs-unlock', piece);
      unlockPicture(row, one.picture, this.fighterId);
      const words = el('div', 'bf-rs-unlock-words', row);
      el('h2', 'bf-rs-title', words).textContent = one.title;
      el('p', 'bf-rs-text', words).textContent = one.text;
    } else {
      el('h2', 'bf-rs-title', piece).textContent = `${beats.length} ${UNLOCK_GROUP[beats[0]!.picture.kind]}`;
      const grid = el('div', 'bf-rs-unlocks', piece);
      for (const beat of beats) {
        const cell = el('div', 'bf-rs-piece', grid);
        unlockPicture(cell, beat.picture, this.fighterId);
        el('p', 'bf-rs-text', cell).textContent = beat.text;
      }
    }
    if (one?.picture.kind === 'look') this.dress(one.picture.skinId);
    return { pieces: [{ node: piece, to: 'unlocks' }], gold: 0, play: () => undefined, settle: () => undefined };
  }

  /** A loss ends on one tip for next time, which stays. */
  private tip(box: HTMLElement): Drawing {
    const { header, payouts } = this.options;
    const tip = loseTip({ mode: header.mode, levelId: header.levelId }, payouts);
    const card = el('p', 'bf-results-tip', box);
    card.dataset.piece = 'tip';
    icon(tip.iconName, 'bf-results-tip-icon', card);
    el('span', 'bf-results-tip-kicker', card).textContent = 'TIP';
    el('span', 'bf-results-tip-text', card).textContent = tip.text;
    return { pieces: [], gold: 0, stays: true, play: () => undefined, settle: () => undefined };
  }

  exit(): void {
    window.removeEventListener('resize', this.onWindowSize);
    window.removeEventListener('pointerdown', this.onSkipPress, { capture: true });
    window.removeEventListener('keydown', this.onSkipKey, { capture: true });
    window.removeEventListener('click', this.onSkipClick, { capture: true });
    this.root?.removeEventListener(HELD_PRESS, this.onHeldPress);
    this.clock.clear();
    this.wipe?.end();
    this.wipe = null;
    this.finished = true;
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.purse = null;
    this.actions = null;
    this.game = null;
  }
}

/** What a group of more than two unlocks of one kind is called. */
const UNLOCK_GROUP: Record<Extract<Beat, { type: 'unlock' }>['picture']['kind'], string> = {
  fighter: 'NEW FIGHTERS!',
  stage: 'NEW STAGES!',
  look: 'NEW LOOKS!',
  mode: 'NEW WAYS TO PLAY!',
  icon: 'NEW THINGS!',
};

/** The gold a beat paid. */
function goldOf(beat: Beat): number {
  if (beat.type === 'loot' || beat.type === 'mastery' || beat.type === 'trophy') return beat.gold;
  return 0;
}

function stepKind(step: Step): string {
  return step.kind === 'tip' ? 'tip' : step.beats[0]!.type;
}

/** The sound a step makes as it lands: its first beat's own. */
function stepSound(beats: readonly Beat[]): BeatSound | null {
  return beatSound(beats[0]!);
}

/** The chips a step's beats travel into. */
function chipKeys(beats: readonly Beat[], hasStars: boolean): ChipKey[] {
  const keys = new Set<ChipKey>();
  for (const beat of beats) {
    switch (beat.type) {
      case 'loot':
        if (beat.gold > 0) keys.add('gold');
        if (MATERIAL_IDS.some((id) => (beat.materials[id] ?? 0) > 0) || beat.gold <= 0) keys.add('loot');
        break;
      case 'xp':
      case 'mastery': keys.add('level'); break;
      case 'stars': keys.add('stars'); break;
      case 'record': keys.add(hasStars ? 'stars' : 'best'); break;
      case 'trophy': keys.add('trophies'); break;
      case 'unlock': keys.add('unlocks'); break;
    }
  }
  return [...keys];
}

/** A level's prizes in words: its gold and materials first, then what it opened. */
function stepPrizes(step: { gold: number; materials: Partial<Record<string, number>>; prizes: readonly string[] }): string[] {
  const lines: string[] = [];
  if (step.gold > 0) lines.push(`+${formatCount(step.gold)} gold`);
  for (const id of MATERIAL_IDS) if ((step.materials[id] ?? 0) > 0) lines.push(`+${step.materials[id]} ${MATERIAL_NAMES[id]}`);
  return [...lines, ...step.prizes];
}

/** The beat's number, large, counting up from zero in the room its last value needs. */
function bigNumber(parent: HTMLElement, iconName: string, total: number, label: string): { count: (t: number) => void; icon: Element } {
  const row = el('p', 'bf-rs-num', parent);
  row.setAttribute('aria-label', `${label}: ${formatCount(total)}`);
  const mark = icon(iconName, 'bf-rs-num-icon', row);
  const value = el('span', 'bf-rs-num-value', row);
  value.setAttribute('aria-hidden', 'true');
  value.textContent = `+${formatCount(total)}`;
  value.style.minWidth = `${value.offsetWidth}px`;
  return { icon: mark, count: (t) => { value.textContent = `+${formatCount(rewardCount(total, t))}`; } };
}

/** A material counted up under the big number. */
function smallCount(parent: HTMLElement, iconName: string, total: number, label: string): (t: number) => void {
  const chip = el('span', 'bf-rs-part', parent);
  chip.setAttribute('aria-label', `${label}: ${formatCount(total)}`);
  icon(iconName, 'bf-rs-part-icon', chip);
  const value = el('span', '', chip);
  value.setAttribute('aria-hidden', 'true');
  value.textContent = `+${formatCount(total)}`;
  value.style.display = 'inline-block';
  value.style.minWidth = `${value.offsetWidth}px`;
  return (t) => { value.textContent = `+${formatCount(rewardCount(total, t))}`; };
}
