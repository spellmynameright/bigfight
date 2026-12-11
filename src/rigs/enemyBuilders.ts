import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/math';
import type { CharacterDef, EnemyDef } from '../data/types';
import { makeToonMaterial } from '../render/toon';
import { ARENA_PRESENTATION, applyPresentation } from '../render/presentation';
import { buildApprovedRig } from './ApprovedRig';
import { subjectById } from '../mockup/styles/catalog';
import { dressCharacter } from '../render/dress';
import { FlashGate, warningStrength, warningTint } from '../render/fx/flashGate';
import { motionReduced, fxSettings } from '../render/fx/viewSettings';
import { FighterRig, type Rig } from './FighterRig';
import type { JointName, Pose } from './poses';

export interface MobRig {
  root: THREE.Group;
  joints?: Partial<Record<JointName, THREE.Object3D>>;
  setPose(pose: Pose, blend: number): void;
  setFacing(f: 1 | -1): void;
  setShadow(groundLocalY: number | null, airborneT: number): void;
  /** `most`: the most of the colour the body takes, where the rig can hold it back (1, all of it, by default). */
  flashColor(color: number, seconds: number, most?: number): void;
  /** A warning (winding up): a light tint of `color`, never held back by the flash cap (rigs that can). */
  warnColor?(color: number, seconds: number): void;
  setGhostOpacity(a: number): void;
  update(dt: number): void;
  dispose(): void;
}

type TintMaterial = THREE.MeshToonMaterial;
type TintEntry = { material: TintMaterial; base: THREE.Color; opacity: number };
type MaterialEntry = { material: THREE.Material; opacity: number };

const SPHERE = new THREE.SphereGeometry(1, 20, 14);
const CAPSULE = new THREE.CapsuleGeometry(1, 1, 4, 12);
const CONE = new THREE.ConeGeometry(1, 1, 18);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 24);
const SHADOW_CIRCLE = new THREE.CircleGeometry(1, 24);

const DARK = 0x242633;
const BONE_WHITE = 0xfff6df;
const CLUB_WOOD = 0xb86f35;
const CAPTAIN_RED = 0xff4b4b;

export function buildEnemyRig(def: EnemyDef): MobRig {
  if (ARENA_PRESENTATION) return buildApprovedRig(subjectById(def.id), def.proportions.height);
  let rig: MobRig;
  switch (def.builder) {
    case 'skeleton':
      rig = buildSkeleton(def);
      break;
    case 'captain':
      rig = buildCaptain(def);
      break;
    case 'slime':
      rig = new SlimeRig(def);
      break;
    case 'ghost':
      rig = new GhostRig(def);
      break;
    case 'miniEagle':
      rig = new MiniEagleRig(def);
      break;
  }
  applyPresentation(rig.root, 'enemy');
  return rig;
}

// At the closest 1080p fight camera, this chord error is under one pixel.
const SURFACE_SAG = 0.006;

/** Reduce rounded surfaces by their size on screen. */
export function simplifyEndlessEnemySurfaces(root: THREE.Group, maxTierScale: number): () => void {
  root.updateMatrixWorld(true);
  const scale = new THREE.Vector3();
  const reduced: { mesh: THREE.Mesh; original: THREE.BufferGeometry; coarse: THREE.BufferGeometry }[] = [];
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh) return;
    const source = node.geometry;
    node.getWorldScale(scale);
    const reach = maxTierScale * Math.max(Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z));
    let coarse: THREE.BufferGeometry | null = null;
    if (source instanceof THREE.SphereGeometry) coarse = coarseSphere(source, reach);
    else if (source instanceof THREE.ExtrudeGeometry) coarse = coarseRoundedBox(source, reach);
    else if (node.userData.curvePoints) coarse = coarseCurve(source, reach);
    if (!coarse) return;
    node.geometry = coarse;
    reduced.push({ mesh: node, original: source, coarse });
  });
  return () => {
    for (const { mesh, original, coarse } of reduced) {
      mesh.geometry = original;
      coarse.dispose();
    }
  };
}

function coarseSphere(source: THREE.SphereGeometry, reach: number): THREE.SphereGeometry | null {
  const p = source.parameters;
  const radius = p.radius * reach;
  const angular = Math.max(8, Math.ceil(Math.PI / Math.acos(1 - Math.min(1, SURFACE_SAG / radius))));
  const width = Math.min(p.widthSegments, angular);
  const height = Math.min(p.heightSegments, Math.ceil(angular / 2));
  if (width === p.widthSegments && height === p.heightSegments) return null;
  const make = (w: number, h: number) => new THREE.SphereGeometry(p.radius, w, h, p.phiStart, p.phiLength, p.thetaStart, p.thetaLength);
  const offset = primitiveOffset(source, make(p.widthSegments, p.heightSegments));
  return offset ? make(width, height).translate(offset.x, offset.y, offset.z) : null;
}

