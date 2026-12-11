import { events } from '../../core/events';
import type { Game } from '../../Game';
import type { VersusEndResult } from '../GameplayScreen';
import type { MatchLaunch } from '../../../shared/protocol';
import { stageById } from '../../data/stages';
import { el } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { calmMotion, formatCount, menuButton, menuRoot } from '../../ui/menuKit';
import { MenuStage } from '../../ui/menuStage';
import { countUp, stagger } from '../../ui/motion';
import type { Screen } from '../Screen';

export interface OnlineResultsScreenCallbacks {
  onBackToRoom: () => void;
  onExitOnline: () => void;
}

/** Finishing places as words a child reads at a glance. */
const PLACE_WORDS = ['1ST', '2ND', '3RD', '4TH'] as const;

/** Each place stands a little smaller than the one before it; the winner is the biggest. */
const PLACE_SCALE = [1.3, 1, 0.9, 0.82] as const;

/**
 * Network results keep the room alive so the same group can rematch. The
 * fight's ending is a show on the stage it was fought on: every fighter on
 * a plinth in finishing order from the left, wearing their colours and
 * holding their weapon, the winner first and largest doing their victory
 * dance. Under each, their place, their name and chips for what they did
 * (knock-outs and gold), counting up. Your own gold comes last, large.
 * Nothing here is a table.
 */
export class OnlineResultsScreen implements Screen {
  private root: HTMLElement | null = null;
  private roomButton: HTMLButtonElement | null = null;
  private stage: MenuStage | null = null;
  private stageHost: HTMLElement | null = null;
  private plates: { node: HTMLElement; x: number; width: number }[] = [];
  private framed = '';
  private readonly timers: number[] = [];

  constructor(
    private readonly launch: MatchLaunch,
    private readonly result: VersusEndResult,
    private readonly localSlot: number,
    private readonly callbacks: OnlineResultsScreenCallbacks,
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const calm = calmMotion(game);
    const root = menuRoot(game, 'bf-online-results', safeTheme(this.launch.settings?.stageId));
    this.root = root;
    const localPlace = this.result.placements.indexOf(this.localSlot);
    const won = localPlace === 0;

    const banner = el('div', 'bf-vs-banner', root);
    const title = el('h1', `bf-vs-title${won ? ' bf-vs-title-win' : ''}`, banner);
    title.textContent = won ? 'YOU WIN!' : 'FIGHT RESULTS';
    if (!won && localPlace > 0) el('p', 'bf-vs-sub', banner).textContent = `You came ${PLACE_WORDS[localPlace] ?? `#${localPlace + 1}`}. Great fighting!`;

    const show = el('div', 'bf-vs-show', root);
    const host = el('div', 'bf-vs-stage', show);
    host.setAttribute('aria-hidden', 'true');
    this.stageHost = host;
    const placed = this.result.placements
      .map((slot, place) => ({ slot, place, player: this.launch.players.find((candidate) => candidate.slot === slot) }))
      .filter((entry): entry is { slot: number; place: number; player: MatchLaunch['players'][number] } => Boolean(entry.player));
    // Plinths side by side, each as wide as its fighter, the whole line centred.
    const widths = placed.map(({ place }) => 2.25 * (PLACE_SCALE[place] ?? 0.8));
    const span = widths.reduce((sum, width) => sum + width, 0);
    let left = -span / 2;
    const xs = widths.map((width) => {
      const x = left + width / 2;
      left += width;
      return x;
    });
    this.stage = new MenuStage(host, { calm, span: Math.max(2.2, span * 0.96) });
    const list = el('ol', 'bf-vs-plates', show);
    list.setAttribute('aria-label', 'How everyone finished');
    placed.forEach(({ slot, place, player }, index) => {
      const x = xs[index]!;
      if (player.characterId) {
        this.stage!.fighter(player.characterId, {
          x,
          scale: PLACE_SCALE[place] ?? 0.8,
          pose: place === 0 ? 'win' : 'idle',
          weaponId: player.weaponId,
          skin: player.skin,
          turn: place === 0 ? -0.3 : x < 0 ? 0.35 : -0.35,
          phase: index * 1.3,
          delay: calm ? 0 : 0.15 + index * 0.18,
        });
      }
      const plate = el('li', `bf-vs-plate bf-vs-place-${place + 1}${slot === this.localSlot ? ' bf-vs-you' : ''}`, list);
      plate.style.setProperty('--size', String(PLACE_SCALE[place] ?? 0.8));
      el('span', 'bf-vs-place', plate).textContent = PLACE_WORDS[place] ?? `#${place + 1}`;
      el('span', 'bf-vs-name', plate).textContent = slot === this.localSlot ? `${player.nickname} (YOU)` : player.nickname;
      const chips = el('span', 'bf-vs-chips', plate);
      const kos = this.result.kosBySlot[slot] ?? 0;
      const gold = this.result.goldBySlot[slot] ?? 0;
      this.chip(chips, 'bolt', kos, kos === 1 ? 'KO' : 'KOS', calm, index);
      this.chip(chips, 'gold', gold, 'GOLD', calm, index);
      this.plates.push({ node: plate, x, width: widths[index]! });
    });
    stagger(this.plates.map(({ node }) => node));

    const localGold = this.result.goldBySlot[this.localSlot] ?? 0;
    const reward = el('p', 'bf-vs-earned', root);
    reward.setAttribute('aria-label', `You earned ${localGold} gold`);
    el('span', 'bf-vs-earned-words', reward).textContent = 'YOU EARNED';
    icon('gold', 'bf-vs-earned-icon', reward);
    const amount = el('span', 'bf-vs-earned-value', reward);
    amount.textContent = calm ? formatCount(localGold) : '0';
    if (!calm) this.later(400 + placed.length * 180, () => countUp(amount, localGold, { format: formatCount }));

    const actions = el('div', 'bf-vs-actions', root);
    this.roomButton = menuButton('BACK TO SAME ROOM', () => this.callbacks.onBackToRoom(), { tone: 'go', size: 'xl', parent: actions });
    menuButton('EXIT ONLINE', () => this.callbacks.onExitOnline(), { tone: 'plain', size: 'lg', parent: actions });
    events.emit('music', { mood: 'results' });
    if (localGold > 0) events.emit('ui', { kind: 'reward' });
  }

