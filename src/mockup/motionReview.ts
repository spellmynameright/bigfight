/**
 * Motion review: the game's own rigs (fighters, enemies and bosses), the old
 * animation beside the new, playing the same scripted move frame by frame
 * (src/rigs/motionScript.ts, the moves the rig tests walk). For family
 * sign-off; not part of the game.
 *
 * Open it from the Lab's top bar or with `mockup.html?motion` (`?motion=jump`
 * starts on a move, `&fighter=rex` on a fighter or `&fighter=lavaGolem` on a
 * boss). `window.lab.motion` steps it by hand for scripted review: `open()`,
 * `pick(id)`, `play(move)`, `step(n)`.
 */
import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { BOSSES, ENEMIES } from '../data/enemies';
import { ARENA_PRESENTATION, addPresentationLights, applyPresentation, configurePresentationRenderer } from '../render/presentation';
import { toonRamp } from '../render/toon';
import { buildApprovedRig, type ApprovedRig } from '../rigs/ApprovedRig';
import { defeatSeconds, personaFor, type Defeat } from '../rigs/motionLayer';
import {
  BLEND, BOSS_MOVES, ENEMY_MOVES, FRAME, MOVES, bossStretches, enemyStretches, moveStretches, type MoveId, type Stretch,
} from '../rigs/motionScript';
import { subjectById } from './styles/catalog';
import './motionReview.css';

/** Left and right of the stage for a fighter's size, in fight units. */
const SPREAD = 1.75;
/** Quiet frames between two plays of a move, so its start reads. */
const REST_FRAMES = 30;

interface Side { rig: ApprovedRig; legacy: boolean }

/** What each defeat looks like, in the words the review shows under it. */
const DEFEAT_WORDS: Readonly<Record<Defeat, string>> = {
  sit: 'knocked back a step, sits down dazed',
  crumble: 'sinks to its knees and slumps over',
  topple: 'staggers and topples flat on its face',
  fade: 'spins, rises and hangs limp as it fades',
  flop: 'tumbles and flops on its back',
  splat: 'flattens into a puddle',
  collapse: 'its knees fold and it slumps, skull lolling',
};

/** One rig the review can show: its size, its moves and how each is drawn. */
interface Subject {
  id: string;
  name: string;
  group: 'Fighters' | 'Enemies' | 'Bosses';
  height: number;
  palette?: (typeof CHARACTERS)[number]['palette'];
  moves: readonly { id: string; label: string }[];
  stretches(move: string): Stretch[];
}

const SUBJECTS: readonly Subject[] = [
  ...CHARACTERS.map((def): Subject => ({ id: def.id, name: def.name, group: 'Fighters', height: def.proportions.height,
    palette: def.palette, moves: MOVES, stretches: move => moveStretches(def, move as MoveId) })),
  ...ENEMIES.map((def): Subject => ({ id: def.id, name: def.name, group: 'Enemies', height: def.proportions.height,
    moves: ENEMY_MOVES, stretches: move => enemyStretches(def, move) })),
  ...BOSSES.map((def): Subject => ({ id: def.id, name: def.name, group: 'Bosses', height: 1.8 * def.scale,
    moves: BOSS_MOVES[def.id] ?? [], stretches: move => bossStretches(def.id, move) })),
];

