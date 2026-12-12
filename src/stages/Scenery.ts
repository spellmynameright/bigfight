import * as THREE from 'three';
import type { StageTheme } from '../data/types';
import { LIVING, makeLiving, type LivingUniforms } from './living';
import { decodedPlates, loadThemePlates, PLATE_LAYERS, type PlateImage, type PlateTheme } from './plates';
import type { ThemeKit } from './themes';

/** Plates are drawn this much larger than the view, so parallax never shows an edge. */
export const PLATE_OVERSCAN = 1.2;
export const ISLAND_OVERSCAN = 1.04;
/** Seconds a late plate takes to fade in over the painted fallback. */
const FADE_IN = 0.3;

export interface PlateRect {
  /** Offset from the view centre, in world units at the plate's distance. */
  dx: number;
  dy: number;
  distance: number;
  width: number;
  height: number;
  viewWidth: number;
  viewHeight: number;
}

/**
 * Where a backdrop layer sits for a camera. Layers are camera-facing planes
 * sized to cover the view with overscan at any aspect ratio; the parallax
 * offset is clamped inside that overscan so no edge ever shows.
 */
export function plateRect(
  out: PlateRect,
  cam: { x: number; y: number; z: number },
  fov: number,
  aspect: number,
  zoom: number,
  far: number,
  index: number,
  layers: number,
  overscan = PLATE_OVERSCAN,
): PlateRect {
  const factor = index === 0 ? 0.08 : index === layers - 1 ? 0.6 : 0.28;
  const distance = Math.min(far * 0.8, Math.max(40, cam.z + 60 - index));
  const viewHeight = (2 * distance * Math.tan(THREE.MathUtils.degToRad(fov / 2))) / zoom;
  const viewWidth = viewHeight * aspect;
  const height = Math.max(viewHeight, (viewWidth * 9) / 16) * overscan;
  const width = (height * 16) / 9;
  const ratio = distance / Math.max(16, cam.z);
  out.dx = THREE.MathUtils.clamp(-cam.x * factor * ratio, -(width - viewWidth) * 0.45, (width - viewWidth) * 0.45);
  out.dy = THREE.MathUtils.clamp(-(cam.y - 3) * factor * ratio * 0.45, -(height - viewHeight) * 0.45, (height - viewHeight) * 0.45);
  out.distance = distance;
  out.width = width;
  out.height = height;
  out.viewWidth = viewWidth;
  out.viewHeight = viewHeight;
  return out;
}

/** Keeps a mesh glued to the camera at its layer's place. Allocation-free per frame. */
function followCamera(mesh: THREE.Mesh, index: number, layers: number, overscan: number): void {
  const cameraPosition = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const rect: PlateRect = { dx: 0, dy: 0, distance: 0, width: 0, height: 0, viewWidth: 0, viewHeight: 0 };
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    camera.getWorldPosition(cameraPosition);
    camera.getWorldQuaternion(rotation);
    plateRect(rect, cameraPosition, camera.fov, camera.aspect, camera.zoom, camera.far, index, layers, overscan);
    offset.set(rect.dx, rect.dy, -rect.distance).applyQuaternion(rotation).add(cameraPosition);
    scale.set(rect.width, rect.height, 1);
    mesh.matrixWorld.compose(offset, rotation, scale);
  };
}

// Source x in each sky painting. The sign picks which side the second
// shaft appears on. Never draw light across the foreground or a fighter.
const SKY_LIGHT: Record<PlateTheme, [number, number]> = {
  kiteport: [0xfff6d3, 0.08], clockgarden: [0xffda9f, -0.875], moonspire: [0xa2dcff, 0.15],
  rooftop: [0xfff5bc, -0.71], cavern: [0x8affef, 0.31], graveyard: [0xbaaaff, -0.73],
  ghostship: [0x96fff4, 0.23], peak: [0xfff9e5, 0.3], finale: [0xffec9e, -0.68],
  volcano: [0xffab56, -0.77], ice: [0xbdfaff, 0.29], launch: [0xfff4bf, 0.19],
};