function coarseRoundedBox(source: THREE.ExtrudeGeometry, reach: number): THREE.ExtrudeGeometry | null {
  const { shapes, options } = source.parameters;
  // The rounded boxes have one extrusion step and a three-strip bevel.
  if (!options.bevelEnabled || options.steps !== 1 || options.bevelSegments !== 3 || options.curveSegments !== 4) return null;
  const radius = Math.max(options.bevelSize ?? 0, options.bevelThickness ?? 0) * reach;
  const segments = Math.max(1, Math.ceil(Math.PI / (4 * Math.acos(1 - Math.min(1, SURFACE_SAG / radius)))));
  if (segments >= options.curveSegments) return null;
  const offset = primitiveOffset(source, new THREE.ExtrudeGeometry(shapes, options));
  return offset ? new THREE.ExtrudeGeometry(shapes, {
    ...options, bevelSegments: Math.min(segments, options.bevelSegments), curveSegments: segments,
  }).translate(offset.x, offset.y, offset.z) : null;
}

/** The generated round parts may be translated, but deformed meshes keep their source buffers. */
function primitiveOffset(source: THREE.BufferGeometry, rebuilt: THREE.BufferGeometry): THREE.Vector3 | null {
  const original = source.getAttribute('position');
  const comparison = rebuilt.getAttribute('position');
  const offset = new THREE.Vector3().fromBufferAttribute(original, 0)
    .sub(new THREE.Vector3().fromBufferAttribute(comparison, 0));
  const point = new THREE.Vector3();
  const expected = new THREE.Vector3();
  let unchanged = original.count === comparison.count;
  for (let i = 0; unchanged && i < original.count; i++) {
    point.fromBufferAttribute(original, i);
    expected.fromBufferAttribute(comparison, i).add(offset);
    unchanged = point.distanceToSquared(expected) < 1e-10;
  }
  rebuilt.dispose();
  return unchanged ? offset : null;
}

