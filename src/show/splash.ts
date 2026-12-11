/**
 * The opening splash: the first thing a fight shows, over its wide shot and
 * gone before "1". A versus fight gets a tall panel per fighter in their
 * colour with a big picture photographed from the live model, their name and
 * YOU or CPU, and a big VS between the sides; any other fight gets its name
 * across the screen ("LEVEL 4" with "THE BONE KING" under it), with the
 * player's fighter, the boss on a boss level and the mode's icon.
 *
 * What it shows is worked out once (`splashSpec`) and built once, with the
 * pictures, when the fight is set up. Each frame it is placed from the fight
 * frame alone, writing to the page only when something visibly changes.
 */
import { BOSSES } from '../data/enemies';
import { MODES, type FightMode } from '../data/modes';
import type { LevelDef } from '../data/types';
import type { MatchModeId } from '../match/MatchConfig';
import { HUB_MODES } from '../ui/hubModes';
import { iconSvg } from '../ui/icons';
import { levelLine, slotColor, teamColor, teamName } from './copy';
import { easeOutBack, smooth, SPLASH_GONE, SPLASH_IN, SPLASH_OUT, window01 } from './timeline';

export interface SplashPanel {
  picture: string;
  name: string;
  color: string;
  tag: 'YOU' | 'CPU' | '';
  /** Drawn facing left (the right-hand side faces the left). */
  flip: boolean;
}

export interface SplashSpec {
  kind: 'versus' | 'title';
  /** Versus: the sides, left to right, each one fighter or one team. */
  sides: SplashPanel[][];
  /** Versus: the name over the two teams ("RED TEAM VS BLUE TEAM"), else empty. */
  teams: string;
  /** Title: the big name, the line under it, and the small line over it. */
  title: string;
  sub: string;
  chip: string;
  /** Title: the band's colour and the mode's icon (an icon name, or empty). */
  color: string;
  icon: string;
  /** Title: pictures at the band's two ends (the player's fighter, and the boss on a boss level). */
  left: string;
  right: string;
  /** The stage's name. */
  stage: string;
}

export interface SplashFighter {
  slot: number;
  characterId: string;
  teamId: number;
  cpuLevel?: number;
  /** The look the fighter wears; its picture wears it too. */
  skin?: string;
}

export interface SplashInput {
  mode: MatchModeId;
  fightMode?: FightMode;
  /** The fight's own name (a wild fight's), else the mode's or the level's is used. */
  title?: string;
  level: LevelDef | null;
  stageName: string;
  fighters: readonly SplashFighter[];
  localSlot: number;
}

export interface SplashPictures {
  fighter(characterId: string, skin?: string): string;
  boss(bossId: string): string;
  name(characterId: string): string;
}

/** The colour of the band for a fight that is not a versus fight. */
const CAMPAIGN_COLOR = '#ff4b5c';

const MODE_ICONS: Readonly<Partial<Record<FightMode, string>>> = {
  campaign: 'map',
  quick: 'sword',
  road: 'flag',
  endless: 'skull',
  bossRush: 'crown',
  launch: 'bolt',
  wild: 'dice',
};

function modeColor(mode: FightMode): string {
  return HUB_MODES.find((m) => m.id === mode)?.color ?? CAMPAIGN_COLOR;
}

