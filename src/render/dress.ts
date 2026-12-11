/**
 * The finished look for a built character or weapon: surfaces take the cast
 * finish (`castFinish.ts`), one ink hull outlines the whole model (and casts its
 * shadow on the high tier), and the ground blob becomes soft and tightens
 * near the ground. Called once when a model is built, never per frame.
 */
import * as THREE from 'three';
import { markBody } from './bodyMask';
import { setLightRole, type LightRole } from './castFinish';
import { addOutline } from './outline';
import { ARENA_PRESENTATION } from './presentation';
import { softenBlob } from './shadows';
import { applyToonRamp } from './toon';

/** Where the approved rigs park their ground disc above the ground. */
const APPROVED_BLOB_LIFT = 0.025;

/** `role` says whose model it is, which sets how strong its lights are (`LIGHT_ROLES`). */
export function dressCharacter(root: THREE.Object3D, role: LightRole = 'fighter'): void {
  markBody(root);
  if (!ARENA_PRESENTATION) return;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) applyToonRamp(material);
  });
  setLightRole(root, role);
  addOutline(root, root.name || undefined);
  const blob = root.getObjectByName('approved-ground-shadow');
  if (blob instanceof THREE.Mesh) softenBlob(blob, APPROVED_BLOB_LIFT);
}

/** Weapons are toon already; they get their own hull, since they move between hands. */
export function dressWeapon(group: THREE.Group): void {
  markBody(group);
  if (!ARENA_PRESENTATION) return;
  setLightRole(group, 'weapon');
  addOutline(group, group.name || undefined);
}