export interface Scenery {
  /** Resolves once the plates are on screen, or the fallback is kept for good. */
  ready: Promise<void>;
  /** Fades late plates in, and moves the plates' living things on by render time unless motion is reduced. */
  update(dt: number, reducedMotion?: boolean): void;
  dispose(): void;
}

/**
 * The painted backdrop. When the theme's plates are already decoded (a fight
 * start awaits `preloadStage`) they are shown from the first frame. Otherwise a
 * painted sky in the plate's own colours stands in, and the plates fade in over
 * it when they arrive; if they never do, that sky stays.
 */
export function buildScenery(
  theme: StageTheme, kit: ThemeKit, parent: THREE.Group, proceduralSky?: () => THREE.Texture,
  plateTheme: PlateTheme = theme, levelId?: number,
): Scenery {
  const group = new THREE.Group();
  group.name = 'generated-scenery';
  group.userData.stagePart = true;
  parent.add(group);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const textures: THREE.Texture[] = [];
  const materials: THREE.MeshBasicMaterial[] = [];
  const living: LivingUniforms[] = [];
  const layers = plateTheme === 'launch' ? ['far'] : PLATE_LAYERS[plateTheme];

  // Every material exists from the start with a map and blending on, and a
  // late plate only swaps the texture and fades: no shader compiles mid-fight.
  const placeholder = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  placeholder.colorSpace = THREE.SRGBColorSpace;
  placeholder.needsUpdate = true;
  textures.push(placeholder);
  const plateMeshes = layers.map((name, index) => {
    const material = new THREE.MeshBasicMaterial({
      map: placeholder, transparent: true, depthWrite: false, fog: false, toneMapped: false, opacity: 0,
    });
    materials.push(material);
    const sky = makeLiving(material, LIVING[plateTheme][name] ?? []);
    if (index === 0) {
      const [light, source] = SKY_LIGHT[plateTheme];
      const color = new THREE.Color(light);
      sky.uShaft.value.set(color.r, color.g, color.b, source);
    }
    living.push(sky);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `scenery-${name}`;
    mesh.renderOrder = -100 + index;
    mesh.userData.stagePart = true;
    // Keep the outlying landmarks inside the frame. The distant plane
    // tracks only 8% of a pan and remains clamped to its own margin.
    const isles = theme === 'kiteport' || theme === 'clockgarden' || theme === 'moonspire';
    followCamera(mesh, index, layers.length, isles && index === 0 ? ISLAND_OVERSCAN : PLATE_OVERSCAN);
    group.add(mesh);
    return mesh;
  });

  const fallback = new THREE.Group();
  fallback.name = 'procedural-scenery-fallback';
  fallback.userData.stagePart = true;
  parent.add(fallback);
  const skyTexture = proceduralSky?.() ?? paintFallbackSky(theme, kit);
  textures.push(skyTexture);
  const skyMaterial = new THREE.MeshBasicMaterial({ map: skyTexture, depthWrite: false, fog: false, toneMapped: false });
  materials.push(skyMaterial);
  const sky = new THREE.Mesh(geometry, skyMaterial);
  sky.name = 'scenery-fallback-sky';
  sky.renderOrder = -101;
  sky.userData.stagePart = true;
  followCamera(sky, 0, layers.length, PLATE_OVERSCAN);
  fallback.add(sky);

  let disposed = false;
  let fade = 1;
  const applyFade = (): void => {
    for (let i = 0; i < plateMeshes.length; i += 1) materials[i]!.opacity = fade;
    fallback.visible = fade < 1;
  };

  const show = (images: readonly PlateImage[], fadeIn: boolean): void => {
    layers.forEach((_, index) => {
      const texture = new THREE.Texture(images[index]!);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      textures.push(texture);
      materials[index]!.map = texture;
    });
    group.userData.ready = true;
    fade = fadeIn ? 0 : 1;
    applyFade();
  };

  let ready: Promise<void>;
  const cached = decodedPlates(plateTheme, levelId);
  if (cached) {
    show(cached, false);
    ready = Promise.resolve();
  } else {
    fade = 0;
    applyFade();
    ready = loadThemePlates(plateTheme, levelId).then(
      (images) => { if (!disposed) show(images, true); },
      () => { if (!disposed) console.warn(`Backdrop for ${plateTheme} did not load; keeping the painted sky.`); },
    );
  }

  return {
    ready,
    update(dt: number, reducedMotion = false): void {
      if (!reducedMotion) for (const uniforms of living) uniforms.uLiveTime.value += dt;
      if (fade >= 1 || !group.userData.ready) return;
      fade = Math.min(1, fade + dt / FADE_IN);
      applyFade();
    },
    dispose(): void {
      disposed = true;
      group.removeFromParent();
      fallback.removeFromParent();
      for (const texture of textures) texture.dispose();
      for (const material of materials) material.dispose();
      geometry.dispose();
    },
  };
}

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

