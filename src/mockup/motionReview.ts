/**
 * Motion review: the game's own rigs (fighters, enemies and bosses), the old
 * animation beside the new, playing the same scripted move frame by frame
 * (src/rigs/motionScript.ts, the moves the rig tests walk). For family
 * sign-off; not part of the game.
 *
 * Open it from the Lab's top bar or with `mockup.html?motion` (`?motion=jump`
 * starts on a move, `&fighter=rex` on a fighter or `&fighter=lavaGolem` on a
 * boss). `window.lab.motion` steps it by hand for scripted review: `open()`,
 * `pick(id)`, `play(move)`, `step(n)`, `setStance(view)`, `setCloseUp(on)`.
 *
 * The Faces move plays each face in turn (blink, glare, wince, wide eyes,
 * happy, beaten); CLOSE-UP (`&close` in the address) frames the two faces.
 *
 * The stance switch (`&stance=` in the address) shows the new rig side-on
 * beside it turned toward the camera as the fight draws it (`both`, the
 * start), or the old animation beside the new, both turned (`turned`) or both
 * side-on (`side`, the game before the turn).
 *
 * The cast comparison (?motion&cast) keeps both bodies in the same pose and
 * light. Drag either one to turn the pair. On a narrow screen they stack.
 *
 * ★ NEW LOOK (`&newlook`, `setNewLook(on)`) shows, for a fighter with looks
 * awaiting sign-off (`styles/labLooks.ts`), the game's look beside each new
 * one (a column apiece), all turned as the fight draws them, playing the same
 * move. A look read from a model file joins once it has loaded (`looksReady()`).
 */
import * as THREE from 'three';
import { castLook } from './styles/cast';
import { SIDEKICKS } from '../data/sidekicks';
import { poseIdle, poseRun, poseHit } from '../rigs/poses';
import { CHARACTERS } from '../data/characters';
import { WORLD_ONE_BOSSES, ENEMIES } from '../data/enemies';
import { ARENA_PRESENTATION, KEY_LIGHT_NAME, releaseLuminanceExclusion, addPresentationEnvironment, addPresentationLights, applyPresentation, configurePresentationRenderer } from '../render/presentation';
import { toonRamp } from '../render/toon';
import { buildApprovedRig, ApprovedRig } from '../rigs/ApprovedRig';
import { stanceTurn } from '../rigs/stance';
import { defeatSeconds, personaFor, type Defeat } from '../rigs/motionLayer';
import {
  BLEND, BOSS_MOVES, ENEMY_MOVES, FRAME, MOVES, bossStretches, enemyStretches, moveStretches, type MoveId, type Stretch,
} from '../rigs/motionScript';
import { subjectById } from './styles/catalog';
import { labLooksFor } from './styles/labLooks';
import type { LabLook } from './styles/types';
import './motionReview.css';

/** Left and right of the stage for a fighter's size, in fight units. */
const SPREAD = 1.75;
/** Quiet frames between two plays of a move, so its start reads. */
const REST_FRAMES = 30;

interface Side { rig: ApprovedRig; legacy: boolean; look?: LabLook }

/** What the two stance columns show: side-on beside turned, or old beside new in one stance. */
export type StanceView = 'both' | 'turned' | 'side';
const STANCE_VIEWS: readonly StanceView[] = ['both', 'turned', 'side'];
const STANCE_LABELS: Readonly<Record<StanceView, string>> = {
  both: 'STANCE: SIDE-ON / TURNED', turned: 'STANCE: TURNED', side: 'STANCE: SIDE-ON',
};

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
  group: 'Fighters' | 'Enemies' | 'Bosses' | 'Buddies';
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
  ...WORLD_ONE_BOSSES.map((def): Subject => ({ id: def.id, name: def.name, group: 'Bosses', height: 1.8 * def.scale,
    moves: BOSS_MOVES[def.id] ?? [], stretches: move => bossStretches(def.id, move) })),
];

