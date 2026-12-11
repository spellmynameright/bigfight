import { iconSvg } from './icons';

/**
 * Drawings for the offline pages that the menu icons do not have: the silly
 * rule of each wild fight, and what each control does. Same style as the
 * icons: bold fills, one highlight, a thick ink outline, a 64 unit square.
 */

const INK = '#22163a';
const S = `stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`;

function svg(body: string): string {
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;
}

const DRAWINGS: Record<string, string> = {
  moon: `<path d="M40 6a26 26 0 1 0 18 40A22 22 0 0 1 40 6z" fill="#fff1a8" ${S}/>
    <circle cx="26" cy="30" r="4" fill="#f1d36a"/><circle cx="34" cy="46" r="3" fill="#f1d36a"/>`,
  percent: `<rect x="5" y="14" width="54" height="36" rx="9" fill="#ff4b5c" ${S}/>
    <text x="32" y="40" text-anchor="middle" font-size="20" font-weight="900" font-style="italic" fill="#fff" stroke="${INK}" stroke-width="1.5">120%</text>`,
  crate: `<path d="M10 18h44v38H10z" fill="#c98a4b" ${S}/><path d="M10 18l44 38M54 18L10 56" stroke="#8a5a2b" stroke-width="5"/>
    <path d="M10 18h44v38H10z" fill="none" ${S}/><path d="M24 4v8M32 2v10M40 4v8" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`,
  threeOnOne: `<circle cx="14" cy="22" r="8" fill="#ff8a2b" ${S}/><circle cx="14" cy="44" r="8" fill="#2f7bff" ${S}/>
    <circle cx="26" cy="33" r="8" fill="#8b5cf6" ${S}/><circle cx="48" cy="33" r="13" fill="#3fbf5e" ${S}/>
    <path d="M44 28v2M52 28v2" stroke="${INK}" stroke-width="3.5"/>`,
  double: `<path d="M24 6L10 34h12l-4 24 20-30H26z" fill="#ffd23e" ${S}/>
    <text x="48" y="42" text-anchor="middle" font-size="20" font-weight="900" font-style="italic" fill="#ff4b5c" stroke="${INK}" stroke-width="1.5">x2</text>`,
  boot: `<path d="M18 6h18v30l18 8c4 2 6 6 6 10v4H10V36z" fill="#6a5bb0" ${S}/><path d="M10 50h50" stroke="${INK}" stroke-width="4"/>
    <path d="M30 8v26" stroke="#9d8fe0" stroke-width="4" stroke-linecap="round"/><path d="M32 60v4M44 60v4M20 60v4" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`,
  hammer: `<path d="M30 26h8v34h-8z" fill="#a8643a" ${S}/><path d="M8 8h48v20H8z" fill="#8f98b5" ${S}/>
    <path d="M14 12v12" stroke="#dfe6f6" stroke-width="4" stroke-linecap="round"/>`,
  waves: `<path d="M4 40c7-8 14-8 20 0s13 8 20 0 13-8 16-4v24H4z" fill="#3aa7e8" ${S}/>
    <path d="M4 30c7-8 14-8 20 0s13 8 20 0 13-8 16-4" fill="none" stroke="#9fe0ff" stroke-width="4" stroke-linecap="round"/>`,
  snowflake: `<g ${S} stroke-width="5"><path d="M32 4v56M8 18l48 28M56 18L8 46"/></g>
    <g stroke="#bfefff" stroke-width="2.5" stroke-linecap="round"><path d="M32 4v56M8 18l48 28M56 18L8 46"/></g>
    <circle cx="32" cy="32" r="7" fill="#e6fbff" ${S}/>`,
  move: `<path d="M4 32l16-14v8h24v-8l16 14-16 14v-8H20v8z" fill="#42dafa" ${S}/>`,
  fall: `<path d="M32 60L14 40h10V6h16v34h10z" fill="#ff8a2b" ${S}/>`,
  pause: `<rect x="12" y="10" width="14" height="44" rx="4" fill="#fff8ec" ${S}/><rect x="38" y="10" width="14" height="44" rx="4" fill="#fff8ec" ${S}/>`,
  keyboard: `<rect x="4" y="16" width="56" height="34" rx="6" fill="#fff8ec" ${S}/>
    <path d="M12 26h4M22 26h4M32 26h4M42 26h4M52 26h0M14 34h4M24 34h4M34 34h4M44 34h4M18 42h28" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`,
  pointer: `<path d="M14 6l34 26-15 3 9 18-8 4-9-18-11 11z" fill="#fff8ec" ${S}/>`,
  drop: `<path d="M4 30h56v8H4z" fill="#c98a4b" ${S}/><path d="M32 62L18 46h8V4h12v42h8z" fill="#3fbf5e" ${S}/>`,
  arrows: `<path d="M32 4l10 12H22zM32 60L22 48h20zM4 32l12-10v20zM60 32L48 42V22z" fill="#fff8ec" ${S}/><circle cx="32" cy="32" r="7" fill="#ffd23e" ${S}/>`,
};

/** One of the drawings above, or a menu icon of that name. */
export function pictureSvg(name: string): string {
  const body = DRAWINGS[name];
  return body ? svg(body) : iconSvg(name);
}

/** What each wild fight's poster shows: its rule as a drawing. */
export const WILD_PICTURES: Record<string, string> = {
  moonJump: 'moon',
  smashHour: 'percent',
  crateStorm: 'crate',
  threeOnOne: 'threeOnOne',
  beatTheClock: 'clock',
  rageRoom: 'double',
  heavyBoots: 'boot',
  ghostHunt: 'heart',
  hammerTime: 'hammer',
  moonWaves: 'waves',
  freezeTag: 'snowflake',
  eagleStorm: 'crate',
};
