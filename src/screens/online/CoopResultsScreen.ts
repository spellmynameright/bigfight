import type { CoopResultSummary, RoomPlayer } from '../../../shared/protocol';
import { events } from '../../core/events';
import type { StageTheme } from '../../data/types';
import type { Game } from '../../Game';
import { BeatShow, type ShowBeat } from '../../ui/beatShow';
import { el } from '../../ui/dom';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from '../../ui/icons';
import { calmMotion, formatCount, menuButton, menuRoot } from '../../ui/menuKit';
import { MenuStage } from '../../ui/menuStage';
import { HELD_PRESS } from '../../input/menuKeys';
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

/** The team's moment holds this long before the prize comes to them. */
const INTRO_SECONDS = 1.0;
/** Each fighter's plinth against the full plinth: smaller, so the team stands taller. */
const PLINTH = 0.6;

/**
 * The end of an online co-op level. The whole team stands large in the
 * middle of the level's painted stage, side by side on their plinths with
 * their names on the front, in their own looks and with their own weapons:
 * the fight's victory move after a win, a good-sport bow otherwise. Then
 * the prize comes to them one beat at a time (the loot counting up, then
 * what the fight means for the map), each landing large in front of the
 * team and shrinking into a chip in the row along the bottom. BACK TO SAME
 * ROOM is there from the start; guests wait for the host to move the room.
 * A press anywhere else finishes the beat on show; a second lands the rest.
 */
