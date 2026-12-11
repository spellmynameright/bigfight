import * as THREE from 'three';
import { characterById } from '../data/characters';
import { paletteFor } from '../data/skins';
import { addPresentationEnvironment, addPresentationLights, configurePresentationRenderer } from '../render/presentation';
import { buildCharacterRig } from '../rigs/characterBuilders';
import { poseFightStance } from '../rigs/poses';

/**
 * A full-body picture of a fighter wearing one look, built the way a fight
 * builds a fighter in a look, so the picture on a look card is the fighter
 * the player will see. Pictures are kept for the session.
 */

/** Pictures are tall, like a fighter, so the fighter fills its card. */
const WIDTH = 240;
const HEIGHT = 360;
const cache = new Map<string, string>();
let renderer: THREE.WebGLRenderer | null = null;

export function lookShot(characterId: string, skinId: string): string {
  const key = `${characterId}:${skinId}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const rig = buildCharacterRig({ ...characterById(characterId), palette: paletteFor(characterId, skinId) });
  rig.setShadow(null, 0);
  rig.setPose(poseFightStance(0.4), 1);
  rig.root.rotation.y = -Math.PI / 2 + 0.38;

  const scene = new THREE.Scene();
  addPresentationLights(scene);
  scene.add(rig.root);
  rig.root.updateMatrixWorld(true);
  rig.root.traverse((node) => { if (node instanceof THREE.SkinnedMesh) node.computeBoundingBox(); });
  const box = new THREE.Box3().setFromObject(rig.root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 200);
  const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
  const distance = Math.max(size.y * 0.53, (size.x * 0.53) / camera.aspect) / tanHalf;
  camera.position.set(center.x, center.y, box.max.z + distance);
  camera.lookAt(center);

  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    configurePresentationRenderer(renderer);
    renderer.setSize(WIDTH, HEIGHT, false);
  }
  addPresentationEnvironment(scene, renderer);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(rig.root);
  rig.dispose();
  cache.set(key, url);
  return url;
}
