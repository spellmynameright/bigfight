import { DANCE_BOOK, equippedDance, type DanceId } from '../../shared/dances';
import type { Game } from '../Game';
import { button, el, uiRoot } from './dom';
import './danceMenu.css';

// Hand-drawn spot silhouettes. Each is the accent pose from its own phrase.
const marks: Record<DanceId, [number, number, string, string, string]> = {
  signature: [41, 17, 'M29 26L43 26L49 49L33 51Z', 'M36 30L22 36L13 25M41 31L59 23L67 8M37 48L29 62L18 72M45 48L55 58L63 73', '#37c4ff'],
  bounce: [34, 17, 'M28 26L42 24L50 45L37 50Z', 'M34 29L15 19L10 10M41 28L57 36L68 28M41 48L24 47L14 61M46 46L54 62L70 64', '#a878ff'],
  slide: [52, 16, 'M40 22L54 26L41 50L27 44Z', 'M46 27L26 29L8 25M48 30L62 39L72 32M33 45L24 59L9 66M38 46L50 56L43 72', '#20decb'],
  lock: [39, 15, 'M32 25H47L45 49H30Z', 'M36 29L16 28L16 11M43 29L63 29L63 44M34 46L22 57L22 71M41 46L58 46L58 60', '#f75c9b'],
  wave: [30, 19, 'M24 29L38 24L48 46L36 52Z', 'M30 30Q17 28 15 15L8 11M37 30Q48 41 58 31L72 23M40 48L31 59L16 71M44 48L58 58L54 73', '#448dff'],
  orbit: [41, 19, 'M34 28H49L46 48H35Z', 'M37 32L20 21L15 8M46 31L62 20L67 9M38 46L22 55L8 60M43 46L57 61L72 56', '#ff6e55'],
};

export function danceMark(id: DanceId): SVGSVGElement {
  const [x, y, body, limbs] = marks[id];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 80 80');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<g fill="currentColor"><circle cx="${x}" cy="${y}" r="8.5"/><path d="${body}"/>
    <path d="${limbs}" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  return svg;
}

export class DanceMenu {
  private panel: HTMLElement | null = null;
  private readonly shortcuts = new AbortController();

  constructor(
    private readonly game: Game,
    private readonly active: () => boolean,
    private readonly play: (id: DanceId) => void,
  ) {
    const { signal } = this.shortcuts;
    window.addEventListener('keydown', e => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof HTMLElement && e.target.closest('input,textarea,[contenteditable]'))) return;
      if (e.code === 'KeyB') this.perform();
      if (this.panel && /^Digit[1-6]$/.test(e.code)) this.panel.querySelectorAll<HTMLButtonElement>('button[data-dance]')[Number(e.code.slice(-1)) - 1]?.click();
    }, { signal });
    window.addEventListener('bf-dance', () => this.perform(), { signal });
  }

  perform(): void {
    if (!this.active() || this.panel) return;
    this.play(equippedDance(this.game.save));
  }

  open(): void {
    if (this.panel || !this.active()) return;
    const root = this.panel = uiRoot('bf-dance-picker');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Victory dances');
    root.addEventListener('click', e => { if (e.target === root) this.close(); });
    const box = el('section', 'bf-dance-book', root);
    el('h2', '', box).textContent = 'VICTORY DANCES';
    const close = button('×', () => this.close(), 'bf-dance-close', box);
    close.dataset.back = '';
    close.setAttribute('aria-label', 'Close dances');
    const grid = el('div', 'bf-dance-grid', box);
    for (const { id, name, level } of DANCE_BOOK) {
      const locked = this.game.save.levelsBeaten < level;
      const selected = equippedDance(this.game.save) === id;
      const tile = button('', () => {
        if (locked || !this.active()) return;
        this.game.save.equippedDance = id;
        this.game.persist();
        this.close();
        this.play(id);
      }, 'bf-dance-tile', grid);
      tile.dataset.dance = id;
      tile.disabled = locked;
      tile.setAttribute('aria-pressed', String(selected));
      tile.style.setProperty('--spot', marks[id][4]);
      tile.append(danceMark(id));
      el('strong', '', tile).textContent = name.toUpperCase();
      if (locked) el('span', '', tile).textContent = 'Beat level ' + level;
      if (selected) el('b', '', tile).textContent = '✓';
    }
    el('p', '', box).textContent = this.game.input.isTouch
      ? 'Pick a victory dance. Tap the dancer in a fight to show it off!'
      : 'Pick a victory dance. Press B or the top controller button to dance.';
    root.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
  }

  close(): void {
    this.panel?.remove();
    this.panel = null;
  }

  dispose(): void {
    this.close();
    this.shortcuts.abort();
  }
}
