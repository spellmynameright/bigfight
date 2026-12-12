import type { Game } from '../Game';
import { events } from '../core/events';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { WEAPONS } from '../data/weapons';
import { plateUrl } from '../stages/plates';
import { button, el } from '../ui/dom';
import { introThemes } from '../ui/introThemes';
import { MarketIntro } from '../ui/marketIntro';
import { calmMotion, menuButton, menuRoot } from '../ui/menuKit';
import { characterPortrait, photoInto, prizeShot, sidekickPortrait } from '../ui/portraits';
import type { Screen } from './Screen';
import './originGallery.css';

const sections = [
  { shelf: 'fighters', title: 'Fighters', items: CHARACTERS, photo: characterPortrait },
  { shelf: 'sidekicks', title: 'Buddies', items: SIDEKICKS, photo: sidekickPortrait },
  { shelf: 'weapons', title: 'Gear', items: WEAPONS, photo: prizeShot },
] as const;
const playlist = sections.flatMap(section => section.items.map(item => ({ section, item })));

// Only mounted by the private preview. A single screen owns the current replay,
// even during Watch All. No purchases, copied game state or stacked canvases.
export class OriginGallery implements Screen {
  private root!: HTMLElement;
  private grid!: HTMLElement;
  private tabs: HTMLButtonElement[] = [];
  private seen = new Set<string>();

  enter(game: Game) {
    game.input.setGameplayControlsActive(false);
    const root = this.root = menuRoot(game, 'bf-cinema', 'moonspire', 24);
    const header = el('header', 'bf-cinema-bar', root);
    el('h1', '', header).textContent = 'Origins';
    this.tabs = sections.map((section, i) =>
      button(section.title, () => this.select(game, i), 'bf-cinema-tab', header));
    menuButton('▶ WATCH ALL ' + playlist.length, () => this.watch(game, 0, true), {
      parent: header, tone: 'sun', className: 'bf-cinema-play',
    });
    this.grid = el('div', 'bf-cinema-grid', root);
    this.select(game, 0);
    events.emit('music', { mood: 'menu' });
  }

  private select(game: Game, index: number) {
    const current = sections[index]!;
    this.tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
    this.grid.dataset.section = current.shelf;
    this.grid.replaceChildren();
    playlist.forEach(({ item, section }, i) => {
      if (section !== current) return;
      const theme = introThemes[item.id]!;
      const tile = button('', () => this.watch(game, i, false), 'bf-cinema-poster', this.grid);
      tile.dataset.item = item.id;
      tile.style.setProperty('--hue', theme.light);
      tile.style.setProperty('--deep', theme.ink);
      tile.style.setProperty('--sky', 'url("' + plateUrl(theme.world, 'far', theme.level) + '")');
      const img = el('img', '', tile);
      img.alt = '';
      photoInto(img, () => section.photo(item.id));
      el('strong', '', tile).textContent = item.name;
      el('span', '', tile).textContent = theme.title;
      if (this.seen.has(item.id)) tile.dataset.seen = '';
    });
    this.grid.scrollTop = 0;
  }

  private watch(game: Game, index: number, auto: boolean) {
    if (this.root.inert) return;
    let intro: MarketIntro;
    let cardSeconds = 0;
    const playlistMode = auto;
    const play = (i: number) => {
      index = i;
      const { item, section } = playlist[i]!;
      const calm = calmMotion(game);
      intro = new MarketIntro(section.shelf, { ...item, line: item.tagline }, calm, () => game.screens.pop(), false, game.save.settings);
      const nav = el('nav', 'bf-cinema-nav', intro.root);
      const change = (n: number) => {
        intro.dispose();
        play((n + playlist.length) % playlist.length);
      };
      button('◀', () => change(index - 1), '', nav).setAttribute('aria-label', 'Previous intro');
      const count = el('span', '', nav);
      count.textContent = (i + 1) + ' / ' + playlist.length;
      button('▶', () => change(index + 1), '', nav).setAttribute('aria-label', 'Next intro');
      if (playlistMode) {
        const hold = button(auto ? 'HOLD' : 'RESUME', () => {
          auto = !auto;
          hold.textContent = auto ? 'HOLD' : 'RESUME';
        }, '', nav);
        hold.setAttribute('aria-label', 'Toggle automatic advance');
      }
      cardSeconds = 0;
    };
    this.root.inert = true;
    game.screens.push({
      enter: () => play(index),
      update: (_, dt) => {
        intro.update(dt);
        if (intro.root.dataset.chapter) { cardSeconds = 0; return; }
        this.seen.add(playlist[index]!.item.id);
        if (!auto || document.hidden) return;
        cardSeconds += dt;
        if (cardSeconds < 6.5) return;
        if (index + 1 === playlist.length) { game.screens.pop(); return; }
        intro.dispose();
        play(index + 1);
      },
      render: () => intro.render(),
      exit: () => {
        intro.dispose();
        this.root.inert = false;
        const { item, section } = playlist[index]!;
        this.select(game, sections.indexOf(section));
        this.grid.querySelector<HTMLButtonElement>('[data-item="' + item.id + '"]')?.focus();
      },
    });
  }

  update() {}
  exit() { this.root.remove(); }
}
