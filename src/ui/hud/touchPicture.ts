import { TOUCH_COLORS, TOUCH_LABELS, touchIcon } from '../../input/touch';
import { touchLayout } from '../../input/touchLayout';
import type { StickMode } from '../../input/stick';

/**
 * A picture of the touch controls on a phone held sideways, drawn from the
 * same layout the real overlay uses (`input/touchLayout.ts`) with the
 * player's own stick and button-size settings, so it always matches what
 * they will see in a fight.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
/** A common phone held sideways, with its notch and home bar. */
const PHONE = { width: 844, height: 390, safe: { left: 47, top: 0, right: 47, bottom: 21 } };
/** Bottom of the fight status strip on a phone. */
const STATUS_BOTTOM = 66;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  parent.appendChild(node);
  return node;
}

export function touchPicture(stick: StickMode, scale: number): SVGSVGElement {
  const { width: w, height: h, safe } = PHONE;
  const layout = touchLayout({ ...PHONE, scale, statusBottom: STATUS_BOTTOM });
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `-14 -14 ${w + 28} ${h + 28}`);
  svg.setAttribute('class', 'cs-phone');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Phone held sideways: the stick on the left, attack, jump and weapon on the right, pause at the top right');

  const defs = svgEl('defs', {}, svg);
  for (const [id, [light, dark]] of Object.entries(TOUCH_COLORS)) {
    const grad = svgEl('linearGradient', { id: `cs-fill-${id}`, x1: 0, y1: 0, x2: 0.4, y2: 1 }, defs);
    svgEl('stop', { offset: 0, 'stop-color': light }, grad);
    svgEl('stop', { offset: 1, 'stop-color': dark }, grad);
  }

  // The phone and its screen.
  svgEl('rect', { x: -12, y: -12, width: w + 24, height: h + 24, rx: 46, class: 'cs-phone-body' }, svg);
  svgEl('rect', { x: 0, y: 0, width: w, height: h, rx: 36, class: 'cs-phone-screen' }, svg);
  svgEl('rect', { x: 6, y: h / 2 - 60, width: 22, height: 120, rx: 11, class: 'cs-phone-notch' }, svg);
  svgEl('rect', { x: w / 2 - 90, y: h - 12, width: 180, height: 5, rx: 2.5, class: 'cs-phone-bar' }, svg);

  // The fight status along the top: two fighter cards.
  for (let i = 0; i < 2; i += 1) {
    const x = safe.left + 10 + i * 186;
    svgEl('rect', { x, y: 8, width: 176, height: STATUS_BOTTOM - 14, rx: 6, class: 'cs-phone-card' }, svg);
    svgEl('rect', { x: x + 6, y: 14, width: 40, height: STATUS_BOTTOM - 26, rx: 4, class: 'cs-phone-portrait' }, svg);
    const num = svgEl('text', { x: x + 58, y: STATUS_BOTTOM - 18, class: 'cs-phone-num' }, svg);
    num.textContent = i === 0 ? '0%' : '42%';
  }

  // The stick, where it rests.
  const s = layout.stick;
  const base = svgEl('g', { class: `cs-phone-stick${stick === 'fixed' ? ' is-fixed' : ''}` }, svg);
  svgEl('circle', { cx: s.homeX, cy: s.homeY, r: s.baseSize / 2, class: 'cs-phone-base' }, base);
  svgEl('circle', { cx: s.homeX, cy: s.homeY, r: s.knob / 2, class: 'cs-phone-knob' }, base);
  if (stick === 'floating') {
    // The left half is all stick: a thumb anywhere there brings it.
    svgEl('rect', { x: safe.left + 4, y: STATUS_BOTTOM + 8, width: s.split - safe.left - 12, height: h - STATUS_BOTTOM - safe.bottom - 14, rx: 18, class: 'cs-phone-zone' }, svg);
  }

  for (const b of layout.buttons) {
    const g = svgEl('g', { class: `cs-phone-btn cs-phone-${b.id}` }, svg);
    svgEl('circle', { cx: b.x, cy: b.y, r: b.size / 2, fill: b.id === 'pause' ? '#0b1224' : `url(#cs-fill-${b.id})` }, g);
    const iconSize = b.size * (b.id === 'pause' ? 0.46 : 0.38);
    const icon = touchIcon(b.id);
    // Sized by attributes here, not by the overlay's own icon style.
    icon.setAttribute('class', 'cs-phone-icon');
    icon.setAttribute('x', String(b.x - iconSize / 2));
    icon.setAttribute('y', String(b.y - iconSize / 2 - (b.id === 'pause' ? 0 : b.size * 0.08)));
    icon.setAttribute('width', String(iconSize));
    icon.setAttribute('height', String(iconSize));
    icon.setAttribute('fill', b.id === 'pause' ? '#ffffff' : TOUCH_COLORS[b.id][2]);
    g.appendChild(icon);
    if (b.id !== 'pause') {
      const label = svgEl('text', { x: b.x, y: b.y + b.size * 0.28, 'text-anchor': 'middle', fill: TOUCH_COLORS[b.id][2], class: 'cs-phone-label' }, g);
      label.style.fontSize = `${13 * layout.scale}px`;
      label.textContent = TOUCH_LABELS[b.id];
    }
  }
  return svg;
}
