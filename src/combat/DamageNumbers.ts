import * as THREE from 'three';
import { POOL_DAMAGE_NUMBERS } from '../config';

/**
 * Floating damage numbers in the game's own lettering (Barlow Condensed,
 * heavy italic, dark outline). The ten digits are painted once into a small
 * atlas; each number is a few instanced quads that pop, rise away from the
 * fighter along the hit and fade, all from their age in the shader. One draw
 * call, no texture upload per hit. Size follows the camera distance so a
 * number is the same size on screen near or far, and grows with the hit's tier.
 */

const DIGITS_PER_NUMBER = 3;
const SLOTS = POOL_DAMAGE_NUMBERS * DIGITS_PER_NUMBER;
const CELL_W = 64;
const CELL_H = 96;
/** Glyph width as a share of its height (the atlas cell's shape). */
const GLYPH_ASPECT = CELL_W / CELL_H;
/** Advance between digits as a share of the glyph width (the italic digits overlap a little). */
const ADVANCE = 0.78;
const LIFE = 0.8;
// Keep a lane until the shader starts fading the previous number. Heavy
// follow-ups can land more than a third of a second after the first hit.
const STACK_WINDOW = LIFE * .7;
/** Number height as a share of the view height, by hit tier: a light hit's at least as big as the live game's. */
export const NUMBER_SCREEN_SHARE = [0.068, 0.071, 0.078, 0.09] as const;
/** How much bigger a number starts than it settles. */
export const NUMBER_POP = 1.45;
const FONT = 'italic 900 80px "Barlow Condensed", "Arial Narrow", sans-serif';

/**
 * Fills, chosen by colour as well as lightness so the figure parts from pale skies and dark caves alike: red on a
 * fighter (any player, as in the live game), orange on a mob or boss. Both differ from the backdrop behind them by
 * more than the live game's numbers on every stage, and the dark rim holds the edge.
 */
export const COLOR_ON_PLAYER = 0xff3838;
export const COLOR_ON_MOB = 0xff9a2e;
const COLOR_RINGOUT = 0xffd23e;
const OUTLINE = 0x1b2440;

const VERTEX = /* glsl */ `
uniform float uTime;
attribute vec4 iPos;   // x, y, birth, height
attribute vec4 iGlyph; // digit, offset (glyph widths), dirX, tier
attribute vec3 iColor;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;

void main() {
  float t = uTime - iPos.z;
  float age = t / ${LIFE.toFixed(2)};
  if (age < 0.0 || age > 1.0 || iPos.w <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // Pop in large, settle, then shrink a little as it fades.
  float pop = age < 0.12 ? mix(${NUMBER_POP.toFixed(2)}, 1.0, age / 0.12) : mix(1.0, 0.85, (age - 0.12) / 0.88);
  float h = iPos.w * pop;
  float w = h * ${GLYPH_ASPECT.toFixed(4)};
  // A steady rise: an eased one slows to a stop and reads as the number caught on whatever is above it.
  float rise = age * iPos.w * 1.6;
  vec2 p = vec2(iPos.x + iGlyph.z * iPos.w * 0.9 * age, iPos.y + rise);
  p.x += iGlyph.y * w * ${ADVANCE.toFixed(2)};
  vec2 world = p + position.xy * vec2(w, h);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.6, 1.0);
  float cell = iGlyph.x;
  vUv = vec2((cell + position.x + 0.5) / 10.0, position.y + 0.5);
  vAlpha = 1.0 - smoothstep(0.7, 1.0, age);
  vColor = iColor;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uOutline;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;

void main() {
  vec4 s = texture2D(uAtlas, vUv);
  float fill = s.r;
  float line = s.g;
  float a = max(fill, line) * vAlpha;
  if (a < 0.02) discard;
  vec3 col = mix(uOutline, vColor, fill / max(fill + line, 1e-3));
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}
`;

/** Red channel holds the digit fill, green its outline. */
function paintAtlas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (let d = 0; d < 10; d += 1) {
    const x = d * CELL_W + CELL_W / 2;
    const y = CELL_H / 2 + 4;
    ctx.lineWidth = 20;
    ctx.strokeStyle = '#00ff00';
    ctx.strokeText(String(d), x, y);
    ctx.fillStyle = '#ff0000';
    ctx.fillText(String(d), x, y);
  }
}

function quad(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
  ]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

export interface NumberSpawn {
  x: number;
  y: number;
  amount: number;
  tier: 0 | 1 | 2 | 3;
  /** Horizontal direction of the hit; the number drifts along it. */
  dirX: number;
  /** The victim is a fighter (any player), not a mob or boss. */
  onPlayer: boolean;
  /** View height at the fight plane right now (world units). */
  viewHeight: number;
}

