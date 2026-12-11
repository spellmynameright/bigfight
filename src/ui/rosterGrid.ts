import { el } from './dom';
import { icon } from './icons';
import { lockedPress } from './motion';
import { photoInto } from './portraits';

/**
 * Full-screen Smash-style roster board, shared by the campaign select screens
 * and the online lobby loadout. Three kinds of tile:
 *  - unlocked: portrait + name, tappable
 *  - locked (built but not earned): dark silhouette with a lock over it, and
 *    under it how to get them ("WIN LEVEL 4", "MARKET"); pressed, it
 *    wobbles and says how in a bubble
 *  - future (empty roster slot): a small, quiet ? seat, waiting for
 *    fighters to come; it can never be taken for a locked fighter
 *
 * The real tiles own the board. The seats still to come share one strip,
 * in the room the last row leaves or a short row of its own, so the board
 * still holds every seat without them taking a real fighter's space.
 */

export interface RosterSlot {
  id: string;
  name: string;
  /** The picture, or how to take it: a function is photographed a moment after the board shows. */
  portrait: string | (() => string);
  color: string;
  locked: boolean;
  /** Tooltip shown on locked tiles (how to earn it). */
  lockHint?: string;
  /** Small corner badge on an unlocked tile (a mastery level). Decoration only. */
  badge?: string;
  /** Other players hovering/holding this tile right now (online lobby). */
  claims?: { label: string; color: string; locked: boolean }[];
  /** Claimed by another locked-in player: visible but not selectable. */
  taken?: boolean;
}

export interface RosterGrid {
  root: HTMLElement;
  setSelected(id: string | null): void;
}

export function buildRosterGrid(
  parent: HTMLElement,
  opts: {
    slots: RosterSlot[];
    /** Total seats shown: the rest are small ? seats for future content. */
    capacity: number;
    /** Columns the board's CSS lays out (5 beside a hero, 10 across a page). */
    columns?: number;
    /** The few words over the seats still to come. */
    soon?: string;
    selectedId: string | null;
    onSelect: (id: string) => void;
    /** Tap on a taken tile: the tile shakes; use this to explain why. */
    onSelectTaken?: (id: string) => void;
  },
): RosterGrid {
  const root = el('div', 'bf-roster-grid', parent);
  const tiles = new Map<string, HTMLElement>();

  opts.slots.forEach((slot, index) => {
    const taken = Boolean(slot.taken) && !slot.locked;
    const tile = el(
      'button',
      'bf-tile' + (slot.locked ? ' bf-tile-locked' : '') + (taken ? ' bf-tile-taken' : ''),
      root,
    );
    tile.type = 'button';
    tile.dataset.tileId = slot.id;
    tile.style.setProperty('--i', String(index));
    if (!slot.locked) tile.style.setProperty('--card', slot.color);
    if (slot.locked && slot.lockHint) tile.title = slot.lockHint;
    // The tile is named by its fighter alone, whatever chips ride on it.
    tile.setAttribute('aria-label', slot.locked ? `Locked. ${slot.lockHint ?? ''}`.trim() : slot.name.toUpperCase());
    // Locked and taken tiles stay pressable so a press can explain itself.
    if (taken || slot.locked) tile.setAttribute('aria-disabled', 'true');
    const portrait = el('span', 'bf-tile-portrait', tile);
    const face = el('img', 'bf-tile-face', portrait);
    const picture = slot.portrait;
    if (typeof picture === 'string') face.src = picture;
    else photoInto(face, picture);
    face.alt = '';
    face.draggable = false;
    if (slot.locked) icon('lock', 'bf-tile-lock', portrait);
    if (!slot.locked) {
      for (const [claimIndex, claim] of (slot.claims ?? []).entries()) {
        const chip = el('span', 'bf-tile-claim' + (claim.locked ? ' bf-tile-claim-locked' : ''), portrait);
        chip.style.setProperty('--claim-i', `${claimIndex}`);
        chip.style.setProperty('--claim', claim.color);
        chip.textContent = claim.locked ? `${claim.label} ✓` : claim.label;
      }
      if (slot.badge) {
        const badge = el('span', 'bf-tile-badge', portrait);
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = slot.badge;
      }
      if (taken) tile.title = 'Locked in by another player. Pick a different fighter!';
    }
    el('span', 'bf-tile-name', tile).textContent = slot.locked ? howToGet(slot.lockHint) : slot.name.toUpperCase();
    if (!slot.locked && !taken) tile.addEventListener('click', () => opts.onSelect(slot.id));
    else if (slot.locked) tile.addEventListener('click', () => lockedPress(tile, slot.lockHint ? `${slot.lockHint}!` : 'Keep playing to open this one!'));
    else if (taken) {
      tile.addEventListener('click', () => {
        tile.classList.remove('bf-tile-shake');
        void tile.offsetWidth; // restart the animation on rapid taps
        tile.classList.add('bf-tile-shake');
        opts.onSelectTaken?.(slot.id);
      });
    }
    tiles.set(slot.id, tile);
  });

  // Future roster slots: the board is built for a bigger game than today's.
  const seats = opts.capacity - opts.slots.length;
  if (seats > 0) {
    const columns = opts.columns ?? 10;
    const left = opts.slots.length % columns;
    const strip = el('div', 'bf-roster-soon', root);
    strip.style.setProperty('--i', String(opts.slots.length));
    strip.style.gridColumn = `span ${left ? columns - left : columns}`;
    // Alone on its row, the strip takes only the height it needs.
    if (!left) {
      root.classList.add('bf-roster-soon-own');
      root.style.setProperty('--real-rows', String(Math.ceil(opts.slots.length / columns)));
    }
    el('span', 'bf-roster-soon-words', strip).textContent = opts.soon ?? 'MORE COMING!';
    // The ? seats only draw the empty places; the words say it.
    const row = el('span', 'bf-roster-seats', strip);
    row.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < seats; index += 1) el('span', 'bf-roster-seat', row).textContent = '?';
  }

  const grid: RosterGrid = {
    root,
    setSelected(id: string | null): void {
      for (const [tileId, tile] of tiles) {
        tile.classList.toggle('bf-tile-selected', tileId === id);
        tile.setAttribute('aria-pressed', String(tileId === id));
      }
    },
  };
  grid.setSelected(opts.selectedId);
  return grid;
}

/** A locked tile's few words: how to get it, from its hint ("Beat level 4" is WIN LEVEL 4). */
export function howToGet(hint: string | undefined): string {
  const level = hint?.match(/level (\d+)/i)?.[1];
  if (level) return `WIN LEVEL ${level}`;
  if (hint && /market/i.test(hint)) return 'MARKET';
  return 'LOCKED';
}
