import { events } from '../core/events';
import type { StageTheme } from '../data/types';
import type { Game } from '../Game';
import { PLATE_LAYERS, plateUrl } from '../stages/plates';
import { el, uiRoot } from './dom';
import { icon } from './icons';
import { installMotion } from './motion';

/**
 * Pieces every menu screen is built from: a full-screen root over the
 * painted stage backdrop, the top bar (back, title, counters) and the
 * shared button. One look for every screen lives in styles.css under the
 * menu tokens; these builders only put the right classes together.
 */

/** Reduced motion from the save or from the system: menus cut instead of sliding. */
export function calmMotion(game: Game): boolean {
  const system = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return game.save.settings.reducedMotion || system;
}

/** A menu screen's root under #ui, drawn over a painted stage. */
export function menuRoot(game: Game, className: string, theme: StageTheme, levelId?: number): HTMLElement {
  document.documentElement.classList.toggle('bf-calm', calmMotion(game));
  installMotion();
  const root = uiRoot(`bf-menu ${className}`);
  backdrop(root, theme, levelId);
  return root;
}

/** One painting of its own behind a page, in place of a stage's plates. */
export interface BackdropPicture {
  picture: string;
}

/**
 * The painted stage behind a menu: sky, far and near plates, light and
 * shade; or one painting of its own. Pictures decode before the frame that
 * shows them, so a screen never opens on a frame of bare colour once its
 * plates have loaded before.
 */
export function backdrop(parent: HTMLElement, world: StageTheme | BackdropPicture, levelId?: number): HTMLElement {
  const scene = el('div', 'bf-scene', parent);
  scene.setAttribute('aria-hidden', 'true');
  const layers = typeof world === 'string'
    ? PLATE_LAYERS[world].map((layer) => ({ url: plateUrl(world, layer, levelId), className: `bf-scene-layer bf-scene-${layer}` }))
    : [{ url: world.picture, className: 'bf-scene-layer' }];
  if (typeof world === 'string') scene.dataset.theme = world;
  else scene.classList.add('bf-scene-picture');
  for (const layer of layers) {
    const image = el('img', layer.className, scene);
    image.alt = '';
    image.decoding = 'sync';
    image.draggable = false;
    image.src = layer.url;
  }
  if (typeof world === 'string') el('div', 'bf-scene-motes', scene);
  el('div', 'bf-scene-shade', scene);
  return scene;
}

/** Back button, big outlined title, and a slot on the right for counters. */
export function topBar(
  parent: HTMLElement,
  opts: { title: string; onBack?: () => void; backLabel?: string },
): { bar: HTMLElement; right: HTMLElement } {
  const bar = el('header', 'bf-topbar', parent);
  if (opts.onBack) {
    const onBack = opts.onBack;
    const back = el('button', 'bf-back', bar);
    back.type = 'button';
    back.textContent = '◀';
    back.setAttribute('aria-label', opts.backLabel ?? 'Back');
    back.addEventListener('click', () => {
      events.emit('ui', { kind: 'back' });
      onBack();
    });
  }
  const title = el('h1', 'bf-screen-title', bar);
  title.textContent = opts.title;
  const right = el('div', 'bf-topbar-right', bar);
  return { bar, right };
}

/** A counter in the top strip: an icon and a number, with a label for screen readers. */
/**
 * A count with its picture and, under the number, the word for what it
 * counts ("GOLD", "STARS"), so a child never has to guess. `words` is that
 * word when it should be shorter than the spoken label.
 */
export function counter(parent: HTMLElement, iconName: string, value: string, label: string, words = label): HTMLElement {
  const chip = el('div', 'bf-counter', parent);
  chip.setAttribute('role', 'img');
  chip.setAttribute('aria-label', `${label}: ${value}`);
  icon(iconName, 'bf-counter-icon', chip);
  const text = el('span', 'bf-counter-text', chip);
  el('span', 'bf-counter-value', text).textContent = value;
  el('span', 'bf-counter-words', text).textContent = words.toUpperCase();
  return chip;
}

/** Gives a counting button (the hub's stars and trophies) the word for what it counts, under its number. */
export function counterWords(button: HTMLElement, words: string): void {
  const label = button.querySelector<HTMLElement>('.bf-btn-label');
  if (!label || label.querySelector('.bf-counter-words')) return;
  const value = label.textContent ?? '';
  label.textContent = '';
  label.classList.add('bf-counter-text');
  el('span', 'bf-counter-value', label).textContent = value;
  el('span', 'bf-counter-words', label).textContent = words.toUpperCase();
}

export type ButtonTone = 'hot' | 'go' | 'sun' | 'sky' | 'grape' | 'plain';

/** The one button style: a bevelled card with a thick ink outline. */
export function menuButton(
  label: string,
  onClick: () => void,
  opts: { tone?: ButtonTone; size?: 'xl' | 'lg' | 'md'; iconName?: string; parent?: HTMLElement; className?: string } = {},
): HTMLButtonElement {
  const node = el('button', `bf-btn bf-btn-${opts.tone ?? 'plain'} bf-btn-${opts.size ?? 'md'}${opts.className ? ` ${opts.className}` : ''}`, opts.parent);
  node.type = 'button';
  if (opts.iconName) icon(opts.iconName, 'bf-btn-icon', node);
  el('span', 'bf-btn-label', node).textContent = label;
  node.addEventListener('click', (event) => {
    event.preventDefault();
    onClick();
  });
  return node;
}

/** Thousands with a thin space so big numbers read at a glance. */
export function formatCount(value: number): string {
  return Math.max(0, Math.floor(value)).toLocaleString('en-US');
}

/** Seconds as m:ss. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}
