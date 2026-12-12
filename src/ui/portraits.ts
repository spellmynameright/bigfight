import * as THREE from 'three';
import { characterById } from '../data/characters';
import { BOSSES, ENEMIES, TRAINING_BAG } from '../data/enemies';
import { paletteFor } from '../data/skins';
import { SIDEKICKS } from '../data/sidekicks';
import { weaponById } from '../data/weapons';
import type { BossId } from '../data/types';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { buildBossRig } from '../rigs/bossBuilders';
import { buildCharacterRig } from '../rigs/characterBuilders';
import { buildEnemyRig, TrainingBagRig } from '../rigs/enemyBuilders';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import type { HubSceneId } from './hubScenes';
import { poseAttack, poseFightStance, poseHit, poseIdle, type Pose } from '../rigs/poses';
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
/** The fight's opening splash and winner cards: big panels, sharp on a 2x screen. */
export const SHOW_SIZE = 768;
const cache = new Map<string, string>();
let renderer: THREE.WebGLRenderer | null = null;

/**
 * Data URL of a head-and-shoulders portrait for one character, wearing the
 * look (skin) given: no look, or one that does not fit this fighter, is the
 * fighter's own colours.
 */
export function characterPortrait(characterId: string, skinId?: string, turn = 0): string {
  return cached(`character:${characterId}:${skinId ?? ''}:${turn}`, () => {
    const rig = buildCharacterRig(dressed(characterId, skinId));
    rig.setShadow(null, 0);
    // t=0 keeps the idle sway centered: any other phase bakes a lean into
    // every portrait and the faces sit visibly off-center in their tiles.
    rig.setPose(poseIdle(0), 1);
    rig.root.rotation.y = -Math.PI / 2 + turn; // face the camera unless turned toward a rival
    const url = photograph(rig.root, 'face', TILE_SIZE, rig.joints.head);
    rig.dispose();
    return url;
  });
}

/** Data URL of a three-quarter beauty shot for one weapon. */
export function weaponPortrait(weaponId: string): string {
  return cached(`weapon:${weaponId}`, () => {
    const weapon = weaponById(weaponId);
    // A launcher stood up straight is a pipe with a wheel: its tile is the
    // market's picture, tipped muzzle up and out, filling the frame.
    if (PRIZE_TURNS[weapon.model] !== undefined) return prizeShot(weaponId);
    const model = buildWeaponModel(weapon);
    model.rotation.y = -Math.PI / 4; // three-quarter view reads the shape best
    return photograph(model, 'full', TILE_SIZE);
  });
}

/**
 * A market prize: the weapon large and tipped corner to corner, turned three
 * quarters so its sides show, lit like the fight and ringed in a dark
 * outline so its shape reads even on a small phone tile.
 */
export function prizeShot(weaponId: string): string {
  return cached(`prize:${weaponId}`, () => {
    const weapon = weaponById(weaponId);
    return photographOutlined(tippedPrize(weapon, buildWeaponModel(weapon)), TILE_SIZE);
  });
}

/** The prize's turn about its own length, its tip across the frame and its lean toward the camera. */
const PRIZE_TURN = -0.75;
/**
 * Launchers carry their barrel across the grip and the muzzle beside it:
 * turned further, the muzzle opens at the barrel's far end and reads as one.
 */
const PRIZE_TURNS: Partial<Record<string, number>> = { rocketLauncher: -0.8, magmaCannon: -0.8 };
const PRIZE_TIP = (Math.PI * 3) / 4;
const PRIZE_LEAN = 0.28;

/** A weapon tipped corner to corner with its business end up and right. */
export function tippedPrize(weapon: ReturnType<typeof weaponById>, model: THREE.Group): THREE.Object3D {
  model.position.set(0, 0, 0);
  // Weapons are built along -y from the grip. Turn about that length to
  // show a side, then tip it so the business end points up and right.
  model.rotation.y = PRIZE_TURNS[weapon.model] ?? PRIZE_TURN;
  const tipped = new THREE.Group();
  tipped.add(model);
  tipped.rotation.z = PRIZE_TIP;
  const holder = new THREE.Group();
  holder.add(tipped);
  holder.rotation.x = PRIZE_LEAN;
  return holder;
}

