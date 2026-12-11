import { events } from '../core/events';
import { el } from './dom';
import { icon } from './icons';
import { MOTION, countUp } from './motion';
import './prize.css';

/**
 * A prize is a moment. Every prize a page hands out plays through here, so
 * a chest, a new look, a level and a new best all land the same way:
 *
 *   1. The prize is already in the save before this is called. Nothing in
 *      here pays anything, so leaving, reloading or pressing twice in the
 *      middle can never lose a prize or pay one twice.
 *   2. The spot the prize comes from gets ready (a chest shakes, a bar
 *      fills, a dark look glows), then opens: the page's after state shows
 *      (`open`), the reward sound plays, numbers count up and a ribbon with
 *      the prize's name and facts unrolls beside the spot.
 *   3. A short read, then it all settles into the page. Under three seconds
 *      for one prize; each extra prize at once adds one step.
 *
 * Any press (click, tap, key, controller button) ends the show at once with
 * everything in its final place. With calm motion (reduced motion) nothing
 * moves: the page's after state and a still card with the same facts show
 * at once and go after the same read. Only the spot and a small area round
 * it ever light up; the screen as a whole never flashes.
 */

/** How the prize arrives. */
export type PrizeLook = 'chest' | 'star' | 'level' | 'look' | 'best';

export interface Prize {
  look: PrizeLook;
  /** The thing on the page the prize comes out of. */
  spot: HTMLElement;
  /** The big words on the ribbon. Empty: no ribbon, only the spot. */
  title: string;
  /** What you got, one short line each. The calm card shows the same lines. */
  facts?: readonly string[];
  /** Called once when the prize opens (at once when calm or skipped): the page shows its after state. */
  open?: () => void;
  /** A number counting up as the prize lands, such as the gold counter. */
  count?: { node: HTMLElement; from: number; to: number; format?: (value: number) => string };
  /** Coins fly from the spot into this, the counter the gold goes to. */
  coinsTo?: HTMLElement;
  /** A bar filling up to `to` percent while the prize gets ready, then starting again from `after`. */
  fill?: { node: HTMLElement; to: number; after: number };
  /** Words that flip to new words as the prize opens, like a level badge. */
  flips?: readonly { node: HTMLElement; to: string }[];
  /**
   * Things the page put in for its after state (in `open`) that arrive in
   * turn after the spot opens, each flipping in. Their place is kept while
   * they wait, so nothing round them moves.
   */
  arrive?: () => readonly HTMLElement[];
}

export interface PrizeShow {
  /** Settles when the show has ended, skipped or not. */
  readonly done: Promise<void>;
  /** Ends the show now, every prize in its final place. */
  skip(): void;
}

const SOUNDS = {
  chest: 'prize',
  star: 'unlock',
  level: 'levelUp',
  look: 'unlock',
  best: 'reward',
} as const;

/** Coins that fly from a chest to the counter. */
const COINS = 6;

/** Ms between two things starting to arrive: never on the same frame, at least 3 frames apart (a timer can run a frame late). */
const APART = 90;

/** Ms the spot takes to get ready before the prize opens. */
function leadFor(look: PrizeLook): number {
  return look === 'chest' ? MOTION.wobble : MOTION.enter;
}

/**
 * The longest a show of `count` prizes can last, in ms: the first prize's
 * lead, one step for each prize opening, the read, and the ribbon leaving.
 */
export function prizeShowMs(look: PrizeLook, count = 1): number {
  return leadFor(look) + MOTION.enter * count + MOTION.say + MOTION.leave;
}

function calmNow(): boolean {
  return document.documentElement.classList.contains('bf-calm');
}

/** Plays one prize. See `showPrizes`. */
export function showPrize(prize: Prize): PrizeShow {
  return showPrizes([prize]);
}

/**
 * Plays prizes that came together (a level and the look it gave) as one
 * show, each opening a step after the one before. Returns at once; `done`
 * settles when the show is over.
 */
