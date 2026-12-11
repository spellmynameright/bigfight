/**
 * The high tier's frame: the scene renders into a half-float, multisampled
 * target in scene-linear light; bloom picks out only what is brighter than
 * 1.0 (glowing effects, never ordinary paint) and adds its glow back in; one
 * final pass darkens the corners, tone maps, grades for the stage and writes
 * sRGB to the canvas. The bloom blur runs at half resolution.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BLOOM_RADIUS, BLOOM_STRENGTH, BLOOM_THRESHOLD } from '../config';
import { applyGrade, makeFinalMaterial, NEUTRAL_GRADE, vignetteAspect, type Grade } from './grade';
import { ARENA_PRESENTATION } from './presentation';

/** Only light brighter than this blooms. Ordinary surfaces are capped at 1.0. */
export const BLOOM_LUMINANCE = ARENA_PRESENTATION ? 1.0 : BLOOM_THRESHOLD;
/** MSAA samples on the scene target; the full-screen passes are not multisampled. */
const SCENE_SAMPLES = 4;

/** What the chain needs from the renderer, so it can be exercised without a GPU. */
export type ChainRenderer = Pick<THREE.WebGLRenderer,
  'getDrawingBufferSize' | 'setRenderTarget' | 'render' | 'toneMappingExposure'>;

export class Bloom {
  readonly sceneTarget: THREE.WebGLRenderTarget;
  readonly bloomPass: UnrealBloomPass;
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
    renderer.render(this.scene, this.camera);
    this.bloomPass.render(renderer as THREE.WebGLRenderer, null as never, this.sceneTarget, 0, false);
    const uniforms = this.finalMaterial.uniforms;
    uniforms.tDiffuse!.value = this.sceneTarget.texture;
    uniforms.toneMappingExposure!.value = renderer.toneMappingExposure;
    renderer.setRenderTarget(null);
    this.finalQuad.render(renderer as THREE.WebGLRenderer);
  }

  /** Follow the drawing buffer (call after the renderer is resized). */
  setSize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    this.sceneTarget.setSize(this.size.x, this.size.y);
    this.bloomPass.setSize(this.size.x * 0.5, this.size.y * 0.5);
    vignetteAspect(this.size.x, this.size.y, this.finalMaterial.uniforms.gradeAspect!.value);
  }

  /** Free every GPU target and program the chain owns. */
  dispose(): void {
    this.sceneTarget.dispose();
    this.bloomPass.dispose();
    this.finalMaterial.dispose();
    this.finalQuad.dispose();
  }
}
