/**
 * WebGL renderer for BIG FIGHT. Owns the Three renderer, scene, camera and,
 * on the high tier, the post chain (HDR scene, bloom, final grade) and the key
 * light's shadow map. Resolves a quality tier, tracks a rolling frame-time
 * average and, in 'auto' mode, permanently drops to the mobile tier if the
 * device can't hold the target frame time. Warms shaders at fight start and
 * pauses the game behind a card while the browser has taken the GPU context.
 */
import * as THREE from 'three';
import type { IRenderer, QualityTier } from '../contracts';
import type { SaveSettings, StageTheme } from '../data/types';
import {
  CAM_FOV,
  COLOR_BG,
  DPR_CAP_MOBILE,
  DPR_CAP_DESKTOP,
  AUTO_QUALITY_FRAME_MS,
} from '../config';
import { Bloom } from './Bloom';
import { drawOverlay } from './overlay';
import { ContextLossCard } from './contextLoss';
import { attachGlow } from './GlowSprites';
import { gradeFor } from './grade';
import { setShownTier } from './shownColor';
import {
  ARENA_BACKGROUND, ARENA_PRESENTATION, KEY_LIGHT_NAME, addPresentationEnvironment, addPresentationLights,
  configurePresentationRenderer, forgetPresentationEnvironment,
} from './presentation';
import { blobShown, fitShadowCamera, receiverBounds } from './shadows';
import { compileSettled, warmUp } from './warmup';

/** Window over which frame time is averaged for the auto-downgrade check. */
const SAMPLE_WINDOW_S = 5;

/**
 * What each tier draws. High: HDR scene, bloom, the final grade pass and the
 * key light's shadow map. Mobile: straight to the canvas with ground blobs.
 */
export function tierFeatures(tier: QualityTier): { postChain: boolean; shadowMap: boolean } {
  const high = tier === 'high';
  return { postChain: high, shadowMap: high };
}

export class Renderer implements IRenderer {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;

  private readonly renderer: THREE.WebGLRenderer;
  private bloom: Bloom | null = null;
  private readonly keyLight: THREE.DirectionalLight | null;
  private readonly contextCard = new ContextLossCard();
  private theme: StageTheme | null = null;
  /** True while the key light's shadow map is drawing the ground shadows. */
  private shadowsLive = false;
  private lost = false;
  /** A zero-size weapon glow, so warm-up covers glows that arrive with a crate. */
  private glowProbe: THREE.Sprite | null = null;

  /** Requested mode; `tier` is the resolved/active tier. */
  private mode: SaveSettings['quality'];
  private _tier: QualityTier;

  // Rolling frame-time accumulation (auto-downgrade).
  private frameSumMs = 0;
  private frameCount = 0;
  private elapsedS = 0;
  private downgraded = false;

