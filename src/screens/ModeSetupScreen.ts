import { events } from '../core/events';
import { bossById } from '../data/enemies';
import { LEVELS, WORLD_ONE_END } from '../data/levels';
import { MODES, MODE_TUNING, rushCourse, type WildId } from '../data/modes';
import { stageById } from '../data/stages';
import type { SaveData } from '../data/types';
import type { Game } from '../Game';
import { type RoadRequest } from '../match/modePlans';
import { unlockedCharacters } from '../progression';
import { el } from '../ui/dom';
import { HUB_MODES } from '../ui/hubModes';
import { icon } from '../ui/icons';
import { calmMotion, formatClock, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { MOTION } from '../ui/motion';
import { showPrizes, type Prize, type PrizeShow } from '../ui/prize';
import { bestsOf, noteBests, seenBest } from '../ui/prizeMemory';
import { launchField, launchMetres, ROAD_PLACES, stageChoices, wildChoices, winsInARow, type OfflineMode } from '../ui/modePages';
import { pictureSvg, WILD_PICTURES } from '../ui/pagePictures';
import {
  bossFootprint, changeWorld, fighterFootprint, heartRow, pictureCard, sceneBadge, standing, warmPictures, worldUrls,
} from '../ui/pageScene';
import { bossShot, characterPortrait, enemyShot, fighterShot, photoInto } from '../ui/portraits';
import type { PlateTheme } from '../stages/plates';
import type { Screen } from './Screen';
import '../ui/pages.css';

export interface SetupPicks {
  stageId: string;
  cpu: number;
  stocks: number;
  wildId: WildId;
  characterId?: string;
  weaponId?: string;
}

const ROAD_STOPS = {
  duel: 'One on One',
  ffa: 'Everyone Fights Everyone',
  team: 'Team Fight',
  rival: 'Fight Your Main Foe',
  boss: 'Final Fight',
} as const;

const SKILLS = [
  { value: 2, label: 'Easy', stars: 1 },
  { value: 4, label: 'Medium', stars: 2 },
  { value: 7, label: 'Hard', stars: 3 },
] as const;

/** Each mode's own world, behind its page. Quick Battle and Endless show the picked stage. */
const WORLDS: Record<OfflineMode, PlateTheme> = {
  quick: 'rooftop', endless: 'rooftop', road: 'peak', bossRush: 'volcano', launch: 'launch', wild: 'ghostship',
};
warmPictures([...new Set(Object.values(WORLDS))].flatMap(worldUrls));

/** The fighter a set-up page opens with, before one is picked. */
const FIRST_FIGHTER = 'volt';

/**
 * Takes the photograph that stands in for the live fighter on a set-up
 * page's first frames while the title or the hub sits idle, so pressing a
 * mode does not wait for it. Taking it again is free.
 */
export function warmSetupFighter(save: SaveData): void {
  if (typeof window === 'undefined') return;
  const take = (): void => { fighterShot(FIRST_FIGHTER, save.skins[FIRST_FIGHTER]); };
  if ('requestIdleCallback' in window) window.requestIdleCallback(take, { timeout: 4000 });
  else setTimeout(take, 1500);
}

/** Where your fighter stands on the Quick Battle and Endless stage, and how tall they are there, in stage units. */
const HERO_X = -0.55;
const HERO_TALL = 2.35 * 0.72;
/** Share of a full-body photograph's height the fighter fills. */
const SHOT_FILL = 0.98;
/** Ms the live fighter takes to pop in, under the photograph, before the photograph fades. */
const POP_MS = 400;
/** The phone layout's media query, the same as the pages' CSS. */
const PHONE = '(max-height: 520px)';

export const ROAD_DIFFICULTY: RoadRequest['difficulty'] = 'normal';

export class ModeSetupScreen implements Screen {
  private root: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private resizeWild: (() => void) | undefined;
  /** The photograph standing in for the live fighter until the stage has drawn them. */
  private still: HTMLImageElement | null = null;
  private liveSince = 0;
  /** An empty box over the live fighter that a prize's ribbon keeps clear of. */
  private fighterBox: HTMLElement | null = null;
  private show: PrizeShow | null = null;
  private timers: number[] = [];
  private placeFlags: (() => void) | undefined;

  constructor(
    private readonly mode: OfflineMode,
    private readonly picks: SetupPicks,
    private readonly onNext: () => void,
    private readonly onBack: () => void,
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const { mode, picks } = this;
    const { save } = game;
    const calm = calmMotion(game);
    const art = HUB_MODES.find(({ id }) => id === mode)!;
    const root = this.root = menuRoot(game, `bf-pages bf-setup bf-setup-${mode}`, art.theme);
    root.dataset.setup = mode;
    root.style.setProperty('--page-accent', art.color);
    if (mode === 'quick' || mode === 'endless') this.keepOpenStage(save);
    changeWorld(root, mode === 'quick' || mode === 'endless' ? stageById(picks.stageId).theme : WORLDS[mode], true);
    const { right } = topBar(root, { title: MODES[mode].name, onBack: this.onBack });

    const body = el('div', 'bf-setup-body', root);
    const world = el('div', 'bf-setup-world', body);
    world.dataset.scene = '';
    const badges = el('div', 'bf-setup-badges', body);
    el('p', 'bf-setup-line', badges).textContent = MODES[mode].description;
    const footer = el('div', 'bf-page-actions bf-setup-actions', root);
    const fighterId = picks.characterId ?? FIRST_FIGHTER;
    /** Each best badge, with the key its number is kept under and how it is written. */
    const cheers: [string, HTMLElement, (value: number) => string][] = [];

    if (mode === 'quick') {
      cheers.push(['quick', sceneBadge(badges, 'trophy', 'Best', winsInARow(save.records.quickBest)), winsInARow]);
      this.versus(world, game, fighterId);
      const side = el('div', 'bf-setup-side', body);
      this.skill(side);
      this.lives(side);
      this.stages(footer, save, root, calm);
    } else if (mode === 'endless') {
      const best = picks.characterId ? save.records.endless[picks.characterId] : Math.max(0, ...Object.values(save.records.endless));
      cheers.push([picks.characterId ? `endless:${picks.characterId}` : 'endless', sceneBadge(badges, 'trophy', 'Best wave', best ? String(best) : 'None yet'), String]);
      const lives = sceneBadge(badges, 'heart', 'Lives to start', String(MODE_TUNING.endless.startingStocks));
      heartRow(lives, MODE_TUNING.endless.startingStocks);
      this.horde(world, game, fighterId);
      this.stages(footer, save, root, calm);
    } else if (mode === 'road') {
      const best = picks.characterId ? save.records.road[picks.characterId] : Math.max(0, ...Object.values(save.records.road));
      cheers.push([picks.characterId ? `road:${picks.characterId}` : 'road', sceneBadge(badges, 'trophy', 'Best road score', best ? (best / 10).toFixed(1) : 'None yet'), (value) => (value / 10).toFixed(1)]);
      this.road(world, save, fighterId);
    } else if (mode === 'bossRush') {
      // Keep the original locked silhouettes until the first world is clear.
      const lineup = rushCourse(Math.max(WORLD_ONE_END, save.levelsBeaten));
      const rows = lineup.length > 5 ? 2 : 1;
      // A second row needs the whole stage. Put both records beside the title.
      const records = rows === 2 ? right : badges;
      if (rows === 2) footer.prepend(badges);
      sceneBadge(records, 'clock', 'Best time', save.records.bossRushFrames
        ? `${formatClock(save.records.bossRushFrames / 60)} · ${save.records.bossRushCourse} bosses` : 'None yet', rows === 1 ? 'bf-rush-clock' : '');
      cheers.push(['bossRush', sceneBadge(records, 'trophy', 'Most bosses beaten', String(save.records.bossRushBest)), String]);
      this.bosses(world, save, fighterId, lineup, rows);
    } else if (mode === 'wild') {
      sceneBadge(badges, 'trophy', 'Fights won', `${save.wild.length} of ${wildChoices(save).length}`);
      // On a big screen you stand beside the posters, the way the other set-up pages show you.
      if (!matchMedia(PHONE).matches) {
        const host = el('div', 'bf-setup-hero bf-wild-hero', world);
        host.dataset.scene = '';
        this.liveHero(host, game, fighterId);
      }
      this.wild(world, footer, save);
    } else {
      // You stand ready behind the bag, the way Quick Battle and Endless Waves show you.
      const host = el('div', 'bf-setup-hero bf-launch-hero', world);
      host.dataset.scene = '';
      this.liveHero(host, game, fighterId);
      const best = this.launch(world, badges, save);
      if (best) cheers.push(['launch', best.badge, (value) => `${launchMetres(value)} · ${best.name}`]);
    }
    this.cheerBests(save, cheers);
    if (picks.characterId && (mode === 'road' || mode === 'endless')) {
      const fighter = unlockedCharacters(save).find(({ id }) => id === picks.characterId);
      if (fighter) sceneBadge(badges, 'crown', 'Fighter', fighter.name);
    }

    menuButton('PICK FIGHTER ▶', () => {
      events.emit('ui', { kind: 'confirm' });
      this.onNext();
    }, { tone: 'go', size: 'lg', parent: footer, className: 'bf-setup-go' });
  }

  /**
   * A best beaten since this page last showed counts up on its badge with
   * its moment. The best is already in the save; this only shows it.
   */
  private cheerBests(save: SaveData, cheers: readonly [string, HTMLElement, (value: number) => string][]): void {
    const now = bestsOf(save);
    const prizes: Prize[] = [];
    const keys: string[] = [];
    for (const [key, badge, format] of cheers) {
      const to = now[key] ?? 0;
      const from = seenBest(save, key);
      if (to <= from) continue;
      keys.push(key);
      const value = badge.querySelector<HTMLElement>('.bf-scene-badge-value')!;
      prizes.push({ look: 'best', spot: badge, title: 'New best!', facts: [format(to)], count: { node: value, from, to, format: (shown) => format(Math.round(shown)) } });
    }
    if (prizes.length === 0) return;
    noteBests(save, keys);
    const root = this.root;
    this.timers.push(window.setTimeout(() => {
      if (this.root === root) this.show = showPrizes(prizes);
    }, MOTION.enter));
  }

  /**
   * Your fighter, live on the stage, with a photograph of them standing
   * exactly where they will stand, so the page's first frame already has
   * them; the photograph fades once the live fighter has popped in.
   */
  private liveHero(host: HTMLElement, game: Game, fighterId: string): void {
    const skin = game.save.skins[fighterId];
    const stage = this.stage = new MenuStage(host, { calm: calmMotion(game), span: 2.4, drawsPast: true });
    stage.fighter(fighterId, { x: HERO_X, turn: 0.55, pose: 'stance', ring: true, skin });
    stage.measure();
    const still = el('img', 'bf-setup-still', host);
    still.alt = '';
    still.decoding = 'sync';
    still.src = fighterShot(fighterId, skin);
    const box = this.fighterBox = el('div', 'bf-setup-keep-clear', host);
    box.dataset.keepClear = '';
    box.setAttribute('aria-hidden', 'true');
    this.placeFighterBox();
    if (!this.placeStill(still)) { still.remove(); return; }
    this.still = still;
    this.liveSince = 0;
  }

  /**
   * Stands the photograph where the live fighter stands now. The page can
   * still be settling its size on the first frames, so this runs every frame
   * the photograph shows, and the two never drift apart.
   */
  private placeStill(still: HTMLImageElement): boolean {
    const feet = this.stage?.project(HERO_X, 0);
    const head = this.stage?.project(HERO_X, HERO_TALL);
    if (!feet || !head || feet.y <= head.y) return false;
    const size = (feet.y - head.y) / SHOT_FILL;
    still.style.width = still.style.height = `${size.toFixed(1)}px`;
    still.style.left = `${(feet.x - size / 2).toFixed(1)}px`;
    still.style.top = `${((feet.y + head.y) / 2 - size / 2).toFixed(1)}px`;
    return true;
  }

  /** Keeps the empty box over the live fighter, head to feet. */
  private placeFighterBox(): void {
    const box = this.fighterBox;
    const feet = this.stage?.project(HERO_X, 0);
    const head = this.stage?.project(HERO_X, HERO_TALL);
    if (!box || !feet || !head || feet.y <= head.y) return;
    const tall = feet.y - head.y;
    const left = `${(feet.x - tall * 0.3).toFixed(0)}px`;
    const top = `${head.y.toFixed(0)}px`;
    if (box.style.left === left && box.style.top === top) return;
    box.style.left = left;
    box.style.top = top;
    box.style.width = `${(tall * 0.6).toFixed(0)}px`;
    box.style.height = `${tall.toFixed(0)}px`;
  }

  /** A stage that is not open yet is never the pick. */
  private keepOpenStage(save: SaveData): void {
    const rows = stageChoices(save);
    if (!rows.some(({ stage, open }) => open && stage.id === this.picks.stageId)) {
      this.picks.stageId = rows.find(({ open }) => open)!.stage.id;
    }
  }

  /** The picked stage's painting fills the page; the cards change it. */
  private stages(footer: HTMLElement, save: SaveData, root: HTMLElement, calm: boolean): void {
    const strip = el('div', 'bf-setup-strip', footer);
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Pick a stage');
    const cards: HTMLElement[] = [];
    for (const { stage, open, hint } of stageChoices(save)) {
      const card = pictureCard(strip, { name: stage.name, theme: stage.theme, locked: !open, hint }, 'bf-stage-card');
      card.dataset.pick = stage.id;
      if (open) {
        card.addEventListener('click', () => {
          this.picks.stageId = stage.id;
          events.emit('ui', { kind: 'move' });
          this.markChoice(cards, stage.id);
          changeWorld(root, stage.theme, calm);
        });
      }
      cards.push(card);
    }
    this.markChoice(cards, this.picks.stageId);
  }

  /** You against a computer player whose face you meet in the fight. */
  private versus(world: HTMLElement, game: Game, fighterId: string): void {
    const host = el('div', 'bf-setup-hero', world);
    host.dataset.scene = '';
    this.liveHero(host, game, fighterId);
    el('b', 'bf-setup-vs', world).textContent = 'VS';
    const cpu = el('div', 'bf-setup-cpu', world);
    cpu.dataset.scene = '';
    const shadow = el('img', 'bf-setup-cpu-photo', cpu);
    shadow.alt = '';
    photoInto(shadow, () => fighterShot('grim'));
    el('b', 'bf-setup-cpu-mark', cpu).textContent = '?';
  }

  /** You against the waves: the enemies they are made of. */
  private horde(world: HTMLElement, game: Game, fighterId: string): void {
    const host = el('div', 'bf-setup-hero', world);
    host.dataset.scene = '';
    this.liveHero(host, game, fighterId);
    const crowd = el('div', 'bf-setup-crowd', world);
    for (const enemy of ['skeleton', 'slime', 'ghost', 'miniEagle']) {
      const photo = el('img', `bf-setup-foe bf-setup-foe-${enemy}`, crowd);
      photo.alt = '';
      photo.dataset.scene = '';
      photoInto(photo, () => enemyShot(enemy));
    }
  }

  private skill(parent: HTMLElement): void {
    el('h2', 'bf-setup-heading', parent).textContent = 'Computer player';
    const group = el('div', 'bf-setup-skills', parent);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Computer player');
    group.dataset.option = 'cpu';
    const cards: HTMLElement[] = SKILLS.map(({ value, label, stars }) => {
      const card = pictureCard(group, { name: label, drawing: Array.from({ length: 3 }, (_, i) => pictureSvg(i < stars ? 'star' : 'starEmpty')).join('') }, 'bf-skill-card');
      card.dataset.pick = String(value);
      card.addEventListener('click', () => {
        this.picks.cpu = value;
        events.emit('ui', { kind: 'move' });
        this.markChoice(cards, String(value));
      });
      return card;
    });
    this.markChoice(cards, String(this.picks.cpu));
  }

  /** Lives as hearts: press the third heart for three lives. */
  private lives(parent: HTMLElement): void {
    const heading = el('h2', 'bf-setup-heading', parent);
    const group = el('div', 'bf-setup-lives', parent);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Lives');
    group.dataset.option = 'stocks';
    const buttons = Array.from({ length: MODE_TUNING.maxStocks }, (_, index) => {
      const count = index + 1;
      const button = el('button', 'bf-life', group);
      button.type = 'button';
      button.dataset.pick = String(count);
      button.setAttribute('aria-label', `${count} ${count === 1 ? 'life' : 'lives'}`);
      icon('heart', '', button);
      el('span', 'bf-life-number', button).textContent = String(count);
      button.addEventListener('click', () => {
        this.picks.stocks = count;
        events.emit('ui', { kind: 'move' });
        show();
      });
      return button;
    });
    const show = () => {
      heading.textContent = `Lives: ${this.picks.stocks}`;
      for (const button of buttons) {
        const count = Number(button.dataset.pick);
        button.classList.toggle('bf-life-on', count <= this.picks.stocks);
        button.setAttribute('aria-pressed', String(count === this.picks.stocks));
      }
    };
    show();
  }

  /** The road across the world, its six stops as places along it, your fighter at the start. */
  private road(world: HTMLElement, save: SaveData, fighterId: string): void {
    const road = el('div', 'bf-road', world);
    road.dataset.scene = '';
    road.innerHTML = `<svg class="bf-road-path" viewBox="0 0 1000 420" preserveAspectRatio="none" aria-hidden="true">
      <path d="M20 370C160 380 170 250 300 260S470 380 560 300 700 150 820 170 950 90 990 60" fill="none" stroke="#1d1236" stroke-width="58" stroke-linecap="round"/>
      <path d="M20 370C160 380 170 250 300 260S470 380 560 300 700 150 820 170 950 90 990 60" fill="none" stroke="#e8c48a" stroke-width="44" stroke-linecap="round"/>
      <path d="M20 370C160 380 170 250 300 260S470 380 560 300 700 150 820 170 950 90 990 60" fill="none" stroke="#fff8ec" stroke-width="5" stroke-dasharray="18 22" stroke-linecap="round"/></svg>`;
    const walker = el('img', 'bf-road-walker', road);
    walker.alt = '';
    photoInto(walker, () => fighterShot(fighterId));
    const bosses = LEVELS.filter(({ bossId, id }) => bossId && id <= save.levelsBeaten);
    const last = bosses[bosses.length - 1];
    const stops = el('ol', 'bf-road-stops', road);
    MODE_TUNING.road.legs.forEach(({ kind, stocks }, index) => {
      const boss = kind === 'boss' && last?.bossId ? last.bossId : undefined;
      const stop = pictureCard(stops, {
        tag: 'li',
        name: boss ? bossById(boss).name : ROAD_STOPS[kind],
        theme: boss && last ? stageById(last.stageId).theme : ROAD_PLACES[index],
        photo: boss ? () => bossShot(boss) : undefined,
        drawing: boss ? undefined : pictureSvg(kind === 'ffa' ? 'threeOnOne' : kind === 'team' ? 'pad' : kind === 'rival' ? 'skull' : 'flag'),
      }, `bf-road-stop bf-road-stop-${index + 1}`);
      el('span', 'bf-road-number', stop).textContent = String(index + 1);
      heartRow(stop.querySelector('.bf-pic-words')!, stocks);
    });
  }

  /** The bosses share a scale, even when the course wraps to a second row. */
  private bosses(world: HTMLElement, save: SaveData, fighterId: string, lineup: ReturnType<typeof rushCourse>, rows: 1 | 2): void {
    const line = el('ol', 'bf-boss-line', world);
    line.dataset.scene = '';
    const fighter = fighterFootprint(fighterId);
    const prints = lineup.map(({ bossId }) => bossFootprint(bossId));
    if (rows === 2) {
      line.classList.add('bf-boss-long');
      line.style.setProperty('--columns', String(Math.ceil(lineup.length / rows)));
      line.style.setProperty('--tallest', Math.max(...prints.map(({ height }) => height)).toFixed(3));
      line.style.setProperty('--widest', Math.max(...prints.map(({ side }) => side)).toFixed(3));
    } else {
      const all = [fighter, ...prints];
      const tallest = Math.max(...all.map(({ height }) => height));
      const span = `${all.reduce((sum, { side }) => sum + side, 0).toFixed(3)} - ${all.length * 2} * var(--boss-give)`;
      line.style.setProperty('--unit', `min(calc(72cqh / ${tallest.toFixed(3)}), calc(96cqw / (${span})))`);
    }
    const you = el('li', 'bf-boss-spot bf-boss-you', line);
    if (rows === 2) you.style.setProperty('--unit', `calc(min(12cqw, 44cqh) / ${fighter.side.toFixed(3)})`);
    standing(you, () => fighterShot(fighterId), fighter, 'var(--unit)');
    el('span', 'bf-boss-plaque', you).textContent = 'You';
    lineup.forEach((level, index) => {
      const id = level.bossId;
      const locked = level.id > save.levelsBeaten;
      const again = lineup[index - 1]?.bossId === id;
      const spot = el('li', `bf-boss-spot${locked ? ' bf-boss-locked' : ''}`, line);
      standing(spot, () => bossShot(id), prints[index]!, 'var(--unit)');
      const number = el('span', 'bf-boss-number', spot);
      number.textContent = String(index + 1);
      const plaque = el('span', 'bf-boss-plaque', spot);
      if (rows === 2) plaque.append(number);
      el('b', '', plaque).textContent = bossById(id).name;
      if (locked) el('span', '', plaque).textContent = `Beat level ${level.id}.`;
      else if (again) {
        spot.classList.add('bf-boss-rematch');
        el('span', '', plaque).textContent = 'Rematch!';
      }
    });
  }

  /** Six posters to a page, each the silly rule of one wild fight. */
  private wild(world: HTMLElement, footer: HTMLElement, save: SaveData): void {
    const choices = wildChoices(save);
    if (!choices.some(({ fight, open }) => open && fight.id === this.picks.wildId)) {
      this.picks.wildId = choices.find(({ open }) => open)!.fight.id;
    }
    const wall = el('div', 'bf-wild-wall', world);
    wall.setAttribute('role', 'group');
    wall.setAttribute('aria-label', 'Pick a wild fight');
    const pageSize = 6;
    let index = Math.floor(choices.findIndex(({ fight }) => fight.id === this.picks.wildId) / pageSize);
    const pager = el('div', 'bf-wild-pager', footer);
    const previous = menuButton('‹', () => show(index - 1), { tone: 'plain', size: 'lg', parent: pager });
    previous.setAttribute('aria-label', 'Earlier wild fights');
    const count = el('span', 'bf-page-count', pager);
    const next = menuButton('›', () => show(index + 1), { tone: 'plain', size: 'lg', parent: pager });
    next.setAttribute('aria-label', 'More wild fights');
    const show = (page: number) => {
      index = page;
      const start = index * pageSize;
      const end = Math.min(choices.length, start + pageSize);
      count.textContent = `${start + 1} to ${end} of ${choices.length}`;
      previous.disabled = start === 0;
      next.disabled = end === choices.length;
      if (previous.disabled && previous === document.activeElement) next.focus();
      if (next.disabled && next === document.activeElement) previous.focus();
      wall.replaceChildren();
      const cards: HTMLElement[] = [];
      for (const { fight, open, hint, won } of choices.slice(start, end)) {
        const boss = 'boss' in fight ? fight.boss : undefined;
        const card = pictureCard(wall, {
          name: fight.name,
          line: fight.description,
          theme: stageById(fight.stageId).theme,
          photo: boss ? () => bossShot(boss) : undefined,
          drawing: pictureSvg(WILD_PICTURES[fight.id] ?? 'dice'),
          locked: !open,
          hint,
        }, `bf-wild-poster${boss ? ' bf-wild-boss' : ''}`);
        card.dataset.pick = fight.id;
        if (won) el('span', 'bf-wild-won', card).textContent = 'WON!';
        if (open) {
          card.addEventListener('click', () => {
            this.picks.wildId = fight.id;
            events.emit('ui', { kind: 'move' });
            this.markChoice(cards, fight.id);
          });
        }
        cards.push(card);
      }
      this.markChoice(cards, this.picks.wildId);
    };
    this.resizeWild = () => show(index);
    show(index);
  }

  onResize(): void {
    this.resizeWild?.();
    this.placeFlags?.();
  }

  /**
   * The bag on the launch field and each fighter's best throw as a flag where
   * it landed. Returns the best throw's badge and who threw it, if anyone has.
   */
  private launch(world: HTMLElement, badges: HTMLElement, save: SaveData): { badge: HTMLElement; name: string } | null {
    const fighters = unlockedCharacters(save);
    const throws = fighters.flatMap((fighter) => {
      const distance = save.records.launch[fighter.id];
      return distance ? [{ fighter, distance }] : [];
    }).sort((a, b) => a.distance - b.distance);
    const best = throws[throws.length - 1];
    const badge = sceneBadge(badges, 'jump', 'Best throw', best ? `${launchMetres(best.distance)} · ${best.fighter.name}` : 'None yet');
    const field = el('div', 'bf-launch-field', world);
    field.dataset.scene = '';
    // The field ends a little past the best throw, so the throw fills the page however short it is.
    const { far, step } = launchField(best?.distance);
    const ground = el('div', 'bf-launch-ground', field);
    for (let tenths = 0; tenths <= far; tenths += step) {
      const tick = el('span', 'bf-launch-tick', ground);
      tick.style.left = `${(tenths * 100) / far}%`;
      tick.textContent = `${tenths / 10} m`;
    }
    const bag = el('img', 'bf-launch-bag', field);
    bag.alt = '';
    photoInto(bag, () => enemyShot('trainingBag'));
    // How far it flies: a dotted arc from the bag up into the sky and down to the best throw, drawn under everything else.
    const land = best ? Math.min(96, (best.distance * 100) / far) : 82;
    field.insertAdjacentHTML('afterbegin', `<svg class="bf-launch-arc" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">`
      + `<path d="M -2 70 Q ${(land / 2).toFixed(1)} -46 ${land.toFixed(1)} 93"/></svg>`);
    const flying = el('img', 'bf-launch-flying', field);
    flying.alt = '';
    flying.style.left = `${(land * 0.44).toFixed(1)}%`;
    photoInto(flying, () => enemyShot('trainingBag'));
    const flags = throws.map(({ fighter, distance }) => {
      const flag = el('div', 'bf-launch-flag', field);
      flag.style.left = `${(distance * 100) / far}%`;
      flag.setAttribute('role', 'img');
      flag.setAttribute('aria-label', `${fighter.name}: ${launchMetres(distance)}`);
      const cloth = el('span', 'bf-flag-cloth', flag);
      const face = el('img', 'bf-flag-face', cloth);
      face.alt = '';
      photoInto(face, () => characterPortrait(fighter.id));
      el('b', 'bf-flag-metres', cloth).textContent = launchMetres(distance);
      return { flag, cloth };
    });
    // Each flag flies on the lowest pole height where its cloth clears the flags before it.
    this.placeFlags = () => {
      const ends: number[] = [];
      const fieldBox = field.getBoundingClientRect();
      const ground = fieldBox.height * 0.94;
      const lowest = ground * 0.4;
      const rows = flags.map(({ flag, cloth }) => {
        const { left, width } = cloth.getBoundingClientRect();
        const start = left - fieldBox.left;
        let row = ends.findIndex((end) => start > end + 4);
        if (row < 0) row = ends.length;
        ends[row] = start + width;
        return { flag, row, height: cloth.getBoundingClientRect().height };
      });
      const tall = Math.max(0, ...rows.map(({ height }) => height));
      const step = Math.max(0, Math.min(tall * 1.15, (ground - lowest - tall) / Math.max(1, ends.length - 1)));
      for (const { flag, row } of rows) flag.style.height = `${lowest + row * step}px`;
    };
    this.placeFlags();
    const waiting = fighters.filter(({ id }) => !save.records.launch[id]);
    if (waiting.length) {
      const bench = el('div', 'bf-launch-bench', badges);
      el('span', 'bf-launch-bench-label', bench).textContent = throws.length ? 'No throw yet' : 'Hit the bag to plant a flag!';
      const faces = el('span', 'bf-launch-bench-faces', bench);
      for (const fighter of waiting) {
        const face = el('img', 'bf-launch-bench-face', faces);
        face.alt = fighter.name;
        photoInto(face, () => characterPortrait(fighter.id));
      }
    }
    return best ? { badge, name: best.fighter.name } : null;
  }

  private markChoice(cards: readonly HTMLElement[], picked: string): void {
    for (const card of cards) {
      if (card.getAttribute('aria-disabled') === 'true') continue;
      const isPicked = card.dataset.pick === picked;
      card.classList.toggle('bf-pic-picked', isPicked);
      card.setAttribute('aria-pressed', String(isPicked));
    }
  }

  exit(): void {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers = [];
    this.show?.skip();
    this.show = null;
    this.still = null;
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.resizeWild = undefined;
    this.placeFlags = undefined;
  }

  update(_game: Game, dt: number): void { this.stage?.update(dt); }

  render(game: Game): void {
    this.stage?.render();
    this.placeFighterBox();
    const still = this.still;
    if (!still) return;
    this.placeStill(still);
    const now = performance.now();
    if (!this.liveSince) this.liveSince = now;
    if (calmMotion(game) || now - this.liveSince >= POP_MS) {
      this.still = null;
      still.classList.add('bf-setup-still-going');
      this.timers.push(window.setTimeout(() => still.remove(), MOTION.enter));
    }
  }
}
