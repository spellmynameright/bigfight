/**
 * The high tier's frame: the scene renders into a half-float, multisampled
 * target in scene-linear light; bloom picks out what is brighter than 1.0
 * (glowing effects, never ordinary paint) and adds its glow back in; the
 * cast's lights get a glow of their own, tight and in their own colour,
 * that lands in full on the world around them and only faintly on the cast's
 * paint and ink, so a glowing body never covers its own eyes and mouth. One
 * final pass darkens the corners, tone maps, grades for the stage and writes
 * sRGB to the canvas. Bloom and glow blur at half resolution.
 *
 * The scene target's alpha carries the marks the cast writes while it draws
 * here (`castHdr`, see `castFinish.ts`): 0 for a light, `GLOW_ON_PAINT` for
 * paint and ink, 1 for everything else; it is the share of the glow each
 * pixel takes. The bloom's own blend leaves the alpha alone.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BLOOM_RADIUS, BLOOM_STRENGTH, BLOOM_THRESHOLD } from '../config';
import { applyGrade, makeFinalMaterial, NEUTRAL_GRADE, vignetteAspect, type Grade } from './grade';
import { castLight, GLOW_GAIN, GLOW_ON_PAINT, GLOW_SPREAD } from './castFinish';
import { ARENA_PRESENTATION } from './presentation';

/** Only light brighter than this blooms. Ordinary surfaces are capped at 1.0. */
export const BLOOM_LUMINANCE = ARENA_PRESENTATION ? 1.0 : BLOOM_THRESHOLD;

const QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

/** The cast's lights, picked out of the scene by their mark (an alpha under `GLOW_ON_PAINT`), at the glow's gain. */
export const GLOW_SOURCE = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float glowGain;
varying vec2 vUv;
void main() {
  vec4 texel = texture2D( tDiffuse, vUv );
  gl_FragColor = vec4( texel.rgb * clamp( 1.0 - texel.a / ${GLOW_ON_PAINT.toFixed(4)}, 0.0, 1.0 ) * glowGain, 1.0 );
}`;

/** One direction of a 9-tap Gaussian blur. */
const GLOW_BLUR = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 glowStep;
uniform float glowWeights[ 5 ];
varying vec2 vUv;
void main() {
  vec3 sum = texture2D( tDiffuse, vUv ).rgb * glowWeights[ 0 ];
  for ( int i = 1; i < 5; i ++ ) {
    vec2 offset = glowStep * float( i );
    sum += ( texture2D( tDiffuse, vUv + offset ).rgb + texture2D( tDiffuse, vUv - offset ).rgb ) * glowWeights[ i ];
  }
  gl_FragColor = vec4( sum, 1.0 );
}`;

