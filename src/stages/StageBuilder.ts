import * as THREE from 'three';
import { DEBUG } from '../config';
import type { StageDef } from '../data/types';
import { buildColliders, type StageColliders } from '../physics/collision';
import { ARENA_PRESENTATION, applyPresentation } from '../render/presentation';
import { makeToonMaterial } from '../render/toon';
import { buildClassicStage } from './classicStage';
import { Motes } from './motes';
import { buildPlatformArt, type BucketName } from './platformArt';
import { buildScenery } from './Scenery';
import { faceTexture, topTexture } from './surfaces';
import { THEME_KITS } from './themes';
import { LAUNCHPAD } from '../data/stages';
import { buildLaunchField, launchKit, paintLaunchSky, type LaunchFieldView } from './launchField';

/** Stage visuals drawn over the exact collision definitions. */
export interface BuiltStage {
  group: THREE.Group;
  colliders: StageColliders;
  def: StageDef;
  launchField?: LaunchFieldView;
  /** Settles once the painted backdrop is on screen, or its painted stand-in is kept. */
  ready: Promise<void>;
  /** Advances ambient motion. View only: call once per displayed frame, never during a resimulation. */
  update(dt: number, settings?: { reducedMotion?: boolean }): void;
  dispose(): void;
}

const systemReducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

export function buildStage(def: StageDef, scene: THREE.Scene): BuiltStage {
  return ARENA_PRESENTATION || def.id === LAUNCHPAD.id ? buildArenaStage(def, scene) : buildClassicStage(def, scene);
}

/**
 * Platforms with per-theme art, merged into one mesh per material, an ambient
 * mote layer and the painted backdrop. Every mesh is marked `stagePart` so the
 * outline pass leaves it alone.
 */
function buildArenaStage(def: StageDef, scene: THREE.Scene): BuiltStage {
  const launch = def.id === LAUNCHPAD.id;
  const kit = launch ? launchKit : THEME_KITS[def.theme];
  const group = new THREE.Group();
  group.name = 'stage';
  const colliders = buildColliders(def);
  const art = buildPlatformArt(def, kit);
  const topMap = topTexture(kit.topPattern);
  const faceMap = faceTexture(kit.facePattern);
  const textures = [topMap, faceMap];

  const toon = (map: THREE.Texture | null): THREE.MeshToonMaterial => {
    const material = makeToonMaterial(0xffffff);
    material.vertexColors = true;
    material.map = map;
    return material;
  };
  const lip = toon(null);
  // The rim stays the lightest value even on the shaded side of the light.
  lip.emissive.setHex(kit.lip);
  lip.emissiveIntensity = 0.22;
  const materials: Record<BucketName, THREE.Material> = {
    top: toon(topMap),
    face: toon(faceMap),
    lip,
    under: toon(faceMap),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
  };
  const geometries: THREE.BufferGeometry[] = [];
  for (const name of ['under', 'face', 'top', 'lip', 'glow'] as const) {
    if (art[name].triangleCount === 0) continue;
    const geometry = art[name].toGeometry();
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, materials[name]);
    mesh.name = `stage-${name}`;
    mesh.userData.stagePart = true;
    mesh.receiveShadow = name === 'top' || name === 'lip';
    group.add(mesh);
  }
  applyPresentation(group, 'stage');

  const motes = new Motes(kit.motes, def.blast);
  group.add(motes.points);
  const scenery = buildScenery(def.theme, kit, group, launch ? paintLaunchSky : undefined, launch ? 'launch' : def.theme);
  const launchField = launch ? buildLaunchField(group) : undefined;
  const overlay = DEBUG ? colliderOverlay(colliders) : null;
  if (overlay) group.add(overlay);

  scene.add(group);
  return {
    group,
    colliders,
    def,
    launchField,
    ready: launchField ? Promise.all([scenery.ready, launchField.ready]).then(() => {}) : scenery.ready,
    update(dt: number, settings?: { reducedMotion?: boolean }): void {
      const reduced = Boolean(settings?.reducedMotion) || Boolean(systemReducedMotion?.matches);
      motes.update(dt, reduced);
      scenery.update(dt);
    },
    dispose(): void {
      scenery.dispose();
      launchField?.dispose();
      motes.dispose();
      scene.remove(group);
      for (const material of Object.values(materials)) material.dispose();
      for (const texture of textures) texture.dispose();
      for (const geometry of geometries) geometry.dispose();
      if (overlay) {
        overlay.geometry.dispose();
        (overlay.material as THREE.Material).dispose();
      }
    },
  };
}

/** `?debug`: every collider outlined over the art, so the two can be compared. */
function colliderOverlay(colliders: StageColliders): THREE.LineSegments {
  const points: number[] = [];
  const rect = (x0: number, x1: number, y0: number, y1: number): void => {
    const z = 1.7;
    points.push(x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z);
  };
  for (const solid of colliders.solids) rect(solid.minX, solid.maxX, solid.minY, solid.maxY);
  for (const oneWay of colliders.oneWays) rect(oneWay.minX, oneWay.maxX, oneWay.y - 0.04, oneWay.y);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const overlay = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xff3d7f, depthTest: false, toneMapped: false }));
  overlay.name = 'stage-collider-overlay';
  overlay.renderOrder = 999;
  overlay.userData.stagePart = true;
  return overlay;
}
