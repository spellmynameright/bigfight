import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

// Weapon models paint a glow on a 2D canvas; the test runner has no DOM.
const fakeContext = { createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }),
  fillRect() {}, beginPath() {}, arc() {}, fill() {}, fillStyle: '' };
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }),
};
const { SUBJECTS, subjectById } = await import('../mockup/styles/catalog');
const { CHARACTERS } = await import('../data/characters');
const { WEAPONS } = await import('../data/weapons');
const { buildWeaponModel } = await import('./weaponBuilders');
const { buildApprovedRig } = await import('./ApprovedRig');
const { poseAttack, poseIdle, withBody } = await import('./poses');
const { BLEND, FRAME, SWING_BLEND, fightScript } = await import('./motionScript');
type Stretch = import('./motionScript').Stretch;
type CharacterDef = (typeof CHARACTERS)[number];
type AttackDef = CharacterDef['combo'][number];
type Rig = import('./ApprovedRig').ApprovedRig;

function fighterRig(def: CharacterDef, options = {}): Rig {
  return buildApprovedRig({ ...subjectById(def.id), palette: def.palette }, def.proportions.height, options);
}

/** Draws a script frame by frame as the fight does; `each` sees the rig after every frame. */
function play(rig: Rig, script: Stretch[], each: (name: string, frame: number) => void): void {
  rig.setFacing(1);
  rig.update(1);
  for (const stretch of script) {
    const frames = Math.max(1, Math.round(stretch.seconds / FRAME));
    for (let frame = 0; frame < frames; frame += 1) {
      const t = frame * FRAME;
      rig.setPose(stretch.pose(t), stretch.blend?.(frame) ?? BLEND);
      rig.update(FRAME);
      rig.root.updateMatrixWorld(true);
      each(stretch.name, frame);
    }
  }
}

function meshBounds(node: THREE.Object3D, box = new THREE.Box3()): THREE.Box3 {
  node.traverse(child => {
    if (!(child instanceof THREE.Mesh) || child.name === 'approved-ground-shadow') return;
    if (child.userData.outlineHull || child.userData.outlineEdge) return;
    if (!child.visible) return;
    if (child instanceof THREE.SkinnedMesh) {
      child.computeBoundingBox();
      box.union(child.boundingBox!.clone().applyMatrix4(child.matrixWorld));
    } else {
      child.geometry.computeBoundingBox();
      box.union(child.geometry.boundingBox!.clone().applyMatrix4(child.matrixWorld));
    }
  });
  return box;
}


const JOINTS = ['root', 'hips', 'torso', 'head', 'armL', 'armR', 'foreArmL', 'foreArmR', 'legL', 'legR', 'shinL', 'shinR'] as const;
/** Largest turn any joint may make between two frames at 60 fps (about 72 degrees). */
const JOINT_STEP_LIMIT = 1.25;
/** How far below the floor a standing part may reach, as a share of the fighter's height. */
const SINK_LIMIT = 0.015;
const GROUNDED = new Set(['idle', 'run', 'stop', 'turn', 'land', 'landing', 'win', 'good sport']);

function turnBetween(a: THREE.Quaternion, b: THREE.Quaternion): number {
  return 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));
}

test('no pose of any rig is ever non-finite, at any time or speed', () => {
  const kinds = ['ready', 'run', 'jump', 'fall', 'landing', 'hit', 'tumble', 'ko', 'attack', 'victory', 'goodSport'] as const;
  const times = [-2, -0.5, -0.01, 0, 1e-6, 0.016, 0.1, 0.35, 1, 7.5, 600];
  for (const subject of SUBJECTS) {
    const rig = buildApprovedRig(subject, subject.family === 'boss' ? 4.2 : 2.1);
    try {
      for (const kind of kinds) {
        for (const time of times) {
          for (const [vx, vy] of [[0, 0], [12, 16], [-12, -30], [0.6, 0]] as [number, number][]) {
            const motion = { kind, time, phase: Math.min(1, Math.abs(time)), speed: 1.3, poseId: 'slam', vx, vy, airJump: vy > 0 };
            rig.setPose({ motion }, time > 1 ? 0.33 : 1);
            rig.update(1 / 60);
            rig.root.updateMatrixWorld(true);
            rig.root.traverse(node => {
              for (const value of node.matrixWorld.elements) {
                assert.ok(Number.isFinite(value), `${subject.id} ${kind} at ${time}: ${node.name}`);
              }
            });
          }
        }
      }
    } finally { rig.dispose(); }
  }
});

test('no joint jumps between frames, inside a move or where two moves join', () => {
  for (const def of CHARACTERS) {
    const rig = fighterRig(def);
    const last = new Map<string, THREE.Quaternion>();
    let previous = '';
    try {
      play(rig, fightScript(def), (name, frame) => {
        for (const joint of JOINTS) {
          const now = rig.joints[joint].quaternion;
          const before = last.get(joint);
          if (before) {
            const step = turnBetween(before, now);
            // The spin attack's own design turns the whole body round in a handful of frames.
            const limit = joint === 'hips' && name === 'spin' ? 1.4 : JOINT_STEP_LIMIT;
            assert.ok(step <= limit, `${def.id} ${joint} turns ${step.toFixed(2)} rad in one frame (${previous} to ${name}, frame ${frame})`);
            before.copy(now);
          } else last.set(joint, now.clone());
        }
        previous = name;
      });
    } finally { rig.dispose(); }
  }
});

