/**
 * A boss winding up keeps its body: its own colours stay (the wind-up tint is
 * only a light wash), and the warning is carried around it instead, by a rim
 * in the danger colour just outside its ink line, with a thin dark line outside
 * that (so the boss's edge is ink on any sky), swelling on the part of it
 * nearest where the hit will land, with the marks on the stage. The rim is one
 * skinned mesh on the boss's own ink hull (the same geometry and bones, pushed
 * further out along the normals, drawn from the back so the body and the ink
 * cover all but its outer band) and costs one draw while a warning is up.
 * View only: it reads the marks the boss draws and changes nothing in the fight.
 */
import * as THREE from 'three';
import { OUTLINE_BOLDEST, OUTLINE_WORLD, outlinePixels } from './outline';
import { SHOWN_GLSL, SHOWN_UNIFORMS } from './shownColor';
import { DANGER, type WarningShape } from './warningMarks';

/** The rim's width past the ink, in pixels of a 1080-line view. */
export const RIM_PX = 4;
/** How much wider it swells on the striking part, at the top of its pulse (pixels of a 1080-line view). */
export const STRIKE_PX = 6;
/** How far round the striking part the swell reaches (world units). */
export const STRIKE_REACH = 1.3;
/** Pulses a second on the striking part. */
export const PULSE_HZ = 3;
/**
 * How far back along the line of sight an enemy's rim is drawn (world units): deeper than its body is thick, so
 * only the body's outer edge wears it and none of it shows across the body itself (a fist held in front of the
 * chest included); shallower than the floor reaches back. A boss's rim stays at its body (0), in front of the
 * glow an angry boss wears round it.
 */
export const RIM_BEHIND = 1.2;
/** A dark line just outside the rim (pixels of a 1080-line view), so the boss's edge is ink on any sky. */
export const RIM_INK_PX = 2.5;

