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
const { ENEMIES, WORLD_ONE_BOSSES } = await import('../data/enemies');
const { attackBlend, poseAttack, poseIdle, withBody } = await import('./poses');
const { computeOverlay, defeatSeconds, emptyInput, emptyOverlay, personaFor } = await import('./motionLayer');
const { BLEND, FRAME, SWING_BLEND, bossScript, bossStretches, enemyScript, enemyStretches, fightScript } = await import('./motionScript');
type Stretch = import('./motionScript').Stretch;
type CharacterDef = (typeof CHARACTERS)[number];
type AttackDef = CharacterDef['combo'][number];
type Rig = import('./ApprovedRig').ApprovedRig;
type Overlay = import('./motionLayer').Overlay;

type RigOptions = import('./ApprovedRig').ApprovedRigOptions;

/** A rig as the fight draws it: turned toward the camera, unless the options set its stance. */
function fightRig(subject: Parameters<typeof buildApprovedRig>[0], height: number, options: RigOptions = {}): Rig {
  const rig = buildApprovedRig(subject, height, options);
  if (options.stance === undefined) rig.useFightStance();
  return rig;
}

function fighterRig(def: CharacterDef, options: RigOptions = {}): Rig {
  return fightRig({ ...subjectById(def.id), palette: def.palette }, def.proportions.height, options);
}

