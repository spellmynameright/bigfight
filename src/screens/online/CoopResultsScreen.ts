import type { CoopResultSummary, RoomPlayer } from '../../../shared/protocol';
import { events } from '../../core/events';
import type { StageTheme } from '../../data/types';
import type { Game } from '../../Game';
import { el } from '../../ui/dom';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from '../../ui/icons';
import { calmMotion, formatCount, menuButton, menuRoot } from '../../ui/menuKit';
import { MenuStage } from '../../ui/menuStage';
import type { Screen } from '../Screen';

/** What the online flow decides a finished co-op fight shows. */
export interface CoopResultsContent {
  /** LEVEL BEATEN!, TRY AGAIN! or FIGHT STOPPED. */
  title: string;
  won: boolean;
  levelName: string;
  /** The level's painted stage, behind everything. */
  theme: StageTheme;
  /** Everyone in the room, each in the look they chose. */
  players: readonly RoomPlayer[];
  /** Which of them is this player, drawn first in their name tag. */
  localPlayerId: string;
  gold: number;
  parts: CoopResultSummary['parts'];
  /** What the fight means for the map, in a child's words. */
  note: string;
  onRoom: () => void;
  onExit: () => void;
}

/** Seconds the loot takes to count up from zero. */
const COUNT_SECONDS = 1.1;

/**
 * The end of an online co-op level, on the results stage: the level's
 * painted stage behind, every fighter in the room on it in their own look
 * (cheering after a win, a good-sport bow otherwise), the loot counted up
 * large, what the fight means for the map, and BACK TO SAME ROOM as the
 * big green button. Guests wait for the host to move the room.
 */
export class CoopResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private roomButton: HTMLButtonElement | null = null;
  private stage: MenuStage | null = null;
  private count: ((t: number) => void) | null = null;
  private age = 0;
  private calm = false;

  constructor(private readonly content: CoopResultsContent) {}

  enter(game: Game): void {
    const { content } = this;
    game.input.setGameplayControlsActive(false);
    this.calm = calmMotion(game);
    const root = menuRoot(game, `bf-results-screen bf-coop-results ${content.won ? 'bf-results-won' : 'bf-results-lost'}`, content.theme);
    this.root = root;

    const body = el('div', 'bf-results-body', root);
    const hero = el('section', 'bf-results-hero bf-coop-hero', body);
    hero.dataset.content = '';
    const banner = el('div', 'bf-results-banner', hero);
    el('h1', 'bf-results-title', banner).textContent = content.title;
    el('p', 'bf-results-sub', banner).textContent = content.levelName;
    const fighters = content.players.filter((player) => player.characterId);
    const stageHost = el('div', 'bf-results-stage bf-coop-stage', hero);
    stageHost.setAttribute('aria-hidden', 'true');
    // Each fighter on their own plinth (1.08 from its middle to its edge at full size), with a
    // little room between plinths, centred; the camera keeps them all in frame.
    const scale = fighters.length > 2 ? 0.8 : 1;
    const gap = 2.25 * scale;
    this.stage = new MenuStage(stageHost, { calm: this.calm, span: Math.max(2.2, fighters.length * gap) });
    fighters.forEach((player, index) => {
      this.stage!.fighter(player.characterId!, {
        x: (index - (fighters.length - 1) / 2) * gap,
        scale,
        turn: -0.2,
        pose: content.won ? 'win' : 'goodSport',
        weaponId: player.weaponId,
        skin: player.skin,
        ring: true,
        phase: index * 0.37,
      });
    });
    const names = el('ol', 'bf-coop-names', hero);
    names.style.setProperty('--n', String(Math.max(1, fighters.length)));
    for (const player of fighters) {
      const tag = el('li', `bf-coop-name${player.playerId === content.localPlayerId ? ' bf-coop-name-you' : ''}`, names);
      tag.textContent = player.playerId === content.localPlayerId ? `${player.nickname} (YOU)` : player.nickname;
    }

    const side = el('section', 'bf-results-side bf-coop-side', body);
    side.dataset.content = '';
    const loot = el('div', 'bf-beat bf-coop-loot', side);
    const words = el('div', 'bf-beat-words', loot);
    el('h2', 'bf-beat-title', words).textContent = content.won ? 'YOU GOT' : 'YOU KEEP';
    this.count = this.countRow(words);
    const note = el('div', 'bf-beat bf-coop-note', side);
    icon(content.won ? 'map' : 'heart', 'bf-beat-icon', note);
    el('p', 'bf-coop-note-text', note).textContent = content.note;

    const actions = el('div', 'bf-results-actions', root);
    this.roomButton = menuButton('BACK TO SAME ROOM', () => {
      events.emit('ui', { kind: 'confirm' });
      content.onRoom();
    }, { tone: 'go', size: 'xl', iconName: 'again', parent: actions, className: 'bf-coop-room' });
    const exit = menuButton('EXIT ONLINE', () => {
      events.emit('ui', { kind: 'back' });
      content.onExit();
    }, { tone: 'plain', size: 'lg', parent: actions });
    exit.dataset.back = '';
    this.count(this.calm ? 1 : 0);

    events.emit('music', { mood: 'results' });
    if (content.gold > 0 || MATERIAL_IDS.some((id) => (content.parts[id] ?? 0) > 0)) events.emit('ui', { kind: 'reward' });
  }

  /** Gold first, then each part the fight dropped, counting up from zero. Nothing earned says so. */
  private countRow(parent: HTMLElement): (t: number) => void {
    const row = el('div', 'bf-beat-counts bf-coop-counts', parent);
    const parts: { value: HTMLElement; total: number }[] = [];
    const add = (iconName: string, total: number, label: string) => {
      const chip = el('span', 'bf-beat-count', row);
      chip.setAttribute('aria-label', `${label}: ${formatCount(total)}`);
      icon(iconName, 'bf-beat-count-icon', chip);
      const value = el('span', 'bf-beat-count-value', chip);
      value.setAttribute('aria-hidden', 'true');
      el('span', 'bf-coop-count-name', chip).textContent = label;
      parts.push({ value, total });
    };
    if (this.content.gold > 0) add('gold', this.content.gold, 'Gold');
    for (const id of MATERIAL_IDS) {
      const count = this.content.parts[id] ?? 0;
      if (count > 0) add(id, count, MATERIAL_NAMES[id]);
    }
    if (parts.length === 0) el('p', 'bf-beat-text', parent).textContent = 'No loot this time.';
    return (t) => {
      const eased = 1 - (1 - t) ** 3;
      for (const part of parts) part.value.textContent = `+${formatCount(Math.round(part.total * eased))}`;
    };
  }

  /** Guests cannot move the room; the button says who will. */
  waitForHost(): void {
    if (!this.roomButton) return;
    this.roomButton.disabled = true;
    const label = this.roomButton.querySelector('.bf-btn-label');
    if (label) label.textContent = 'WAITING FOR HOST';
    else this.roomButton.textContent = 'WAITING FOR HOST';
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
    if (!this.count) return;
    this.age += dt;
    const t = this.calm ? 1 : Math.min(1, this.age / COUNT_SECONDS);
    this.count(t);
    if (t >= 1) this.count = null;
  }

  render(): void {
    this.stage?.render();
  }

  exit(): void {
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.roomButton = null;
    this.count = null;
  }
}
