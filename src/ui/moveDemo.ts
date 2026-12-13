import * as THREE from 'three';
import { disposeWeaponModel } from '../entities/Fighter';
import { characterById } from '../data/characters';
import { paletteFor } from '../data/skins';
import { weaponById } from '../data/weapons';
import { subjectById } from '../mockup/styles/catalog';
import { ARENA_PRESENTATION, addPresentationEnvironment, addPresentationLights, configurePresentationRenderer } from '../render/presentation';
import { makeToonMaterial } from '../render/toon';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { buildCharacterRig } from '../rigs/characterBuilders';
import type { Rig } from '../rigs/FighterRig';
import { poseAttack, poseFall, poseFightStance, poseIdle, poseJump, poseLanding, poseRun, withBody, type Pose } from '../rigs/poses';
import { poseHeldArt, prepareHeldArt } from '../rigs/weaponMotion';
import { buildWeaponModel } from '../rigs/weaponBuilders';

/**
 * How To Play's moving pictures: in each move's card, a small live fighter
 * doing that move on a loop, and the keys for it lighting up in time.
 *
 * One see-through canvas lies over the whole board and every card's
 * fighter is drawn into its own card's box of it, so the page holds one
 * drawing surface however many cards it has. Each card has its own fighter
 * (a fighter's springs and turns carry from frame to frame, so one cannot
 * be shared between cards without its moves bleeding into each other).
 * Cards scrolled out of sight are not drawn. Each card is drawn on every
 * other frame, half the cards on one frame and half on the next, each
 * clearing only its own box, so a frame draws half the fighters; the whole
 * canvas is drawn again when the board resizes or a card moves on it.
 * Everything is freed on close.
 */

/** The moves a card can show. */
export type DemoMove = 'move' | 'jump' | 'attack' | 'weapon' | 'drop';

/**
 * What a card's fighter is pressing at a moment: the keys to light. Key
 * names are the ones the cards print (`D`, `SPACE`, `LMB`, `PAD_A`, `@jump`).
 */
type Pressing = readonly string[];

const RIGHT = ['D', '→', 'PAD_STICK', 'PAD_DPAD', '@stick'];
const LEFT = ['A', '←', 'PAD_STICK', 'PAD_DPAD', '@stick'];
const JUMP = ['SPACE', 'W', '↑', 'PAD_A', '@jump'];
const HIT = ['LMB', 'PAD_X', '@attack'];
const FIRE = ['RMB', 'E', 'PAD_B', 'PAD_RT', '@weapon'];
const DOWN = ['S', '↓', '~DOWN', '~DOWN_+', '~DRAG_DOWN'];
const NONE: Pressing = [];

/** World units: run speed, gravity and jump speeds, kept small so a whole jump fits a card. */
const RUN = 1.6;
/** Seconds of each run before turning back, so the run stays inside a narrow card. */
const RUN_LEG = 0.8;
const GRAVITY = 34;
const JUMP_SPEED = 9;
const AIR_JUMP_SPEED = 7.5;
const FAST_FALL = 1.8;
/** Seconds a key stays lit for one press. */
const TAP = 0.18;
/** The fighter stands this tall in a card, in world units. */
const TALL = 1.7;
/** Height of the platform the drop card's fighter stands on. */
const LEDGE = 2.2;
const FOV = 24;
/** How far the fighter turns from side on toward the camera, radians, so the body reads. */
const TURN = 0.5;
const DPR_CAP = 2;

/** A pose, where the fighter stands, which way they face, and what they press. */
interface Frame {
  pose: Pose;
  x: number;
  y: number;
  facing: 1 | -1;
  pressing: Pressing;
}

/** A jump's height and speed `t` seconds after leaving the ground at `speed`. */
function arc(speed: number, t: number): { y: number; vy: number } {
  return { y: speed * t - (GRAVITY * t * t) / 2, vy: speed - GRAVITY * t };
}