export class CoopResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private roomButton: HTMLButtonElement | null = null;
  private stage: MenuStage | null = null;
  private stageHost: HTMLElement | null = null;
  private show: BeatShow | null = null;
  private names: { node: HTMLElement; x: number }[] = [];
  private framed = '';
  private calm = false;

  constructor(private readonly content: CoopResultsContent) {}

  enter(game: Game): void {
    const { content } = this;
    game.input.setGameplayControlsActive(false);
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
    // Side by side, each plinth just clear of the next; the camera fits them all, with every weapon
    // held out through the victory, and moves over before it makes the team smaller.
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
        weaponId: player.weaponId,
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
    const spot = el('div', 'bf-show-spot bf-coop-spot', box);

    const foot = el('div', 'bf-coop-foot', root);
    const chips = el('ol', 'bf-show-chips', foot);
    const actions = el('div', 'bf-results-actions', foot);
    this.roomButton = menuButton('BACK TO SAME ROOM', () => {
      events.emit('ui', { kind: 'confirm' });
      content.onRoom();
    }, { tone: 'go', size: 'xl', iconName: 'again', parent: actions, className: 'bf-coop-room' });
    const exit = menuButton('EXIT ONLINE', () => {
      events.emit('ui', { kind: 'back' });
      content.onExit();
    }, { tone: 'plain', size: 'lg', parent: actions });
    exit.dataset.back = '';

    // While the show plays, confirm and back (keys and pad) move it on; they never press a button.
    root.dataset.holdKeys = '';
    this.show = new BeatShow(spot, chips, [this.lootBeat(), this.noteBeat()], {
      calm: this.calm,
      intro: INTRO_SECONDS,
      onFirst: () => this.headline(false),
      onFinish: () => {
        delete root.dataset.holdKeys;
        this.headline(true);
      },
    });
    root.addEventListener('pointerdown', this.onPress);
    root.addEventListener(HELD_PRESS, this.onHeld);
    window.addEventListener('resize', this.onWindowSize);
    events.emit('music', { mood: content.won ? 'victory' : 'defeat' });
  }

  /** The title stays in place and only scales, so the team never jumps. */
  private headline(big: boolean): void {
    const root = this.root;
    if (!root) return;
    root.classList.toggle('bf-show-headline', big);
    root.classList.toggle('bf-show-playing', !big);
    root.querySelector('.bf-coop-head')?.classList.toggle('bf-show-big', big);
    if (big && this.content.won) this.stage?.play('cheer');
  }

  /** What the team won (or keeps), counting up. Nothing earned says so. */
  private lootBeat(): ShowBeat {
    const { content } = this;
    const parts = MATERIAL_IDS.filter((id) => (content.parts[id] ?? 0) > 0);
    const words = [`${formatCount(content.gold)} gold`, ...parts.map((id) => `${content.parts[id]} ${MATERIAL_NAMES[id]}`)];
    const any = content.gold > 0 || parts.length > 0;
    return {
      kind: 'loot',
      seconds: 1.6,
      label: any ? `${content.won ? 'You got' : 'You keep'} ${words.join(', ')}` : 'No loot this time',
      big: (card) => {
        const box = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', box).textContent = content.won ? 'YOU GOT' : 'YOU KEEP IT ALL!';
        if (!any) {
          el('p', 'bf-show-text', box).textContent = 'No loot this time.';
          return () => undefined;
        }
        const counts: { value: HTMLElement; total: number }[] = [];
        const number = el('p', 'bf-show-num', box);
        number.setAttribute('aria-label', `Gold: ${formatCount(content.gold)}`);
        icon('gold', 'bf-show-num-icon', number);
        counts.push({ value: el('span', 'bf-show-num-value', number), total: content.gold });
        if (parts.length > 0) {
          const row = el('div', 'bf-show-parts', box);
          for (const id of parts) {
            const chip = el('span', 'bf-beat-count', row);
            chip.setAttribute('aria-label', `${MATERIAL_NAMES[id]}: ${content.parts[id]}`);
            icon(id, 'bf-beat-count-icon', chip);
            counts.push({ value: el('span', 'bf-beat-count-value', chip), total: content.parts[id] ?? 0 });
          }
        }
        return (t) => {
          const eased = 1 - (1 - t) ** 3;
          for (const count of counts) count.value.textContent = `+${formatCount(Math.round(count.total * eased))}`;
        };
      },
      land: () => {
        if (any) events.emit('ui', { kind: 'reward' });
      },
      chip: (chip) => {
        if (!any) {
          icon('heart', 'bf-show-chip-icon', chip);
          return;
        }
        if (content.gold > 0) pair(chip, 'gold', `+${formatCount(content.gold)}`);
        for (const id of parts) pair(chip, id, `+${content.parts[id]}`);
      },
    };
  }

  /** What the fight means for the map. */
  private noteBeat(): ShowBeat {
    const { content } = this;
    const iconName = content.won ? 'map' : 'heart';
    return {
      kind: 'note',
      seconds: 1.6,
      label: content.note,
      big: (card) => {
        icon(iconName, 'bf-show-pic-icon', el('div', 'bf-show-pic', card));
        el('p', 'bf-show-text bf-coop-note-text', el('div', 'bf-show-words', card)).textContent = content.note;
        return () => undefined;
      },
      chip: (chip) => icon(iconName, 'bf-show-chip-icon', chip),
    };
  }

  private readonly onPress = (event: PointerEvent): void => {
    if (!this.show || this.show.done) return;
    if ((event.target as Element | null)?.closest('button')) return;
    this.show.press();
  };

  /** Confirm or back from the keys or a pad while the show plays: the show moves on, as a tap does. */
  private readonly onHeld = (): void => {
    if (!this.show || this.show.done) return;
    this.show.press();
  };

  private readonly onWindowSize = (): void => {
    this.show?.fit();
  };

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
    this.show?.update(dt);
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
    this.root?.removeEventListener('pointerdown', this.onPress);
    this.root?.removeEventListener(HELD_PRESS, this.onHeld);
    window.removeEventListener('resize', this.onWindowSize);
    this.show?.dispose();
    this.show = null;
    this.stage?.dispose();
    this.stage = null;
    this.stageHost = null;
    this.names = [];
    this.root?.remove();
    this.root = null;
    this.roomButton = null;
  }
}

function pair(chip: HTMLElement, iconName: string, text: string): void {
  const node = el('span', 'bf-show-chip-pair', chip);
  icon(iconName, 'bf-show-chip-icon', node);
  el('span', 'bf-show-chip-value', node).textContent = text;
}