export class MotionReview {
  private readonly panel = document.createElement('section');
  private readonly canvas = document.createElement('canvas');
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly fighterSelect = document.createElement('select');
  private readonly moveButtons = new Map<string, HTMLButtonElement>();
  private readonly moveBar = document.createElement('div');
  private readonly slowButton = document.createElement('button');
  private readonly note = document.createElement('p');
  private sides: Side[] = [];
  private readonly floor = new THREE.Mesh();
  private subject: Subject = SUBJECTS[0]!;
  private move = 'idle';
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
    for (const group of ['Fighters', 'Enemies', 'Bosses'] as const) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = group.toUpperCase();
      for (const subject of SUBJECTS.filter(s => s.group === group)) {
        const option = document.createElement('option');
        option.value = subject.id;
        option.textContent = subject.name.toUpperCase();
        optgroup.appendChild(option);
      }
      this.fighterSelect.appendChild(optgroup);
    }
    this.fighterSelect.setAttribute('aria-label', 'Who moves');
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

    this.moveBar.className = 'motion-review-moves';

    const tags = document.createElement('div');
    tags.className = 'motion-review-tags';
    for (const text of ['OLD', 'NEW']) {
      const tag = document.createElement('span');
      tag.textContent = text;
      tags.appendChild(tag);
    }

    this.note.className = 'motion-review-note';
    this.note.hidden = true;

    this.panel.append(bar, this.canvas, tags, this.note, this.moveBar);
    document.body.appendChild(this.panel);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(ARENA_PRESENTATION ? 0x10223b : 0x8fd3ff);
    configurePresentationRenderer(this.renderer);
    addPresentationLights(this.scene);
    const floor = this.floor;
    floor.geometry = new THREE.BoxGeometry(SPREAD * 4.4, 0.2, 2.4);
    floor.material = new THREE.MeshToonMaterial({ color: ARENA_PRESENTATION ? 0x536b85 : 0x9fe098, gradientMap: toonRamp() });
    floor.position.y = -0.1;
    applyPresentation(floor, 'stage');
    this.scene.add(floor);
    window.addEventListener('resize', () => this.resize());
  }

  get isOpen(): boolean { return this.open; }

  /** Shows the panel (on the Lab's fighter, enemy or boss when it is one of the game's). */
  show(fighter?: string, move?: string): void {
    this.open = true;
    this.panel.hidden = false;
    document.body.classList.add('motion-review-open');
    this.pick(fighter ?? this.subject.id);
    if (move && this.subject.moves.some(m => m.id === move)) this.play(move);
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
    const subject = SUBJECTS.find(s => s.id === id) ?? SUBJECTS[0]!;
    this.subject = subject;
    this.fighterSelect.value = subject.id;
    this.moveButtons.clear();
    this.moveBar.replaceChildren();
    for (const { id: move, label } of subject.moves) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label.toUpperCase();
      button.addEventListener('click', () => this.play(move));
      this.moveButtons.set(move, button);
      this.moveBar.appendChild(button);
    }
    if (!subject.moves.some(m => m.id === this.move)) this.move = subject.moves[0]?.id ?? 'idle';
    for (const side of this.sides) side.rig.dispose();
    this.sides = [true, false].map(legacy => {
      const look = subject.palette ? { ...subjectById(subject.id), palette: subject.palette } : subjectById(subject.id);
      const rig = buildApprovedRig(look, subject.height, { legacy });
      applyPresentation(rig.root, 'fighter');
      rig.setFacing(1);
      rig.update(1);
      this.scene.add(rig.root);
      return { rig, legacy };
    });
    // A boss needs a wider floor (and depth to fall on).
    const size = this.spread() / SPREAD;
    this.floor.scale.set(size, 1, Math.max(1, size * 0.8));
    this.play(this.move);
    this.frameCamera();
  }

  play(move: string): void {
    this.move = move;
    this.script = this.subject.stretches(move);
    this.frame = 0;
    for (const [id, button] of this.moveButtons) button.setAttribute('aria-pressed', String(id === move));
    // The defeat's name and length, as the fight's show reads them (defeatSeconds), then held still.
    const defeat = personaFor(this.subject.id).defeat;
    this.note.hidden = move !== 'ko';
    this.note.textContent = `BEATEN: ${DEFEAT_WORDS[defeat].toUpperCase()} (${defeat.toUpperCase()}, ${defeatSeconds(this.subject.id).toFixed(1)} S, THEN HELD STILL)`;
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
    const pose = stretch.pose(t);
    const blend = at === 0 ? 1 : found ? stretch.blend?.(local, pose) ?? BLEND : 1;
    this.rise = stretch.y?.(t) ?? 0;
    this.aimCamera();
    const spread = this.spread();
    this.sides.forEach((side, index) => {
      side.rig.root.position.set((index === 0 ? -1 : 1) * spread, this.rise, 0);
      side.rig.setPose(pose, blend);
      side.rig.update(FRAME);
    });
  }

  /** Half the gap between the two rigs: wider for a boss. */
  private spread(): number {
    return Math.max(SPREAD, this.subject.height * 0.85);
  }

  private frameCamera(): void {
    const height = this.subject.height;
    const aspect = Math.max(0.5, this.camera.aspect);
    // Fit both side to side, with room for a flailing arm above.
    const width = this.spread() * 2 + height * 1.5;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const tall = height * 1.8;
    this.distance = Math.max(tall / 2 / Math.tan(fov / 2), width / 2 / Math.tan(fov / 2) / aspect) * 1.05;
    this.aimCamera();
  }

  private aimCamera(): void {
    const height = this.subject.height;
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
