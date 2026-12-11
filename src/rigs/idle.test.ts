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
const { poseIdle, withBody } = await import('./poses');
const { BLEND, FRAME } = await import('./motionScript');
type Rig = import('./ApprovedRig').ApprovedRig;
type Subject = (typeof SUBJECTS)[number];

const HEIGHT = 2.4;
const SECONDS = 8;
/** A quarter second: the stillest stretch of standing must still move this much (share of height). */
const WINDOW = 16;
const LEAST_MOTION = 0.015;
/**
 * How far a foot may wander along the floor while it stands on it (share of
 * height): its breath squashes the body a little, which spreads the feet a little...
 */
const FOOT_SLIDE = 0.01;
/** ...and the turn toward the camera may show that spread a little more, but slides nothing. */
const TURN_SLIDE = 0.005;
/** A foot counts as on the floor while its bottom is within this of the lowest foot's (share of height). */
const FLOOR = 0.01;

/** What the rig keeps of its feet (private to the rig; read here to measure it). */
interface FeetInside {
  legged: boolean;
  feet: readonly { mesh: THREE.Object3D }[];
}
const inside = (rig: Rig): FeetInside => rig as unknown as FeetInside;

const standers = (): Subject[] => SUBJECTS.filter(subject => ['fighter', 'enemy', 'boss'].includes(subject.family));

/** Stands the body (turned toward the camera unless `turned` is false) for `SECONDS`, calling `each` after every frame from the second second on. */
function stand(subject: Subject, each: (rig: Rig) => void, turned = true): void {
  const rig = buildApprovedRig(subject, HEIGHT);
  if (turned) rig.useFightStance();
  rig.setFacing(1);
  rig.update(1);
  const frames = Math.round(SECONDS / FRAME);
  for (let f = 0; f < frames; f += 1) {
    rig.setPose(withBody(poseIdle(f * FRAME), 0, 0), f === 0 ? 1 : BLEND);
    rig.update(FRAME);
    rig.root.updateMatrixWorld(true);
    if (f * FRAME >= 1) each(rig);
  }
  rig.dispose();
}

test('a standing body is never still: its head (or top) travels at least 1.5% of its height in every quarter second', () => {
  let checked = 0;
  for (const subject of standers()) {
    const box = new THREE.Box3();
    const middle = new THREE.Vector3();
    const path: THREE.Vector2[] = [];
    stand(subject, rig => {
      // The middle of the head; a body with no head of its own (a ghost, a slime) by the top of the body.
      box.setFromObject(rig.joints.head);
      if (box.isEmpty()) {
        box.setFromObject(rig.joints.root).getCenter(middle);
        middle.y = box.max.y;
      } else box.getCenter(middle);
      path.push(new THREE.Vector2(middle.x, middle.y));
    });
    let stillest = Infinity;
    for (let start = 0; start + WINDOW <= path.length; start += 1) {
      const span = new THREE.Box2().setFromPoints(path.slice(start, start + WINDOW));
      stillest = Math.min(stillest, span.getSize(new THREE.Vector2()).length());
    }
    assert.ok(stillest >= LEAST_MOTION * HEIGHT,
      `${subject.id} stands still: its head moves only ${(100 * stillest / HEIGHT).toFixed(2)}% of its height in its stillest quarter second`);
    checked += 1;
  }
  assert.ok(checked >= 20, `only ${checked} bodies checked`);
});

/** How far each foot of a standing body wanders along the floor while it stands on it, at its worst (world x, on screen). */
function footSlide(subject: Subject, turned: boolean): number | null {
  const travel = new Map<THREE.Object3D, { from: number; to: number; most: number }>();
  stand(subject, rig => {
    const body = inside(rig);
    if (!body.legged) return;
    const middle = new THREE.Vector3();
    const feet = body.feet.map(({ mesh }) => {
      const box = new THREE.Box3().setFromObject(mesh);
      return { mesh, x: box.getCenter(middle).x, bottom: box.min.y };
    });
    const low = Math.min(...feet.map(foot => foot.bottom));
    for (const foot of feet) {
      const seen = travel.get(foot.mesh) ?? { from: Infinity, to: -Infinity, most: 0 };
      if (foot.bottom - low > FLOOR * HEIGHT) {
        seen.from = Infinity; seen.to = -Infinity;
      } else {
        seen.from = Math.min(seen.from, foot.x); seen.to = Math.max(seen.to, foot.x);
        seen.most = Math.max(seen.most, seen.to - seen.from);
      }
      travel.set(foot.mesh, seen);
    }
  }, turned);
  return travel.size === 0 ? null : Math.max(...[...travel.values()].map(seen => seen.most)) / HEIGHT;
}

test('a standing body breathes and shifts its weight without sliding its feet, and the turn adds no slide', () => {
  let checked = 0;
  for (const subject of standers()) {
    const side = footSlide(subject, false);
    const turned = footSlide(subject, true);
    if (side === null || turned === null) continue;
    assert.ok(side <= FOOT_SLIDE, `${subject.id}'s feet slide ${(100 * side).toFixed(2)}% of its height while it stands side-on`);
    assert.ok(turned <= side + TURN_SLIDE,
      `${subject.id}'s feet slide ${(100 * turned).toFixed(2)}% of its height turned, against ${(100 * side).toFixed(2)}% side-on`);
    checked += 1;
  }
  assert.ok(checked >= 12, `only ${checked} bodies on legs checked`);
});
