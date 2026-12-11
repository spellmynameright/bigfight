import * as THREE from 'three';
import { finishCast, standardSurface } from './castFinish';
import { ARENA_PRESENTATION, applyToonPresentation, releaseLuminanceExclusion } from './presentation';

/**
 * Shared cartoon shading. Stage pieces and scenery read their direct light
 * through the stepped ramp below; the cast (fighters, enemies, bosses,
 * sidekicks, weapons, pick-ups) takes the cast finish from `castFinish.ts`.
 */

/**
 * Ramp texels across N·L from -1 (left) to +1 (right). Four bands: core
 * shadow, terminator, half lit, lit. Sixteen texels place the band edges
 * where they read best on rounded shapes; `NearestFilter` keeps the edges
 * hard. The shadow band keeps the old smooth ramp's floor, so faces turned
 * away from the key (platform undersides) stay as readable as before.
 */
export const TOON_BANDS: readonly number[] = [
  0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23,
  0.45, 0.45,
  0.7, 0.7, 0.7,
  1, 1, 1, 1,
];
const CLASSIC_BANDS: readonly number[] = [165 / 255, 220 / 255, 1];

let ramp: THREE.DataTexture | null = null;

export function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const bands = ARENA_PRESENTATION ? TOON_BANDS : CLASSIC_BANDS;
  const data = new Uint8Array(bands.length * 4);
  bands.forEach((value, index) => {
    const byte = Math.round(value * 255);
    data.set([byte, byte, byte, 255], index * 4);
  });
  ramp = new THREE.DataTexture(data, bands.length, 1, THREE.RGBAFormat);
  // A ramp is a lookup table, not a picture: no filtering between bands, no
  // colour conversion, no mipmaps.
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.colorSpace = THREE.NoColorSpace;
  ramp.needsUpdate = true;
  return ramp;
}

/** New toon material in the shared ramp. Caller owns disposal. */
export function makeToonMaterial(color: number): THREE.MeshToonMaterial {
  const material = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp() });
  applyToonPresentation(material);
  return material;
}

/**
 * Gives a cast PBR surface (the approved fighters, enemies, bosses and
 * sidekicks) the cast finish: three hard bands with the lit band in the part's
 * own colour, a highlight and rim from its metalness and roughness, and its
 * emissive parts drawn as lights. See `castFinish.ts`. The colour stays the
 * builder's; everything else is uniforms, so the cast shares its programs.
 */
export function applyToonRamp(material: THREE.MeshStandardMaterial): void {
  if (!ARENA_PRESENTATION) return;
  releaseLuminanceExclusion(material);
  finishCast(material, standardSurface(material));
}
