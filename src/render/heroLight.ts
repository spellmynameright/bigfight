/**
 * The hero light: one light set for showcase scenes (title, hub, select
 * boards, fighter page, results, the portraits photographed for tiles), so a
 * fighter standing in a menu looks staged rather than dropped in.
 *
 * One call per scene, `addHeroLight(scene, renderer)`, in place of
 * `addPresentationLights` and `addPresentationEnvironment`:
 * - a warm key from the upper left, a cool fill from the right and a strong
 *   rim from behind, for everything in the scene that is not cast (plinths,
 *   props), plus the shared reflection map;
 * - for the cast, the same key with a brighter, wider rim and a stronger
 *   highlight, swapped in while this scene draws and put back after, so a
 *   fight drawn by the same page is untouched;
 * - a soft contact shadow under the feet of every fighter, enemy, boss and
 *   sidekick in the scene, found as it draws, so a fighter added later gets
 *   one too.
 * `dispose()` takes all of it out again.
 */
import * as THREE from 'three';
import { CAST_KEY_DIRECTION, FIGHT_LIGHT, castLight } from './castFinish';
import { addPresentationEnvironment } from './presentation';

/** The hero light's values for the cast: the fight's key, a bolder rim and highlight. */
export const HERO_CAST = Object.freeze({
  rimColor: new THREE.Color(0.78, 0.9, 1),
  rimGain: 2,
  shineGain: 1.3,
});

/** How dark the contact shadow is at its centre. */
export const CONTACT_OPACITY = 0.62;
/** Contact shadow radius as a share of the footprint of what stands on the ground (feet, legs, hem). */
const CONTACT_SPREAD = 0.75;
/** The share of a model's height, from the ground up, whose parts make its footprint. */
const CONTACT_GROUND_BAND = 0.2;
const CONTACT_NAME = 'hero-contact-shadow';

export interface HeroLight {
  readonly lights: THREE.Group;
  dispose(): void;
}

let contactTexture: THREE.DataTexture | null = null;
let contactMaterial: THREE.MeshBasicMaterial | null = null;
const contactGeometry = new THREE.CircleGeometry(1, 40);

/** A soft round shadow: a dark core where the feet touch, a soft skirt, gone at the edge. Shared by every contact shadow. */
function contactShadowMaterial(): THREE.MeshBasicMaterial {
  if (contactMaterial) return contactMaterial;
  const size = 64;
  const bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
      const skirt = Math.max(0, 1 - r);
      const core = Math.max(0, 1 - r / 0.55);
      const smooth = (v: number): number => v * v * (3 - 2 * v);
      const offset = (y * size + x) * 4;
      bytes.set([255, 255, 255, Math.round(255 * (0.45 * smooth(skirt) + 0.55 * smooth(core)))], offset);
    }
  }
  contactTexture = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  contactTexture.magFilter = THREE.LinearFilter;
  contactTexture.minFilter = THREE.LinearFilter;
  contactTexture.needsUpdate = true;
  contactMaterial = new THREE.MeshBasicMaterial({
    color: 0x1a1233,
    map: contactTexture,
    transparent: true,
    opacity: CONTACT_OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  contactMaterial.name = 'HeroContactShadow';
  return contactMaterial;
}

/** A cast model's root: an approved rig (fighter, enemy, boss or sidekick). */
function isCastRoot(object: THREE.Object3D): boolean {
  return typeof object.userData.approvedStyle === 'string';
}

/** Lays a contact shadow under a cast model's feet, sized to its footprint, once. */
function groundModel(root: THREE.Object3D, added: THREE.Mesh[]): void {
  if (root.userData.heroContact) return;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  root.traverse((node) => {
    if (node instanceof THREE.Mesh && !node.userData.outlineHull && !node.userData.outlineEdge && node.visible) {
      box.expandByObject(node, true);
    }
  });
  if (box.isEmpty()) return;
  const ground = box.min.y + (box.max.y - box.min.y) * CONTACT_GROUND_BAND;
  const feet = new THREE.Box3();
  const part = new THREE.Box3();
  root.traverse((node) => {
    if (node instanceof THREE.Mesh && !node.userData.outlineHull && !node.userData.outlineEdge && node.visible) {
      part.setFromObject(node, true);
      if (part.min.y <= ground) feet.union(part);
    }
  });
  const size = (feet.isEmpty() ? box : feet).getSize(new THREE.Vector3());
  const scale = root.getWorldScale(new THREE.Vector3());
  const footprint = Math.max(size.x / Math.max(scale.x, 1e-6), size.z / Math.max(scale.z, 1e-6));
  const shadow = new THREE.Mesh(contactGeometry, contactShadowMaterial());
  shadow.name = CONTACT_NAME;
  shadow.userData.noOutline = true;
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.006;
  shadow.scale.set(footprint * CONTACT_SPREAD, footprint * CONTACT_SPREAD * 0.62, 1);
  shadow.renderOrder = -1;
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  root.add(shadow);
  root.userData.heroContact = shadow;
  // Added during the scene's onBeforeRender, after three has updated world matrices for this frame.
  shadow.updateMatrixWorld(true);
  added.push(shadow);
}

function useHeroCast(): void {
  castLight.castRimColor.value.copy(HERO_CAST.rimColor);
  castLight.castRimGain.value = HERO_CAST.rimGain;
  castLight.castShineGain.value = HERO_CAST.shineGain;
}

function useFightCast(): void {
  castLight.castKeyDir.value.copy(FIGHT_LIGHT.keyDir);
  castLight.castRimColor.value.copy(FIGHT_LIGHT.rimColor);
  castLight.castRimGain.value = FIGHT_LIGHT.rimGain;
  castLight.castShineGain.value = FIGHT_LIGHT.shineGain;
}

/**
 * Lights a showcase scene with the hero light. Pass the renderer that draws
 * it to also give the scene the shared reflection map.
 */
export function addHeroLight(scene: THREE.Scene, renderer?: THREE.WebGLRenderer): HeroLight {
  const lights = new THREE.Group();
  lights.name = 'hero-lighting';
  const sky = new THREE.HemisphereLight(0xc9dcff, 0x3b3158, 0.55);
  const key = new THREE.DirectionalLight(0xffe4c4, 2.9);
  key.position.set(...CAST_KEY_DIRECTION);
  const fill = new THREE.DirectionalLight(0x9cc2ff, 0.8);
  fill.position.set(10, 3, 8);
  const rim = new THREE.DirectionalLight(0xd6eaff, 2.4);
  rim.position.set(3, 7, -11);
  lights.add(sky, key, fill, rim);
  scene.add(lights);
  if (renderer) addPresentationEnvironment(scene, renderer);

  const added: THREE.Mesh[] = [];
  const before = scene.onBeforeRender;
  const after = scene.onAfterRender;
  scene.onBeforeRender = (...args) => {
    before.apply(scene, args);
    scene.traverseVisible((node) => {
      if (isCastRoot(node)) groundModel(node, added);
    });
    useHeroCast();
  };
  scene.onAfterRender = (...args) => {
    useFightCast();
    after.apply(scene, args);
  };

  return {
    lights,
    dispose: () => {
      scene.remove(lights);
      scene.onBeforeRender = before;
      scene.onAfterRender = after;
      for (const shadow of added) {
        if (shadow.parent) delete shadow.parent.userData.heroContact;
        shadow.removeFromParent();
      }
      added.length = 0;
      useFightCast();
    },
  };
}
