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
import { castLight, GLOW_GAIN, GLOW_ON_PAINT, GLOW_SPREAD, HALO_GAIN, HALO_SPREAD, SHIELD_MARK } from './castFinish';
import { overlayRoots } from './overlay';
import { ARENA_PRESENTATION } from './presentation';

/**
 * The camera layer the chain moves the fight presentation's own see-through marks to while the scene draws, so
 * they draw after the glow is added: warning and shot fills (the parts of an overlay root left in the scene), the
 * fighters' rings, and anything that paints a shown colour (bursts, confetti; `shownColor.ts`). Those colours
 * assume the final grade only; a light's glow under them stays under them instead of lighting them up.
 */
export const LATE_LAYER = 6;
/** Roots whose see-through parts draw after the glow besides the overlay roots (by name: the rings under fighters). */
const LATE_ROOTS: ReadonlySet<string> = new Set(['fighter-rings']);

/** Whether `root` and every parent up to `scene` is visible. */
function shownIn(root: THREE.Object3D, scene: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = root; node; node = node.parent) {
    if (!node.visible) return false;
    if (node === scene) return true;
  }
  return false;
}

/** Whether a drawn object is one of the fight presentation's see-through marks (see `LATE_LAYER`). */
function lateMaterial(material: THREE.Material): boolean {
  return material.transparent && material instanceof THREE.ShaderMaterial && !(material as { lights?: boolean }).lights;
}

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
  // The mark rides along in the alpha, so the add can keep the wide halo off the cast.
  gl_FragColor = vec4( texel.rgb * clamp( 1.0 - texel.a / ${GLOW_ON_PAINT.toFixed(4)}, 0.0, 1.0 ) * glowGain, texel.a );
}`;

/** One direction of a 9-tap Gaussian blur. */
const GLOW_BLUR = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 glowStep;
uniform float glowWeights[ 5 ];
varying vec2 vUv;
void main() {
  vec4 centre = texture2D( tDiffuse, vUv );
  vec3 sum = centre.rgb * glowWeights[ 0 ];
  for ( int i = 1; i < 5; i ++ ) {
    vec2 offset = glowStep * float( i );
    sum += ( texture2D( tDiffuse, vUv + offset ).rgb + texture2D( tDiffuse, vUv - offset ).rgb ) * glowWeights[ i ];
  }
  // The mark is carried through unblurred.
  gl_FragColor = vec4( sum, centre.a );
}`;

/**
 * The glow added to the scene, tight and wide: the blend multiplies it by the mark already in the scene's alpha.
 * Where the (half-size) mark says a player's paint (`SHIELD_MARK` over `GLOW_ON_PAINT`), the wide halo is left
 * out, so a big light's halo never lies over a fighter's face, and the tight glow is taken back to the
 * `GLOW_ON_PAINT` share every other paint takes. Lights, other paint and the world take both.
 */
export const GLOW_ADD = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tHalo;
uniform float haloGain;
varying vec2 vUv;
void main() {
  vec4 tight = texture2D( tDiffuse, vUv );
  float shield = smoothstep( ${(GLOW_ON_PAINT + SHIELD_MARK * 0.4).toFixed(4)}, ${(GLOW_ON_PAINT + SHIELD_MARK * 0.8).toFixed(4)}, tight.a )
    * ( 1.0 - smoothstep( 0.2, 0.4, tight.a ) );
  float share = mix( 1.0, ${(GLOW_ON_PAINT / (GLOW_ON_PAINT + SHIELD_MARK)).toFixed(4)}, shield );
  gl_FragColor = vec4( tight.rgb * share + texture2D( tHalo, vUv ).rgb * haloGain * ( 1.0 - shield ), 1.0 );
}`;

/** A plain copy (the tight glow down to the halo's quarter size). */
const GLOW_COPY = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D( tDiffuse, vUv );
}`;

/**
 * The bloom's bright pass, taking only what is not a cast light: a light is
 * brighter than paint, and in the bloom it would wash toward white. Its glow
 * is its own (in its own colour). A light's mark is an alpha under `GLOW_ON_PAINT`.
 */
