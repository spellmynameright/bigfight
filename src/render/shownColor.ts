/**
 * The same colour on both tiers for show shaders that write their colour
 * straight out (no tone mapping or colour space chunks).
 *
 * On the mobile tier such a shader's value lands on the canvas as it is, so
 * the value IS the colour seen. On the high tier it lands in the linear HDR
 * target, and the final pass then tone maps (ACES) and encodes it, which
 * turns a bold colour into a pale wash. `shown()` gives, on the high tier, the
 * linear value that comes out of that pass as the colour the mobile tier
 * shows; on the mobile tier it changes nothing.
 *
 * ACES cannot reach the very top of a channel, so targets are held a little
 * under it first, and the result is kept under the bloom threshold so a
 * burst never glows.
 */

/** three's ACES fit: scene-linear sRGB to its working space (row-major). */
const ACES_IN: readonly number[][] = [
  [0.59719, 0.35458, 0.04823],
  [0.076, 0.90834, 0.01566],
  [0.0284, 0.13383, 0.83777],
];
/** And back out to linear sRGB (row-major). */
const ACES_OUT: readonly number[][] = [
  [1.60475, -0.53108, -0.07367],
  [-0.10208, 1.10813, -0.00605],
  [-0.00327, -0.07276, 1.07602],
];
/** The most any target channel asks of the tone curve, in linear light. */
export const SHOWN_CHANNEL_MAX = 0.85;
/** The brightest the written value may be: under bloom's 1.0, so nothing shown this way glows. */
export const SHOWN_LUMINANCE_MAX = 0.95;
const LUMA = [0.2126, 0.7152, 0.0722] as const;

function invert(m: readonly number[][]): number[][] {
  const [a, b, c] = m[0]!;
  const [d, e, f] = m[1]!;
  const [g, h, i] = m[2]!;
  const A = e! * i! - f! * h!;
  const B = -(d! * i! - f! * g!);
  const C = d! * h! - e! * g!;
  const det = a! * A + b! * B + c! * C;
  return [
    [A / det, -(b! * i! - c! * h!) / det, (b! * f! - c! * e!) / det],
    [B / det, (a! * i! - c! * g!) / det, -(a! * f! - c! * d!) / det],
    [C / det, -(a! * h! - b! * g!) / det, (a! * e! - b! * d!) / det],
  ];
}

const IN_INV = invert(ACES_IN);
const OUT_INV = invert(ACES_OUT);

type Vec3 = [number, number, number];

function mul(m: readonly number[][], v: readonly number[]): Vec3 {
  return [0, 1, 2].map((r) => m[r]![0]! * v[0]! + m[r]![1]! * v[1]! + m[r]![2]! * v[2]!) as Vec3;
}

function fit(v: number): number {
  return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
}

/** The inverse of `fit` on 0..1 (the larger root of its quadratic). */
function unfit(y: number): number {
  const a = 1 - 0.983729 * y;
  const b = 0.0245786 - 0.432951 * y;
  const c = -(0.000090537 + 0.238081 * y);
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

function toLinear(s: number): number {
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** three's `ACESFilmicToneMapping` (for tests): scene-linear in, display-linear out. */
export function acesFilmic(c: readonly number[], exposure: number): Vec3 {
  const x = mul(ACES_IN, c.map((k) => (k * exposure) / 0.6));
  return mul(ACES_OUT, x.map(fit)).map((k) => Math.min(Math.max(k, 0), 1)) as Vec3;
}

/** What `shown()` writes on the high tier for a value the mobile tier shows as `c` (0..1 code values). */
export function shownHigh(c: readonly number[], exposure: number): Vec3 {
  const target = c.map((k) => Math.min(toLinear(Math.min(Math.max(k, 0), 1)), SHOWN_CHANNEL_MAX));
  const x = mul(OUT_INV, target).map((k) => unfit(Math.min(Math.max(k, 0), 0.98)));
  const u = mul(IN_INV, x).map((k) => Math.max((k * 0.6) / exposure, 0)) as Vec3;
  const l = LUMA[0] * u[0] + LUMA[1] * u[1] + LUMA[2] * u[2];
  return l > SHOWN_LUMINANCE_MAX ? (u.map((k) => (k * SHOWN_LUMINANCE_MAX) / l) as Vec3) : u;
}

/** Shared by every shader that uses `shown()`; the renderer sets it with the tier. */
export const SHOWN_UNIFORMS = {
  uShownHigh: { value: 0 },
  uShownExposure: { value: 1 },
};

/** Called by the renderer when the tier or the exposure changes. */
export function setShownTier(postChain: boolean, exposure: number): void {
  SHOWN_UNIFORMS.uShownHigh.value = postChain ? 1 : 0;
  SHOWN_UNIFORMS.uShownExposure.value = exposure;
}

/** A GLSL mat3 from a row-major matrix (GLSL takes columns). */
function glslMat(m: readonly number[][]): string {
  const col = (j: number) => `vec3(${m[0]![j]!.toFixed(7)}, ${m[1]![j]!.toFixed(7)}, ${m[2]![j]!.toFixed(7)})`;
  return `mat3(${col(0)}, ${col(1)}, ${col(2)})`;
}

/** Declares the uniforms and `vec3 shown(vec3 c)`: the same steps as `shownHigh`. */
export const SHOWN_GLSL = /* glsl */ `
uniform float uShownHigh;
uniform float uShownExposure;
vec3 shown(vec3 c) {
  if (uShownHigh < 0.5) return c;
  c = clamp(c, 0.0, 1.0);
  vec3 lin = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
  vec3 x = clamp(${glslMat(OUT_INV)} * min(lin, vec3(${SHOWN_CHANNEL_MAX.toFixed(3)})), 0.0, 0.98);
  vec3 qa = 1.0 - 0.983729 * x;
  vec3 qb = 0.0245786 - 0.432951 * x;
  vec3 qc = -(0.000090537 + 0.238081 * x);
  vec3 v = (-qb + sqrt(qb * qb - 4.0 * qa * qc)) / (2.0 * qa);
  vec3 u = max(${glslMat(IN_INV)} * v * (0.6 / uShownExposure), 0.0);
  float l = dot(u, vec3(${LUMA.join(', ')}));
  return l > ${SHOWN_LUMINANCE_MAX.toFixed(3)} ? u * (${SHOWN_LUMINANCE_MAX.toFixed(3)} / l) : u;
}
`;
