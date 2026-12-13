import { BOSSES } from '../data/enemies';
import { actInStory } from './bossStoryStage';
import { bossStories, STORY_SECONDS } from './bossStories';
import { duels, duelTime } from './originDuels';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { WEAPONS } from '../data/weapons';
import { DEFAULT_FX_SETTINGS } from '../render/fx/viewSettings';
import { SIDEKICKS } from '../data/sidekicks';
import { castLook } from '../mockup/styles/cast';
import { subjectById } from '../mockup/styles/catalog';
import { setVoltModelled, VOLT_MODELLED_URL } from '../mockup/styles/voltModelled';
import { buildApprovedRig, setPlaytestLook } from '../rigs/ApprovedRig';
import type { Rig } from '../rigs/FighterRig';
import { poseAttack, poseFightStance } from '../rigs/poses';
import { IntroActing } from './introActing';
import { introThemes } from './introThemes';
import { dragonFlight } from './kiteport';
import { PoseFollow } from './poseFollow';
import { storyFrame, storyPose } from './storyMotion';

// Independent solids inside the sculpt, in head and spine space. Test visible
// vertices of the whole gauntlet, including the cuff, thumb and fingertips.
type Solid = [y: number, z: number, width: number, height: number, depth: number];
const face: Record<string, Solid> = {
  volt: [.11,.04,.42,.36,.38], kaze: [.02,.01,.33,.33,.31], grim: [-.07,.1,.71,.62,.57],
  ace: [.02,.01,.31,.32,.27], blaze: [.01,.04,.34,.33,.33], nova: [.02,0,.34,.32,.29],
  shade: [.045,0,.37,.35,.31], titan: [.06,.01,.35,.34,.28], comet: [0,.05,.63,.57,.52],
  rex: [0,.14,.36,.32,.49], frost: [0,.035,.7,.62,.55], miniDragon: [0,.13,.65,.55,.63],
};
const chest: Record<string, Solid> = {
  volt: [.66,0,.55,.55,.33], kaze: [.56,0,.34,.48,.19], grim: [1.32,0,.9,.83,.67],
  ace: [.46,0,.4,.44,.27], blaze: [.49,0,.49,.48,.28], nova: [.44,0,.41,.44,.27],
  shade: [.44,0,.45,.44,.27], titan: [.78,0,.68,.71,.39], comet: [1.32,0,.53,.69,.39],
  rex: [.41,0,.53,.41,.27], frost: [1.32,0,.86,.77,.64], miniDragon: [1.08,0,.59,.66,.5],
};

function inspectArms(id: string, rig: Rig) {
  const j = rig.joints;
  const meshes: THREE.Mesh[] = [];
  for (const arm of [j.foreArmL, j.foreArmR]) {
    arm.traverseVisible(n => {
      if (n instanceof THREE.Mesh && !n.userData.outline && !rig.weaponSocket.getObjectById(n.id)) meshes.push(n);
    });
  }
  assert.ok(meshes.length && face[id] && chest[id], id);
  const inverse = new THREE.Matrix4(), local = new THREE.Matrix4();
  const point = new THREE.Vector3();
  return () => {
    rig.root.updateWorldMatrix(true, true);
    for (const [node, solid] of [[j.head, face[id]!], [j.torso, chest[id]!]] as const) {
      const [y,z,w,h,d] = solid;
      inverse.copy(node.matrixWorld).invert();
      for (const mesh of meshes) {
        local.multiplyMatrices(inverse, mesh.matrixWorld);
        const pos = mesh.geometry.attributes.position!;
        for (let i = 0; i < pos.count; i++) {
          point.fromBufferAttribute(pos, i).applyMatrix4(local);
          if ((point.x/w)**2 + ((point.y-y)/h)**2 + ((point.z-z)/d)**2 < 1) return node === j.head ? 'face' : 'chest';
        }
      }
    }
  };
}

