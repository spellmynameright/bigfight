import { events } from '../core/events';
import { characterById } from '../data/characters';
import { levelById } from '../data/levels';
import { stageById } from '../data/stages';
import type { MaterialId, StageTheme } from '../data/types';
import type { Game } from '../Game';
import { masteryProgress } from '../progress/mastery';
import { parSecondsForLevel } from '../progress/medals';
import type { GameModeId, Payout, StarKind } from '../progress/types';
import { plateUrl } from '../stages/plates';
import { characterCssColor } from '../ui/cardColors';
import { el } from '../ui/dom';
import { HUB_MODES } from '../ui/hubModes';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from '../ui/icons';
import { calmMotion, formatClock, formatCount, menuButton, menuRoot } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { modeRoute } from '../ui/modeRoutes';
import { characterPortrait, photoInto } from '../ui/portraits';
import { beatSeconds, beatSound, payoutBeats, STAR_GAP, type Beat, type BeatSound } from '../ui/resultBeats';
import type { Screen } from './Screen';

/** Who fought, in what, and how it went. Nothing else about the mode. */
export interface ResultsHeader {
  won: boolean;
  characterId: string;
  mode: GameModeId;
  levelId?: number;
}

export interface ResultsOptions {
  header: ResultsHeader;
  /** What the fight paid, as `applyFight` returned it. */
  payouts: readonly Payout[];
  onNext?: () => void;
  onRetry?: () => void;
  /** Back to the map (campaign) or the hub (every other mode). */
  onMap: () => void;
  onMarket?: () => void;
}

/** The win or loss moment holds this long before the first beat lands. */
const INTRO_SECONDS = 0.9;

const STAR_ORDER: readonly StarKind[] = ['clear', 'noKo', 'fast'];

/** Louder sounds win when a skip lands several beats at once. */
const SOUND_RANK: Record<BeatSound, number> = { reward: 0, medal: 1, unlock: 2, levelUp: 3 };

interface Playing {
  beat: Beat;
  node: HTMLElement;
  /** Seconds since this beat landed. */
  age: number;
  /** Draws the beat at a point from 0 (just landed) to 1 (settled). */
  draw: (t: number) => void;
  /** Medal sounds still to play, one per new star. */
  starsLeft: number;
}

