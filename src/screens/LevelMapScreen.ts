import { TIMESTEP } from '../config';
import { events } from '../core/events';
import { characterById } from '../data/characters';
import { BOSSES } from '../data/enemies';
import { islandRoute, type IslandEvent } from '../data/islandRoutes';
import { LEVELS, levelById, WORLD_ONE_END } from '../data/levels';
import { powerupById } from '../data/powerups';
import { stageById } from '../data/stages';
import type { LevelDef, LevelMedal } from '../data/types';
import type { Game } from '../Game';
import { MENU_MOVE, type MenuDir } from '../input/menuKeys';
import { parSecondsForLevel, starTotals } from '../progress/medals';
import { plateUrl } from '../stages/plates';
import {
  boardStops, mapFor, mapNodes, nodePositions, openingLevel, pathStep, pointOnPiece, roadPathData, roadPieces,
  STARFALL, travelLevel, WIDE_STARFALL, WORLD, worldLevels, type MapNode, type Point, type World,
} from '../ui/campaignMap';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { calmMotion, counter, formatClock, formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { lockedPress } from '../ui/motion';
import { bossPortrait, characterPortrait, photoInto } from '../ui/portraits';
import type { BossArrival } from '../ui/bossArrival';
import { BossClearScreen } from './BossClearScreen';
import type { Screen } from './Screen';

export interface MapArrival {
  level: number;
  rewards: () => void;
  reveal?: BossArrival;
}

const MAP_DIR = `${import.meta.env.BASE_URL}menus/map/`;
const skyUrl = (starfall: boolean): string => MAP_DIR + (starfall ? 'starfall.svg' : 'sky.webp');
const islandUrl = (picture: string): string => `${MAP_DIR}island-${picture}.webp`;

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
    skyUrl(false), skyUrl(true),
    ...WORLD.islands.map((island) => islandUrl(island.picture)),
    ...STARFALL.islands.map((island) => islandUrl(island.picture)),
    ...LEVELS.map((level) => plateUrl(stageById(level.stageId).theme, 'card', level.id)),
  ]);
  for (const url of urls) {
    const picture = new Image();
    picture.src = url;
    void picture.decode().catch(() => undefined);
    warmMap.push(picture);
  }
}

/**
 * The campaign as a journey through a painted world: a floating island for
 * every visit, a node for every level standing on its island, and one road
 * through them all in order that never crosses itself. Beaten levels show their
 * stars, the next level pulses, locked ones are dark with a lock, and boss
 * levels are bigger and show the boss. Arrow keys walk the path. Picking a
 * level opens its card: the three goals in plain words, the best time, what
 * winning it unlocks, and a big FIGHT button. If the art cannot load, the same fights open on a board.
 */
export class LevelMapScreen implements Screen {
  private root: HTMLElement | null = null;
  private view: HTMLElement | null = null;
  private cardEl: HTMLElement | null = null;
  private nodes = new Map<number, HTMLButtonElement>();
  /** Phones get the wide world that scrolls sideways; the same line the phone styles use. */
  private readonly phone = window.matchMedia('(max-height: 500px), (max-width: 900px)');
  private readonly resize = new ResizeObserver(() => this.centre(this.selected, false));
  private selected = 1;
  private game: Game | null = null;
  constructor(
    private readonly callbacks: {
      onPickLevel: (levelId: number) => void;
      arrival?: MapArrival;
      onBack: () => void;
    },
  ) {}