/** The glow added to the scene: the blend multiplies it by the mark already in the scene's alpha. */
const GLOW_ADD = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4( texture2D( tDiffuse, vUv ).rgb, 1.0 );
}`;

/** Taps sit this many standard deviations apart, so the nine reach two deviations each way. */
export const GLOW_TAP = 0.5;

/** Normalised weights of the 9-tap Gaussian (centre first), taps `GLOW_TAP` deviations apart. */
export function glowWeights(): number[] {
  const raw = [0, 1, 2, 3, 4].map((i) => Math.exp(-((i * GLOW_TAP) ** 2) / 2));
  const total = raw[0]! + 2 * (raw[1]! + raw[2]! + raw[3]! + raw[4]!);
  return raw.map((w) => w / total);
}

/** MSAA samples on the scene target; the full-screen passes are not multisampled. */
const SCENE_SAMPLES = 4;

/** What the chain needs from the renderer, so it can be exercised without a GPU. */
export type ChainRenderer = Pick<THREE.WebGLRenderer,
  'getDrawingBufferSize' | 'setRenderTarget' | 'render' | 'toneMappingExposure' | 'autoClear'>;

export class Bloom {
  readonly sceneTarget: THREE.WebGLRenderTarget;
  readonly bloomPass: UnrealBloomPass;
  /** The cast's lights' own glow: picked out, blurred both ways at half size, then added by the mark. */
  readonly glowGain: THREE.IUniform<number> = { value: GLOW_GAIN };
  private readonly glowTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly glowSource: THREE.ShaderMaterial;
  private readonly glowBlur: THREE.ShaderMaterial;
  private readonly glowAdd: THREE.ShaderMaterial;
  private readonly glowQuad: FullScreenQuad;
  readonly finalMaterial: THREE.RawShaderMaterial;
  private readonly finalQuad: FullScreenQuad;
  private readonly size = new THREE.Vector2();

  constructor(
    private readonly renderer: ChainRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    renderer.getDrawingBufferSize(this.size);
    this.sceneTarget = new THREE.WebGLRenderTarget(this.size.x, this.size.y, {
      type: THREE.HalfFloatType,
      samples: SCENE_SAMPLES,
    });
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.size.x * 0.5, this.size.y * 0.5),
      ARENA_PRESENTATION ? 0.18 : BLOOM_STRENGTH, ARENA_PRESENTATION ? 0.35 : BLOOM_RADIUS, BLOOM_LUMINANCE);
    // The bloom adds its colour and leaves the scene's alpha (the cast's marks) as it was.
    Object.assign(this.bloomPass.blendMaterial, {
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    const half = { type: THREE.HalfFloatType, depthBuffer: false } as const;
    this.glowTargets = [new THREE.WebGLRenderTarget(1, 1, half), new THREE.WebGLRenderTarget(1, 1, half)];
    this.glowSource = new THREE.ShaderMaterial({
      name: 'CastGlowSource', uniforms: { tDiffuse: { value: null }, glowGain: this.glowGain },
      vertexShader: QUAD_VERTEX, fragmentShader: GLOW_SOURCE, depthTest: false, depthWrite: false,
    });
    this.glowBlur = new THREE.ShaderMaterial({
      name: 'CastGlowBlur', uniforms: { tDiffuse: { value: null }, glowStep: { value: new THREE.Vector2() }, glowWeights: { value: glowWeights() } },
      vertexShader: QUAD_VERTEX, fragmentShader: GLOW_BLUR, depthTest: false, depthWrite: false,
    });
    // Added in proportion to the scene's alpha: the full glow on the world, `GLOW_ON_PAINT` of it on the cast.
    this.glowAdd = new THREE.ShaderMaterial({
      name: 'CastGlowAdd', uniforms: { tDiffuse: { value: null } },
      vertexShader: QUAD_VERTEX, fragmentShader: GLOW_ADD, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.glowQuad = new FullScreenQuad(this.glowSource);
    this.finalMaterial = makeFinalMaterial();
    this.finalQuad = new FullScreenQuad(this.finalMaterial);
    this.setGrade(NEUTRAL_GRADE);
    this.setSize();
  }

  setGrade(grade: Grade): void {
    applyGrade(this.finalMaterial, grade);
  }

  render(): void {
    const renderer = this.renderer;
    renderer.setRenderTarget(this.sceneTarget);
    castLight.castHdr.value = 1;
    try {
      renderer.render(this.scene, this.camera);
    } finally {
      castLight.castHdr.value = 0;
    }
    const three = renderer as THREE.WebGLRenderer;
    const [glowA, glowB] = this.glowTargets;
    const glowOn = ARENA_PRESENTATION && this.glowGain.value > 0;
    if (glowOn) this.glowPass(this.glowSource, this.sceneTarget.texture, glowA);
    this.bloomPass.render(three, null as never, this.sceneTarget, 0, false);
    if (glowOn) {
      const step = this.glowBlur.uniforms.glowStep!.value as THREE.Vector2;
      const tap = GLOW_SPREAD * GLOW_TAP;
      step.set(tap / glowA.width, 0);
      this.glowPass(this.glowBlur, glowA.texture, glowB);
      step.set(0, tap / glowA.height);
      this.glowPass(this.glowBlur, glowB.texture, glowA);
      // Onto the scene as it is: no clear first.
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      this.glowPass(this.glowAdd, glowA.texture, this.sceneTarget);
      renderer.autoClear = autoClear;
    }
    const uniforms = this.finalMaterial.uniforms;
    uniforms.tDiffuse!.value = this.sceneTarget.texture;
    uniforms.toneMappingExposure!.value = renderer.toneMappingExposure;
    renderer.setRenderTarget(null);
    this.finalQuad.render(renderer as THREE.WebGLRenderer);
  }

  private glowPass(material: THREE.ShaderMaterial, source: THREE.Texture, target: THREE.WebGLRenderTarget): void {
    material.uniforms.tDiffuse!.value = source;
    this.glowQuad.material = material;
    this.renderer.setRenderTarget(target);
    this.glowQuad.render(this.renderer as THREE.WebGLRenderer);
  }

  /** Follow the drawing buffer (call after the renderer is resized). */
  setSize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    this.sceneTarget.setSize(this.size.x, this.size.y);
    this.bloomPass.setSize(this.size.x * 0.5, this.size.y * 0.5);
    for (const target of this.glowTargets) target.setSize(Math.max(1, Math.round(this.size.x * 0.5)), Math.max(1, Math.round(this.size.y * 0.5)));
    vignetteAspect(this.size.x, this.size.y, this.finalMaterial.uniforms.gradeAspect!.value);
  }

  /** Free every GPU target and program the chain owns. */
  dispose(): void {
    this.sceneTarget.dispose();
    this.bloomPass.dispose();
    for (const target of this.glowTargets) target.dispose();
    this.glowSource.dispose();
    this.glowBlur.dispose();
    this.glowAdd.dispose();
    this.glowQuad.dispose();
    this.finalMaterial.dispose();
    this.finalQuad.dispose();
  }
}
