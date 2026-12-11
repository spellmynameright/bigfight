import { TIMESTEP } from '../config';
import { events } from '../core/events';
import { characterById } from '../data/characters';
import { BOSSES } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { powerupById } from '../data/powerups';
import { stageById } from '../data/stages';
import type { LevelDef, LevelMedal } from '../data/types';
import type { Game } from '../Game';
import { parSecondsForLevel, starTotals } from '../progress/medals';
import { plateUrl } from '../stages/plates';
import { mapNodes, nodePositions, openingLevel, pathStep, roadPathData, roadPieces, WIDE_WORLD, WORLD, type MapNode, type World } from '../ui/campaignMap';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { calmMotion, counter, formatClock, formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { lockedPress } from '../ui/motion';
import { bossPortrait, characterPortrait, photoInto } from '../ui/portraits';
import type { Screen } from './Screen';

/** Levels per row of the fallback board. Every fourth level is a boss, so each row ends on one. */
const ROW = 4;

/** The painted world: a sky and one island picture per place. */
const SKY_URL = `${import.meta.env.BASE_URL}menus/map/sky.webp`;
const islandUrl = (picture: string): string => `${import.meta.env.BASE_URL}menus/map/island-${picture}.webp`;

/** The map's pictures, decoded ahead and held, so the map arrives whole in its first frame. */
const warmMap: HTMLImageElement[] = [];

/**
 * Loads and decodes every picture the map shows (its sky, every island, each
 * level's stage) ahead of the map opening. Called from the title and the
 * hub; once is enough.
 */
export function warmMapPictures(): void {
  if (warmMap.length > 0) return;
  const urls = new Set([
    SKY_URL,
    ...[...WORLD.islands, ...WIDE_WORLD.islands].map((island) => islandUrl(island.picture)),
    ...LEVELS.map((level) => plateUrl(stageById(level.stageId).theme, 'far')),
  ]);
  for (const url of urls) {
    const picture = new Image();
    picture.src = url;
    void picture.decode().catch(() => undefined);
    warmMap.push(picture);
  }
}

type ArrowDir = 'left' | 'right' | 'up' | 'down';
const ARROWS: Record<string, ArrowDir> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
};

/**
 * The campaign as a journey through a painted world: a floating island for
 * every visit, a node for every level standing on its island, and one road
 * through them all in order that never crosses itself. Beaten levels show their
 * stars, the next level pulses, locked ones are dark with a lock, and boss
 * levels are bigger and show the boss. Arrow keys walk the path. Picking a
 * level opens its card: the three goals in plain words, the best time, what
 * winning it unlocks, and a big FIGHT button. If the sky picture cannot
 * load, the levels show as a board of sixteen islands instead.
 */
export class LevelMapScreen implements Screen {
  private root: HTMLElement | null = null;
  private view: HTMLElement | null = null;
  private cardEl: HTMLElement | null = null;
  private nodes = new Map<number, HTMLButtonElement>();
  /** Phones get the wide world that scrolls sideways; the same line the phone styles use. */
  private readonly phone = window.matchMedia('(max-height: 500px)');
  private selected = 1;
  private game: Game | null = null;
  /** The last focus change: which button lost focus, and when. */
  private focusMove: { from: EventTarget | null; at: number } = { from: null, at: -Infinity };

  constructor(
    private readonly callbacks: {
      onPickLevel: (levelId: number) => void;
      onBack: () => void;
    },
  ) {}

  enter(game: Game): void {
    this.game = game;
    game.input.setGameplayControlsActive(false);
    const root = menuRoot(game, 'bf-map-screen', 'finale');
    this.root = root;
    const { right } = topBar(root, { title: 'CAMPAIGN', onBack: this.callbacks.onBack, backLabel: 'Back to pick your fight' });
    const counters = el('div', 'bf-counters', right);
    const stars = starTotals(game.save);
    counter(counters, 'gold', formatCount(game.save.gold), 'Gold');
    counter(counters, 'star', `${stars.earned}/${stars.possible}`, 'Stars');

    const body = el('div', 'bf-map', root);
    const view = el('div', 'bf-map-view', body);
    view.dataset.content = '';
    this.view = view;
    this.buildSky(game, root);
    this.drawWorld(game, view);
    this.phone.addEventListener('change', this.onPhoneChange);

    this.cardEl = el('aside', 'bf-level-card', body);
    this.cardEl.dataset.content = '';
    this.select(game, openingLevel(game.save));
    window.addEventListener('keydown', this.onArrow, { capture: true });
    root.addEventListener('focusin', this.onFocusIn);
    events.emit('music', { mood: 'menu' });
  }

