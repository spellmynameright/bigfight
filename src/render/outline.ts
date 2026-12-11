/**
 * Ink outlines for characters and weapons.
 *
 * Each character gets an inverted hull of every opaque part, merged into a
 * single skinned mesh whose bones are the parts themselves. The rig keeps
 * animating its parts as before and the hull follows them in one draw call.
 * The hull is pushed out along its normals by a number of screen pixels: a
 * fixed world width where the model is big on screen (a bold line at hero
 * size), never thinner than a floor that keeps the line readable at fight
 * size, and never bolder than a ceiling that keeps thin parts such as blades
 * from swelling. A hidden part (a sheathed weapon, a dropped piece)
 * collapses its slice of the hull, and the hull fades out with the rig while
 * it blinks after a respawn. The hull also stands in for the character in the
 * shadow pass, so shadows cost one draw per character too.
 *
 * The ink is a dark tone of the part's own colour, dark enough on a white
 * part too, so a light fighter keeps a dark line on a light sky. (A second,
 * light band outside the ink was tried and measured worse on the painted
 * stage: it softened the line, so it was taken out.)
 * A rig that is see-through on purpose (a ghost boss) can keep its edge while
 * faded: a depth-only copy of its body stops the hull showing through it.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { castLight, GLOW_ON_PAINT } from './castFinish';

/** Thinnest ink in drawing-buffer pixels: 3.5 at 1080 rows, never under 2.25 on small screens, 7 at most. */
export function outlinePixels(bufferHeight: number): number {
  return Math.min(7, Math.max(2.25, (3.5 * bufferHeight) / 1080));
}

/** Ink width in world units where a model is big on screen, so a hero-size fighter gets a bold line. */
export const OUTLINE_WORLD = 0.016;
/** The boldest ink, as a multiple of the thinnest. */
export const OUTLINE_BOLDEST = 2.6;

/**
 * Ink width in pixels at a point `pixelsPerUnit` buffer pixels per world unit
 * from the camera: the world width while that is bold enough, never thinner
 * than `outlinePixels` (fight size), never bolder than `OUTLINE_BOLDEST` times it.
 */
export function inkPixels(bufferHeight: number, pixelsPerUnit: number): number {
  const thinnest = outlinePixels(bufferHeight);
  return Math.min(thinnest * OUTLINE_BOLDEST, Math.max(thinnest, OUTLINE_WORLD * pixelsPerUnit));
}

/** How dark ink is against its part, and its floor, as sRGB lightness (how it looks, not linear light). */
export const INK_LIGHTNESS = 0.25;
export const INK_FLOOR = 0.05;
/** Ink is never lighter than this relative luminance, so a white part still gets a dark line. */
export const INK_MAX_LUMINANCE = 0.015;

/** WCAG relative luminance of a colour (three.js keeps colours in linear light). */
export function relativeLuminance(color: THREE.Color): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

/** The lightness, between `lo` and `hi`, at which `hue` and `saturation` reach `luminance`. */
function lightnessFor(h: number, s: number, lo: number, hi: number, luminance: number, probe: THREE.Color): number {
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (relativeLuminance(probe.setHSL(h, s, mid, THREE.SRGBColorSpace)) < luminance) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The ink tone of a part: its own hue, darkened by eye, never pure black, and dark enough on a white part. */
export function outlineInk(color: THREE.Color, target = new THREE.Color()): THREE.Color {
  const hsl = color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const s = Math.min(1, hsl.s * 0.85);
  let l = Math.max(INK_FLOOR, hsl.l * INK_LIGHTNESS);
  if (relativeLuminance(target.setHSL(hsl.h, s, l, THREE.SRGBColorSpace)) > INK_MAX_LUMINANCE) {
    l = Math.max(INK_FLOOR, lightnessFor(hsl.h, s, 0, l, INK_MAX_LUMINANCE, target) - 1e-4);
  }
  return target.setHSL(hsl.h, s, l, THREE.SRGBColorSpace);
}

const LIT_MATERIALS = [
  THREE.MeshStandardMaterial, THREE.MeshToonMaterial, THREE.MeshLambertMaterial, THREE.MeshPhongMaterial,
];

/** Parts that get ink: opaque lit surfaces with real volume. Shadows, glows, effects and stage pieces do not. */
export function isOutlinePart(object: THREE.Object3D): object is THREE.Mesh {
  if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh) return false;
  if (object.userData.stagePart || object.userData.noOutline) return false;
  const material = object.material;
  if (Array.isArray(material)) return false;
  if (!LIT_MATERIALS.some((type) => material instanceof type)) return false;
  if (material.transparent && material.opacity < 0.96) return false;
  if (material.side === THREE.DoubleSide || material.blending !== THREE.NormalBlending) return false;
  const geometry = object.geometry;
  if (!geometry.getAttribute('position')) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  // A flat card has no back to draw: its hull would sit on top of it.
  return Math.min(size.x, size.y, size.z) > Math.max(size.x, size.y, size.z) * 0.01;
}

