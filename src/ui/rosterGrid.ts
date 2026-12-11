import { el } from './dom';
import { icon } from './icons';

/**
 * Full-screen Smash-style roster board, shared by the campaign select screens
 * and the online lobby loadout. Three kinds of tile:
 *  - unlocked: portrait + name, tappable
 *  - locked (built but not earned): dark silhouette with a lock over it, and
 *    under it how to get them ("WIN LEVEL 4", "MARKET")
 *  - future (empty roster slot): a quiet, smaller ? seat, waiting for
 *    fighters to come; it can never be taken for a locked fighter
 */

export interface RosterSlot {
  id: string;
  name: string;
  portrait: string;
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
    /** Total tiles shown: the rest are ? placeholders for future content. */
    capacity: number;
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
    // Taken tiles stay tappable so a tap can explain itself (shake + toast).
    tile.disabled = slot.locked;
    if (taken) tile.setAttribute('aria-disabled', 'true');
    const portrait = el('span', 'bf-tile-portrait', tile);
    const face = el('img', 'bf-tile-face', portrait);
    face.src = slot.portrait;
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
  for (let index = opts.slots.length; index < opts.capacity; index += 1) {
    const tile = el('div', 'bf-tile bf-tile-future', root);
    tile.style.setProperty('--i', String(index));
    tile.setAttribute('aria-hidden', 'true');
    const portrait = el('span', 'bf-tile-portrait', tile);
    el('span', 'bf-tile-glyph', portrait).textContent = '?';
    el('span', 'bf-tile-name', tile).textContent = '';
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
