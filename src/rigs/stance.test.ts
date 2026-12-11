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
const { STILL_TURN_AFTER, buildApprovedRig, soleWeight, swingTurnShare } = await import('./ApprovedRig');
const { STANCE_TURN, stanceTurn } = await import('./stance');
const { poseAttack, poseFall, poseHit, poseIdle, poseJump, poseLanding, poseRun, poseTumble } = await import('./poses');
type Rig = import('./ApprovedRig').ApprovedRig;
type Subject = (typeof SUBJECTS)[number];

const FRAME = 1 / 60;
const HEIGHT = 2.4;
const FIGHT_FAMILIES = new Set(['fighter', 'enemy', 'boss']);
const fightSubjects = (): Subject[] => SUBJECTS.filter(subject => FIGHT_FAMILIES.has(subject.family));

function fightRig(subject: Subject): Rig {
  const rig = buildApprovedRig(subject, HEIGHT);
  rig.useFightStance();
  return rig;
}

/** Which way the drawn body's front points, in world space (before its pose's own lean and twist). */
function front(rig: Rig): THREE.Vector3 {
  rig.root.updateMatrixWorld(true);
  const stance = rig.root.getObjectByName('approved-stance')!;
  return new THREE.Vector3(1, 0, 0).applyQuaternion(stance.getWorldQuaternion(new THREE.Quaternion()));
}

/** Standing still for a second, facing `facing`. */
function stand(rig: Rig, facing: 1 | -1): void {
  rig.setFacing(facing);
  rig.setPose(poseIdle(1), 1);
  rig.update(1);
}

function hasLegs(rig: Rig): boolean {
  return !rig.joints.shinL.name.startsWith('approved-unused') && !rig.joints.shinR.name.startsWith('approved-unused');
}

/** Every vertex of the drawn body in world space (no shadow, outline shell or effect). */
function bodyPoints(rig: Rig, only?: ReadonlySet<THREE.Object3D>): number[] {
  rig.root.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  const points: number[] = [];
  rig.joints.root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || !node.visible || node.userData.outlineHull || node.userData.outlineEdge) return;
    if (only && !only.has(node)) return;
    const position = node.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 1) {
      node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld);
      points.push(point.x, point.y, point.z);
    }
  });
  return points;
}

/**
 * The parts a body stands on, chosen from its rest pose without the rig's
 * help: rigid parts of its legs reaching the bottom eighth of its height.
 */
function standingParts(rig: Rig): Set<THREE.Object3D> {
  const parts = new Set<THREE.Object3D>();
  const legs = [rig.joints.legL, rig.joints.legR, rig.joints.shinL, rig.joints.shinR];
  const onLegs = (node: THREE.Object3D) => {
    for (let at: THREE.Object3D | null = node; at; at = at.parent) if (legs.includes(at)) return true;
    return false;
  };
  rig.root.updateMatrixWorld(true);
  rig.joints.root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh || !node.visible) return;
    if (node.userData.outlineHull || node.userData.outlineEdge) return;
    if (onLegs(node) && new THREE.Box3().setFromObject(node, true).min.y <= HEIGHT * 0.12) parts.add(node);
  });
  return parts;
}

/**
 * Where a body is on the fight's line (world x): for a body on legs, the middle
 * of its standing parts, each counted by how near the floor it is (a foot rocking
 * on its toes or heels counts whole, a lifted one lets go); for a body without,
 * the middle of its surface.
 */
