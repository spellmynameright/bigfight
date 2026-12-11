import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

// Weapon models paint a glow on a 2D canvas; the test runner has no DOM.
const fakeContext = { createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }),
  fillRect() {}, beginPath() {}, arc() {}, fill() {}, fillStyle: '' };
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }),
};
const { SUBJECTS } = await import('../mockup/styles/catalog');
const { buildApprovedRig } = await import('./ApprovedRig');
const { BLEND, FACES, FRAME, facePeak, faceStretches } = await import('./motionScript');
type Rig = import('./ApprovedRig').ApprovedRig;
type Subject = (typeof SUBJECTS)[number];

const HEIGHT = 2.4;
const FIGHT_FAMILIES = new Set(['fighter', 'enemy', 'boss']);
const fightSubjects = (): Subject[] => SUBJECTS.filter(subject => FIGHT_FAMILIES.has(subject.family));

/** What the rig keeps of its face (private to the rig; read here to measure it). */
interface FaceInside {
  eyes: THREE.Object3D[];
  eyeSides: number[];
  faceParts: { node: THREE.Object3D; kind: 'brow' | 'mouth'; side: number; size: number; position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }[];
  faceless: boolean;
  drawFace(face: unknown): void;
}
const inside = (rig: Rig): FaceInside => rig as unknown as FaceInside;

function fightRig(subject: Subject): Rig {
  const rig = buildApprovedRig(subject, HEIGHT);
  rig.useFightStance();
  rig.setFacing(1);
  rig.update(1);
  return rig;
}

/** Plays the Faces move as the Lab draws it, calling `each` every frame with the face at its fullest there, if one is. */
function playFaces(rigs: readonly Rig[], id: string, each: (face: string | null) => void): void {
  const script = faceStretches(id);
  const peaks = new Map(FACES.map(face => [facePeak(id, script, face), face.label]));
  let frame = 0;
  for (const stretch of script) {
    const n = Math.max(1, Math.round(stretch.seconds / FRAME));
    for (let i = 0; i < n; i += 1, frame += 1) {
      const pose = stretch.pose(i * FRAME);
      const blend = frame === 0 ? 1 : stretch.blend?.(i, pose) ?? BLEND;
      for (const rig of rigs) {
        rig.setFacing(stretch.facing ?? 1);
        rig.setPose(stretch.pose(i * FRAME), blend);
        rig.update(FRAME);
      }
      each(peaks.get(frame) ?? null);
    }
  }
}

function under(node: THREE.Object3D, parent: THREE.Object3D): boolean {
  for (let n: THREE.Object3D | null = node; n; n = n.parent) if (n === parent) return true;
  return false;
}

/** How far a part has turned its inner end (toward the middle of the face) up, against its ready pose. */
function innerUp(node: THREE.Object3D, rest: THREE.Quaternion, side: number): number {
  const turn = rest.clone().invert().multiply(node.quaternion);
  return new THREE.Vector3(-side, 0, 0).applyQuaternion(turn).y;
}

test('every face shows in the eyes: a blink, a wince, wide eyes, a happy squint and shut when beaten', () => {
  let checked = 0;
  for (const subject of fightSubjects()) {
    const rig = fightRig(subject);
    const eyes = inside(rig).eyes;
    if (eyes.length === 0) { rig.dispose(); continue; }
    const open = eyes[0]!.scale.y;
    const seen = new Map<string, number>();
    try {
      playFaces([rig], subject.id, face => { if (face) seen.set(face, eyes[0]!.scale.y / open); });
    } finally { rig.dispose(); }
    const at = (face: string) => seen.get(face)!;
    // A blink is its own eight-frame curve: drawn whole, never smoothed into a half-shut squint.
    assert.ok(at('Blink') < 0.2, `${subject.id} blinks only to ${at('Blink').toFixed(2)}`);
    assert.ok(at('Wince') < 0.5, `${subject.id} winces only to ${at('Wince').toFixed(2)}`);
    assert.ok(at('Wide eyes') > 1.15, `${subject.id} flies with eyes at ${at('Wide eyes').toFixed(2)}`);
    assert.ok(at('Happy') < 0.95, `${subject.id} wins with eyes at ${at('Happy').toFixed(2)}`);
    assert.ok(at('Beaten') < 0.4, `${subject.id} is beaten with eyes at ${at('Beaten').toFixed(2)}`);
    checked += 1;
  }
  assert.ok(checked >= 14, `only ${checked} bodies with eyes checked`);
});