/** Where a part's hull vertices come from: rigid parts are their own bone. */
interface PartSource {
  mesh: THREE.Mesh;
  bones: THREE.Object3D[];
  boneInverses: THREE.Matrix4[];
}

/** Skips a subtree that a caller marked as not part of this character (an equipped weapon has its own hull). */
function collectParts(root: THREE.Object3D, parts: PartSource[], skip: Set<THREE.Object3D>): void {
  if (skip.has(root) || root.userData.outlineHull || root.userData.outlineEdge) return;
  if (isOutlinePart(root)) {
    const mesh = root;
    if (mesh instanceof THREE.SkinnedMesh && mesh.bindMode === THREE.AttachedBindMode) {
      parts.push({ mesh, bones: mesh.skeleton.bones, boneInverses: mesh.skeleton.boneInverses });
    } else if (!(mesh instanceof THREE.SkinnedMesh)) {
      parts.push({ mesh, bones: [mesh], boneInverses: [new THREE.Matrix4()] });
    }
  }
  for (const child of root.children) collectParts(child, parts, skip);
}

/** Per-vertex normals averaged over every face that shares the position, so split edges do not tear the hull. */
function weldedNormals(positions: Float32Array, index: ArrayLike<number> | null, count: number): Float32Array {
  const keyOf = (i: number): string =>
    `${Math.round(positions[i * 3]! * 1e4)},${Math.round(positions[i * 3 + 1]! * 1e4)},${Math.round(positions[i * 3 + 2]! * 1e4)}`;
  const sums = new Map<string, THREE.Vector3>();
  const keys: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const key = keyOf(i);
    keys.push(key);
    if (!sums.has(key)) sums.set(key, new THREE.Vector3());
  }
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const triangles = index ? index.length / 3 : count / 3;
  for (let t = 0; t < triangles; t += 1) {
    const ia = index ? index[t * 3]! : t * 3;
    const ib = index ? index[t * 3 + 1]! : t * 3 + 1;
    const ic = index ? index[t * 3 + 2]! : t * 3 + 2;
    a.fromArray(positions, ia * 3);
    b.fromArray(positions, ib * 3);
    c.fromArray(positions, ic * 3);
    // Area-weighted face normal.
    const face = c.sub(b).cross(a.sub(b));
    sums.get(keys[ia]!)!.add(face);
    sums.get(keys[ib]!)!.add(face);
    sums.get(keys[ic]!)!.add(face);
  }
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const n = sums.get(keys[i]!)!;
    if (n.lengthSq() > 0) a.copy(n).normalize();
    else a.set(0, 1, 0);
    a.toArray(normals, i * 3);
  }
  return normals;
}

/**
 * Largest gap allowed between a round part and its coarser hull copy, in
 * world units. The closest fight camera (16 units, 42 degree field) puts
 * this at 0.7 px on 1080 rows and 1.4 px on 2160, inside the ink line at
 * either size.
 */
const HULL_SAG = 0.008;
const HULL_CURVE_SEGMENTS = 5;

/** Segments around a full circle of `radius` (world units) so no facet sags more than `HULL_SAG`. */
export function hullSegments(radius: number): number {
  if (radius <= HULL_SAG) return 6;
  return Math.max(6, Math.ceil(Math.PI / Math.acos(1 - HULL_SAG / radius)));
}

type Rebuild = (detail: 'source' | 'hull') => THREE.BufferGeometry | null;