function spot(rig: Rig, feet: ReadonlySet<THREE.Object3D> | null): number {
  if (feet) {
    const parts = [...feet].map(part => {
      const points = bodyPoints(rig, new Set([part]));
      let x = 0, bottom = Infinity;
      for (let i = 0; i < points.length; i += 3) { x += points[i]!; bottom = Math.min(bottom, points[i + 1]!); }
      return { x: x / (points.length / 3), bottom };
    });
    const low = Math.min(...parts.map(part => part.bottom));
    let sum = 0, total = 0;
    for (const part of parts) {
      const weight = soleWeight(part.bottom - low, HEIGHT);
      sum += part.x * weight;
      total += weight;
    }
    return sum / total;
  }
  // The middle of the surface, each triangle weighted by its area.
  rig.root.updateMatrixWorld(true);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3();
  let sum = 0, total = 0;
  rig.joints.root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh || !node.visible) return;
    if (node.userData.outlineHull || node.userData.outlineEdge) return;
    const index = node.geometry.getIndex();
    const count = (index ? index.count : node.geometry.getAttribute('position').count) / 3;
    const at = (i: number) => index ? index.getX(i) : i;
    for (let t = 0; t < count; t += 1) {
      node.getVertexPosition(at(t * 3), a).applyMatrix4(node.matrixWorld);
      node.getVertexPosition(at(t * 3 + 1), b).applyMatrix4(node.matrixWorld);
      node.getVertexPosition(at(t * 3 + 2), c).applyMatrix4(node.matrixWorld);
      const area = ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
      sum += area * (a.x + b.x + c.x) / 3;
      total += area;
    }
  });
  return sum / total;
}

test('the fight turns each kind of body by its one number, and nothing else turns it', () => {
  for (const subject of SUBJECTS) {
    const rig = buildApprovedRig(subject, HEIGHT);
    try {
      // Menus, portraits and pages build the same rigs and pose them at their own angles.
      assert.equal(rig.stanceAngle, 0, `${subject.id} is turned before the fight asks`);
      rig.useFightStance();
      const expected = subject.family === 'fighter' ? STANCE_TURN.fighter
        : subject.family === 'enemy' ? STANCE_TURN.enemy
        : subject.family === 'boss' ? STANCE_TURN.boss[subject.id] ?? 0 : 0;
      assert.equal(rig.stanceAngle, expected, `${subject.id} turn`);
      assert.equal(stanceTurn(subject.family, subject.id), expected);
      if (FIGHT_FAMILIES.has(subject.family)) assert.ok(expected > 0, `${subject.id} has no turn`);
    } finally { rig.dispose(); }
  }
});

test('a turned body shows the camera its front, facing either way', () => {
  for (const subject of fightSubjects()) {
    const rig = fightRig(subject);
    try {
      const turn = rig.stanceAngle;
      for (const facing of [1, -1] as const) {
        stand(rig, facing);
        const f = front(rig);
        // The camera looks down -z from +z: a front turned by `turn` toward it has z = sin(turn).
        assert.ok(Math.abs(f.z - Math.sin(turn)) < 1e-6, `${subject.id} facing ${facing}: front z ${f.z.toFixed(4)}`);
        assert.ok(Math.sign(f.x) === facing && Math.abs(Math.abs(f.x) - Math.cos(turn)) < 1e-6, `${subject.id} facing ${facing}: front x ${f.x.toFixed(4)}`);
        assert.ok(Math.abs(rig.drawnTurn - turn) < 1e-6, `${subject.id} drawn turn ${rig.drawnTurn}`);
      }
    } finally { rig.dispose(); }
  }
});

test('an enemy\'s or a boss\'s turn-around goes round through the side facing the camera, never the back', () => {
  for (const subject of fightSubjects().filter(subject => subject.family !== 'fighter')) {
    const rig = fightRig(subject);
    try {
      for (const [from, to] of [[1, -1], [-1, 1]] as const) {
        stand(rig, from);
        rig.setFacing(to);
        let mostToCamera = 0;
        for (let frame = 0; frame < 40; frame += 1) {
          rig.setPose(poseIdle(frame * FRAME), 1);
          rig.update(FRAME);
          const f = front(rig);
          assert.ok(f.z > -1e-9, `${subject.id} shows its back turning from ${from} to ${to} (frame ${frame}, front z ${f.z.toFixed(3)})`);
          mostToCamera = Math.max(mostToCamera, f.z);
        }
        // Sampled once a frame, the quickest turn-around is caught within a few degrees of straight on.
        assert.ok(mostToCamera > 0.95, `${subject.id} never faces the camera mid-turn (${mostToCamera.toFixed(3)})`);
        assert.ok(Math.sign(front(rig).x) === to, `${subject.id} did not finish its turn`);
      }
    } finally { rig.dispose(); }
  }
});