function coarseCurve(source: THREE.BufferGeometry, reach: number): THREE.BufferGeometry | null {
  const sides = 10;
  const ringSize = sides + 1;
  const points = source.getAttribute('position');
  const normals = source.getAttribute('normal');
  const steps = points.count / ringSize - 1;
  if (!Number.isInteger(steps) || steps < 2 || source.index?.count !== steps * sides * 6) return null;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const point = new THREE.Vector3();
  const positions: number[] = [];
  const lighting: number[] = [];
  const indices: number[] = [];
  const rings = [0];
  const maxError = (SURFACE_SAG / reach) ** 2;
  keepRings(0, steps);
  if (rings.length === steps + 1) return null;
  for (const [i, ring] of rings.entries()) {
    for (let j = 0; j < ringSize; j++) {
      const sourceIndex = ring * ringSize + j;
      positions.push(points.getX(sourceIndex), points.getY(sourceIndex), points.getZ(sourceIndex));
      lighting.push(normals.getX(sourceIndex), normals.getY(sourceIndex), normals.getZ(sourceIndex));
      if (i === rings.length - 1 || j === sides) continue;
      const v = i * ringSize + j;
      indices.push(v, v + 1, v + ringSize, v + 1, v + ringSize + 1, v + ringSize);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(lighting, 3));
  geometry.setIndex(indices);
  return geometry;

  function keepRings(first: number, last: number): void {
    let highest = maxError;
    let split = first;
    for (let ring = first + 1; ring < last; ring++) {
      const t = (ring - first) / (last - first);
      for (let j = 0; j < ringSize; j++) {
        a.fromBufferAttribute(points, first * ringSize + j);
        b.fromBufferAttribute(points, last * ringSize + j);
        point.fromBufferAttribute(points, ring * ringSize + j);
        const error = a.lerp(b, t).distanceToSquared(point);
        if (error <= highest) continue;
        highest = error;
        split = ring;
      }
    }
    if (split === first) {
      rings.push(last);
    } else {
      keepRings(first, split);
      keepRings(split, last);
    }
  }
}

class GarnishedRig implements MobRig {
  readonly root: THREE.Group;
  readonly joints: Record<JointName, THREE.Object3D>;

  private readonly materials: MaterialEntry[] = [];
  private readonly tintMaterials: TintEntry[] = [];
  private readonly flash = new THREE.Color(0xffffff);
  private flashTimer = 0;
  private flashDuration = 0;
  /** How much of the flash's colour the tinted parts take at its start: all of it, less for a soft warning. */
  private flashMix = 1;
  private ghostAlpha = 1;

  constructor(private readonly base: FighterRig) {
    this.root = base.root;
    this.joints = base.joints;
  }

  makeToon(color: number): THREE.MeshToonMaterial {
    const material = makeToonMaterial(color);
    this.materials.push({ material, opacity: material.opacity });
    this.tintMaterials.push({ material, base: material.color.clone(), opacity: material.opacity });
    return material;
  }

  setPose(pose: Pose, blend: number): void {
    this.base.setPose(pose, blend);
  }

  setFacing(f: 1 | -1): void {
    this.base.setFacing(f);
  }

  setShadow(groundLocalY: number | null, airborneT: number): void {
    this.base.setShadow(groundLocalY, airborneT);
  }

  flashColor(color: number, seconds: number): void {
    this.base.flashColor(color, seconds);
    this.flash.setHex(color, THREE.SRGBColorSpace);
    this.startTint(seconds, 1);
  }

  warnColor(color: number, seconds: number): void {
    this.base.warnColor(color, seconds);
    warningTint(this.flash, color);
    this.startTint(seconds, warningStrength());
  }

  private startTint(seconds: number, mix: number): void {
    this.flashTimer = Math.max(0, seconds);
    this.flashDuration = Math.max(0.0001, seconds);
    this.flashMix = mix;
    for (let i = 0; i < this.tintMaterials.length; i += 1) {
      const entry = this.tintMaterials[i]!;
      entry.material.color.copy(entry.base).lerp(this.flash, mix);
    }
  }

  setGhostOpacity(alpha: number): void {
    this.ghostAlpha = clamp(alpha, 0, 1);
    this.base.setGhostOpacity(alpha);
    for (let i = 0; i < this.materials.length; i += 1) {
      const entry = this.materials[i]!;
      entry.material.transparent = this.ghostAlpha < 0.98 || entry.opacity < 0.98;
      entry.material.opacity = entry.opacity * this.ghostAlpha;
      entry.material.depthWrite = this.ghostAlpha >= 0.95;
    }
  }

  update(dt: number): void {
    this.base.update(dt);
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      const t = 1 - this.flashTimer / this.flashDuration;
      for (let i = 0; i < this.tintMaterials.length; i += 1) {
        const entry = this.tintMaterials[i]!;
        entry.material.color.copy(entry.base).lerp(this.flash, this.flashMix * (1 - t));
      }
      return;
    }
    for (let i = 0; i < this.tintMaterials.length; i += 1) {
      const entry = this.tintMaterials[i]!;
      entry.material.color.copy(entry.base);
      entry.material.opacity = entry.opacity * this.ghostAlpha;
    }
  }

  dispose(): void {
    this.base.dispose();
    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i]!.material.dispose();
    }
  }
}

abstract class CustomMobRig implements MobRig {
  readonly root = new THREE.Group();

  protected readonly bodyRoot = new THREE.Group();
  protected readonly materials: MaterialEntry[] = [];
  protected readonly tintMaterials: TintEntry[] = [];
  protected readonly flash = new THREE.Color(0xffffff);
  protected readonly shadow: THREE.Mesh;
  protected readonly shadowMat: THREE.MeshBasicMaterial;

  private readonly baseShadowX: number;
  private readonly baseShadowY: number;
  private readonly baseShadowOpacity: number;
  private flashTimer = 0;
  private flashDuration = 0;
  /** How much of the flash's colour the tinted parts take at its start: all of it, less for a soft warning. */
  private flashMix = 1;
  private facingTarget: 1 | -1 = 1;
  private facingAngle = 0;
  private ghostAlpha = 1;
  private animTime = 0;