  /** The painted sky behind the whole screen; the old board if it cannot load. */
  private buildSky(game: Game, root: HTMLElement): void {
    const scene = root.querySelector('.bf-scene');
    const sky = el('img', 'bf-map-sky');
    sky.alt = '';
    sky.draggable = false;
    sky.decoding = 'sync';
    sky.addEventListener('error', () => this.fallBack(game), { once: true });
    sky.src = SKY_URL;
    scene?.insertBefore(sky, scene.querySelector('.bf-scene-motes'));
  }

  /** The islands, the path and a node for every level, in the world that suits the screen. */
  private drawWorld(game: Game, view: HTMLElement): void {
    const calm = calmMotion(game);
    const shape: World = this.phone.matches ? WIDE_WORLD : WORLD;
    view.querySelector('.bf-world')?.remove();
    this.nodes.clear();
    const world = el('div', 'bf-world', view);
    world.style.setProperty('--world-ratio', String(shape.width / shape.height));
    const pct = (value: number, of: number): string => `${(value / of) * 100}%`;
    // Lower islands are nearer, so they are drawn over the ones behind.
    for (const island of [...shape.islands].sort((a, b) => a.y - b.y)) {
      const picture = el('img', 'bf-island', world);
      picture.alt = '';
      picture.draggable = false;
      picture.decoding = 'sync';
      picture.dataset.theme = island.theme;
      if (island.flip) picture.classList.add('bf-island-flip');
      picture.style.left = pct(island.x - island.size / 2, shape.width);
      picture.style.top = pct(island.y - island.size / 2, shape.height);
      picture.style.width = pct(island.size, shape.width);
      picture.addEventListener('error', () => picture.remove(), { once: true });
      picture.src = islandUrl(island.picture);
    }

    const positions = nodePositions(undefined, shape);
    const nodes = mapNodes(game.save);
    world.appendChild(worldPath(nodes, shape));
    for (const node of nodes) {
      const at = positions.get(node.levelId)!;
      const level = LEVELS.find((entry) => entry.id === node.levelId)!;
      const button = this.nodeButton(game, world, node, level);
      button.style.left = pct(at.x, shape.width);
      button.style.top = pct(at.y, shape.height);
    }
    if (!calm) world.classList.add('bf-world-live');
    for (const [id, node] of this.nodes) node.classList.toggle('bf-node-selected', id === this.selected);
    // On a phone the world scrolls sideways: open on the level picked.
    requestAnimationFrame(() => this.centre(this.selected, false));
  }

  /** Turning a phone or resizing the window across the phone line redraws the world to suit. */
  private readonly onPhoneChange = (): void => {
    const view = this.view;
    if (!this.game || !view || !view.isConnected || view.classList.contains('bf-map-view-board')) return;
    const focused = document.activeElement instanceof HTMLElement && view.contains(document.activeElement);
    this.drawWorld(this.game, view);
    if (focused) this.nodes.get(this.selected)?.focus({ preventScroll: true });
  };

  private nodeButton(game: Game, parent: HTMLElement, node: MapNode, level: LevelDef): HTMLButtonElement {
    const locked = node.state === 'locked';
    const button = el(
      'button',
      `bf-node bf-node-${node.state}`
        + (node.boss ? ' bf-node-boss' : ''),
      parent,
    ) as HTMLButtonElement;
    button.type = 'button';
    // A locked level stays pressable so a press can say how to open it.
    if (locked) button.setAttribute('aria-disabled', 'true');
    button.dataset.level = String(level.id);
    button.style.setProperty('--i', String(level.id - 1));
    button.setAttribute('aria-label', locked ? `Level ${level.id}, locked` : `Level ${level.id}, ${level.name}`);
    const disc = el('span', 'bf-node-disc', button);
    if (node.boss && level.bossId) {
      const face = el('img', 'bf-node-boss-face', disc);
      face.alt = '';
      face.draggable = false;
      const bossId = level.bossId;
      photoInto(face, () => bossPortrait(bossId));
    }
    if (locked) icon('lock', 'bf-node-lock', disc);
    // A level's number sits on its disc; a boss's on a tag above the face.
    el('span', 'bf-node-num', node.boss ? button : disc).textContent = String(level.id);
    if (node.state === 'beaten') {
      const pips = el('span', 'bf-node-stars', button);
      for (const earned of node.stars) icon(earned ? 'star' : 'starEmpty', 'bf-node-star', pips);
    }
    button.addEventListener('click', () => {
      if (locked) {
        lockedPress(button, opensAfter(level.id));
        return;
      }
      if (this.selected === level.id) {
        this.fight(level.id);
        return;
      }
      events.emit('ui', { kind: 'move' });
      this.select(game, level.id);
    });
    this.nodes.set(level.id, button);
    return button;
  }