test('a fighter turns around on the frame it is told to, as in the live game', () => {
  for (const subject of fightSubjects().filter(subject => subject.family === 'fighter')) {
    const rig = fightRig(subject);
    try {
      for (const [from, to] of [[1, -1], [-1, 1]] as const) {
        stand(rig, from);
        rig.setFacing(to);
        rig.setPose(poseRun(0, 1), 1);
        rig.update(FRAME);
        const f = front(rig);
        assert.ok(Math.sign(f.x) === to && Math.abs(Math.abs(f.x) - 1) < 1e-9 && Math.abs(f.z) < 1e-9,
          `${subject.id} turning from ${from} to ${to}: front ${f.x.toFixed(3)}, ${f.z.toFixed(3)} on the first frame`);
      }
    } finally { rig.dispose(); }
  }
});

test('a fighter fights side-on: it turns toward the camera only standing still, and is side-on the frame it acts', () => {
  const acting = [
    ['run', () => poseRun(0.1, 1)], ['jump', () => poseJump(0.1)], ['fall', () => poseFall(0.1)],
    ['jab', () => poseAttack('jab1', 0.1)], ['shot', () => poseAttack('shoot', 0.05)], ['hit', () => poseHit(-0.2)],
    ['launch', () => poseTumble(0.1)], ['land', () => poseLanding(0.02)],
  ] as const;
  for (const subject of fightSubjects().filter(subject => subject.family === 'fighter')) {
    const rig = fightRig(subject);
    try {
      for (const facing of [1, -1] as const) {
        for (const [name, pose] of acting) {
          stand(rig, facing);
          assert.ok(Math.abs(rig.drawnTurn - rig.stanceAngle) < 1e-6, `${subject.id} standing still is not turned`);
          // Acting: side-on on the very first frame, and every frame after.
          for (let frame = 0; frame < 12; frame += 1) {
            rig.setPose(pose(), 1);
            rig.update(FRAME);
            assert.ok(rig.drawnTurn < 1e-9, `${subject.id} ${name}, facing ${facing}, frame ${frame}: turned ${rig.drawnTurn.toFixed(3)}`);
          }
          // Standing again: side-on until it has stood still a moment, then easing round.
          rig.setPose(poseIdle(0), 1);
          rig.update(FRAME);
          assert.ok(rig.drawnTurn < 1e-9, `${subject.id} turned the frame it stopped after a ${name}`);
          for (let t = FRAME; t < STILL_TURN_AFTER - 1e-9; t += FRAME) {
            rig.setPose(poseIdle(t), 1);
            rig.update(FRAME);
          }
          assert.ok(rig.drawnTurn < 1e-9, `${subject.id} turned before standing still ${STILL_TURN_AFTER} s`);
          let last = 0;
          for (let t = STILL_TURN_AFTER; t < 1.5; t += FRAME) {
            rig.setPose(poseIdle(t), 1);
            rig.update(FRAME);
            assert.ok(rig.drawnTurn >= last - 1e-9, `${subject.id} turn eased back at ${t.toFixed(2)} s`);
            last = rig.drawnTurn;
          }
          assert.ok(Math.abs(last - rig.stanceAngle) < 0.01, `${subject.id} never eased all the way round (${last.toFixed(3)})`);
        }
      }
    } finally { rig.dispose(); }
  }
});

