import { el } from './dom';

/** Key-cap tokens that are mouse buttons rather than keyboard keys. */
const MOUSE_CAPS: Record<string, { side: 'left' | 'right'; label: string }> = {
  LMB: { side: 'left', label: 'LEFT CLICK' },
  RMB: { side: 'right', label: 'RIGHT CLICK' },
};

/**
 * Gamepad caps by standard-mapping position. Face buttons are drawn as the
 * coloured letters most pads print (bottom A green, right B red, left X blue,
 * top Y yellow); the spoken label names the position, which every brand of
 * pad shares.
 */
const PAD_FACES: Record<string, { letter: string; label: string }> = {
  PAD_A: { letter: 'A', label: 'bottom button' },
  PAD_B: { letter: 'B', label: 'right button' },
  PAD_X: { letter: 'X', label: 'left button' },
  PAD_Y: { letter: 'Y', label: 'top button' },
};
const PAD_SHAPES: Record<string, { label: string; text?: string }> = {
  PAD_STICK: { label: 'left stick' },
  PAD_DPAD: { label: 'arrow pad' },
  PAD_START: { label: 'start button', text: 'START' },
  PAD_RT: { label: 'right trigger', text: 'RT' },
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * One key cap: a keyboard key ("SPACE", "E"), a mouse button ("LMB" / "RMB")
 * drawn as a little mouse with that button lit, or a gamepad control
 * ("PAD_A", "PAD_STICK", ...). `compact` drops the mouse button's words (the
 * HUD legend), keeping the picture.
 */
export function keyCap(token: string, parent: HTMLElement, compact = false): HTMLElement {
  const face = PAD_FACES[token];
  if (face) {
    const cap = el('kbd', `bf-kbd bf-pad bf-pad-face bf-pad-${face.letter.toLowerCase()}`, parent);
    cap.textContent = face.letter;
    cap.setAttribute('aria-label', face.label);
    return cap;
  }
  const shape = PAD_SHAPES[token];
  if (shape) {
    const cap = el('kbd', `bf-kbd bf-pad bf-pad-shape`, parent);
    cap.setAttribute('aria-label', shape.label);
    if (shape.text) cap.textContent = shape.text;
    else cap.appendChild(token === 'PAD_STICK' ? stickGlyph() : dpadGlyph());
    return cap;
  }
  const mouse = MOUSE_CAPS[token];
  const cap = el('kbd', mouse ? 'bf-kbd bf-kbd-mouse' : 'bf-kbd', parent);
  if (!mouse) {
    cap.textContent = token;
    return cap;
  }
  cap.setAttribute('aria-label', mouse.label.toLowerCase());
  cap.appendChild(mouseGlyph(mouse.side));
  if (!compact) el('span', '', cap).textContent = mouse.label;
  return cap;
}

/** A mouse outline with one button filled in. */
function mouseGlyph(side: 'left' | 'right'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 22');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('bf-mouse-glyph');
  const hot = document.createElementNS(SVG_NS, 'path');
  hot.setAttribute('d', side === 'left' ? 'M8 1.5A6.5 6.5 0 0 0 1.5 8V9.5H8Z' : 'M8 1.5A6.5 6.5 0 0 1 14.5 8V9.5H8Z');
  hot.setAttribute('class', 'bf-mouse-hot');
  const body = document.createElementNS(SVG_NS, 'rect');
  body.setAttribute('x', '1.5');
  body.setAttribute('y', '1.5');
  body.setAttribute('width', '13');
  body.setAttribute('height', '19');
  body.setAttribute('rx', '6.5');
  body.setAttribute('class', 'bf-mouse-body');
  const seam = document.createElementNS(SVG_NS, 'path');
  seam.setAttribute('d', 'M8 1.5V9.5M1.5 9.5H14.5');
  seam.setAttribute('class', 'bf-mouse-body');
  svg.append(hot, body, seam);
  return svg;
}

/** A thumbstick seen from above. */
function stickGlyph(): SVGSVGElement {
  const svg = glyph('0 0 20 20');
  svg.append(shape('circle', { cx: '10', cy: '10', r: '8.2', class: 'bf-pad-line' }));
  svg.append(shape('circle', { cx: '10', cy: '10', r: '4.4', class: 'bf-pad-fill' }));
  return svg;
}

/** A plus-shaped arrow pad. */
function dpadGlyph(): SVGSVGElement {
  const svg = glyph('0 0 20 20');
  svg.append(shape('path', { d: 'M7.2 1.5h5.6v5.7h5.7v5.6h-5.7v5.7H7.2v-5.7H1.5V7.2h5.7z', class: 'bf-pad-fill' }));
  return svg;
}

function glyph(viewBox: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('bf-pad-glyph');
  return svg;
}

function shape(tag: string, attrs: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}
