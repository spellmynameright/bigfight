import type { MaterialId } from '../data/types';

/**
 * Every menu icon, drawn as inline SVG in the fight's flat bright style:
 * bold fills, one highlight, a thick dark ink outline. Icons are pictures
 * only (aria-hidden); the words beside them carry the meaning.
 */

const INK = '#22163a';

const SVG: Record<string, string> = {
  boneShard: `
    <g transform="rotate(-35 32 32)">
      <g fill="${INK}" stroke="${INK}" stroke-width="8">
        <rect x="16" y="26" width="32" height="12"/>
        <circle cx="14" cy="25" r="7.5"/><circle cx="14" cy="39" r="7.5"/>
        <circle cx="50" cy="25" r="7.5"/><circle cx="50" cy="39" r="7.5"/>
      </g>
      <g fill="#fff1d6">
        <rect x="16" y="26" width="32" height="12"/>
        <circle cx="14" cy="25" r="7.5"/><circle cx="14" cy="39" r="7.5"/>
        <circle cx="50" cy="25" r="7.5"/><circle cx="50" cy="39" r="7.5"/>
      </g>
      <path d="M17 29h30" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M18 36h28" stroke="#e4c89a" stroke-width="3" stroke-linecap="round"/>
    </g>`,
  slimeGoo: `
    <path d="M32 6C27 18 14 28 14 41c0 10 8 17 18 17s18-7 18-17C50 28 37 18 32 6z" fill="#58e06a" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M23 37c0-5 3-9 6-12" stroke="#d8ffd0" stroke-width="5" stroke-linecap="round" fill="none"/>
    <circle cx="38" cy="45" r="4" fill="#2fb84a"/>`,
  ghostEssence: `
    <path d="M14 56V30C14 18 22 9 32 9s18 9 18 21v26l-6-5-6 5-6-5-6 5-6-5z" fill="#d9ccff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <ellipse cx="26" cy="30" rx="3.6" ry="5" fill="${INK}"/>
    <ellipse cx="38" cy="30" rx="3.6" ry="5" fill="${INK}"/>
    <path d="M20 22c2-5 6-7 10-7" stroke="#ffffff" stroke-width="4" stroke-linecap="round" fill="none"/>`,
  feather: `
    <path d="M48 8C30 10 16 26 15 46l-3 10 7-5c19-2 31-17 32-36z" fill="#7cc8ff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M44 14L16 50" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M24 28l9 2M28 22l9 1M21 35l9 3" stroke="#e8f6ff" stroke-width="3" stroke-linecap="round"/>`,
  energyCore: `
    <path d="M32 5l21 12v30L32 59 11 47V17z" fill="#3fd9ff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M32 13l14 8v22l-14 8-14-8V21z" fill="#b8f4ff"/>
    <path d="M35 17l-10 17h8l-4 14 11-19h-8z" fill="#ffd23e" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
  gold: `
    <circle cx="32" cy="32" r="25" fill="#ffc53a" stroke="${INK}" stroke-width="4"/>
    <circle cx="32" cy="32" r="17" fill="#ffdc6e" stroke="#e39a17" stroke-width="3"/>
    <path d="M32 21l3.5 7.2 7.9 1.1-5.7 5.6 1.4 7.8L32 39l-7.1 3.7 1.4-7.8-5.7-5.6 7.9-1.1z" fill="#f0a21c"/>
    <path d="M16 24c3-6 8-9 14-10" stroke="#fff6cf" stroke-width="4" stroke-linecap="round" fill="none"/>`,
  star: `
    <path d="M32 5l8.3 17.1 18.7 2.6-13.6 13.1 3.3 18.6L32 47.6 15.3 56.4l3.3-18.6L5 24.7l18.7-2.6z" fill="#ffcf3a" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>
    <path d="M24 22l5-9" stroke="#fff7c8" stroke-width="4" stroke-linecap="round"/>`,
  starEmpty: `
    <path d="M32 5l8.3 17.1 18.7 2.6-13.6 13.1 3.3 18.6L32 47.6 15.3 56.4l3.3-18.6L5 24.7l18.7-2.6z" fill="#3a2f5e" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>`,
  trophy: `
    <path d="M18 10h28v14c0 10-6 17-14 17s-14-7-14-17z" fill="#ffc53a" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M18 15H9c0 10 5 15 11 15M46 15h9c0 10-5 15-11 15" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
    <path d="M28 41h8v8h-8z" fill="#f0a21c" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M19 49h26v8H19z" fill="#8b5cf6" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M24 16v8" stroke="#fff6cf" stroke-width="4" stroke-linecap="round"/>`,
  lock: `
    <path d="M20 28v-7a12 12 0 0 1 24 0v7" fill="none" stroke="${INK}" stroke-width="6"/>
    <path d="M20 28v-7a12 12 0 0 1 24 0v7" fill="none" stroke="#c9c2dd" stroke-width="2.5"/>
    <rect x="12" y="27" width="40" height="30" rx="6" fill="#ffc53a" stroke="${INK}" stroke-width="4"/>
    <circle cx="32" cy="40" r="4.5" fill="${INK}"/>
    <path d="M32 42v7" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`,
  clock: `
    <circle cx="32" cy="34" r="23" fill="#ffffff" stroke="${INK}" stroke-width="4.5"/>
    <path d="M32 20v15l10 6" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M26 6h12" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`,
  heart: `
    <path d="M32 55S8 40 8 23c0-8 6-14 13-14 5 0 9 3 11 7 2-4 6-7 11-7 7 0 13 6 13 14 0 17-24 32-24 32z" fill="#ff5a7a" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>
    <path d="M16 22c0-4 3-7 6-7" stroke="#ffd2dc" stroke-width="4" stroke-linecap="round" fill="none"/>`,
  flag: `
    <path d="M16 58V8" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
    <path d="M18 10h30l-7 10 7 10H18z" fill="#3fd46b" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`,
  bolt: `
    <path d="M37 5L13 37h15l-4 22 26-34H34z" fill="#ffd23e" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>`,
  crown: `
    <path d="M8 22l12 11 12-19 12 19 12-11-5 30H13z" fill="#ffc53a" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>
    <circle cx="32" cy="40" r="4" fill="#ff5a7a" stroke="${INK}" stroke-width="2.5"/>`,
  gear: `
    <path d="M28 5h8l1.5 7.5 5 2 6.4-4.3 5.7 5.7-4.3 6.4 2 5 7.7 1.7v8l-7.7 1.5-2 5 4.3 6.4-5.7 5.7-6.4-4.3-5 2L36 59h-8l-1.5-7.7-5-2-6.4 4.3-5.7-5.7 4.3-6.4-2-5L4 36v-8l7.7-1.7 2-5-4.3-6.4 5.7-5.7 6.4 4.3 5-2z" fill="#c9d3ec" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <circle cx="32" cy="32" r="9" fill="#5c4d8f" stroke="${INK}" stroke-width="4"/>`,
  shop: `
    <path d="M10 26h44l-4 30H14z" fill="#ff8a3d" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M6 14h52l-4 12H10z" fill="#ffd23e" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M22 26v-4M42 26v-4" stroke="${INK}" stroke-width="4"/>
    <path d="M26 36h12v20H26z" fill="#7a3fd0" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`,
  map: `
    <path d="M6 14l16-6 20 6 16-6v42l-16 6-20-6-16 6z" fill="#7fe0c0" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M22 8v42M42 14v42" stroke="${INK}" stroke-width="3.5"/>
    <path d="M14 38c6-4 10 2 16-4s10-2 14-8" stroke="#ff5a7a" stroke-width="3.5" stroke-dasharray="4 4" fill="none" stroke-linecap="round"/>`,
  again: `
    <path d="M48 22A20 20 0 1 0 52 36" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round"/>
    <path d="M48 22A20 20 0 1 0 52 36" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
    <path d="M38 12l14 0 0 14z" fill="#ffffff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`,
  check: `
    <path d="M10 34l14 14 30-32" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M10 34l14 14 30-32" fill="none" stroke="#3fd46b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
  skull: `
    <path d="M32 7C18 7 9 16 9 29c0 8 4 13 9 16v9h28v-9c5-3 9-8 9-16C55 16 46 7 32 7z" fill="#fff4dc" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <circle cx="23" cy="30" r="6" fill="${INK}"/><circle cx="41" cy="30" r="6" fill="${INK}"/>
    <path d="M28 54v-6M36 54v-6" stroke="${INK}" stroke-width="3.5"/>`,
  sword: `
    <path d="M44 6l14 0 0 14-26 26-14-14z" fill="#dfe9ff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M14 34l16 16M10 46l8 8" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
    <path d="M14 34l16 16" stroke="#ffc53a" stroke-width="3" stroke-linecap="round"/>`,
  weight: `
    <path d="M22 22a10 10 0 0 1 20 0" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round"/>
    <path d="M22 22a10 10 0 0 1 20 0" fill="none" stroke="#9aa6c8" stroke-width="4" stroke-linecap="round"/>
    <path d="M14 26h36l6 30H8z" fill="#5d6a92" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M18 32h12" stroke="#c7d1ee" stroke-width="4" stroke-linecap="round"/>`,
  jump: `
    <path d="M32 6L54 30H41v26H23V30H10z" fill="#5fe0ff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M28 30v20" stroke="#e6fbff" stroke-width="4" stroke-linecap="round"/>`,
  dice: `
    <rect x="8" y="8" width="48" height="48" rx="10" fill="#ffffff" stroke="${INK}" stroke-width="4"/>
    <circle cx="21" cy="21" r="5" fill="${INK}"/><circle cx="43" cy="21" r="5" fill="${INK}"/>
    <circle cx="32" cy="32" r="5" fill="${INK}"/>
    <circle cx="21" cy="43" r="5" fill="${INK}"/><circle cx="43" cy="43" r="5" fill="${INK}"/>`,
  music: `
    <path d="M20 44V14L56 6V44H48V21L28 26V44Z" fill="#64efff" stroke="${INK}" stroke-width="5"/>
    <g fill="#ffcf39" stroke="${INK}" stroke-width="5"><ellipse cx="17" cy="47" rx="12" ry="10"/><ellipse cx="45" cy="41" rx="12" ry="10"/></g>`,
  sound: `
    <path d="M8 24h12l14-12v40L20 40H8z" fill="#ffd84a" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M42 22c5 6 5 14 0 20M48 14c10 10 10 26 0 36" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`,
  eye: `
    <path d="M4 32C12 18 22 12 32 12s20 6 28 20c-8 14-18 20-28 20S12 46 4 32z" fill="#ffffff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <circle cx="32" cy="32" r="11" fill="#3fa0ff" stroke="${INK}" stroke-width="4"/>
    <circle cx="32" cy="32" r="4.5" fill="${INK}"/><circle cx="28" cy="28" r="2.5" fill="#ffffff"/>`,
  pad: `
    <path d="M14 18h36c7 0 10 6 10 14l-2 14c-1 6-8 8-12 3l-6-7H24l-6 7c-4 5-11 3-12-3L4 32c0-8 3-14 10-14z" fill="#8b5cf6" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M18 26v12M12 32h12" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
    <circle cx="44" cy="28" r="3.5" fill="#ffd84a"/><circle cx="50" cy="35" r="3.5" fill="#ff5b6e"/>`,
  save: `
    <path d="M10 10h36l8 8v36H10z" fill="#3fa0ff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    <rect x="18" y="10" width="22" height="14" fill="#e6f3ff" stroke="${INK}" stroke-width="3.5"/>
    <rect x="18" y="34" width="28" height="20" fill="#ffffff" stroke="${INK}" stroke-width="3.5"/>`,
  copy: `
    <rect x="20" y="20" width="34" height="38" rx="5" fill="#ffffff" stroke="${INK}" stroke-width="4"/>
    <path d="M14 44H12a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v2" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
    <path d="M28 32h18M28 40h18M28 48h12" stroke="#9aa6c8" stroke-width="3.5" stroke-linecap="round"/>`,
  sidekick: `
    <circle cx="32" cy="30" r="18" fill="#5fe0ff" stroke="${INK}" stroke-width="4"/>
    <path d="M14 30H6M58 30h-8" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
    <circle cx="25" cy="28" r="4.5" fill="${INK}"/><circle cx="39" cy="28" r="4.5" fill="${INK}"/>
    <path d="M24 40c5 4 11 4 16 0" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M32 12V5" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="5" r="3.5" fill="#ffd84a" stroke="${INK}" stroke-width="2.5"/>`,
};

export type IconName = keyof typeof SVG & string;

export const MATERIAL_IDS: readonly MaterialId[] = ['boneShard', 'slimeGoo', 'ghostEssence', 'feather', 'energyCore'];

export const MATERIAL_NAMES: Record<MaterialId, string> = {
  boneShard: 'Bone Shards',
  slimeGoo: 'Slime Goo',
  ghostEssence: 'Ghost Essence',
  feather: 'Feathers',
  energyCore: 'Energy Cores',
};

/** The SVG markup of one icon (a 64 unit square). */
export function iconSvg(name: string): string {
  const body = SVG[name];
  if (!body) throw new Error(`No menu icon named ${name}`);
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;
}

export function hasIcon(name: string): boolean {
  return name in SVG;
}

/** A span holding one icon. Purely decoration for screen readers. */
export function icon(name: string, className = '', parent?: HTMLElement): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = `bf-icon${className ? ` ${className}` : ''}`;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = iconSvg(name);
  parent?.appendChild(span);
  return span;
}
