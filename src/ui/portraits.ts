import * as THREE from 'three';
import { characterById } from '../data/characters';
import { BOSSES, ENEMIES, TRAINING_BAG } from '../data/enemies';
import { SIDEKICKS } from '../data/sidekicks';
import { weaponById } from '../data/weapons';
import type { BossId } from '../data/types';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { buildBossRig } from '../rigs/bossBuilders';
import { buildCharacterRig } from '../rigs/characterBuilders';
import { buildEnemyRig, TrainingBagRig } from '../rigs/enemyBuilders';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { poseFightStance, poseIdle } from '../rigs/poses';
import { addPresentationEnvironment, addPresentationLights, configurePresentationRenderer } from '../render/presentation';

/**
 * Select tiles and menu cards need pictures of every fighter, weapon, enemy,
 * boss and sidekick. Rather than hand-author icons, we photograph the actual
 * 3D models once per session with a small offscreen renderer: new fighters
 * get portraits for free and the art can never drift.
 */

/** Tile portraits: large enough to stay sharp on a 2x screen at 170 px. */
const TILE_SIZE = 352;
/** Card art and full-body shots. */
const CARD_SIZE = 512;
const cache = new Map<string, string>();
let renderer: THREE.WebGLRenderer | null = null;

/** Data URL of a head-and-shoulders portrait for one character. */
export function characterPortrait(characterId: string): string {
  return cached(`character:${characterId}`, () => {
    const rig = buildCharacterRig(characterById(characterId));
    rig.setShadow(null, 0);
    // t=0 keeps the idle sway centered: any other phase bakes a lean into
    // every portrait and the faces sit visibly off-center in their tiles.
    rig.setPose(poseIdle(0), 1);
    rig.root.rotation.y = -Math.PI / 2; // face the camera
    const url = photograph(rig.root, 'face', TILE_SIZE, rig.joints.head);
    rig.dispose();
    return url;
  });
}

/** Data URL of a three-quarter beauty shot for one weapon. */
export function weaponPortrait(weaponId: string): string {
  return cached(`weapon:${weaponId}`, () => {
    const model = buildWeaponModel(weaponById(weaponId));
    model.rotation.y = -Math.PI / 4; // three-quarter view reads the shape best
    return photograph(model, 'full', TILE_SIZE);
  });
}

/** The whole fighter in a ready stance, turned a little toward the camera. */
export function fighterShot(characterId: string): string {
  return cached(`fighter:${characterId}`, () => {
    const rig = buildCharacterRig(characterById(characterId));
    rig.setShadow(null, 0);
    rig.setPose(poseFightStance(0.4), 1);
    rig.root.rotation.y = -Math.PI / 2 + 0.38;
    const url = photograph(rig.root, 'full', CARD_SIZE);
    rig.dispose();
    return url;
  });
}

export function bossShot(bossId: BossId): string {
  return cached(`boss:${bossId}`, () => {
    const def = BOSSES.find((boss) => boss.id === bossId);
    if (!def) throw new Error(`Unknown boss ${bossId}`);
    const rig = buildBossRig(bossId, def);
    rig.setShadow(null, 0);
    rig.setPose(poseIdle(0), 1);
    rig.root.rotation.y = -Math.PI / 2 + 0.3;
    const url = photograph(rig.root, 'full', CARD_SIZE);
    rig.dispose();
    return url;
  });
}

/** A boss's face, framed like a fighter tile. */
export function bossPortrait(bossId: BossId): string {
  return cached(`bossface:${bossId}`, () => {
    const def = BOSSES.find((boss) => boss.id === bossId);
    if (!def) throw new Error(`Unknown boss ${bossId}`);
    const rig = buildBossRig(bossId, def);
    rig.setShadow(null, 0);
    rig.setPose(poseIdle(0), 1);
    rig.root.rotation.y = -Math.PI / 2;
    const url = photograph(rig.root, 'upper', TILE_SIZE);
    rig.dispose();
    return url;
  });
}