  /** Scrolls a sideways-scrolling world so a level's node sits in the middle. */
  private centre(levelId: number, smooth: boolean): void {
    const view = this.view;
    const node = this.nodes.get(levelId);
    if (!view || !node || view.scrollWidth <= view.clientWidth) return;
    const viewBox = view.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const left = view.scrollLeft + (box.left + box.width / 2) - (viewBox.left + viewBox.width / 2);
    view.scrollTo({ left: Math.max(0, left), behavior: smooth && this.game && !calmMotion(this.game) ? 'smooth' : 'auto' });
  }

  /** The sky did not load: show the sixteen islands as a board instead. */
  private fallBack(game: Game): void {
    const view = this.view;
    if (!view || !view.isConnected) return;
    this.root?.querySelector('.bf-map-sky')?.remove();
    view.replaceChildren();
    view.classList.add('bf-map-view-board');
    this.nodes.clear();
    this.buildBoard(game, view);
    this.select(game, this.selected);
  }

  private buildBoard(game: Game, view: HTMLElement): void {
    const board = el('div', 'bf-map-board', view);
    const beaten = game.save.levelsBeaten;
    board.appendChild(pathSvg(beaten));

    for (const level of LEVELS) {
      const index = level.id - 1;
      const row = Math.floor(index / ROW);
      const col = row % 2 === 0 ? index % ROW : ROW - 1 - (index % ROW);
      const isBeaten = level.id <= beaten;
      const isNext = level.id === beaten + 1;
      const locked = level.id > beaten + 1;
      const medal = game.save.medals[String(level.id)];
      const node = el(
        'button',
        'bf-node'
          + (isBeaten ? ' bf-node-beaten' : '')
          + (isNext ? ' bf-node-next' : '')
          + (locked ? ' bf-node-locked' : '')
          + (level.bossId ? ' bf-node-boss' : ''),
        board,
      ) as HTMLButtonElement;
      node.type = 'button';
      if (locked) node.setAttribute('aria-disabled', 'true');
      node.dataset.level = String(level.id);
      node.style.gridRow = String(row + 1);
      node.style.gridColumn = String(col + 1);
      node.style.setProperty('--i', String(index));
      node.setAttribute('aria-label', locked ? `Level ${level.id}, locked` : `Level ${level.id}, ${level.name}`);

      const island = el('span', 'bf-node-island', node);
      const plate = el('img', 'bf-node-plate', island);
      plate.alt = '';
      plate.draggable = false;
      plate.decoding = 'sync';
      plate.src = plateUrl(stageById(level.stageId).theme, 'far');
      if (level.bossId && !locked) {
        const face = el('img', 'bf-node-boss-face', island);
        face.alt = '';
        face.draggable = false;
        const bossId = level.bossId;
        photoInto(face, () => bossPortrait(bossId));
      }
      if (locked) icon('lock', 'bf-node-lock', island);
      el('span', 'bf-node-num', node).textContent = String(level.id);
      el('span', 'bf-node-name', node).textContent = locked ? '???' : level.name.toUpperCase();
      const pips = el('span', 'bf-node-stars', node);
      for (const earned of starFlags(medal)) icon(earned ? 'star' : 'starEmpty', 'bf-node-star', pips);

      node.addEventListener('click', () => {
        if (locked) {
          lockedPress(node, opensAfter(level.id));
          return;
        }
        if (this.selected === level.id) {
          this.fight(level.id);
          return;
        }
        events.emit('ui', { kind: 'move' });
        this.select(game, level.id);
      });
      this.nodes.set(level.id, node);
    }
  }

  /** Remembers which button focus came from, so an arrow press can walk the path from there. */
  private readonly onFocusIn = (event: FocusEvent): void => {
    this.focusMove = { from: event.relatedTarget, at: event.timeStamp };
    const target = event.target;
    if (!(target instanceof HTMLButtonElement) || !this.game) return;
    const level = Number(target.dataset.level);
    // Focus from the keys shows that level's card; a mouse press selects on its click.
    if (level && target.classList.contains('bf-kb-focus') && level !== this.selected) {
      events.emit('ui', { kind: 'move' });
      this.select(this.game, level);
    }
  };