/**
 * A painted sky in the plate's colours with two silhouette bands shaped like
 * the place, so a stage whose plates are late or missing still looks made.
 */
function paintFallbackSky(theme: StageTheme, kit: ThemeKit): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 288;
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const gradient = ctx.createLinearGradient(0, 0, 0, h);
  gradient.addColorStop(0, css(kit.sky[0]));
  gradient.addColorStop(0.55, css(kit.sky[1]));
  gradient.addColorStop(1, css(kit.sky[2]));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);

  const ridge = (color: number, baseY: number, height: number, shape: (t: number) => number): void => {
    ctx.fillStyle = css(color);
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 4) ctx.lineTo(x, baseY - shape(x / w) * height);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  };
  const towers = (t: number): number => (Math.floor(t * 18) % 3 === 0 ? 0.9 : Math.floor(t * 18) % 2 ? 0.55 : 0.7)
    * (Math.abs(t - 0.5) > 0.22 ? 1 : 0.35);
  const hills = (t: number): number => 0.5 + 0.3 * Math.sin(t * 9) + 0.2 * Math.sin(t * 23 + 1);
  const peaks = (t: number): number => Math.max(0.15, 1 - Math.abs(((t * 2.2) % 1) - 0.5) * 2.4);
  const sea = (t: number): number => 0.08 + 0.03 * Math.sin(t * 40);
  const cone = (t: number): number => Math.max(0.2, 1 - Math.abs(t - 0.45) * 3.2);
  const arch = (t: number): number => Math.pow(Math.abs(t - 0.5) * 2, 2.2);
  // Rises toward both sides: cliffs, ruins or ice walls framing the arena.
  const sides = (low: number, high: number, inner: number) => (t: number): number =>
    low + (high - low) * THREE.MathUtils.smoothstep(Math.abs(t - 0.5), inner, inner + 0.14)
      * (0.9 + 0.1 * Math.sin(t * 31));
  const shapes: Record<StageTheme, [(t: number) => number, (t: number) => number]> = {
    kiteport: [hills, sides(0.18, 0.95, 0.28)],
    clockgarden: [(t) => hills(t * 1.4), hills],
    moonspire: [towers, sides(0.12, 1, 0.25)],
    rooftop: [towers, (t) => towers(t * 0.7 + 0.2)],
    finale: [sides(0.15, 1, 0.22), hills],
    cavern: [arch, (t) => 0.3 + 0.2 * Math.sin(t * 12)],
    graveyard: [hills, sides(0.25, 0.9, 0.22)],
    ghostship: [sea, sides(0.05, 0.6, 0.28)],
    peak: [peaks, hills],
    ice: [peaks, sides(0.2, 0.8, 0.22)],
    volcano: [cone, hills],
  };
  const [far, near] = shapes[theme];
  if (theme === 'cavern') {
    // The cave mouth: a dark vault over a lit opening.
    ctx.fillStyle = css(kit.silhouettes[1]);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let x = 0; x <= w; x += 4) ctx.lineTo(x, h * 0.55 - (1 - arch(x / w)) * h * 0.4);
    ctx.lineTo(w, 0);
    ctx.closePath();
    ctx.fill();
  }
  ridge(kit.silhouettes[0], h * 0.72, h * 0.32, far);
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = css(kit.sky[2]);
  ctx.fillRect(0, h * 0.7, w, h * 0.3);
  ctx.globalAlpha = 1;
  ridge(kit.silhouettes[1], h * 0.98, h * 0.3, near);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
