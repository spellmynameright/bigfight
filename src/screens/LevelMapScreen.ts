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
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { counter, formatClock, formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { bossPortrait, characterPortrait, photoInto } from '../ui/portraits';
import type { Screen } from './Screen';

/** Levels per row of the journey. Every fourth level is a boss, so each row ends on one. */
const ROW = 4;

/**
 * The campaign as a journey: sixteen islands, each painted with its own
 * stage, four to a row and snaking down, every row ending on its boss.
 * Beaten levels show their three stars, the next level glows, locked ones
 * stay dark. Picking a level opens its card: the three goals in plain
 * words, the best time, what winning it unlocks, and a big FIGHT button.
 */
export class LevelMapScreen implements Screen {
  private root: HTMLElement | null = null;
  private cardEl: HTMLElement | null = null;
  private nodes = new Map<number, HTMLButtonElement>();
  private selected = 1;

  constructor(
    private readonly callbacks: {
      onPickLevel: (levelId: number) => void;
      onBack: () => void;
    },
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const root = menuRoot(game, 'bf-map-screen', 'finale');
    this.root = root;
    const { right } = topBar(root, { title: 'CAMPAIGN', onBack: this.callbacks.onBack, backLabel: 'Back to pick your fight' });
    const counters = el('div', 'bf-counters', right);
    const stars = starTotals(game.save);
    counter(counters, 'gold', formatCount(game.save.gold), 'Gold');
    counter(counters, 'star', `${stars.earned}/${stars.possible}`, 'Stars');

    const body = el('div', 'bf-map', root);
    const board = el('div', 'bf-map-board', body);
    board.dataset.content = '';
    const beaten = game.save.levelsBeaten;
    const next = Math.min(beaten + 1, LEVELS.length);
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
          + (isNext ? ' bf-node-next bf-level-next' : '')
          + (locked ? ' bf-node-locked' : '')
          + (level.bossId ? ' bf-node-boss' : ''),
        board,
      ) as HTMLButtonElement;
      node.type = 'button';
      node.disabled = locked;
      node.dataset.level = String(level.id);
      node.style.gridRow = String(row + 1);
      node.style.gridColumn = String(col + 1);
      node.style.setProperty('--i', String(index));
      node.setAttribute('aria-label', locked ? `Level ${level.id}, locked` : `Level ${level.id}, ${level.name}`);

      const island = el('span', 'bf-node-island', node);
      const plate = el('img', 'bf-node-plate', island);
      plate.alt = '';
      plate.draggable = false;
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
        if (locked) return;
        if (this.selected === level.id) {
          this.fight(level.id);
          return;
        }
        events.emit('ui', { kind: 'move' });
        this.select(game, level.id);
      });
      this.nodes.set(level.id, node);
    }

    this.cardEl = el('aside', 'bf-level-card', body);
    this.cardEl.dataset.content = '';
    this.select(game, next);
    events.emit('music', { mood: 'menu' });
  }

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
    this.root?.remove();
    this.root = null;
    this.cardEl = null;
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
  if (unlocks?.powerupId) return { text: `Win it to get the ${powerupById(unlocks.powerupId).name}!` };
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