/** How to make a primitive again from its parameters, at its own detail or the hull's. `scale` is its world scale. */
function rebuilder(geometry: THREE.BufferGeometry, scale: number): Rebuild | null {
  if (geometry instanceof THREE.ExtrudeGeometry) {
    const { shapes, options } = geometry.parameters;
    return (detail) => new THREE.ExtrudeGeometry(shapes, detail === 'hull' ? {
      ...options,
      curveSegments: Math.min(options.curveSegments ?? 12, HULL_CURVE_SEGMENTS),
      bevelSegments: Math.min(options.bevelSegments ?? 3, 1),
    } : options);
  }
  if (geometry instanceof THREE.LatheGeometry) {
    const { points, segments, phiStart, phiLength } = geometry.parameters;
    const reach = Math.max(...points.map((point) => Math.abs(point.x))) * scale;
    return (detail) => new THREE.LatheGeometry(points, detail === 'hull' ? Math.min(segments, hullSegments(reach)) : segments, phiStart, phiLength);
  }
  const p = (geometry as THREE.BufferGeometry & { parameters?: Record<string, number> }).parameters;
  if (!p) return null;
  if (geometry instanceof THREE.SphereGeometry) {
    const around = hullSegments(p.radius! * scale);
    return (detail) => {
      const w = detail === 'hull' ? Math.min(p.widthSegments!, around) : p.widthSegments!;
      const h = detail === 'hull' ? Math.min(p.heightSegments!, Math.max(4, Math.ceil(around / 2))) : p.heightSegments!;
      return new THREE.SphereGeometry(p.radius, w, h, p.phiStart, p.phiLength, p.thetaStart, p.thetaLength);
    };
  }
  if (geometry instanceof THREE.TorusGeometry) {
    return (detail) => {
      const r = detail === 'hull' ? Math.min(p.radialSegments!, hullSegments(p.tube! * scale)) : p.radialSegments!;
      const t = detail === 'hull' ? Math.min(p.tubularSegments!, hullSegments((p.radius! + p.tube!) * scale)) : p.tubularSegments!;
      return new THREE.TorusGeometry(p.radius, p.tube, r, t, p.arc);
    };
  }
  if (geometry instanceof RoundedBoxGeometry) {
    return (detail) => new RoundedBoxGeometry(p.width, p.height, p.depth, detail === 'hull' ? 1 : p.segments, p.radius);
  }
  return null;
}

/** The offset that turns `rebuilt` into `geometry` when it is only moved, else null. */
function translationOf(rebuilt: THREE.BufferGeometry, geometry: THREE.BufferGeometry): THREE.Vector3 | null {
  const pa = rebuilt.getAttribute('position');
  const pb = geometry.getAttribute('position');
  if (pa.count !== pb.count || pa.count === 0) return null;
  const offset = new THREE.Vector3(pb.getX(0) - pa.getX(0), pb.getY(0) - pa.getY(0), pb.getZ(0) - pa.getZ(0));
  for (let i = 0; i < pa.count; i += 1) {
    if (Math.abs(pa.getX(i) + offset.x - pb.getX(i)) > 1e-5 || Math.abs(pa.getY(i) + offset.y - pb.getY(i)) > 1e-5
      || Math.abs(pa.getZ(i) + offset.z - pb.getZ(i)) > 1e-5) return null;
  }
  return offset;
}

const hullSources = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

/**
 * The geometry a part contributes to the hull. A rigid sphere, torus, lathe,
 * extrusion or rounded box still as its constructor made it (moved at most)
 * is outlined from a copy with just enough segments for its size on screen,
 * which keeps the silhouette at about half the triangles; anything else
 * (skinned, edited after construction, any other shape) is used as it is.
 * Reads the part's world scale, so call it with the model's matrices current.
 */
export function outlineSource(mesh: THREE.Mesh): THREE.BufferGeometry {
  const geometry = mesh.geometry;
  if (mesh instanceof THREE.SkinnedMesh) return geometry;
  const scale = Math.round(mesh.matrixWorld.getMaxScaleOnAxis() * 1000) / 1000;
  let byScale = hullSources.get(geometry);
  if (!byScale) hullSources.set(geometry, byScale = new Map());
  const known = byScale.get(scale);
  if (known) return known;
  let source = geometry;
  const rebuild = rebuilder(geometry, scale);
  if (rebuild) {
    const original = rebuild('source');
    const offset = original ? translationOf(original, geometry) : null;
    const coarse = offset ? rebuild('hull') : null;
    if (coarse && offset && coarse.getAttribute('position').count < geometry.getAttribute('position').count) {
      source = coarse.translate(offset.x, offset.y, offset.z);
    } else {
      coarse?.dispose();
    }
    original?.dispose();
  }
  byScale.set(scale, source);
  return source;
}