  enter(game: Game): void {
    this.game = game;
    game.input.setGameplayControlsActive(false);
    const root = menuRoot(game, 'bf-map-screen', 'finale');
    this.root = root;
    const { right, bar } = topBar(root, { title: 'CAMPAIGN', onBack: this.callbacks.onBack, backLabel: 'Back to pick your fight' });
    const { arrival } = this.callbacks;
    const counters = arrival ? el('button', 'bf-counters bf-map-rewards', right) : el('div', 'bf-counters', right);
    if (arrival) {
      counters.addEventListener('click', arrival.rewards);
      el('span', 'bf-map-rewards-label', counters).textContent = 'REWARDS';
    }
    const stars = starTotals(game.save);
    counter(counters, 'gold', formatCount(game.save.gold), 'Gold');
    counter(counters, 'star', `${stars.earned}/${stars.possible}`, 'Stars');

    const travel = el('button', 'bf-map-travel');
    travel.type = 'button';
    bar.insertBefore(travel, right);
    travel.addEventListener('click', () => {
      const destination = travelLevel(game.save, this.selected);
      if (destination === null) {
        lockedPress(travel, `Beat level ${WORLD_ONE_END} to visit Starfall Isles!`);
        root.querySelector('.bf-lock-say')?.classList.add('bf-travel-say');
        return;
      }
      events.emit('ui', { kind: 'move' });
      this.openWorld(game, destination);
      if (travel.classList.contains('bf-kb-focus')) this.focusLevel(destination);
    });

    const body = el('div', 'bf-map', root);
    const view = el('div', 'bf-map-view', body);
    view.dataset.content = '';
    this.view = view;
    this.phone.addEventListener('change', this.onPhoneChange);
    this.resize.observe(view);
    this.cardEl = el('aside', 'bf-level-card', body);
    this.cardEl.dataset.content = '';
    this.openWorld(game, arrival?.level ?? openingLevel(game.save));
    root.addEventListener(MENU_MOVE, this.onMove);
    root.addEventListener('focusin', this.onFocusIn);
    if (!arrival?.reveal) events.emit('music', { mood: 'menu' });
    if (arrival?.reveal) {
      game.screens.push(new BossClearScreen(arrival.reveal, () => game.screens.pop(), root));
    }
  }

  /** Both the travel button and the road crossing the boundary land here. */
  private openWorld(game: Game, levelId: number): void {
    const root = this.root;
    const view = this.view;
    if (!root || !view || levelId > openingLevel(game.save)) return;
    this.selected = levelId;
    const starfall = levelId > WORLD_ONE_END;
    const locked = travelLevel(game.save, levelId) === null;
    root.classList.toggle('bf-starfall', starfall);
    const title = root.querySelector<HTMLElement>('.bf-screen-title')!;
    title.textContent = starfall ? 'STARFALL ISLES' : 'CAMPAIGN';
    const lit = Math.min(game.save.levelsBeaten, LEVELS.length) - WORLD_ONE_END;
    const total = LEVELS.length - WORLD_ONE_END;
    el('span', 'bf-map-chapter', title).textContent = starfall
      ? `WORLD 2 · ${lit}/${total} CLEARED`
      : 'WORLD 1';
    const travel = root.querySelector<HTMLButtonElement>('.bf-map-travel')!;
    travel.replaceChildren();
    travel.setAttribute('aria-disabled', String(locked));
    if (locked) icon('lock', 'bf-travel-lock', travel);
    travel.setAttribute('aria-label', starfall ? 'Return to World 1'
      : locked ? `Starfall Isles, beat level ${WORLD_ONE_END} to open World 2` : 'Go to World 2, Starfall Isles');
    const label = el('span', '', travel);
    label.textContent = starfall ? '◀ WORLD 1' : 'STARFALL ISLES';
    el('small', '', label).textContent = starfall ? `Levels 1 to ${WORLD_ONE_END}`
      : locked ? `Beat level ${WORLD_ONE_END} for World 2` : 'Go to World 2 ▶';

    view.classList.remove('bf-map-view-board');
    view.replaceChildren();
    root.querySelector('.bf-map-sky')?.remove();
    const scene = root.querySelector('.bf-scene');
    const sky = el('img', 'bf-map-sky');
    sky.alt = '';
    sky.draggable = false;
    sky.decoding = 'sync';
    sky.addEventListener('error', () => { if (sky.isConnected) this.fallBack(game); }, { once: true });
    sky.src = skyUrl(starfall);
    scene?.insertBefore(sky, scene.querySelector('.bf-scene-motes'));
    this.drawWorld(game, view);
    this.select(game, levelId);
    if (starfall) events.emit('starfallArrival', { levelsBeaten: game.save.levelsBeaten });
  }

  /** The islands, the path and a node for every level, in the world that suits the screen. */
  private drawWorld(game: Game, view: HTMLElement): void {
    const calm = calmMotion(game);
    const shape = this.selected > WORLD_ONE_END ? WIDE_STARFALL : mapFor(this.selected, this.phone.matches);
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
      picture.addEventListener('error', () => {
        if (picture.isConnected) this.fallBack(game);
      }, { once: true });
      picture.src = islandUrl(island.picture);
    }

