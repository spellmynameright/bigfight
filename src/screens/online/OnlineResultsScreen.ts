import { events } from '../../core/events';
import type { Game } from '../../Game';
import type { VersusEndResult } from '../GameplayScreen';
import type { MatchLaunch } from '../../../shared/protocol';
import { stageById } from '../../data/stages';
import { BeatShow, type ShowBeat } from '../../ui/beatShow';
import { el } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { calmMotion, formatCount, menuButton, menuRoot } from '../../ui/menuKit';
import { MenuStage } from '../../ui/menuStage';
import { stagger } from '../../ui/motion';
import { HELD_PRESS } from '../../input/menuKeys';
import type { Screen } from '../Screen';

export interface OnlineResultsScreenCallbacks {
  winners?: readonly number[];
  onBackToRoom: () => void;
  onExitOnline: () => void;
}

/** Finishing places as words a child reads at a glance. */
const PLACE_WORDS = ['1ST', '2ND', '3RD', '4TH'] as const;

/** Each place stands a little smaller than the one before it; the winner is the biggest. */
const PLACE_SCALE = [1.3, 1, 0.9, 0.82] as const;

/** The finish holds this long before your own gold comes to you. */
const INTRO_SECONDS = 1.1;
/** Each plinth against the full plinth, so the fighters stand taller. */
const PLINTH = 0.8;
/** The least room between two plates in the row, in px. */
const PLATE_GAP = 6;

/**
 * Network results keep the room alive so the same group can rematch. The
 * fight's ending is a show on the stage it was fought on: every fighter on
 * a plinth in finishing order from the left, wearing their colours.
 * Each winner performs the dance picked before the fight.
 * Under each plinth, their place, their name and what they
 * did (knock-outs and gold), in one row of their own. Then your own gold
 * comes to your own fighter as one beat, large, and shrinks into its chip
 * beside the buttons. Nothing here is a
 * table. The buttons are there from the start.
 */
