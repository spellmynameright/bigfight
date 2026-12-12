import { events } from '../core/events';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { WEAPONS } from '../data/weapons';
import type { MaterialId } from '../data/types';
import type { Game } from '../Game';
import { spendMaterials } from '../progression';
import { characterCssColor } from '../ui/cardColors';
import { el } from '../ui/dom';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from '../ui/icons';
import { fighterOffer, sidekickOffer, weaponOffer, yourFighter, type Offer } from '../ui/marketOffer';
import { MarketIntro } from '../ui/marketIntro';
import { calmMotion, counter, formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { fighterShot, photoInto, prizeShot, sidekickPortrait } from '../ui/portraits';
import type { Screen } from './Screen';

type Tab = 'weapons' | 'fighters' | 'sidekicks';

const TABS: readonly { id: Tab; label: string; iconName: string; kicker: string }[] = [
  { id: 'weapons', label: 'WEAPONS', iconName: 'sword', kicker: 'WEAPON: MADE FROM PARTS YOU WIN IN FIGHTS' },
  { id: 'fighters', label: 'FIGHTERS', iconName: 'crown', kicker: 'FIGHTER: SOMEONE YOU PLAY AS' },
  { id: 'sidekicks', label: 'SIDEKICKS', iconName: 'sidekick', kicker: 'SIDEKICK: A HELPER WHO FIGHTS BESIDE YOU' },
];

/** The word under each part's count in the wallet: short, so six fit on a phone. */
const MATERIAL_WORDS: Record<MaterialId, string> = {
  boneShard: 'Bones',
  slimeGoo: 'Goo',
  ghostEssence: 'Ghosts',
  feather: 'Feathers',
  energyCore: 'Cores',
};

/** One thing on a shelf. */
interface Item {
  id: string;
  name: string;
  line: string;
  color: string;
  picture: () => string;
  offer: Offer;
  get: () => boolean;
}

/**
 * The Market (Ryder's design): WEAPONS crafted from the materials fights
 * drop, FIGHTERS and SIDEKICKS unlocked with gold. The picked thing stands
 * big on the stage: a weapon in your fighter's hands, a fighter on the
 * plinth, a sidekick floating beside your fighter. Beside it are its name,
 * its line, its cost as material pictures with what you have and what it
 * needs, and one button: CRAFT or UNLOCK when you can, the plain words of
 * what is missing when you cannot yet, YOURS once it is. The shelf is a
 * board of pictures photographed from the live models.
 */
export class MarketScreen implements Screen {
  private root: HTMLElement | null = null;
  private wallet: HTMLElement | null = null;
  private board: HTMLElement | null = null;
  private info: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private intro: MarketIntro | null = null;
  private tab: Tab = 'weapons';
  private picked: string | null = null;
  private readonly tabButtons = new Map<Tab, HTMLButtonElement>();

  constructor(private readonly onDone: () => void) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    this.root = menuRoot(game, 'bf-market-screen', 'cavern');
    const { right } = topBar(this.root, { title: 'MARKET', onBack: () => this.onDone() });
    this.wallet = el('div', 'bf-wallet', right);

    const shop = el('div', 'bf-shop', this.root);
    const show = el('section', 'bf-shop-show', shop);
    show.dataset.content = '';
    const stageHost = el('div', 'bf-shop-stage', show);
    this.stage = new MenuStage(stageHost, { calm: calmMotion(game), span: 2.2, drawsPast: true });
    this.info = el('div', 'bf-shop-info', show);

    const side = el('section', 'bf-shop-side', shop);
    const tabs = el('nav', 'bf-tabs', side);
    tabs.setAttribute('aria-label', 'Market shelves');
    for (const tab of TABS) {
      const tabButton = menuButton(tab.label, () => {
        events.emit('ui', { kind: 'tab' });
        if (this.tab === tab.id) return;
        this.tab = tab.id;
        this.picked = null;
        this.refresh(game, true);
      }, { tone: 'plain', size: 'lg', iconName: tab.iconName, parent: tabs, className: 'bf-tab' });
      this.tabButtons.set(tab.id, tabButton);
    }
    this.board = el('div', 'bf-shop-board', side);
    this.board.dataset.content = '';
    this.refresh(game, true);
    events.emit('music', { mood: 'menu' });
  }

  /** The things on the current shelf, each with its cost for this save. */
  private items(game: Game): Item[] {
    const save = game.save;
    if (this.tab === 'weapons') {
      return WEAPONS.filter((weapon) => !weapon.starter).map((weapon) => ({
        id: weapon.id,
        name: weapon.name,
        line: weapon.tagline,
        // Each prize in its own colour, the colour of its glow.
        color: `#${weapon.color.toString(16).padStart(6, '0')}`,
        picture: () => prizeShot(weapon.id),
        offer: weaponOffer(save, weapon),
        get: () => {
          if (weaponOffer(save, weapon).state !== 'ready') return false;
          spendMaterials(save, weapon.recipe);
          save.craftedWeapons.push(weapon.id);
          return true;
        },
      }));
    }
    if (this.tab === 'fighters') {
      return CHARACTERS.filter((def) => def.unlock.type === 'gold').map((def) => ({
        id: def.id,
        name: def.name.toUpperCase(),
        line: def.tagline,
        color: characterCssColor(def),
        picture: () => fighterShot(def.id),
        offer: fighterOffer(save, def),
        get: () => {
          const now = fighterOffer(save, def);
          if (now.state !== 'ready') return false;
          save.gold -= now.price[0]!.need;
          save.purchasedCharacters.push(def.id);
          return true;
        },
      }));
    }
    return SIDEKICKS.map((sidekick) => ({
      id: sidekick.id,
      name: sidekick.name,
      line: sidekick.tagline,
      color: `#${sidekick.palette.glow.toString(16).padStart(6, '0')}`,
      picture: () => sidekickPortrait(sidekick.id),
      offer: sidekickOffer(save, sidekick),
      get: () => {
        if (sidekickOffer(save, sidekick).state !== 'ready') return false;
        save.gold -= sidekick.goldCost;
        save.ownedSidekicks.push(sidekick.id);
        save.equippedSidekick = sidekick.id;
        return true;
      },
    }));
  }

  /** Draws the wallet, tabs, board and picked thing; `enter` plays the board's way in (opening, a new shelf). */
  private refresh(game: Game, enter = false): void {
    const save = game.save;
    if (this.wallet) {
      this.wallet.replaceChildren();
      counter(this.wallet, 'gold', formatCount(save.gold), 'Gold');
      for (const id of MATERIAL_IDS) counter(this.wallet, id, formatCount(save.materials[id]), MATERIAL_NAMES[id], MATERIAL_WORDS[id]);
    }
    for (const [id, tabButton] of this.tabButtons) {
      const active = id === this.tab;
      tabButton.classList.toggle('bf-tab-active', active);
      tabButton.setAttribute('aria-pressed', String(active));
    }
    const items = this.items(game);
    if (!this.picked || !items.some((item) => item.id === this.picked)) {
      // Open on something you can get now, else the first thing still to get.
      this.picked = (items.find((item) => item.offer.state === 'ready')
        ?? items.find((item) => item.offer.state === 'short')
        ?? items[0])?.id ?? null;
    }
    this.drawBoard(game, items, enter);
    const picked = items.find((item) => item.id === this.picked);
    if (picked) this.drawPicked(game, picked);
  }

  private drawBoard(game: Game, items: readonly Item[], enter: boolean): void {
    const board = this.board;
    if (!board) return;
    board.replaceChildren();
    // Drawn again after a craft or a sidekick pick: the cards stay put instead of flying in again.
    board.classList.toggle('bf-shop-board-still', !enter);
    board.dataset.tab = this.tab;
    board.style.setProperty('--count', String(items.length));
    for (const [index, item] of items.entries()) {
      const tile = el('button', `bf-shop-tile bf-shop-${item.offer.state}${item.id === this.picked ? ' bf-tile-selected' : ''}`, board);
      tile.type = 'button';
      tile.dataset.item = item.id;
      tile.style.setProperty('--card', item.color);
      tile.style.setProperty('--i', String(index));
      tile.setAttribute('aria-pressed', String(item.id === this.picked));
      const art = el('span', 'bf-shop-tile-art', tile);
      // A slow glint crosses each prize in turn; calm motion keeps it still.
      el('span', 'bf-shop-glint', art).setAttribute('aria-hidden', 'true');
      const image = el('img', 'bf-shop-picture', art);
      image.alt = '';
      image.draggable = false;
      photoInto(image, item.picture);
      el('span', 'bf-shop-tile-name', tile).textContent = item.name;
      if (item.offer.state !== 'short') {
        const badge = el('span', `bf-shop-badge bf-shop-badge-${item.offer.state}`, tile);
        icon(item.offer.state === 'owned' ? 'check' : 'star', 'bf-shop-badge-icon', badge);
        el('span', '', badge).textContent = item.offer.state === 'owned' ? 'YOURS' : 'READY';
      }
      tile.addEventListener('click', () => {
        events.emit('ui', { kind: 'card' });
        if (this.picked === item.id) return;
        this.picked = item.id;
        for (const other of board.querySelectorAll<HTMLButtonElement>('.bf-shop-tile')) {
          const on = other === tile;
          other.classList.toggle('bf-tile-selected', on);
          other.setAttribute('aria-pressed', String(on));
        }
        this.drawPicked(game, item);
      });
    }
  }

  /** The picked thing big on the stage, and what it costs. */
  private drawPicked(game: Game, item: Item): void {
    const save = game.save;
    const stage = this.stage;
    const fighter = yourFighter(save);
    if (stage) {
      const x = this.tab === 'sidekicks' ? -0.3 : 0;
      stage.onlyAt(x);
      if (this.tab === 'weapons') {
        stage.sidekick(null);
        stage.fighter(fighter, { pose: 'stance', weaponId: item.id, turn: -0.35, scale: 1.2, x });
      } else if (this.tab === 'fighters') {
        stage.sidekick(null);
        stage.fighter(item.id, { pose: 'stance', turn: -0.3, scale: 1.2, x });
      } else {
        stage.fighter(fighter, { pose: 'idle', turn: -0.25, scale: 1.05, x });
        stage.sidekick(item.id, { x: 0.72, y: 1.35 });
      }
      if (item.offer.state !== 'owned') stage.setPose(this.tab === 'sidekicks' ? 'idle' : 'stance');
    }

    const info = this.info;
    if (!info) return;
    info.replaceChildren();
    info.style.setProperty('--card', item.color);
    info.classList.remove('bf-card-swap');
    void info.offsetWidth;
    info.classList.add('bf-card-swap');
    el('div', 'bf-shop-kicker', info).textContent = TABS.find((tab) => tab.id === this.tab)!.kicker;
    el('h2', 'bf-shop-title', info).textContent = item.name;
    el('p', 'bf-shop-line', info).textContent = item.line;

    if (item.offer.state !== 'owned') {
      const price = el('ul', 'bf-price', info);
      price.setAttribute('aria-label', 'What it costs');
      for (const part of item.offer.price) {
        const short = part.have < part.need;
        const entry = el('li', `bf-price-item${short ? ' bf-price-short' : ''}`, price);
        entry.setAttribute('aria-label', `${part.name}: you have ${formatCount(part.have)}, you need ${formatCount(part.need)}`);
        icon(part.id, 'bf-price-icon', entry);
        const numbers = el('span', 'bf-price-numbers', entry);
        const have = el('span', 'bf-price-row', numbers);
        el('span', 'bf-price-label', have).textContent = 'You have';
        el('b', 'bf-price-have', have).textContent = formatCount(part.have);
        const need = el('span', 'bf-price-row', numbers);
        el('span', 'bf-price-label', need).textContent = 'You need';
        el('b', 'bf-price-need', need).textContent = formatCount(part.need);
      }
    }

    const { offer } = item;
    const actions = offer.state === 'owned' ? el('div', 'bf-shop-owned-actions', info) : info;
    const action = menuButton(offer.word, () => {
      if (offer.state !== 'ready' || !action.isConnected || this.intro || !item.get()) return;
      game.persist();
      events.emit('ui', { kind: 'buy' });
      this.refresh(game);
      this.introduce(game, item);
    }, {
      tone: offer.state === 'ready' ? 'go' : 'plain',
      size: offer.state === 'ready' ? 'xl' : 'lg',
      iconName: offer.state === 'owned' ? 'check' : offer.state === 'ready' ? (this.tab === 'weapons' ? 'sword' : 'star') : undefined,
      parent: actions,
      className: `bf-shop-action bf-shop-action-${offer.state}`,
    });
    action.disabled = offer.state !== 'ready';
    if (offer.state === 'owned') {
      menuButton('INTRO', () => this.introduce(game, item), {
        tone: 'grape', iconName: 'again', parent: actions,
      }).setAttribute('aria-label', `Show ${item.name} intro again`);
    }

    if (this.tab === 'sidekicks' && offer.state === 'owned') {
      // A checkbox: the box carries whether it fights beside you.
      const withMe = save.equippedSidekick === item.id;
      const toggle = el('button', `bf-check${withMe ? ' bf-check-on' : ''}`, info);
      toggle.type = 'button';
      toggle.setAttribute('aria-pressed', String(withMe));
      el('span', 'bf-check-box', toggle).textContent = withMe ? '✓' : '';
      el('span', 'bf-check-label', toggle).textContent = 'FIGHTS WITH ME';
      toggle.addEventListener('click', () => {
        save.equippedSidekick = save.equippedSidekick === item.id ? null : item.id;
        game.persist();
        events.emit('ui', { kind: 'confirm' });
        this.refresh(game);
      });
    }
  }

  private introduce(game: Game, item: Item): void {
    if (!this.root || !this.stage || this.intro) return;
    this.intro = new MarketIntro(this.tab, item, calmMotion(game), () => {
      this.stage?.mount();
      this.intro?.dispose();
      this.intro = null;
      if (this.root) this.root.inert = false;
      this.stage?.render();
      this.board?.querySelector<HTMLButtonElement>('.bf-tile-selected')?.focus({ preventScroll: true });
    });
    this.root.inert = true;
  }

  update(_game: Game, dt: number): void {
    if (this.intro) this.intro.update(dt);
    else this.stage?.update(dt);
  }

  render(): void {
    if (this.intro) this.intro.render();
    else this.stage?.render();
  }

  exit(): void {
    this.intro?.dispose();
    this.intro = null;
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.wallet = null;
    this.board = null;
    this.info = null;
    this.tabButtons.clear();
  }
}