  /**
   * Arrows walk the path from one level to the next. The menu keys have
   * already moved focus to the nearest button that way; from a level node
   * the path wins instead, and off the end of the path focus goes to FIGHT
   * (forward) or stays where the menu keys put it (back).
   */
  private readonly onArrow = (event: KeyboardEvent): void => {
    const dir = ARROWS[event.code];
    const game = this.game;
    if (!dir || !game || !this.root?.isConnected) return;
    const moved = this.focusMove.at >= event.timeStamp;
    const from = moved ? this.focusMove.from : document.activeElement;
    if (!(from instanceof HTMLButtonElement) || !this.root.contains(from)) return;
    const level = Number(from.dataset.level);
    if (!level) return;
    const step = pathStep(game.save, level, dir);
    // The menu keys may have passed over another level on the way, which
    // showed its card: going on to FIGHT keeps the card of the level we left.
    if (step === null && (dir === 'right' || dir === 'down') && this.selected !== level) this.select(game, level);
    const target = step === null
      ? dir === 'right' || dir === 'down' ? this.root.querySelector<HTMLButtonElement>('.bf-level-card-fight') : null
      : this.nodes.get(step) ?? null;
    if (!target) {
      // Back past the first level: never onto another level node.
      const now = document.activeElement;
      if (now instanceof HTMLButtonElement && now.dataset.level) from.focus();
      return;
    }
    event.preventDefault();
    for (const stale of this.root.querySelectorAll('.bf-kb-focus')) stale.classList.remove('bf-kb-focus');
    target.classList.add('bf-kb-focus');
    target.focus({ preventScroll: true });
    if (step !== null) this.centre(step, true);
  };

  private fight(levelId: number): void {
    events.emit('ui', { kind: 'confirm' });
    this.callbacks.onPickLevel(levelId);
  }

  private select(game: Game, levelId: number): void {
    this.selected = levelId;
    for (const [id, node] of this.nodes) node.classList.toggle('bf-node-selected', id === levelId);
    const card = this.cardEl;
    if (!card) return;
    card.replaceChildren();
    card.classList.remove('bf-card-swap');
    void card.offsetWidth;
    card.classList.add('bf-card-swap');

    const level = LEVELS.find((entry) => entry.id === levelId)!;
    const stage = stageById(level.stageId);
    const medal = game.save.medals[String(level.id)];
    const beaten = level.id <= game.save.levelsBeaten;

    const head = el('div', 'bf-level-card-head', card);
    const art = el('div', 'bf-level-card-art', head);
    const plate = el('img', 'bf-level-card-plate', art);
    plate.alt = '';
    plate.decoding = 'sync';
    plate.src = plateUrl(stage.theme, 'far');
    if (level.bossId) {
      const face = el('img', 'bf-level-card-boss', art);
      face.alt = '';
      const bossId = level.bossId;
      photoInto(face, () => bossPortrait(bossId));
    }
    const kicker = el('div', 'bf-level-card-kicker', head);
    kicker.textContent = level.bossId ? `LEVEL ${level.id} · BOSS` : `LEVEL ${level.id}`;
    el('h2', 'bf-level-card-name', head).textContent = level.name.toUpperCase();
    el('div', 'bf-level-card-stage', head).textContent = level.bossId
      ? `${bossName(level)} waits at ${stage.name}`
      : stage.name;

    el('p', 'bf-goals-title', card).textContent = 'A star for each:';
    const goals = el('ul', 'bf-goals', card);
    const [clear, noKo, fast] = starFlags(medal);
    goal(goals, 'flag', 'Win the fight', clear);
    goal(goals, 'heart', 'Win without losing a life', noKo);
    goal(goals, 'clock', `Win in under ${formatClock(parSecondsForLevel(level))}`, fast);

    const facts = el('div', 'bf-level-card-facts', card);
    const best = medal && medal.bestFrames > 0 ? formatClock(medal.bestFrames * TIMESTEP) : null;
    const bestRow = el('div', 'bf-level-fact', facts);
    icon('trophy', 'bf-level-fact-icon', bestRow);
    el('span', '', bestRow).textContent = best ? `Your best time: ${best}` : 'No best time yet';
    if (!beaten) {
      const reward = rewardFor(level);
      if (reward) {
        const prize = el('div', 'bf-level-prize', facts);
        if (reward.portrait) {
          const face = el('img', 'bf-level-prize-face', prize);
          face.alt = '';
          face.src = reward.portrait;
        } else icon('star', 'bf-level-prize-icon', prize);
        el('span', 'bf-level-prize-text', prize).textContent = reward.text;
      }
    }

    menuButton('FIGHT!', () => this.fight(level.id), {
      tone: 'hot',
      size: 'xl',
      iconName: 'sword',
      parent: card,
      className: 'bf-level-card-fight',
    });
  }

