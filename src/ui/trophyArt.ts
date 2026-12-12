import { iconSvg } from './icons';

/**
 * Trophies drawn as objects for the trophy room: a medal, star, shield, cup
 * or crown in bronze, silver or gold, each with its own picture from the
 * menu icons pressed into it, standing on a small wooden stand. A trophy not
 * earned yet is the same shape in shadow, its picture pressed in faintly.
 * The row prize is a chest. All of it is inline SVG in the menu icons' style:
 * bold fills, one highlight, a thick ink outline. Glows are drawn by the
 * stylesheet, so a drawing hidden on another page never takes a shared
 * gradient with it.
 */

const INK = '#22163a';

export type TrophyShape = 'medal' | 'star' | 'shield' | 'cup' | 'crown';
export type TrophyMetal = 'bronze' | 'silver' | 'gold';

/** A row's six trophies grow from a small medal to a crown. */
export const SHELF_SHAPES: readonly TrophyShape[] = ['medal', 'star', 'shield', 'cup', 'cup', 'crown'];
export const SHELF_METALS: readonly TrophyMetal[] = ['bronze', 'bronze', 'silver', 'silver', 'gold', 'gold'];

const METALS: Record<TrophyMetal | 'shadow', { body: string; shade: string; light: string }> = {
  bronze: { body: '#e8904f', shade: '#b35a2b', light: '#ffd2a8' },
  silver: { body: '#dfe6f6', shade: '#93a0c0', light: '#ffffff' },
  gold: { body: '#ffc53a', shade: '#e0921a', light: '#fff3b4' },
  shadow: { body: '#2d2254', shade: '#1f1740', light: '#45387a' },
};

/** Ribbon colours for medals, one pair per row, from the fight's candy set. */
const RIBBONS = [['#ff4b5c', '#2f7bff'], ['#3fbf5e', '#ffc93e'], ['#8b5cf6', '#16b3b8'], ['#ff8a2b', '#2f7bff'], ['#e8473a', '#ffc93e'], ['#16b3b8', '#ff5a8a'], ['#32e5c0', '#ef477e']];

function emblem(name: string, cx: number, cy: number, size: number): string {
  return iconSvg(name).replace('<svg ', `<svg x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}" `);
}

