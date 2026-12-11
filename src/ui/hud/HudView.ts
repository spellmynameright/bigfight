import { events } from '../../core/events';
import { lastDevice, onDeviceChange, type InputDevice } from '../../input/device';
import { FightHaptics } from '../../input/haptics';
import { el, uiRoot } from '../dom';
import { HINTS, renderHints } from './hints';
import {
  damageTone,
  fighterColor,
  MAX_STOCK_PIPS,
  shownDamage,
  waveReadout,
  type DamageTone,
} from './readouts';

/** One fighter as the match set it up. */
export interface HudFighter {
  slot: number;
  characterId: string;
  nickname: string;
  teamId: number;
  /** Set for a computer fighter. */
  cpuLevel?: number;
  /** The look the fighter wears; the card's picture wears it too. */
  skin?: string;
}

/** One entry of a mode's readout (clock, wave, leg, bosses left). */
export interface ModeReadoutItem {
  label: string;
  value: string;
}

export interface HudOptions {
  /** The slot this device plays. */
  slot: number;
  fighters: readonly HudFighter[];
  /** Team fight: cards wear their team's colour. */
  teams?: boolean;
  /** Touch device: status across the top, clear of the pause button. */
  touch?: boolean;
  /** Live settings (reduced motion, haptics). */
  settings?: () => { reducedMotion: boolean; haptics: boolean };
}

export interface HudDeps {
  portrait: (characterId: string, skin?: string) => string;
  characterName: (characterId: string) => string;
}

/** Boss bar steps: the fill only moves when it would move a visible amount. */
const BOSS_STEPS = 400;
/** Windows this short or shorter get the compact layout even without touch. */
const COMPACT_HEIGHT = 540;

interface Card {
  root: HTMLElement;
  damage: HTMLElement;
  num: HTMLElement;
  stocks: HTMLElement;
  shown: number;
  tone: DamageTone | -1;
  stockCount: number;
  out: boolean;
}

/**
 * The fight HUD. A card per fighter (portrait, name, damage as the biggest
 * number on screen, stock pips, a YOU mark, team colour, dimmed when out), a
 * boss bar, wave pips, the mode's readout, key hints for the controls in use,
 * and big short banners.
 *
 * Phones (and short windows): status across the top, nothing under the
 * thumbs. Desktop: cards along the bottom, boss and readouts along the top.
 *
 * The fight calls the setters every step with what the sim holds; each one
 * writes to the page only when what it shows changes, so a quiet fight costs
 * no DOM work at all.
 */
/**
 * Whether another screen (pause, HOW TO PLAY) is over the fight, so the key legend shows whole.
 * Online the fight screen runs inside its match screen, which is the one on the stack, so it is
 * never "on top" itself and this test does not apply.
 */
export function fightCovered(top: unknown, fight: unknown, online: boolean): boolean {
  return !online && top !== fight;
}

export class HudView {
  private readonly root: HTMLElement;
  private readonly cards = new Map<number, Card>();
  private readonly bannerEl: HTMLElement;
  private readonly bannerText: HTMLElement;
  private readonly bannerSub: HTMLElement;
  private readonly bossEl: HTMLElement;
  private readonly bossName: HTMLElement;
  private readonly bossFill: HTMLElement;
  private readonly bossTrail: HTMLElement;
  private readonly sideEl: HTMLElement;
  private readonly infoEl: HTMLElement;
  private readonly wavesEl: HTMLElement;
  private readonly wavesValue: HTMLElement;
  private readonly wavesPips: HTMLElement;
  private readonly readoutEl: HTMLElement;
  private readonly hintsEl: HTMLElement;
  private readonly settings: () => { reducedMotion: boolean; haptics: boolean };
  private readonly haptics: FightHaptics;
  private readonly unsubs: (() => void)[] = [];
  private readonly onResize = (): void => this.applyCompact();

  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private compact: boolean | null = null;
  private bossShownName: string | null = null;
  private bossStep = -1;
  private waveCurrent = -1;
  private waveTotal: number | null | undefined = undefined;
  private waveCleared = -1;
  /** Highest wave the waveCleared event reported, for the last wave's pip. */
  private clearedByEvent = 0;
  private readoutItems: { label: string; value: string; labelEl: HTMLElement; valueEl: HTMLElement }[] = [];
  private infoShown = false;
  private sideShown = false;
  private moment = false;
  private legendOpen = true;
  private legendClear = true;
  private legendDevice: InputDevice | null = null;

