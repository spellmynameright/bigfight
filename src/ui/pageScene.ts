import * as THREE from 'three';
import { BOSSES } from '../data/enemies';
import type { BossId } from '../data/types';
import { characterById } from '../data/characters';
import { buildBossRig } from '../rigs/bossBuilders';
import { buildCharacterRig } from '../rigs/characterBuilders';
import { poseFightStance, poseIdle } from '../rigs/poses';
import { PLATE_LAYERS, plateUrl, type PlateTheme } from '../stages/plates';
import { el } from './dom';
import { icon } from './icons';
import { photoInto } from './portraits';

/**
 * Pieces for pages that are places: the painted world behind a page (and
 * the cross-fade when it changes), big picture cards over it, badges with a
 * large number, rows of hearts, and figures that stand in the world at their
 * true sizes. Anything that stands in the world carries `data-scene` and has
 * no backing of its own, so the world shows around it.
 */

const warmed = new Map<string, HTMLImageElement>();

/**
 * Fetches and decodes a page's pictures while the game is idle, so the page
 * opens with its world already painted instead of a frame of bare colour.
 */
export function warmPictures(urls: readonly string[]): void {
  if (typeof window === 'undefined') return;
  const start = (): void => {
    for (const url of urls) {
      if (warmed.has(url)) continue;
      const image = new Image();
      image.src = url;
      warmed.set(url, image);
      image.decode().catch(() => warmed.delete(url));
    }
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 4000 });
  else setTimeout(start, 1500);
}

/** The picture files of a stage's painted world. */
export function worldUrls(theme: PlateTheme): string[] {
  return PLATE_LAYERS[theme].map((layer) => plateUrl(theme, layer));
}

/** The painted world behind a page, the same plates a fight stands on. */
export function paintedWorld(parent: HTMLElement, theme: PlateTheme): HTMLElement {
  const scene = el('div', 'bf-scene', parent);
  scene.dataset.theme = theme;
  scene.setAttribute('aria-hidden', 'true');
  for (const layer of PLATE_LAYERS[theme]) {
    const image = el('img', `bf-scene-layer bf-scene-${layer}`, scene);
    image.alt = '';
    image.decoding = 'async';
    image.draggable = false;
    image.src = plateUrl(theme, layer);
  }
  el('div', 'bf-scene-motes', scene);
  el('div', 'bf-scene-shade', scene);
  return scene;
}

/** A page whose world is one painting of its own, in place of a stage's plates. */
export function pictureWorld(root: HTMLElement, url: string): HTMLElement {
  for (const world of root.querySelectorAll(':scope > .bf-scene')) world.remove();
  const scene = el('div', 'bf-scene bf-scene-picture', root);
  root.insertBefore(scene, root.firstChild);
  scene.setAttribute('aria-hidden', 'true');
  const image = el('img', 'bf-scene-layer', scene);
  image.alt = '';
  image.decoding = 'async';
  image.draggable = false;
  image.src = url;
  el('div', 'bf-scene-shade', scene);
  return scene;
}

/**
 * Changes the world behind a page: the new one fades in over the old, which
 * then goes. With reduced motion the new world simply replaces the old.
 */
export function changeWorld(root: HTMLElement, theme: PlateTheme, calm: boolean): void {
  const worlds = root.querySelectorAll<HTMLElement>(':scope > .bf-scene');
  const current = worlds[worlds.length - 1];
  if (current?.dataset.theme === theme) return;
  const next = paintedWorld(root, theme);
  root.insertBefore(next, current?.nextSibling ?? root.firstChild);
  const old = [...worlds];
  if (calm) {
    for (const world of old) world.remove();
    return;
  }
  next.classList.add('bf-world-in');
  next.addEventListener('animationend', () => {
    next.classList.remove('bf-world-in');
    for (const world of old) world.remove();
  }, { once: true });
}

export interface PictureCard {
  name: string;
  line?: string;
  /** Painted stage behind the card's picture. */
  theme?: PlateTheme;
  /** A photograph standing in front of the painting. */
  photo?: () => string;
  /** An inline SVG drawing in front of the painting. */
  drawing?: string;
  locked?: boolean;
  hint?: string;
  tag?: 'button' | 'li' | 'div';
}