/**
 * After a fight: a big moment with the fighter, win or lose, then what the
 * fight paid, one beat at a time in a fixed order: loot counting up, the
 * fighter's experience bar filling, a level up with its prize, new stars
 * landing on the level's pips, new records and trophies, then what opened.
 * One press skips to the end. Losing shows what you keep, never a penalty.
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
  /** When a pointer press skipped the beats: the click it ends in must not press a button drawn under it. */
  private skippedAt = -Infinity;
  private calm = false;
  /** The perfect call carries the record call after it, so the two never talk over each other. */
  private recordCalled = false;

  constructor(private readonly options: ResultsOptions) {}

  enter(game: Game): void {
    this.game = game;
    game.input.setGameplayControlsActive(false);
    this.calm = calmMotion(game);
    const { header } = this.options;
    const fighter = characterById(header.characterId);
    const root = menuRoot(game, `bf-results-screen ${header.won ? 'bf-results-won' : 'bf-results-lost'}`, this.theme());
    this.root = root;
    root.style.setProperty('--hero', characterCssColor(fighter));

    const body = el('div', 'bf-results-body', root);
    const hero = el('section', 'bf-results-hero', body);
    hero.dataset.content = '';
    const banner = el('div', 'bf-results-banner', hero);
    el('h1', 'bf-results-title', banner).textContent = this.headline();
    el('p', 'bf-results-sub', banner).textContent = this.subline();
    const stageHost = el('div', 'bf-results-stage', hero);
    this.stage = new MenuStage(stageHost, { calm: this.calm, span: 2.2 });
    this.stage.fighter(fighter.id, { pose: header.won ? 'dance' : 'idle', ring: true, turn: -0.2 });

    const side = el('section', 'bf-results-side', body);
    side.dataset.content = '';
    this.feed = el('ol', 'bf-results-feed', side);
    this.feed.setAttribute('aria-live', 'polite');
    this.skipHint = el('p', 'bf-results-skip', side);
    this.skipHint.textContent = 'Tap or press a key to skip';
    this.actions = el('div', 'bf-results-actions', root);

    this.beats = payoutBeats(this.options.payouts, (mode) => Boolean(modeRoute(mode)));
    if (this.beats.length === 0) this.drawNothing();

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

  private headline(): string {
    const { header } = this.options;
    if (!header.won) return 'SO CLOSE!';
    return header.levelId !== undefined ? 'LEVEL CLEAR!' : 'YOU WIN!';
  }

  private subline(): string {
    const { header } = this.options;
    if (!header.won) return 'You keep everything you earned. Try again!';
    if (header.levelId !== undefined) return `Level ${header.levelId}: ${levelById(header.levelId).name}`;
    return HUB_MODES.find((mode) => mode.id === header.mode)?.name ?? '';
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
    if (this.finished) return;
    this.clock += dt;
    const playing = this.current;
    if (playing) {
      playing.age += dt;
      playing.draw(this.calm ? 1 : Math.min(1, playing.age / Math.max(0.2, beatSeconds(playing.beat) - 0.35)));
      this.playStars(playing);
    }
    if (this.clock < this.landAt) return;
    if (this.nextBeat >= this.beats.length) {
      this.finish(false);
      return;
    }
    const beat = this.beats[this.nextBeat]!;
    this.nextBeat += 1;
    if (playing) playing.draw(1);
    this.current = this.land(beat);
    const sound = beatSound(beat);
    if (sound) events.emit('ui', { kind: sound });
    this.announce(beat);
    this.landAt = this.clock + beatSeconds(beat);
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
    if (beat.type === 'stars' && beat.kinds.includes('noKo')) {
      const record = this.beats.slice(this.nextBeat).some((next) => next.type === 'record');
      events.emit('announce', record ? { id: 'ann_perfect', follow: 'ann_new-record' } : { id: 'ann_perfect' });
      this.recordCalled = record;
      return;
    }
    if (beat.type === 'record' && !this.recordCalled) {
      this.recordCalled = true;
      events.emit('announce', { id: 'ann_new-record' });
    }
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
    while (this.nextBeat < this.beats.length) {
      const beat = this.beats[this.nextBeat]!;
      this.nextBeat += 1;
      this.land(beat).draw(1);
      consider(beat);
    }
    if (skipped && loudest) events.emit('ui', { kind: loudest });
    // At the end every reward shows at once: a long list packs into two columns.
    if (this.feed) {
      this.feed.classList.toggle('bf-results-feed-done', this.beats.length > 4);
      this.feed.scrollTop = 0;
    }
    this.current = null;
    this.skipHint?.remove();
    this.skipHint = null;
    this.drawActions();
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
      menuButton('AGAIN', go(onRetry), { tone: loud ? 'go' : 'sun', size: loud ? 'xl' : 'lg', iconName: 'again', parent: actions });
    }
    if (onMarket) menuButton('MARKET', go(onMarket), { tone: 'sky', size: 'lg', iconName: 'shop', parent: actions });
    const back = menuButton(header.levelId !== undefined ? 'MAP' : 'MENU', () => {
      events.emit('ui', { kind: 'back' });
      onMap();
    }, { tone: 'plain', size: 'lg', iconName: 'map', parent: actions });
    back.dataset.back = '';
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
    };
    playing.draw(this.calm ? 1 : 0);
    feed.scrollTop = feed.scrollHeight;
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
    return (t) => {
      const eased = 1 - (1 - t) ** 3;
      for (const part of parts) part.value.textContent = `+${formatCount(Math.round(part.total * eased))}`;
    };
  }

  private drawLoot(node: HTMLElement, beat: Extract<Beat, { type: 'loot' }>): (t: number) => void {
    const words = this.title(node, this.options.header.won ? 'YOU GOT' : 'YOU KEEP');
    return this.countRow(words, beat.gold, beat.materials);
  }

  private drawXp(node: HTMLElement, beat: Extract<Beat, { type: 'xp' }>): (t: number) => void {
    const face = el('img', 'bf-beat-face', node);
    face.alt = '';
    photoInto(face, () => characterPortrait(beat.characterId));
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
      label.textContent = `${name} · Fighter level ${before.level}`;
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
    const words = this.title(node, beat.kinds.length > 0 ? (beat.kinds.length === 1 ? 'NEW STAR!' : 'NEW STARS!') : 'LEVEL CLEAR!');
    el('p', 'bf-beat-text', words).textContent = `Level ${level.id}: ${level.name}`;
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
      el('span', '', caption).textContent = goal[kind].text;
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
    window.removeEventListener('pointerdown', this.onSkipPress, { capture: true });
    window.removeEventListener('keydown', this.onSkipKey, { capture: true });
    window.removeEventListener('click', this.onSkipClick, { capture: true });
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.feed = null;
    this.actions = null;
    this.game = null;
  }
}