  constructor(private readonly opts: HudOptions, private readonly deps: HudDeps) {
    this.settings = opts.settings ?? (() => ({ reducedMotion: false, haptics: true }));
    const count = Math.max(1, Math.min(4, opts.fighters.length));
    this.root = uiRoot(`fh fh--n${count}${opts.touch ? ' fh--touch' : ''}${opts.teams ? ' fh--teams' : ''}`);
    this.root.setAttribute('aria-hidden', 'true');

    const status = el('div', 'fh-status', this.root);
    status.dataset.hudStatus = '';
    const cardRow = el('div', 'fh-cards', status);
    for (const fighter of opts.fighters) this.cards.set(fighter.slot, this.buildCard(cardRow, fighter));

    const side = el('div', 'fh-side is-empty', status);
    this.sideEl = side;
    this.bossEl = el('div', 'fh-boss', side);
    this.bossEl.dataset.hudBlock = 'boss';
    this.bossEl.hidden = true;
    this.bossName = el('div', 'fh-boss-name', this.bossEl);
    const track = el('div', 'fh-boss-track', this.bossEl);
    this.bossTrail = el('div', 'fh-boss-trail', track);
    this.bossFill = el('div', 'fh-boss-fill', track);

    this.infoEl = el('div', 'fh-info', side);
    this.infoEl.dataset.hudBlock = 'info';
    this.infoEl.hidden = true;
    this.wavesEl = el('div', 'fh-chip fh-waves', this.infoEl);
    this.wavesEl.hidden = true;
    el('span', 'fh-chip-label', this.wavesEl).textContent = 'WAVE';
    this.wavesPips = el('span', 'fh-pips', this.wavesEl);
    this.wavesValue = el('span', 'fh-chip-value', this.wavesEl);
    this.readoutEl = el('div', 'fh-readout', this.infoEl);

    this.hintsEl = el('div', 'fh-hints', this.root);
    this.hintsEl.dataset.hudBlock = 'hints';
    this.showHints(lastDevice());

    this.bannerEl = el('div', 'fh-banner', this.root);
    this.bannerText = el('div', 'fh-banner-text', this.bannerEl);
    this.bannerSub = el('div', 'fh-banner-sub', this.bannerEl);

    this.applyCompact();
    if (typeof window !== 'undefined') window.addEventListener('resize', this.onResize);

    this.haptics = new FightHaptics({ slot: opts.slot, settings: this.settings });
    this.unsubs.push(
      onDeviceChange((device) => this.showHints(device)),
      // The wave, boss and pickup words are the fight's show layer (show/ShowDirector.ts).
      events.on('waveCleared', ({ wave }) => {
        this.clearedByEvent = Math.max(this.clearedByEvent, wave);
      }),
    );
  }

  /**
   * The end beat: the fighter cards, the boss bar, the readouts and the key legend fade out, so the
   * picture is the fighters' own; back when the beat is undone (a rolled-back finish).
   */
  setMoment(on: boolean): void {
    if (this.moment === on) return;
    this.moment = on;
    this.root.classList.toggle('fh--moment', on);
  }