test('feet stay on the floor standing, running, skidding and landing', () => {
  for (const def of CHARACTERS) {
    const rig = fighterRig(def);
    const box = new THREE.Box3();
    try {
      play(rig, fightScript(def), (name, frame) => {
        if (!GROUNDED.has(name)) return;
        box.makeEmpty();
        // The weapon in hand may swing low; the body may not.
        const low = meshBounds(rig.joints.root, box).min.y - rig.root.position.y;
        assert.ok(low >= -SINK_LIMIT * def.proportions.height, `${def.id} sinks ${low.toFixed(3)} into the floor (${name}, frame ${frame})`);
      });
    } finally { rig.dispose(); }
  }
});

test('the striking part is inside the hitbox on the first active frame', () => {
  // Which part of the body lands each move; weapons land with the weapon itself.
  const striker: Record<string, readonly ('foreArmL' | 'foreArmR' | 'shinL' | 'shinR')[]> = {
    jab2: ['foreArmL'], kick: ['shinR', 'shinL'], slam: ['foreArmR', 'foreArmL'], spin: ['foreArmR', 'foreArmL', 'shinR', 'shinL'],
  };
  let checked = 0;
  for (const def of CHARACTERS) {
    const rig = fighterRig(def);
    try {
      const moves: [AttackDef, (typeof WEAPONS)[number] | null][] = [
        ...def.combo.map(attack => [attack, null] as [AttackDef, null]),
        ...WEAPONS.map(weapon => [weapon.ability, weapon] as [AttackDef, (typeof WEAPONS)[number]]),
      ];
      for (const [attack, weapon] of moves) {
        if (attack.projectile || attack.hitbox.w <= 0) continue;
        const model = weapon ? buildWeaponModel(weapon) : null;
        if (model) rig.weaponSocket.add(model);
        // Drawn from a standing start through the windup, blended as the fight blends a swing.
        play(rig, [{ name: 'idle', seconds: 0.3, pose: t => withBody(poseIdle(t), 0, 0), blend: () => 1 }], () => {});
        const total = attack.windup + attack.active + attack.recover;
        const firstActive = Math.ceil(attack.windup * 60 - 1e-9);
        for (let frame = 1; frame <= firstActive; frame += 1) {
          rig.setPose(withBody(poseAttack(attack.poseId, Math.min(1, frame / 60 / total), attack), 0, 0), SWING_BLEND);
          rig.update(FRAME);
        }
        rig.root.updateMatrixWorld(true);
        const box = new THREE.Box3();
        if (model) meshBounds(model, box);
        else for (const part of striker[attack.poseId] ?? ['foreArmR']) meshBounds(rig.joints[part], box);
        const hb = attack.hitbox;
        const inside = box.max.x >= hb.x - hb.w / 2 && box.min.x <= hb.x + hb.w / 2
          && box.max.y >= hb.y - hb.h / 2 && box.min.y <= hb.y + hb.h / 2;
        assert.ok(inside, `${def.id} ${weapon?.id ?? attack.poseId}: striking part x ${box.min.x.toFixed(2)} to ${box.max.x.toFixed(2)}, y ${box.min.y.toFixed(2)} to ${box.max.y.toFixed(2)} misses the hitbox on frame ${firstActive}`);
        if (model) rig.weaponSocket.remove(model);
        checked += 1;
      }
    } finally { rig.dispose(); }
  }
  assert.ok(checked > 60, `only ${checked} moves checked`);
});

test('squash and stretch keep the body\'s volume within 5%', () => {
  const volume = (rig: Rig) => {
    const s = rig.joints.root.scale;
    return s.x * s.y * s.z;
  };
  for (const def of CHARACTERS) {
    const rig = fighterRig(def);
    let squashed = false;
    try {
      play(rig, fightScript(def), name => {
        const v = volume(rig);
        assert.ok(Math.abs(v - 1) <= 0.05, `${def.id} ${name}: volume ${v.toFixed(3)}`);
        if (Math.abs(rig.joints.root.scale.y - 1) > 0.04) squashed = true;
      });
    } finally { rig.dispose(); }
    // The test means something only if the fighter really squashes somewhere.
    assert.ok(squashed, `${def.id} never squashes or stretches`);
  }
});

test('the old rig the Character Lab shows beside the new one draws no layer', () => {
  for (const def of CHARACTERS) {
    const rig = fighterRig(def, { legacy: true });
    try {
      play(rig, fightScript(def), () => {
        const s = rig.joints.root.scale;
        assert.equal(s.x * s.y * s.z, 1);
      });
    } finally { rig.dispose(); }
  }
});