test('brows, mouths and the slant of the eyes move the way each face reads, and only a little', () => {
  let checked = 0;
  for (const subject of fightSubjects()) {
    const rig = fightRig(subject);
    const face = inside(rig);
    const brows = face.faceParts.filter(part => part.kind === 'brow');
    const mouths = face.faceParts.filter(part => part.kind === 'mouth');
    const slanting = face.eyes.map((eye, i) => ({ eye, side: face.eyeSides[i]!, rest: eye.quaternion.clone() })).filter(e => e.side !== 0);
    if (brows.length === 0 && mouths.length === 0 && slanting.length === 0) { rig.dispose(); continue; }
    const rise = new Map<string, number>();
    const browInner = new Map<string, number>();
    const eyeInner = new Map<string, number>();
    const mouth = new Map<string, number>();
    try {
      playFaces([rig], subject.id, label => {
        for (const brow of brows) {
          const up = (brow.node.position.y - brow.position.y) / brow.size;
          const inner = innerUp(brow.node, brow.quaternion, brow.side);
          assert.ok(Math.abs(up) <= 0.5, `${subject.id} brow moves ${up.toFixed(2)} of its height over the eye`);
          assert.ok(Math.abs(inner) <= Math.sin(0.6), `${subject.id} brow tilts ${inner.toFixed(2)}`);
          if (label) { rise.set(label, up); browInner.set(label, inner); }
        }
        for (const part of mouths) {
          const tall = part.node.scale.y / part.scale.y;
          const wide = part.node.scale.x / part.scale.x;
          assert.ok(tall > 0.5 && tall < 2.6 && wide > 0.6 && wide < 1.6, `${subject.id} mouth drawn ${wide.toFixed(2)} by ${tall.toFixed(2)}`);
          if (label) mouth.set(label, tall);
        }
        for (const { eye, side, rest } of slanting) if (label) eyeInner.set(label, innerUp(eye, rest, side));
      });
    } finally { rig.dispose(); }
    if (brows.length > 0) {
      assert.ok(rise.get('Glare')! < -0.1, `${subject.id} glares with brows at ${rise.get('Glare')!.toFixed(2)}`);
      assert.ok(browInner.get('Glare')! < -0.05, `${subject.id} glare: brows' inner ends ${browInner.get('Glare')!.toFixed(2)}`);
      assert.ok(browInner.get('Wince')! > 0.05, `${subject.id} wince: brows' inner ends ${browInner.get('Wince')!.toFixed(2)}`);
      assert.ok(rise.get('Wide eyes')! > 0.15, `${subject.id} flies with brows at ${rise.get('Wide eyes')!.toFixed(2)}`);
      assert.ok(rise.get('Happy')! > 0.1, `${subject.id} wins with brows at ${rise.get('Happy')!.toFixed(2)}`);
    }
    if (mouths.length > 0) {
      assert.ok(mouth.get('Wince')! > 1.2, `${subject.id} winces with the mouth at ${mouth.get('Wince')!.toFixed(2)}`);
      assert.ok(mouth.get('Wide eyes')! > 1.4, `${subject.id} flies with the mouth at ${mouth.get('Wide eyes')!.toFixed(2)}`);
      assert.ok(mouth.get('Beaten')! < 0.9, `${subject.id} is beaten with the mouth at ${mouth.get('Beaten')!.toFixed(2)}`);
    }
    if (slanting.length > 0) {
      assert.ok(eyeInner.get('Glare')! < -0.05, `${subject.id} glare: eyes' inner corners ${eyeInner.get('Glare')!.toFixed(2)}`);
      assert.ok(eyeInner.get('Wince')! > 0.05, `${subject.id} wince: eyes' inner corners ${eyeInner.get('Wince')!.toFixed(2)}`);
    }
    checked += 1;
  }
  assert.ok(checked >= 10, `only ${checked} faces with brows, mouths or slanting eyes checked`);
});