function starPoints(cx: number, cy: number, outer: number, inner: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`);
  }
  return points.join(' ');
}

const STAND = `
  <path d="M34 108h52v8H34z" fill="#b8733f" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M24 116h72v14H24z" fill="#8a4f2e" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M30 121h28" stroke="#c98a55" stroke-width="3" stroke-linecap="round"/>`;

const SPARKLES = `
  <g class="bf-sparkle" fill="#fffbe0" stroke="${INK}" stroke-width="2" stroke-linejoin="round">
    <path d="M100 14l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/>
    <path d="M16 58l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>
  </g>`;

/** One trophy: its shape, its metal (or its shadow when not earned) and its picture. */
export function trophySvg(shape: TrophyShape, metal: TrophyMetal, picture: string, earned: boolean, row = 0): string {
  const m = METALS[earned ? metal : 'shadow'];
  const stroke = `stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"`;
  // A trophy still to earn shows its picture faintly, pressed into the dark metal.
  const mark = (cx: number, cy: number, size: number) => earned ? emblem(picture, cx, cy, size)
    : `<g style="filter: grayscale(1) brightness(1.6)" opacity="0.4">${emblem(picture, cx, cy, size)}</g>`;
  let body = '';
  if (shape === 'medal') {
    const [left, right] = RIBBONS[row % RIBBONS.length]!;
    body = `
      <path d="M36 4h18l14 40H52z" fill="${earned ? left : m.shade}" ${stroke}/>
      <path d="M84 4H66L52 44h16z" fill="${earned ? right : m.shade}" ${stroke}/>
      <circle cx="60" cy="72" r="32" fill="${m.body}" ${stroke}/>
      <circle cx="60" cy="72" r="23" fill="none" stroke="${m.shade}" stroke-width="4"/>
      <path d="M38 62c3-9 10-15 18-17" stroke="${m.light}" stroke-width="5" stroke-linecap="round" fill="none"/>
      ${mark(60, 72, 30)}`;
  } else if (shape === 'star') {
    body = `
      <polygon points="${starPoints(60, 62, 50, 23)}" fill="${m.body}" ${stroke}/>
      <polygon points="${starPoints(60, 62, 36, 17)}" fill="none" stroke="${m.shade}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M46 34l7-14" stroke="${m.light}" stroke-width="5" stroke-linecap="round"/>
      ${mark(60, 66, 28)}`;
  } else if (shape === 'shield') {
    body = `
      <path d="M60 8l40 13v30c0 28-17 45-40 55C37 96 20 79 20 51V21z" fill="${m.body}" ${stroke}/>
      <path d="M60 19l29 9v23c0 21-12 34-29 42-17-8-29-21-29-42V28z" fill="none" stroke="${m.shade}" stroke-width="4"/>
      <path d="M32 32v18" stroke="${m.light}" stroke-width="5" stroke-linecap="round"/>
      ${mark(60, 56, 36)}`;
  } else if (shape === 'cup') {
    body = `
      <path d="M30 22H14c0 22 9 32 24 32M90 22h16c0 22-9 32-24 32" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>
      <path d="M30 22H14c0 22 9 32 24 32M90 22h16c0 22-9 32-24 32" fill="none" stroke="${m.shade}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M28 12h64v32c0 24-14 40-32 40S28 68 28 44z" fill="${m.body}" ${stroke}/>
      <path d="M52 84h16v12H52z" fill="${m.shade}" ${stroke}/>
      <path d="M38 96h44l5 12H33z" fill="${m.body}" ${stroke}/>
      <path d="M37 20v22" stroke="${m.light}" stroke-width="5" stroke-linecap="round"/>
      ${mark(60, 44, 32)}`;
  } else {
    body = `
      <path d="M14 36l20 22 26-42 26 42 20-22-8 60H22z" fill="${m.body}" ${stroke}/>
      <path d="M22 82h76v14H22z" fill="${m.shade}" ${stroke}/>
      <circle cx="14" cy="34" r="6" fill="${earned ? '#ff5a7a' : m.shade}" stroke="${INK}" stroke-width="3"/>
      <circle cx="60" cy="14" r="7" fill="${earned ? '#2f7bff' : m.shade}" stroke="${INK}" stroke-width="3"/>
      <circle cx="106" cy="34" r="6" fill="${earned ? '#3fbf5e' : m.shade}" stroke="${INK}" stroke-width="3"/>
      <path d="M30 50l8 9" stroke="${m.light}" stroke-width="5" stroke-linecap="round"/>
      ${mark(60, 60, 28)}`;
  }
  return `<svg viewBox="0 0 120 132" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    ${body}${STAND}${earned ? SPARKLES : ''}</svg>`;
}

export type ChestState = 'waiting' | 'ready' | 'claimed';

/** The row prize: shut while the shelf fills, glowing when it is full, open and full of gold once claimed. */
export function chestSvg(state: ChestState): string {
  const wood = '#b86b3b';
  const woodDark = '#8a4a26';
  const band = '#ffc53a';
  const stroke = `stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"`;
  const box = `
    <path d="M14 62h92v46H14z" fill="${wood}" ${stroke}/>
    <path d="M28 62v46M92 62v46" stroke="${band}" stroke-width="9"/>
    <path d="M28 62v46M92 62v46" stroke="${INK}" stroke-width="2.5" stroke-dasharray="0 9 46"/>
    <path d="M18 76h84" stroke="${woodDark}" stroke-width="3" stroke-linecap="round"/>`;
  if (state === 'claimed') {
    return `<svg viewBox="0 0 120 132" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
      <path d="M18 62l8-38h68l8 38z" fill="#5a2e17" ${stroke}/>
      <path d="M26 24h68" stroke="${band}" stroke-width="6"/>
      <circle cx="44" cy="58" r="11" fill="#ffc53a" stroke="${INK}" stroke-width="3.5"/>
      <circle cx="62" cy="52" r="12" fill="#ffd45a" stroke="${INK}" stroke-width="3.5"/>
      <circle cx="80" cy="58" r="11" fill="#ffc53a" stroke="${INK}" stroke-width="3.5"/>
      <path d="M58 46l4-4M40 54l3-3" stroke="#fff6cf" stroke-width="3" stroke-linecap="round"/>
      ${box}
      <circle cx="60" cy="84" r="11" fill="#3fbf5e" stroke="${INK}" stroke-width="3.5"/>
      <path d="M54 84l4 4 8-8" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      ${SPARKLES}</svg>`;
  }
  return `<svg viewBox="0 0 120 132" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <path d="M14 64V48c0-18 92-18 92 0v16z" fill="#c97a45" ${stroke}/>
    <path d="M28 64V36M92 64V36" stroke="${band}" stroke-width="9"/>
    ${box}
    <path d="M50 58h20v22H50z" fill="${band}" ${stroke}/>
    <circle cx="60" cy="66" r="3.5" fill="${INK}"/>
    <path d="M60 68v6" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M22 50c4-6 12-9 20-10" stroke="#f0b07a" stroke-width="4" stroke-linecap="round" fill="none"/>
    ${state === 'ready' ? SPARKLES : ''}</svg>`;
}