/** Each move as a loop: how long it lasts and its frame at a time in it. */
function choreography(move: DemoMove, characterId: string, weaponId: string | null): { seconds: number; at: (t: number) => Frame } {
  if (move === 'move') {
    // Run right, turn, run back.
    const leg = RUN_LEG;
    return {
      seconds: leg * 2,
      at: (t) => {
        const right = t < leg;
        const into = right ? t / leg : (t - leg) / leg;
        const span = RUN * leg;
        const x = right ? -span / 2 + span * into : span / 2 - span * into;
        return { pose: withBody(poseRun(t, 1), RUN, 0), x, y: 0, facing: right ? 1 : -1, pressing: right ? RIGHT : LEFT };
      },
    };
  }
  if (move === 'jump') {
    // A jump, a second jump at the top, the fall and the landing.
    const up = JUMP_SPEED / GRAVITY;
    const first = arc(JUMP_SPEED, up).y;
    const second = AIR_JUMP_SPEED / GRAVITY;
    const peak = first + arc(AIR_JUMP_SPEED, second).y;
    const fall = Math.sqrt((2 * peak) / GRAVITY);
    const start = 0.35;
    const land = start + up + second + fall;
    return {
      seconds: land + 0.55,
      at: (t) => {
        if (t < start) return { pose: poseIdle(t), x: 0, y: 0, facing: 1, pressing: NONE };
        const air = t - start;
        if (air < up) {
          const { y, vy } = arc(JUMP_SPEED, air);
          return { pose: withBody(poseJump(air), 0, vy), x: 0, y, facing: 1, pressing: air < TAP ? JUMP : NONE };
        }
        if (air < up + second) {
          const { y, vy } = arc(AIR_JUMP_SPEED, air - up);
          return { pose: withBody(poseJump(air - up), 0, vy, true), x: 0, y: first + y, facing: 1, pressing: air - up < TAP ? JUMP : NONE };
        }
        if (t < land) {
          const down = t - start - up - second;
          return { pose: withBody(poseFall(down), 0, -GRAVITY * down), x: 0, y: Math.max(0, peak - (GRAVITY * down * down) / 2), facing: 1, pressing: NONE };
        }
        return { pose: poseLanding(t - land), x: 0, y: 0, facing: 1, pressing: NONE };
      },
    };
  }
  if (move === 'attack') {
    // The fighter's own three hits, with the fight's timing, one after another.
    const combo = characterById(characterId).combo;
    const lead = 0.45;
    const lengths = combo.map((hit) => hit.windup + hit.active + hit.recover);
    const total = lengths.reduce((sum, length) => sum + length, 0);
    return {
      seconds: lead + total + 0.6,
      at: (t) => {
        if (t < lead || t >= lead + total) return { pose: poseFightStance(t), x: 0, y: 0, facing: 1, pressing: NONE };
        let start = lead;
        for (let index = 0; index < combo.length; index += 1) {
          const hit = combo[index]!;
          const length = lengths[index]!;
          if (t < start + length) {
            return { pose: poseAttack(hit.poseId, (t - start) / length, hit), x: 0, y: 0, facing: 1, pressing: t - start < TAP ? HIT : NONE };
          }
          start += length;
        }
        return { pose: poseFightStance(t), x: 0, y: 0, facing: 1, pressing: NONE };
      },
    };
  }
  if (move === 'weapon') {
    const ability = weaponId ? weaponById(weaponId).ability : characterById(characterId).combo[2];
    const lead = 0.6;
    const length = ability.windup + ability.active + ability.recover;
    return {
      seconds: lead + length + 0.8,
      at: (t) => {
        if (t < lead || t >= lead + length) return { pose: poseFightStance(t), x: 0, y: 0, facing: 1, pressing: NONE };
        return { pose: poseAttack(ability.poseId, (t - lead) / length, ability), x: 0, y: 0, facing: 1, pressing: t - lead < TAP ? FIRE : NONE };
      },
    };
  }
  // Drop: down and jump together falls through the ledge, holding down falls
  // fast; then a jump goes back up through it onto the top.
  const stand = 0.55;
  const fallFor = Math.sqrt((2 * LEDGE) / (GRAVITY * FAST_FALL));
  const rest = 0.45;
  const rise = Math.sqrt((2 * (LEDGE + 0.35)) / GRAVITY);
  const riseSpeed = GRAVITY * rise;
  const top = arc(riseSpeed, rise).y;
  const settle = Math.sqrt((2 * (top - LEDGE)) / GRAVITY);
  const back = stand + fallFor + rest;
  return {
    seconds: back + rise + settle + 0.3,
    at: (t) => {
      if (t < stand) return { pose: poseIdle(t), x: 0, y: LEDGE, facing: 1, pressing: NONE };
      if (t < stand + fallFor) {
        const down = t - stand;
        const pull = GRAVITY * FAST_FALL;
        const pressing = down < TAP ? [...DOWN, ...JUMP] : DOWN;
        return { pose: withBody(poseFall(down), 0, -pull * down), x: 0, y: Math.max(0, LEDGE - (pull * down * down) / 2), facing: 1, pressing };
      }
      if (t < back) return { pose: poseLanding(t - stand - fallFor), x: 0, y: 0, facing: 1, pressing: NONE };
      if (t < back + rise) {
        const { y, vy } = arc(riseSpeed, t - back);
        return { pose: withBody(poseJump(t - back), 0, vy), x: 0, y, facing: 1, pressing: t - back < TAP ? JUMP : NONE };
      }
      if (t < back + rise + settle) {
        const down = t - back - rise;
        return { pose: withBody(poseFall(down), 0, -GRAVITY * down), x: 0, y: Math.max(LEDGE, top - (GRAVITY * down * down) / 2), facing: 1, pressing: NONE };
      }
      return { pose: poseLanding(t - back - rise - settle), x: 0, y: LEDGE, facing: 1, pressing: NONE };
    },
  };
}