  protected constructor(
    shadowX: number,
    shadowY: number,
    shadowOpacity: number,
    private readonly bobAmp: number,
    private readonly bobSpeed: number,
  ) {
    this.baseShadowX = shadowX;
    this.baseShadowY = shadowY;
    this.baseShadowOpacity = shadowOpacity;
    this.root.add(this.bodyRoot);

    this.shadowMat = new THREE.MeshBasicMaterial({
      color: 0x203448,
      transparent: true,
      opacity: shadowOpacity,
      depthWrite: false,
    });
    this.materials.push({ material: this.shadowMat, opacity: shadowOpacity });
    this.shadow = new THREE.Mesh(SHADOW_CIRCLE, this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.set(shadowX, shadowY, 1);
    this.shadow.renderOrder = -1;
    this.root.add(this.shadow);
  }

  setPose(pose: Pose, blend: number): void {
    const torsoZ = pose.torso?.z ?? 0;
    const rootZ = pose.root?.z ?? 0;
    const armLZ = pose.armL?.z ?? 0;
    const armRZ = pose.armR?.z ?? 0;
    const windup = torsoZ > 0.25 || armLZ > 1.4 || armRZ < -0.45 ? 1 : 0;
    const active = torsoZ < -0.22 || rootZ < -0.12 || rootZ > 0.18 || armRZ > 1.2 ? 1 : 0;
    const amount = clamp(blend, 0, 1);
    this.bodyRoot.scale.x = lerp(this.bodyRoot.scale.x, 1 + windup * 0.16 + active * 0.08, amount);
    this.bodyRoot.scale.y = lerp(this.bodyRoot.scale.y, 1 - windup * 0.18 + active * 0.18, amount);
    this.bodyRoot.scale.z = lerp(this.bodyRoot.scale.z, 1 + windup * 0.1, amount);
  }

  setFacing(f: 1 | -1): void {
    this.facingTarget = f;
  }

  setShadow(groundLocalY: number | null, airborneT: number): void {
    if (groundLocalY === null) {
      this.shadow.visible = false;
      return;
    }
    this.shadow.visible = true;
    const air = clamp(airborneT, 0, 1);
    const s = 1 - 0.45 * air;
    this.shadow.position.y = groundLocalY + 0.08;
    this.shadow.scale.set(this.baseShadowX * s, this.baseShadowY * s, 1);
    this.shadowMat.opacity = this.baseShadowOpacity * (1 - 0.55 * air) * this.ghostAlpha;
  }

  flashColor(color: number, seconds: number): void {
    this.flash.setHex(color, THREE.SRGBColorSpace);
    this.startTint(seconds, 1);
  }

  warnColor(color: number, seconds: number): void {
    warningTint(this.flash, color);
    this.startTint(seconds, warningStrength());
  }

  private startTint(seconds: number, mix: number): void {
    this.flashTimer = Math.max(0, seconds);
    this.flashDuration = Math.max(0.0001, seconds);
    this.flashMix = mix;
    for (let i = 0; i < this.tintMaterials.length; i += 1) {
      const entry = this.tintMaterials[i]!;
      entry.material.color.copy(entry.base).lerp(this.flash, mix);
    }
  }

  setGhostOpacity(alpha: number): void {
    this.ghostAlpha = clamp(alpha, 0, 1);
    for (let i = 0; i < this.materials.length; i += 1) {
      const entry = this.materials[i]!;
      entry.material.transparent = this.ghostAlpha < 0.98 || entry.opacity < 0.98;
      entry.material.opacity = entry.material === this.shadowMat
        ? this.shadowMat.opacity
        : entry.opacity * this.ghostAlpha;
      entry.material.depthWrite = this.ghostAlpha >= 0.95 && entry.opacity >= 0.95;
    }
  }

  update(dt: number): void {
    this.animTime += dt;
    this.facingAngle = damp(this.facingAngle, this.facingTarget === 1 ? 0 : Math.PI, 28, dt);
    this.root.rotation.y = this.facingAngle;
    this.bodyRoot.position.y = Math.sin(this.animTime * this.bobSpeed) * this.bobAmp;
    this.updateCustom(dt, this.animTime);

    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      const t = 1 - this.flashTimer / this.flashDuration;
      for (let i = 0; i < this.tintMaterials.length; i += 1) {
        const entry = this.tintMaterials[i]!;
        entry.material.color.copy(entry.base).lerp(this.flash, this.flashMix * (1 - t));
      }
      return;
    }
    for (let i = 0; i < this.tintMaterials.length; i += 1) {
      const entry = this.tintMaterials[i]!;
      entry.material.color.copy(entry.base);
      entry.material.opacity = entry.opacity * this.ghostAlpha;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i]!.material.dispose();
    }
  }

  protected makeToon(color: number, opacity = 1): THREE.MeshToonMaterial {
    const material = makeToonMaterial(color);
    material.transparent = opacity < 0.98;
    material.opacity = opacity;
    material.depthWrite = opacity >= 0.95;
    this.materials.push({ material, opacity });
    this.tintMaterials.push({ material, base: material.color.clone(), opacity });
    return material;
  }

  protected updateCustom(_dt: number, _time: number): void {}
}