  constructor(canvas: HTMLCanvasElement, quality: 'auto' | 'mobile' | 'high') {
    this.canvas = canvas;
    this.mode = quality;
    this._tier = Renderer.resolveTier(quality);

    // The mobile tier draws straight to the canvas, so the canvas carries the
    // antialiasing. It stays on for the high tier too (which draws the scene
    // into its own multisampled target) because a context cannot gain it
    // later, and the tier can drop to mobile mid-session.
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    const background = ARENA_PRESENTATION ? ARENA_BACKGROUND : COLOR_BG;
    this.renderer.setClearColor(background, 1);
    configurePresentationRenderer(this.renderer);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    if (ARENA_PRESENTATION) this.scene.background = new THREE.Color(background);
    this.scene.fog = new THREE.FogExp2(background, 0.006);

    const lights = addPresentationLights(this.scene);
    this.keyLight = (lights.getObjectByName(KEY_LIGHT_NAME) as THREE.DirectionalLight | undefined) ?? null;
    addPresentationEnvironment(this.scene, this.renderer);

    this.camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.1, 200);
    this.camera.position.set(0, 0, 22);
    this.camera.lookAt(0, 0, 0);

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    // Size the renderer + camera before the post chain reads the buffer size.
    this.onResize();
    this.applyTierState();
  }

  get tier(): QualityTier {
    return this._tier;
  }

  /** True between the browser taking the GPU context and giving it back. */
  get contextLost(): boolean {
    return this.lost;
  }

  /** 'auto' → mobile on touch devices, else high. */
  private static resolveTier(mode: SaveSettings['quality']): QualityTier {
    if (mode === 'mobile') return 'mobile';
    if (mode === 'high') return 'high';
    return typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 ? 'mobile' : 'high';
  }

  setQuality(q: SaveSettings['quality']): void {
    this.mode = q;
    if (q === 'auto') this.downgraded = false;
    const next = Renderer.resolveTier(q);
    if (next !== this._tier) this.applyTier(next);
  }

  /**
   * The stage a fight is on (null for menus): picks the colour grade and fits
   * the shadow map to the surfaces that receive shadows. Call after the stage
   * is in the scene.
   */
  setStageTheme(theme: StageTheme | null): void {
    this.theme = theme;
    this.bloom?.setGrade(gradeFor(theme));
    this.fitShadows();
  }

  /**
   * Compiles every program the scene can draw, then draws one frame with
   * everything shown, so the first hit, weapon effect or boss attack does not
   * stall on a shader. Await it before the fight is shown, or let it run under
   * the countdown.
   */
  warmUp(compileImmediately = false): Promise<void> {
    if (this.lost) return Promise.resolve();
    this.fitShadows();
    this.glowProbe ??= attachGlow(new THREE.Group(), 0xffffff, 0);
    const renderer = this.renderer;
    const compiler = compileImmediately ? {
      // Short-lived practice screens can be left before compileAsync polls a
      // material again. Compile now so its materials can be disposed on exit.
      compileAsync: (scene: THREE.Object3D, camera: THREE.Camera) => {
        renderer.compile(scene, camera);
        return Promise.resolve(scene);
      },
      getRenderTarget: () => renderer.getRenderTarget(),
      setRenderTarget: (target: THREE.WebGLRenderTarget | null) => renderer.setRenderTarget(target),
    } : {
      // A fight can be left while its programs are still compiling: wait in a
      // way that lets a disposed material go instead of throwing.
      compileAsync: (scene: THREE.Object3D, camera: THREE.Camera) => compileSettled(renderer, scene, camera),
      getRenderTarget: () => renderer.getRenderTarget(),
      setRenderTarget: (target: THREE.WebGLRenderTarget | null) => renderer.setRenderTarget(target),
    };
    return warmUp(compiler, this.scene, this.camera, this.bloom?.sceneTarget ?? null, () => this.draw(), [this.glowProbe]);
  }

  render(dt: number): void {
    // Frame-time tracking → auto-downgrade (bucketed rolling average).
    this.frameSumMs += dt * 1000;
    this.frameCount++;
    this.elapsedS += dt;
    if (this.elapsedS >= SAMPLE_WINDOW_S) {
      const avg = this.frameSumMs / this.frameCount;
      if (
        this.mode === 'auto' &&
        this._tier === 'high' &&
        !this.downgraded &&
        avg > AUTO_QUALITY_FRAME_MS
      ) {
        this.downgraded = true;
        console.warn(
          `[Renderer] avg frame ${avg.toFixed(1)}ms > ${AUTO_QUALITY_FRAME_MS}ms — dropping to mobile tier`,
        );
        this.applyTier('mobile');
      }
      this.frameSumMs = 0;
      this.frameCount = 0;
      this.elapsedS = 0;
    }
    if (this.lost) return;
    this.draw();
  }

  private draw(): void {
    // Characters' ground blobs give way to the real shadow while it is drawn.
    blobShown.value = this.shadowsLive ? 0 : 1;
    if (this._tier === 'high' && this.bloom) this.bloom.render();
    else this.renderer.render(this.scene, this.camera);
    // The warnings' ink and the rings on shots, over the finished picture.
    drawOverlay(this.renderer, this.scene, this.camera);
    blobShown.value = 1;
  }

  onResize(): void {
    // visualViewport can report odd values mid-gesture on iOS; innerWidth/
    // innerHeight are the stable full-viewport size we want.
    const w = window.innerWidth;
    const h = window.innerHeight;
    const cap = this._tier === 'mobile' ? DPR_CAP_MOBILE : DPR_CAP_DESKTOP;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, cap));
    // updateStyle = false: the canvas display size is owned by CSS (#game).
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.bloom?.setSize();
  }

  private applyTier(tier: QualityTier): void {
    this._tier = tier;
    // Re-derive DPR cap + buffer sizes for the new tier, then the chain and shadows.
    this.onResize();
    this.applyTierState();
  }

  /** Builds or drops the post chain and the shadow map for the active tier. */
  private applyTierState(): void {
    const features = tierFeatures(this._tier);
    if (features.postChain) {
      if (!this.bloom) this.bloom = new Bloom(this.renderer, this.scene, this.camera);
      this.bloom.setGrade(gradeFor(this.theme));
    } else if (this.bloom) {
      this.bloom.dispose();
      this.bloom = null;
    }
    setShownTier(features.postChain, this.renderer.toneMappingExposure);
    this.renderer.shadowMap.enabled = features.shadowMap;
    this.fitShadows();
  }

  /** High tier only: aim the key light's shadow at whatever receives shadows now. */
  private fitShadows(): void {
    const key = this.keyLight;
    if (!key) return;
    const live = tierFeatures(this._tier).shadowMap && fitShadowCamera(key, receiverBounds(this.scene));
    key.castShadow = live;
    this.shadowsLive = live;
  }

  private readonly handleContextLost = (): void => {
    // three's own listener has already asked the browser to give the context back.
    this.lost = true;
    this.contextCard.show();
  };

  private readonly handleContextRestored = (): void => {
    // three rebuilt its GL state; GPU-made content (the reflection map, the
    // post chain's targets) is redrawn from scratch.
    forgetPresentationEnvironment(this.renderer);
    addPresentationEnvironment(this.scene, this.renderer);
    this.bloom?.dispose();
    this.bloom = null;
    this.applyTierState();
    this.lost = false;
    this.contextCard.hide();
    void this.warmUp();
  };
}
