import * as THREE from 'three';
import { ARENA_PRESENTATION, applyToonPresentation } from './presentation';

/**
 * Shared cartoon shading. Every toon material and every fighter, enemy and
 * boss surface reads its direct light through the same stepped ramp, so the
 * whole cast shades in the same few flat bands.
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

const DIRECT_DIFFUSE = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );';
const toonedStandard = new WeakSet<THREE.MeshStandardMaterial>();

/**
 * Shade a PBR surface's direct light through the shared ramp. The lit colour,
 * the image-based fill and the specular highlight stay as authored; only the
 * diffuse falloff of each light becomes stepped. The ramp is bound as a
 * uniform, so every patched material shares one program per variant.
 */
export function applyToonRamp(material: THREE.MeshStandardMaterial): void {
  if (!ARENA_PRESENTATION || toonedStandard.has(material)) return;
  toonedStandard.add(material);
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey.bind(material);
  const baseKey = previousKey();
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.uniforms.toonRampMap = { value: toonRamp() };
    shader.fragmentShader = toonRampFragment(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => `${baseKey}:toon-ramp-v1`;
  material.needsUpdate = true;
}

/** The fragment shader rewrite behind `applyToonRamp`, exposed for tests. */
export function toonRampFragment(fragmentShader: string): string {
  return fragmentShader
    .replace('#include <common>', '#include <common>\nuniform sampler2D toonRampMap;')
    .replace('#include <lights_fragment_begin>', `
      #undef RE_Direct
      #define RE_Direct RE_Direct_Toon
      #include <lights_fragment_begin>`)
    .replace('void main() {', `
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
  vec3 irradiance = dotNL * directLight.color;
  reflectedLight.directSpecular += irradiance * BRDF_GGX_Multiscatter( directLight.direction, geometryViewDir, geometryNormal, material );
  float band = texture2D( toonRampMap, vec2( dot( geometryNormal, directLight.direction ) * 0.5 + 0.5, 0.5 ) ).r;
  ${DIRECT_DIFFUSE.replace('irradiance', 'band * directLight.color')}
}
void main() {`);
}
