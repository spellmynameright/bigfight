/**
 * Motion review: the game's own fighter rigs, the old animation beside the
 * new, playing the same scripted move frame by frame (src/rigs/motionScript.ts,
 * the moves the rig tests walk). For family sign-off; not part of the game.
 *
 * Open it from the Lab's top bar or with `mockup.html?motion` (`?motion=jump`
 * starts on a move, `&fighter=rex` on a fighter). `window.lab.motion` steps it
 * by hand for scripted review: `open()`, `pick(id)`, `play(move)`, `step(n)`.
 */
import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import type { CharacterDef } from '../data/types';
import { ARENA_PRESENTATION, addPresentationLights, applyPresentation, configurePresentationRenderer } from '../render/presentation';
import { toonRamp } from '../render/toon';
import { buildApprovedRig, type ApprovedRig } from '../rigs/ApprovedRig';
import { BLEND, FRAME, MOVES, moveStretches, type MoveId, type Stretch } from '../rigs/motionScript';
import { subjectById } from './styles/catalog';
import './motionReview.css';

/** Left and right of the stage, in fight units. */
const SPREAD = 1.75;
/** Quiet frames between two plays of a move, so its start reads. */
const REST_FRAMES = 30;

interface Side { rig: ApprovedRig; legacy: boolean }

export class MotionReview {
  private readonly panel = document.createElement('section');
  private readonly canvas = document.createElement('canvas');
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly fighterSelect = document.createElement('select');
  private readonly moveButtons = new Map<MoveId, HTMLButtonElement>();
  private readonly slowButton = document.createElement('button');
  private sides: Side[] = [];
  private def: CharacterDef = CHARACTERS[0]!;
  private move: MoveId = 'idle';
  private script: Stretch[] = [];
  /** Frames into the script (including the rest before a replay). */
  private frame = 0;
  private slow = false;
  private open = false;
  private carry = 0;
  private last = 0;
  /** Height of the feet this frame: the camera rises with a jump. */
  private rise = 0;
  private distance = 10;