test('a body with nothing to move in its face shows it with its head', () => {
  let checked = 0;
  for (const subject of fightSubjects()) {
    const rig = fightRig(subject);
    if (!inside(rig).faceless) { rig.dispose(); continue; }
    // The same body told it has a face to move (it has none, so nothing moves for it).
    const still = fightRig(subject);
    inside(still).faceless = false;
    const turned = new Map<string, number>();
    try {
      playFaces([rig, still], subject.id, label => {
        if (!label) return;
        // The head's own turn on its neck (a squash of the whole body bends world angles).
        turned.set(label, rig.joints.head.quaternion.angleTo(still.joints.head.quaternion));
      });
    } finally { rig.dispose(); still.dispose(); }
    for (const label of ['Glare', 'Wince', 'Wide eyes', 'Happy', 'Beaten']) {
      assert.ok(turned.get(label)! > 0.08, `${subject.id} ${label}: the head turns only ${turned.get(label)!.toFixed(3)} rad`);
    }
    checked += 1;
  }
  assert.ok(checked >= 6, `only ${checked} bodies without face parts checked`);
});

test('a face adds no part and changes no shape or colour: only its own parts move', () => {
  for (const subject of fightSubjects()) {
    const rig = fightRig(subject);
    // The same body with its face held still.
    const still = fightRig(subject);
    inside(still).drawFace = () => {};
    inside(still).faceless = false;
    const face = inside(rig);
    const moving = new Set<THREE.Object3D>();
    for (const node of [...face.eyes, ...face.faceParts.map(part => part.node), ...(face.faceless ? [rig.joints.head] : [])]) {
      node.traverse(child => moving.add(child));
    }
    const meshes = (r: Rig) => { const list: THREE.Mesh[] = []; r.root.traverse(n => { if (n instanceof THREE.Mesh) list.push(n); }); return list; };
    const before = meshes(rig).map(mesh => [mesh.geometry, mesh.material] as const);
    try {
      playFaces([rig, still], subject.id, () => {
        rig.root.updateMatrixWorld(true);
        still.root.updateMatrixWorld(true);
        const a = meshes(rig);
        const b = meshes(still);
        assert.equal(a.length, before.length, `${subject.id}: the face added or removed a part`);
        for (let i = 0; i < a.length; i += 1) {
          assert.equal(a[i]!.geometry, before[i]![0], `${subject.id}: a part's shape changed`);
          assert.equal(a[i]!.material, before[i]![1], `${subject.id}: a part's material changed`);
          const ma = a[i]!.material as THREE.MeshStandardMaterial;
          const mb = b[i]!.material as THREE.MeshStandardMaterial;
          if (ma.color) assert.equal(ma.color.getHex(), mb.color.getHex(), `${subject.id}: the face changed a colour`);
          let node: THREE.Object3D | null = a[i]!;
          let own = false;
          while (node) { if (moving.has(node)) { own = true; break; } node = node.parent; }
          if (own) continue;
          // A head that carries the face shifts where a footless body turns and rests:
          // measured on the body itself, below those.
          const onBody = face.faceless && under(a[i]!, rig.joints.root);
          const ea = (onBody ? a[i]!.matrixWorld.clone().premultiply(rig.joints.root.matrixWorld.clone().invert()) : a[i]!.matrixWorld).elements;
          const eb = (onBody ? b[i]!.matrixWorld.clone().premultiply(still.joints.root.matrixWorld.clone().invert()) : b[i]!.matrixWorld).elements;
          for (let k = 0; k < 16; k += 1) {
            assert.ok(Math.abs(ea[k]! - eb[k]!) < 1e-9, `${subject.id}: a part outside the face moved with it (${a[i]!.parent?.name}/${a[i]!.name} [${k}] ${ea[k]} ${eb[k]})`);
          }
        }
      });
    } finally { rig.dispose(); still.dispose(); }
  }
});