  /**
   * The key legend: `open` shows every key, else it folds to its one chip ("?" for help on keys,
   * the pause button on a pad); `clear` false hides it while a warning mark is under it.
   */
  setLegend(open: boolean, clear: boolean): void {
    if (open !== this.legendOpen) {
      this.legendOpen = open;
      this.hintsEl.classList.toggle('fh-hints--folded', !open);
      // The new shape comes in with a short pop rather than jumping.
      if (!this.reducedMotion()) {
        this.hintsEl.animate?.(
          [{ opacity: 0, transform: 'scale(0.92)' }, { opacity: 1, transform: 'scale(1)' }],
          { duration: 220, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' },
        );
      }
    }
    if (clear !== this.legendClear) {
      this.legendClear = clear;
      this.hintsEl.classList.toggle('fh-hints--away', !clear);
    }
  }

  /** Where the key legend is drawn now, in CSS pixels (null when it is not shown). */
  legendBox(): { l: number; t: number; r: number; b: number } | null {
    if (this.hintsEl.hidden || this.legendDevice === 'touch') return null;
    const r = this.hintsEl.getBoundingClientRect?.();
    if (!r || r.width <= 0 || r.height <= 0) return null;
    return { l: r.left, t: r.top, r: r.right, b: r.bottom };
  }

  /** One fighter's damage, stocks and whether they are out of the fight. */
  setPlayer(slot: number, damage: number, stocks: number, out: boolean): void {
    const card = this.cards.get(slot);
    if (!card) return;
    const shown = shownDamage(damage);
    if (shown !== card.shown) {
      const first = card.shown < 0;
      card.shown = shown;
      card.num.textContent = String(shown);
      const tone = damageTone(shown);
      if (tone !== card.tone) {
        if (card.tone >= 0) card.damage.classList.remove(`fh-tone-${card.tone}`);
        card.damage.classList.add(`fh-tone-${tone}`);
        card.tone = tone;
      }
      if (!first && !this.reducedMotion()) {
        card.num.animate?.(
          [{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }],
          { duration: 220, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' },
        );
      }
    }
    const pips = Math.max(0, Math.min(MAX_STOCK_PIPS, Math.floor(stocks)));
    if (pips !== card.stockCount) {
      card.stockCount = pips;
      const kids = card.stocks.children.length;
      for (let i = kids; i < pips; i += 1) el('span', 'fh-stock', card.stocks);
      for (let i = kids; i > pips; i -= 1) card.stocks.lastElementChild?.remove();
    }
    if (out !== card.out) {
      card.out = out;
      card.root.classList.toggle('is-out', out);
    }
  }

  /** The boss's name and health (the value the sim uses for defeat), or null when no boss is up. */
  setBoss(name: string | null, frac: number): void {
    if (name === null) {
      if (this.bossShownName !== null) {
        this.bossShownName = null;
        this.bossEl.hidden = true;
        this.refreshSide();
      }
      return;
    }
    if (name !== this.bossShownName) {
      this.bossShownName = name;
      this.bossName.textContent = name.toUpperCase();
      this.bossEl.hidden = false;
      this.refreshSide();
    }
    const step = Math.round(Math.max(0, Math.min(1, frac)) * BOSS_STEPS);
    if (step !== this.bossStep) {
      this.bossStep = step;
      const scale = `scaleX(${step / BOSS_STEPS})`;
      this.bossFill.style.transform = scale;
      this.bossTrail.style.transform = scale;
    }
  }

  /**
   * The wave being fought (1-based) and the level's number of waves, or null
   * when there is no last wave (pips with a last wave, a plain count without).
   */
  setWaves(current: number, total: number | null): void {
    const cleared = total === null ? 0 : Math.min(total, this.clearedByEvent);
    if (current === this.waveCurrent && total === this.waveTotal && cleared === this.waveCleared) return;
    const firstShow = this.waveTotal === undefined;
    this.waveCurrent = current;
    this.waveTotal = total;
    this.waveCleared = cleared;
    const readout = waveReadout(current, total, cleared);
    this.wavesValue.textContent = readout.text;
    this.wavesPips.replaceChildren();
    if (readout.pips) {
      for (const pip of readout.pips) el('span', `fh-pip is-${pip}`, this.wavesPips);
    }
    this.wavesEl.classList.toggle('has-pips', readout.pips !== null);
    if (firstShow) {
      this.wavesEl.hidden = false;
      this.refreshInfoSide();
    }
  }

  /** The mode's own readout (clock, leg, bosses left). Waves are drawn by `setWaves`. */
  setReadout(items: readonly ModeReadoutItem[]): void {
    const wanted = this.waveTotal === undefined ? items : items.filter((item) => !/^wave/i.test(item.label));
    const have = this.readoutItems;
    if (wanted.length !== have.length) {
      this.readoutEl.replaceChildren();
      this.readoutItems = wanted.map((item) => {
        const chip = el('div', 'fh-chip', this.readoutEl);
        const labelEl = el('span', 'fh-chip-label', chip);
        labelEl.textContent = item.label;
        const valueEl = el('span', 'fh-chip-value', chip);
        valueEl.textContent = item.value;
        return { label: item.label, value: item.value, labelEl, valueEl };
      });
      this.refreshInfoSide();
      return;
    }
    for (let i = 0; i < wanted.length; i += 1) {
      const item = wanted[i]!;
      const shown = have[i]!;
      if (item.label !== shown.label) {
        shown.label = item.label;
        shown.labelEl.textContent = item.label;
      }
      if (item.value !== shown.value) {
        shown.value = item.value;
        shown.valueEl.textContent = item.value;
      }
    }
  }

  /** A big, short message across the upper middle, for anything the fight's show layer does not already say. */
  banner(text: string, ms = 1600, sub = ''): void {
    this.bannerText.textContent = text;
    this.bannerSub.textContent = sub;
    this.bannerSub.hidden = sub === '';
    this.root.classList.toggle('fh--still', this.reducedMotion());
    this.bannerEl.classList.add('is-on');
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => {
      this.bannerEl.classList.remove('is-on');
      this.bannerTimer = null;
    }, ms);
  }

  dispose(): void {
    for (const off of this.unsubs) off();
    this.haptics.dispose();
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.onResize);
    this.root.remove();
  }