const buddies = SIDEKICKS.map((def): Subject => ({
  id: def.id, name: def.name, group: 'Buddies', height: 1,
  moves: [{ id: 'idle', label: 'Rest' }, { id: 'run', label: 'Move' }, { id: 'hit', label: 'Get hit' }],
  stretches: move => [{ name: move, seconds: move === 'hit' ? 0.3 : 2,
    pose: move === 'hit' ? poseHit : move === 'run' ? t => poseRun(t, 1) : poseIdle }],
}));

/** The comparison runs the real fight scripts. Keep each character's entrance
 * long enough to read its shape before playing its signature movement. */
function highlight(subject: Subject): Stretch[] {
  const stand: Stretch = { name: 'stand', seconds: 1.55, pose: poseIdle };
  const move = subject.group === 'Fighters' ? 'attack3' : subject.moves[1]!.id;
  return [stand, ...subject.stretches(move), ...(subject.group === 'Fighters' ? subject.stretches('win') : []),
    { ...stand, seconds: 0.65 }];
}

export class MotionReview {
  private readonly cast = new URLSearchParams(window.location.search).has('cast');
  private readonly subjects = this.cast ? [...SUBJECTS, ...buddies] : SUBJECTS;
  private yaw = 0;
  private viewAngle() {
    // The cast already turns fighters toward the lens. Companions use a side view.
    return this.subject.group === 'Buddies' ? -1.16 : this.subject.group === 'Bosses' ? -0.84 : -0.45;
  }
  private stacked = false;
  private paused = false;
  private readonly retry = document.createElement('button');
  private readonly pause = document.createElement('button');
  private studio = this.cast;
  private readonly plinth = new THREE.Group();
  private key?: THREE.DirectionalLight;
  private readonly gameKey = new THREE.Vector3();
  private readonly gameTarget = new THREE.Vector3();
  private gameIntensity = 1;
  private readonly studioRim = new THREE.DirectionalLight(0x83ccff, 3);

  private options(id: string): readonly LabLook[] {
    return this.cast ? [castLook(id)] : labLooksFor(id);
  }

