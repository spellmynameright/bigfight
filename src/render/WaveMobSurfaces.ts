import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const EAGLE_JOINTS = [
  'raptor-breast', 'raptor-head', 'wing-left', 'wing-right', 'talon-left', 'talon-right',
];

/** Combine the eagle's rigid feathers and trim under the joints that already pose them. */
export function batchWaveMobSurfaces(root: THREE.Group): () => void {
  if (root.userData.subject !== 'miniEagle' || root.userData.approvedStyle !== 'vanguard') return () => {};
  const batches: THREE.Mesh[] = [];
  const originalLayers = new Map<THREE.Mesh, number>();
  for (const name of EAGLE_JOINTS) {
    const joint = root.getObjectByName(name);
    if (!joint) continue;
    const groups = new Map<THREE.Material, THREE.Mesh[]>();
    for (const piece of joint.children) {
      if (!(piece instanceof THREE.Mesh) || Array.isArray(piece.material) || piece.material.transparent || !piece.visible) continue;
      const pieces = groups.get(piece.material);
      if (pieces) pieces.push(piece);
      else groups.set(piece.material, [piece]);
    }

    for (const [material, pieces] of groups) {
      if (pieces.length < 2) continue;
      const parts = pieces.map((piece) => {
        piece.updateMatrix();
        const geometry = piece.geometry.clone().applyMatrix4(piece.matrix);
        if (!geometry.index) {
          geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
        }
        return geometry;
      });
      const geometry = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      if (!geometry) continue;
      const batch = new THREE.Mesh(geometry, material);
      batch.name = 'joined-eagle-surface';
      batch.castShadow = pieces[0]!.castShadow;
      batch.receiveShadow = pieces[0]!.receiveShadow;
      joint.add(batch);
      // The original meshes still supply the ink hull's pose and visibility.
      for (const piece of pieces) {
        originalLayers.set(piece, piece.layers.mask);
        piece.layers.disableAll();
      }
      batches.push(batch);
    }
  }
  return () => {
    for (const batch of batches) {
      batch.removeFromParent();
      batch.geometry.dispose();
    }
    for (const [piece, mask] of originalLayers) piece.layers.mask = mask;
  };
}