/** A card that is mostly picture: the painting, the subject, and its name on a strip. */
export function pictureCard(parent: HTMLElement, card: PictureCard, className = ''): HTMLElement {
  const node = el(card.tag ?? 'button', `bf-pic-card${className ? ` ${className}` : ''}${card.locked ? ' bf-pic-locked' : ''}`, parent);
  if (node instanceof HTMLButtonElement) node.type = 'button';
  const art = el('span', 'bf-pic-art', node);
  if (card.theme) {
    const plate = el('img', 'bf-pic-plate', art);
    plate.alt = '';
    plate.draggable = false;
    plate.src = plateUrl(card.theme, 'far');
  }
  if (card.photo) {
    const photo = el('img', 'bf-pic-photo', art);
    photo.alt = '';
    photo.draggable = false;
    photoInto(photo, card.photo);
  }
  if (card.drawing) el('span', 'bf-pic-drawing', art).innerHTML = card.drawing;
  if (card.locked) icon('lock', 'bf-pic-lock', node);
  const words = el('span', 'bf-pic-words', node);
  el('b', 'bf-pic-name', words).textContent = card.name;
  if (card.line) el('span', 'bf-pic-line', words).textContent = card.line;
  if (card.locked && card.hint) el('span', 'bf-pic-hint', words).textContent = card.hint;
  if (card.locked) node.setAttribute('aria-disabled', 'true');
  return node;
}

/** A badge in the world: a picture, a small label and a large number or word. */
export function sceneBadge(parent: HTMLElement, image: string, label: string, value: string, className = ''): HTMLElement {
  const node = el('div', `bf-scene-badge${className ? ` ${className}` : ''}`, parent);
  icon(image, 'bf-scene-badge-icon', node);
  const words = el('span', 'bf-scene-badge-words', node);
  el('span', 'bf-scene-badge-label', words).textContent = label;
  el('b', 'bf-scene-badge-value', words).textContent = value;
  return node;
}

/** A row of hearts, one per life; `of` adds empty hearts after them. */
export function heartRow(parent: HTMLElement, lives: number, of = lives): HTMLElement {
  const row = el('span', 'bf-hearts', parent);
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', `${lives} ${lives === 1 ? 'life' : 'lives'}`);
  for (let i = 0; i < of; i += 1) icon('heart', i < lives ? 'bf-heart' : 'bf-heart bf-heart-off', row);
  return row;
}

interface Footprint {
  /** Height of the subject in world units. */
  height: number;
  /** Side of the square photograph in world units, and the gap under the feet in it. */
  side: number;
  under: number;
}

const footprints = new Map<string, Footprint>();

/** Measures a rig posed and turned as its photograph is, in the units of the world. */
function footprint(key: string, build: () => { root: THREE.Object3D; dispose: () => void }): Footprint {
  const known = footprints.get(key);
  if (known) return known;
  const rig = build();
  rig.root.updateMatrixWorld(true);
  rig.root.traverse((node) => { if (node instanceof THREE.SkinnedMesh) node.computeBoundingBox(); });
  const size = new THREE.Box3().setFromObject(rig.root).getSize(new THREE.Vector3());
  rig.dispose();
  // The photographs frame the larger side of the subject with 2% to spare.
  const side = Math.max(size.x, size.y) * 1.02;
  const print = { height: size.y, side, under: (side - size.y) / 2 };
  footprints.set(key, print);
  return print;
}

export function bossFootprint(bossId: BossId): Footprint {
  return footprint(`boss:${bossId}`, () => {
    const def = BOSSES.find((boss) => boss.id === bossId);
    if (!def) throw new Error(`Unknown boss ${bossId}`);
    const rig = buildBossRig(bossId, def);
    rig.setShadow(null, 0);
    rig.setPose(poseIdle(0), 1);
    rig.root.rotation.y = -Math.PI / 2 + 0.3;
    return rig;
  });
}

export function fighterFootprint(characterId: string): Footprint {
  return footprint(`fighter:${characterId}`, () => {
    const rig = buildCharacterRig(characterById(characterId));
    rig.setShadow(null, 0);
    rig.setPose(poseFightStance(0.4), 1);
    rig.root.rotation.y = -Math.PI / 2 + 0.38;
    return rig;
  });
}

/**
 * A photograph standing on the ground of the world, sized so one world unit
 * is `unit` of the page's height: subjects keep their sizes to each other.
 */
export function standing(parent: HTMLElement, photo: () => string, print: Footprint, unit: string, className = ''): HTMLElement {
  const holder = el('span', `bf-standing${className ? ` ${className}` : ''}`, parent);
  holder.dataset.scene = '';
  holder.style.setProperty('--stand-h', `calc(${unit} * ${print.height.toFixed(3)})`);
  const image = el('img', 'bf-standing-photo', holder);
  image.alt = '';
  image.draggable = false;
  image.style.height = `calc(${unit} * ${print.side.toFixed(3)})`;
  image.style.marginBottom = `calc(${unit} * ${(-print.under).toFixed(3)})`;
  photoInto(image, photo);
  return holder;
}