  private addTurntable(bar: HTMLElement): void {
    this.panel.classList.add('cast-review');
    const button = (label: string, run: () => void) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = label;
      el.addEventListener('click', run);
      bar.appendChild(el);
      return el;
    };
    const cycle = (step: number) => {
      const n = this.subjects.length;
      this.pick(this.subjects[(this.subjects.indexOf(this.subject) + step + n) % n]!.id);
    };
    const previous = button('‹', () => cycle(-1));
    previous.setAttribute('aria-label', 'Previous character');
    this.fighterSelect.before(previous);
    button('›', () => cycle(1)).setAttribute('aria-label', 'Next character');
    this.pause.type = 'button';
    this.pause.textContent = 'PAUSE';
    bar.appendChild(this.pause);
    this.pause.addEventListener('click', () => {
      this.paused = !this.paused;
      this.pause.textContent = this.paused ? 'PLAY' : 'PAUSE';
    });
    const light = button('GAME LIGHT', () => {
      this.studio = !this.studio;
      light.textContent = this.studio ? 'GAME LIGHT' : 'STUDIO LIGHT';
      this.studioRim.visible = this.studio;
      this.scene.environmentIntensity = this.studio ? 0.23 : this.gameIntensity;
      if (this.key && !this.studio) {
        this.key.position.copy(this.gameKey);
        this.key.target.position.copy(this.gameTarget);
      }
      // Switching finishes rebuilds the rigs. Replay only the current cycle
      // so a paused jump or hit keeps its pose, including the blend into it.
      const cycle = this.script.reduce((sum, s) => sum + frames(s), REST_FRAMES);
      const at = this.frame % cycle;
      this.pick(this.subject.id);
      this.step(at);
    });
    button('TURN', () => { this.yaw += Math.PI / 4; });
    button('RESET VIEW', () => { this.yaw = 0; this.setCloseUp(false); });
    this.retry.type = 'button';
    this.retry.className = 'cast-retry';
    this.retry.hidden = true;
    this.retry.textContent = 'RETRY MODEL';
    this.retry.addEventListener('click', () => this.pick(this.subject.id));
    this.panel.appendChild(this.retry);
    this.canvas.setAttribute('aria-label', 'Drag to rotate both models');
    let start = 0;
    this.canvas.onpointerdown = event => {
      if (!event.isPrimary) return;
      start = event.clientX;
      this.canvas.setPointerCapture(event.pointerId);
    };
    this.canvas.onpointermove = event => {
      if (!event.isPrimary || !this.canvas.hasPointerCapture(event.pointerId)) return;
      this.yaw += (event.clientX - start) * 9 / this.canvas.clientWidth;
      start = event.clientX;
    };
  }

  private readonly panel = document.createElement('section');
  private readonly canvas = document.createElement('canvas');
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly fighterSelect = document.createElement('select');
  private readonly moveButtons = new Map<string, HTMLButtonElement>();
  private readonly moveBar = document.createElement('div');
  private readonly slowButton = document.createElement('button');
  private readonly stanceButton = document.createElement('button');
  private readonly closeButton = document.createElement('button');
  private readonly lookButton = document.createElement('button');
  /** The game's look beside the one awaiting sign-off, when the subject has one. */
  private newLook = false;
  /** Framed on the faces, for the expressions. */
  private closeUp = false;
  private readonly tags: HTMLSpanElement[] = [];
  private tagRow: HTMLDivElement | null = null;
  /** Looks still reading their model files, for `looksReady`. */
  private request = 0;
  private loads: Promise<unknown> = Promise.resolve();
  private stanceView: StanceView = 'both';
  private readonly note = document.createElement('p');
  private sides: Side[] = [];
  private readonly floor = new THREE.Mesh();
  private subject: Subject = SUBJECTS[0]!;
  private move = this.cast && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'highlight' : 'idle';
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
  /** Height the cameras look at. */
  private lookY = 1;
  private readonly facePoint = new THREE.Vector3();

  constructor() {
    this.panel.className = 'motion-review';
    this.panel.hidden = true;
    this.panel.setAttribute('aria-label', this.cast ? 'Compare character models' : 'Motion review');

    const bar = document.createElement('div');
    bar.className = 'motion-review-bar';
    const title = document.createElement('strong');
    title.textContent = this.cast ? 'CHARACTER LAB' : 'MOTION REVIEW';
    bar.appendChild(title);
    for (const group of new Set(this.subjects.map(s => s.group))) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = group.toUpperCase();
      for (const subject of this.subjects.filter(s => s.group === group)) {
        const option = document.createElement('option');
        option.value = subject.id;
        const looks = this.cast ? 0 : labLooksFor(subject.id).length;
        option.textContent = subject.name.toUpperCase() + (looks > 1 ? ' ★ NEW LOOKS' : looks ? ' ★ NEW LOOK' : '');
        optgroup.appendChild(option);
      }
      this.fighterSelect.appendChild(optgroup);
    }
    this.fighterSelect.setAttribute('aria-label', this.cast ? 'Character' : 'Who moves');
    this.fighterSelect.addEventListener('change', () => this.pick(this.fighterSelect.value));
    bar.appendChild(this.fighterSelect);
    if (this.cast) this.addTurntable(bar);
    this.slowButton.type = 'button';
    this.slowButton.textContent = 'SLOW';
    this.slowButton.setAttribute('aria-pressed', 'false');
    this.slowButton.addEventListener('click', () => this.setSlow(!this.slow));
    bar.appendChild(this.slowButton);
    this.stanceButton.type = 'button';
    this.stanceButton.setAttribute('aria-label', 'Stance');
    this.stanceButton.addEventListener('click', () =>
      this.setStance(STANCE_VIEWS[(STANCE_VIEWS.indexOf(this.stanceView) + 1) % STANCE_VIEWS.length]!));
    if (!this.cast) bar.appendChild(this.stanceButton);
    this.closeButton.type = 'button';
    this.closeButton.textContent = 'CLOSE-UP';
    this.closeButton.setAttribute('aria-pressed', 'false');
    this.closeButton.addEventListener('click', () => this.setCloseUp(!this.closeUp));
    bar.appendChild(this.closeButton);
    this.lookButton.type = 'button';
    this.lookButton.className = 'motion-review-new-look';
    this.lookButton.addEventListener('click', () => this.setNewLook(!this.newLook));
    if (!this.cast) bar.appendChild(this.lookButton);
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '◀ BACK TO LAB';
    close.dataset.back = '';
    close.addEventListener('click', () => this.close());
    bar.appendChild(close);

    this.moveBar.className = 'motion-review-moves';

    const tags = document.createElement('div');
    tags.className = 'motion-review-tags';
    this.tagRow = tags;
    for (let i = 0; i < 3; i += 1) {
      const tag = document.createElement('span');
      this.tags.push(tag);
      tags.appendChild(tag);
    }
    const asked = new URLSearchParams(window.location.search).get('stance');
    if (asked && (STANCE_VIEWS as readonly string[]).includes(asked)) this.stanceView = asked as StanceView;
    if (new URLSearchParams(window.location.search).has('close')) this.setCloseUp(true);
    this.newLook = this.cast || new URLSearchParams(window.location.search).has('newlook');
    this.showStance();

    this.note.className = 'motion-review-note';
    this.note.hidden = true;

    // A canvas sized against the grid directly can cover the move buttons
    // in WebKit. Give it a containing block exactly as tall as the middle row.
    const stage = document.createElement('div');
    stage.className = 'motion-review-stage';
    stage.appendChild(this.canvas);
    this.panel.prepend(bar, stage, tags, this.note, this.moveBar);
    document.body.appendChild(this.panel);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: this.cast });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(this.cast ? 0x233556 : ARENA_PRESENTATION ? 0x10223b : 0x8fd3ff);
    configurePresentationRenderer(this.renderer);
    addPresentationLights(this.scene);
    const floor = this.floor;
    floor.geometry = new THREE.BoxGeometry(SPREAD * 4.4, 0.2, 2.4);
    floor.material = new THREE.MeshToonMaterial({ color: ARENA_PRESENTATION ? 0x536b85 : 0x9fe098, gradientMap: toonRamp() });
    floor.position.y = -0.1;
    applyPresentation(floor, 'stage');
    if (this.cast) {
      addPresentationEnvironment(this.scene, this.renderer);
      this.gameIntensity = this.scene.environmentIntensity;
      this.scene.environmentIntensity = 0.23;
      const key = this.scene.getObjectByName(KEY_LIGHT_NAME);
      if (key instanceof THREE.DirectionalLight) {
        this.key = key;
        this.gameKey.copy(key.position);
        this.gameTarget.copy(key.target.position);
        key.shadow.bias = -0.00025;
        key.shadow.radius = 3;
        key.shadow.intensity = 0.74;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
      }
      this.renderer.setClearAlpha(0);
      this.studioRim.position.set(3, 3, -5);
      this.scene.add(this.studioRim);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.77, 0.8, 0.08, 80),
        new THREE.MeshStandardMaterial({color:0x23376b, roughness:0.53}));
      base.position.y = -0.041;
      base.receiveShadow = true;
      this.plinth.add(base);
      for (const radius of [0.69, 0.765]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.004, 6, 80),
          new THREE.MeshBasicMaterial({color:0x79caff}));
        rim.rotation.x = Math.PI / 2;
        this.plinth.add(rim);
      }
      this.scene.add(this.plinth);
      this.plinth.visible = false;
    }
    if (!this.cast) this.scene.add(floor);
    new ResizeObserver(() => {
      if (this.open) this.resize();
    }).observe(stage);
  }

  get isOpen(): boolean { return this.open; }

  /** Shows the panel (on the Lab's fighter, enemy or boss when it is one of the game's). */
  show(fighter?: string, move?: string): void {
    const starting = !this.open;
    this.open = true;
    this.panel.hidden = false;
    document.body.classList.add('motion-review-open');
    this.pick(fighter ?? this.subject.id);
    if (move && this.moveButtons.has(move)) this.play(move);
    this.resize();
    this.last = performance.now();
    if (starting) requestAnimationFrame(this.loop);
  }

  close(): void {
    if (this.cast) {
      const lab = new URL(location.href);
      lab.searchParams.delete('motion');
      lab.searchParams.delete('cast');
      lab.searchParams.delete('close');
      if (this.subject.group !== 'Fighters') lab.searchParams.delete('fighter');
      location.assign(lab.href);
      return;
    }
    this.open = false;
    this.panel.hidden = true;
    document.body.classList.remove('motion-review-open');
  }

  pick(id: string): void {
    const subject = this.subjects.find(s => s.id === id) ?? SUBJECTS[0]!;
    this.subject = subject;
    if (this.cast) {
      const url = new URL(location.href);
      url.searchParams.set('fighter', subject.id);
      history.replaceState(null, '', url);
    }
    this.retry.hidden = true;
    this.fighterSelect.value = subject.id;
    this.moveButtons.clear();
    this.moveBar.replaceChildren();
    if (this.cast) this.moveBar.scrollLeft = 0;
    const moves = this.cast ? [{ id: 'highlight', label: 'Show off' }, ...subject.moves] : subject.moves;
    for (const { id: move, label } of moves) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label.toUpperCase();
      button.addEventListener('click', () => {
        if (this.paused) this.pause.click();
        this.play(move);
      });
      this.moveButtons.set(move, button);
      this.moveBar.appendChild(button);
    }
    if (!this.moveButtons.has(this.move)) this.move = 'idle';
    for (const side of this.sides) side.rig.dispose();
    const look = subject.palette ? { ...subjectById(subject.id), palette: subject.palette } : subjectById(subject.id);
    const labLooks = this.options(subject.id);
    this.lookButton.hidden = labLooks.length === 0;
    // A look read from a model file joins its column once read: pick again then.
    const unread = this.newLook ? labLooks.filter(look => look.load && !look.loaded?.()) : [];
    const request = ++this.request;
    this.loads = Promise.resolve();
    if (unread.length) {
      this.loads = Promise.all(unread.map(look => look.load!())).then(() => {
        if (request === this.request && this.newLook) this.pick(subject.id);
      }, (error: unknown) => {
        if (request !== this.request) return;
        if (!this.cast) { console.error(error); return; }
        this.tags[1]!.textContent = 'COULD NOT LOAD';
        this.retry.hidden = false;
      });
    }
    if (this.key) {
      this.key.castShadow = this.studio;
      this.renderer.shadowMap.enabled = this.studio;
      const extent = subject.height * 0.98;
      const camera = this.key.shadow.camera;
      camera.top = camera.right = extent;
      camera.left = camera.bottom = -extent;
      camera.updateProjectionMatrix();
      this.key.shadow.normalBias = extent * 0.003;
    }
    const shown = labLooks.filter(look => !unread.includes(look));
    this.showStance(shown);
    // Columns from left to right: [old animation?, turned toward the camera?, the look awaiting sign-off?].
    const columns: readonly [boolean, boolean, LabLook | undefined][] = this.newLook && labLooks.length
      ? [[false, true, undefined], ...shown.map(look => [false, true, look] as [boolean, boolean, LabLook])]
      : this.stanceView === 'both' ? [[false, false, undefined], [false, true, undefined]]
      : this.stanceView === 'turned' ? [[true, true, undefined], [false, true, undefined]] : [[true, false, undefined], [false, false, undefined]];
    this.sides = columns.map(([legacy, turned, lookAsked]) => {
      const options = { legacy, stance: turned ? stanceTurn(look.family, look.id) : 0, look: lookAsked };
      const rig = this.studio ? new ApprovedRig(look, subject.height, options) : buildApprovedRig(look, subject.height, options);
      applyPresentation(rig.root, 'fighter');
      // Both sculptures share the same neutral studio lights, with no bloom pass.
      if (this.studio) rig.root.traverse(node => {
        if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial) {
          releaseLuminanceExclusion(node.material);
        }
      });
      rig.setFacing(1);
      rig.update(1);
      this.scene.add(rig.root);
      return { rig, legacy, look: lookAsked };
    });
    // A boss needs a wider floor (and depth to fall on); three columns need a longer one.
    const size = this.spread() / SPREAD;
    this.floor.visible = !this.cast;
    this.plinth.visible = this.cast;
    this.plinth.scale.setScalar(subject.height * (subject.id === 'magmaSlime' ? 1.02 : 0.81));
    this.floor.scale.set(size * Math.max(1, this.sides.length / 2), 1, Math.max(1, size * 0.8));
    this.play(this.move);
    this.resize();
  }

  play(move: string): void {
    if (!this.moveButtons.has(move)) return;
    this.move = move;
    this.script = this.cast && move === 'highlight' ? highlight(this.subject) : this.subject.stretches(move);
    if (this.cast) this.moveButtons.get(move)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (this.cast) this.frameCamera();
    this.frame = 0;
    for (const [id, button] of this.moveButtons) button.setAttribute('aria-pressed', String(id === move));
    // The defeat's name and length, as the fight's show reads them (defeatSeconds), then held still.
    const defeat = personaFor(this.subject.id).defeat;
    this.note.hidden = this.cast || move !== 'ko';
    this.note.textContent = `BEATEN: ${DEFEAT_WORDS[defeat].toUpperCase()} (${defeat.toUpperCase()}, ${defeatSeconds(this.subject.id).toFixed(1)} S, THEN HELD STILL)`;
    this.draw();
  }

  /** Switches what the two columns show (see `StanceView`), keeping who and which move. */
  setStance(view: StanceView): void {
    this.stanceView = view;
    this.showStance();
    if (this.sides.length > 0) this.pick(this.subject.id);
  }

  /** Shows the game's look beside the one awaiting sign-off (for a subject that has one), or the stance columns. */
  setNewLook(on: boolean): void {
    if (this.cast) return;
    this.newLook = on;
    const url = new URL(window.location.href);
    if (on) url.searchParams.set('newlook', '');
    else url.searchParams.delete('newlook');
    window.history.replaceState(null, '', url);
    this.showStance();
    if (this.sides.length > 0) this.pick(this.subject.id);
  }

  /** Resolves once every look the review asked for has read its model file (for scripted review). */
  looksReady(): Promise<void> {
    return this.loads.then(() => undefined);
  }

  private showStance(shown: readonly LabLook[] = this.options(this.subject.id).filter(look => !look.load || look.loaded?.())): void {
    this.stanceButton.textContent = STANCE_LABELS[this.stanceView];
    const looks = this.options(this.subject.id);
    const looking = this.newLook && looks.length > 0;
    const plural = looks.length > 1 ? 'S' : '';
    this.lookButton.textContent = looking ? `★ NEW LOOK${plural}: SHOWN` : `★ NEW LOOK${plural}`;
    this.lookButton.setAttribute('aria-pressed', String(looking));
    this.stanceButton.disabled = looking;
    const labels = this.cast ? ['ORIGINAL', shown.length ? 'NEW MODEL' : 'LOADING…'] : looking ? ['TODAY', ...shown.map(look => `${look.label ?? '★ NEW'}, NEEDS YOUR OK!`)]
      : this.stanceView === 'both' ? ['SIDE-ON', 'TURNED'] : ['OLD', 'NEW'];
    this.tags.forEach((tag, i) => {
      tag.textContent = labels[i] ?? '';
      tag.hidden = i >= labels.length;
      tag.classList.toggle('motion-review-tag-new', looking && i > 0);
    });
    this.tagRow?.classList.toggle('motion-review-tags-many', labels.length > 2);
  }

  /** Frames the camera on the two faces (the Faces move's view), or the whole bodies. */
  setCloseUp(on: boolean): void {
    this.closeUp = on;
    this.closeButton.setAttribute('aria-pressed', String(on));
    if (this.sides.length > 0) this.frameCamera();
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
    this.render();
  }

  private readonly loop = (now: number): void => {
    if (!this.open) return;
    requestAnimationFrame(this.loop);
    if (!this.paused) this.carry += Math.min(0.1, (now - this.last) / 1000) * (this.slow ? 0.25 : 1);
    this.last = now;
    while (this.carry >= FRAME) {
      this.carry -= FRAME;
      this.frame += 1;
      this.draw();
    }
    this.render();
  };

  /** Poses every rig at the current frame of the script, the fight's way. */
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
    const middle = (this.sides.length - 1) / 2;
    this.sides.forEach((side, index) => {
      side.rig.root.position.set((index - middle) * 2 * spread, this.rise, 0);
      side.rig.setFacing(stretch.facing ?? 1);
      side.rig.setPose(pose, blend);
      side.rig.update(FRAME);
    });
  }

  /** Half the gap between two neighbouring rigs: wider for a boss. */
  private spread(): number {
    return Math.max(SPREAD, this.subject.height * 0.85);
  }

  /**
   * Each column through its own camera straight in front of its body, as the
   * fight's camera sees a fighter: one camera in the middle would see the
   * left body from in front and the right one from behind.
   */
  private render(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2()).divideScalar(this.renderer.getPixelRatio());
    const count = this.cast ? 2 : Math.max(1, this.sides.length);
    const column = this.stacked ? size.x : size.x / count;
    const row = this.stacked ? size.y / count : size.y;
    if (this.cast && this.sides.length < 2) {
      this.renderer.setScissorTest(false);
      this.renderer.clear();
    }
    this.renderer.setScissorTest(true);
    this.sides.forEach((side, index) => {
      const x = side.rig.root.position.x;
      const angle = side.rig.root.rotation.y;
      if (this.cast) side.rig.root.rotation.y += this.viewAngle() + this.yaw;
      this.plinth.position.x = x;
      if (this.key && this.studio) {
        this.key.target.position.set(x, this.lookY, 0);
        this.key.position.set(x - 8, this.lookY + 12, 9);
      }
      const left = this.stacked ? 0 : index * column;
      const bottom = this.stacked ? (count - index - 1) * row : 0;
      this.renderer.setViewport(left, bottom, column, row);
      this.renderer.setScissor(left, bottom, column, row);
      if (this.closeUp) {
        // The close-up follows the face wherever the move takes it (a tumble, a fall).
        const face = side.rig.facePoint(this.facePoint);
        this.camera.position.set(face.x, face.y, face.z + this.distance);
        this.camera.lookAt(face);
      } else {
        this.camera.position.x = x;
        this.camera.lookAt(x, this.lookY, 0);
      }
      // Each column shows its own body only: a long reach would poke into the next one.
      for (const other of this.sides) other.rig.root.visible = other === side;
      this.renderer.render(this.scene, this.camera);
      side.rig.root.rotation.y = angle;
    });
    for (const side of this.sides) side.rig.root.visible = true;
    this.renderer.setScissorTest(false);
  }

  private frameCamera(): void {
    const height = this.subject.height;
    const aspect = Math.max(0.25, this.camera.aspect);
    // Fit one body in its column, with room for a flailing arm above.
    const widths: Record<string, number> = { miniEagle: 2.32, giantEagle: this.move === 'idle' ? 1.16 : 2.05,
      giantGhost: 1.57, zapDrone: 1.96, magmaSlime: 1.65, lavaGolem: 1.29 };
    const bodyWidth = this.cast ? widths[this.subject.id] ?? 1.08 : 1.5;
    const width = height * (this.closeUp ? 0.9 : bodyWidth);
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const tall = height * (this.closeUp ? 0.7 : this.cast && this.move === 'idle' ? 1.42
      : this.cast && this.move === 'highlight' && this.subject.group !== 'Bosses' ? 1.55 : 1.8);
    this.distance = Math.max(tall / 2 / Math.tan(fov / 2), width / 2 / Math.tan(fov / 2) / aspect) * 1.05;
    this.aimCamera();
  }

  private aimCamera(): void {
    const height = this.subject.height;
    // The close-up aims at the face each frame instead (`render`).
    const y = height * (this.cast ? 0.55 : 0.62) + this.rise * (this.cast ? 1 : 0.85);
    this.camera.position.set(0, y + height * 0.12, this.distance);
    this.lookY = y;
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    this.renderer.setSize(w, h, false);
    this.stacked = this.cast && w < h;
    this.panel.classList.toggle('cast-stacked', this.stacked);
    this.camera.aspect = this.stacked ? w * 2 / h : w / Math.max(2, this.sides.length) / h;
    this.camera.updateProjectionMatrix();
    this.frameCamera();
  }
}

function frames(stretch: Stretch): number {
  return Math.max(1, Math.round(stretch.seconds / FRAME));
}