class SlimeRig extends CustomMobRig {
  constructor(def: EnemyDef) {
    const height = def.proportions.height;
    const width = height * def.proportions.bulk * 0.62;
    super(width * 1.25, width * 0.78, 0.25, 0.035 * height, 3.2);

    const body = this.makeToon(def.palette.core);
    const white = this.makeToon(0xffffff);
    const dark = this.makeToon(DARK);
    const shine = this.makeToon(def.palette.accent, 0.78);
    const centerY = height * 0.48;

    addBall(this.bodyRoot, body, width, height * 0.45, width * 0.86, 0, centerY, 0);
    addBall(this.bodyRoot, shine, width * 0.38, height * 0.16, width * 0.28, width * 0.44, centerY + height * 0.14, -width * 0.2);
    for (const side of [-1, 1] as const) {
      addBall(this.bodyRoot, white, width * 0.22, height * 0.18, width * 0.13, width * 0.72, centerY + height * 0.12, side * width * 0.28);
      addBall(this.bodyRoot, dark, width * 0.09, height * 0.08, width * 0.06, width * 0.87, centerY + height * 0.11, side * width * 0.28);
    }
    addBall(this.bodyRoot, dark, width * 0.34, height * 0.035, width * 0.07, width * 0.82, centerY - height * 0.12, 0);
  }
}

class GhostRig extends CustomMobRig {
  constructor(def: EnemyDef) {
    const height = def.proportions.height;
    const width = height * def.proportions.bulk * 0.34;
    super(width * 1.25, width * 0.72, 0.14, 0.08, 2.5);

    const body = this.makeToon(def.palette.core, 0.85);
    const shade = this.makeToon(def.palette.glow, 0.75);
    const dark = this.makeToon(DARK, 0.92);
    const bodyY = height * 0.7;

    addBall(this.bodyRoot, body, width * 1.12, height * 0.36, width, 0, bodyY, 0);
    const skirt = new THREE.Mesh(CONE, shade);
    skirt.scale.set(width * 1.08, height * 0.34, width * 1.02);
    skirt.position.set(0, height * 0.34, 0);
    skirt.rotation.z = Math.PI;
    this.bodyRoot.add(skirt);
    for (let i = 0; i < 5; i += 1) {
      const z = (i - 2) * width * 0.38;
      const y = height * 0.23 + (i % 2) * height * 0.025;
      addBall(this.bodyRoot, body, width * 0.22, height * 0.09, width * 0.2, 0, y, z);
    }
    addBall(this.bodyRoot, body, width * 0.24, height * 0.14, width * 0.18, width * 0.36, height * 0.58, -width * 0.95);
    addBall(this.bodyRoot, body, width * 0.24, height * 0.14, width * 0.18, width * 0.36, height * 0.58, width * 0.95);
    for (const side of [-1, 1] as const) {
      addBall(this.bodyRoot, dark, width * 0.13, height * 0.16, width * 0.06, width * 0.9, bodyY + height * 0.02, side * width * 0.28);
    }
  }
}

class MiniEagleRig extends CustomMobRig {
  private readonly wingL: THREE.Object3D;
  private readonly wingR: THREE.Object3D;

  constructor(def: EnemyDef) {
    const height = def.proportions.height;
    const width = height * def.proportions.bulk * 0.32;
    super(width * 1.2, width * 0.7, 0.18, 0.06, 4.2);

    const body = this.makeToon(def.palette.core);
    const wing = this.makeToon(def.palette.glow);
    const accent = this.makeToon(def.palette.accent);
    const orange = this.makeToon(0xff8a1e);
    const dark = this.makeToon(DARK);
    const white = this.makeToon(0xffffff);
    const bodyY = height * 0.5;

    addBall(this.bodyRoot, body, width * 0.9, height * 0.26, width * 0.75, 0, bodyY, 0);
    addBall(this.bodyRoot, accent, width * 0.66, height * 0.24, width * 0.6, width * 0.34, bodyY + height * 0.16, 0);

    const beak = new THREE.Mesh(CONE, orange);
    beak.scale.set(width * 0.18, width * 0.42, width * 0.18);
    beak.rotation.z = -Math.PI / 2;
    beak.position.set(width * 0.9, bodyY + height * 0.17, 0);
    this.bodyRoot.add(beak);

    this.wingL = addBall(this.bodyRoot, wing, width * 0.16, height * 0.13, width * 0.78, -width * 0.1, bodyY + height * 0.03, -width * 0.78);
    this.wingR = addBall(this.bodyRoot, wing, width * 0.16, height * 0.13, width * 0.78, -width * 0.1, bodyY + height * 0.03, width * 0.78);

    const tail = new THREE.Mesh(CONE, wing);
    tail.scale.set(width * 0.18, width * 0.36, width * 0.18);
    tail.rotation.z = Math.PI / 2;
    tail.position.set(-width * 0.78, bodyY, 0);
    this.bodyRoot.add(tail);

    for (const side of [-1, 1] as const) {
      addBall(this.bodyRoot, white, width * 0.14, height * 0.12, width * 0.07, width * 0.64, bodyY + height * 0.22, side * width * 0.18);
      addBall(this.bodyRoot, dark, width * 0.055, height * 0.055, width * 0.035, width * 0.75, bodyY + height * 0.22, side * width * 0.18);
    }
  }