export function showPrizes(prizes: readonly Prize[]): PrizeShow {
  if (prizes.length === 0) return { done: Promise.resolve(), skip: () => {} };
  const calm = calmNow();
  const timers: number[] = [];
  const opened = new Set<Prize>();
  const ribbons: HTMLElement[] = [];
  let ended = false;
  let finish!: () => void;
  const done = new Promise<void>((resolve) => { finish = resolve; });

  // The catcher: one see-through button over everything, the last thing in
  // #ui, so every press (pointer, keys, the controller through the menu
  // keys) lands on it and only ends the show.
  const ui = document.getElementById('ui') ?? document.body;
  const layer = el('div', 'bf-cer-layer', ui);
  const catcher = el('button', 'bf-cer-catch', layer);
  catcher.type = 'button';
  catcher.dataset.back = '';
  catcher.setAttribute('aria-label', 'Skip');
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  catcher.focus({ preventScroll: true });
  catcher.addEventListener('click', () => {
    events.emit('ui', { kind: 'move' });
    skip();
  });
  // One line for the whole show: each thing that arrives takes the next
  // place in it, `APART` after the one before, whichever prize it is from.
  let cued = -Infinity;
  // Pieces and words still waiting their turn: an early end shows them at once.
  const waiting = new Set<HTMLElement>();
  const newWords = new Map<HTMLElement, string>();
  const cue = (run: () => void) => {
    const now = performance.now();
    const when = Math.max(now, cued + APART);
    cued = when;
    if (when <= now) run();
    else timers.push(window.setTimeout(() => { if (!ended) run(); }, when - now));
  };
  const words = el('div', 'bf-cer-said', layer);
  words.setAttribute('role', 'status');
  words.textContent = prizes.map((prize) => [prize.title, ...(prize.facts ?? [])].filter(Boolean).join('. ')).join('. ');

  const at = (ms: number, step: () => void) => {
    timers.push(window.setTimeout(() => {
      if (ended) return;
      if (calmNow() || !prizes[0]!.spot.isConnected) {
        skip();
        return;
      }
      step();
    }, ms));
  };

  /**
   * Shows a prize opened: the page's after state, the sound, its numbers and
   * its ribbon. The spot pops at once; what arrives with it (the flipping
   * words, the bar, the page's new pieces, the burst, the ribbon, the coins)
   * starts one after another, each `APART` after the one before.
   */
  const open = (prize: Prize, still: boolean, sound: boolean) => {
    if (opened.has(prize)) return;
    opened.add(prize);
    prize.open?.();
    const pieces = prize.arrive?.() ?? [];
    if (sound) events.emit('ui', { kind: SOUNDS[prize.look] });
    prize.spot.classList.remove('bf-cer-lead');
    prize.spot.classList.add('bf-cer-open');
    const next = (run: () => void) => {
      if (still) run();
      else cue(run);
    };
    for (const flip of prize.flips ?? []) {
      // The new words go in as they flip; a show ended early puts them in at once.
      if (still) {
        flip.node.textContent = flip.to;
        continue;
      }
      newWords.set(flip.node, flip.to);
      next(() => {
        newWords.delete(flip.node);
        flip.node.textContent = flip.to;
        restart(flip.node, 'bf-cer-flip');
      });
    }
    if (prize.fill) {
      const { node, after } = prize.fill;
      node.style.transition = 'none';
      node.style.width = still ? `${after}%` : '0%';
      // Fills again from empty, a little past where it stops, then settles back.
      // A bar that stops too near full to run past swells as it lands instead.
      if (!still) {
        next(() => {
          node.style.width = `${after}%`;
          const room = after * 1.1 <= 100;
          node.animate([
            { width: '0%' },
            { width: `${room ? after * 1.1 : after}%`, offset: 0.65 },
            { width: `${after}%` },
          ], { duration: MOTION.enter * 2, easing: MOTION.curves.out });
          if (!room) {
            node.parentElement?.animate([
              { transform: 'none' },
              { transform: 'none', offset: 0.45 },
              { transform: 'scale(1.1)', offset: 0.7 },
              { transform: 'none' },
            ], { duration: MOTION.enter * 2, easing: MOTION.curves.out });
          }
        });
      }
    }
    for (const piece of pieces) {
      if (still) continue;
      piece.style.visibility = 'hidden';
      waiting.add(piece);
      next(() => {
        waiting.delete(piece);
        piece.style.visibility = '';
        restart(piece, 'bf-cer-flip');
      });
    }
    if (prize.count) {
      const { node, from, to, format } = prize.count;
      if (still) countUp(node, to, { from: to, ms: 0, format });
      else timers.push(window.setTimeout(() => countUp(node, to, { from, format }), prize.coinsTo ? MOTION.enter : 0));
    }
    if (!still) next(() => burst(layer, prize));
    if (prize.title) next(() => ribbons.push(ribbon(layer, prize, still)));
    if (!still && prize.coinsTo) {
      const to = prize.coinsTo;
      next(() => coins(layer, prize.spot, to));
    }
  };

  const settle = () => {
    for (const prize of prizes) {
      prize.spot.classList.remove('bf-cer-spot', `bf-cer-${prize.look}`, 'bf-cer-lead', 'bf-cer-open');
      if (!prize.fill) continue;
      // A show ended before its bar filled again leaves the bar where it stops.
      if (opened.has(prize)) prize.fill.node.style.width = `${prize.fill.after}%`;
      prize.fill.node.style.transition = '';
    }
  };

  const end = () => {
    if (ended) return;
    ended = true;
    for (const timer of timers) window.clearTimeout(timer);
    for (const piece of waiting) piece.style.visibility = '';
    waiting.clear();
    for (const [node, to] of newWords) node.textContent = to;
    newWords.clear();
    settle();
    layer.remove();
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (lost && before?.isConnected) before.focus({ preventScroll: true });
    finish();
  };

  /** Everything to its final place, then the show ends. */
  function skip(): void {
    if (ended) return;
    prizes.forEach((prize) => open(prize, true, false));
    end();
  }

  for (const prize of prizes) prize.spot.classList.add('bf-cer-spot', `bf-cer-${prize.look}`);
  // A page that goes away mid-show, or calm switched on, ends it at once.
  const watch = () => {
    if (ended) return;
    if (!prizes[0]!.spot.isConnected || (!calm && calmNow())) skip();
    else requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);

  if (calm) {
    // Calm: the after state and still cards at once, the sound once, the same read.
    prizes.forEach((prize, index) => open(prize, true, index === 0));
    timers.push(window.setTimeout(end, MOTION.say + MOTION.enter));
    return { done, skip: end };
  }

  const first = prizes[0]!;
  const lead = leadFor(first.look);
  for (const prize of prizes) {
    prize.spot.classList.add('bf-cer-lead');
    if (prize.fill) {
      prize.fill.node.style.transition = `width ${lead}ms ${MOTION.curves.in}`;
      prize.fill.node.style.width = `${prize.fill.to}%`;
    }
  }
  prizes.forEach((prize, index) => at(lead + index * MOTION.enter, () => cue(() => open(prize, false, true))));
  const read = lead + prizes.length * MOTION.enter + MOTION.say;
  at(read, () => {
    for (const each of ribbons) each.classList.add('bf-cer-going');
    settle();
  });
  at(read + MOTION.leave, end);
  return { done, skip };
}