  private buildCard(parent: HTMLElement, fighter: HudFighter): Card {
    const you = fighter.slot === this.opts.slot;
    const root = el('div', `fh-card${you ? ' is-you' : ''}`, parent);
    root.dataset.hudBlock = 'card';
    root.style.setProperty('--fc', fighterColor(!!this.opts.teams, fighter.slot, fighter.teamId));
    const portrait = el('div', 'fh-portrait', root);
    const image = el('img', '', portrait);
    image.src = this.deps.portrait(fighter.characterId, fighter.skin);
    image.alt = '';
    const tag = fighter.cpuLevel ? 'CPU' : `P${fighter.slot + 1}`;
    el('span', 'fh-tag', portrait).textContent = tag;
    if (you) el('span', 'fh-you', root).textContent = 'YOU';
    const info = el('div', 'fh-card-info', root);
    const names = el('div', 'fh-names', info);
    el('span', 'fh-name', names).textContent = this.deps.characterName(fighter.characterId).toUpperCase();
    const nick = fighter.nickname.trim();
    if (nick) el('span', 'fh-nick', names).textContent = nick;
    const damage = el('div', 'fh-dmg fh-tone-0', info);
    damage.dataset.hudDamage = '';
    const num = el('span', 'fh-num', damage);
    num.textContent = '0';
    el('span', 'fh-pct', damage).textContent = '%';
    const stocks = el('div', 'fh-stocks', info);
    el('span', 'fh-out', root).textContent = 'OUT';
    return { root, damage, num, stocks, shown: -1, tone: 0, stockCount: 0, out: false };
  }

  private showHints(device: InputDevice): void {
    renderHints(this.hintsEl, device);
    this.hintsEl.hidden = device === 'touch';
    this.legendDevice = device;
    // The chip the legend folds to: help on keys, pause on a pad.
    const key = HINTS[device].findIndex(([caps]) => caps === '?' || caps === 'PAD_START');
    const chip = key >= 0 ? this.hintsEl.children[key] : undefined;
    chip?.classList.add('fh-hint--key');
  }

  private refreshInfoSide(): void {
    const show = !this.wavesEl.hidden || this.readoutItems.length > 0;
    if (show !== this.infoShown) {
      this.infoShown = show;
      this.infoEl.hidden = !show;
    }
    this.refreshSide();
  }

  /** The boss and info row only takes room when it shows something. */
  private refreshSide(): void {
    const show = this.infoShown || this.bossShownName !== null;
    if (show !== this.sideShown) {
      this.sideShown = show;
      this.sideEl.classList.toggle('is-empty', !show);
    }
  }

  private applyCompact(): void {
    const height = typeof window === 'undefined' ? 1080 : window.innerHeight;
    const compact = !!this.opts.touch || height <= COMPACT_HEIGHT;
    if (compact === this.compact) return;
    this.compact = compact;
    this.root.classList.toggle('fh--compact', compact);
    this.root.classList.toggle('fh--desk', !compact);
  }

  private reducedMotion(): boolean {
    if (this.settings().reducedMotion) return true;
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
}