  exit(): void {
    window.removeEventListener('keydown', this.onArrow, { capture: true });
    this.phone.removeEventListener('change', this.onPhoneChange);
    this.root?.removeEventListener('focusin', this.onFocusIn);
    this.root?.remove();
    this.root = null;
    this.view = null;
    this.cardEl = null;
    this.game = null;
    this.nodes.clear();
  }

  update(): void {}
}

function starFlags(medal: LevelMedal | undefined): [boolean, boolean, boolean] {
  return [Boolean(medal?.clear), Boolean(medal?.noKo), Boolean(medal?.fast)];
}

function goal(parent: HTMLElement, iconName: string, text: string, done: boolean): void {
  const row = el('li', `bf-goal${done ? ' bf-goal-done' : ''}`, parent);
  icon(iconName, 'bf-goal-icon', row);
  el('span', 'bf-goal-text', row).textContent = text;
  icon(done ? 'star' : 'starEmpty', 'bf-goal-star', row);
}

function bossName(level: LevelDef): string {
  return BOSSES.find((boss) => boss.id === level.bossId)?.name ?? 'A boss';
}

/** What a first win of this level gives, in words, with a picture when it is a fighter. */
function rewardFor(level: LevelDef): { text: string; portrait?: string } | null {
  const unlocks = level.unlocks;
  if (unlocks?.characterId) {
    const def = characterById(unlocks.characterId);
    return { text: `Win it to get ${def.name.toUpperCase()}!`, portrait: characterPortrait(def.id) };
  }
  if (unlocks?.powerupId) return { text: `Win it: the ${powerupById(unlocks.powerupId).name} drops in fights!` };
  if (unlocks?.stageId) return { text: `Win it to open ${stageById(unlocks.stageId).name}!` };
  if (level.id === LEVELS.length) return { text: 'Beat the final boss!' };
  return { text: 'Win it for big gold!' };
}

/** The dotted road between the islands; the part already travelled is gold. */
function pathSvg(beaten: number): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'bf-map-road');
  svg.setAttribute('viewBox', '0 0 400 400');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const points: [number, number][] = [];
  for (let index = 0; index < LEVELS.length; index += 1) {
    const row = Math.floor(index / ROW);
    const col = row % 2 === 0 ? index % ROW : ROW - 1 - (index % ROW);
    points.push([((col + 0.5) / ROW) * 400, ((row + 0.4) / (LEVELS.length / ROW)) * 400]);
  }
  const d = (upTo: number): string => {
    let out = `M ${points[0]![0]} ${points[0]![1]}`;
    for (let i = 1; i <= upTo && i < points.length; i += 1) {
      const [x0, y0] = points[i - 1]!;
      const [x1, y1] = points[i]!;
      if (y0 === y1) out += ` L ${x1} ${y1}`;
      else {
        // Swing out past the row's end and come back in on the next row.
        const out1 = x0 > 200 ? 400 - 14 : 14;
        out += ` C ${out1} ${y0} ${out1} ${y1} ${x1} ${y1}`;
      }
    }
    return out;
  };
  const road = document.createElementNS(NS, 'path');
  road.setAttribute('d', d(points.length - 1));
  road.setAttribute('class', 'bf-map-road-all');
  const done = document.createElementNS(NS, 'path');
  done.setAttribute('d', d(Math.min(beaten, points.length - 1)));
  done.setAttribute('class', 'bf-map-road-done');
  svg.append(road, done);
  return svg;
}

/** The road through every level node: dashed ahead, gold where you have been. */
function worldPath(nodes: readonly MapNode[], shape: World): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'bf-world-path');
  svg.setAttribute('viewBox', `0 0 ${shape.width} ${shape.height}`);
  svg.setAttribute('aria-hidden', 'true');
  const pieces = roadPieces(shape);
  const travelled = nodes.filter((node) => node.state === 'beaten').length;
  const make = (className: string, upTo: number): SVGPathElement => {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', roadPathData(pieces, upTo));
    path.setAttribute('class', className);
    return path;
  };
  svg.append(make('bf-world-path-shade', pieces.length), make('bf-world-path-all', pieces.length));
  if (travelled > 0) svg.append(make('bf-world-path-done', travelled));
  return svg;
}

/** What a locked level says when pressed: the win that opens it. */
function opensAfter(levelId: number): string {
  return `Win level ${levelId - 1} to open this one!`;
}
