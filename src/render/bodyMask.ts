/**
 * Where the bodies are on screen this frame: every dressed character (fighters,
 * wave enemies, the boss, with their weapons and ink hulls) drawn again, with
 * its own materials, into a half-size target that is clear everywhere else.
 * The warning marks and the rings on shots are drawn in the frame's last pass,
 * over the stage, and skip every pixel this mask holds: a mark never covers a
 * body, and the player and the boss stand whole on top of it.
 *
 * Drawn only on frames that draw a mark. View only.
 */
import * as THREE from 'three';

/** The camera layer the bodies are drawn on for the mask (beside their own layers). */
export const BODY_MASK_LAYER = 6;
/** The mask is drawn at this share of the picture's size: cheap, and a mark keeps a sliver of sky round a body. */
export const BODY_MASK_SCALE = 0.5;
/** How far out (in mask texels) a mark draws its ink round a body that cuts it. */
export const BODY_INK_TEXELS = 2.5;

/** Shared by the mark materials: the mask, and 1 while it holds this frame's bodies. */
export const BODY_MASK = { value: null as THREE.Texture | null };
export const BODY_MASK_ON = { value: 0 };

/** Marks a built character or weapon as a body the marks must never cover (`dress.ts`). */
export function markBody(root: THREE.Object3D): void {
  root.userData.castBody = true;
}

/** GLSL: the uniforms, for a shader's declarations. */
export const BODY_MASK_UNIFORMS = /* glsl */ `
uniform sampler2D uBodyMask;
uniform float uBodyMaskOn;
`;

/**
 * GLSL: `float bodyNear()`: 2 on a body, however faintly drawn, or within a pixel or two of one (the
 * mark is not drawn there); 1 in a thin ring a few pixels further out (the mark draws its ink there,
 * so where a body cuts a mark the cut has an ink edge like the mark's own); 0 clear of every body.
 * The mask is half size: a tap one texel out reaches two pixels. `bool onBody()` is `bodyNear() > 1.5`.
 */
export const ON_BODY = /* glsl */ `
float bodyTap(vec2 uv) {
  return texture2D(uBodyMask, uv).a;
}
float bodyNear() {
  if (uBodyMaskOn < 0.5) return 0.0;
  vec2 size = vec2(textureSize(uBodyMask, 0));
  vec2 uv = gl_FragCoord.xy * ${BODY_MASK_SCALE.toFixed(2)} / size;
  vec2 t = 1.0 / size;
  float a = bodyTap(uv);
  a = max(a, bodyTap(uv + vec2(t.x, 0.0)));
  a = max(a, bodyTap(uv - vec2(t.x, 0.0)));
  a = max(a, bodyTap(uv + vec2(0.0, t.y)));
  a = max(a, bodyTap(uv - vec2(0.0, t.y)));
  a = max(a, bodyTap(uv + t * 0.7));
  a = max(a, bodyTap(uv - t * 0.7));
  a = max(a, bodyTap(uv + vec2(t.x, -t.y) * 0.7));
  a = max(a, bodyTap(uv - vec2(t.x, -t.y) * 0.7));
  if (a > 0.002) return 2.0;
  vec2 o = t * ${BODY_INK_TEXELS.toFixed(2)};
  float b = bodyTap(uv + vec2(o.x, 0.0));
  b = max(b, bodyTap(uv - vec2(o.x, 0.0)));
  b = max(b, bodyTap(uv + vec2(0.0, o.y)));
  b = max(b, bodyTap(uv - vec2(0.0, o.y)));
  b = max(b, bodyTap(uv + o * 0.7));
  b = max(b, bodyTap(uv - o * 0.7));
  b = max(b, bodyTap(uv + vec2(o.x, -o.y) * 0.7));
  b = max(b, bodyTap(uv - vec2(o.x, -o.y) * 0.7));
  return b > 0.002 ? 1.0 : 0.0;
}
bool onBody() {
  return bodyNear() > 1.5;
}
`;

let target: THREE.WebGLRenderTarget | null = null;
const size = new THREE.Vector2();
const clearColor = new THREE.Color();

/** Puts every mesh of every dressed body that hangs in `scene` on the mask's layer. */
function tagBodies(scene: THREE.Object3D): number {
  let bodies = 0;
  scene.traverse((node) => {
    if (!node.userData.castBody) return;
    bodies += 1;
    node.traverse((part) => {
      if ((part as THREE.Mesh).isMesh || (part as THREE.Points).isPoints) part.layers.enable(BODY_MASK_LAYER);
    });
  });
  return bodies;
}

/** Draws the mask for this frame. Call before the marks are drawn, in the frame's last pass. */
export function drawBodyMask(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
  renderer.getDrawingBufferSize(size);
  const w = Math.max(1, Math.round(size.x * BODY_MASK_SCALE));
  const h = Math.max(1, Math.round(size.y * BODY_MASK_SCALE));
  if (!target) {
    target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, stencilBuffer: false });
    target.texture.name = 'body-mask';
    target.texture.minFilter = THREE.NearestFilter;
    target.texture.magFilter = THREE.NearestFilter;
    target.texture.generateMipmaps = false;
  } else if (target.width !== w || target.height !== h) {
    target.setSize(w, h);
  }
  if (tagBodies(scene) === 0) {
    BODY_MASK_ON.value = 0;
    return;
  }
  const keepTarget = renderer.getRenderTarget();
  const keepMask = camera.layers.mask;
  const keepBackground = scene.background;
  const keepShadow = renderer.shadowMap.autoUpdate;
  const keepAlpha = renderer.getClearAlpha();
  renderer.getClearColor(clearColor);
  const keepAutoClear = renderer.autoClear;
  try {
    scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    camera.layers.set(BODY_MASK_LAYER);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(keepTarget);
    renderer.setClearColor(clearColor, keepAlpha);
    renderer.autoClear = keepAutoClear;
    camera.layers.mask = keepMask;
    scene.background = keepBackground;
    renderer.shadowMap.autoUpdate = keepShadow;
  }
  BODY_MASK.value = target.texture;
  BODY_MASK_ON.value = 1;
}

/** Off for frames with no marks, so a stale mask is never read. */
export function clearBodyMask(): void {
  BODY_MASK_ON.value = 0;
}

export function disposeBodyMask(): void {
  target?.dispose();
  target = null;
  BODY_MASK.value = null;
  BODY_MASK_ON.value = 0;
}
