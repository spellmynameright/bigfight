import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { addOutline, OutlineHull } from './outline';

type Surface = { geometry: THREE.BufferGeometry; users: number };
const surfaces = new WeakMap<THREE.BufferGeometry, Map<string, Surface>>();
const weldedHulls = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Skip unchanged local transforms and propagate world changes from the joints that moved. */
export function cacheWaveMobMatrices(root: THREE.Group): void {
  root.traverse((node) => {
    const update = node.updateMatrix;
    const position = new THREE.Vector3();
    const orientation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    node.updateMatrix = function () {
      if (this.position.equals(position) && this.quaternion.equals(orientation) && this.scale.equals(scale)) return;
      position.copy(this.position);
      orientation.copy(this.quaternion);
      scale.copy(this.scale);
      update.call(this);
    };
    if (node instanceof THREE.SkinnedMesh && node.layers.mask === 0) {
      // A merged source still supplies its animated bones. Only CPU skin
      // queries need the source's own inverse bind transform.
      const applyBone = node.applyBoneTransform;
      const previous = new THREE.Matrix4();
      node.updateMatrixWorld = THREE.Object3D.prototype.updateMatrixWorld;
      node.applyBoneTransform = function <T extends THREE.Vector3 | THREE.Vector4>(index: number, point: T): T {
        if (!previous.equals(this.matrixWorld)) {
          previous.copy(this.matrixWorld);
          this.bindMatrixInverse.copy(previous).invert();
        }
        applyBone.call(this, index, point);
        return point;
      };
    }
  });
  const parentWorld = new THREE.Matrix4();
  let parent: THREE.Object3D | null | undefined;
  const updateWorld = root.updateMatrixWorld;
  root.updateMatrixWorld = function () {
    // Warm-up reveals the dormant pool before drawing.
    if (!this.visible) return;
    const moved = parent !== this.parent || (this.parent !== null && !parentWorld.equals(this.parent.matrixWorld));
    if (moved) {
      parent = this.parent;
      if (parent) parentWorld.copy(parent.matrixWorld);
    }
    updateWorld.call(this, moved);
  };
}