/** Takes a class off and puts it back, so its animation plays again. */
function restart(node: HTMLElement, className: string): void {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

/** The middle of a box, in the page's px. */
function middle(node: HTMLElement): { x: number; y: number; w: number; h: number } {
  const box = node.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2, w: box.width, h: box.height };
}

/** Rays and sparks out of the spot, only round the spot. */
function burst(layer: HTMLElement, prize: Prize): void {
  const spot = middle(prize.spot);
  const size = Math.min(Math.max(spot.w, spot.h) * 1.7, Math.min(innerWidth, innerHeight) * 0.6);
  const node = el('span', `bf-cer-burst bf-cer-burst-${prize.look}`, layer);
  node.style.left = `${spot.x}px`;
  node.style.top = `${spot.y}px`;
  node.style.width = node.style.height = `${size}px`;
  node.innerHTML = BURST;
  window.setTimeout(() => node.remove(), MOTION.enter * 3);
}

const BURST = `<svg viewBox="-100 -100 200 200" aria-hidden="true">
  <g class="bf-cer-rays">${Array.from({ length: 12 }, (_, i) => `<path d="M0 -26L7 -92L-7 -92Z" transform="rotate(${i * 30})"/>`).join('')}</g>
  <g class="bf-cer-sparks">${Array.from({ length: 8 }, (_, i) => `<path d="M0 -10L3 -3L10 0L3 3L0 10L-3 3L-10 0L-3 -3Z" transform="rotate(${i * 45 + 22}) translate(0 -70)"/>`).join('')}</g>
</svg>`;