/** One card: its box on the page, its fighter, its camera and its loop. */
class Card {
  readonly holder = new THREE.Group();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  private t: number;
  private readonly loop: { seconds: number; at: (t: number) => Frame };
  private lit = '';
  /** World height the camera keeps in view, and the height it looks at. */
  private readonly viewTall: number;
  private readonly viewMid: number;

  constructor(
    readonly box: HTMLElement,
    readonly move: DemoMove,
    readonly rig: Rig,
    characterId: string,
    weaponId: string | null,
    private readonly onPress: (pressing: Pressing) => void,
    phase: number,
  ) {
    this.loop = choreography(move, characterId, weaponId);
    this.t = phase * this.loop.seconds;
    this.holder.add(rig.root);
    this.viewTall = move === 'drop' ? LEDGE + TALL * 1.45 : move === 'jump' ? TALL * 2.35 : TALL * 1.3;
    this.viewMid = move === 'drop' ? (LEDGE + TALL + 0.35) / 2 : move === 'jump' ? TALL * 1.1 : TALL * 0.5;
  }

  /** Moves the loop on and poses the fighter; `still` holds one telling frame. */
  update(dt: number, still: boolean): void {
    if (!still) this.t = (this.t + dt) % this.loop.seconds;
    const frame = this.loop.at(still ? this.loop.seconds * 0.4 : this.t);
    const socket = this.rig.weaponSocket;
    const art = socket.children[0];
    if (art) socket.visible = frame.pose.motion?.kind === 'attack';
    this.rig.setFacing(frame.facing);
    this.rig.setPose(frame.pose, still ? 1 : 1 - Math.exp(-20 * dt));
    this.holder.position.set(frame.x, frame.y, 0);
    const turn = -TURN * frame.facing;
    this.holder.rotation.y = still ? turn : turn + (this.holder.rotation.y - turn) * Math.exp(-28 * dt);
    this.rig.update(still ? 1 : dt);
    if (art instanceof THREE.Group && socket.visible) poseHeldArt(this.rig.root, art, frame.pose.motion);
    const key = frame.pressing.join(' ');
    if (key !== this.lit) {
      this.lit = key;
      this.onPress(frame.pressing);
    }
  }

  /** Points the camera so the move fits the card's box, at this shape. */
  aim(aspect: number): void {
    const tanHalf = Math.tan((FOV * Math.PI) / 360);
    const wide = this.move === 'move' ? RUN * RUN_LEG + 0.9 : 1.6;
    const distance = Math.max(this.viewTall / (2 * tanHalf), wide / (2 * tanHalf * aspect));
    this.camera.aspect = aspect;
    this.camera.position.set(0, this.viewMid + 0.2, distance);
    this.camera.lookAt(0, this.viewMid, 0);
    this.camera.updateProjectionMatrix();
  }
}

export class MoveDemos {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cards: Card[] = [];
  /** The ground under each fighter and the drop card's ledge, each shown only with its card. */
  private readonly props: { mesh: THREE.Mesh; card: Card }[] = [];
  private readonly ledgeMaterial = makeToonMaterial(0x6a5bb0);
  private readonly ledgeGeometry = new THREE.BoxGeometry(2.2, 0.18, 0.9);
  private readonly floorMaterial = makeToonMaterial(0x4b3c94);
  private readonly floorGeometry = new THREE.CylinderGeometry(0.85, 0.85, 0.12, 40);
  private readonly weapons: THREE.Group[] = [];
  private width = 0;
  private height = 0;
  private disposed = false;
  /** Counts drawn frames: a card draws when its place in the list matches the count's half. */
  private frame = 0;
  /** Where each card was last drawn, to know when the whole canvas must be drawn again. */
  private lastBoxes = '';

  /**
   * `over` is the box the canvas lies over (it must not scroll itself);
   * cards are added inside it with `add`.
   */
  constructor(
    private readonly over: HTMLElement,
    private readonly characterId: string,
    private readonly skin: string | undefined,
    private readonly weaponId: string | null,
    private readonly calm: () => boolean,
  ) {
    // The drawing is kept between frames: a frame draws only half the cards.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power', preserveDrawingBuffer: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.autoClear = false;
    configurePresentationRenderer(this.renderer);
    const canvas = this.renderer.domElement;
    canvas.className = 'bf-demo-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    over.appendChild(canvas);
    addPresentationLights(this.scene);
    addPresentationEnvironment(this.scene, this.renderer);
  }