export class DamageNumbers {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly texture: THREE.CanvasTexture;
  private readonly pos: Float32Array;
  private readonly glyph: Float32Array;
  private readonly color: Float32Array;
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private readonly tmp = new THREE.Color();
  private next = 0;
  private dirty = false;

  constructor(private readonly scene: THREE.Scene) {
    const canvas = document.createElement('canvas');
    canvas.width = CELL_W * 10;
    canvas.height = CELL_H;
    paintAtlas(canvas);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    // The lettering may still be loading at fight start: repaint once it is in.
    const fonts = (document as { fonts?: FontFaceSet }).fonts;
    fonts?.load?.(FONT, '0123456789').then(() => {
      paintAtlas(canvas);
      this.texture.needsUpdate = true;
    }, () => {});

    const g = quad();
    this.pos = new Float32Array(SLOTS * 4);
    this.glyph = new Float32Array(SLOTS * 4);
    this.color = new Float32Array(SLOTS * 3);
    for (let i = 0; i < SLOTS; i += 1) this.pos[i * 4 + 2] = -1e6;
    const pa = new THREE.InstancedBufferAttribute(this.pos, 4);
    const ga = new THREE.InstancedBufferAttribute(this.glyph, 4);
    const ca = new THREE.InstancedBufferAttribute(this.color, 3);
    this.attrs = [pa, ga, ca];
    for (const a of this.attrs) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', pa);
    g.setAttribute('iGlyph', ga);
    g.setAttribute('iColor', ca);
    g.instanceCount = SLOTS;
    const outline = new THREE.Color().setHex(OUTLINE, THREE.SRGBColorSpace);
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAtlas: { value: this.texture }, uOutline: { value: outline } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 50;
    scene.add(this.mesh);
  }

  /** Show `amount` over a hit at time `now`. Zero or less shows nothing. */
  spawn(n: NumberSpawn, now: number): void {
    const amount = Math.min(999, Math.round(n.amount));
    if (amount <= 0) return;
    const digits = amount >= 100 ? 3 : amount >= 10 ? 2 : 1;
    const height = n.viewHeight * NUMBER_SCREEN_SHARE[n.tier];
    const hex = n.tier === 3 ? COLOR_RINGOUT : n.onPlayer ? COLOR_ON_PLAYER : COLOR_ON_MOB;
    this.tmp.setHex(hex, THREE.SRGBColorSpace);
    const drift = n.dirX > 0.2 ? 1 : n.dirX < -0.2 ? -1 : 0;
    // Compare on the same clock as the float32 birth attribute. Rounding
    // up by a fraction of a tick must not hide another hit from this frame.
    const birth = Math.fround(now);
    const nearX = n.viewHeight * .10;
    const nearY = n.viewHeight * .17;
    let x = n.x;
    let y = n.y;
    // Recent numbers near the same hit already occupy their original position.
    // Try alternating sides so a swing and its projectile can be read together.
    for (let lane = 0; lane < 5; lane++) {
      x = n.x + Math.ceil(lane / 2) * (lane % 2 === 1 ? -nearX : nearX);
      y = n.y + Math.ceil(lane / 2) * height * .55;
      let occupied = false;
      for (let i = 0; i < this.pos.length; i += 4) {
        const age = birth - this.pos[i + 2]!;
        if (age >= 0 && age < STACK_WINDOW
          && Math.abs(this.pos[i]! - x) < nearX * .97
          && Math.abs(this.pos[i + 1]! - y) < nearY) {
          occupied = true;
          break;
        }
      }
      if (!occupied) break;
    }
    let value = amount;
    for (let k = 0; k < digits; k += 1) {
      const i = this.next;
      this.next = (this.next + 1) % SLOTS;
      const digit = value % 10;
      value = Math.floor(value / 10);
      const o = i * 4;
      this.pos[o] = x;
      this.pos[o + 1] = y;
      this.pos[o + 2] = birth;
      this.pos[o + 3] = height;
      this.glyph[o] = digit;
      this.glyph[o + 1] = (digits - 1) / 2 - k;
      this.glyph[o + 2] = drift;
      this.glyph[o + 3] = n.tier;
      this.color[i * 3] = this.tmp.r;
      this.color[i * 3 + 1] = this.tmp.g;
      this.color[i * 3 + 2] = this.tmp.b;
    }
    this.dirty = true;
  }

  update(now: number): void {
    this.mesh.material.uniforms.uTime!.value = now;
    if (!this.dirty) return;
    for (const a of this.attrs) a.needsUpdate = true;
    this.dirty = false;
  }

  /** How many digits are on screen at `now`. */
  liveDigits(now: number): number {
    let n = 0;
    for (let i = 0; i < SLOTS; i += 1) {
      const age = Math.fround(now) - this.pos[i * 4 + 2]!;
      if (age >= 0 && age <= LIFE) n += 1;
    }
    return n;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
  }
}