/** Gold coins flying in an arc from the spot to the counter. */
function coins(layer: HTMLElement, from: HTMLElement, to: HTMLElement): void {
  const a = middle(from);
  const b = middle(to);
  const size = Math.max(18, Math.min(a.w, a.h) * 0.22);
  for (let index = 0; index < COINS; index += 1) {
    const coin = el('span', 'bf-cer-coin', layer);
    icon('gold', 'bf-cer-coin-icon', coin);
    coin.style.width = coin.style.height = `${size}px`;
    coin.style.left = `${a.x - size / 2}px`;
    coin.style.top = `${a.y - size / 2}px`;
    const spread = (index - (COINS - 1) / 2) * size * 0.9;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const flight = coin.animate([
      { transform: 'translate(0, 0) scale(0.4)', opacity: 0 },
      { transform: `translate(${spread}px, ${-size * 2.5}px) scale(1.1)`, opacity: 1, offset: 0.35 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.7)`, opacity: 1 },
    ], { duration: MOTION.enter * 2, delay: index * MOTION.listStep, easing: MOTION.curves.in, fill: 'both' });
    flight.onfinish = () => coin.remove();
    flight.oncancel = () => coin.remove();
  }
}

/** The prize's name and facts beside the spot: unrolling, or still when calm. */
function ribbon(layer: HTMLElement, prize: Prize, still: boolean): HTMLElement {
  const many = (prize.facts?.length ?? 0) > 3 ? ' bf-cer-many' : '';
  const node = el('div', `bf-cer-ribbon bf-cer-ribbon-${prize.look}${many}${still ? ' bf-cer-still' : ''}`, layer);
  el('b', 'bf-cer-title', node).textContent = prize.title;
  for (const fact of prize.facts ?? []) el('span', 'bf-cer-fact', node).textContent = fact;
  place(node, prize.spot, prize.look === 'best', (prize.flips ?? []).map(({ node: words }) => words));
  return node;
}

/**
 * Stands the ribbon next to its spot where it covers no words, no other
 * badge and none of the prize's own flipping words: under the spot, then over
 * it (tucked a little over its edge, then clear of it), then to its right,
 * then its left (a best's badge sits in a row above the fighter, so its ribbon
 * tries the side first). Where every place covers something, it takes the one
 * covering least.
 */
function place(node: HTMLElement, spot: HTMLElement, beside: boolean, flipping: readonly HTMLElement[]): void {
  const box = spot.getBoundingClientRect();
  const own = node.getBoundingClientRect();
  const margin = 8;
  // Clear of the spot as it pops, and of the ribbon's own tail (1.1em past its edge).
  const tail = parseFloat(getComputedStyle(node).fontSize) * 1.3;
  const middleX = box.left + box.width / 2 - own.width / 2;
  const middleY = box.top + box.height / 2 - own.height / 2;
  const below = { x: middleX, y: box.bottom - box.height * 0.12 };
  const above = { x: middleX, y: box.top + box.height * 0.12 - own.height };
  const clearAbove = { x: middleX, y: box.top - margin - own.height };
  const right = { x: box.right + box.width * 0.04 + tail + margin, y: middleY };
  const left = { x: box.left - box.width * 0.04 - tail - margin - own.width, y: middleY };
  const tries = (beside ? [right, below, above, clearAbove, left] : [below, above, clearAbove, right, left]).map(({ x, y }) => ({
    x: Math.min(Math.max(x, margin), innerWidth - own.width - margin),
    y: Math.min(Math.max(y, margin), innerHeight - own.height - margin),
  }));
  const blocks = coverable(node, spot);
  // Words that flip as the prize opens are part of the spot, but must be seen flipping.
  for (const words of flipping) {
    const rect = words.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) blocks.push(rect);
  }
  let best = tries[0]!;
  let least = Infinity;
  for (const at of tries) {
    let covered = 0;
    for (const block of blocks) {
      const w = Math.min(at.x + own.width, block.right) - Math.max(at.x, block.left);
      const h = Math.min(at.y + own.height, block.bottom) - Math.max(at.y, block.top);
      if (w > 0 && h > 0) covered += w * h;
    }
    if (covered < least) {
      least = covered;
      best = at;
    }
    if (covered === 0) break;
  }
  node.style.left = `${best.x}px`;
  node.style.top = `${best.y}px`;
}

/** What a ribbon must not cover: its own spot, the words on the page, the other badges and a page's live fighter (`data-keep-clear`). */
function coverable(node: HTMLElement, spot: HTMLElement): DOMRect[] {
  const ui = document.getElementById('ui');
  if (!ui) return [];
  const own = (element: Element | null) => !!element && (node.contains(element) || spot.contains(element) || !!element.closest('.bf-cer-layer'));
  // The spot itself, where its number counts up (the ribbon may tuck under its edge, as a banner does).
  const at = spot.getBoundingClientRect();
  const out: DOMRect[] = [new DOMRect(at.left, at.top + at.height * 0.15, at.width, at.height * 0.7)];
  for (const badge of ui.querySelectorAll('.bf-scene-badge, [data-keep-clear]')) {
    if (own(badge)) continue;
    const rect = badge.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) out.push(rect);
  }
  const walker = document.createTreeWalker(ui, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    if (!text.textContent?.trim() || own(text.parentElement)) continue;
    range.selectNodeContents(text);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) out.push(rect);
  }
  return out;
}