export function enemyShot(enemyId: string): string {
  return cached(`enemy:${enemyId}`, () => {
    const def = ENEMIES.find((enemy) => enemy.id === enemyId);
    if (!def && enemyId !== TRAINING_BAG.id) throw new Error(`Unknown enemy ${enemyId}`);
    const rig = def ? buildEnemyRig(def) : new TrainingBagRig(TRAINING_BAG);
    rig.setShadow(null, 0);
    rig.setPose(poseIdle(0), 1);
    rig.root.rotation.y = -Math.PI / 2 + 0.3;
    const url = photograph(rig.root, 'full', CARD_SIZE);
    rig.dispose();
    return url;
  });
}

export function sidekickPortrait(sidekickId: string): string {
  return cached(`sidekick:${sidekickId}`, () => {
    const def = SIDEKICKS.find((sidekick) => sidekick.id === sidekickId);
    if (!def) throw new Error(`Unknown sidekick ${sidekickId}`);
    const rig = buildApprovedRig(subjectById(def.id), 0.7);
    rig.setShadow(null, 0);
    rig.root.rotation.y = -Math.PI / 2 + 0.45;
    const url = photograph(rig.root, 'full', TILE_SIZE);
    rig.dispose();
    return url;
  });
}

/**
 * Fills an image with a picture on a later tick, one picture per tick, so a
 * screen with many cards opens at once and its art arrives a moment later.
 */
export function photoInto(image: HTMLImageElement, make: () => string): void {
  queue.push({ image, make });
  if (!draining) {
    draining = true;
    setTimeout(drain, 0);
  }
}

const queue: { image: HTMLImageElement; make: () => string }[] = [];
let draining = false;

function drain(): void {
  const next = queue.shift();
  if (!next) {
    draining = false;
    return;
  }
  if (next.image.isConnected) {
    next.image.src = next.make();
    next.image.classList.add('bf-photo-ready');
  }
  setTimeout(drain, 0);
}

function cached(key: string, make: () => string): string {
  const hit = cache.get(key);
  if (hit) return hit;
  const url = make();
  cache.set(key, url);
  return url;
}

function photograph(subject: THREE.Object3D, framing: 'face' | 'upper' | 'full', size: number, head?: THREE.Object3D): string {
  const scene = new THREE.Scene();
  addPresentationLights(scene);
  scene.add(subject);

  subject.updateMatrixWorld(true);
  subject.traverse(node => { if (node instanceof THREE.SkinnedMesh) node.computeBoundingBox(); });
  const headBox = head ? new THREE.Box3().setFromObject(head) : null;
  const frameHead = framing === 'face' && headBox && !headBox.isEmpty();
  let box = frameHead ? headBox : new THREE.Box3().setFromObject(subject);
  if (framing === 'upper' && !box.isEmpty()) {
    // The top half of a big body: heads and shoulders of bosses.
    box = box.clone();
    box.min.y = box.max.y - (box.max.y - box.min.y) * 0.55;
  }
  const boxSize = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  // 'face' fills the frame with the head, Smash-roster style; 'full' fits all.
  const focusY = frameHead ? center.y - boxSize.y * 0.1 : center.y;
  const radius = frameHead
    ? Math.max(boxSize.x * 0.55, boxSize.y * 0.65)
    : Math.max(boxSize.x, boxSize.y) * (framing === 'upper' ? 0.6 : 0.51);
  const distance = radius / Math.tan((camera.fov * Math.PI) / 360);
  camera.position.set(center.x, focusY, box.max.z + distance);
  camera.lookAt(center.x, focusY, center.z);

  const target = getRenderer(size);
  addPresentationEnvironment(scene, target);
  target.render(scene, camera);
  scene.remove(subject);
  return target.domElement.toDataURL('image/png');
}

function getRenderer(size: number): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    configurePresentationRenderer(renderer);
  }
  const current = renderer.getSize(new THREE.Vector2());
  if (current.x !== size || current.y !== size) renderer.setSize(size, size, false);
  return renderer;
}