  protected override updateCustom(_dt: number, time: number): void {
    const flap = Math.sin(time * 14) * 0.75;
    this.wingL.rotation.x = -0.45 + flap;
    this.wingR.rotation.x = 0.45 - flap;
    this.wingL.rotation.z = -0.2 + flap * 0.25;
    this.wingR.rotation.z = 0.2 - flap * 0.25;
  }
}

function buildSkeleton(def: EnemyDef): MobRig {
  const base = new FighterRig({ palette: def.palette, proportions: def.proportions });
  const rig = new GarnishedRig(base);
  const dark = rig.makeToon(DARK);
  const bone = rig.makeToon(BONE_WHITE);
  const wood = rig.makeToon(CLUB_WOOD);
  const headR = def.proportions.height * 0.17 * def.proportions.headSize * 0.62;
  const bulk = def.proportions.bulk;

  for (const side of [-1, 1] as const) {
    addBall(base.joints.head, dark, headR * 0.22, headR * 0.28, headR * 0.08, headR * 1.08, headR * 0.08, side * headR * 0.2);
  }
  for (let i = 0; i < 3; i += 1) {
    const rib = new THREE.Mesh(CAPSULE, bone);
    rib.scale.set(0.018 * bulk, 0.18 * bulk, 0.018 * bulk);
    rib.rotation.x = Math.PI / 2;
    rib.position.set(0.23 * bulk, 0.34 - i * 0.12, 0);
    base.joints.torso.add(rib);
  }
  addClub(base.weaponSocket, wood, bone, 1);
  return rig;
}

function buildCaptain(def: EnemyDef): MobRig {
  const base = new FighterRig({ palette: def.palette, proportions: def.proportions });
  const rig = new GarnishedRig(base);
  const red = rig.makeToon(CAPTAIN_RED);
  const shield = rig.makeToon(def.palette.accent);
  const shieldLip = rig.makeToon(0xffffff);
  const wood = rig.makeToon(CLUB_WOOD);
  const bone = rig.makeToon(BONE_WHITE);
  const headR = def.proportions.height * 0.17 * def.proportions.headSize * 0.62;

  const hat = new THREE.Mesh(CONE, red);
  hat.scale.set(headR * 0.58, headR * 1.05, headR * 0.58);
  hat.position.set(0, headR * 0.85, 0);
  base.joints.head.add(hat);

  const disc = new THREE.Mesh(CYLINDER, shield);
  disc.scale.set(0.34, 0.07, 0.34);
  disc.rotation.x = Math.PI / 2;
  disc.position.set(0.02, -0.22, -0.12);
  base.joints.foreArmL.add(disc);
  const boss = new THREE.Mesh(CYLINDER, shieldLip);
  boss.scale.set(0.18, 0.08, 0.18);
  boss.rotation.x = Math.PI / 2;
  boss.position.copy(disc.position);
  boss.position.z -= 0.04;
  base.joints.foreArmL.add(boss);

  addClub(base.weaponSocket, wood, bone, 1.22);
  return rig;
}

function addClub(
  socket: THREE.Object3D,
  wood: THREE.Material,
  bone: THREE.Material,
  scale: number,
): void {
  const handle = new THREE.Mesh(CAPSULE, wood);
  handle.scale.set(0.045 * scale, 0.32 * scale, 0.045 * scale);
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0.18 * scale, 0, 0);
  socket.add(handle);

  addBall(socket, bone, 0.13 * scale, 0.13 * scale, 0.13 * scale, 0.46 * scale, 0, 0);
  addBall(socket, bone, 0.085 * scale, 0.085 * scale, 0.085 * scale, 0.57 * scale, 0.08 * scale, 0.04 * scale);
}