/** What the opening splash shows for a fight. */
export function splashSpec(input: SplashInput, pictures: SplashPictures): SplashSpec {
  const stage = input.stageName.toUpperCase();
  const spec: SplashSpec = {
    kind: 'title', sides: [], teams: '', title: '', sub: '', chip: '', color: CAMPAIGN_COLOR, icon: '', left: '', right: '', stage,
  };
  if (input.mode === 'ffa' || input.mode === 'teams') {
    spec.kind = 'versus';
    const teams = input.mode === 'teams';
    const panel = (f: SplashFighter, flip: boolean): SplashPanel => ({
      picture: pictures.fighter(f.characterId, f.skin),
      name: pictures.name(f.characterId).toUpperCase(),
      color: teams ? teamColor(f.teamId) : slotColor(f.slot),
      tag: f.slot === input.localSlot ? 'YOU' : f.cpuLevel !== undefined ? 'CPU' : '',
      flip,
    });
    if (teams) {
      const ids = [...new Set(input.fighters.map((f) => f.teamId))].sort((a, b) => a - b);
      ids.forEach((team, i) => {
        spec.sides.push(input.fighters.filter((f) => f.teamId === team).map((f) => panel(f, i > 0)));
      });
      spec.teams = ids.map(teamName).join(' VS ');
    } else {
      const n = input.fighters.length;
      input.fighters.forEach((f, i) => spec.sides.push([panel(f, i >= n / 2)]));
    }
    const mode = input.fightMode && input.fightMode !== 'campaign' ? MODES[input.fightMode].name.toUpperCase() : '';
    spec.chip = input.title ? input.title.toUpperCase() : mode;
    return spec;
  }

  const level = input.level;
  const fightMode = input.fightMode && input.fightMode !== 'campaign' ? input.fightMode : null;
  const local = input.fighters.find((f) => f.slot === input.localSlot) ?? input.fighters[0];
  if (local) spec.left = pictures.fighter(local.characterId, local.skin);
  if (level?.bossId) spec.right = pictures.boss(level.bossId);
  // Outside the campaign a boss fight names the boss itself, as its name card will: one boss, one name.
  const boss = fightMode && level?.bossId ? BOSSES.find((b) => b.id === level.bossId) : undefined;
  const where = boss ? boss.name.toUpperCase() : level?.name ? level.name.toUpperCase() : stage;
  if (fightMode) {
    const modeName = MODES[fightMode].name.toUpperCase();
    spec.title = input.title ? input.title.toUpperCase() : modeName;
    spec.chip = input.title ? modeName : '';
    spec.color = modeColor(fightMode);
    spec.icon = MODE_ICONS[fightMode] ?? '';
  } else {
    spec.title = input.title ? input.title.toUpperCase() : level && level.id > 0 ? levelLine(level.id) : stage;
    // The map marks a campaign boss level's chip; a plain level has no chip to put it on.
    spec.icon = level && level.id > 0 && level.bossId ? MODE_ICONS.campaign! : '';
  }
  // A wild fight's level carries the fight's own name: under it goes the stage instead.
  spec.sub = where === spec.title ? stage : where;
  if (level?.bossId) spec.chip = spec.chip ? `${spec.chip} - BOSS FIGHT!` : 'BOSS FIGHT!';
  return spec;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

/** Writes a style property only when its value changes. */
class Styles {
  private readonly shown = new Map<HTMLElement, Map<string, string>>();

  set(el: HTMLElement, prop: string, value: string): void {
    let props = this.shown.get(el);
    if (!props) {
      props = new Map();
      this.shown.set(el, props);
    }
    if (props.get(prop) === value) return;
    props.set(prop, value);
    el.style.setProperty(prop, value);
  }
}

/** One moving part of the splash: it comes in from its side and goes back out. */
interface Part {
  el: HTMLElement;
  /** -1 in from the left, 1 from the right, 0 grows in place. */
  side: -1 | 0 | 1;
  /** Frames after the splash starts that this part starts. */
  delay: number;
}

/** The box the splash covers while it is up, in CSS pixels. */
export interface SplashBox {
  l: number;
  t: number;
  r: number;
  b: number;
}

/**
 * Share of the view the splash sits in (the count stands in the space over it). A phone's HUD
 * cards take the top of its view, so there the splash sits lower. show.css places it the same.
 */
export const SPLASH_TOP = 0.27;
export const SPLASH_HEIGHT = 0.57;
export const SPLASH_TOP_COMPACT = 0.35;
export const SPLASH_HEIGHT_COMPACT = 0.56;
export const SPLASH_SIDE = 0.04;

/** Frames a part takes to come in. */
const IN_FRAMES = 16;
/** Frames apart that the panels come in. */
const STAGGER = 3;

export class Splash {
  readonly el: HTMLElement;
  readonly spec: SplashSpec;
  private readonly parts: Part[] = [];
  private readonly styles = new Styles();
  private readonly titleEl: HTMLElement | null = null;
  private shown = false;
  private fitWidth = -1;
  private fitHeight = -1;

  constructor(parent: HTMLElement, spec: SplashSpec) {
    this.spec = spec;
    const el = div(`sh-splash is-${spec.kind}`);
    this.el = el;
    el.style.visibility = 'hidden';
    parent.appendChild(el);

    if (spec.kind === 'versus') {
      const head = div('sh-splash-head');
      head.appendChild(div('sh-splash-stage', spec.stage));
      if (spec.chip) head.appendChild(div('sh-splash-chip', spec.chip));
      el.appendChild(head);
      this.parts.push({ el: head, side: 0, delay: 10 });
      if (spec.teams) {
        const teams = div('sh-splash-teams', spec.teams);
        el.appendChild(teams);
        this.parts.push({ el: teams, side: 0, delay: 12 });
      }
      const row = div('sh-splash-row');
      const count = spec.sides.reduce((n, side) => n + side.length, 0);
      row.dataset.count = String(count);
      el.appendChild(row);
      // The left half comes in from the left and the right half from the right, meeting at the VS.
      const middle = (spec.sides.length - 1) / 2;
      spec.sides.forEach((side, i) => {
        if (i > 0) {
          const vs = div('sh-splash-vs', 'VS');
          row.appendChild(vs);
          this.parts.push({ el: vs, side: 0, delay: 9 + i * STAGGER });
        }
        const group = div('sh-splash-side');
        for (const panel of side) group.appendChild(panelEl(panel));
        row.appendChild(group);
        this.parts.push({ el: group, side: i > middle ? 1 : -1, delay: i * STAGGER });
      });
    } else {
      el.style.setProperty('--sc', spec.color);
      const band = div('sh-splash-band');
      el.appendChild(band);
      this.parts.push({ el: band, side: -1, delay: 0 });
      if (spec.left) {
        const left = picture('sh-splash-hero is-left', spec.left, false);
        el.appendChild(left);
        this.parts.push({ el: left, side: -1, delay: 4 });
      }
      const words = div('sh-splash-words');
      if (spec.chip || spec.icon) {
        const chip = div('sh-splash-chip');
        if (spec.icon) {
          const icon = div('sh-splash-icon');
          icon.innerHTML = iconSvg(spec.icon);
          chip.appendChild(icon);
        }
        if (spec.chip) chip.appendChild(div('', spec.chip));
        words.appendChild(chip);
      }
      const title = div('sh-splash-title', spec.title);
      this.titleEl = title;
      words.appendChild(title);
      if (spec.sub) words.appendChild(div('sh-splash-sub', spec.sub));
      el.appendChild(words);
      this.parts.push({ el: words, side: 0, delay: 6 });
      if (spec.right) {
        const right = picture('sh-splash-hero is-right', spec.right, true);
        el.appendChild(right);
        this.parts.push({ el: right, side: 1, delay: 4 });
      }
    }
  }

  /**
   * Places the splash for this fight frame; false when it is not up. `box`
   * gets the part of the view it covers. Reduced motion: it only fades.
   */
  draw(frame: number, reduced: boolean, width: number, height: number, compact: boolean, box: SplashBox): boolean {
    const shown = splashOpacity(frame, reduced);
    if (shown <= 0) {
      if (this.shown) {
        this.shown = false;
        this.el.style.visibility = 'hidden';
      }
      return false;
    }
    if (!this.shown) {
      this.shown = true;
      this.el.style.visibility = 'visible';
    }
    const top = compact ? SPLASH_TOP_COMPACT : SPLASH_TOP;
    const tall = compact ? SPLASH_HEIGHT_COMPACT : SPLASH_HEIGHT;
    if (this.titleEl && (this.fitWidth !== width || this.fitHeight !== height * tall)) this.fitTitle(width, height * tall);
    this.styles.set(this.el, 'opacity', String(Math.round(shown * 50) / 50));
    for (let i = 0; i < this.parts.length; i += 1) {
      const part = this.parts[i]!;
      this.styles.set(part.el, 'transform', reduced ? 'none' : partTransform(part, frame, width));
    }
    box.l = width * SPLASH_SIDE;
    box.r = width * (1 - SPLASH_SIDE);
    box.t = height * top;
    box.b = height * (top + tall);
    return true;
  }

  /**
   * The title is sized to stretch across the view (TITLE_ROOM of its width), no taller than
   * TITLE_TALL of the splash; a short name that is still narrow is spaced out to TITLE_LEAST.
   */
  private fitTitle(width: number, tall: number): void {
    const title = this.titleEl!;
    this.fitWidth = width;
    this.fitHeight = tall;
    title.style.letterSpacing = '0px';
    title.style.fontSize = '100px';
    const at100 = title.scrollWidth;
    if (!(at100 > 0)) return;
    const size = Math.min((100 * width * TITLE_ROOM) / at100, tall * TITLE_TALL);
    title.style.fontSize = `${Math.floor(size)}px`;
    const short = width * TITLE_LEAST - title.scrollWidth;
    const letters = title.textContent?.length ?? 0;
    if (short > 0 && letters > 1) title.style.letterSpacing = `${Math.ceil(short / letters)}px`;
    else title.style.removeProperty('letter-spacing');
  }
}

/** Share of the view's width the title stretches across, the least it may take, and the most of the splash's height it may stand. */
const TITLE_ROOM = 0.66;
const TITLE_LEAST = 0.6;
const TITLE_TALL = 0.56;

/** How much of the splash shows at `frame` (it fades in and out with its parts). */
export function splashOpacity(frame: number, reduced: boolean): number {
  if (frame >= SPLASH_GONE) return 0;
  if (reduced) return window01(frame, SPLASH_IN - 1, SPLASH_IN + 12, SPLASH_OUT, SPLASH_GONE);
  return window01(frame, SPLASH_IN - 1, SPLASH_IN + 3, SPLASH_OUT + 8, SPLASH_GONE);
}

function partTransform(part: Part, frame: number, width: number): string {
  const tIn = (frame - SPLASH_IN - part.delay) / IN_FRAMES;
  const tOut = smooth((frame - SPLASH_OUT) / (SPLASH_GONE - SPLASH_OUT));
  if (part.side === 0) {
    const pop = tIn <= 0 ? 0 : easeOutBack(tIn);
    const scale = Math.max(0, pop) * (1 - 0.25 * tOut);
    // It shrinks where it stands as it goes: rising would carry it into the count over it.
    return `scale(${(Math.round(scale * 200) / 200).toFixed(3)})`;
  }
  const travel = width * 0.75;
  const come = 1 - easeOutBack(tIn);
  const x = part.side * travel * (come + tOut * tOut);
  return `translateX(${Math.round(x)}px)`;
}

function div(className: string, text?: string): HTMLDivElement {
  const el = document.createElement('div');
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function picture(className: string, src: string, flip: boolean): HTMLDivElement {
  const box = div(className);
  const img = document.createElement('img');
  img.alt = '';
  img.src = src;
  if (flip) img.classList.add('is-flip');
  box.appendChild(img);
  return box;
}

function panelEl(panel: SplashPanel): HTMLDivElement {
  const el = div('sh-splash-panel');
  el.style.setProperty('--sc', panel.color);
  el.appendChild(picture('sh-splash-pic', panel.picture, panel.flip));
  el.appendChild(div('sh-splash-name', panel.name));
  if (panel.tag) el.appendChild(div(`sh-splash-tag${panel.tag === 'YOU' ? ' is-you' : ''}`, panel.tag));
  return el;
}