export class OnlineResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private roomButton: HTMLButtonElement | null = null;
  private stage: MenuStage | null = null;
  private stageHost: HTMLElement | null = null;
  private show: BeatShow | null = null;
  private plates: { node: HTMLElement; x: number; width: number }[] = [];
  private plateRow: HTMLElement | null = null;
  private spot: HTMLElement | null = null;
  private localX = 0;
  private framed = '';

  constructor(
    private readonly launch: MatchLaunch,
    private readonly result: VersusEndResult,
    private readonly localSlot: number,
    private readonly callbacks: OnlineResultsScreenCallbacks,
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const calm = calmMotion(game);
    const localPlace = this.result.placements.indexOf(this.localSlot);
    const winners = this.callbacks.winners ?? this.result.placements.slice(0, 1);
    const won = winners.includes(this.localSlot);
    const root = menuRoot(game, `bf-online-results bf-show-screen bf-show-headline ${won ? 'bf-results-won' : 'bf-results-lost'}`, safeTheme(this.launch.settings?.stageId));
    this.root = root;

    const head = el('header', 'bf-show-head bf-show-big bf-coop-head bf-vs-banner', root);
    head.dataset.beat = 'head';
    const title = el('h1', `bf-vs-title bf-results-title${won ? ' bf-vs-title-win' : ''}`, head);
    title.textContent = won ? 'YOU WIN!' : 'FIGHT RESULTS';
    if (!won && localPlace > 0) el('p', 'bf-vs-sub bf-results-sub', head).textContent = `You came ${PLACE_WORDS[localPlace] ?? `#${localPlace + 1}`}. Great fighting!`;

    const show = el('div', 'bf-vs-show', root);
    const box = el('div', 'bf-vs-box', show);
    el('div', 'bf-show-burst', box);
    const host = el('div', 'bf-vs-stage', box);
    host.setAttribute('aria-hidden', 'true');
    this.stageHost = host;
    const placed = this.result.placements
      .map((slot, place) => ({ slot, place, player: this.launch.players.find((candidate) => candidate.slot === slot) }))
      .filter((entry): entry is { slot: number; place: number; player: MatchLaunch['players'][number] } => Boolean(entry.player));
    // Plinths side by side, each as wide as its fighter, the whole line centred.
    const widths = placed.map(({ place }) => (2.2 * PLINTH + 0.3) * (PLACE_SCALE[place] ?? 0.8));
    const span = widths.reduce((sum, width) => sum + width, 0);
    let left = -span / 2;
    const xs = widths.map((width) => {
      const x = left + width / 2;
      left += width;
      return x;
    });
    this.stage = new MenuStage(host, { calm, span: Math.max(2.2, span * 0.96), fitStand: true, drawsPast: true });
    const list = el('ol', 'bf-vs-plates', show);
    this.plateRow = list;
    list.setAttribute('aria-label', 'How everyone finished');
    placed.forEach(({ slot, place, player }, index) => {
      const x = xs[index]!;
      if (player.characterId) {
        this.stage!.fighter(player.characterId, {
          x,
          scale: PLACE_SCALE[place] ?? 0.8,
          pose: winners.includes(slot) ? 'win' : 'idle',
          danceId: player.danceId ?? 'bounce',
          weaponId: player.weaponId,
          skin: player.skin,
          plinth: PLINTH,
          turn: place === 0 ? -0.3 : x < 0 ? 0.35 : -0.35,
          phase: index * 1.3,
          // The winner is there in the first frame; the others follow one by one.
          delay: calm ? 0 : index * 0.18,
        });
      }
      const plate = el('li', `bf-vs-plate bf-vs-place-${place + 1}${slot === this.localSlot ? ' bf-vs-you' : ''}`, list);
      const who = el('span', 'bf-vs-who', plate);
      el('span', 'bf-vs-place', who).textContent = PLACE_WORDS[place] ?? `#${place + 1}`;
      el('span', 'bf-vs-name', who).textContent = slot === this.localSlot ? `${player.nickname} (YOU)` : player.nickname;
      const chips = el('span', 'bf-vs-chips', plate);
      const kos = this.result.kosBySlot[slot] ?? 0;
      const gold = this.result.goldBySlot[slot] ?? 0;
      this.chip(chips, 'bolt', kos, kos === 1 ? 'KO' : 'KOS');
      this.chip(chips, 'gold', gold, 'GOLD');
      this.plates.push({ node: plate, x, width: widths[index]! });
    });
    stagger(this.plates.map(({ node }) => node));
    const spot = el('div', 'bf-show-spot bf-vs-spot', box);
    this.spot = spot;
    this.localX = xs[placed.findIndex(({ slot }) => slot === this.localSlot)] ?? 0;

    const foot = el('div', 'bf-coop-foot', root);
    const row = el('ol', 'bf-show-chips', foot);
    const actions = el('div', 'bf-vs-actions', foot);
    this.roomButton = menuButton('BACK TO SAME ROOM', () => this.callbacks.onBackToRoom(), { tone: 'go', size: 'xl', parent: actions });
    menuButton('EXIT ONLINE', () => this.callbacks.onExitOnline(), { tone: 'plain', size: 'lg', parent: actions });

    // While the show plays, confirm and back (keys and pad) move it on; they never press a button.
    root.dataset.holdKeys = '';
    this.show = new BeatShow(spot, row, [this.earnedBeat()], {
      calm,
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
    events.emit('music', { mood: won ? 'victory' : 'defeat' });
  }

  /** Your own gold from the fight: the same number as on your plate. */
  private earnedBeat(): ShowBeat {
    const gold = this.result.goldBySlot[this.localSlot] ?? 0;
    return {
      kind: 'loot',
      seconds: 1.6,
      label: `You earned ${gold} gold`,
      big: (card) => {
        const words = el('div', 'bf-show-words', card);
        el('h2', 'bf-show-title', words).textContent = 'YOU EARNED';
        const number = el('p', 'bf-show-num bf-vs-earned', words);
        number.setAttribute('aria-label', `${formatCount(gold)} gold`);
        icon('gold', 'bf-show-num-icon', number);
        const value = el('span', 'bf-show-num-value', number);
        return (t) => {
          value.textContent = `+${formatCount(Math.round(gold * (1 - (1 - t) ** 3)))}`;
        };
      },
      land: () => {
        if (gold > 0) events.emit('ui', { kind: 'reward' });
      },
      chip: (chip) => {
        const pair = el('span', 'bf-show-chip-pair', chip);
        icon('gold', 'bf-show-chip-icon', pair);
        el('span', 'bf-show-chip-value', pair).textContent = `+${formatCount(gold)}`;
      },
    };
  }

  private headline(big: boolean): void {
    const root = this.root;
    if (!root) return;
    root.classList.toggle('bf-show-headline', big);
    root.classList.toggle('bf-show-playing', !big);
    root.querySelector('.bf-vs-banner')?.classList.toggle('bf-show-big', big);
  }

  /** A chip under a fighter: an icon, a number and its word. */
  private chip(parent: HTMLElement, iconName: string, value: number, words: string): void {
    const chip = el('span', 'bf-vs-chip', parent);
    chip.setAttribute('aria-label', `${value} ${words.toLowerCase()}`);
    icon(iconName, 'bf-vs-chip-icon', chip);
    const number = el('span', 'bf-vs-chip-value', chip);
    number.setAttribute('aria-hidden', 'true');
    number.textContent = formatCount(value);
    el('span', 'bf-vs-chip-words', chip).textContent = words;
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

  /** Guests cannot move the room; make the host handoff explicit. */
  waitForHost(): void {
    if (!this.roomButton) return;
    this.roomButton.disabled = true;
    const label = this.roomButton.querySelector('.bf-btn-label');
    if (label) label.textContent = 'WAITING FOR HOST';
    this.roomButton.setAttribute('aria-label', 'Waiting for host');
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
    this.spot = null;
    this.plates = [];
    this.plateRow = null;
    this.root?.remove();
    this.root = null;
    this.roomButton = null;
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
    this.show?.update(dt);
  }

  render(): void {
    this.placePlates();
    this.stage?.render();
  }

  /**
   * Stands each plate in the row under its fighter's plinth, as wide as the
   * plinth but never narrower than its own words, pushed apart so no two
   * touch, and brings your own gold to your own fighter, once per size of
   * the stage. When the row cannot hold every plate side by side (four
   * players on a small phone), each plate takes an equal share of the row
   * and its chips go onto a second line.
   */
  private placePlates(): void {
    const host = this.stageHost;
    const stage = this.stage;
    const row = this.plateRow;
    if (!host || !stage || !row) return;
    const size = `${host.clientWidth}x${host.clientHeight}`;
    if (size === this.framed) return;
    const spots = this.plates.map(({ x, width }) => ({ from: stage.project(x - width / 2)?.x, to: stage.project(x + width / 2)?.x }));
    const you = stage.project(this.localX)?.x;
    if (you === undefined || spots.some(({ from, to }) => from === undefined || to === undefined)) return;
    this.framed = size;
    const room = row.clientWidth;
    const nodes = this.plates.map(({ node }) => node);
    row.classList.remove('bf-vs-plates-stack');
    row.style.removeProperty('height');
    const words = nodes.map((node) => {
      node.style.setProperty('--min', '0px');
      node.style.width = 'max-content';
      const width = node.offsetWidth;
      node.style.removeProperty('width');
      return width;
    });
    const centres = spots.map(({ from, to }) => (from! + to!) / 2);
    nodes.forEach((node, index) => {
      const { from, to } = spots[index]!;
      node.style.setProperty('--w', `${Math.max(0, to! - from! - PLATE_GAP)}px`);
      node.style.setProperty('--min', `${words[index]!}px`);
    });
    const widths = nodes.map((node) => node.offsetWidth);
    const need = widths.reduce((sum, width) => sum + width, 0) + PLATE_GAP * (nodes.length - 1);
    if (need > room) {
      // Too many plates for the row: equal shares, chips on a second line.
      row.classList.add('bf-vs-plates-stack');
      const share = (room - PLATE_GAP * (nodes.length - 1)) / nodes.length;
      nodes.forEach((node, index) => {
        node.style.setProperty('--w', `${share}px`);
        node.style.setProperty('--min', '0px');
        node.style.setProperty('--x', `${share / 2 + index * (share + PLATE_GAP)}px`);
      });
      row.style.height = `${Math.max(...nodes.map((node) => node.offsetHeight))}px`;
    } else {
      // Left to right, each plate steps clear of the one before, then the row slides back inside.
      const order = centres.map((centre, index) => ({ centre, index })).sort((a, b) => a.centre - b.centre);
      for (let k = 1; k < order.length; k += 1) {
        const before = order[k - 1]!;
        const here = order[k]!;
        here.centre = Math.max(here.centre, before.centre + widths[before.index]! / 2 + PLATE_GAP + widths[here.index]! / 2);
      }
      const first = order[0]!;
      const last = order[order.length - 1]!;
      const over = last.centre + widths[last.index]! / 2 - room;
      const shift = over > 0 ? -over : 0;
      const under = first.centre + shift - widths[first.index]! / 2;
      const nudge = shift + (under < 0 ? -under : 0);
      for (const { centre, index } of order) nodes[index]!.style.setProperty('--x', `${centre + nudge}px`);
    }
    this.spot?.style.setProperty('--x', `${you}px`);
  }
}

/** A stage id the client does not know still gets a painted backdrop. */
function safeTheme(stageId: string | undefined): ReturnType<typeof stageById>['theme'] {
  if (!stageId) return 'rooftop';
  try {
    return stageById(stageId).theme;
  } catch {
    return 'rooftop';
  }
}