/** One merged hull geometry from the parts; bone indices follow `bones`. */
function mergeParts(parts: PartSource[], bones: THREE.Object3D[]): THREE.BufferGeometry {
  const boneIndex = new Map<THREE.Object3D, number>();
  bones.forEach((bone, index) => boneIndex.set(bone, index));
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const indices: number[] = [];
  const ink = new THREE.Color();
  const point = new THREE.Vector3();
  const bindNormal = new THREE.Matrix3();
  let base = 0;
  for (const part of parts) {
    const geometry = outlineSource(part.mesh);
    const source = geometry.getAttribute('position') as THREE.BufferAttribute;
    const count = source.count;
    const local = new Float32Array(count * 3);
    const skinned = part.mesh instanceof THREE.SkinnedMesh ? part.mesh : null;
    if (skinned) bindNormal.getNormalMatrix(skinned.bindMatrix);
    for (let i = 0; i < count; i += 1) {
      point.fromBufferAttribute(source, i);
      if (skinned) point.applyMatrix4(skinned.bindMatrix);
      point.toArray(local, i * 3);
    }
    const index = geometry.index ? geometry.index.array : null;
    const normals = weldedNormals(local, index, count);
    const material = part.mesh.material as THREE.MeshStandardMaterial;
    outlineInk(material.color, ink);
    const skinIndices = skinned?.geometry.getAttribute('skinIndex');
    const skinWeights = skinned?.geometry.getAttribute('skinWeight');
    for (let i = 0; i < count; i += 1) {
      position.push(local[i * 3]!, local[i * 3 + 1]!, local[i * 3 + 2]!);
      normal.push(normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!);
      color.push(ink.r, ink.g, ink.b);
      if (skinIndices && skinWeights) {
        for (let k = 0; k < 4; k += 1) {
          const weight = skinWeights.getComponent(i, k);
          const bone = part.bones[skinIndices.getComponent(i, k)];
          skinIndex.push(weight > 0 && bone ? boneIndex.get(bone)! : 0);
          skinWeight.push(weight > 0 && bone ? weight : 0);
        }
      } else {
        skinIndex.push(boneIndex.get(part.mesh)!, 0, 0, 0);
        skinWeight.push(1, 0, 0, 0);
      }
    }
    if (index) for (let i = 0; i < index.length; i += 1) indices.push(base + index[i]!);
    else for (let i = 0; i < count; i += 1) indices.push(base + i);
    base += count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  merged.setAttribute('outlineColor', new THREE.Float32BufferAttribute(color, 3));
  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  merged.setIndex(indices);
  return merged;
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Bones are the character's parts. A part that is hidden, or sits under a
 * hidden node, gets a zero matrix, which collapses its slice of the hull.
 */
export class OutlineSkeleton extends THREE.Skeleton {
  constructor(bones: THREE.Object3D[], boneInverses: THREE.Matrix4[], private readonly owners: THREE.Object3D[], private readonly root: THREE.Object3D) {
    super(bones as THREE.Bone[], boneInverses);
  }

  override update(): void {
    super.update();
    const matrices = this.boneMatrices;
    if (!matrices) return;
    for (let i = 0; i < this.owners.length; i += 1) {
      if (!this.shown(this.owners[i]!)) ZERO.toArray(matrices, i * 16);
    }
  }

  private shown(object: THREE.Object3D): boolean {
    for (let node: THREE.Object3D | null = object; node && node !== this.root; node = node.parent) {
      if (!node.visible) return false;
    }
    return true;
  }
}

/** Which part of the edge a mesh draws. */
type EdgeKind = 'ink' | 'mask';

function edgeMaterial(kind: EdgeKind): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    name: kind === 'ink' ? 'OutlineHull' : 'OutlineMask',
    side: kind === 'mask' ? THREE.FrontSide : THREE.BackSide,
    defines: kind === 'ink' ? {} : { EDGE_MASK: '' },
    uniforms: {
      outlinePx: { value: 2 },
      outlineResolution: { value: new THREE.Vector2(1920, 1080) },
      outlineShown: { value: 1 },
      castHdr: castLight.castHdr,
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      attribute vec3 outlineColor;
      uniform float outlinePx;
      uniform vec2 outlineResolution;
      uniform float outlineShown;
      varying vec3 vInk;
      void main() {
        vInk = outlineColor;
        vec3 objectNormal = normal;
        vec3 transformed = position;
        float live = 1.0;
        #include <skinbase_vertex>
        #ifdef USE_SKINNING
          mat4 skinMatrix = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;
          mat3 linear = mat3( bindMatrixInverse * skinMatrix * bindMatrix );
          live = abs( determinant( linear ) );
          // Parts are scaled unevenly, so normals need the inverse transpose.
          if ( live > 1e-12 ) objectNormal = transpose( inverse( linear ) ) * objectNormal;
        #endif
        #include <skinning_vertex>
        vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
        vec4 clip = projectionMatrix * mvPosition;
        #ifndef EDGE_MASK
          vec3 viewNormal = normalize( normalMatrix * objectNormal );
          vec2 screenDir = ( projectionMatrix * vec4( viewNormal, 0.0 ) ).xy * outlineResolution;
          float len = length( screenDir );
          // inkPixels: the world width where the model is big on screen, between the thinnest and boldest ink.
          float pixelsPerUnit = projectionMatrix[ 1 ][ 1 ] * outlineResolution.y * 0.5 / max( clip.w, 1e-4 );
          float inkPx = clamp( ${OUTLINE_WORLD} * pixelsPerUnit, outlinePx, outlinePx * ${OUTLINE_BOLDEST} );
          if ( len > 1e-6 ) clip.xy += screenDir / len * ( 2.0 * inkPx / outlineResolution ) * clip.w;
        #endif
        // A collapsed part, or an edge not drawn this frame, moves out of view.
        if ( live <= 1e-12 || outlineShown < 0.5 ) clip = vec4( 2.0, 2.0, 2.0, 1.0 );
        gl_Position = clip;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float castHdr;
      varying vec3 vInk;
      void main() {
        // On the high tier the ink is marked as the cast's own, so a light's glow lands on it only faintly.
        gl_FragColor = vec4( vInk, castHdr > 0.5 ? ${GLOW_ON_PAINT.toFixed(3)} : 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  if (kind === 'mask') {
    // Depth only, a hair behind the body's own front faces so the body still draws over it.
    material.colorWrite = false;
    material.polygonOffset = true;
    material.polygonOffsetFactor = 1;
    material.polygonOffsetUnits = 4;
  }
  return material;
}

const materials: Record<EdgeKind, THREE.ShaderMaterial> = {
  ink: edgeMaterial('ink'),
  mask: edgeMaterial('mask'),
};

/** The one shared hull material: every hull draws with the same program. */
export function outlineMaterial(): THREE.ShaderMaterial {
  return materials.ink;
}

const bufferSize = new THREE.Vector2();

/** A rig this faint is on its way out: nothing of its edge is drawn. */
const FADED_OUT = 0.2;

/** How faded the rig is (1 is solid), read from the first part's material against what it was built with. */
interface FadeSource {
  readonly material: THREE.Material | null;
  readonly base: number;
  /** A rig that is see-through on purpose keeps its edge while faded. */
  keepWhenFaded: boolean;
}

/** One mesh of a character's edge. Uniforms are set per draw, so one material serves every character. */
class EdgeMesh extends THREE.SkinnedMesh {
  declare skeleton: OutlineSkeleton;
  constructor(geometry: THREE.BufferGeometry, skeleton: OutlineSkeleton, private readonly kind: EdgeKind, readonly fade: FadeSource) {
    super(geometry, materials[kind]);
    this.frustumCulled = false;
    this.castShadow = false;
    this.receiveShadow = false;
    this.bind(skeleton, new THREE.Matrix4());
  }

  override onBeforeRender(renderer: THREE.WebGLRenderer): void {
    const target = renderer.getRenderTarget();
    if (target) bufferSize.set(target.width, target.height);
    else renderer.getDrawingBufferSize(bufferSize);
    const material = materials[this.kind];
    const uniforms = material.uniforms;
    uniforms.outlineResolution!.value.copy(bufferSize);
    uniforms.outlinePx!.value = outlinePixels(bufferSize.y);
    const { material: from, base, keepWhenFaded } = this.fade;
    const alpha = from && base > 0 ? from.opacity / base : 1;
    const faded = alpha < 0.95;
    const shown = this.kind === 'mask'
      ? faded && alpha >= FADED_OUT
      : faded ? keepWhenFaded && alpha >= FADED_OUT : true;
    uniforms.outlineShown!.value = shown ? 1 : 0;
    material.uniformsNeedUpdate = true;
  }

  /** Bounds follow the posed parts (the bone matrices are refreshed first). */
  override computeBoundingBox(): void {
    this.skeleton.update();
    super.computeBoundingBox();
  }

  override raycast(): void {
    // Edges are never picked.
  }
}

/** A character's merged ink hull: the dark line, and the stand-in for the character in the shadow pass. */
export class OutlineHull extends EdgeMesh {
  constructor(geometry: THREE.BufferGeometry, skeleton: OutlineSkeleton, fade: FadeSource) {
    super(geometry, skeleton, 'ink', fade);
    this.name = 'outline-hull';
    this.userData.outlineHull = true;
    this.castShadow = true;
  }
}

/** Depth of the body itself while it is see-through, so the hull behind it stays hidden. */
export class OutlineMask extends EdgeMesh {
  constructor(geometry: THREE.BufferGeometry, skeleton: OutlineSkeleton, fade: FadeSource) {
    super(geometry, skeleton, 'mask', fade);
    this.name = 'outline-mask';
    this.userData.outlineEdge = true;
  }
}

const geometryCache = new Map<string, { geometry: THREE.BufferGeometry; signature: string }>();

/**
 * Adds an ink outline to a character or weapon and hands
 * its shadow to the hull: the parts stop casting (one shadow draw per
 * character instead of one per part) and never receive (no self-shadow
 * speckle on rounded parts). `cacheKey` names a model built the same way
 * every time, so its merged geometry is made once per session. Returns the
 * ink hull, or null when nothing qualifies.
 */
export function addOutline(root: THREE.Object3D, cacheKey?: string, skip: THREE.Object3D[] = []): OutlineHull | null {
  if (root.children.some((child) => child.userData.outlineHull)) return null;
  root.updateMatrixWorld(true);
  const parts: PartSource[] = [];
  collectParts(root, parts, new Set(skip));
  if (parts.length === 0) return null;
  const bones: THREE.Object3D[] = [];
  const boneInverses: THREE.Matrix4[] = [];
  const owners: THREE.Object3D[] = [];
  const seen = new Set<THREE.Object3D>();
  for (const part of parts) {
    part.bones.forEach((bone, i) => {
      if (seen.has(bone)) return;
      seen.add(bone);
      bones.push(bone);
      boneInverses.push(part.boneInverses[i]!.clone());
      owners.push(part.mesh);
    });
    part.mesh.castShadow = false;
    part.mesh.receiveShadow = false;
  }
  const signature = parts.map((part) => `${outlineSource(part.mesh).getAttribute('position').count}/${part.bones.length}`).join(',');
  let geometry: THREE.BufferGeometry;
  const cached = cacheKey ? geometryCache.get(cacheKey) : undefined;
  if (cached && cached.signature === signature) {
    geometry = cached.geometry;
  } else {
    geometry = mergeParts(parts, bones);
    if (cacheKey) geometryCache.set(cacheKey, { geometry, signature });
  }
  const fadeFrom = parts[0]!.mesh.material as THREE.Material;
  const fade: FadeSource = { material: fadeFrom, base: fadeFrom.opacity, keepWhenFaded: false };
  const skeleton = new OutlineSkeleton(bones, boneInverses, owners, root);
  const hull = new OutlineHull(geometry, skeleton, fade);
  root.add(hull);
  // The bone texture is the only per-character GPU resource; it is made again if the root comes back.
  root.addEventListener('removed', () => hull.skeleton.dispose());
  return hull;
}

/**
 * For a rig that is see-through on purpose at times (a ghost boss hovering):
 * keeps its edge while it is faded, with a depth-only copy of the body that
 * draws after the stage and before the edge, so the ink never shows through
 * the body; the see-through body then blends over both. Returns false when
 * the rig has no outline. A blinking fighter is left as it is: its edge goes
 * while it blinks after a respawn.
 */
export function keepOutlineWhenFaded(root: THREE.Object3D): boolean {
  const hull = root.children.find((child): child is OutlineHull => child instanceof OutlineHull);
  if (!hull) return false;
  if (hull.fade.keepWhenFaded) return true;
  hull.fade.keepWhenFaded = true;
  const mask = new OutlineMask(hull.geometry, hull.skeleton, hull.fade);
  mask.renderOrder = 1;
  root.add(mask);
  hull.renderOrder = 2;
  return true;
}