export const BLOOM_HIGH_PASS = /* glsl */ `
#include <common>
uniform sampler2D tDiffuse;
uniform vec3 defaultColor;
uniform float defaultOpacity;
uniform float luminosityThreshold;
uniform float smoothWidth;
varying vec2 vUv;
void main() {
  vec4 texel = texture2D( tDiffuse, vUv );
  float v = luminance( texel.xyz );
  float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v )
    * step( ${(GLOW_ON_PAINT * 0.9).toFixed(4)}, texel.a );
  gl_FragColor = mix( vec4( defaultColor.rgb, defaultOpacity ), texel, alpha );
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
  /** The wide halo, at quarter size. */
  private readonly haloTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly glowCopy: THREE.ShaderMaterial;
  /** The marks drawn after the glow this frame, with the layers they had. */
  private readonly late: { node: THREE.Object3D; mask: number }[] = [];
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
    this.haloTargets = [new THREE.WebGLRenderTarget(1, 1, half), new THREE.WebGLRenderTarget(1, 1, half)];
    // Lights stay out of the bloom's bright pass.
    this.bloomPass.materialHighPassFilter.fragmentShader = BLOOM_HIGH_PASS;
    this.bloomPass.materialHighPassFilter.needsUpdate = true;
    this.glowCopy = new THREE.ShaderMaterial({
      name: 'CastGlowCopy', uniforms: { tDiffuse: { value: null } },
      vertexShader: QUAD_VERTEX, fragmentShader: GLOW_COPY,
      depthTest: false, depthWrite: false,
    });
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
      name: 'CastGlowAdd', uniforms: { tDiffuse: { value: null }, tHalo: { value: null }, haloGain: { value: HALO_GAIN } },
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

  /** The see-through marks to draw after the glow (see `LATE_LAYER`), moved to that layer; `restoreLate` undoes it. */
  private collectLate(): void {
    const late = this.late;
    late.length = 0;
    const camera = this.camera.layers;
    const seen = new Set<THREE.Object3D>();
    const take = (node: THREE.Object3D, all: boolean): void => {
      node.traverseVisible((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.material || !child.layers.test(camera) || seen.has(child)) return;
        seen.add(child);
        const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        if (!material || !lateMaterial(material)) return;
        if (!all && !(material as THREE.ShaderMaterial).uniforms.uShownHigh) return;
        late.push({ node: child, mask: child.layers.mask });
      });
    };
    for (const root of overlayRoots()) if (shownIn(root, this.scene)) take(root, true);
    for (const child of this.scene.children) {
      if (child.visible && LATE_ROOTS.has(child.name)) take(child, true);
    }
    for (const child of this.scene.children) if (child.visible) take(child, false);
    for (const entry of late) entry.node.layers.set(LATE_LAYER);
    late.sort((a, b) => a.node.renderOrder - b.node.renderOrder);
  }

  private restoreLate(): void {
    for (const entry of this.late) entry.node.layers.mask = entry.mask;
  }

  /** Draws the see-through marks onto the scene target, over the glow, in their order. */
  private drawLate(): void {
    if (this.late.length === 0) return;
    const renderer = this.renderer;
    const layers = this.camera.layers.mask;
    const autoClear = renderer.autoClear;
    this.camera.layers.set(LATE_LAYER);
    renderer.autoClear = false;
    renderer.setRenderTarget(this.sceneTarget);
    try {
      for (const entry of this.late) renderer.render(entry.node, this.camera);
    } finally {
      this.camera.layers.mask = layers;
      renderer.autoClear = autoClear;
    }
  }

  render(): void {
    const renderer = this.renderer;
    renderer.setRenderTarget(this.sceneTarget);
    this.collectLate();
    castLight.castHdr.value = 1;
    try {
      renderer.render(this.scene, this.camera);
    } catch (error) {
      this.restoreLate();
      throw error;
    } finally {
      castLight.castHdr.value = 0;
    }
    try {
      this.renderGlow();
      this.drawLate();
    } finally {
      this.restoreLate();
    }
    const uniforms = this.finalMaterial.uniforms;
    uniforms.tDiffuse!.value = this.sceneTarget.texture;
    uniforms.toneMappingExposure!.value = renderer.toneMappingExposure;
    renderer.setRenderTarget(null);
    this.finalQuad.render(renderer as THREE.WebGLRenderer);
  }

  /** The bloom, then the cast's lights' glow added onto the scene target. */
  private renderGlow(): void {
    const renderer = this.renderer;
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
      // The wide halo: the tight glow at quarter size, spread again.
      const [haloA, haloB] = this.haloTargets;
      this.glowPass(this.glowCopy, glowA.texture, haloA);
      const wide = HALO_SPREAD * GLOW_TAP;
      step.set(wide / haloA.width, 0);
      this.glowPass(this.glowBlur, haloA.texture, haloB);
      step.set(0, wide / haloA.height);
      this.glowPass(this.glowBlur, haloB.texture, haloA);
      this.glowAdd.uniforms.tHalo!.value = haloA.texture;
      // Onto the scene as it is: no clear first.
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      this.glowPass(this.glowAdd, glowA.texture, this.sceneTarget);
      renderer.autoClear = autoClear;
    }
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
    for (const target of this.haloTargets) target.setSize(Math.max(1, Math.round(this.size.x * 0.25)), Math.max(1, Math.round(this.size.y * 0.25)));
    vignetteAspect(this.size.x, this.size.y, this.finalMaterial.uniforms.gradeAspect!.value);
  }

  /** Free every GPU target and program the chain owns. */
  dispose(): void {
    this.sceneTarget.dispose();
    this.bloomPass.dispose();
    for (const target of this.glowTargets) target.dispose();
    for (const target of this.haloTargets) target.dispose();
    this.glowCopy.dispose();
    this.glowSource.dispose();
    this.glowBlur.dispose();
    this.glowAdd.dispose();
    this.glowQuad.dispose();
    this.finalMaterial.dispose();
    this.finalQuad.dispose();
  }
}
