import { events } from '../core/events';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import type { MaterialId } from '../data/types';
import { WEAPONS } from '../data/weapons';
import type { Game } from '../Game';
import { canAfford, spendMaterials } from '../progression';
import { characterCssColor, WEAPON_CATEGORY_COLORS } from '../ui/cardColors';
import { el } from '../ui/dom';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from '../ui/icons';
import { counter, formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { fighterShot, photoInto, sidekickPortrait, weaponPortrait } from '../ui/portraits';
import type { Screen } from './Screen';

type Tab = 'weapons' | 'fighters' | 'sidekicks';

const TABS: readonly { id: Tab; label: string; iconName: string }[] = [
  { id: 'weapons', label: 'WEAPONS', iconName: 'sword' },
  { id: 'fighters', label: 'FIGHTERS', iconName: 'crown' },
  { id: 'sidekicks', label: 'SIDEKICKS', iconName: 'sidekick' },
];

/** One thing a card costs: a material or gold, with how many you have. */
interface PriceItem {
  iconName: string;
  name: string;
  need: number;
  have: number;
}

/**
 * The Market (Ryder's design): WEAPONS crafted from the materials fights
 * drop, FIGHTERS and SIDEKICKS unlocked with gold. Each thing is a large
 * card with its picture, its price as material pictures showing what you
 * have against what it needs, and one button whose words say where it
 * stands: CRAFT or UNLOCK when you can, NEED MORE when you cannot yet,
 * YOURS once it is.
 */
export class MarketScreen implements Screen {
  private root: HTMLElement | null = null;
  private wallet: HTMLElement | null = null;
  private grid: HTMLElement | null = null;
  private tab: Tab = 'weapons';
  private readonly tabButtons = new Map<Tab, HTMLButtonElement>();

  constructor(private readonly onDone: () => void) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    this.root = menuRoot(game, 'bf-market-screen', 'cavern');
    const { right } = topBar(this.root, { title: 'MARKET', onBack: () => this.onDone() });
    this.wallet = el('div', 'bf-wallet', right);

    const tabs = el('nav', 'bf-tabs', this.root);
    tabs.setAttribute('aria-label', 'Market shelves');
    for (const tab of TABS) {
      const tabButton = menuButton(tab.label, () => {
        if (this.tab === tab.id) return;
        this.tab = tab.id;
        events.emit('ui', { kind: 'move' });
        this.refresh(game);
      }, { tone: 'plain', size: 'lg', iconName: tab.iconName, parent: tabs, className: 'bf-tab' });
      this.tabButtons.set(tab.id, tabButton);
    }

    this.grid = el('div', 'bf-shop-grid', this.root);
    this.grid.dataset.content = '';
    this.refresh(game);
    events.emit('music', { mood: 'menu' });
  }

  private refresh(game: Game): void {
    const save = game.save;
    if (this.wallet) {
      this.wallet.replaceChildren();
      counter(this.wallet, 'gold', formatCount(save.gold), 'Gold');
      for (const id of MATERIAL_IDS) counter(this.wallet, id, formatCount(save.materials[id]), MATERIAL_NAMES[id]);
    }
    for (const [id, tabButton] of this.tabButtons) {
      const active = id === this.tab;
      tabButton.classList.toggle('bf-tab-active', active);
      tabButton.setAttribute('aria-pressed', String(active));
    }
    const grid = this.grid;
    if (!grid) return;
    grid.replaceChildren();
    grid.dataset.tab = this.tab;
    const done = () => {
      game.persist();
      events.emit('ui', { kind: 'buy' });
      this.refresh(game);
    };

    if (this.tab === 'weapons') {
      for (const weapon of WEAPONS) {
        if (weapon.starter) continue;
        const owned = save.craftedWeapons.includes(weapon.id);
        const price = (Object.entries(weapon.recipe) as [MaterialId, number][]).map(([id, need]) => ({
          iconName: id,
          name: MATERIAL_NAMES[id],
          need,
          have: save.materials[id],
        }));
        this.card(grid, {
          name: weapon.name,
          line: weapon.tagline,
          color: WEAPON_CATEGORY_COLORS[weapon.category],
          picture: () => weaponPortrait(weapon.id),
          price,
          owned,
          canGet: canAfford(save, weapon.recipe),
          getWord: 'CRAFT',
          onGet: () => {
            if (save.craftedWeapons.includes(weapon.id) || !canAfford(save, weapon.recipe)) return;
            spendMaterials(save, weapon.recipe);
            save.craftedWeapons.push(weapon.id);
            done();
          },
        });
      }
    } else if (this.tab === 'fighters') {
      for (const def of CHARACTERS) {
        if (def.unlock.type !== 'gold') continue;
        const cost = def.unlock.cost;
        this.card(grid, {
          name: def.name.toUpperCase(),
          line: def.tagline,
          color: characterCssColor(def),
          picture: () => fighterShot(def.id),
          price: [{ iconName: 'gold', name: 'Gold', need: cost, have: save.gold }],
          owned: save.purchasedCharacters.includes(def.id),
          canGet: save.gold >= cost,
          getWord: 'UNLOCK',
          onGet: () => {
            if (save.purchasedCharacters.includes(def.id) || save.gold < cost) return;
            save.gold -= cost;
            save.purchasedCharacters.push(def.id);
            done();
          },
        });
      }
    } else {
      for (const sidekick of SIDEKICKS) {
        const owned = save.ownedSidekicks.includes(sidekick.id);
        const card = this.card(grid, {
          name: sidekick.name,
          line: sidekick.tagline,
          color: `#${sidekick.palette.core.toString(16).padStart(6, '0')}`,
          picture: () => sidekickPortrait(sidekick.id),
          price: [{ iconName: 'gold', name: 'Gold', need: sidekick.goldCost, have: save.gold }],
          owned,
          canGet: save.gold >= sidekick.goldCost,
          getWord: 'UNLOCK',
          onGet: () => {
            if (save.ownedSidekicks.includes(sidekick.id) || save.gold < sidekick.goldCost) return;
            save.gold -= sidekick.goldCost;
            save.ownedSidekicks.push(sidekick.id);
            save.equippedSidekick = sidekick.id;
            done();
          },
        });
        if (owned) {
          // A checkbox: the box carries whether it fights beside you.
          const withMe = save.equippedSidekick === sidekick.id;
          const toggle = el('button', `bf-check${withMe ? ' bf-check-on' : ''}`, card);
          toggle.type = 'button';
          toggle.setAttribute('aria-pressed', String(withMe));
          el('span', 'bf-check-box', toggle).textContent = withMe ? '✓' : '';
          el('span', 'bf-check-label', toggle).textContent = 'FIGHTS WITH ME';
          toggle.addEventListener('click', () => {
            save.equippedSidekick = save.equippedSidekick === sidekick.id ? null : sidekick.id;
            game.persist();
            events.emit('ui', { kind: 'confirm' });
            this.refresh(game);
          });
        }
      }
    }
  }

  private card(
    grid: HTMLElement,
    item: {
      name: string;
      line: string;
      color: string;
      picture: () => string;
      price: PriceItem[];
      owned: boolean;
      canGet: boolean;
      getWord: string;
      onGet: () => void;
    },
  ): HTMLElement {
    const index = grid.childElementCount;
    const card = el('article', `bf-shop-card${item.owned ? ' bf-shop-owned' : ''}`, grid);
    card.style.setProperty('--card', item.color);
    card.style.setProperty('--i', String(index));
    const art = el('div', 'bf-shop-art', card);
    const image = el('img', 'bf-shop-picture', art);
    image.alt = '';
    image.draggable = false;
    photoInto(image, item.picture);
    if (item.owned) {
      const ribbon = el('span', 'bf-shop-ribbon', art);
      icon('check', 'bf-shop-ribbon-icon', ribbon);
      el('span', '', ribbon).textContent = 'YOURS';
    }
    el('h3', 'bf-shop-name', card).textContent = item.name;
    el('p', 'bf-shop-line', card).textContent = item.line;

    if (!item.owned) {
      const price = el('ul', 'bf-price', card);
      price.setAttribute('aria-label', 'Price');
      for (const part of item.price) {
        const short = part.have < part.need;
        const entry = el('li', `bf-price-item${short ? ' bf-price-short' : ''}`, price);
        entry.setAttribute('aria-label', `${part.name}: you have ${formatCount(part.have)}, it needs ${formatCount(part.need)}`);
        icon(part.iconName, 'bf-price-icon', entry);
        const numbers = el('span', 'bf-price-numbers', entry);
        numbers.setAttribute('aria-hidden', 'true');
        el('span', 'bf-price-have', numbers).textContent = formatCount(part.have);
        el('span', 'bf-price-need', numbers).textContent = `/${formatCount(part.need)}`;
      }
    }

    const word = item.owned ? 'YOURS' : item.canGet ? item.getWord : 'NEED MORE';
    const tone = item.owned ? 'plain' : item.canGet ? 'go' : 'plain';
    const action = menuButton(word, () => {
      if (item.owned) return;
      if (!item.canGet) {
        events.emit('ui', { kind: 'error' });
        return;
      }
      item.onGet();
    }, { tone, size: 'md', iconName: item.owned ? 'check' : undefined, parent: card, className: 'bf-shop-action' });
    action.disabled = item.owned || !item.canGet;
    return card;
  }

  exit(): void {
    this.root?.remove();
    this.root = null;
    this.wallet = null;
    this.grid = null;
    this.tabButtons.clear();
  }

  update(): void {}
}
