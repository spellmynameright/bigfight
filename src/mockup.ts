/**
 * Character Lab — design-review page (mockup.html). Shows candidate character
 * directions side by side and plays the game's REAL attack animations on
 * them. Not linked from the game; exists for design sign-off.
 */
import * as THREE from 'three';
import { CHARACTERS } from './data/characters';
import { WEAPONS } from './data/weapons';
import { toonRamp } from './render/toon';
import { poseAttack, poseFightStance, poseRun, type Pose } from './rigs/poses';
import { PedestalRoom } from './mockup/PedestalRoom';
import { MotionReview } from './mockup/motionReview';
import { labLooksFor } from './mockup/styles/labLooks';
import { ALL_CHARS, LAB_HEIGHT, LabRig, type CharId } from './mockup/rigs';
import { addHeroLight } from './render/heroLight';
import { castLight } from './render/castFinish';
import { ARENA_PRESENTATION, addPresentationLights, applyPresentation, configurePresentationRenderer } from './render/presentation';
import './mockup/presentation.css';

document.documentElement.classList.add('presentation-lab');
document.documentElement.classList.toggle('arena-lab', ARENA_PRESENTATION);

const canvas = document.getElementById('lab') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(ARENA_PRESENTATION ? 0x10223b : 0x8fd3ff);
configurePresentationRenderer(renderer);

const scene = new THREE.Scene();
if (ARENA_PRESENTATION) {
  const studio = addHeroLight(scene, renderer);
  scene.environmentIntensity = 0.25;
  const key = studio.lights.children.find(node => node instanceof THREE.DirectionalLight);
  if (key instanceof THREE.DirectionalLight) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    key.position.set(-5, 8, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, bottom: -2.6, top: 2.6 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.009;
    key.shadow.bias = -0.0003;
    key.shadow.radius = 3;
    key.shadow.intensity = 0.61;
  }
  renderer.setClearAlpha(0);
} else addPresentationLights(scene);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
camera.position.set(0, 1.2, 7);
camera.lookAt(0, 0.9, 0);

// Ground disc so scale reads.
const ground = new THREE.Mesh(
  new THREE.CylinderGeometry(1.34, 1.42, 0.14, 80),
  new THREE.MeshToonMaterial({ color: ARENA_PRESENTATION ? 0x283869 : 0x9fe098, gradientMap: toonRamp() }),
);
ground.position.y = -0.07;
ground.receiveShadow = true;
if (ARENA_PRESENTATION) {
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1.31, 0.009, 8, 96),
    new THREE.MeshBasicMaterial({ color: 0x90c8f8, toneMapped: false }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.073;
  const inner = rim.clone();
  inner.scale.setScalar(0.91);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.38, 0.08, 80),
    new THREE.MeshStandardMaterial({ color: 0x111d42, metalness: 0.42, roughness: 0.38 }));
  foot.position.y = -0.11;
  ground.add(rim, inner, foot);
  ground.scale.set(0.90, 1, 0.77);
  applyPresentation(ground, 'stage');
}
scene.add(ground);

// The online flow shares one visual language: a lit solo pedestal for fighter
// and weapon selection, then four matching pedestals in the waiting arena.
const selectionPedestal = new THREE.Group();
const selectionBase = new THREE.Mesh(
  new THREE.CylinderGeometry(1.35, 1.48, 0.22, 36),
  new THREE.MeshToonMaterial({ color: 0xdaf3ff, gradientMap: toonRamp() }),
);
selectionBase.position.y = -0.11;
selectionPedestal.add(selectionBase);
const selectionRing = new THREE.Mesh(
  new THREE.TorusGeometry(1.18, 0.07, 8, 36),
  new THREE.MeshBasicMaterial({ color: 0x1a9fe8 }),
);
selectionRing.rotation.x = Math.PI / 2;
selectionRing.position.y = 0.02;
selectionPedestal.add(selectionRing);
selectionPedestal.visible = false;
applyPresentation(selectionPedestal, 'stage');
scene.add(selectionPedestal);

