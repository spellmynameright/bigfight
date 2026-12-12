import { events } from '../core/events';
import { BOARD_SKIN_ID, skinById } from '../data/skins';
import { ROW_CLAIM_GOLD, TROPHIES, TROPHY_ROWS, rowClaimId } from '../data/trophies';
import type { Game } from '../Game';
import { BOARD_CLAIM_ID, boardReady, claimBoard, claimRow, readyRowIds, tilesInRow } from '../progress/trophies';
import type { TrophyRowId } from '../progress/types';
import { unlockedCharacters } from '../progression';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { lookShot } from '../ui/lookShots';
import { calmMotion, counter, formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { photoInto } from '../ui/portraits';
import { showPrize, type PrizeShow } from '../ui/prize';
import { noteLookForAll } from '../ui/prizeMemory';
import { pictureWorld, warmPictures } from '../ui/pageScene';
import { SHELF_METALS, SHELF_SHAPES, chestSvg, trophySvg, type ChestState } from '../ui/trophyArt';
import type { Screen } from './Screen';
import '../ui/pages.css';

const ROW_ICONS: Record<TrophyRowId, readonly string[]> = {
  story: ['flag', 'bolt', 'skull', 'crown', 'heart', 'clock'],
  fighters: ['pad', 'star', 'flag', 'crown', 'sidekick', 'shop'],
  gear: ['sword', 'weight', 'crown', 'sidekick', 'heart', 'gold'],
  road: ['map', 'star', 'crown', 'pad', 'flag', 'skull'],
  score: ['bolt', 'star', 'skull', 'clock', 'jump', 'crown'],
  wild: ['dice', 'bolt', 'flag', 'star', 'crown', 'jump'],
  isles: ['jump', 'skull', 'clock', 'bolt', 'star', 'crown'],
};

const PLANK = `<svg class="bf-shelf-plank" viewBox="0 0 1000 44" preserveAspectRatio="none" aria-hidden="true">
  <path d="M4 4h992v20H4z" fill="#b8733f" stroke="#22163a" stroke-width="5" stroke-linejoin="round"/>
  <path d="M14 12h420M560 12h420" stroke="#d99a62" stroke-width="3" stroke-linecap="round"/>
  <path d="M60 24h34l-17 18zM906 24h34l-17 18z" fill="#8a4f2e" stroke="#22163a" stroke-width="4" stroke-linejoin="round"/></svg>`;

const PEDESTAL = `<svg class="bf-star-pedestal" viewBox="0 0 300 90" aria-hidden="true">
  <path d="M40 24h220l18 58H22z" fill="#6f4bc4" stroke="#22163a" stroke-width="6" stroke-linejoin="round"/>
  <path d="M28 8h244v18H28z" fill="#ffc53a" stroke="#22163a" stroke-width="6" stroke-linejoin="round"/>
  <path d="M46 46h80" stroke="#9b7be8" stroke-width="6" stroke-linecap="round"/></svg>`;

const ROOM = `${import.meta.env.BASE_URL}pages/trophy-room.webp`;
warmPictures([ROOM]);

/** Phones show one shelf to a page; bigger screens show two, with the Super Star beside them. */
const PHONE = '(max-height: 520px)';

/**
 * The trophy room: one shelf for each row of six trophies, with the row's
 * prize chest standing on the shelf as its seventh piece. A full shelf's
 * chest is the button that pays the prize. The Super Star look, for claiming
 * the first six shelves, is worn by a fighter on a stand.
 */
export class TrophyBoardScreen implements Screen {
  private root: HTMLElement | null = null;
  private selectedRow: TrophyRowId | 'star' = 'story';
  private redraw: (() => void) | undefined;
  /** The prize moment playing, if any. */
  private show: PrizeShow | null = null;
  /** The Super Star's wearer, live once the look is won. */
  private stage: MenuStage | null = null;

  constructor(private readonly onBack: () => void) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const { save } = game;
    const calm = calmMotion(game);
    const root = this.root = menuRoot(game, 'bf-pages bf-trophy-page bf-trophy-room', 'finale');
    pictureWorld(root, ROOM);
    const { right } = topBar(root, { title: 'TROPHIES', onBack: this.onBack });
    const ready = readyRowIds(save);
    if (ready.length) this.selectedRow = ready[0]!;

    const body = el('div', 'bf-room-body', root);
    const shelves = el('div', 'bf-room-shelves', body);
    const star = el('aside', 'bf-room-star', body);
    const footer = el('div', 'bf-page-actions bf-room-actions', root);
    const pager = el('div', 'bf-room-pager', footer);
    const previous = menuButton('‹', () => turn(-1), { tone: 'plain', size: 'lg', parent: pager });
    previous.setAttribute('aria-label', 'Earlier shelves');
    const count = el('span', 'bf-page-count', pager);
    const next = menuButton('›', () => turn(1), { tone: 'plain', size: 'lg', parent: pager });
    next.setAttribute('aria-label', 'More shelves');

    // A page is a list of shelf ids; on phones the Super Star has a page of its own.
    const pages = (): (TrophyRowId | 'star')[][] => {
      const ids = TROPHY_ROWS.map(({ id }) => id);
      if (matchMedia(PHONE).matches) return [...ids.map((id) => [id]), ['star']];
      return Array.from({ length: Math.ceil(ids.length / 2) }, (_, page) => ids.slice(page * 2, page * 2 + 2));
    };
    const pageOf = (id: TrophyRowId | 'star') => {
      const all = pages();
      return Math.max(0, all.findIndex((page) => page.includes(id)));
    };
    const turn = (by: number) => {
      const all = pages();
      const index = Math.min(all.length - 1, Math.max(0, pageOf(this.selectedRow) + by));
      this.selectedRow = all[index]![0]!;
      events.emit('ui', { kind: 'move' });
      show();
    };
    const show = () => {
      const all = pages();
      const index = pageOf(this.selectedRow);
      const page = all[index]!;
      for (const shelf of shelves.children) {
        shelf.classList.toggle('bf-shelf-shown', page.includes((shelf as HTMLElement).dataset.row as TrophyRowId));
      }
      star.classList.toggle('bf-star-shown', page.includes('star'));
      const first = TROPHY_ROWS.findIndex(({ id }) => id === page[0]) + 1;
      if (page.includes('star')) count.textContent = 'Super Star';
      else if (page.length === 1) count.textContent = `Shelf ${first} of ${TROPHY_ROWS.length}`;
      else count.textContent = `Shelves ${first} to ${first + page.length - 1} of ${TROPHY_ROWS.length}`;
      previous.disabled = index === 0;
      next.disabled = index === all.length - 1;
      if (previous.disabled && previous === document.activeElement) next.focus();
      if (next.disabled && next === document.activeElement) previous.focus();
    };

    const draw = (popped?: string) => {
      right.replaceChildren();
      const earned = TROPHIES.filter((tile) => tile.done(save)).length;
      counter(right, 'trophy', `${earned} / ${TROPHIES.length}`, 'Trophies earned');
      const goldChip = counter(right, 'gold', formatCount(save.gold), 'Gold');
      shelves.replaceChildren();
      const ready = readyRowIds(save);
      TROPHY_ROWS.forEach((row, rowIndex) => {
        const tiles = tilesInRow(row.id);
        const done = tiles.filter((tile) => tile.done(save)).length;
        const shelf = el('section', 'bf-trophy-row bf-shelf', shelves);
        shelf.dataset.row = row.id;
        const head = el('h2', 'bf-shelf-head', shelf);
        head.textContent = `${row.titleName} · ${done} of ${tiles.length}`;
        // What the row is for, beside its name: the chest at its end.
        const opened = save.claimed.includes(rowClaimId(row.id));
        const goal = el('span', 'bf-shelf-goal', head);
        goal.textContent = opened ? 'Chest opened!' : ready.includes(row.id) ? 'Open the chest!' : `Get all ${tiles.length} to open the chest!`;
        const pieces = el('ul', 'bf-shelf-pieces', shelf);
        pieces.dataset.scene = '';
        pieces.insertAdjacentHTML('beforeend', PLANK);
        tiles.forEach((tile, index) => {
          const isDone = tile.done(save);
          const piece = el('li', `bf-trophy${isDone ? ' bf-trophy-earned' : ' bf-page-locked'}`, pieces);
          piece.setAttribute('aria-label', `${tile.name}: ${isDone ? 'Earned' : tile.howTo}`);
          const art = el('span', 'bf-trophy-art', piece);
          art.innerHTML = trophySvg(SHELF_SHAPES[index]!, SHELF_METALS[index]!, ROW_ICONS[row.id][index] ?? 'trophy', isDone, rowIndex);
          const words = el('span', 'bf-trophy-words', piece);
          el('b', 'bf-trophy-name', words).textContent = tile.name;
          el('span', 'bf-trophy-how', words).textContent = isDone ? 'Earned' : tile.howTo;
        });
        const claimed = save.claimed.includes(rowClaimId(row.id));
        const state: ChestState = claimed ? 'claimed' : ready.includes(row.id) ? 'ready' : 'waiting';
        const prizeItem = el('li', `bf-shelf-prize bf-prize-${state}`, pieces);
        const prize = state === 'ready' ? el('button', 'bf-prize-press', prizeItem) : el('span', 'bf-prize-press', prizeItem);
        prize.setAttribute('aria-label', claimed ? `Got ${ROW_CLAIM_GOLD} gold and the ${row.titleName} name.`
          : `${state === 'ready' ? 'Get prize. ' : ''}Prize: ${ROW_CLAIM_GOLD} gold + the ${row.titleName} name.`);
        el('span', 'bf-prize-art', prize).innerHTML = chestSvg(state);
        const words = el('span', 'bf-trophy-words bf-prize-words', prize);
        // A ready chest calls to be pressed; an opened one says so in the same place, so nothing moves as it opens.
        const call = state === 'waiting' ? null : el('b', 'bf-prize-call', words);
        if (call) call.textContent = claimed ? 'OPENED!' : 'GET PRIZE';
        const gold = el('span', 'bf-prize-gold', words);
        icon('gold', 'bf-prize-gold-icon', gold);
        el('span', '', gold).textContent = `${ROW_CLAIM_GOLD} gold`;
        el('span', 'bf-prize-ribbon', words).textContent = row.titleName;
        if (prize instanceof HTMLButtonElement) {
          prize.type = 'button';
          prize.dataset.prize = row.id;
          prize.addEventListener('click', () => {
            // The prize goes into the save first; the show only shows it.
            const goldBefore = save.gold;
            if (this.show || !claimRow(save, row.id).length) return;
            game.persist();
            this.selectedRow = row.id;
            const art = prizeItem.querySelector<HTMLElement>('.bf-prize-art')!;
            const value = goldChip.querySelector<HTMLElement>('.bf-counter-value')!;
            this.play(showPrize({
              look: 'chest',
              spot: art,
              title: 'Chest opened!',
              facts: [`+${formatCount(save.gold - goldBefore)} gold`, `New name: ${row.titleName}`],
              open: () => {
                art.innerHTML = chestSvg('claimed');
                prizeItem.classList.replace('bf-prize-ready', 'bf-prize-claimed');
                prize.setAttribute('aria-label', `Got ${ROW_CLAIM_GOLD} gold and the ${row.titleName} name.`);
                goldChip.setAttribute('aria-label', `Gold: ${formatCount(save.gold)}`);
              },
              flips: [{ node: call!, to: 'OPENED!' }, { node: goal, to: 'Chest opened!' }],
              count: { node: value, from: goldBefore, to: save.gold, format: formatCount },
              coinsTo: goldChip,
            }), () => draw(row.id));
          });
        }
      });

      star.replaceChildren();
      this.stage?.dispose();
      this.stage = null;
      const look = skinById(BOARD_SKIN_ID)!;
      const fighters = unlockedCharacters(save);
      const wearer = [...fighters].sort((a, b) => (save.mastery[b.id] ?? 0) - (save.mastery[a.id] ?? 0))[0] ?? fighters[0]!;
      const stage = el('div', 'bf-star-stage', star);
      stage.dataset.scene = '';
      // A chest's ribbon stands clear of the Super Star's wearer.
      stage.dataset.keepClear = '';
      const boardClaimed = save.claimed.includes(BOARD_CLAIM_ID);
      const photo = el('img', 'bf-star-photo', stage);
      photo.alt = `${wearer.name} in the ${look.name} look`;
      photoInto(photo, () => lookShot(wearer.id, BOARD_SKIN_ID));
      stage.insertAdjacentHTML('beforeend', PEDESTAL);
      if (!boardClaimed) stage.classList.add('bf-star-waiting');
      // Won: the wearer stands there live in the look, cheering.
      const live = () => {
        this.stage?.dispose();
        const host = el('div', 'bf-star-live');
        host.setAttribute('aria-hidden', 'true');
        stage.insertBefore(host, photo);
        this.stage = new MenuStage(host, { calm, span: 1.6 });
        this.stage.fighter(wearer.id, { skin: BOARD_SKIN_ID, pose: 'win', ring: false, turn: 0.2 });
        photo.classList.add('bf-star-photo-live');
      };

      const starWords = el('div', 'bf-star-words', star);
      el('h2', 'bf-star-name', starWords).textContent = look.name;
      const allRows = boardReady(save);
      // The button and the line after it share one place, as tall as the button, so the name never moves.
      const slot = el('div', 'bf-star-slot', starWords);
      const earnedLine = () => {
        const line = el('p', 'bf-star-line', slot);
        line.textContent = 'New look earned for every fighter!';
        return line;
      };
      if (boardClaimed) earnedLine();
      else if (allRows) {
        let line: HTMLElement | null = null;
        const claim = menuButton('GET NEW LOOK', () => {
          if (this.show || !claimBoard(save).length) return;
          game.persist();
          // Lit up on every fighter here, so their own pages do not light it again.
          noteLookForAll(save, BOARD_SKIN_ID);
          this.play(showPrize({
            look: 'star',
            spot: stage,
            title: `${look.name}!`,
            facts: ['New look for every fighter'],
            open: () => {
              stage.classList.remove('bf-star-waiting');
              live();
              claim.remove();
              line = earnedLine();
            },
            arrive: () => (line ? [line] : []),
          }), () => (next.disabled ? previous : next).focus());
        }, { tone: 'sun', size: 'lg', parent: slot });
        claim.dataset.prize = 'board';
      } else el('p', 'bf-star-line', slot).textContent = 'Open the first six chests to get this look for all fighters.';

      show();
      if (popped) {
        const nextPrize = root.querySelector<HTMLButtonElement>('.bf-shelf-shown [data-prize], .bf-star-shown [data-prize]');
        (nextPrize ?? (next.disabled ? previous : next))?.focus();
      }
    };
    this.redraw = () => draw();
    draw();
  }

  /** Plays a prize moment, then `after` once it is over, skipped or not. */
  private play(show: PrizeShow, after: () => void): void {
    this.show = show;
    void show.done.then(() => {
      if (this.show !== show) return;
      this.show = null;
      if (this.root) after();
    });
  }

  onResize(): void {
    if (!this.show) this.redraw?.();
  }

  exit(): void {
    const show = this.show;
    this.show = null;
    show?.skip();
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.redraw = undefined;
  }

  update(_game: Game, dt: number): void { this.stage?.update(dt); }
  render(): void { this.stage?.render(); }
}
