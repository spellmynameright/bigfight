/**
 * Volt, NEW look modelled in Blender (Lab and opt-in playtest, awaiting the family's
 * sign-off).
 *
 * The parts are hand-modelled, one rigid piece per joint, in
 * `../models/volt-modelled.glb`: each piece's origin sits on its joint's pivot
 * in today's bind pose, in the sculpture's own units (+Z is the front). They
 * hang on today's skeleton (the Relic sentinel's joints, built here with no
 * parts of its own), so every pose and move is today's. Colours come from the
 * pieces' material names (stone, dark, accent, light, eye), drawn in the
 * sculpture's flat finishes with the NEW look's gold and cyan.
 *
 * The model is read once (`loadVoltModelled`) before the first build; the
 * Motion Review waits for it. Ordinary matches skip this download.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { sentinel, type Finish, type V3 } from './relic';
import type { ConceptRig, ConceptSubject, LabLook } from './types';
import { VOLT_NEW_INK, VoltSculpture } from './voltLook';

/** The model file, as the Lab fetches it. */
export const VOLT_MODELLED_URL = new URL('../models/volt-modelled.glb', import.meta.url).href;

/** Each piece (by its name in the model, without the dots a GLB loses) and the joint it rides. */
export const VOLT_MODELLED_PIECES: Readonly<Record<string, string>> = Object.freeze({
  mhips: 'relic.body.0', mtorso: 'relic.spine.0', mhead: 'relic.head.0', morbit: 'relic.orbit.0',
  marmL: 'relic.shoulder.L.0', marmR: 'relic.shoulder.R.0', mforeArmL: 'relic.elbow.L.0', mforeArmR: 'relic.elbow.R.0',
  mlegL: 'relic.hip.L.0', mlegR: 'relic.hip.R.0', mshinL: 'relic.knee.L.0', mshinR: 'relic.knee.R.0',
  mfootL: 'relic.ankle.L.0', mfootR: 'relic.ankle.R.0',
});

const FINISHES: readonly Finish[] = ['stone', 'dark', 'accent', 'light', 'eye'];

/** One coloured part of a piece, in the sculpture's space at the bind pose. */
interface Part { piece: string; finish: Finish; geometry: THREE.BufferGeometry }

let parts: readonly Part[] | null = null;
let loading: Promise<void> | null = null;

/** Reads the model from its bytes (the Lab's fetch, or a test's file). */
export async function setVoltModelled(bytes: ArrayBuffer): Promise<void> {
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const found: Part[] = [];
  for (const piece of scene.children) {
    if (!VOLT_MODELLED_PIECES[piece.name]) throw new Error(`The modelled Volt has a piece no joint takes: ${piece.name}`);
    piece.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const material = node.material as THREE.Material;
      const finish = material.name.replace(/\.\d+$/, '') as Finish;
      if (!FINISHES.includes(finish)) throw new Error(`The modelled Volt's ${piece.name} has a colour the look lacks: ${material.name}`);
      const geometry = (node.geometry as THREE.BufferGeometry).clone().applyMatrix4(node.matrixWorld);
      found.push({ piece: piece.name, finish, geometry });
      node.geometry.dispose();
      material.dispose();
    });
  }
  const missing = Object.keys(VOLT_MODELLED_PIECES).filter((name) => !found.some((part) => part.piece === name));
  if (missing.length) throw new Error(`The modelled Volt lacks pieces: ${missing.join(', ')}`);
  for (const part of parts ?? []) part.geometry.dispose();
  parts = found;
}