/** The whole fighter in a ready stance, turned a little toward the camera, wearing the look given, `size` pixels square. */
export function fighterShot(characterId: string, skinId?: string, size = CARD_SIZE): string {
  return cached(`fighter:${characterId}:${skinId ?? ''}:${size}`, () => {
    const rig = buildCharacterRig(dressed(characterId, skinId));
    rig.setShadow(null, 0);
    rig.setPose(poseFightStance(0.4), 1);
    rig.root.rotation.y = -Math.PI / 2 + 0.38;
    const url = photograph(rig.root, 'full', size);
    rig.dispose();
    return url;
  });
}

/** Look cards are tall, like a fighter, so the fighter fills its card. */
const LOOK_WIDTH = 240;
const LOOK_HEIGHT = 360;

/**
 * A full-body picture of a fighter wearing one look, built the way a fight
 * builds a fighter in a look, so the picture on a look card is the fighter
 * the player will see. Drawn on the one picture renderer the menus share.
 */
export function lookShot(characterId: string, skinId: string): string {
  return cached(`look:${characterId}:${skinId}`, () => {
    const rig = buildCharacterRig(dressed(characterId, skinId));
    rig.setShadow(null, 0);
    rig.setPose(poseFightStance(0.4), 1);
    rig.root.rotation.y = -Math.PI / 2 + 0.38;
    const scene = new THREE.Scene();
    addPresentationLights(scene);
    scene.add(rig.root);
    rig.root.updateMatrixWorld(true);
    rig.root.traverse((node) => { if (node instanceof THREE.SkinnedMesh) node.computeBoundingBox(); });
    const box = new THREE.Box3().setFromObject(rig.root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const camera = new THREE.PerspectiveCamera(30, LOOK_WIDTH / LOOK_HEIGHT, 0.1, 200);
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const distance = Math.max(size.y * 0.53, (size.x * 0.53) / camera.aspect) / tanHalf;
    camera.position.set(center.x, center.y, box.max.z + distance);
    camera.lookAt(center);
    const target = getRenderer(LOOK_WIDTH, LOOK_HEIGHT);
    addPresentationEnvironment(scene, target);
    target.render(scene, camera);
    const url = target.domElement.toDataURL('image/png');
    scene.remove(rig.root);
    rig.dispose();
    return url;
  });
}

export function bossShot(bossId: BossId, size = CARD_SIZE): string {
  return cached(`boss:${bossId}:${size}`, () => {
    const def = BOSSES.find((boss) => boss.id === bossId);
    if (!def) throw new Error(`Unknown boss ${bossId}`);
    const rig = buildBossRig(bossId, def);
    rig.setShadow(null, 0);
    rig.setPose(poseIdle(0), 1);
    rig.root.rotation.y = -Math.PI / 2 + 0.3;
    const url = photograph(rig.root, 'full', size);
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
    const url = rig.portraitHead
      ? photograph(rig.root, 'face', TILE_SIZE, rig.portraitHead)
      : photograph(rig.root, 'upper', TILE_SIZE);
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


/** Turned toward screen right or left, three quarters to the camera. */
const FACE_RIGHT = -0.55;
const FACE_LEFT = -Math.PI + 0.55;

/**
 * A hub card's picture: the fight the card starts, posed with the live
 * models. Online squares four fighters up, Endless sends a crowd at one
 * fighter, Boss Rush stands a boss over a small fighter, Big Launch sends
 * the bag flying off a swing, Rumble Road puts two rivals face to face and
 * Wild Fights hands a fighter a giant hammer.
 */
export function hubScene(id: HubSceneId): string {
  return cached(`scene:${id}`, () => {
    const set = new SceneSet();
    const stance = poseFightStance(0.4);
    switch (id) {
      case 'campaign':
        // The last boss towers at the back; a small fighter walks up to it.
        set.boss('lavaGolem', 0.35, -1.6, -Math.PI / 2 + 0.6, 2.0);
        set.fighter('volt', -0.45, 3.4, -1.0, stance);
        break;
      case 'online':
        // Two pairs squared up, the back pair between the front pair's shoulders,
        // close enough that four fighters fill the hub's wide Online card.
        set.fighter('ace', -0.4, -1.6, FACE_RIGHT, poseFightStance(0.9));
        set.fighter('blaze', 0.4, -1.6, FACE_LEFT, poseFightStance(0.9));
        set.fighter('volt', -1.05, 0.6, FACE_RIGHT, stance);
        set.fighter('grim', 1.05, 0.6, FACE_LEFT, stance);
        break;
      case 'endless':
        set.fighter('volt', 2.3, 0.6, FACE_LEFT, stance);
        set.enemy('skeleton', 0.35, 0.3, FACE_RIGHT);
        set.enemy('slime', -0.8, 1.0, FACE_RIGHT);
        set.enemy('ghost', -1.0, -0.9, FACE_RIGHT, 0.5);
        set.enemy('skeleton', -2.2, -0.3, FACE_RIGHT);
        set.enemy('slimeSmall', -2.9, 1.0, FACE_RIGHT);
        set.enemy('miniEagle', -2.1, -1.6, FACE_RIGHT, 2.4);
        break;
      case 'bossRush':
        set.boss('skeletonKing', -0.7, -0.6, -Math.PI / 2 + 0.45);
        set.fighter('kaze', 1.6, 1.0, FACE_LEFT, stance);
        break;
      case 'launch': {
        set.fighter('volt', -1.5, 0.4, FACE_RIGHT, poseAttack('uppercut', 0.5));
        const bag = set.bag(1.2, 1.9, 0);
        bag.rotation.z = -0.75;
        set.streaks(new THREE.Vector3(-0.4, 0.9, -0.2), new THREE.Vector3(0.6, 1.6, 0));
        break;
      }
      case 'road':
        set.fighter('kaze', -0.95, 0.3, FACE_RIGHT, stance);
        set.fighter('grim', 0.95, 0.3, FACE_LEFT, poseFightStance(0.9));
        break;
      case 'wild': {
        const swing = set.fighter('blaze', -0.9, 0.3, FACE_RIGHT, poseAttack('slam', 0));
        set.hold(swing.weaponSocket, 'thunderHammer', 2.6);
        set.fighter('kaze', 1.5, 0.2, FACE_LEFT, poseHit());
        break;
      }
    }
    const [width, height] = id === 'online' ? [640, 520] : id === 'campaign' ? [420, 640] : [640, 480];
    const url = photographScene(set.group, width, height);
    set.dispose();
    return url;
  });
}

/** The models of one hub scene, posed where they stand, and everything to clear away after. */
class SceneSet {
  readonly group = new THREE.Group();
  private readonly rigs: { dispose(): void }[] = [];

  fighter(id: string, x: number, z: number, facing: number, pose: Pose) {
    const rig = buildCharacterRig(characterById(id));
    this.place(rig, x, 0, z, facing, pose);
    return rig;
  }

  enemy(id: string, x: number, z: number, facing: number, y = 0): void {
    const def = ENEMIES.find((enemy) => enemy.id === id);
    if (!def) throw new Error(`Unknown enemy ${id}`);
    this.place(buildEnemyRig(def), x, y, z, facing, poseIdle(0));
  }

  boss(id: BossId, x: number, z: number, facing: number, y = 0): void {
    const def = BOSSES.find((boss) => boss.id === id);
    if (!def) throw new Error(`Unknown boss ${id}`);
    this.place(buildBossRig(id, def), x, y, z, facing, poseIdle(0));
  }

  bag(x: number, y: number, z: number): THREE.Group {
    const rig = new TrainingBagRig(TRAINING_BAG);
    this.place(rig, x, y, z, -Math.PI / 2 + 0.3, poseIdle(0));
    return rig.root;
  }

  /** A weapon in a fighter's hand, at `scale` times its size. */
  hold(socket: THREE.Object3D, weaponId: string, scale: number): void {
    const model = buildWeaponModel(weaponById(weaponId));
    model.scale.setScalar(scale);
    socket.add(model);
    this.rigs.push({
      dispose: () => model.traverse((node) => {
        if (node instanceof THREE.Mesh) node.geometry.dispose();
        if (node instanceof THREE.Mesh || node instanceof THREE.Sprite) {
          for (const material of [node.material].flat()) material.dispose();
        }
      }),
    });
  }

  /** Three white streaks trailing a thing in flight, from `from` toward `to`. */
  streaks(from: THREE.Vector3, to: THREE.Vector3): void {
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, toneMapped: false });
    const along = to.clone().sub(from);
    const length = along.length();
    const angle = Math.atan2(along.y, along.x);
    for (const [offset, scale] of [[-0.32, 0.7], [0, 1], [0.32, 0.8]] as const) {
      const streak = new THREE.Mesh(new THREE.BoxGeometry(length * scale, 0.07, 0.07), material);
      const middle = from.clone().add(to).multiplyScalar(0.5);
      streak.position.set(middle.x - Math.sin(angle) * offset, middle.y + Math.cos(angle) * offset, middle.z);
      streak.rotation.z = angle;
      this.group.add(streak);
      this.rigs.push({ dispose: () => streak.geometry.dispose() });
    }
    this.rigs.push(material);
  }

  private place(rig: { root: THREE.Group; setShadow(y: number | null, t: number): void; setPose(pose: Pose, blend: number): void; dispose(): void }, x: number, y: number, z: number, facing: number, pose: Pose): void {
    rig.setShadow(null, 0);
    rig.setPose(pose, 1);
    rig.root.rotation.y = facing;
    rig.root.position.set(x, y, z);
    this.group.add(rig.root);
    this.rigs.push(rig);
  }

  dispose(): void {
    for (const rig of this.rigs) rig.dispose();
  }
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

/**
 * Fills an image with its picture before the frame that shows it: a picture
 * taken before comes from the cache, a new one is taken now. For pictures a
 * screen must open with, like the hub's cards.
 */
export function photoNow(image: HTMLImageElement, make: () => string): void {
  image.decoding = 'sync';
  image.src = make();
  image.classList.add('bf-photo-ready');
}

/**
 * Takes a picture on a later tick and decodes it, so when a screen asks for
 * it (with `photoNow`) it is drawn in that screen's first frame.
 */
export function warmPhoto(make: () => string): void {
  queue.push({ image: null, make });
  if (!draining) {
    draining = true;
    setTimeout(drain, 0);
  }
}

const queue: { image: HTMLImageElement | null; make: () => string }[] = [];
let draining = false;

/**
 * Warmed pictures, loaded and decoded, held so the browser keeps them ready:
 * an image given the same picture later draws it at once. The oldest go
 * first past a few screens' worth.
 */
const ready = new Map<string, HTMLImageElement>();
const READY_MOST = 96;

function hold(url: string): void {
  if (ready.has(url)) return;
  const picture = new Image();
  picture.src = url;
  void picture.decode().catch(() => undefined);
  ready.set(url, picture);
  if (ready.size > READY_MOST) ready.delete(ready.keys().next().value as string);
}

function drain(): void {
  const next = queue.shift();
  if (!next) {
    draining = false;
    return;
  }
  if (!next.image) hold(next.make());
  else if (next.image.isConnected) {
    next.image.src = next.make();
    next.image.classList.add('bf-photo-ready');
  }
  setTimeout(drain, 0);
}

/** A fighter's definition in the colours of a look. */
function dressed(characterId: string, skinId: string | undefined) {
  const def = characterById(characterId);
  return skinId ? { ...def, palette: paletteFor(characterId, skinId) } : def;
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

/**
 * Fits the solid parts of a subject (glows left out: they would shrink it)
 * to fill the frame, photographs it, and draws a dark outline round it.
 */
function photographOutlined(subject: THREE.Object3D, size: number): string {
  const scene = new THREE.Scene();
  addPresentationLights(scene);
  // A shop light from the upper left, so every prize has a bright side.
  const shopLight = new THREE.DirectionalLight(0xfff4e0, 1.1);
  shopLight.position.set(-3, 4, 5);
  scene.add(shopLight);
  scene.add(subject);
  subject.updateMatrixWorld(true);
  const box = new THREE.Box3();
  subject.traverse((node) => {
    if (node instanceof THREE.Mesh) box.expandByObject(node, true);
  });
  if (box.isEmpty()) box.setFromObject(subject);
  const boxSize = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 200);
  // A margin for the outline and the glow round the edge.
  const radius = Math.max(boxSize.x, boxSize.y) * 0.58;
  const distance = radius / Math.tan((camera.fov * Math.PI) / 360) + boxSize.z / 2;
  camera.position.set(center.x, center.y, center.z + distance);
  camera.lookAt(center);
  const target = getRenderer(size);
  addPresentationEnvironment(scene, target);
  target.render(scene, camera);
  scene.remove(subject);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d')!;
  // The outline: the subject's solid shape (not its soft glows) filled
  // dark, stamped in a ring round it.
  const shape = document.createElement('canvas');
  shape.width = size;
  shape.height = size;
  const shapeContext = shape.getContext('2d')!;
  shapeContext.drawImage(target.domElement, 0, 0);
  const pixels = shapeContext.getImageData(0, 0, size, size);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const solid = pixels.data[i + 3]! > 200;
    pixels.data[i] = 0x1d;
    pixels.data[i + 1] = 0x12;
    pixels.data[i + 2] = 0x36;
    pixels.data[i + 3] = solid ? 255 : 0;
  }
  shapeContext.putImageData(pixels, 0, 0);
  const ring = Math.max(2, Math.round(size / 70));
  for (let step = 0; step < 16; step += 1) {
    const angle = (step / 16) * Math.PI * 2;
    context.drawImage(shape, Math.cos(angle) * ring, Math.sin(angle) * ring);
  }
  context.drawImage(target.domElement, 0, 0);
  return canvas.toDataURL('image/png');
}

/** A whole scene fitted to a frame of its own shape, seen a little from above. */
function photographScene(subject: THREE.Object3D, width: number, height: number): string {
  const scene = new THREE.Scene();
  addPresentationLights(scene);
  scene.add(subject);
  subject.updateMatrixWorld(true);
  subject.traverse((node) => { if (node instanceof THREE.SkinnedMesh) node.computeBoundingBox(); });
  const box = new THREE.Box3();
  subject.traverse((node) => {
    if (node instanceof THREE.Mesh) box.expandByObject(node, true);
  });
  const boxSize = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const aspect = width / height;
  const camera = new THREE.PerspectiveCamera(26, aspect, 0.1, 200);
  const half = Math.max(boxSize.y / 2, boxSize.x / 2 / aspect) * 1.06;
  const distance = half / Math.tan((camera.fov * Math.PI) / 360) + boxSize.z / 2;
  camera.position.set(center.x, center.y + distance * 0.12, center.z + distance);
  camera.lookAt(center);
  const target = getRenderer(width, height);
  addPresentationEnvironment(scene, target);
  target.render(scene, camera);
  scene.remove(subject);
  return trimmed(target.domElement, width, height);
}

/** The picture cut to what was drawn, with a little room, so a card can stand it on its floor. */
function trimmed(source: HTMLCanvasElement, width: number, height: number): string {
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const context = copy.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0);
  const alpha = context.getImageData(0, 0, width, height).data;
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[(y * width + x) * 4 + 3]! < 8) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < left) return copy.toDataURL('image/png');
  const room = Math.round(Math.max(width, height) * 0.02);
  left = Math.max(0, left - room);
  top = Math.max(0, top - room);
  right = Math.min(width - 1, right + room);
  bottom = Math.min(height - 1, bottom + room);
  const out = document.createElement('canvas');
  out.width = right - left + 1;
  out.height = bottom - top + 1;
  out.getContext('2d')!.drawImage(copy, left, top, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

function getRenderer(width: number, height = width): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    configurePresentationRenderer(renderer);
  }
  const current = renderer.getSize(new THREE.Vector2());
  if (current.x !== width || current.y !== height) renderer.setSize(width, height, false);
  return renderer;
}