  constructor() {
    this.panel.className = 'motion-review';
    this.panel.hidden = true;
    this.panel.setAttribute('aria-label', 'Motion review');

    const bar = document.createElement('div');
    bar.className = 'motion-review-bar';
    const title = document.createElement('strong');
    title.textContent = 'MOTION REVIEW';
    bar.appendChild(title);
    for (const def of CHARACTERS) {
      const option = document.createElement('option');
      option.value = def.id;
      option.textContent = def.name.toUpperCase();
      this.fighterSelect.appendChild(option);
    }
    this.fighterSelect.setAttribute('aria-label', 'Fighter');
    this.fighterSelect.addEventListener('change', () => this.pick(this.fighterSelect.value));
    bar.appendChild(this.fighterSelect);
    this.slowButton.type = 'button';
    this.slowButton.textContent = 'SLOW';
    this.slowButton.setAttribute('aria-pressed', 'false');
    this.slowButton.addEventListener('click', () => this.setSlow(!this.slow));
    bar.appendChild(this.slowButton);
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '◀ BACK TO LAB';
    close.dataset.back = '';
    close.addEventListener('click', () => this.close());
    bar.appendChild(close);

    const moves = document.createElement('div');
    moves.className = 'motion-review-moves';
    for (const { id, label } of MOVES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label.toUpperCase();
      button.addEventListener('click', () => this.play(id));
      this.moveButtons.set(id, button);
      moves.appendChild(button);
    }

    const tags = document.createElement('div');
    tags.className = 'motion-review-tags';
    for (const text of ['OLD', 'NEW']) {
      const tag = document.createElement('span');
      tag.textContent = text;
      tags.appendChild(tag);
    }

    this.panel.append(bar, this.canvas, tags, moves);
    document.body.appendChild(this.panel);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(ARENA_PRESENTATION ? 0x10223b : 0x8fd3ff);
    configurePresentationRenderer(this.renderer);
    addPresentationLights(this.scene);
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(SPREAD * 4.4, 0.2, 2.4),
      new THREE.MeshToonMaterial({ color: ARENA_PRESENTATION ? 0x536b85 : 0x9fe098, gradientMap: toonRamp() }),
    );
    floor.position.y = -0.1;
    applyPresentation(floor, 'stage');
    this.scene.add(floor);
    window.addEventListener('resize', () => this.resize());
  }

  get isOpen(): boolean { return this.open; }

  /** Shows the panel (on the Lab's fighter when it is one of the game's). */
  show(fighter?: string, move?: string): void {
    this.open = true;
    this.panel.hidden = false;
    document.body.classList.add('motion-review-open');
    this.pick(fighter ?? this.def.id);
    if (move && MOVES.some(m => m.id === move)) this.play(move as MoveId);
    this.resize();
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  close(): void {
    this.open = false;
    this.panel.hidden = true;
    document.body.classList.remove('motion-review-open');
  }

  pick(id: string): void {
    const def = CHARACTERS.find(c => c.id === id) ?? CHARACTERS[0]!;
    this.def = def;
    this.fighterSelect.value = def.id;
    for (const side of this.sides) side.rig.dispose();
    this.sides = [true, false].map(legacy => {
      const rig = buildApprovedRig({ ...subjectById(def.id), palette: def.palette }, def.proportions.height, { legacy });
      applyPresentation(rig.root, 'fighter');
      rig.setFacing(1);
      rig.update(1);
      this.scene.add(rig.root);
      return { rig, legacy };
    });
    this.play(this.move);
    this.frameCamera();
  }

  play(move: MoveId): void {
    this.move = move;
    this.script = moveStretches(this.def, move);
    this.frame = 0;
    for (const [id, button] of this.moveButtons) button.setAttribute('aria-pressed', String(id === move));
    this.draw();
  }

  setSlow(on: boolean): void {
    this.slow = on;
    this.slowButton.setAttribute('aria-pressed', String(on));
  }

  /** Advances `n` frames of the move at 60 per second and draws the last. */
  step(n = 1): void {
    for (let i = 0; i < n; i += 1) {
      this.frame += 1;
      this.draw();
    }
    this.renderer.render(this.scene, this.camera);
  }

  private readonly loop = (now: number): void => {
    if (!this.open) return;
    requestAnimationFrame(this.loop);
    this.carry += Math.min(0.1, (now - this.last) / 1000) * (this.slow ? 0.25 : 1);
    this.last = now;
    while (this.carry >= FRAME) {
      this.carry -= FRAME;
      this.frame += 1;
      this.draw();
    }
    this.renderer.render(this.scene, this.camera);
  };

  /** Poses both rigs at the current frame of the script, the fight's way. */
  private draw(): void {
    const total = this.script.reduce((sum, s) => sum + frames(s), 0);
    const at = this.frame % (total + REST_FRAMES);
    let found: { stretch: Stretch; local: number } | null = null;
    let start = 0;
    for (const stretch of this.script) {
      const n = frames(stretch);
      if (at < start + n) { found = { stretch, local: at - start }; break; }
      start += n;
    }
    // Resting between plays: hold the last frame of the move.
    const last = this.script[this.script.length - 1]!;
    const { stretch, local } = found ?? { stretch: last, local: frames(last) - 1 };
    const t = local * FRAME;
    const blend = at === 0 ? 1 : found ? stretch.blend?.(local) ?? BLEND : 1;
    this.rise = stretch.y?.(t) ?? 0;
    this.aimCamera();
    this.sides.forEach((side, index) => {
      side.rig.root.position.set((index === 0 ? -1 : 1) * SPREAD, this.rise, 0);
      side.rig.setPose(stretch.pose(t), blend);
      side.rig.update(FRAME);
    });
  }

  private frameCamera(): void {
    const height = this.def.proportions.height;
    const aspect = Math.max(0.5, this.camera.aspect);
    // Fit both fighters side to side, with room for a flailing arm above.
    const width = SPREAD * 2 + height * 1.5;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const tall = height * 1.8;
    this.distance = Math.max(tall / 2 / Math.tan(fov / 2), width / 2 / Math.tan(fov / 2) / aspect) * 1.05;
    this.aimCamera();
  }

  private aimCamera(): void {
    const height = this.def.proportions.height;
    const y = height * 0.62 + this.rise * 0.85;
    this.camera.position.set(0, y + height * 0.12, this.distance);
    this.camera.lookAt(0, y, 0);
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.frameCamera();
  }
}

function frames(stretch: Stretch): number {
  return Math.max(1, Math.round(stretch.seconds / FRAME));
}