/** Draws a script frame by frame as the fight does; `each` sees the rig after every frame. */
function play(rig: Rig, script: Stretch[], each: (name: string, frame: number) => void): void {
  rig.setFacing(1);
  rig.update(1);
  for (const stretch of script) {
    const frames = Math.max(1, Math.round(stretch.seconds / FRAME));
    rig.setFacing(stretch.facing ?? 1);
    for (let frame = 0; frame < frames; frame += 1) {
      const t = frame * FRAME;
      const pose = stretch.pose(t);
      rig.setPose(pose, stretch.blend?.(frame, pose) ?? BLEND);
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
  const kinds = ['ready', 'run', 'jump', 'fall', 'landing', 'hit', 'tumble', 'ko', 'attack', 'windup', 'recover', 'victory', 'goodSport'] as const;
  const times = [-2, -0.5, -0.01, 0, 1e-6, 0.016, 0.1, 0.35, 1, 7.5, 600];
  for (const subject of SUBJECTS) {
    const rig = fightRig(subject, subject.family === 'boss' ? 4.2 : 2.1);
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

/** How far from side-on (radians) a strike may still be drawn on its first active frame. */
const PROFILE_TURN = 0.02;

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
        ...[...def.combo, ...Object.values(def.routes!)].map(attack => [attack, null] as [AttackDef, null]),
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
          const pose = withBody(poseAttack(attack.poseId, Math.min(1, frame / 60 / total), attack), 0, 0);
          rig.setPose(pose, attackBlend(pose, SWING_BLEND));
          rig.update(FRAME);
        }
        rig.root.updateMatrixWorld(true);
        // A turned body swings back side-on to strike: the blow lands on the line the fight measures.
        assert.ok(rig.drawnTurn < PROFILE_TURN, `${def.id} ${weapon?.id ?? attack.poseId}: still turned ${rig.drawnTurn.toFixed(3)} rad toward the camera on frame ${firstActive}`);
        const box = new THREE.Box3();
        if (model) meshBounds(model, box);
        else if (attack.id === 'rexFinisher') meshBounds(rig.root.getObjectByName('tail')!, box);
        else if (['rexJab1', 'rexBreak', 'rexAir', 'grimBreak', 'grimRise', 'rexRise', 'rexSky'].includes(attack.id)) meshBounds(rig.joints.head, box);
        else if (['shadeRise', 'novaRise', 'titanSky', 'blazeSky'].includes(attack.id)) meshBounds(rig.joints.foreArmL, box);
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

// Bosses and enemies, drawn as their entities draw them (motionScript's boss and enemy scripts).
type Subject = { id: string; build: () => Rig; height: number; script: Stretch[]; family: 'fighter' | 'enemy' | 'boss' };
function everySubject(): Subject[] {
  return [
    ...CHARACTERS.map(def => ({ id: def.id, build: () => fighterRig(def), height: def.proportions.height, script: fightScript(def), family: 'fighter' as const })),
    ...WORLD_ONE_BOSSES.map(def => ({ id: def.id, build: () => fightRig(subjectById(def.id), 1.8 * def.scale), height: 1.8 * def.scale,
      script: bossScript(def.id), family: 'boss' as const })),
    ...ENEMIES.filter(def => def.id !== 'trainingBag').map(def => ({ id: def.id, build: () => fightRig(subjectById(def.id), def.proportions.height),
      height: def.proportions.height, script: enemyScript(def), family: 'enemy' as const })),
  ];
}

test('bosses and enemies: no joint jumps, feet on the floor, volume kept', () => {
  for (const subject of everySubject().filter(s => s.family !== 'fighter')) {
    const rig = subject.build();
    const last = new Map<string, THREE.Quaternion>();
    const standing = personaFor(subject.id).hover === 0;
    const box = new THREE.Box3();
    try {
      play(rig, subject.script, (name, frame) => {
        for (const joint of JOINTS) {
          const now = rig.joints[joint].quaternion;
          const before = last.get(joint);
          if (before) {
            const step = turnBetween(before, now);
            assert.ok(step <= JOINT_STEP_LIMIT, `${subject.id} ${joint} turns ${step.toFixed(2)} rad in one frame (${name}, frame ${frame})`);
            before.copy(now);
          } else last.set(joint, now.clone());
        }
        const s = rig.joints.root.scale;
        assert.ok(Math.abs(s.x * s.y * s.z - 1) <= 0.05, `${subject.id} ${name}: volume ${(s.x * s.y * s.z).toFixed(3)}`);
        if (standing && (name === 'idle' || name === 'recover')) {
          box.makeEmpty();
          const low = meshBounds(rig.joints.root, box).min.y - rig.root.position.y;
          assert.ok(low >= -SINK_LIMIT * subject.height, `${subject.id} sinks ${low.toFixed(3)} into the floor (${name}, frame ${frame})`);
        }
      });
    } finally { rig.dispose(); }
  }
});

// The 1.25 rad limit above lets a big step through when it is smoothed over a few
// frames, or a small one that skips its smoothing. Two finer checks close that gap.

test('every frame moves each joint exactly its blend share of the way to the pose', () => {
  // A twin rig drawn at blend 1 shows where each joint is going; the drawn rig may
  // only cover the share of that turn its blend asks for.
  for (const subject of everySubject()) {
    const rig = subject.build();
    const twin = subject.build();
    const before = JOINTS.map(() => new THREE.Quaternion());
    try {
      for (const r of [rig, twin]) { r.setFacing(1); r.update(1); }
      for (const stretch of subject.script) {
        const frames = Math.max(1, Math.round(stretch.seconds / FRAME));
        for (let frame = 0; frame < frames; frame += 1) {
          const pose = stretch.pose(frame * FRAME);
          const amount = Math.min(1, stretch.blend?.(frame, pose) ?? BLEND);
          JOINTS.forEach((joint, i) => before[i]!.copy(rig.joints[joint].quaternion));
          rig.setPose(pose, amount);
          rig.update(FRAME);
          twin.setPose(stretch.pose(frame * FRAME), 1);
          twin.update(FRAME);
          JOINTS.forEach((joint, i) => {
            const drawn = turnBetween(before[i]!, rig.joints[joint].quaternion);
            const share = amount * turnBetween(before[i]!, twin.joints[joint].quaternion);
            assert.ok(drawn <= share + 0.02, `${subject.id} ${joint} turns ${drawn.toFixed(3)} rad where its blend ${amount.toFixed(2)} allows ${share.toFixed(3)} (${stretch.name}, frame ${frame})`);
          });
        }
      }
    } finally { rig.dispose(); twin.dispose(); }
  }
});

/** The motion layer's channels; whole-turn spins are compared round the circle. */
function layerChannels(o: Readonly<Overlay>): Record<string, number> {
  return {
    lean: o.lean, lift: o.lift, sy: o.sy, sx: o.sx, boost: o.boost, follow: o.follow,
    torsoPitch: o.torso.pitch, torsoYaw: o.torso.yaw, torsoRoll: o.torso.roll,
    headPitch: o.head.pitch, headYaw: o.head.yaw, headRoll: o.head.roll,
    arm0Swing: o.arms[0].swing, arm0Bend: o.arms[0].bend, arm1Swing: o.arms[1].swing, arm1Bend: o.arms[1].bend,
    leg0Lift: o.legs[0].lift, leg0Bend: o.legs[0].bend, leg1Lift: o.legs[1].lift, leg1Bend: o.legs[1].bend,
  };
}
const WHOLE_TURNS = ['wrist', 'spin', 'twirl'] as const;
/** Largest change any layer channel may make between two frames of one move (measured worst 0.44). */
const LAYER_STEP_LIMIT = 0.6;
/** The weapon hand flicks over as a swing lets go (measured worst 0.94, a jab's release). */
const WRIST_STEP_LIMIT = 1.2;

test('the motion layer never jumps inside a move', () => {
  for (const subject of everySubject()) {
    const rig = subject.build();
    let last: Record<string, number> | null = null;
    const turns = new Map<string, number>();
    try {
      play(rig, subject.script, (name, frame) => {
        const o = rig.drawnOverlay;
        const now = layerChannels(o);
        if (frame > 0 && last) {
          for (const [channel, value] of Object.entries(now)) {
            const step = Math.abs(value - last[channel]!);
            assert.ok(step <= LAYER_STEP_LIMIT, `${subject.id} ${channel} steps ${step.toFixed(2)} in one frame (${name}, frame ${frame})`);
          }
          for (const channel of WHOLE_TURNS) {
            const d = o[channel] - turns.get(channel)!;
            const step = Math.abs(d - Math.round(d / (2 * Math.PI)) * 2 * Math.PI);
            const limit = channel === 'wrist' ? WRIST_STEP_LIMIT : LAYER_STEP_LIMIT;
            assert.ok(step <= limit, `${subject.id} ${channel} steps ${step.toFixed(2)} in one frame (${name}, frame ${frame})`);
          }
        }
        last = now;
        for (const channel of WHOLE_TURNS) turns.set(channel, o[channel]);
      });
    } finally { rig.dispose(); }
  }
});

test('every defeat ends in a pose held exactly still', () => {
  const o = emptyOverlay();
  const input = emptyInput();
  for (const subject of everySubject()) {
    const held = defeatSeconds(subject.id);
    const persona = personaFor(subject.id);
    input.kind = 'ko';
    const at = (age: number) => { input.time = age; input.age = age; return { ...layerChannels(computeOverlay(o, persona, input)), eye: o.eye }; };
    const end = at(held);
    for (const age of [held + 1e-6, held + 0.25, held + 1, held + 7.5, held + 600]) {
      assert.deepEqual(at(age), end, `${subject.id} still moves ${(age - held).toFixed(2)} s after its defeat should hold`);
    }
    // And the body drawn holds still too, as the script plays it out.
    const rig = subject.build();
    const was = JOINTS.map(() => new THREE.Quaternion());
    const root = new THREE.Vector3();
    try {
      const beaten = [...subject.script].reverse().find(s => s.name === 'ko')!;
      play(rig, [beaten], (_name, frame) => {
        const t = frame * FRAME;
        if (t >= held + 0.4) {
          JOINTS.forEach((joint, i) => assert.ok(turnBetween(was[i]!, rig.joints[joint].quaternion) < 1e-4, `${subject.id} ${joint} still turns at ${t.toFixed(2)} s`));
          assert.ok(rig.joints.root.parent!.position.distanceTo(root) < 1e-4, `${subject.id} still slides at ${t.toFixed(2)} s`);
        }
        JOINTS.forEach((joint, i) => was[i]!.copy(rig.joints[joint].quaternion));
        root.copy(rig.joints.root.parent!.position);
      });
    } finally { rig.dispose(); }
  }
});

test('the slim fighters\' idle is alive in any 16 frames', () => {
  // Measured 0.121 to 0.158 rad; the old drawing moved 0.001 to 0.003 in its stillest 16 frames.
  for (const id of ['ace', 'shade', 'nova', 'titan', 'comet', 'frost', 'kaze']) {
    const def = CHARACTERS.find(c => c.id === id)!;
    const rig = fighterRig(def);
    const frames: THREE.Quaternion[][] = [];
    try {
      play(rig, [{ name: 'idle', seconds: 10, pose: t => withBody(poseIdle(t), 0, 0) }], () => {
        frames.push(JOINTS.map(joint => rig.joints[joint].quaternion.clone()));
      });
    } finally { rig.dispose(); }
    for (let start = 60; start + 16 <= frames.length; start += 1) {
      let most = 0;
      for (let k = start + 1; k < start + 16; k += 1) {
        for (let j = 0; j < JOINTS.length; j += 1) most = Math.max(most, turnBetween(frames[start]![j]!, frames[k]![j]!));
      }
      assert.ok(most >= 0.08, `${id} stands still in frames ${start} to ${start + 15} (no joint turns more than ${most.toFixed(3)} rad)`);
    }
  }
});

test('a jab leaves the standing pose on its first frames', () => {
  // Measured: frame 1 0.066 (ace) to 0.287 rad, frame 2 0.231 (rex) to 1.172 rad from standing.
  for (const def of CHARACTERS) {
    const rig = fighterRig(def);
    try {
      play(rig, [{ name: 'idle', seconds: 1, pose: t => withBody(poseIdle(t), 0, 0) }], () => {});
      const standing = JOINTS.map(joint => rig.joints[joint].quaternion.clone());
      const jab = def.combo[0]!;
      const total = jab.windup + jab.active + jab.recover;
      for (const [frame, least] of [[1, 0.05], [2, 0.2]] as const) {
        rig.setPose(withBody(poseAttack(jab.poseId, Math.min(1, frame / 60 / total), jab), 0, 0), SWING_BLEND);
        rig.update(FRAME);
        const most = Math.max(...JOINTS.map((joint, i) => turnBetween(standing[i]!, rig.joints[joint].quaternion)));
        assert.ok(most >= least, `${def.id} jab frame ${frame} turns no joint more than ${most.toFixed(3)} rad from standing`);
      }
    } finally { rig.dispose(); }
  }
});

test('a boss\'s striking part is inside its hitbox on the first active frame', () => {
  // The boxes of src/entities/bosses: centre (halfW + reach, height * lift) ahead of the feet,
  // halfW 0.42 times the boss's bulk (Boss.ts bulkFor).
  const bulk: Record<string, number> = { lavaGolem: 3.3, skeletonKing: 2.5 };
  const cases = [
    { boss: 'lavaGolem', move: 'punch', stretch: 'punch', reach: 1.35, lift: 0.34, w: 3.6, h: 2.8, parts: ['foreArmL', 'foreArmR'] },
    { boss: 'lavaGolem', move: 'rampage', stretch: 'rampage', reach: 0.6, lift: 0.4, w: 2.6, h: 3.2, parts: ['root'] },
    { boss: 'skeletonKing', move: 'combo', stretch: 'slam', reach: 1.25, lift: 0.36, w: 3.3, h: 2.65, parts: ['foreArmL', 'foreArmR'] },
    { boss: 'skeletonKing', move: 'combo', stretch: 'sweep', reach: 1.2, lift: 0.34, w: 4.4, h: 1.45, parts: ['foreArmL', 'foreArmR'] },
    { boss: 'skeletonKing', move: 'combo', stretch: 'landing', reach: null, lift: 0.22, w: 3.4, h: 1.8, parts: ['shinL', 'shinR'] },
  ] as const;
  for (const c of cases) {
    const def = WORLD_ONE_BOSSES.find(b => b.id === c.boss)!;
    const height = 1.8 * def.scale;
    const halfW = 0.42 * bulk[c.boss]!;
    const rig = fightRig(subjectById(c.boss), height);
    // Where the striking part rests standing side-on, the line a strike's reach is measured along.
    const side = buildApprovedRig(subjectById(c.boss), height, { stance: 0 });
    try {
      const script = bossStretches(c.boss, c.move);
      const upTo = script.findIndex(s => s.name === c.stretch);
      let checked = false;
      let standing = 0;
      play(side, script.slice(0, 1), () => {
        const box = new THREE.Box3();
        for (const part of c.parts) meshBounds(side.joints[part], box);
        standing = box.max.x;
      });
      let first = 0;
      let furthest = -Infinity;
      play(rig, script.slice(0, upTo + 1), (name, frame) => {
        const box = new THREE.Box3();
        for (const part of c.parts) meshBounds(rig.joints[part], box);
        if (name !== c.stretch) return;
        furthest = Math.max(furthest, box.max.x);
        if (frame !== 0) return;
        assert.ok(rig.drawnTurn < PROFILE_TURN, `${c.boss} ${c.stretch}: still turned ${rig.drawnTurn.toFixed(3)} rad toward the camera on its first active frame`);
        first = box.max.x;
        const x = c.reach === null ? 0 : halfW + c.reach;
        const y = height * c.lift;
        const inside = box.max.x >= x - c.w / 2 && box.min.x <= x + c.w / 2 && box.max.y >= y - c.h / 2 && box.min.y <= y + c.h / 2;
        assert.ok(inside, `${c.boss} ${c.stretch}: ${c.parts.join(' and ')} x ${box.min.x.toFixed(2)} to ${box.max.x.toFixed(2)}, y ${box.min.y.toFixed(2)} to ${box.max.y.toFixed(2)} miss the box at ${x.toFixed(2)}, ${y.toFixed(2)}`);
        checked = true;
      });
      assert.ok(checked, `${c.boss} ${c.stretch} never drawn`);
      // A reaching strike is already most of its way out when it lands, never trailing its box
      // (measured 0.67 to 0.98 of the way from standing to its furthest reach; a drawn lag reads 0.32 to 0.75).
      // The landing stamps down where it stands, so it has no reach to cover.
      if (c.reach !== null) {
        const share = (first - standing) / (furthest - standing);
        assert.ok(share >= 0.6, `${c.boss} ${c.stretch}: on the first active frame the strike is ${share.toFixed(2)} of its way out`);
      }
    } finally { rig.dispose(); side.dispose(); }
  }
});

test('an enemy\'s striking part is inside its hitbox on the first active frame', () => {
  // Arms strike where there are arms; a body without them strikes with all of itself.
  const striker: Record<string, readonly ('foreArmL' | 'foreArmR' | 'root')[]> = {
    poke: ['foreArmL', 'foreArmR'], slam: ['foreArmR', 'foreArmL'], lunge: ['root'], swoop: ['root'],
  };
  let checked = 0;
  for (const def of ENEMIES) {
    const attack = def.attack;
    if (attack.projectile || attack.hitbox.w <= 0) continue;
    const rig = fightRig(subjectById(def.id), def.proportions.height);
    try {
      const armed = !rig.joints.foreArmR.name.startsWith('approved-unused');
      const parts = armed ? striker[attack.poseId] ?? ['foreArmR'] : ['root'] as const;
      const firstActive = Math.ceil(attack.windup * 60 - 1e-9);
      let seen = false;
      play(rig, enemyStretches(def, 'attack').slice(0, 3), (name, frame) => {
        if (name !== attack.poseId || frame !== firstActive) return;
        assert.ok(rig.drawnTurn < PROFILE_TURN, `${def.id} ${attack.poseId}: still turned ${rig.drawnTurn.toFixed(3)} rad toward the camera on its first active frame`);
        const box = new THREE.Box3();
        for (const part of parts) meshBounds(rig.joints[part], box);
        const hb = attack.hitbox;
        const inside = box.max.x >= hb.x - hb.w / 2 && box.min.x <= hb.x + hb.w / 2
          && box.max.y >= hb.y - hb.h / 2 && box.min.y <= hb.y + hb.h / 2;
        assert.ok(inside, `${def.id} ${attack.poseId}: ${parts.join(' and ')} x ${box.min.x.toFixed(2)} to ${box.max.x.toFixed(2)}, y ${box.min.y.toFixed(2)} to ${box.max.y.toFixed(2)} miss the hitbox`);
        seen = true;
      });
      assert.ok(seen, `${def.id} ${attack.poseId} never drawn`);
      checked += 1;
    } finally { rig.dispose(); }
  }
  assert.ok(checked >= 8, `only ${checked} enemy attacks checked`);
});