function addBall(
  parent: THREE.Object3D,
  material: THREE.Material,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(SPHERE, material);
  mesh.scale.set(sx, sy, sz);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export type BagFace = 'calm' | 'worried' | 'flying' | 'dizzy';
const BAG_FACES: readonly BagFace[] = ['calm', 'worried', 'flying', 'dizzy'];
const BAG_BODY = new THREE.CapsuleGeometry(0.71, 0.88, 8, 30);
const BAG_FACE = new THREE.PlaneGeometry(1.14, 1.14);

/** Pads, piping and a front-facing stitched face, all rooted at the bag's feet. */
export class TrainingBagRig extends CustomMobRig implements Rig {
  readonly joints = Object.fromEntries(
    (['hips', 'torso', 'head', 'armL', 'armR', 'foreArmL', 'foreArmR', 'legL', 'legR', 'shinL', 'shinR', 'root'] as const)
      .map((name) => [name, new THREE.Object3D()]),
  ) as Rig['joints'];
  readonly weaponSocket = new THREE.Group();

  private readonly faceAtlas = bagFaces();
  private readonly faceMaterial = new THREE.MeshBasicMaterial({
    map: this.faceAtlas, transparent: true, depthWrite: false,
  });
  private readonly skin: THREE.MeshToonMaterial;
  private readonly skinColor: THREE.Color;
  private readonly hitTint = new THREE.Color(0xffcf7f);
  private readonly flashGate = new FlashGate();
  private face: BagFace = 'calm';
  private wobble = 0;
  private tint = 0;
  private roll = 0;
  private worry = 0;
  private shiver = 0;

  constructor(def: Pick<CharacterDef, 'palette'>) {
    super(0.85, 0.58, 0.42, 0, 1);
    this.root.name = 'training-bag';
    this.shadow.name = 'approved-ground-shadow';
    this.root.add(this.weaponSocket);
    this.skin = this.makeToon(def.palette.core);
    this.skinColor = this.skin.color.clone();
    const seam = this.makeToon(0xbd3740);
    const trim = this.makeToon(def.palette.glow);
    const strap = this.makeToon(def.palette.accent);

    const capsule = new THREE.Mesh(BAG_BODY, this.skin);
    capsule.position.y = 1.16;
    capsule.scale.z = 0.93;
    this.bodyRoot.add(capsule);
    const boot = new THREE.Mesh(CYLINDER, trim);
    boot.scale.set(0.52, 0.18, 0.49);
    boot.position.y = 0.12;
    this.bodyRoot.add(boot);
    for (const sign of [-1, 1]) {
      const panel = addBall(this.bodyRoot, seam, 0.14, 0.77, 0.28, sign * 0.58, 1.12, 0.1);
      panel.rotation.z = sign * 0.06;
      addBall(this.bodyRoot, strap, 0.09, 0.17, 0.055, sign * 0.46, 1.89, 0.39);
    }
    const handle = new THREE.Mesh(CAPSULE, trim);
    handle.scale.set(0.098, 0.18, 0.1);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(0, 2.29, 0);
    this.bodyRoot.add(handle);
    const face = new THREE.Mesh(BAG_FACE, this.faceMaterial);
    face.position.set(0, 1.38, 0.675);
    this.bodyRoot.add(face);
    dressCharacter(this.root);
  }

  override setPose(): void {}
  override setFacing(): void {}
  override setGhostOpacity(): void {}

  react(face: BagFace, velocityX: number, pressure = 0): void {
    if (face !== this.face) {
      this.face = face;
      this.faceAtlas.offset.x = BAG_FACES.indexOf(face) / BAG_FACES.length;
    }
    this.worry = face === 'worried' ? pressure : 0;
    this.roll = face === 'flying' || face === 'dizzy' ? clamp(-velocityX * .012, -.52, .52) : 0;
  }

  override flashColor(): void {
    this.tint = this.flashGate.admit();
    this.wobble = 1;
  }

  override update(dt: number): void {
    super.update(dt);
    const reduced = motionReduced(fxSettings());
    this.wobble = Math.max(0, this.wobble - dt * 4);
    this.tint = Math.max(0, this.tint - dt * 13);
    this.skin.color.copy(this.skinColor).lerp(this.hitTint, this.tint * 0.42);
    this.shiver += dt * (24 + 48 * this.worry);
    const worryRock = this.worry * Math.sin(this.shiver) * .11;
    const rock = reduced ? 0 : Math.sin(this.wobble * 15) * this.wobble * .22 + worryRock;
    this.bodyRoot.rotation.z = damp(this.bodyRoot.rotation.z, reduced ? 0 : this.roll + rock, 15, dt);
    this.bodyRoot.scale.set(1 + Math.abs(rock) * .42, 1 - Math.abs(rock) * .55 - this.worry * .045, 1);
  }

  override dispose(): void {
    super.dispose();
    this.faceMaterial.dispose();
    this.faceAtlas.dispose();
    this.root.traverse((object) => {
      if (!(object instanceof THREE.SkinnedMesh) || !object.userData.outlineHull) return;
      object.geometry.dispose();
      if (object.material instanceof THREE.Material) object.material.dispose();
      object.skeleton.dispose();
    });
  }
}

function bagFaces(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const paint = canvas.getContext('2d')!;
  paint.lineCap = 'round';
  paint.lineJoin = 'round';

  function ellipse(x: number, y: number, w: number, h: number, color: string): void {
    paint.fillStyle = color;
    paint.beginPath();
    paint.ellipse(x, y, w, h, 0, 0, 2 * Math.PI);
    paint.fill();
  }

  BAG_FACES.forEach((face, index) => {
    paint.save();
    paint.translate(index * 256, 0);
    const ink = '#382039';
    const open = face === 'flying';
    const worried = face === 'worried';
    for (const side of [-1, 1]) {
      const eye = 128 + side * 47;
      ellipse(128 + side * 79, 141, 19, 10, '#ffac83');
      if (face === 'dizzy') {
        paint.strokeStyle = ink;
        paint.lineWidth = 9;
        paint.beginPath();
        for (let turn = 0; turn <= 28; turn++) {
          const angle = (turn / 28) * Math.PI * 3.5;
          const radius = 2 + turn * 0.68;
          const x = eye + Math.cos(angle) * radius;
          const y = 102 + Math.sin(angle) * radius;
          if (turn === 0) paint.moveTo(x, y);
          else paint.lineTo(x, y);
        }
        paint.stroke();
      } else {
        ellipse(eye, 101, open ? 35 : 26, open ? 47 : 35, '#fff7df');
        ellipse(eye + (open ? 8 : 3), 106, open ? 13 : 15, open ? 21 : 23, ink);
        ellipse(eye + (open ? 3 : -2), 97, 5, 7, '#ffffff');
        paint.strokeStyle = ink;
        paint.lineWidth = 7;
        paint.beginPath();
        paint.moveTo(eye - 21, 54 - (worried ? side * 6 : 0));
        paint.quadraticCurveTo(eye, open ? 32 : 45, eye + 21, 54 + (worried ? side * 6 : 0));
        paint.stroke();
      }
    }

    paint.strokeStyle = ink;
    paint.lineWidth = 9;
    if (worried) {
      paint.fillStyle = '#a8ecf4';
      paint.beginPath();
      paint.moveTo(216, 65);
      paint.bezierCurveTo(204, 83, 199, 94, 216, 97);
      paint.bezierCurveTo(231, 96, 229, 83, 216, 65);
      paint.fill();
    }
    if (face === 'dizzy') {
      for (const [x, y] of [[59, 44], [128, 37], [198, 48]] as const) {
        paint.fillStyle = '#ffdf67';
        paint.strokeStyle = '#a64d3a';
        paint.lineWidth = 3;
        paint.beginPath();
        paint.moveTo(x, y - 13);
        paint.quadraticCurveTo(x + 3, y - 2, x + 13, y);
        paint.quadraticCurveTo(x + 2, y + 2, x, y + 13);
        paint.quadraticCurveTo(x - 2, y + 2, x - 13, y);
        paint.quadraticCurveTo(x - 3, y - 2, x, y - 13);
        paint.fill();
        paint.stroke();
      }
    }
    if (open || face === 'dizzy') {
      ellipse(128, 169, open ? 27 : 16, open ? 31 : 12, ink);
      if (open) ellipse(128, 185, 14, 8, '#ff937d');
    } else {
      paint.beginPath();
      paint.moveTo(100, worried ? 169 : 153);
      paint.quadraticCurveTo(128, worried ? 139 : 194, 156, worried ? 169 : 153);
      paint.stroke();
    }
    paint.restore();
  });

  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.repeat.x = 1 / BAG_FACES.length;
  return atlas;
}