test('a fighter with a reason to stay side-on (its shot flying, another fighter beside it) stays side-on standing still, and turns a moment after the reason ends', () => {
  for (const subject of fightSubjects().filter(subject => subject.family === 'fighter')) {
    const rig = fightRig(subject);
    try {
      for (const facing of [1, -1] as const) {
        rig.setFacing(facing);
        // A shot leaves it side-on; then it stands still a long while, with the reason.
        rig.setPose(poseAttack('shoot', 0.9), 1);
        rig.update(FRAME);
        for (let t = 0; t < 1.5; t += FRAME) {
          const pose = poseIdle(t);
          pose.motion!.sideOn = true;
          rig.setPose(pose, 1);
          rig.update(FRAME);
          assert.ok(rig.drawnTurn < 1e-9, `${subject.id}, facing ${facing}: turned at ${t.toFixed(2)} s with a reason to stay side-on`);
        }
        // The reason ends: still side-on for the usual moment, then easing round.
        let turnedAt = -1;
        for (let t = 1.5; t < 3; t += FRAME) {
          rig.setPose(poseIdle(t), 1);
          rig.update(FRAME);
          if (turnedAt < 0 && rig.drawnTurn > 1e-9) turnedAt = t - 1.5;
        }
        assert.ok(turnedAt >= STILL_TURN_AFTER - FRAME - 1e-9 && turnedAt <= STILL_TURN_AFTER + 2 * FRAME, `${subject.id}: turned ${turnedAt.toFixed(3)} s after the reason ended`);
        assert.ok(Math.abs(rig.drawnTurn - rig.stanceAngle) < 0.01, `${subject.id} never eased round once alone`);
        // A reason that comes while it is turned takes it back to side-on.
        for (let t = 3; t < 4; t += FRAME) {
          const pose = poseIdle(t);
          pose.motion!.sideOn = true;
          rig.setPose(pose, 1);
          rig.update(FRAME);
        }
        assert.ok(rig.drawnTurn < 0.01, `${subject.id} stayed turned beside another fighter (${rig.drawnTurn.toFixed(3)})`);
      }
    } finally { rig.dispose(); }
  }
});

test('side-on, a body is drawn exactly as before the turn: the old way round, no turn at all', () => {
  for (const subject of fightSubjects()) {
    const rig = buildApprovedRig(subject, HEIGHT, { stance: 0 });
    const stanceNode = rig.root.getObjectByName('approved-stance')!;
    const identity = new THREE.Matrix4();
    try {
      stand(rig, 1);
      assert.equal(rig.root.rotation.y, 0);
      rig.setFacing(-1);
      for (let frame = 0; frame < 40; frame += 1) {
        rig.setPose(frame < 20 ? poseAttack('jab', frame / 20) : poseIdle(frame * FRAME), 1);
        rig.update(FRAME);
        if (frame === 0) assert.ok(rig.root.rotation.y > 0 && rig.root.rotation.y < Math.PI, `${subject.id} turns the old way round`);
        stanceNode.updateMatrix();
        assert.ok(stanceNode.matrix.equals(identity), `${subject.id} side-on body turned on frame ${frame}`);
        assert.ok(Object.is(stanceNode.rotation.y, 0) && stanceNode.position.equals(new THREE.Vector3()), `${subject.id} stance not exactly zero`);
      }
      rig.update(1);
      assert.ok(Math.abs(rig.root.rotation.y - Math.PI) < 1e-6);
      assert.ok(rig.drawnTurn < 1e-6);
    } finally { rig.dispose(); }
  }
});