/** Share the outline's existing joint transforms with the opaque surface batches. */
export function batchWaveMobSurfaces(root: THREE.Group, rebuildOutline = false): () => void {
  let hull = root.children.find((child) => child instanceof OutlineHull);
  if (!hull) return () => {};
  if (rebuildOutline) {
    const original = hull;
    original.removeFromParent();
    const replacement = addOutline(root, `endless:${root.userData.subject}`);
    if (replacement) {
      hull = replacement;
      original.skeleton.dispose();
    } else {
      root.add(original);
    }
  }

  const sourceHull = hull.geometry;
  let welded = weldedHulls.get(sourceHull);
  if (!welded) {
    welded = mergeVertices(sourceHull, 1e-6);
    weldedHulls.set(sourceHull, welded);
  }
  hull.geometry = welded;
  const cache = surfaces.get(sourceHull) ?? new Map<string, Surface>();
  surfaces.set(sourceHull, cache);
  const bones = new Map<THREE.Object3D, number>(hull.skeleton.bones.map((bone, index) => [bone, index]));
  const originalLayers = new Map<THREE.Mesh, number>();
  const byMaterial = new Map<THREE.MeshStandardMaterial, THREE.Mesh[]>();
  const ordinal = new Map<THREE.Mesh, number>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)
      || node.material.transparent || node.renderOrder !== 0 || node.castShadow || node.receiveShadow) return;
    const skin = node instanceof THREE.SkinnedMesh;
    if (skin ? node.bindMode !== THREE.AttachedBindMode || !node.skeleton.bones.every((bone) => bones.has(bone)) : !bones.has(node)) return;
    if (Object.keys(node.geometry.attributes).some((key) =>
      !['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(key))) return;
    const list = byMaterial.get(node.material) ?? [];
    ordinal.set(node, ordinal.size);
    list.push(node);
    byMaterial.set(node.material, list);
  });

  const batches: { batch: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; key: string; surface: Surface }[] = [];
  for (const [material, pieces] of byMaterial) {
    if (pieces.length < 2) continue;
    // Pool slots of the same rig share buffers. Each still has its own pose and tint.
    const key = pieces.map((piece) => `${ordinal.get(piece)}:${piece.geometry.getAttribute('position').count}`).join(',');
    let surface = cache.get(key);
    if (!surface) {
      const parts = pieces.map((piece) => surfaceSkin(piece, bones));
      const geometry = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      if (!geometry) continue;
      surface = { geometry, users: 0 };
      cache.set(key, surface);
    }
    surface.users++;
    const surfaceMaterial = rigidMaterial(material);
    const batch = new THREE.SkinnedMesh(surface.geometry, surfaceMaterial);
    batch.name = 'wave-surface-batch';
    batch.bind(hull.skeleton, hull.bindMatrix);
    batch.frustumCulled = false;
    const updateWorld = batch.updateMatrixWorld.bind(batch);
    batch.updateMatrixWorld = (force) => {
      surfaceMaterial.color.copy(material.color);
      surfaceMaterial.opacity = material.opacity;
      surfaceMaterial.transparent = material.transparent;
      surfaceMaterial.depthWrite = material.depthWrite;
      if (force || batch.matrixWorldNeedsUpdate) updateWorld(force);
    };
    root.add(batch);
    for (const piece of pieces) {
      originalLayers.set(piece, piece.layers.mask);
      piece.layers.disableAll();
    }
    batches.push({ batch, key, surface });
  }
  return () => {
    for (const { batch, key, surface } of batches) {
      batch.removeFromParent();
      batch.material.dispose();
      if (--surface.users === 0) {
        surface.geometry.dispose();
        cache.delete(key);
      }
    }
    for (const [piece, mask] of originalLayers) piece.layers.mask = mask;
    hull.geometry = sourceHull;
  };
}

const RIGID_NORMALS = THREE.ShaderChunk.skinnormal_vertex.replace(
  'objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;',
  `mat3 linear = mat3(skinMatrix);
  if (rigidSurface < 0.5) objectNormal = linear * objectNormal;
  else if (abs(determinant(linear)) > 1e-12) objectNormal = transpose(inverse(linear)) * objectNormal;`,
);

function rigidMaterial(source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const material = source.clone();
  const compile = source.onBeforeCompile.bind(source);
  const key = source.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}:wave-rigid-normal`;
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    // Rigid parts can be scaled along one axis. Their lighting still uses the
    // inverse-transpose normal transform of an ordinary mesh.
    shader.vertexShader = 'attribute float rigidSurface;\n' + shader.vertexShader.replace('#include <skinnormal_vertex>', RIGID_NORMALS);
  };
  return material;
}

function surfaceSkin(piece: THREE.Mesh, bones: ReadonlyMap<THREE.Object3D, number>): THREE.BufferGeometry {
  const geometry = piece.geometry.clone();
  const count = geometry.getAttribute('position').count;
  const indices = new Uint16Array(count * 4);
  const rigid = new Float32Array(count);
  if (piece instanceof THREE.SkinnedMesh) {
    geometry.applyMatrix4(piece.bindMatrix);
    const source = geometry.getAttribute('skinIndex');
    const boneMap = piece.skeleton.bones.map((bone) => bones.get(bone)!);
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 4; j++) indices[i * 4 + j] = boneMap[source.getComponent(i, j)] ?? 0;
    }
  } else {
    const bone = bones.get(piece)!;
    const weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      indices[i * 4] = bone;
      weights[i * 4] = 1;
    }
    rigid.fill(1);
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
  geometry.setAttribute('rigidSurface', new THREE.BufferAttribute(rigid, 1));
  if (!geometry.index) geometry.setIndex(Array.from({ length: count }, (_, i) => i));
  if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  return geometry;
}
