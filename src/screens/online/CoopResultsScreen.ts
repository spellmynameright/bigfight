import { BossClearScreen } from '../BossClearScreen';
import { bossArrival } from '../../ui/bossArrival';
import type { BossVictory } from '../../match/bossVictory';
import { BossStoryScreen } from '../BossStoryScreen';
import type { RoomPlayer } from '../../../shared/protocol';
import { events } from '../../core/events';
import type { StageTheme } from '../../data/types';
import type { Game } from '../../Game';
import { drawRewards, levelRecap } from '../../ui/levelRecap';
import type { Payout } from '../../progress/types';
import { el } from '../../ui/dom';
import { fighterIntro } from '../../ui/marketIntro';
import { calmMotion, menuButton, menuRoot } from '../../ui/menuKit';
import { MenuStage } from '../../ui/menuStage';
import type { Screen } from '../Screen';

/** What the online flow decides a finished co-op fight shows. */
export interface CoopResultsContent {
  /** LEVEL BEATEN!, TRY AGAIN! or FIGHT STOPPED. */
  title: string;
  won: boolean;
  levelName: string;
  victory?: BossVictory;
  /** The level's painted stage, behind everything. */
  theme: StageTheme;
  /** Everyone in the room, each in the look they chose. */
  players: readonly RoomPlayer[];
  /** Which of them is this player, drawn first in their name tag. */
  localPlayerId: string;
  payouts: readonly Payout[];
  /** What the fight means for the map, in a child's words. */
  note: string;
  onRoom: () => void;
  onExit: () => void;
}

/** Each fighter's plinth against the full plinth: smaller, so the team stands taller. */
const PLINTH = 0.6;
const RELOAD_KEY = 'bigfight_coop_results';

// A slow title and hub can consume the room's reconnect window. Only a
// refresh of this tab on the same build should return directly to Online.
// The server still owns the result and the normal lobby token owns the slot.
export function takeCoopResultsReload(): boolean {
  try {
    const build = sessionStorage.getItem(RELOAD_KEY);
    sessionStorage.removeItem(RELOAD_KEY);
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return navigation?.type === 'reload' && build === __BUILD_ID__;
  } catch {
    return false;
  }
}

/** The whole team celebrates beside the local player’s share of the rewards. */
export class CoopResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private roomButton: HTMLButtonElement | null = null;
  private stage: MenuStage | null = null;
  private stageHost: HTMLElement | null = null;
  private names: { node: HTMLElement; x: number }[] = [];
  private framed = '';
  private calm = false;

  constructor(private readonly content: CoopResultsContent) {}

  enter(game: Game): void {
    try { sessionStorage.setItem(RELOAD_KEY, __BUILD_ID__); } catch { /* Storage can be disabled. */ }
    game.input.setGameplayControlsActive(false);
    const { victory, payouts } = this.content;
    if (victory) {
      game.screens.push(new BossStoryScreen(victory, () => {
        game.screens.pop();
        game.screens.push(new BossClearScreen(bossArrival(victory.bossId, payouts), () => {
          game.screens.pop();
          this.showResults(game);
        }));
      }));
    } else this.showResults(game);
  }

  private showResults(game: Game): void {
    const { content } = this;
    this.calm = calmMotion(game);
    const root = menuRoot(game, `bf-results-screen bf-show-screen bf-show-headline bf-coop-results ${content.won ? 'bf-results-won' : 'bf-results-lost'}`, content.theme);
    this.root = root;

    const head = el('header', 'bf-show-head bf-show-big bf-coop-head', root);
    head.dataset.beat = 'head';
    el('h1', 'bf-results-title', head).textContent = content.title;
    el('p', 'bf-results-sub', head).textContent = content.levelName;

    const box = el('div', 'bf-coop-box', root);
    el('div', 'bf-show-burst', box);
    const stageHost = el('div', 'bf-results-stage bf-coop-stage', box);
    stageHost.setAttribute('aria-hidden', 'true');
    this.stageHost = stageHost;
    const fighters = content.players.filter((player) => player.characterId);
    // Leave a small gap between the team's plinths.
    const gap = 2.15 * PLINTH + 0.1;
    this.stage = new MenuStage(stageHost, { calm: this.calm, span: Math.max(2.2, fighters.length * gap), fitStand: true, drawsPast: true, weaponsInside: true });
    const names = el('ol', 'bf-coop-names', box);
    fighters.forEach((player, index) => {
      const x = (index - (fighters.length - 1) / 2) * gap;
      this.stage!.fighter(player.characterId!, {
        x,
        turn: fighters.length > 1 ? (x < 0 ? -0.25 : x > 0 ? 0.25 : 0) : -0.2,
        pose: content.won ? 'win' : 'goodSport',
        danceId: player.danceId ?? 'bounce',
        skin: player.skin,
        ring: true,
        plinth: PLINTH,
        phase: index * 0.37,
        delay: this.calm ? 0 : index * 0.12,
      });
      const you = player.playerId === content.localPlayerId;
      const tag = el('li', `bf-coop-name${you ? ' bf-coop-name-you' : ''}`, names);
      tag.textContent = you ? `${player.nickname} (YOU)` : player.nickname;
      this.names.push({ node: tag, x });
    });
    const side = el('section', 'bf-coop-recap', root);
    const local = fighters.find(p => p.playerId === content.localPlayerId);
    el('p', 'bf-coop-message', side).textContent = content.note;
    const recap = levelRecap(content.payouts);
    drawRewards(side, recap, local?.characterId ?? 'volt', fighterIntro(game, root, this.stage, true));
    const foot = el('div', 'bf-coop-foot', root);
    const actions = el('div', 'bf-results-actions', foot);
    this.roomButton = menuButton('BACK TO SAME ROOM', () => {
      events.emit('ui', { kind: 'confirm' });
      content.onRoom();
    }, { tone: 'go', size: 'xl', iconName: 'again', parent: actions, className: 'bf-coop-room' });
    this.roomButton.dataset.menuFirst = '';
    const exit = menuButton('EXIT ONLINE', () => {
      events.emit('ui', { kind: 'back' });
      content.onExit();
    }, { tone: 'plain', size: 'lg', parent: actions });
    exit.dataset.back = '';

    if (content.won) this.stage.play('cheer');
    events.emit('music', { mood: content.won ? 'victory' : 'defeat' });
    if (recap.prizes.length || recap.gold) events.emit('ui', { kind: recap.prizes.length ? 'unlock' : 'reward' });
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
  }

  render(): void {
    this.stage?.render();
    this.placeNames();
  }

  /** Stands each name on the front of its fighter's plinth, once per size of the stage. */
  private placeNames(): void {
    const host = this.stageHost;
    const stage = this.stage;
    if (!host || !stage) return;
    const size = `${host.clientWidth}x${host.clientHeight}`;
    if (size === this.framed) return;
    const spots = this.names.map(({ x }) => stage.project(x, -0.18, 1.08 * PLINTH));
    if (spots.some((spot) => !spot)) return;
    this.framed = size;
    this.names.forEach(({ node }, index) => {
      const spot = spots[index]!;
      node.style.setProperty('--x', `${host.offsetLeft + spot.x}px`);
      node.style.setProperty('--y', `${host.offsetTop + spot.y}px`);
    });
  }

  exit(): void {
    try { sessionStorage.removeItem(RELOAD_KEY); } catch { /* Storage can be disabled. */ }
    this.stage?.dispose();
    this.stage = null;
    this.stageHost = null;
    this.names = [];
    this.root?.remove();
    this.root = null;
    this.roomButton = null;
  }
}
