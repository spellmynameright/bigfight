import { events } from '../core/events';
import { bossById } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { MODES, MODE_TUNING, type WildId } from '../data/modes';
import { stageById } from '../data/stages';
import type { SaveData } from '../data/types';
import type { Game } from '../Game';
import { type RoadRequest } from '../match/modePlans';
import { unlockedCharacters } from '../progression';
import { el } from '../ui/dom';
import { HUB_MODES } from '../ui/hubModes';
import { icon } from '../ui/icons';
import { formatClock, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { launchMetres, stageChoices, wildChoices, winsInARow, type OfflineMode } from '../ui/modePages';
import { pageBadge, pageHeading, pageImage, pagePanel, pageText } from '../ui/pageCards';
import type { HubSceneId } from '../ui/hubScenes';
import { bossShot, characterPortrait, enemyShot, fighterShot, hubScene, photoInto } from '../ui/portraits';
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

export const ROAD_DIFFICULTY: RoadRequest['difficulty'] = 'normal';

export class ModeSetupScreen implements Screen {
  private root: HTMLElement | null = null;
  private resizeWild: (() => void) | undefined;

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
    const art = HUB_MODES.find(({ id }) => id === mode)!;
    const root = this.root = menuRoot(game, `bf-pages bf-setup bf-setup-${mode}`, art.theme);
    root.dataset.setup = mode;
    root.style.setProperty('--page-accent', art.color);
    topBar(root, { title: MODES[mode].name, onBack: this.onBack });

    const body = el('div', 'bf-page-body bf-setup-body', root);
    const board = pagePanel(body, 'bf-setup-board');
    const side = pagePanel(body, 'bf-setup-side');
    const footer = el('div', 'bf-page-actions', root);

    pageText(side, MODES[mode].description);
    if (mode === 'quick' || mode === 'endless') this.stages(board, save);
    if (mode === 'quick') {
      pageBadge(side, 'trophy', 'Best', winsInARow(save.records.quickBest));
      this.options(side, 'Computer player', [{ value: 2, label: 'Easy' }, { value: 4, label: 'Medium' }, { value: 7, label: 'Hard' }], 'cpu');
      this.options(side, 'Lives', Array.from({ length: MODE_TUNING.maxStocks }, (_, index) => ({ value: index + 1, label: String(index + 1) })), 'stocks');
    } else if (mode === 'endless') {
      const best = picks.characterId ? save.records.endless[picks.characterId] : Math.max(0, ...Object.values(save.records.endless));
      pageBadge(side, 'trophy', 'Best wave', best ? String(best) : 'Play to set a best');
      pageBadge(side, 'heart', 'Lives to start', String(MODE_TUNING.endless.startingStocks));
    } else if (mode === 'road') {
      this.road(board, save);
      const best = picks.characterId ? save.records.road[picks.characterId] : Math.max(0, ...Object.values(save.records.road));
      pageBadge(side, 'trophy', 'Best road score', best ? (best / 10).toFixed(1) : 'Play to set a best');
    } else if (mode === 'bossRush') {
      this.bosses(board, save);
      pageBadge(side, 'clock', 'Best time', save.records.bossRushFrames
        ? `${formatClock(save.records.bossRushFrames / 60)} · ${save.records.bossRushCourse} bosses` : 'Play to set a best');
      pageBadge(side, 'trophy', 'Most bosses beaten', String(save.records.bossRushBest));
    } else if (mode === 'wild') {
      this.wild(board, footer, save);
      pageBadge(side, 'trophy', 'Fights won', `${save.wild.length} / ${wildChoices(save).length}`);
    } else if (mode === 'launch') {
      this.launch(board, side, save);
    }
    if (picks.characterId && (mode === 'road' || mode === 'endless')) {
      const fighter = unlockedCharacters(save).find(({ id }) => id === picks.characterId);
      if (fighter) pageBadge(side, 'crown', fighter.name);
    }

    if (mode !== 'launch') {
      const piece = art.art[0]!;
      const photo = () => piece.kind === 'scene' ? hubScene(piece.id as HubSceneId)
        : piece.kind === 'fighter' ? fighterShot(piece.id)
        : piece.kind === 'boss' ? bossShot(bossById(piece.id).id) : enemyShot(piece.id);
      pageImage(side, art.theme, photo).classList.add('bf-setup-mode-art');
    }

    menuButton('PICK FIGHTER ▶', () => {
      events.emit('ui', { kind: 'confirm' });
      this.onNext();
    }, { tone: 'go', size: 'lg', parent: footer });
  }

  private stages(board: HTMLElement, save: SaveData): void {
    const rows = stageChoices(save);
    if (!rows.some(({ stage, open }) => open && stage.id === this.picks.stageId)) {
      this.picks.stageId = rows.find(({ open }) => open)!.stage.id;
    }
    pageHeading(board, 'Pick a stage');
    const grid = el('div', 'bf-page-grid bf-stage-choices', board);
    const buttons: HTMLButtonElement[] = [];
    for (const { stage, open, hint } of rows) {
      const node = el('button', 'bf-page-tile', grid);
      node.type = 'button';
      this.choice(node, stage.id, !open, this.picks.stageId, () => {
        this.picks.stageId = stage.id;
        this.markChoice(buttons, stage.id);
      });
      pageImage(node, stage.theme);
      this.tileWords(node, stage.name, '', hint);
      buttons.push(node);
    }
  }

  private options(parent: HTMLElement, label: string, values: readonly { value: number; label: string }[], key: 'cpu' | 'stocks'): void {
    pageHeading(parent, label);
    const group = el('div', 'bf-page-options', parent);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons = values.map(({ value, label }) => {
      const button = menuButton(label, () => {
        this.picks[key] = value;
        this.markChoice(buttons, String(value));
        events.emit('ui', { kind: 'move' });
      }, { tone: 'plain', size: 'lg', parent: group });
      button.dataset.pick = String(value);
      return button;
    });
    group.dataset.option = key;
    this.markChoice(buttons, String(this.picks[key]));
  }

  private road(board: HTMLElement, save: SaveData): void {
    pageHeading(board, 'Six stops');
    const road = el('ol', 'bf-page-grid bf-road-stops', board);
    const bosses = LEVELS.filter(({ bossId, id }) => bossId && id <= save.levelsBeaten);
    const last = bosses[bosses.length - 1];
    const artwork = ['rooftop', 'cavern', 'graveyard', 'ghostship', 'peak', 'finale'];
    MODE_TUNING.road.legs.forEach(({ kind, stocks }, index) => {
      const tile = el('li', 'bf-page-tile bf-road-stop', road);
      pageImage(tile, stageById(artwork[index]!).theme);
      el('span', 'bf-road-number', tile).textContent = String(index + 1);
      const name = kind === 'boss' && last?.bossId ? bossById(last.bossId).name : ROAD_STOPS[kind];
      this.tileWords(tile, name, `${stocks} lives`);
    });
  }

  private bosses(board: HTMLElement, save: SaveData): void {
    pageHeading(board, 'Boss line-up');
    const grid = el('ol', 'bf-page-grid bf-boss-line', board);
    const bosses = LEVELS.flatMap((level) => level.bossId ? [{ level, id: level.bossId }] : []);
    const lineup = [...bosses, bosses[bosses.length - 1]!];
    lineup.forEach(({ level, id }, index) => {
      const locked = level.id > save.levelsBeaten;
      const tile = el('li', `bf-page-tile${locked ? ' bf-page-locked' : ''}`, grid);
      pageImage(tile, stageById(level.stageId).theme, () => bossShot(id));
      this.tileWords(tile, index < bosses.length ? bossById(id).name : `${bossById(id).name} Again`,
        locked ? `Beat level ${level.id}.` : index < bosses.length ? '' : 'Even stronger!');
    });
  }

  private wild(board: HTMLElement, footer: HTMLElement, save: SaveData): void {
    const choices = wildChoices(save);
    if (!choices.some(({ fight, open }) => open && fight.id === this.picks.wildId)) {
      this.picks.wildId = choices.find(({ open }) => open)!.fight.id;
    }
    pageHeading(board, 'Pick a wild fight');
    const grid = el('div', 'bf-page-grid bf-wild-choices', board);
    const compact = matchMedia('(max-height: 520px)');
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
      const start = compact.matches ? index * pageSize : 0;
      const end = compact.matches ? start + pageSize : choices.length;
      count.textContent = `${start + 1} to ${end} of ${choices.length}`;
      previous.disabled = start === 0;
      next.disabled = end === choices.length;
      if (!previous.disabled && next === document.activeElement && next.disabled) previous.focus();
      if (!next.disabled && previous === document.activeElement && previous.disabled) next.focus();
      grid.replaceChildren();
      const buttons: HTMLButtonElement[] = [];
      for (const { fight, open, hint, won } of choices.slice(start, end)) {
        const node = el('button', 'bf-page-tile', grid);
        node.type = 'button';
        this.choice(node, fight.id, !open, this.picks.wildId, () => {
          this.picks.wildId = fight.id;
          this.markChoice(buttons, fight.id);
        });
        pageImage(node, stageById(fight.stageId).theme);
        this.tileWords(node, fight.name, fight.description, hint);
        if (won) icon('check', 'bf-tile-status', node);
        buttons.push(node);
      }
    };
    this.resizeWild = () => show(index);
    show(index);
  }

  onResize(): void { this.resizeWild?.(); }

  private launch(board: HTMLElement, side: HTMLElement, save: SaveData): void {
    pageHeading(board, 'Best throws');
    const bag = pageImage(side, 'launch', () => enemyShot('trainingBag'));
    bag.classList.add('bf-launch-bag');
    const grid = el('ul', 'bf-page-grid bf-launch-records', board);
    for (const fighter of unlockedCharacters(save)) {
      const tile = el('li', 'bf-page-tile bf-launch-fighter', grid);
      const portrait = el('img', 'bf-launch-face', tile);
      portrait.alt = '';
      photoInto(portrait, () => characterPortrait(fighter.id));
      const distance = save.records.launch[fighter.id];
      this.tileWords(tile, fighter.name, distance ? launchMetres(distance) : 'No throw yet');
    }
  }

  private tileWords(node: HTMLElement, name: string, line: string, hint = ''): void {
    const words = el('span', 'bf-page-tile-words', node);
    el('b', '', words).textContent = name;
    if (line) el('span', '', words).textContent = line;
    if (hint) el('span', 'bf-page-hint', words).textContent = hint;
  }

  private choice(node: HTMLButtonElement, id: string, locked: boolean, selected: string, pick: () => void): void {
    node.dataset.pick = id;
    node.classList.toggle('bf-page-locked', locked);
    if (locked) {
      node.setAttribute('aria-disabled', 'true');
      icon('lock', 'bf-tile-status', node);
      return;
    }
    this.markChoice([node], selected);
    node.addEventListener('click', () => {
      events.emit('ui', { kind: 'move' });
      pick();
    });
  }

  private markChoice(buttons: readonly HTMLButtonElement[], picked: string): void {
    for (const button of buttons) {
      if (button.getAttribute('aria-disabled') === 'true') continue;
      const isPicked = button.dataset.pick === picked;
      button.classList.toggle('bf-page-picked', isPicked);
      button.setAttribute('aria-pressed', String(isPicked));
    }
  }

  exit(): void { this.root?.remove(); this.root = null; this.resizeWild = undefined; }
  update(): void {}
}