  /** Puts a fighter doing `move` into `box`; `onPress` hears which keys they press. */
  add(box: HTMLElement, move: DemoMove, onPress: (pressing: Pressing) => void): void {
    const def = characterById(this.characterId);
    const palette = this.skin ? paletteFor(this.characterId, this.skin) : def.palette;
    const rig = this.skin && ARENA_PRESENTATION
      ? buildApprovedRig({ ...subjectById(this.characterId), palette }, def.proportions.height)
      : buildCharacterRig({ ...def, palette });
    rig.setShadow(null, 0);
    rig.root.scale.setScalar(TALL / Math.max(1.2, def.proportions.height));
    if (move === 'weapon' && this.weaponId) {
      const model = buildWeaponModel(weaponById(this.weaponId));
      prepareHeldArt(model);
      rig.weaponSocket.add(model);
      rig.weaponSocket.visible = false;
      this.weapons.push(model);
    }
    const card = new Card(box, move, rig, this.characterId, move === 'weapon' ? this.weaponId : null, onPress, this.cards.length * 0.37);
    this.scene.add(card.holder);
    const floor = new THREE.Mesh(this.floorGeometry, this.floorMaterial);
    floor.position.y = -0.06;
    floor.scale.x = move === 'move' ? 1.6 : 1;
    this.scene.add(floor);
    this.props.push({ mesh: floor, card });
    if (move === 'drop') {
      const ledge = new THREE.Mesh(this.ledgeGeometry, this.ledgeMaterial);
      ledge.position.y = LEDGE - 0.09;
      this.scene.add(ledge);
      this.props.push({ mesh: ledge, card });
    }
    this.cards.push(card);
  }

  update(dt: number): void {
    if (this.disposed) return;
    const still = this.calm();
    for (const card of this.cards) card.update(dt, still);
  }

  /**
   * Draws half the cards' fighters into their cards' boxes, the other half
   * on the next frame; cards out of sight are skipped. Draws them all, on a
   * cleared canvas, when the board resizes or any card moves or shows or hides.
   */
  render(): void {
    if (this.disposed || !this.over.isConnected) return;
    const renderer = this.renderer;
    if (renderer.getContext().isContextLost()) return;
    const area = this.over.getBoundingClientRect();
    const w = Math.max(1, Math.round(area.width));
    const h = Math.max(1, Math.round(area.height));
    let all = false;
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
      renderer.setSize(w, h, false);
      all = true;
    }
    const shown: { card: Card; index: number; left: number; top: number; width: number; height: number }[] = [];
    this.cards.forEach((card, index) => {
      const box = card.box.getBoundingClientRect();
      const left = box.left - area.left;
      const top = box.top - area.top;
      if (box.width < 2 || box.height < 2 || left + box.width <= 0 || top + box.height <= 0 || left >= w || top >= h) return;
      if (!card.box.checkVisibility?.()) return;
      shown.push({ card, index, left, top, width: box.width, height: box.height });
    });
    const boxes = shown.map(({ index, left, top, width, height }) => `${index}:${left.toFixed(1)},${top.toFixed(1)},${width.toFixed(1)},${height.toFixed(1)}`).join(' ');
    if (boxes !== this.lastBoxes) all = true;
    this.lastBoxes = boxes;
    const half = this.frame % 2;
    this.frame += 1;
    if (all) {
      renderer.setScissorTest(false);
      renderer.clear();
    }
    renderer.setScissorTest(true);
    for (const { card, index, left, top, width, height } of shown) {
      if (!all && index % 2 !== half) continue;
      // Only this card's fighter (and its ledge) is drawn into its box.
      for (const other of this.cards) other.holder.visible = other === card;
      for (const prop of this.props) prop.mesh.visible = prop.card === card;
      card.aim(width / height);
      const y = h - top - height;
      renderer.setViewport(left, y, width, height);
      renderer.setScissor(Math.max(0, left), Math.max(0, y), width, height);
      // The box's last drawing goes; the rest of the canvas keeps its own.
      if (!all) renderer.clear();
      renderer.render(this.scene, card.camera);
    }
    renderer.setScissorTest(false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const card of this.cards) {
      card.holder.removeFromParent();
      card.rig.dispose();
    }
    this.cards.length = 0;
    for (const model of this.weapons) {
      model.removeFromParent();
      disposeWeaponModel(model);
    }
    for (const prop of this.props) prop.mesh.removeFromParent();
    this.props.length = 0;
    this.ledgeGeometry.dispose();
    this.ledgeMaterial.dispose();
    this.floorGeometry.dispose();
    this.floorMaterial.dispose();
    this.renderer.domElement.remove();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
