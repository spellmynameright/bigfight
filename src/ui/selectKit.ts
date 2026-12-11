import type { CharacterDef } from '../data/types';
import { masteryProgress } from '../progress/mastery';
import { el } from './dom';
import { icon } from './icons';

/**
 * The fighter and weapon boards share one layout: the pick stands large on
 * the left, live in 3D on a plinth over the painted stage, with its card of
 * words under it; the 20-slot board fills the right; the loud button sits
 * under the board.
 */
/** How the chosen fighter stands on a select screen: large, turned a little toward the board. */
export const HERO_POSE = { pose: 'stance', turn: -0.4, ring: true, scale: 1.2 } as const;

export interface SelectLayout {
  hero: HTMLElement;
  /** Where the 3D stage canvas mounts. */
  stageHost: HTMLElement;
  /** The words card under the hero. */
  info: HTMLElement;
  board: HTMLElement;
  actions: HTMLElement;
}

export function selectLayout(root: HTMLElement): SelectLayout {
  const body = el('div', 'bf-select', root);
  const hero = el('section', 'bf-hero', body);
  hero.dataset.content = '';
  const stageHost = el('div', 'bf-hero-stage', hero);
  const info = el('div', 'bf-hero-card', hero);
  const side = el('div', 'bf-select-side', body);
  const board = el('div', 'bf-select-board', side);
  board.dataset.content = '';
  const actions = el('div', 'bf-select-actions', side);
  return { hero, stageHost, info, board, actions };
}

export interface StatRow {
  iconName: string;
  label: string;
  /** 0 to 1. */
  frac: number;
}

/** Stat bars with a picture for each, filled in the hero's colour. */
export function statRows(parent: HTMLElement, rows: readonly StatRow[]): HTMLElement {
  const list = el('div', 'bf-hero-stats', parent);
  for (const row of rows) {
    const line = el('div', 'bf-hero-stat', list);
    icon(row.iconName, 'bf-hero-stat-icon', line);
    el('span', 'bf-hero-stat-label', line).textContent = row.label;
    const track = el('span', 'bf-hero-stat-track', line);
    track.setAttribute('role', 'meter');
    track.setAttribute('aria-label', row.label);
    const frac = Math.max(0.08, Math.min(1, row.frac));
    track.setAttribute('aria-valuenow', String(Math.round(frac * 10)));
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '10');
    el('span', 'bf-hero-stat-fill', track).style.setProperty('--fill', `${Math.round(frac * 100)}%`);
  }
  return list;
}

/** A fighter's four bars, from the same numbers the fight uses. */
export function fighterStats(def: CharacterDef): StatRow[] {
  return [
    { iconName: 'bolt', label: 'SPEED', frac: def.speed / 10 },
    { iconName: 'sword', label: 'HIT HARD', frac: (def.power - 0.85) / 0.3 },
    { iconName: 'weight', label: 'HARD TO PUSH', frac: (def.weight - 80) / 40 },
    { iconName: 'jump', label: 'JUMP HIGH', frac: (def.jumpVel - 12) / 4.5 },
  ];
}

/** Fighter level badge and bar: how far this fighter has come with you. */
export function masteryMeter(parent: HTMLElement, xp: number): HTMLElement {
  const progress = masteryProgress(xp);
  const meter = el('div', 'bf-mastery', parent);
  const badge = el('span', 'bf-mastery-badge', meter);
  icon('crown', 'bf-mastery-icon', badge);
  el('span', 'bf-mastery-level', badge).textContent = String(progress.level);
  const words = el('div', 'bf-mastery-words', meter);
  el('span', 'bf-mastery-title', words).textContent = `FIGHTER LEVEL ${progress.level}`;
  const track = el('span', 'bf-mastery-track', words);
  const fill = el('span', 'bf-mastery-fill', track);
  const note = el('span', 'bf-mastery-note', words);
  if (progress.need === null) {
    fill.style.setProperty('--fill', '100%');
    note.textContent = 'Top level!';
  } else {
    fill.style.setProperty('--fill', `${Math.round((progress.earned / progress.need) * 100)}%`);
    note.textContent = `${progress.need - progress.earned} points to next fighter level`;
  }
  return meter;
}
