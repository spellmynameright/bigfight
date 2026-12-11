/**
 * Shader and upload warm-up for the start of a fight.
 *
 * `compileAsync` builds a program for every material in the scene, hidden
 * objects included, without blocking the page where the browser can compile
 * in parallel. It does not cover what only a real draw does: shadow depth
 * programs, buffer and texture uploads. So once it resolves, one frame is
 * drawn with every object shown and none culled, then the real frame is drawn
 * over it in the same task, so the warm-up frame never reaches the screen.
 */
import type * as THREE from 'three';

export interface WarmupRenderer {
  compileAsync(scene: THREE.Object3D, camera: THREE.Camera): Promise<THREE.Object3D>;
  getRenderTarget(): THREE.WebGLRenderTarget | null;
  setRenderTarget(target: THREE.WebGLRenderTarget | null): void;
}

/**
 * `target` is where the scene is drawn on this tier (the high tier's HDR
 * target, or null for the canvas), because programs differ by destination.
 * `drawFrame` draws one complete frame the way the game does, shadows and
 * post-processing included. `probes` stand in for things that only appear
 * later in a fight (a glow on a weapon picked up from a crate): they are in
 * the scene for the compile and the warm-up frame, then taken out again.
 */
export async function warmUp(
  renderer: WarmupRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  drawFrame: () => void,
  probes: readonly THREE.Object3D[] = [],
): Promise<void> {
  for (const probe of probes) scene.add(probe);
  try {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    // A fighter turns see-through while invulnerable, which is its own program:
    // compile that variant of every opaque character surface first.
    const ghosts = ghostableMaterials(scene);
    setTransparent(ghosts, true);
    const ghostCompiled = renderer.compileAsync(scene, camera);
    setTransparent(ghosts, false);
    const compiled = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(previous);
    await Promise.all([ghostCompiled, compiled]);
    drawWithEverythingShown(scene, drawFrame);
  } finally {
    for (const probe of probes) scene.remove(probe);
  }
  drawFrame();
}

/** Opaque lit surfaces outside the stage: the ones a rig can fade to a ghost. */
export function ghostableMaterials(scene: THREE.Object3D): THREE.Material[] {
  const found = new Set<THREE.Material>();
  const visit = (object: THREE.Object3D): void => {
    if (object.userData.stagePart) return;
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && !object.userData.outlineHull) {
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const lit = (material as THREE.MeshStandardMaterial).isMeshStandardMaterial
          || (material as THREE.MeshToonMaterial).isMeshToonMaterial;
        if (lit && !material.transparent) found.add(material);
      }
    }
    for (const child of object.children) visit(child);
  };
  visit(scene);
  return [...found];
}

function setTransparent(materials: readonly THREE.Material[], transparent: boolean): void {
  for (const material of materials) {
    material.transparent = transparent;
    material.needsUpdate = true;
  }
}

/** Draws once with every object visible and unculled, then puts every flag back. */
export function drawWithEverythingShown(scene: THREE.Object3D, drawFrame: () => void): void {
  const objects: THREE.Object3D[] = [];
  const visible: boolean[] = [];
  const culled: boolean[] = [];
  scene.traverse((object) => {
    objects.push(object);
    visible.push(object.visible);
    culled.push(object.frustumCulled);
    object.visible = true;
    object.frustumCulled = false;
  });
  try {
    drawFrame();
  } finally {
    for (let i = 0; i < objects.length; i += 1) {
      objects[i]!.visible = visible[i]!;
      objects[i]!.frustumCulled = culled[i]!;
    }
  }
}