/** Fetches and reads the model, once. */
export function loadVoltModelled(): Promise<void> {
  loading ??= fetch(VOLT_MODELLED_URL)
    .then((response) => {
      if (!response.ok) throw new Error(`The modelled Volt did not load: ${response.status}`);
      return response.arrayBuffer();
    })
    .then(setVoltModelled)
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

export function voltModelledLoaded(): boolean {
  return parts !== null;
}

/** Today's skeleton with no parts: every joint as the sentinel places it, nothing drawn. */
class SkeletonOnly extends VoltSculpture {
  override mesh(_parent: THREE.Object3D, geometry: THREE.BufferGeometry, p: V3, _finish?: Finish, rotation?: V3): THREE.Mesh {
    geometry.dispose();
    // Handed back for the builder's touches (a scale, a flag), then dropped.
    const unused = new THREE.Mesh();
    unused.position.set(...p);
    if (rotation) unused.rotation.set(...rotation);
    return unused;
  }
}

/** The pieces of one connected surface each, welded by position (an eye apiece). */
function islands(geometry: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index ? index.count : position.count;
  const vertex = (i: number) => (index ? index.getX(i) : i);
  const root = new Map<string, string>();
  const keyOf = (v: number) => `${position.getX(v).toFixed(4)},${position.getY(v).toFixed(4)},${position.getZ(v).toFixed(4)}`;
  const find = (key: string): string => {
    let at = key;
    while (root.get(at) !== at) at = root.get(at) ?? at;
    root.set(key, at);
    return at;
  };
  const join = (a: string, b: string) => { root.set(find(a), find(b)); };
  for (let i = 0; i < count; i += 3) {
    const keys = [keyOf(vertex(i)), keyOf(vertex(i + 1)), keyOf(vertex(i + 2))];
    for (const key of keys) if (!root.has(key)) root.set(key, key);
    join(keys[0]!, keys[1]!);
    join(keys[0]!, keys[2]!);
  }
  const groups = new Map<string, number[]>();
  for (let i = 0; i < count; i += 3) {
    const group = find(keyOf(vertex(i)));
    const list = groups.get(group) ?? [];
    list.push(vertex(i), vertex(i + 1), vertex(i + 2));
    groups.set(group, list);
  }
  if (groups.size <= 1) return [geometry.clone()];
  return [...groups.values()].map((triangles) => compact(geometry, triangles));
}

/** A geometry of only the vertices `triangles` use, so its bounds and middle are its own. */
function compact(geometry: THREE.BufferGeometry, triangles: readonly number[]): THREE.BufferGeometry {
  const kept = new Map<number, number>();
  const index = triangles.map((vertex) => {
    let at = kept.get(vertex);
    if (at === undefined) kept.set(vertex, (at = kept.size));
    return at;
  });
  const part = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const size = attribute.itemSize;
    const values = new (attribute.array.constructor as Float32ArrayConstructor)(kept.size * size);
    for (const [from, to] of kept) for (let k = 0; k < size; k += 1) values[to * size + k] = attribute.getComponent(from, k);
    part.setAttribute(name, new THREE.BufferAttribute(values, size, attribute.normalized));
  }
  part.setIndex(index);
  return part;
}

/** Builds the modelled NEW look of `subject` (Volt, in any of Volt's palettes). */
export function buildVoltModelled(subject: ConceptSubject): ConceptRig {
  if (subject.id !== 'volt') throw new Error(`The modelled Volt look is Volt's only, not ${subject.id}`);
  if (!parts) throw new Error('The modelled Volt is not loaded yet (loadVoltModelled)');
  const sculpture = new SkeletonOnly(subject);
  sentinel(sculpture);
  sculpture.root.name = `relic-${subject.id}`;
  const rig = sculpture.finish();
  // The pieces were modelled on the bind pose: put every joint there to hang them, then back to the ready pose.
  for (const joint of sculpture.joints) {
    if (joint.position) joint.node.position.copy(joint.position);
    if (joint.rotation) joint.node.rotation.copy(joint.rotation);
    if (joint.scale) joint.node.scale.copy(joint.scale);
  }
  sculpture.root.updateMatrixWorld(true);
  for (const part of parts) {
    const joint = sculpture.root.getObjectByName(VOLT_MODELLED_PIECES[part.piece]!);
    if (!joint) throw new Error(`Today's Volt has no joint ${VOLT_MODELLED_PIECES[part.piece]}`);
    // Eyes blink one at a time about their own middles; other parts stay whole.
    const blinks = part.finish === 'eye' && part.piece === 'mhead';
    for (const [i, geometry] of (part.finish === 'eye' ? islands(part.geometry) : [part.geometry.clone()]).entries()) {
      // Each part sits at its own middle, as a sculpted part does (the rig reads joints' turns from where their parts are).
      geometry.computeBoundingBox();
      const middle = geometry.boundingBox!.getCenter(new THREE.Vector3());
      geometry.translate(-middle.x, -middle.y, -middle.z);
      sculpture.geometries.add(geometry);
      const mesh = new THREE.Mesh(geometry, sculpture.materials[part.finish]);
      mesh.name = `volt-modelled.${part.piece.slice(1)}.${part.finish}.${i}`;
      mesh.position.copy(middle);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (blinks) mesh.userData.eye = true;
      // No ink round a light: at fight size a ring would swallow it; the visor and armour are its dark edge.
      if (part.finish === 'eye') mesh.userData.noOutline = true;
      sculpture.root.add(mesh);
      joint.attach(mesh);
    }
  }
  rig.animate(0, 'ready');
  return rig;
}

/** The look as the Lab asks for it: read the model first (`load`), then build. */
export const VOLT_MODELLED_LOOK: LabLook = Object.freeze({
  key: 'modelled', label: '★ NEW (MODELLED)', build: buildVoltModelled, inkScale: VOLT_NEW_INK, load: loadVoltModelled, loaded: voltModelledLoaded,
});