test.before(async () => {
  const bytes = readFileSync(new URL(VOLT_MODELLED_URL));
  await setVoltModelled(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
});

function watchElbows(rig: Rig) {
  const elbows = [rig.joints.foreArmL, rig.joints.foreArmR];
  const previous = elbows.map(() => new THREE.Quaternion());
  return (cut: boolean) => {
    let reversal = false;
    for (const [i, elbow] of elbows.entries()) {
      const last = previous[i]!;
      if (!cut && last.angleTo(elbow.quaternion) > Math.PI / 2) reversal = true;
      last.copy(elbow.quaternion);
    }
    return reversal;
  };
}

for (const fps of [30, 60, 120]) test('gloves clear the face and chest through story, combo and recovery at ' + fps + ' fps', () => {
  const failures: string[] = [];
  for (const { id } of [...CHARACTERS,...SIDEKICKS]) {
    const rig = buildApprovedRig(subjectById(id), 1.8, { look: castLook(id) });
    const def = CHARACTERS.find(c => c.id === id);
    const theme = introThemes[id]!;
    const entrance = 1.15 + theme.seconds;
    const hits = def?.combo ?? [];
    const end = entrance + hits.reduce((n,hit) => n + hit.windup + hit.active + hit.recover, 0);
    const acting = new IntroActing(id, rig, end);
    const follow = new PoseFollow();
    try {
      if (!def && id !== 'miniDragon') {
        // The drone and wisp have no articulated hands.
        assert.match(rig.joints.foreArmL.name, /unused/);
        assert.match(rig.joints.foreArmR.name, /unused/);
        continue;
      }
      const inspect = inspectArms(id, rig);
      const dragon = !def && dragonFlight(rig.root, new THREE.PerspectiveCamera());
      const joints = PoseFollow.jointsOf(rig.root, rig.weaponSocket);
      const reversed = watchElbows(rig);
      let last: string | undefined;
      const lastHit = hits[hits.length - 1];
      const finish = end - (lastHit ? lastHit.active + lastHit.recover : 0);
      let t = 0;
      for (let frame = 0; t < end + 13; frame++) {
        const dt = (t >= 10 + entrance && t < 10 + finish + .4 && def ? .66 : 1) / fps;
        const pose = () => {
          if (!def) return { motion: { kind: 'ready' as const, time: t } };
          if (t < 10) return storyPose(id,t);
          if (t < 10 + entrance) return theme.arrive!((t-10)/entrance).pose;
          let age = t - 10 - entrance;
          for (const hit of hits) {
            const length = hit.windup + hit.active + hit.recover;
            if (age < length) return poseAttack(hit.poseId, age/length, hit);
            age -= length;
          }
          return poseFightStance(t);
        };
        const target = pose();
        rig.setPose(target, 1);
        if (def) follow.follow(joints, (target.dance ? 2.35 : 1) * dt, frame === 0 || frame === 10 * fps);
        if (def) rig.setPose(target, 0);
        rig.update(dt);
        if (dragon) dragon.pose(t);
        acting.draw(t, () => {
          if (reversed(frame === 0 || frame === 10 * fps)) failures.push(id + ' elbow reversal at frame ' + frame);
          const fault = inspect();
          if (fault && fault !== last) failures.push(id + ' ' + fault + ' at frame ' + frame);
          last = fault;
        });
        t = frame < 10 * fps ? (frame + 1) / fps : t + dt;
      }
    } finally { acting.dispose(); rig.dispose(); }
  }
  assert.equal(failures.length, 0, failures.join(', '));
});

test('action scenes keep hands clear and preserve actor placement through the camera change', async () => {
  const gradient = () => ({ addColorStop() {} });
  const paint = new Proxy({ createRadialGradient: gradient, createLinearGradient: gradient },
    { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) });
  const browser = globalThis as { document?: unknown };
  const previous = browser.document;
  browser.document = { createElement: () => ({ getContext: () => paint }) };
  setPlaytestLook(castLook);
  try {
    const { ACTION_SECONDS, WeaponShow, takes } = await import('./weaponShow');
    const failures = [];
    for (const item of [...WEAPONS, ...Object.keys(duels)]) {
      const camera = new THREE.PerspectiveCamera(26, 2, .1, 100);
      const show = new WeaponShow(item, camera, DEFAULT_FX_SETTINGS, false);
      try {
        const hero = show['hero'];
        const inspect = inspectArms(hero.def.id, hero.rig);
        const duration = typeof item === 'string' ? 5 : takes[item.id]!.seconds ?? ACTION_SECONDS;
        let approach = Infinity, exitX = 0;
        if (typeof item === 'string' && item !== 'volt' && item !== 'shade') {
          const previous = storyFrame(item, duelTime(item) - 1/60);
          show.draw(() => {
            camera.updateMatrixWorld();
            const feet = hero.group.getWorldPosition(new THREE.Vector3()).project(camera);
            assert.ok(Math.abs(50 * (1 + feet.x) - previous.x) < 1, item + ' jumps into combat');
            assert.ok(Math.abs(50 * (1 - feet.y) - (previous.y + previous.size * 32)) < 2, item + ' changes floor');
          });
        }
        const previousTorso = new THREE.Quaternion();
        const reversed = watchElbows(hero.rig);
        for (let n = 0; n < duration * 60; n++) {
          show.update(1/60);
          let fault;
          show.draw(() => {
            fault = inspect();
            // Check the actual drawn joints, including the frame that enters hitstop.
            const torso = hero.rig.joints.torso.quaternion;
            const turn = THREE.MathUtils.radToDeg(previousTorso.angleTo(torso));
            if (n && turn > 14) failures.push([hero.def.id, 'torso snap', n + 1, turn]);
            previousTorso.copy(torso);
            if (reversed(n === 0)) failures.push([hero.def.id, 'elbow reversal', n + 1]);

            // Keep the ice crown clear of the visor during the rush into the jab.
            if (item === 'volt' && n >= 115 && n < 135) {
              const head = hero.rig.joints.head.getWorldPosition(new THREE.Vector3());
              const ice = show['cast'][2]!.rig.joints.head.getWorldPosition(new THREE.Vector3());
              approach = Math.min(approach, head.x - ice.x);
            }
            if (n === duration * 60 - 1) {
              camera.updateMatrixWorld();
              exitX = 50 * (1 + hero.group.getWorldPosition(new THREE.Vector3()).project(camera).x);
            }
          });
          if (fault) {
            failures.push([hero.def.id, typeof item === 'string' ? 'duel' : item.id, n, fault]);
            break;
          }
        }
        if (typeof item === 'string') {
          if (approach < 1.12) failures.push(['Volt crowds the ice ghost', approach]);
          const next = storyFrame(item, duelTime(item));
          if (Math.abs(exitX - next.x) > 1) failures.push([item, 'jumps after combat', exitX, next.x]);
        }
      } finally { show.dispose(); }
    }
    assert.deepEqual(failures, []);
  } finally {
    setPlaytestLook(undefined);
    if (previous === undefined) delete browser.document;
    else browser.document = previous;
  }
});

test('every winning fighter clears the face and chest in each boss story', () => {
  const failures: string[] = [];
  for (const { id: characterId } of CHARACTERS) {
    const rig = buildApprovedRig(subjectById(characterId), 1.8, { look: castLook(characterId) });
    try {
      actInStory(rig, { characterId, bossId: BOSSES[0]!.id }, 0);
      const inspect = inspectArms(characterId, rig);
      for (const { id: bossId } of BOSSES) {
        const times = bossStories[bossId].actions.map(([time]) => time);
        // Sample the transitions too. The elbow can swing through a face between two clear poses.
        for (let frame = 0; frame <= STORY_SECONDS * 60; frame++) times.push(frame / 60);
        for (const time of times) {
          actInStory(rig, { characterId, bossId }, time);
          const fault = inspect();
          if (fault) {
            failures.push([characterId, bossId, time, fault].join(' '));
            break;
          }
        }
      }
    } finally { rig.dispose(); }
  }
  assert.deepEqual(failures, []);
});