  /** A chip under a fighter: an icon, a number that counts up as their plinth lands, and its word. */
  private chip(parent: HTMLElement, iconName: string, value: number, words: string, calm: boolean, index: number): void {
    const chip = el('span', 'bf-vs-chip', parent);
    chip.setAttribute('aria-label', `${value} ${words.toLowerCase()}`);
    icon(iconName, 'bf-vs-chip-icon', chip);
    const number = el('span', 'bf-vs-chip-value', chip);
    number.setAttribute('aria-hidden', 'true');
    number.textContent = calm ? formatCount(value) : '0';
    el('span', 'bf-vs-chip-words', chip).textContent = words;
    if (!calm) this.later(350 + index * 180, () => countUp(number, value, { ms: 500, format: formatCount }));
  }

  private later(ms: number, run: () => void): void {
    this.timers.push(window.setTimeout(run, ms));
  }

  /** Guests cannot move the room; make the host handoff explicit. */
  waitForHost(): void {
    if (!this.roomButton) return;
    this.roomButton.disabled = true;
    const label = this.roomButton.querySelector('.bf-btn-label');
    if (label) label.textContent = 'WAITING FOR HOST';
    this.roomButton.setAttribute('aria-label', 'Waiting for host');
  }

  exit(): void {
    for (const timer of this.timers.splice(0)) window.clearTimeout(timer);
    this.stage?.dispose();
    this.stage = null;
    this.stageHost = null;
    this.plates = [];
    this.root?.remove();
    this.root = null;
    this.roomButton = null;
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
  }

  render(): void {
    this.stage?.render();
    this.placePlates();
  }

  /** Stands each plate under its fighter's plinth, once per size of the stage. */
  private placePlates(): void {
    const host = this.stageHost;
    const stage = this.stage;
    if (!host || !stage) return;
    const size = `${host.clientWidth}x${host.clientHeight}`;
    if (size === this.framed) return;
    const spots = this.plates.map(({ x, width }) => ({ from: stage.project(x - width / 2)?.x, to: stage.project(x + width / 2)?.x }));
    if (spots.some(({ from, to }) => from === undefined || to === undefined)) return;
    this.framed = size;
    const offset = host.offsetLeft;
    this.plates.forEach(({ node }, index) => {
      const { from, to } = spots[index]!;
      node.style.setProperty('--x', `${offset + (from! + to!) / 2}px`);
      node.style.setProperty('--w', `${Math.max(0, to! - from! - 6)}px`);
    });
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
