import { events } from '../core/events';
import { BOARD_SKIN_ID, skinById } from '../data/skins';
import { ROW_CLAIM_GOLD, TROPHIES, TROPHY_ROWS, rowClaimId } from '../data/trophies';
import type { Game } from '../Game';
import { BOARD_CLAIM_ID, claimBoard, claimRow, readyRowIds, tilesInRow } from '../progress/trophies';
import type { TrophyRowId } from '../progress/types';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { menuButton, menuRoot, topBar } from '../ui/menuKit';
import { pageHeading, pagePanel, pageText } from '../ui/pageCards';
import type { Screen } from './Screen';

const ROW_ICONS: Record<TrophyRowId, readonly string[]> = {
  story: ['flag', 'bolt', 'skull', 'crown', 'heart', 'clock'],
  fighters: ['pad', 'star', 'flag', 'crown', 'sidekick', 'shop'],
  gear: ['sword', 'weight', 'crown', 'sidekick', 'heart', 'gold'],
  road: ['map', 'star', 'crown', 'pad', 'flag', 'skull'],
  score: ['bolt', 'star', 'skull', 'clock', 'jump', 'crown'],
  wild: ['dice', 'bolt', 'flag', 'star', 'crown', 'jump'],
};

export class TrophyBoardScreen implements Screen {
  private root: HTMLElement | null = null;
  private selectedRow: TrophyRowId = 'story';

  constructor(private readonly onBack: () => void) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const root = this.root = menuRoot(game, 'bf-pages bf-trophy-page', 'finale');
    topBar(root, { title: 'TROPHIES', onBack: this.onBack });
    const panel = pagePanel(root, 'bf-page-scroll bf-trophy-board');
    const draw = (focus?: string) => {
      panel.replaceChildren();
      const ready = readyRowIds(game.save);
      const earned = TROPHIES.filter((tile) => tile.done(game.save)).length;
      pageHeading(panel, `${earned} / ${TROPHIES.length} trophies`);
      const rows = el('div', 'bf-trophy-rows', panel);
      const tabs = el('div', 'bf-trophy-tabs', rows);
      const list = el('div', 'bf-trophy-list', rows);
      const choose = (id: TrophyRowId) => {
        this.selectedRow = id;
        for (const tab of tabs.querySelectorAll<HTMLButtonElement>('button')) {
          const on = tab.dataset.row === id;
          tab.classList.toggle('bf-page-picked', on);
          tab.setAttribute('aria-pressed', String(on));
        }
        for (const panel of list.children) panel.classList.toggle('bf-trophy-chosen', (panel as HTMLElement).dataset.row === id);
      };
      for (const row of TROPHY_ROWS) {
        const tiles = tilesInRow(row.id);
        const count = `${tiles.filter((tile) => tile.done(game.save)).length} of ${tiles.length}`;
        const tab = menuButton(`${row.titleName} · ${count}`, () => choose(row.id), { parent: tabs, size: 'lg' });
        tab.dataset.row = row.id;
        const section = el('section', 'bf-trophy-row', list);
        section.dataset.row = row.id;
        const header = el('div', 'bf-trophy-row-head', section);
        pageHeading(header, `${row.titleName} · ${count}`);
        const claimed = game.save.claimed.includes(rowClaimId(row.id));
        const finishClaim = (key: string) => {
          game.persist();
          events.emit('ui', { kind: 'medal' });
          draw(key);
        };
        pageText(header, claimed ? `Got ${ROW_CLAIM_GOLD} gold and the ${row.titleName} name.`
          : `Prize: ${ROW_CLAIM_GOLD} gold + the ${row.titleName} name.`);
        if (ready.includes(row.id)) {
          const claim = menuButton('GET PRIZE', () => {
            if (claimRow(game.save, row.id).length) finishClaim(row.id);
          }, { tone: 'sun', size: 'lg', parent: header });
          claim.dataset.prize = row.id;
        }
        const grid = el('ul', 'bf-page-grid bf-trophy-tiles', section);
        for (const [index, tile] of tiles.entries()) {
          const done = tile.done(game.save);
          const node = el('li', `bf-page-tile bf-trophy${done ? ' bf-trophy-earned' : ' bf-page-locked'}`, grid);
          icon(ROW_ICONS[row.id][index] ?? 'trophy', 'bf-trophy-picture', node);
          const words = el('span', 'bf-page-tile-words', node);
          el('b', '', words).textContent = tile.name;
          el('span', '', words).textContent = done ? 'Earned' : tile.howTo;
        }
      }
      choose(this.selectedRow);
      const full = el('div', 'bf-trophy-row-head bf-trophy-board-prize', panel);
      pageHeading(full, skinById(BOARD_SKIN_ID)!.name);
      if (game.save.claimed.includes(BOARD_CLAIM_ID)) pageText(full, 'New look earned for every fighter!');
      else if (TROPHY_ROWS.every(({ id }) => game.save.claimed.includes(rowClaimId(id)))) {
        const claim = menuButton('GET NEW LOOK', () => {
          if (!claimBoard(game.save).length) return;
          game.persist();
          events.emit('ui', { kind: 'unlock' });
          draw('board');
        }, { tone: 'sun', size: 'lg', parent: full });
        claim.dataset.prize = 'board';
      } else pageText(full, 'Collect every row prize to get this look for all fighters.');
      if (focus) {
        const visible = Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.offsetWidth > 0
          && (button.dataset.row === this.selectedRow || button.dataset.prize));
        (visible ?? root.querySelector<HTMLButtonElement>('.bf-back'))?.focus();
      }
    };
    draw();
  }

  exit(): void { this.root?.remove(); this.root = null; }
  update(): void {}
}