const waitingColors = [0x1a9fe8, 0xff5a8a, 0xffc93e, 0x4ec95c] as const;
const pedestalRoom = new PedestalRoom(scene, waitingColors);

function showLobbyScene(mode: 'browser' | 'select' | 'waiting' | 'lab'): void {
  ground.visible = mode === 'lab';
  camera.clearViewOffset();
  selectionPedestal.visible = mode === 'select';
  pedestalRoom.setVisible(mode === 'waiting');
  wrap.visible = mode === 'select' || mode === 'lab';
  if (mode !== 'waiting') {
    camera.position.set(0, 1.2, 7);
    camera.lookAt(0, 0.9, 0);
    if (mode === 'lab') frameSolo();
  }
}

function resize(): void {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = Math.max(1, innerWidth) / Math.max(1, innerHeight);
  camera.updateProjectionMatrix();
  if (ground.visible) frameSolo();
}

function frameSolo(): void {
  const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
  const rail = h <= 500 && w >= 520;
  const top = document.querySelector('.lab-presentation')?.getBoundingClientRect().bottom ?? 58;
  const cap = rail ? top : document.getElementById('label')!.getBoundingClientRect().bottom;
  const bottom = rail ? h : document.getElementById('characterBottom')!.getBoundingClientRect().top;
  const room = Math.max(1, bottom - cap);
  // Leave room for Shade's outstretched blades as the model turns on narrow phones.
  const widthLimit = chr === 'shade' ? 0.74 : 0.89;
  const pixels = Math.min(room * 0.75, w * (rail ? 0.39 : widthLimit));
  const distance = LAB_HEIGHT * h / (2 * pixels * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  const middle = cap + room * (rail ? 0.447 : 0.47);
  if (ARENA_PRESENTATION) {
    const width = Math.min(0.9, w * 0.7 / pixels);
    ground.scale.set(width, rail ? 0.78 : 1, rail ? 0.66 : width * 0.85);
  }
  camera.position.set(0, LAB_HEIGHT * 0.63, distance);
  camera.lookAt(0, LAB_HEIGHT * 0.5, 0);
  camera.setViewOffset(w, h, 0, h / 2 - middle, w, h);
  canvas.style.setProperty('--spot', middle + 'px');
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const initialFighter = new URLSearchParams(window.location.search).get('fighter');
let chr: CharId = ALL_CHARS.includes(initialFighter as CharId) ? initialFighter as CharId : 'volt';
let rig: LabRig | null = null;
const wrap = new THREE.Group();
scene.add(wrap);
resize();
window.addEventListener('resize', resize);

let t = 0;
let running = false;
let spinning = false;
let viewTurn = 0;
let dancingUntil = 0;
let attackQueue: { poseId: string; duration: number }[] = [];
let attackPhase = 0;

const label = document.getElementById('label')!;

const presentationBar = document.createElement('nav');
presentationBar.className = 'lab-presentation';
presentationBar.setAttribute('aria-label', 'Visual preview');
const presentationTitle = document.createElement('span');
presentationTitle.className = 'lab-presentation-title';
presentationTitle.textContent = 'CHARACTER LAB';
presentationBar.appendChild(presentationTitle);
const lookLinks: { link: HTMLAnchorElement; look: string }[] = [];
for (const [look, title] of [['classic', 'Current look'], ['arena', 'Arena look']] as const) {
  const link = document.createElement('a');
  link.textContent = title;
  const active = ARENA_PRESENTATION ? look === 'arena' : look === 'classic';
  if (active) link.setAttribute('aria-current', 'page');
  presentationBar.appendChild(link);
  lookLinks.push({ link, look });
}
const playLink = document.createElement('a');
playLink.className = 'lab-play-preview';
playLink.textContent = 'PLAY ARENA PREVIEW';
const playURL = new URL(import.meta.env.BASE_URL, window.location.origin);
playURL.searchParams.set('look', 'arena');
playLink.href = playURL.href;
presentationBar.appendChild(playLink);
// Old animation beside new on the game's own rigs, for sign-off.
let motionReview: MotionReview | null = null;
function openMotionReview(move?: string): MotionReview {
  const first = !motionReview;
  motionReview ??= new MotionReview();
  motionReview.show(first && new URLSearchParams(location.search).has('cast') ? initialFighter ?? chr : chr, move);
  const back = document.querySelector<HTMLButtonElement>('.motion-review-bar button[data-back]');
  if (first && back && !new URLSearchParams(location.search).has('cast')) {
    const twin = document.createElement('button');
    twin.type = 'button';
    back.before(twin);
    addColourButton(twin);
    syncColours();
  }
  return motionReview;
}
// Looks awaiting sign-off (Volt's two NEW looks): the motion review shows them beside today's.
const newLookLink = document.createElement('a');
newLookLink.className = 'lab-new-look';
newLookLink.textContent = '★ NEW VOLT LOOKS';
newLookLink.href = '?motion&fighter=volt&newlook';
newLookLink.addEventListener('click', (event) => {
  event.preventDefault();
  chr = 'volt';
  syncChrSelect();
  show();
  openMotionReview().setNewLook(true);
});
const motionLink = document.createElement('a');
motionLink.textContent = 'MOTION REVIEW';
motionLink.href = '?motion';
motionLink.addEventListener('click', (event) => {
  event.preventDefault();
  openMotionReview();
});
presentationBar.appendChild(motionLink);
const castLink = document.createElement('a');
castLink.textContent = 'NEW MODELS';
presentationTitle.after(castLink);
presentationBar.appendChild(newLookLink);
const galleryLink = document.createElement('a');
galleryLink.textContent = 'ASSET GALLERY';
galleryLink.href = `${import.meta.env.BASE_URL}assets.html?look=${ARENA_PRESENTATION ? 'arena' : 'classic'}`;
presentationBar.appendChild(galleryLink);
document.body.appendChild(presentationBar);

function syncReviewLinks(): void {
  const currentURL = new URL(window.location.href);
  currentURL.searchParams.set('fighter', chr);
  const models = new URL(currentURL);
  models.searchParams.set('motion', '');
  models.searchParams.set('cast', '');
  models.searchParams.delete('look');
  castLink.href = models.href;
  window.history.replaceState(null, '', currentURL);
  for (const { link, look } of lookLinks) {
    const url = new URL(currentURL);
    url.searchParams.set('look', look);
    link.href = url.href;
  }
}

/** New fighters awaiting family sign-off in the Lab (not yet reviewed). */
const NEW_CHARS: readonly CharId[] = ['rex', 'frost'];

function labelFor(id: CharId): string {
  const def = CHARACTERS.find((c) => c.id === id);
  const name = (def?.name ?? id).toUpperCase();
  const flair = NEW_CHARS.includes(id) ? ' · ★ NEW — NEEDS YOUR OK!'
    : labLooksFor(id).length > 1 ? ` · ★ ${labLooksFor(id).length} NEW LOOKS, NEED YOUR OK! (MOTION REVIEW)`
    : labLooksFor(id).length ? ' · ★ NEW LOOK, NEEDS YOUR OK! (MOTION REVIEW)' : '';
  if (id === 'comet') return `${name} · SPACE CADET · SIGNATURE PREVIEW: METEOR DIVE`;
  return def ? `${name} · ${def.tagline.toUpperCase()}${flair}` : name;
}

function show(): void {
  rig?.dispose();
  rig = new LabRig(chr, () => {
    label.textContent = 'Showing the original Volt. Reload to retry.';
  });
  wrap.clear();
  wrap.add(rig.root);
  viewTurn = 0;
  wrap.rotation.y = -0.46;
  attackQueue = [];
  label.textContent = labelFor(chr);
  if (ground.visible) frameSolo();
  syncReviewLinks();
}
show();
const layout = new ResizeObserver(() => { if (ground.visible) frameSolo(); });
layout.observe(label);
layout.observe(document.getElementById('characterBottom')!);

// ---------------------------------------------------------------------------
// The dropdown selects a fighter for both the stage and motion review.
// ---------------------------------------------------------------------------
const chrSelect = document.getElementById('chrSelect') as HTMLSelectElement;
for (const id of ALL_CHARS) {
  const opt = document.createElement('option');
  const def = CHARACTERS.find((c) => c.id === id);
  opt.value = id;
  opt.textContent = (def?.name ?? id).toUpperCase() + (NEW_CHARS.includes(id) ? ' ★ NEW' : labLooksFor(id).length > 1 ? ' ★ NEW LOOKS' : labLooksFor(id).length ? ' ★ NEW LOOK' : '');
  chrSelect.appendChild(opt);
}
function syncChrSelect(): void {
  chrSelect.value = chr;
}
chrSelect.addEventListener('change', () => {
  chr = (chrSelect.value as CharId) ?? 'volt';
  show();
});
syncChrSelect();

// Colours, for the family to choose: the game's own ("as now") or the builder's numbers ("bolder"), both with the
// same shading. One shared setting: the motion review, which shows the game's own fighters, gets a twin of the
// button in its own bar.
const colourBtn = document.getElementById('colourBtn') as HTMLButtonElement;
const colourButtons: HTMLButtonElement[] = [];
let bolder = new URLSearchParams(window.location.search).get('colours') === 'bolder';
function syncColours(): void {
  castLight.castWash.value = bolder ? 0 : 1;
  for (const button of colourButtons) {
    button.textContent = bolder ? 'COLOURS: BOLDER' : 'COLOURS: AS NOW';
    button.setAttribute('aria-pressed', String(bolder));
    button.classList.toggle('on', bolder);
  }
  const url = new URL(window.location.href);
  if (bolder) url.searchParams.set('colours', 'bolder');
  else url.searchParams.delete('colours');
  window.history.replaceState(null, '', url);
  syncReviewLinks();
}
function addColourButton(button: HTMLButtonElement): void {
  button.hidden = !ARENA_PRESENTATION;
  button.addEventListener('click', () => {
    bolder = !bolder;
    syncColours();
  });
  colourButtons.push(button);
}
addColourButton(colourBtn);
syncColours();

// ---------------------------------------------------------------------------
// Online lobby review — interaction-only design mockup, not live networking.
// ---------------------------------------------------------------------------
const lobbyReview = document.getElementById('lobbyReview')!;
const roomBrowser = document.getElementById('roomBrowser')!;
const fighterSelect = document.getElementById('fighterSelect')!;
const weaponSelect = document.getElementById('weaponSelect')!;
const waitingRoom = document.getElementById('waitingRoom')!;
const resultOverlay = document.getElementById('resultOverlay')!;
const lobbyTitle = document.getElementById('lobbyTitle')!;
const connectionChip = document.getElementById('connectionChip')!;
const lobbyFighter = document.getElementById('lobbyFighter')!;
const weaponFighter = document.getElementById('weaponFighter')!;
const waitingFighter = document.getElementById('waitingFighter')!;
const waitingWeapon = document.getElementById('waitingWeapon')!;
const fighterValue = document.getElementById('fighterValue')!;
const weaponValue = document.getElementById('weaponValue')!;
const youPick = document.getElementById('youPick')!;
const youStatus = document.getElementById('youStatus')!;
const youCard = document.getElementById('youCard')!;
const waitingReadyBtn = document.getElementById('waitingReadyBtn')!;
const startBtn = document.getElementById('startBtn') as HTMLButtonElement;
const arenaPlates = [...document.querySelectorAll<HTMLElement>('.arena-plate')];
const lobbyCharacters: readonly CharId[] = ALL_CHARS;
let lobbyWeaponIndex = 0;
let lobbyReady = false;
let lobbyHost = true;
let lobbyRoomName = 'Open Game';
let lobbyPrivate = false;

function openLobbyBrowser(): void {
  document.body.classList.add('lobby-mode');
  lobbyReview.hidden = false;
  roomBrowser.hidden = false;
  fighterSelect.hidden = true;
  weaponSelect.hidden = true;
  waitingRoom.hidden = true;
  resultOverlay.hidden = true;
  lobbyTitle.textContent = 'ONLINE FIGHTS';
  connectionChip.innerHTML = '<span class="dot"></span> DALLAS · 28 MS';
  showLobbyScene('browser');
}

function closeLobbyReview(): void {
  document.body.classList.remove('lobby-mode');
  lobbyReview.hidden = true;
  resultOverlay.hidden = true;
  rig?.equipWeapon(null);
  showLobbyScene('lab');
}

function enterRoom(name: string, isHost: boolean, isPrivate = false): void {
  lobbyHost = isHost;
  lobbyRoomName = name;
  lobbyPrivate = isPrivate;
  lobbyReady = false;
  show();
  syncChrSelect();
  roomBrowser.hidden = true;
  fighterSelect.hidden = false;
  weaponSelect.hidden = true;
  waitingRoom.hidden = true;
  resultOverlay.hidden = true;
  lobbyTitle.textContent = name.toUpperCase();
  connectionChip.innerHTML = `<span class="dot"></span> ${isPrivate ? 'PRIVATE · CODE BCDX' : 'DIRECT · 24 MS'}`;
  youCard.querySelector('.arena-plate-top')!.textContent = isHost ? 'P1 · HOST' : 'P1';
  startBtn.hidden = !isHost;
  syncLobbyLoadout();
  showLobbyScene('select');
}

function syncLobbyLoadout(): void {
  const weapon = WEAPONS[lobbyWeaponIndex] ?? WEAPONS[0]!;
  const name = chr.toUpperCase();
  lobbyFighter.textContent = name;
  weaponFighter.textContent = name;
  waitingFighter.textContent = name;
  waitingWeapon.textContent = weapon.name.toUpperCase();
  fighterValue.textContent = name;
  weaponValue.textContent = weapon.name.toUpperCase();
  youPick.textContent = `${name} · ${weapon.name.toUpperCase()}`;
  youStatus.textContent = lobbyReady ? 'READY' : 'NOT READY';
  youStatus.hidden = !lobbyReady;
  waitingReadyBtn.textContent = lobbyReady ? 'NOT READY' : 'READY UP';
  waitingReadyBtn.classList.toggle('on', lobbyReady);
  startBtn.disabled = lobbyHost && !lobbyReady;
}

function showWaitingRoom(): void {
  lobbyReady = true;
  fighterSelect.hidden = true;
  weaponSelect.hidden = true;
  waitingRoom.hidden = false;
  lobbyTitle.textContent = 'BATTLE LOBBY';
  connectionChip.innerHTML = `<span class="dot"></span> ${lobbyPrivate ? 'ROOM BCDX' : 'DIRECT · 24 MS'}`;
  pedestalRoom.setFighter(0, chr);
  pedestalRoom.setFighter(1, 'kaze');
  pedestalRoom.setFighter(2, null);
  pedestalRoom.setFighter(3, null);
  pedestalRoom.setWeapon(0, WEAPONS[lobbyWeaponIndex]?.id ?? 'rustyPistol');
  pedestalRoom.setWeapon(1, 'practiceSword');
  pedestalRoom.setWeapon(2, null);
  pedestalRoom.setWeapon(3, null);
  pedestalRoom.setReady(0, true);
  pedestalRoom.setReady(1, true);
  pedestalRoom.setLocal(0);
  showLobbyScene('waiting');
  pedestalRoom.startFlyIn(camera);
  syncLobbyLoadout();
}

function showFighterSelect(): void {
  lobbyReady = false;
  waitingRoom.hidden = true;
  weaponSelect.hidden = true;
  fighterSelect.hidden = false;
  resultOverlay.hidden = true;
  lobbyTitle.textContent = lobbyRoomName.toUpperCase();
  connectionChip.innerHTML = `<span class="dot"></span> ${lobbyPrivate ? 'PRIVATE · CODE BCDX' : 'DIRECT · 24 MS'}`;
  rig?.equipWeapon(null);
  showLobbyScene('select');
  syncLobbyLoadout();
}

function showWeaponSelect(): void {
  lobbyReady = false;
  waitingRoom.hidden = true;
  fighterSelect.hidden = true;
  weaponSelect.hidden = false;
  resultOverlay.hidden = true;
  lobbyTitle.textContent = lobbyRoomName.toUpperCase();
  rig?.equipWeapon(WEAPONS[lobbyWeaponIndex] ?? WEAPONS[0]!);
  showLobbyScene('select');
  syncLobbyLoadout();
}

function cycleLobbyFighter(direction: -1 | 1): void {
  const current = Math.max(0, lobbyCharacters.indexOf(chr));
  chr = lobbyCharacters[(current + direction + lobbyCharacters.length) % lobbyCharacters.length] ?? 'volt';
  show();
  syncChrSelect();
  lobbyReady = false;
  syncLobbyLoadout();
}

function cycleLobbyWeapon(direction: -1 | 1): void {
  lobbyWeaponIndex = (lobbyWeaponIndex + direction + WEAPONS.length) % WEAPONS.length;
  lobbyReady = false;
  rig?.equipWeapon(WEAPONS[lobbyWeaponIndex] ?? WEAPONS[0]!);
  syncLobbyLoadout();
}

document.getElementById('lobbyBtn')!.addEventListener('click', openLobbyBrowser);
document.getElementById('lobbyBack')!.addEventListener('click', () => {
  if (!waitingRoom.hidden) showWeaponSelect();
  else if (!weaponSelect.hidden) showFighterSelect();
  else if (!fighterSelect.hidden) openLobbyBrowser();
  else closeLobbyReview();
});
document.querySelectorAll<HTMLElement>('[data-room]').forEach((row) => {
  row.addEventListener('click', () => enterRoom(row.dataset.room ?? 'Open Game', false));
});
document.getElementById('quickJoin')!.addEventListener('click', () => enterRoom("Ryder's Rooftop", false));
document.getElementById('joinCode')!.addEventListener('click', () => enterRoom('Private Fight', false, true));
document.getElementById('hostPublic')!.addEventListener('click', () => enterRoom('Your Open Game', true));
document.getElementById('hostPrivate')!.addEventListener('click', () => enterRoom('Your Private Game', true, true));
document.getElementById('fighterPrev')!.addEventListener('click', () => cycleLobbyFighter(-1));
document.getElementById('fighterNext')!.addEventListener('click', () => cycleLobbyFighter(1));
document.getElementById('toWeaponBtn')!.addEventListener('click', showWeaponSelect);
document.getElementById('weaponPrev')!.addEventListener('click', () => cycleLobbyWeapon(-1));
document.getElementById('weaponNext')!.addEventListener('click', () => cycleLobbyWeapon(1));
document.getElementById('weaponBackBtn')!.addEventListener('click', showFighterSelect);
document.getElementById('lockInBtn')!.addEventListener('click', showWaitingRoom);
document.getElementById('danceBtn')!.addEventListener('click', () => pedestalRoom.playDance(0));
waitingReadyBtn.addEventListener('click', () => {
  lobbyReady = !lobbyReady;
  pedestalRoom.setReady(0, lobbyReady);
  syncLobbyLoadout();
});
document.getElementById('changePickBtn')!.addEventListener('click', showFighterSelect);
startBtn.addEventListener('click', () => { if (!startBtn.disabled) resultOverlay.hidden = false; });
document.getElementById('testResults')!.addEventListener('click', () => { resultOverlay.hidden = false; });
document.getElementById('sameRoom')!.addEventListener('click', () => {
  resultOverlay.hidden = true;
  lobbyReady = false;
  waitingRoom.hidden = false;
  fighterSelect.hidden = true;
  weaponSelect.hidden = true;
  lobbyTitle.textContent = 'BATTLE LOBBY';
  pedestalRoom.setFighter(0, chr);
  pedestalRoom.setFighter(1, 'kaze');
  pedestalRoom.setWeapon(0, WEAPONS[lobbyWeaponIndex]?.id ?? 'rustyPistol');
  pedestalRoom.setWeapon(1, 'practiceSword');
  pedestalRoom.setReady(0, false);
  pedestalRoom.setReady(1, true);
  pedestalRoom.setLocal(0);
  showLobbyScene('waiting');
  pedestalRoom.startFlyIn(camera);
  syncLobbyLoadout();
});

// Each character's REAL game combo (kaze/blaze/shade/rex kick on hit 2;
// kaze/shade spin finishers, grim/titan/frost slams, rex tail-spin, nova uppercut).
const HIT2: Record<CharId, string> = {
  volt: 'jab2', kaze: 'kick', grim: 'jab2', ace: 'jab2',
  blaze: 'kick', nova: 'jab2', shade: 'kick', titan: 'jab2', comet: 'jab2',
  rex: 'kick', frost: 'jab2',
};
const FINISHERS: Record<CharId, string> = {
  volt: 'finisher', kaze: 'spin', grim: 'slam', ace: 'finisher',
  blaze: 'finisher', nova: 'uppercut', shade: 'spin', titan: 'slam', comet: 'finisher',
  rex: 'spin', frost: 'slam',
};
const SIGNATURES: Record<CharId, string> = {
  volt: 'uppercut', kaze: 'shoot', grim: 'slam', ace: 'shoot',
  blaze: 'uppercut', nova: 'uppercut', shade: 'spin', titan: 'slam', comet: 'cometMeteor',
  rex: 'spin', frost: 'slam',
};
document.getElementById('jab')!.addEventListener('click', () => {
  attackQueue = [
    { poseId: 'jab1', duration: 0.3 },
    { poseId: HIT2[chr], duration: HIT2[chr] === 'kick' ? 0.4 : 0.3 },
    { poseId: FINISHERS[chr], duration: FINISHERS[chr] === 'spin' ? 0.55 : 0.45 },
  ];
  attackPhase = 0;
});
document.getElementById('weapon')!.addEventListener('click', () => {
  attackQueue = [{ poseId: chr === 'grim' || chr === 'titan' || chr === 'frost' ? 'slam' : 'slash', duration: 0.6 }];
  attackPhase = 0;
});
document.getElementById('signature')!.addEventListener('click', () => {
  attackQueue = [{ poseId: SIGNATURES[chr], duration: chr === 'comet' ? 0.8 : 0.65 }];
  attackPhase = 0;
});
document.getElementById('run')!.addEventListener('click', function (this: HTMLElement) {
  running = !running;
  this.classList.toggle('on', running);
});
document.getElementById('spinBtn')!.addEventListener('click', function (this: HTMLElement) {
  spinning = !spinning;
  if (!spinning) viewTurn = 0;
  this.classList.toggle('on', spinning);
});

for (const surface of [canvas, lobbyReview]) {
  let startX = 0;
  surface.addEventListener('pointerdown', event => {
    if (!event.isPrimary || !wrap.visible || (event.target as Element).closest('button,select,input')) return;
    surface.setPointerCapture(event.pointerId);
    startX = event.clientX;
    spinning = false;
    document.getElementById('spinBtn')!.classList.remove('on');
  });
  surface.addEventListener('pointermove', event => {
    if (!surface.hasPointerCapture(event.pointerId)) return;
    viewTurn += (event.clientX - startX) * 8 / surface.clientWidth;
    startX = event.clientX;
  });
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
let last = performance.now();
// Manual stepping for design review from an occluded window (rAF pauses).
(window as unknown as { lab: { step: (n?: number) => void; pick: (c: CharId) => void; attack: () => void; signature: () => void; motion: (move?: string) => MotionReview; newLook: (on?: boolean) => MotionReview } }).lab = {
  step: (n = 1) => { for (let i = 0; i < n; i += 1) tick(1 / 60); renderer.render(scene, camera); },
  pick: (c) => { chr = c; syncChrSelect(); show(); },
  attack: () => document.getElementById('jab')!.click(),
  signature: () => document.getElementById('signature')!.click(),
  motion: (move) => openMotionReview(move),
  newLook: (on = true) => { const review = openMotionReview(); review.setNewLook(on); return review; },
};
const motionParam = new URLSearchParams(window.location.search).get('motion');
if (motionParam !== null) openMotionReview(motionParam || undefined);

function tick(dt: number): void {
  t += dt;
  if (!rig) return;

  let pose: Pose;
  if (attackQueue.length > 0) {
    const current = attackQueue[0]!;
    attackPhase += dt / current.duration;
    if (attackPhase >= 1) {
      attackQueue.shift();
      attackPhase = 0;
      pose = poseFightStance(t);
    } else {
      pose = current.poseId === 'cometMeteor'
        ? poseCometMeteor(attackPhase)
        : poseAttack(current.poseId, attackPhase);
    }
  } else if (t < dancingUntil) {
    pose = poseDancePreview(t);
  } else if (running) {
    pose = poseRun(t, 0.9);
  } else {
    pose = poseFightStance(t);
  }
  const blend = 1 - Math.exp(-(attackQueue.length > 0 ? 55 : 16) * dt);
  rig.setPose(pose, blend);
  rig.update(dt);

  pedestalRoom.update(camera, dt);
  if (!waitingRoom.hidden) {
    for (let slot = 0; slot < arenaPlates.length; slot += 1) {
      const plate = arenaPlates[slot];
      if (!plate) continue;
      const pos = pedestalRoom.nameplateScreenPos(slot, camera);
      plate.style.left = `${pos.x * 100}%`;
      plate.style.top = `${pos.y * 100}%`;
    }
  }

  if (spinning) viewTurn += dt * 1.2;
  wrap.rotation.y = -0.46 + viewTurn + Math.sin(t * 0.4) * 0.07;
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (motionReview?.isOpen) return;
  tick(dt);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

/** Review-only Meteor Dive animation; this does not add an ability to the game. */
function poseCometMeteor(phase: number): Pose {
  if (phase < 0.32) {
    const gather = phase / 0.32;
    return {
      torso: { z: 0.25 * gather },
      head: { z: 0.18 * gather },
      armL: { z: 2.15 * gather, x: 0.24 * gather },
      armR: { z: 2.15 * gather, x: -0.24 * gather },
      foreArmL: { z: 0.35 * gather },
      foreArmR: { z: 0.35 * gather },
      legL: { z: 0.3 * gather },
      legR: { z: 0.3 * gather },
      shinL: { z: -0.45 * gather },
      shinR: { z: -0.45 * gather },
    };
  }
  const dive = Math.min(1, (phase - 0.32) / 0.22);
  return {
    root: { z: -0.12 * dive },
    torso: { z: 0.25 - 0.34 * dive },
    head: { z: 0.18 - 0.48 * dive },
    armL: { z: 2.15 + 0.55 * dive, x: 0.24 - 0.08 * dive },
    armR: { z: 2.15 + 0.55 * dive, x: -0.24 + 0.08 * dive },
    foreArmL: { z: 0.35 - 0.25 * dive },
    foreArmR: { z: 0.35 - 0.25 * dive },
    legL: { z: 0.3 - 0.44 * dive },
    legR: { z: 0.3 - 0.44 * dive },
    shinL: { z: -0.45 + 0.53 * dive },
    shinR: { z: -0.45 + 0.53 * dive },
  };
}

/** Review-only lobby dance. Approved dances will be ported character by character. */
function poseDancePreview(time: number): Pose {
  const beat = Math.sin(time * 9);
  const side = Math.sin(time * 4.5);
  return {
    root: { z: Math.abs(beat) * -0.09 },
    hips: { x: side * 0.32, z: -beat * 0.08 },
    torso: { x: -side * 0.26, z: beat * 0.12 },
    head: { x: side * 0.18, z: -beat * 0.08 },
    armL: { x: 0.35 + side * 0.4, z: 1.4 + beat * 0.45 },
    armR: { x: -0.35 + side * 0.4, z: 1.4 - beat * 0.45 },
    foreArmL: { z: 0.5 },
    foreArmR: { z: 0.5 },
    legL: { x: side * 0.15, z: beat * 0.28 },
    legR: { x: side * 0.15, z: -beat * 0.28 },
    shinL: { z: -Math.max(0, beat) * 0.35 },
    shinR: { z: -Math.max(0, -beat) * 0.35 },
  };
}