test('only the drawn body turns: the shadow and what the fight hangs on the root stay put', () => {
  for (const subject of fightSubjects()) {
    const turned = fightRig(subject);
    const side = buildApprovedRig(subject, HEIGHT, { stance: 0 });
    // A shield, a ring or a mark the fight hangs on the rig's root.
    const marks = [turned, side].map(rig => {
      const mark = new THREE.Group();
      mark.position.set(0.4, 1.1, 0.2);
      rig.root.add(mark);
      return mark;
    });
    try {
      for (const facing of [1, -1] as const) {
        for (const rig of [turned, side]) stand(rig, facing);
        // Standing, then a swing that turns the body side-on and back out.
        for (let frame = 0; frame < 60; frame += 1) {
          const pose = frame < 20 ? poseIdle(frame * FRAME) : poseAttack('jab', (frame - 20) / 40);
          for (const rig of [turned, side]) { rig.setPose(pose, 1); rig.update(FRAME); rig.root.updateMatrixWorld(true); }
          const [a, b] = [turned, side].map(rig => rig.root.getObjectByName('approved-ground-shadow')!.matrixWorld);
          // Facing left is -pi turned and +pi side-on: the same way round, to rounding.
          const near = (m: THREE.Matrix4, n: THREE.Matrix4) => m.elements.every((v, k) => Math.abs(v - n.elements[k]!) < 1e-9);
          assert.ok(near(a!, b!), `${subject.id} shadow turned (facing ${facing}, frame ${frame})`);
          assert.ok(near(marks[0]!.matrixWorld, marks[1]!.matrixWorld), `${subject.id} root mark turned (facing ${facing}, frame ${frame})`);
        }
      }
    } finally { turned.dispose(); side.dispose(); }
  }
});

test('feet stay on their spot through the turn, within 1% of height', () => {
  for (const subject of fightSubjects()) {
    const turned = fightRig(subject);
    const side = buildApprovedRig(subject, HEIGHT, { stance: 0 });
    try {
      const feet = (rig: Rig) => hasLegs(rig) ? standingParts(rig) : null;
      const [turnedFeet, sideFeet] = [feet(turned), feet(side)];
      let worst = 0;
      const compare = (when: string) => {
        const drift = Math.abs(spot(turned, turnedFeet) - spot(side, sideFeet));
        assert.ok(drift <= HEIGHT * 0.01, `${subject.id} ${when}: the turned body sits ${(drift / HEIGHT * 100).toFixed(2)}% of its height off its side-on spot`);
        worst = Math.max(worst, drift);
      };
      for (const facing of [1, -1] as const) {
        for (const rig of [turned, side]) stand(rig, facing);
        compare(`standing, facing ${facing}`);
        // Squaring up for a telegraph and turning back out: checked while the turn is moving.
        for (let frame = 0; frame < 40; frame += 1) {
          const pose = frame < 20 ? { motion: { kind: 'windup' as const, phase: 0.5 } } : poseIdle(frame * FRAME);
          for (const rig of [turned, side]) { rig.setPose(pose, 1); rig.update(FRAME); }
          if (frame % 6 === 2) compare(`turning, facing ${facing}, frame ${frame}`);
        }
      }
    } finally { turned.dispose(); side.dispose(); }
  }
});

test('a swing turns side-on by its first active frame and back out through its recovery', () => {
  // Visual phases: windup [0, 0.3), active [0.3, 0.65), recovery [0.65, 1].
  assert.equal(swingTurnShare(0), 1);
  // The first half of the windup still faces the camera (the glare shows).
  assert.equal(swingTurnShare(0.15), 1);
  // A sweep, whose windup twists toward the camera on its own, turns side-on from its first frame.
  assert.equal(swingTurnShare(0, 0), 1);
  assert.ok(swingTurnShare(0.15, 0) < 0.6);
  assert.equal(swingTurnShare(0.3, 0), 0);
  assert.equal(swingTurnShare(0.3), 0);
  assert.equal(swingTurnShare(0.5), 0);
  assert.equal(swingTurnShare(0.65), 0);
  assert.equal(swingTurnShare(1), 1);
  let last = 1;
  for (let v = 0; v <= 0.65; v += 0.01) {
    const share = swingTurnShare(v);
    assert.ok(share <= last + 1e-12, `the turn comes back out during the windup at ${v.toFixed(2)}`);
    last = share;
  }
  for (let v = 0.65; v <= 1; v += 0.01) {
    const share = swingTurnShare(v);
    assert.ok(share >= last - 1e-12, `the turn snaps back during recovery at ${v.toFixed(2)}`);
    last = share;
  }
});
