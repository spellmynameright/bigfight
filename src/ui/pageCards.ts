import { el } from './dom';
import { icon } from './icons';
import { photoInto } from './portraits';
import { plateUrl, type PlateTheme } from '../stages/plates';

export function pagePanel(parent: HTMLElement, className = ''): HTMLElement {
  const panel = el('section', `bf-page-panel ${className}`.trim(), parent);
  panel.dataset.content = '';
  return panel;
}

export function pageHeading(parent: HTMLElement, text: string): HTMLElement {
  const heading = el('h2', 'bf-page-heading', parent);
  heading.textContent = text;
  return heading;
}

export function pageText(parent: HTMLElement, text: string): HTMLElement {
  const words = el('p', 'bf-page-copy', parent);
  words.textContent = text;
  return words;
}

export function pageImage(parent: HTMLElement, theme: PlateTheme, photo?: () => string): HTMLElement {
  const art = el('span', 'bf-page-art', parent);
  const plate = el('img', 'bf-page-plate', art);
  plate.alt = '';
  plate.draggable = false;
  plate.src = plateUrl(theme, 'far');
  if (photo) {
    const portrait = el('img', 'bf-page-portrait', art);
    portrait.alt = '';
    portrait.draggable = false;
    photoInto(portrait, photo);
  }
  return art;
}

export function pageBadge(parent: HTMLElement, image: string, label: string, value?: string): HTMLElement {
  const node = el('div', 'bf-page-badge', parent);
  icon(image, '', node);
  const words = el('span', '', node);
  el('b', '', words).textContent = label;
  if (value !== undefined) el('span', 'bf-page-badge-value', words).textContent = value;
  return node;
}
