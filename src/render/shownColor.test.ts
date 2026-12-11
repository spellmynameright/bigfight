import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SLOT_COLORS, TEAM_COLORS } from '../ui/hud/readouts';
import { acesFilmic, SHOWN_CHANNEL_MAX, SHOWN_GLSL, SHOWN_LUMINANCE_MAX, SHOWN_UNIFORMS, setShownTier, shownHigh } from './shownColor';

const EXPOSURE = 1.08;
const encode = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
const reach = encode(SHOWN_CHANNEL_MAX);

/** Every colour a burst or confetti piece writes, as the shaders build them: the winner's colour mixed toward white, the stars, the ink. */
function written(): Array<[string, number[]]> {
  const out: Array<[string, number[]]> = [];
  const winners = [...Object.values(SLOT_COLORS), ...Object.values(TEAM_COLORS), '#ffd84d'];
  for (const hex of winners) {
    const c = new THREE.Color().setStyle(hex, THREE.SRGBColorSpace);
    for (const white of [0, 0.28, 0.5, 0.78]) {
      out.push([`${hex} +${white} white`, [c.r, c.g, c.b].map((k) => k + (1 - k) * white)]);
    }
  }
  const star = new THREE.Color().setHex(0xffe07a, THREE.SRGBColorSpace);
  const ink = new THREE.Color().setHex(0x0b1224, THREE.SRGBColorSpace);
  out.push(['star', [star.r, star.g, star.b]], ['ink', [ink.r, ink.g, ink.b]]);
  return out;
}

test('on the high tier a burst colour comes out of the tone map as the mobile tier shows it, and never glows', () => {
  const colours = written();
  assert.ok(colours.length > 20);
  const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
  let exact = 0;
  for (const [name, c] of colours) {
    const want = c.map((k) => Math.min(k, reach));
    const u = shownHigh(c, EXPOSURE);
    const kept = acesFilmic(u, EXPOSURE).map(encode);
    const washed = acesFilmic(c, EXPOSURE).map(encode);
    if (kept.every((k, i) => Math.abs(k - want[i]!) <= 3 / 255)) exact += 1;
    // Past what ACES can reach (the purest blues) or what stays under the glow, it is still never further off than written straight.
    assert.ok(dist(kept, want) <= dist(washed, want) + 2 / 255,
      `${name}: ${kept.map((k) => Math.round(k * 255))} against ${want.map((k) => Math.round(k * 255))}`);
    const l = 0.2126 * u[0] + 0.7152 * u[1] + 0.0722 * u[2];
    assert.ok(l <= SHOWN_LUMINANCE_MAX + 1e-9, `${name} would glow: luminance ${l.toFixed(3)}`);
  }
  assert.ok(exact >= colours.length * 2 / 3, `${exact} of ${colours.length} within 3 of 255`);
});

test('written straight to the HDR target, the same colours wash out (what this undoes)', () => {
  const blue = new THREE.Color().setStyle(SLOT_COLORS[0]!, THREE.SRGBColorSpace);
  const ray = [blue.r, blue.g, blue.b].map((k) => k + (1 - k) * 0.28);
  const washed = acesFilmic(ray, EXPOSURE).map(encode);
  const kept = acesFilmic(shownHigh(ray, EXPOSURE), EXPOSURE).map(encode);
  const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
  assert.ok(spread(kept) > spread(washed) + 0.15, `kept ${spread(kept).toFixed(2)} against washed ${spread(washed).toFixed(2)}`);
});

test('the renderer switches the shared uniforms with the tier', () => {
  setShownTier(true, EXPOSURE);
  assert.equal(SHOWN_UNIFORMS.uShownHigh.value, 1);
  assert.equal(SHOWN_UNIFORMS.uShownExposure.value, EXPOSURE);
  setShownTier(false, EXPOSURE);
  assert.equal(SHOWN_UNIFORMS.uShownHigh.value, 0);
  assert.match(SHOWN_GLSL, /vec3 shown\(vec3 c\)/);
});

test('the winner\'s burst and the confetti run their colour through shown() on the shared tier switch', async () => {
  const { WinnerBurst } = await import('../show/winnerBurst');
  const { Confetti } = await import('../show/confetti');
  const scene = new THREE.Scene();
  const burst = new WinnerBurst(scene);
  const confetti = new Confetti(scene);
  for (const [name, material] of [['burst', burst.mesh.material], ['confetti', confetti.points.material]] as const) {
    assert.equal(material.uniforms.uShownHigh, SHOWN_UNIFORMS.uShownHigh, `${name} follows the renderer's tier`);
    assert.equal(material.uniforms.uShownExposure, SHOWN_UNIFORMS.uShownExposure, `${name} follows its exposure`);
    assert.match(material.fragmentShader, /gl_FragColor = vec4\(shown\(/, `${name} writes its colour through shown()`);
  }
  burst.dispose();
  confetti.dispose();
});