    const positions = nodePositions(shape);
    const nodes = mapNodes(game.save, worldLevels(shape));
    world.appendChild(worldPath(nodes, shape));
    for (const node of nodes) {
      const at = positions.get(node.levelId)!;
      const level = levelById(node.levelId);
      const button = this.nodeButton(game, world, node, level);
      button.style.left = pct(at.x, shape.width);
      button.style.top = pct(at.y, shape.height);
    }
    if (!calm) world.classList.add('bf-world-live');
    this.markSelection();
    // On a phone the world scrolls sideways: open on the level picked.
    requestAnimationFrame(() => this.centre(this.selected, false));
  }

  /** Turning a phone or resizing the window across the phone line redraws the world to suit. */
  private readonly onPhoneChange = (): void => {
    const view = this.view;
    if (!this.game || !view || !view.isConnected || view.classList.contains('bf-map-view-board')) return;
    const focused = document.activeElement instanceof HTMLElement && view.contains(document.activeElement);
    this.drawWorld(this.game, view);
    if (focused) this.focusLevel(this.selected);
  };

  private markSelection(): void {
    for (const [id, node] of this.nodes) {
      node.classList.toggle('bf-node-selected', id === this.selected);
      node.toggleAttribute('data-menu-first', id === this.selected);
    }
  }

  private focusLevel(level: number): void {
    const node = this.nodes.get(level);
    if (!node) return;
    node.classList.add('bf-kb-focus');
    node.focus({ preventScroll: true });
    this.centre(level, false);
  }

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
    const fallback = parent.classList.contains('bf-map-board');
    const disc = el('span', fallback ? 'bf-node-island' : 'bf-node-disc', button);
    if (fallback) {
      const plate = el('img', 'bf-node-plate', disc);
      plate.alt = '';
      plate.draggable = false;
      plate.decoding = 'sync';
      plate.addEventListener('error', () => plate.remove(), { once: true });
      plate.src = plateUrl(stageById(level.stageId).theme, 'card', level.id);
    }
    if (node.boss && level.bossId && !(fallback && locked)) {
      const face = el('img', 'bf-node-boss-face', disc);
      face.alt = '';
      face.draggable = false;
      const bossId = level.bossId;
      photoInto(face, () => bossPortrait(bossId));
    }
    if (locked) icon('lock', 'bf-node-lock', !fallback && level.id > WORLD_ONE_END ? button : disc);
    // A level's number sits on its disc; a boss's on a tag above the face.
    el('span', 'bf-node-num', node.boss || fallback ? button : disc).textContent = String(level.id);
    if (fallback) el('span', 'bf-node-name', button).textContent = locked ? '???' : level.name.toUpperCase();
    if (node.state === 'beaten' || fallback) {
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

  /** Keep the selection, focus and the travel control if any map art fails. */
  private fallBack(game: Game): void {
    const view = this.view;
    if (!view || !view.isConnected || view.classList.contains('bf-map-view-board')) return;
    const focused = view.contains(document.activeElement);
    this.root?.querySelector('.bf-map-sky')?.remove();
    view.replaceChildren();
    view.classList.add('bf-map-view-board');
    this.nodes.clear();
    const board = el('div', 'bf-map-board', view);
    const levels = worldLevels(mapFor(this.selected, false));
    const nodes = mapNodes(game.save, levels);
    const columns = this.selected > WORLD_ONE_END ? 3 : 4;
    const stops = boardStops(nodes.length, columns);
    board.style.setProperty('--columns', String(columns));
    board.appendChild(pathSvg(stops, columns, nodes.filter((node) => node.state === 'beaten').length));
    nodes.forEach((node, index) => {
      const button = this.nodeButton(game, board, node, levels[index]!);
      button.style.gridRow = String(stops[index]!.y + 1);
      button.style.gridColumn = String(stops[index]!.x + 1);
    });
    this.markSelection();
    if (focused) this.focusLevel(this.selected);
  }

  private readonly onFocusIn = (event: FocusEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement) || !this.game) return;
    const level = Number(target.dataset.level);
    // Focus from the keys shows that level's card; a mouse press selects on its click.
    if (!level || !target.classList.contains('bf-kb-focus')) return;
    this.centre(level, true);
    if (level <= openingLevel(this.game.save) && level !== this.selected) {
      events.emit('ui', { kind: 'move' });
      this.select(this.game, level);
    }
  };

  /** The d-pad and keyboard follow the same road, including the crossing between worlds. */
  private readonly onMove = (event: Event): void => {
    const from = event.target;
    const game = this.game;
    if (!game || !this.root || !(from instanceof HTMLButtonElement)) return;
    const dir = (event as CustomEvent<MenuDir>).detail;
    const level = Number(from.dataset.level);
    let target: HTMLButtonElement | null;
    if (level) {
      const step = pathStep(game.save, level, dir);
      if (step !== null) {
        event.preventDefault();
        if (!this.nodes.has(step)) this.openWorld(game, step);
        this.focusLevel(step);
        return;
      }
      const forward = dir === 'right' || dir === 'down';
      target = this.root.querySelector(forward ? '.bf-level-card-fight' : '.bf-map-travel');
    } else if (from.matches('.bf-level-card-fight') && dir === 'up') {
      target = this.root.querySelector('.bf-map-travel');
    } else if ((from.matches('.bf-level-card-fight') && dir === 'left')
      || (from.matches('.bf-topbar button') && dir === 'down')) {
      event.preventDefault();
      this.focusLevel(this.selected);
      return;
    } else {
      return;
    }
    if (!target) return;
    event.preventDefault();
    target.classList.add('bf-kb-focus');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  };

  private fight(levelId: number): void {
    if (!this.game || levelId > openingLevel(this.game.save) || !this.nodes.has(levelId)) return;
    events.emit('ui', { kind: 'confirm' });
    this.callbacks.onPickLevel(levelId);
  }

  private select(game: Game, levelId: number): void {
    if (levelId > openingLevel(game.save) || !this.nodes.has(levelId)) return;
    this.selected = levelId;
    this.markSelection();
    const card = this.cardEl;
    if (!card) return;
    card.replaceChildren();
    card.scrollTop = 0;
    card.classList.remove('bf-card-swap');
    void card.offsetWidth;
    card.classList.add('bf-card-swap');

    const level = levelById(levelId);
    const medal = game.save.medals[String(level.id)];
    const beaten = level.id <= game.save.levelsBeaten;

    const route = islandRoute(level.stageId, levelId);
    if (route) {
      islandBrief(card, level, medal, route.event, route.hint);
    } else {
      this.classicBrief(card, level, medal, beaten);
    }
    menuButton('FIGHT!', () => this.fight(level.id), {
      tone: 'hot',
      size: 'xl',
      iconName: 'sword',
      parent: card,
      className: 'bf-level-card-fight',
    });
  }

  private classicBrief(card: HTMLElement, level: LevelDef, medal: LevelMedal | undefined, beaten: boolean): void {
    const stage = stageById(level.stageId);
    const head = el('div', 'bf-level-card-head', card);
    const art = el('div', 'bf-level-card-art', head);
    const plate = el('img', 'bf-level-card-plate', art);
    plate.alt = '';
    plate.decoding = 'sync';
    plate.addEventListener('error', () => plate.remove(), { once: true });
    plate.src = plateUrl(stage.theme, 'card', level.id);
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

    el('p', 'bf-goals-title', card).textContent = 'Earn a star for each goal';
    const goals = el('ul', 'bf-goals', card);
    const [clear, noKo, fast] = starFlags(medal);
    goal(goals, 'flag', 'Win the fight', clear);
    goal(goals, 'heart', 'Win without losing a life', noKo);
    goal(goals, 'clock', `Win in under ${formatClock(parSecondsForLevel(level))}`, fast);

    const facts = el('div', 'bf-level-card-facts', card);
    const best = medal && medal.bestFrames > 0 ? formatClock(medal.bestFrames * TIMESTEP) : null;
    const bestRow = el('div', 'bf-level-fact', facts);
    icon('trophy', 'bf-level-fact-icon', bestRow);
    el('span', '', bestRow).textContent = best ? `Best time ${best}` : 'No best time yet';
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
  }

  exit(): void {
    this.root?.removeEventListener(MENU_MOVE, this.onMove);
    this.phone.removeEventListener('change', this.onPhoneChange);
    this.resize.disconnect();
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

// The same landmark the player will encounter in the fight.
const islandTiles: Record<IslandEvent, number> = {
  ferry: 0, breaker: 6, thunder: 1, pendulum: 2, fountain: 3, honey: 4, gates: 9, comets: 10, eclipse: 11,
};

function islandBrief(card: HTMLElement, level: LevelDef, medal: LevelMedal | undefined, event: IslandEvent, hint: string): void {
  const art = el('div', 'bf-route-art', card);
  const stage = stageById(level.stageId);
  const plate = el('img', 'bf-level-card-plate', art);
  plate.alt = '';
  plate.src = plateUrl(stage.theme, 'card', level.id);
  plate.addEventListener('error', () => plate.remove(), { once: true });
  const emblem = el('span', 'bf-route-emblem', art);
  const tile = islandTiles[event];
  emblem.style.backgroundImage = `url("${import.meta.env.BASE_URL}backgrounds/starfall-events.webp")`;
  emblem.style.backgroundPosition = `${tile % 3 * 50}% ${Math.floor(tile / 3) * 100 / 3}%`;

  const detail = el('div', 'bf-route-detail', card);
  el('div', 'bf-level-card-kicker', detail).textContent =
    `LEVEL ${level.id} · ${level.bossId ? bossName(level).toUpperCase() : stage.name.toUpperCase()}`;
  el('h2', 'bf-level-card-name', detail).textContent = level.name.toUpperCase();
  el('p', 'bf-stage-hint', detail).textContent = hint;

  const goals = el('ul', 'bf-goals', card);
  goals.setAttribute('aria-label', 'Star goals');
  const [clear, noKo, fast] = starFlags(medal);
  goal(goals, '', 'Win the fight', clear);
  goal(goals, '', 'Keep every life', noKo);
  goal(goals, '', `Under ${formatClock(parSecondsForLevel(level))}`, fast);
  const prize = el('div', 'bf-route-prize', card);
  if (medal && medal.bestFrames > 0) {
    icon('trophy', 'bf-icon', prize);
    el('span', '', prize).textContent = `Best ${formatClock(medal.bestFrames * TIMESTEP)}`;
  } else if (level.unlocks?.stageId) {
    icon('trophy', 'bf-icon', prize);
    el('span', '', prize).textContent = 'Win this arena for other modes';
  } else {
    icon('gold', 'bf-icon', prize);
    el('span', '', prize).textContent = `Win ${level.goldReward} gold`;
  }
}

function starFlags(medal: LevelMedal | undefined): [boolean, boolean, boolean] {
  return [Boolean(medal?.clear), Boolean(medal?.noKo), Boolean(medal?.fast)];
}

function goal(parent: HTMLElement, iconName: string, text: string, done: boolean): void {
  const row = el('li', `bf-goal${done ? ' bf-goal-done' : ''}`, parent);
  row.setAttribute('aria-label', `${text}, ${done ? 'star earned' : 'star not yet earned'}`);
  if (iconName) icon(iconName, 'bf-goal-icon', row);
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
  if (unlocks?.powerupId) return { text: `Win to unlock ${powerupById(unlocks.powerupId).name} in fights!` };
  if (unlocks?.stageId === level.stageId) return { text: 'Win to play here in other modes!' };
  if (unlocks?.stageId) return { text: `Win it to open ${stageById(unlocks.stageId).name}!` };
  if (level.id === WORLD_ONE_END) return { text: 'Win to open Starfall Isles!' };
  if (level.id === LEVELS.length) return { text: 'Light the last star!' };
  return { text: 'Win it for big gold!' };
}

/** The dotted road between the islands; the part already travelled is gold. */
function pathSvg(stops: readonly Point[], columns: number, beaten: number): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'bf-map-road');
  svg.setAttribute('viewBox', '0 0 400 400');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const rows = Math.ceil(stops.length / columns);
  const points = stops.map(({ x, y }) => [(x + 0.5) * 400 / columns, (y + 0.4) * 400 / rows] as const);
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
  if (nodes[0]!.levelId > WORLD_ONE_END) {
    // A star at each link stays dark until the fight leading to it is won.
    if (travelled) svg.append(make('bf-starlight', travelled));
    pieces.forEach((piece, i) => {
      const { x, y } = pointOnPiece(piece, 0.5);
      const star = document.createElementNS(NS, 'polygon');
      star.setAttribute('points', '0,-2.6 .7,-.7 2.2,0 .7,.7 0,2.6 -.7,.7 -2.2,0 -.7,-.7');
      star.setAttribute('transform', `translate(${x} ${y})`);
      star.setAttribute('class', i < travelled ? 'bf-link-lit' : 'bf-link-dark');
      svg.append(star);
    });
  }
  return svg;
}

/** What a locked level says when pressed: the win that opens it. */
function opensAfter(levelId: number): string {
  return `Win level ${levelId - 1} to open this one!`;
}