const VERTEX = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  uniform float inkPx;
  uniform float rimPx;
  uniform float strikePx;
  uniform float outerPx;
  uniform float reach;
  uniform float behind;
  uniform vec3 strike;
  uniform vec2 resolution;
  void main() {
    vec3 objectNormal = normal;
    vec3 transformed = position;
    float live = 1.0;
    #include <skinbase_vertex>
    #ifdef USE_SKINNING
      mat4 skinMatrix = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;
      mat3 linear = mat3( bindMatrixInverse * skinMatrix * bindMatrix );
      live = abs( determinant( linear ) );
      if ( live > 1e-12 ) objectNormal = transpose( inverse( linear ) ) * objectNormal;
    #endif
    #include <skinning_vertex>
    vec4 world = modelMatrix * vec4( transformed, 1.0 );
    vec4 clip = projectionMatrix * viewMatrix * world;
    vec3 viewNormal = normalize( normalMatrix * objectNormal );
    vec2 screenDir = ( projectionMatrix * vec4( viewNormal, 0.0 ) ).xy * resolution;
    float len = length( screenDir );
    // Out past the ink as the outline draws it, then the rim, swelling near the striking part.
    float pixelsPerUnit = projectionMatrix[ 1 ][ 1 ] * resolution.y * 0.5 / max( clip.w, 1e-4 );
    float ink = clamp( ${OUTLINE_WORLD} * pixelsPerUnit, inkPx, inkPx * ${OUTLINE_BOLDEST} );
    float near = 1.0 - smoothstep( 0.0, reach, distance( world.xyz, strike ) );
    float px = ink + rimPx + strikePx * near + outerPx;
    // Pushed back along the line of sight, staying where it is on screen: any part of the body, a fist held
    // in front of the chest included, is nearer and covers it, so only the body's outer edge wears it.
    vec4 seen = viewMatrix * world;
    seen.xyz *= ( seen.z - behind ) / min( seen.z, -1e-4 );
    vec4 back = projectionMatrix * seen;
    clip = vec4( clip.xy / clip.w * back.w, back.z, back.w );
    if ( len > 1e-6 ) clip.xy += screenDir / len * ( 2.0 * px / resolution ) * clip.w;
    if ( live <= 1e-12 ) clip = vec4( 2.0, 2.0, 2.0, 1.0 );
    gl_Position = clip;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  ${SHOWN_GLSL}
  void main() {
    gl_FragColor = vec4( shown( uColor ), 1.0 );
  }
`;

const bufferSize = new THREE.Vector2();
const boneAt = new THREE.Vector3();

/** The ink hull of a boss's picture (`outline.ts` adds one to every character), or null. */
function findHull(root: THREE.Object3D): THREE.SkinnedMesh | null {
  let hull: THREE.SkinnedMesh | null = null;
  root.traverse((o) => {
    if (!hull && o.userData.outlineHull && (o as THREE.SkinnedMesh).isSkinnedMesh) hull = o as THREE.SkinnedMesh;
  });
  return hull;
}

class RimMesh extends THREE.SkinnedMesh {
  constructor(hull: THREE.SkinnedMesh, material: THREE.ShaderMaterial, name: string) {
    super(hull.geometry, material);
    this.name = name;
    this.frustumCulled = false;
    this.castShadow = false;
    this.receiveShadow = false;
    this.userData.noOutline = true;
    this.bind(hull.skeleton, hull.bindMatrix);
  }

  override onBeforeRender(renderer: THREE.WebGLRenderer): void {
    const target = renderer.getRenderTarget();
    if (target) bufferSize.set(target.width, target.height);
    else renderer.getDrawingBufferSize(bufferSize);
    const u = (this.material as THREE.ShaderMaterial).uniforms;
    (u.resolution!.value as THREE.Vector2).copy(bufferSize);
    const scale = bufferSize.y / 1080;
    u.inkPx!.value = outlinePixels(bufferSize.y);
    u.rimPx!.value = RIM_PX * scale;
    u.strikePx!.value = STRIKE_PX * scale * (u.pulse!.value as number);
    u.outerPx!.value = (this.userData.outerPx as number) * scale;
  }

  override raycast(): void {
    // Never picked.
  }
}

/** One hull's material: `color`, pushed out `offset` far behind its neighbours where they overlap. */
function rimMaterial(color: number, offset: number, shared: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'DangerRim',
    side: THREE.BackSide,
    uniforms: {
      inkPx: { value: 2 },
      rimPx: { value: RIM_PX },
      strikePx: { value: STRIKE_PX },
      outerPx: { value: 0 },
      reach: { value: STRIKE_REACH },
      resolution: { value: new THREE.Vector2(1920, 1080) },
      uColor: { value: new THREE.Color().setHex(color, THREE.SRGBColorSpace) },
      ...shared,
      ...SHOWN_UNIFORMS,
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    toneMapped: false,
    // Behind the ink and the body (and the outer ink behind the rim), so where they overlap the nearer always wins.
    polygonOffset: true,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: offset * 4,
  });
}

export class DangerRim {
  /** The pulse and the striking part, shared by the rim and its outer ink. */
  private readonly shared = { pulse: { value: 1 }, strike: { value: new THREE.Vector3(0, -1e4, 0) }, behind: { value: 0 } };
  private readonly material = rimMaterial(DANGER.fill, 2, this.shared);
  private readonly inkMaterial = rimMaterial(DANGER.ink, 4, this.shared);
  private mesh: RimMesh | null = null;
  private ink: RimMesh | null = null;
  private root: THREE.Object3D | null = null;
  private time = 0;

  /** `behind`: how far back along the line of sight the rim is drawn (`RIM_BEHIND` for an enemy, 0 for a boss). */
  constructor(behind = 0) {
    this.shared.behind.value = behind;
  }

  /**
   * Shows the rim on `root` (the boss's picture) while it draws danger marks (`shapes`, the first
   * `count` of them), swelling on its part nearest the nearest mark; hides it otherwise.
   * `moving` false (reduced motion): the swell holds still at its middle.
   */
  update(root: THREE.Object3D | null, shapes: readonly WarningShape[], count: number, moving: boolean, dt: number): void {
    let mark: WarningShape | null = null;
    if (root?.visible) {
      for (let i = 0; i < count; i += 1) {
        const s = shapes[i]!;
        if (s.kind !== 'safe') {
          mark = s;
          break;
        }
      }
    }
    this.updateAt(mark ? root : null, mark?.x ?? 0, mark?.y ?? 0, moving, dt);
  }

  /**
   * Shows the rim on `root` swelling on its part nearest (x, y), the point it will strike (an enemy
   * winding up has no marks: its front); `root` null hides it.
   */
  updateAt(root: THREE.Object3D | null, x: number, y: number, moving: boolean, dt: number): void {
    if (!root?.visible) {
      if (this.mesh) this.mesh.visible = false;
      if (this.ink) this.ink.visible = false;
      this.time = 0;
      return;
    }
    if (root !== this.root) this.attach(root);
    const mesh = this.mesh;
    if (!mesh) return;
    mesh.visible = true;
    if (this.ink) this.ink.visible = true;
    this.time += Math.max(0, dt);
    const u = this.material.uniforms;
    u.pulse!.value = moving ? 0.5 + 0.5 * Math.sin(this.time * Math.PI * 2 * PULSE_HZ) : 0.5;
    // The part that will strike: the bone nearest the nearest danger mark.
    const strike = u.strike!.value as THREE.Vector3;
    let best = Number.POSITIVE_INFINITY;
    const bones = mesh.skeleton.bones;
    for (let i = 0; i < bones.length; i += 1) {
      bones[i]!.getWorldPosition(boneAt);
      const d = Math.hypot(boneAt.x - x, boneAt.y - y);
      if (d < best) {
        best = d;
        strike.copy(boneAt);
      }
    }
  }

  /** True while the rim is drawn (for tests and checks). */
  get shown(): boolean {
    return !!this.mesh?.visible;
  }

  /** Where the swell is centred (for tests and checks). */
  get strikeAt(): THREE.Vector3 {
    return this.material.uniforms.strike!.value as THREE.Vector3;
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.ink?.removeFromParent();
    this.mesh = null;
    this.ink = null;
    this.root = null;
    this.material.dispose();
    this.inkMaterial.dispose();
  }

  private attach(root: THREE.Object3D): void {
    this.mesh?.removeFromParent();
    this.ink?.removeFromParent();
    this.mesh = null;
    this.ink = null;
    this.root = root;
    const hull = findHull(root);
    if (!hull?.parent) return;
    this.mesh = new RimMesh(hull, this.material, 'danger-rim');
    this.mesh.userData.outerPx = 0;
    this.ink = new RimMesh(hull, this.inkMaterial, 'danger-rim-ink');
    this.ink.userData.outerPx = RIM_INK_PX;
    hull.parent.add(this.ink, this.mesh);
  }
}
