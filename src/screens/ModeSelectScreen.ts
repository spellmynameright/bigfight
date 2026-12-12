import { events } from '../core/events';
import type { BossId } from '../data/types';
import { TROPHIES } from '../data/trophies';
import type { Game } from '../Game';
import { starTotals } from '../progress/medals';
import { isModeUnlocked, modeUnlockHint } from '../progression';
import { plateUrl } from '../stages/plates';
import { el } from '../ui/dom';
import { HUB_MODES, type HubArt, type HubMode } from '../ui/hubModes';
import { icon } from '../ui/icons';
import { calmMotion, counter, counterWords, formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { modeRoute } from '../ui/modeRoutes';
import type { HubSceneId } from '../ui/hubScenes';
import { bossShot, enemyShot, fighterShot, hubScene, photoNow, warmPhoto } from '../ui/portraits';
import { namedAnnouncement } from '../audio/announcer';
import { characterById } from '../data/characters';
import { paletteFor } from '../data/skins';
import { masteryProgress } from '../progress/mastery';
import { heroFor } from '../ui/heroMemory';
import { MenuStage } from '../ui/menuStage';
import { countUp, lockedPress } from '../ui/motion';
import { warmMapPictures } from './LevelMapScreen';
import type { Screen } from './Screen';

/** The gold the hub last showed, so coming back from a fight counts the new gold up. */
let shownGold: number | null = null;

/** How one piece of a card's art is photographed (each picture is taken once, then cached). */
function hubPicture(piece: HubArt): () => string {
  if (piece.kind === 'scene') return () => hubScene(piece.id as HubSceneId);
  if (piece.kind === 'boss') return () => bossShot(piece.id as BossId);
  if (piece.kind === 'enemy') return () => enemyShot(piece.id);
  return () => fighterShot(piece.id);
}

/** The hub hero's plinth against the full plinth. */
const HERO_PLINTH = 0.62;

/** Painted plates kept loaded, so the hub's cards never paint without them. */
const warmPlates: HTMLImageElement[] = [];

/**
 * Takes the hub's pictures one per tick while an earlier screen is up (the
 * title), so the hub opens with every card's picture in its first frame.
 */
export function warmHubPictures(): void {
  for (const mode of HUB_MODES) {
    if (!modeRoute(mode.id)) continue;
    if (!warmPlates.some((plate) => plate.dataset.theme === mode.theme)) {
      const plate = new Image();
      plate.dataset.theme = mode.theme;
      plate.src = plateUrl(mode.theme, 'far');
      void plate.decode().catch(() => undefined);
      warmPlates.push(plate);
    }
    for (const piece of mode.art) warmPhoto(hubPicture(piece));
  }
}

/**
 * The hub, "PICK YOUR FIGHT": your own fighter stands large and live at
 * the front, the one you last took into a fight, in the colours you wear
 * and holding the weapon you carried. They breathe and fidget; poked, they
 * dance and the announcer calls their name; their plate opens their page.
 * Beside them, one big illustrated card per way to play, Campaign the
 * biggest, every picture there in the first frame. A card is drawn only for
 * a mode that has a route; a locked mode shows its own picture dimmed, a
 * lock badge and how to open it, and pressed it wobbles and says why.
 * The top strip carries gold, stars and trophies, and the ways to the
 * market and settings.
 */
export class ModeSelectScreen implements Screen {
  private root: HTMLElement | null = null;
  private picked = false;
  private stage: MenuStage | null = null;

  constructor(
    private readonly callbacks: {
      onBack: () => void;
      onSettings: () => void;
      onMarket: () => void;
      onStars: () => void;
      onTrophies: () => void;
      onFighters: () => void;
      /** The hero's plate: that fighter's own page (the fighter board when not given). */
      onFighter?: (characterId: string) => void;
    },
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    // The map is one press away: its pictures load now, so it arrives whole.
    warmMapPictures();
    const root = menuRoot(game, 'bf-mode-screen', 'rooftop');
    this.root = root;
    const { right } = topBar(root, { title: 'PICK YOUR FIGHT', onBack: this.callbacks.onBack, backLabel: 'Back to the title' });

    const stars = starTotals(game.save);
    const trophies = TROPHIES.filter((tile) => tile.done(game.save)).length;
    const counters = el('div', 'bf-counters', right);
    const gold = counter(counters, 'gold', formatCount(game.save.gold), 'Gold');
    const goldValue = gold.querySelector<HTMLElement>('.bf-counter-value');
    if (goldValue && shownGold !== null && shownGold < game.save.gold) countUp(goldValue, game.save.gold, { from: shownGold, format: formatCount });
    shownGold = game.save.gold;
    const link = (name: string, label: string, count: string, open: () => void) => {
      const button = menuButton(count, () => {
        events.emit('ui', { kind: 'confirm' });
        open();
      }, { tone: 'plain', iconName: name, parent: counters, className: 'bf-hub-counter' });
      button.setAttribute('aria-label', count === label ? label : `${label} ${count}`);
      if (count !== label) counterWords(button, label);
    };
    link('star', 'Stars', `${stars.earned}/${stars.possible}`, this.callbacks.onStars);
    link('trophy', 'Trophies', `${trophies}/${TROPHIES.length}`, this.callbacks.onTrophies);
    link('crown', 'Fighters', 'Fighters', this.callbacks.onFighters);
    menuButton('MARKET', () => {
      events.emit('ui', { kind: 'confirm' });
      this.callbacks.onMarket();
    }, { tone: 'sun', iconName: 'shop', parent: right, className: 'bf-topbar-action' });
    const settings = menuButton('', () => {
      events.emit('ui', { kind: 'confirm' });
      this.callbacks.onSettings();
    }, { tone: 'plain', iconName: 'gear', parent: right, className: 'bf-icon-button' });
    settings.setAttribute('aria-label', 'Settings');

    const body = el('div', 'bf-hub-body', root);
    this.hero(body, game);
    const modes = HUB_MODES.filter((mode) => modeRoute(mode.id));
    const grid = el('div', 'bf-hub', body);
    grid.dataset.count = String(modes.length);
    modes.forEach((mode, index) => this.card(grid, game, mode, index));

    events.emit('music', { mood: 'menu' });
  }

  /** The player's own fighter on a plinth, with their name plate. */
  private hero(parent: HTMLElement, game: Game): void {
    const hero = heroFor(game.save);
    const fighter = characterById(hero.characterId);
    const box = el('div', 'bf-hub-hero', parent);
    const skin = game.save.skins[fighter.id];
    const palette = skin ? paletteFor(fighter.id, skin) : fighter.palette;
    box.style.setProperty('--hero', `#${palette.core.toString(16).padStart(6, '0')}`);
    const host = el('div', 'bf-hub-hero-stage', box);
    this.stage = new MenuStage(host, { calm: calmMotion(game), span: 1.55, drawsPast: true });
    // A plinth small enough to stay inside the hero's own column: the hero is drawn over the
    // cards so a swung weapon is never hidden behind one, and only the weapon may cross.
    this.stage.fighter(fighter.id, {
      pose: 'idle',
      skin,
      weaponId: hero.weaponId,
      plinth: HERO_PLINTH,
      turn: -0.28,
      // No wait: the hero is on the plinth in the hub's first frame.
      fidget: true,
    });
    const poke = el('button', 'bf-hub-hero-poke', box);
    poke.type = 'button';
    poke.setAttribute('aria-label', `Make ${fighter.name} dance`);
    poke.addEventListener('click', () => {
      events.emit('ui', { kind: 'launchCheer' });
      const call = namedAnnouncement(fighter.id);
      if (call) events.emit('announce', { id: call });
      this.stage?.play('dance', 0, 3.2);
    });

    const xp = game.save.mastery[fighter.id] ?? 0;
    const progress = masteryProgress(xp);
    const plate = el('button', 'bf-hub-hero-plate', box);
    plate.type = 'button';
    plate.setAttribute('aria-label', `${fighter.name}, fighter level ${progress.level}. See ${fighter.name}'s page`);
    const level = el('span', 'bf-hub-hero-level', plate);
    el('span', 'bf-hub-hero-level-word', level).textContent = 'LEVEL';
    el('span', 'bf-hub-hero-level-value', level).textContent = String(progress.level);
    const words = el('span', 'bf-hub-hero-words', plate);
    el('span', 'bf-hub-hero-name', words).textContent = fighter.name.toUpperCase();
    const bar = el('span', 'bf-hub-hero-bar', words);
    const fill = el('span', 'bf-hub-hero-fill', bar);
    fill.style.setProperty('--fill', progress.need ? String(Math.min(1, progress.earned / progress.need)) : '1');
    el('span', 'bf-hub-hero-more', plate).textContent = '▶';
    plate.addEventListener('click', () => {
      events.emit('ui', { kind: 'confirm' });
      if (this.callbacks.onFighter) this.callbacks.onFighter(fighter.id);
      else this.callbacks.onFighters();
    });
  }

  private card(parent: HTMLElement, game: Game, mode: HubMode, index: number): void {
    const locked = !isModeUnlocked(mode.id, game.save);
    const card = el('button', `bf-mode-card bf-mode-${mode.id}${locked ? ' bf-mode-locked' : ''}`, parent);
    card.type = 'button';
    card.dataset.mode = mode.id;
    card.dataset.content = '';
    card.style.setProperty('--card', mode.color);
    card.style.setProperty('--i', String(index));
    if (locked) card.setAttribute('aria-disabled', 'true');

    const art = el('span', 'bf-mode-art', card);
    const plate = el('img', 'bf-mode-plate', art);
    plate.alt = '';
    plate.draggable = false;
    plate.decoding = 'sync';
    plate.src = plateUrl(mode.theme, 'far');
    const heroes = el('span', `bf-mode-heroes bf-mode-heroes-${mode.art.length}`, art);
    // Every picture is in place before the card's first frame (taken on the title screen, or now).
    for (const piece of mode.art) {
      const image = el('img', piece.kind === 'scene' ? 'bf-mode-hero bf-mode-scene' : 'bf-mode-hero', heroes);
      image.alt = '';
      image.draggable = false;
      photoNow(image, hubPicture(piece));
    }

    const words = el('span', 'bf-mode-words', card);
    el('span', 'bf-mode-chip', words).textContent = mode.players;
    el('span', 'bf-mode-name', words).textContent = mode.name;
    el('span', 'bf-mode-line', words).textContent = mode.line;
    // A locked card still shows its own picture, dimmed, with a lock badge and a few words.
    const hint = (modeUnlockHint(mode.id) || 'Keep playing to open it.').replace(/\.$/, '');
    if (locked) {
      const lock = el('span', 'bf-mode-lock', card);
      const badge = el('span', 'bf-mode-lock-badge', lock);
      icon('lock', 'bf-mode-lock-icon', badge);
      el('span', 'bf-mode-lock-hint', lock).textContent = hint;
      card.setAttribute('aria-label', `${mode.name}. Locked. ${hint}.`);
    }

    card.addEventListener('click', () => {
      if (locked) {
        lockedPress(card, `${hint}!`);
        return;
      }
      const start = modeRoute(mode.id);
      if (this.picked || !start) return;
      this.picked = true;
      events.emit('ui', { kind: 'confirm' });
      start(game);
    });
  }

  exit(): void {
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
  }

  render(): void {
    this.stage?.render();
  }
}
