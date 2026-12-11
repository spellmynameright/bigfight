/**
 * Ground shadows.
 *
 * High tier: the key light casts one shadow map, fitted once per fight to the
 * surfaces that receive it (the platform tops), so every texel lands on the
 * stage. Mobile tier: no shadow map; each character keeps a soft, squashed
 * blob that tightens and darkens as it nears the ground.
 */
import * as THREE from 'three';
import { clamp } from '../core/math';

export const SHADOW_MAP_SIZE = 1024;
/** How far above the receivers a caster can stand and still be in the map. */
const CASTER_HEADROOM = 9;
const SIDE_MARGIN = 1.5;

/**
 * Points the light at the receivers and sizes its orthographic shadow camera
 * to cover them plus the space above them where fighters jump. The light's
 * direction (and so the lighting) is unchanged. Returns false when there is
 * nothing to cover.
 */
export function fitShadowCamera(light: THREE.DirectionalLight, receivers: THREE.Box3): boolean {
  if (receivers.isEmpty()) return false;
  const cover = receivers.clone();
  cover.max.y += CASTER_HEADROOM;
  cover.min.x -= SIDE_MARGIN;
  cover.max.x += SIDE_MARGIN;
  const direction = new THREE.Vector3().subVectors(light.position, light.target.position).normalize();
  const center = cover.getCenter(new THREE.Vector3());
  const radius = cover.getSize(new THREE.Vector3()).length();
  light.target.position.copy(center);
  light.position.copy(center).addScaledVector(direction, radius);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();

  const camera = light.shadow.camera;
  camera.position.copy(light.position);
  camera.lookAt(light.target.position);
  camera.updateMatrixWorld();
  const inverse = camera.matrixWorldInverse;
  const box = new THREE.Box3();
  const corner = new THREE.Vector3();
  for (let i = 0; i < 8; i += 1) {
    corner.set(i & 1 ? cover.max.x : cover.min.x, i & 2 ? cover.max.y : cover.min.y, i & 4 ? cover.max.z : cover.min.z);
    box.expandByPoint(corner.applyMatrix4(inverse));
  }
  camera.left = box.min.x;
  camera.right = box.max.x;
  camera.bottom = box.min.y;
  camera.top = box.max.y;
  // View space looks down -z: near is the closest corner, far the deepest.
  camera.near = Math.max(0.1, -box.max.z - 1);
  camera.far = -box.min.z + 1;
  camera.updateProjectionMatrix();
  return true;
}

/** The world-space bounds of every mesh that receives shadows. */
export function receiverBounds(scene: THREE.Object3D): THREE.Box3 {
  const bounds = new THREE.Box3();
  scene.updateMatrixWorld(true);
  scene.traverseVisible((node) => {
    if (!(node instanceof THREE.Mesh) || !node.receiveShadow) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    bounds.union(node.geometry.boundingBox!.clone().applyMatrix4(node.matrixWorld));
  });
  return bounds;
}

/** Shared switch: 0 while the shadow map draws the ground shadows, 1 otherwise. */
export const blobShown: THREE.IUniform<number> = { value: 1 };

/** Blob tightness from height above the ground: 1 on the ground, 0 at `fade` units up. */
export function blobTightness(height: number, fade = 2.5): number {
  return 1 - clamp(height / fade, 0, 1);
}

const blobs = new WeakSet<THREE.Mesh>();

/**
 * Turns a flat ground disc into a soft, squashed shadow that tightens near the
 * ground. The rig still places, scales and fades the disc through
 * `setShadow`; this reads the disc's height below the rig each draw.
 * `lift` is how far above the ground the rig parks the disc.
 */
export function softenBlob(blob: THREE.Mesh, lift: number): void {
  const material = blob.material;
  if (blobs.has(blob) || !(material instanceof THREE.MeshBasicMaterial)) return;
  blobs.add(blob);
  const tight = { value: 1 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.blobTight = tight;
    shader.uniforms.blobShown = blobShown;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBlob;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlob = position.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBlob;\nuniform float blobTight;\nuniform float blobShown;')
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
        float blobR = length( vBlob );
        // Near the ground: a tight, dark core with a short edge. Higher up: wide and faint.
        float blobEdge = mix( 0.85, 0.3, blobTight );
        float blobCore = mix( 0.7, 1.35, blobTight ) * ( 1.0 - 0.45 * blobR * blobR );
        diffuseColor.a *= ( 1.0 - smoothstep( 1.0 - blobEdge, 1.0, blobR ) ) * blobCore * blobShown;`);
  };
  material.customProgramCacheKey = () => 'soft-blob-v1';
  material.needsUpdate = true;
  blob.onBeforeRender = () => {
    tight.value = blobTightness(Math.max(0, lift - blob.position.y));
  };
}
