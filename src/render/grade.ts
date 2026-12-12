/**
 * The high tier's final pass: one full-screen shader that darkens the
 * corners, tone maps the scene-linear image (bloom already added) and applies
 * a gentle colour grade per stage theme, then writes sRGB. Every input is
 * fixed for a whole fight, so nothing in this pass can flash.
 */
import * as THREE from 'three';
import type { StageTheme } from '../data/types';

export interface Grade {
  /** Per-channel gain after tone mapping. */
  tint: readonly [number, number, number];
  saturation: number;
  contrast: number;
  /** How much the corners darken, 0 to 1. */
  vignette: number;
}

/** Menus and anything without a stage: no colour shift. */
export const NEUTRAL_GRADE: Grade = { tint: [1, 1, 1], saturation: 1, contrast: 1, vignette: 0.16 };

export const THEME_GRADES: Readonly<Record<StageTheme, Grade>> = {
  kiteport: { tint: [0.98, 1.02, 1.01], saturation: 1.04, contrast: 1.02, vignette: 0.21 },
  clockgarden: { tint: [1.03, 0.99, 0.99], saturation: 1.02, contrast: 1.03, vignette: 0.23 },
  moonspire: { tint: [0.97, 1.0, 1.04], saturation: 1.05, contrast: 1.03, vignette: 0.26 },
  rooftop: { tint: [1.0, 0.99, 1.02], saturation: 1.06, contrast: 1.03, vignette: 0.22 },
  cavern: { tint: [0.97, 1.0, 1.04], saturation: 1.04, contrast: 1.05, vignette: 0.26 },
  graveyard: { tint: [0.98, 0.98, 1.04], saturation: 0.97, contrast: 1.05, vignette: 0.26 },
  ghostship: { tint: [0.97, 1.0, 1.03], saturation: 0.99, contrast: 1.04, vignette: 0.24 },
  peak: { tint: [1.0, 1.0, 1.02], saturation: 1.03, contrast: 1.02, vignette: 0.2 },
  finale: { tint: [1.03, 0.99, 1.0], saturation: 1.08, contrast: 1.04, vignette: 0.24 },
  volcano: { tint: [1.04, 0.99, 0.96], saturation: 1.05, contrast: 1.04, vignette: 0.24 },
  ice: { tint: [0.97, 1.0, 1.04], saturation: 1.02, contrast: 1.02, vignette: 0.2 },
};

export function gradeFor(theme: StageTheme | null): Grade {
  return theme ? THEME_GRADES[theme] : NEUTRAL_GRADE;
}

export const FINAL_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform vec3 gradeTint;
  uniform float gradeSaturation;
  uniform float gradeContrast;
  uniform float gradeVignette;
  uniform vec2 gradeAspect;
  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>
  varying vec2 vUv;

  void main() {
    vec3 color = texture2D( tDiffuse, vUv ).rgb;
    // 1. Vignette, in scene-linear light: a soft, fixed darkening of the corners.
    // gradeAspect scales the frame so a corner is 1.0 from the centre at any aspect ratio.
    float fromCenter = length( ( vUv - 0.5 ) * gradeAspect );
    color *= 1.0 - gradeVignette * smoothstep( 0.55, 1.15, fromCenter );
    // 2. Tone map once, after bloom, and encode for the display.
    color = ACESFilmicToneMapping( color );
    color = sRGBTransferOETF( vec4( color, 1.0 ) ).rgb;
    // 3. Grade the encoded image, where mid grey is 0.5, so contrast never crushes the darks.
    float luma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
    color = mix( vec3( luma ), color, gradeSaturation );
    color = ( color - 0.5 ) * gradeContrast + 0.5;
    color = clamp( color * gradeTint, 0.0, 1.0 );
    // 4. A little dither so the dark corners do not band.
    float noise = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    gl_FragColor = vec4( color + ( noise - 0.5 ) / 255.0, 1.0 );
  }
`;

const FINAL_VERTEX = /* glsl */ `
  precision highp float;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  attribute vec3 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  }
`;

export function makeFinalMaterial(): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({
    name: 'FinalGrade',
    uniforms: {
      tDiffuse: { value: null },
      toneMappingExposure: { value: 1 },
      gradeTint: { value: new THREE.Vector3(1, 1, 1) },
      gradeSaturation: { value: 1 },
      gradeContrast: { value: 1 },
      gradeVignette: { value: NEUTRAL_GRADE.vignette },
      gradeAspect: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: FINAL_VERTEX,
    fragmentShader: FINAL_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
}

/** Uniform that makes the frame's corner 1.0 from its centre. */
export function vignetteAspect(width: number, height: number, target = new THREE.Vector2()): THREE.Vector2 {
  const aspect = width / Math.max(1, height);
  return target.set(aspect, 1).multiplyScalar(2 / Math.hypot(aspect, 1));
}

export function applyGrade(material: THREE.RawShaderMaterial, grade: Grade): void {
  const u = material.uniforms;
  u.gradeTint!.value.set(...grade.tint);
  u.gradeSaturation!.value = grade.saturation;
  u.gradeContrast!.value = grade.contrast;
  u.gradeVignette!.value = grade.vignette;
}
