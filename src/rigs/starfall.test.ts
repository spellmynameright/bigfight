import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BOSSES, WORLD_ONE_BOSSES, bossById } from '../data/enemies';
import { stageById } from '../data/stages';
import { TELEGRAPH_TINT } from '../entities/Boss';
import { bloomScore } from '../entities/bosses/BellBloom';
import { Encounter } from '../entities/bosses/Encounter';
import { crabScore } from '../entities/bosses/GaleCrab';
import { owlScore } from '../entities/bosses/OrbitOwl';
import { SUBJECTS } from '../mockup/styles/catalog';
import { Body } from '../physics/Body';
import { buildColliders } from '../physics/collision';
import { castUniformsOf, hasCastFinish, LIGHT_ROLES } from '../render/castFinish';
import { DEFAULT_FX_SETTINGS, setFxSettingsSource } from '../render/fx/viewSettings';
import { ARENA_PRESENTATION } from '../render/presentation';
import { bossArrival, BOSS_ARRIVALS } from '../show/poses';
import { HALF_DEPTH, LIP_OVERHANG } from '../stages/platformArt';
import { buildBossRig } from './bossBuilders';
import { defeatSeconds } from './motionLayer';
import { BossPoseJoin, FRAME, HIT_FOLD_BLEND } from './motionScript';
import { poseAttack, poseHit, poseIdle, poseKO, poseRecover, poseTumble, type Pose } from './poses';
import { change, LEAST_CHANGE, outline } from './testOutline';

const cast = BOSSES.filter(def => !WORLD_ONE_BOSSES.includes(def));
const scores = new Map([['galeCrab', crabScore], ['bellBloom', bloomScore], ['orbitOwl', owlScore]]);
const look = ARENA_PRESENTATION ? 'standard' : 'classic';
const position = (node: THREE.Object3D) => node.getWorldPosition(new THREE.Vector3());
function fingerprint(root: THREE.Object3D) {
  const values: number[] = [];
  root.updateMatrixWorld(true);
  root.traverse(node => values.push(...node.matrixWorld.elements));
  assert.ok(values.every(Number.isFinite));
  return values;
}

test(look + ' Starfall models have independent paint, portrait eyes, shadows and resources', () => {
  assert.deepEqual(cast.map(def => def.id), [...scores.keys()]);
  assert.equal(SUBJECTS.length, 27);
  assert.deepEqual(SUBJECTS.filter(s => s.family === 'boss').map(s => s.id), WORLD_ONE_BOSSES.map(d => d.id));
  for (const def of cast) {
    const rig = buildBossRig(def.id, def);
    const root = rig.root;
    const resources = new Set<THREE.BufferGeometry | THREE.Material>();
    const colors = new Map<THREE.MeshStandardMaterial | THREE.MeshToonMaterial, THREE.Color>();
    try {
      assert.equal(root.userData.castBody, true);
      assert.equal(root.children.filter(n => n.userData.outlineHull).length, Number(ARENA_PRESENTATION));
      root.traverse(n => {
        if (!(n instanceof THREE.Mesh) || n.userData.outlineHull) return;
        resources.add(n.geometry);
        resources.add(n.material);
        if (n.name === 'approved-ground-shadow') return;
        const paint = n.material;
        if (ARENA_PRESENTATION) {
          assert.ok(paint instanceof THREE.MeshStandardMaterial && hasCastFinish(paint));
          assert.equal(castUniformsOf(paint)!.castLampGain.value, LIGHT_ROLES.boss);
        } else assert.ok(paint instanceof THREE.MeshToonMaterial);
        colors.set(paint, paint.color.clone());
      });
      for (const r of resources) r.addEventListener('dispose', () => resources.delete(r));
      for (const hex of Object.values(def.palette)) assert.ok([...colors.values()].some(c => c.getHex() === hex));
      rig.setShadow(null, 0);
      rig.setPose(poseIdle(0), 1);
      root.rotation.y = -Math.PI / 2;
      root.updateMatrixWorld(true);
      const head = rig.portraitHead!;
      const box = new THREE.Box3().setFromObject(head);
      const size = box.getSize(new THREE.Vector3());
      const radius = Math.max(size.x * 0.55, size.y * 0.65);
      const center = box.getCenter(new THREE.Vector3());
      center.y -= size.y * 0.1;
      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
      camera.position.set(center.x, center.y, box.max.z + radius / Math.tan(Math.PI / 12));
      camera.updateMatrixWorld(true);
      const eyes = ['eye-left', 'eye-right'].map(name => head.getObjectByName(name)!);
      const projected = eyes.map(eye => position(eye).project(camera));
      assert.ok(projected[1]!.x - projected[0]!.x > 0.4, def.id + ' portrait eye spacing');
      for (const pt of projected) assert.ok(Math.abs(pt.x) < 0.75 && Math.abs(pt.y) < 0.65, def.id);
      root.rotation.y = 0;
      rig.setFacing(1);
      rig.setShadow(0, 0);
      const shadow = root.getObjectByName('approved-ground-shadow')!;
      const wide = shadow.scale.x;
      rig.setShadow(-4, 1);
      assert.ok(shadow.visible && shadow.scale.x < wide && shadow.position.y < -3.9);
      rig.setGhostOpacity(0.5);
      for (const c of colors.keys()) assert.equal(c.opacity, 0.5);
      rig.setGhostOpacity(1);
      const tint = new THREE.Color(def.palette.accent);
      rig.flashColor(def.palette.accent, 0.6, TELEGRAPH_TINT);
      for (const [c, base] of colors) assert.deepEqual(c.color, base.clone().lerp(tint, TELEGRAPH_TINT));
      rig.update(0.7);
      for (const [c, base] of colors) assert.deepEqual(c.color, base);
      rig.setAngry!(true);
      assert.ok([...colors].some(([c, base]) => !c.color.equals(base)));
      rig.setAngry!(false);
      for (const [c, base] of colors) assert.deepEqual(c.color, base);
    } finally { rig.dispose(); }
    assert.equal(resources.size, 0);
  }
});

function beatPose(e: Encounter) {
  return e.phase === 'recover' ? poseRecover()
    : poseAttack(e.beat!.attack.poseId, e.phase === 'warn' ? e.progress * 0.3 : 0.35 + e.progress * 0.42);
}

test(look + ' Bell Bloom keeps both eyes and smile ahead of the Clock Garden canopy', t => {
  const def = bossById('bellBloom');
  const stage = buildColliders(stageById('clockgarden'));
  const canopy = stage.oneWays.find(p => p.minX < 0 && p.maxX > 0);
  assert.ok(canopy);
  // Classic uses a 3-unit slab with a lip 105% as deep.
  const front = ARENA_PRESENTATION ? HALF_DEPTH + LIP_OVERHANG : 3 * 1.05 / 2;
  const box = new THREE.Box3();
  for (const dir of [-1, 1] as const) {
    const rig = buildBossRig(def.id, def);
    try {
      rig.setFacing(dir);
      const features = ['eye-left', 'eye-right', 'smile', 'flower-face'].map(name => rig.root.getObjectByName(name)!);
      const nearest = features.map(() => Infinity);
      const measure = (pose: Pose, blend = 1) => {
        rig.setPose(pose, blend);
        rig.root.updateMatrixWorld(true);
        features.forEach((part, i) => {
          // Include the entire animated mesh, even when the eye closes on impact.
          box.setFromObject(part, true);
          nearest[i] = Math.min(nearest[i]!, box.min.z);
        });
      };
      measure(poseHit(), HIT_FOLD_BLEND);
      measure(bossArrival(BOSS_ARRIVALS[def.id]!, 0));
      measure(poseIdle(0));
      box.setFromObject(rig.portraitHead!, true);
      assert.ok(box.min.y < canopy.y && box.max.y > canopy.y, 'the grounded face spans the canopy');
      measure(poseHit(), HIT_FOLD_BLEND);
      measure(poseHit());
      measure(poseTumble(0.1));
      const body = new Body(0.42 * 2.7, 1.8 * def.scale);
      body.grounded = true;
      const score = new Encounter(bloomScore);
      rig.trackEncounter!(score);
      rig.setAngry!(true);
      const join = new BossPoseJoin();
      const player = { alive: true, body: { pos: { x: dir * 6, y: canopy.y } } };
      // The last tier includes every attack and a recovery after the closing peal.
      for (let frame = 0; frame < 600; frame++) {
        score.step(body, stage, [player], 0.24);
        rig.update(FRAME);
        if (!score.beat) continue;
        assert.equal(score.beat.dir, dir);
        const pose = beatPose(score);
        measure(pose, join.blend(pose, 1));
        if (score.phase === 'recover' && score.progress === 1) break;
      }
      assert.equal(score.phase, 'recover');
      assert.equal(score.progress, 1);
      t.diagnostic(`facing ${dir}, lip z=${front.toFixed(3)}, minimum z ` +
        features.map((part, i) => part.name + ' ' + nearest[i]!.toFixed(3)).join(', '));
      features.forEach((part, i) => assert.ok(Number.isFinite(nearest[i]) && nearest[i]! > front, part.name));
    } finally { rig.dispose(); }
  }
});

for (const def of cast) {
  test(look + ' ' + def.name + ' blinks, enters, recoils, rests, and holds a grounded defeat', () => {
    const rig = buildBossRig(def.id, def);
    rig.setFacing(1);
    const body = rig.joints!.root!;
    const eyes = ['eye-left', 'eye-right'].map(n => body.getObjectByName(n)!);
    try {
      const stand = fingerprint(body);
      rig.setPose(bossArrival(BOSS_ARRIVALS[def.id]!, def.id === 'bellBloom' ? 0 : 0.55), 1);
      assert.notDeepEqual(fingerprint(body), stand);
      rig.update(3.45);
      rig.setPose(poseIdle(3.45), 1);
      assert.ok(eyes.every(e => e.scale.y < 0.2));
      rig.update(0.2);
      rig.setPose(poseIdle(3.65), 1);
      assert.ok(eyes.every(e => e.scale.y > 0.95));
      assert.notDeepEqual(fingerprint(body), stand);
      rig.setPose(poseHit(), 1);
      assert.ok(eyes.every(e => e.scale.y < 0.2));
      const hit = fingerprint(body);
      rig.setPose(poseRecover(0), 1);
      const tired = fingerprint(body);
      assert.notDeepEqual(tired, hit);
      rig.setPose(poseRecover(0.8), 1);
      assert.notDeepEqual(fingerprint(body), tired);
      rig.setPose(poseKO(defeatSeconds(def.id)), 1);
      const end = fingerprint(body);
      assert.ok(eyes.every(e => e.scale.y < 0.1));
      assert.ok(Math.abs(new THREE.Box3().setFromObject(body, true).min.y) < 0.06);
      rig.update(5);
      rig.setPose(poseKO(6), 1);
      assert.deepEqual(fingerprint(body), end);
      setFxSettingsSource(() => ({ ...DEFAULT_FX_SETTINGS, reducedMotion: true }));
      rig.setPose(poseIdle(0), 1);
      const still = fingerprint(body);
      rig.update(1);
      rig.setPose(poseIdle(1), 1);
      assert.deepEqual(fingerprint(body), still);
    } finally { setFxSettingsSource(() => DEFAULT_FX_SETTINGS); rig.dispose(); }
  });

  test(look + ' ' + def.name + ' telegraphs the real score at phone size and lands on the live tick', () => {
    const score = scores.get(def.id)!;
    const height = 1.8 * def.scale;
    const rig = buildBossRig(def.id, def);
    const body = new Body(0.42 * (def.id === 'galeCrab' ? 3.5 : def.id === 'bellBloom' ? 2.7 : 3.2), height);
    body.grounded = true;
    const stage = { solids: [{ minX: -13, maxX: 13, minY: -1, maxY: 0 }], oneWays: [] };
    const root = rig.joints!.root!;
    const seen = new Set<string>();
    const problems: string[] = [];
    try {
      rig.setFacing(1);
      rig.setPose(poseIdle(0), 1);
      const standing = new Map(([-1, 1] as const).map(sign => {
        rig.setFacing(sign);
        return [sign, outline(rig, height)];
      }));
      for (const [tier, hp] of [1, 0.54, 0.24].entries()) {
        const e = new Encounter(score);
        rig.trackEncounter!(e);
        rig.setAngry!(tier > 0);
        const join = new BossPoseJoin();
        const joints = new Map<THREE.Group, THREE.Quaternion>();
        root.traverse(n => { if (n instanceof THREE.Group) joints.set(n, n.quaternion.clone()); });
        const player = { alive: true, body: { pos: { x: tier === 1 ? -6 : 6, y: tier === 1 ? 5 : 0 } } };
        let count = 0;
        let windup = standing.get(1)!;
        for (let frame = 0; frame < 1000 && count < score(tier, 0).length; frame++) {
          e.step(body, stage, [player], hp);
          const b = e.beat;
          if (!b) continue;
          const id = b.attack.id;
          rig.setFacing(b.dir);
          // Knockback during a lash cannot carry the locked lane away with the flower.
          rig.root.position.x = id === 'bellBloomVine' && e.phase === 'strike' && e.age > 0 ? 0.7 : 0;
          const pose = beatPose(e);
          rig.setPose(pose, join.blend(pose, 1));
          rig.update(FRAME);
          for (const [part, before] of joints) {
            const turn = before.angleTo(part.quaternion);
            if (turn > 1.25 + 1e-6) problems.push(id + ' ' + e.phase + e.age + ' ' + part.name + ' turns ' + turn.toFixed(2));
            before.copy(part.quaternion);
          }
          if (def.id === 'bellBloom' && (id !== 'bellBloomVine' || e.phase !== 'strike')) {
            assert.equal(root.getObjectByName('vine-lash')!.visible, false);
          }
          if (e.phase === 'warn' && e.progress === 1) {
            windup = outline(rig, height);
            if (id === 'bellBloomToll' || id === 'bellBloomPeal') {
              const echo = root.getObjectByName('echo-vine')!;
              assert.equal(echo.rotation.z < -0.5, id === 'bellBloomPeal', 'both arms conduct the final peal');
            }
            if (id === 'galeCrabGust') assert.ok(root.getObjectByName('fish-kite')!.scale.x < 0.6);
          }
          if (e.phase !== 'strike') continue;
          if (e.age === 0) {
            seen.add(id);
            if (id === 'galeCrabGust') assert.ok(root.getObjectByName('fish-kite')!.scale.x > 1.5);
            if (id === 'orbitOwlEclipse') assert.ok(root.getObjectByName('astrolabe')!.scale.x > 1.6);
            if (id === 'orbitOwlWings') {
              const high = b.hits[0]!.y > b.launch!.y;
              assert.equal(root.getObjectByName('wing-right')!.rotation.z > 0, high);
            }
            const strike = outline(rig, height);
            const w = change(standing.get(b.dir)!, windup), s = change(standing.get(b.dir)!, strike);
            if (Math.min(w, s) < LEAST_CHANGE || change(windup, strike) < 0.19)
              problems.push(id + ' tier ' + tier + ' wind/strike/delta ' + [w, s, change(windup, strike)].map(n => n.toFixed(2)));
            if (id === 'galeCrabSlam' || id === 'galeCrabPincer' || id === 'galeCrabSkitter') {
              for (const hit of b.hits) {
                const back = (hit.x - (b.launch?.x ?? 0)) * b.dir < 0;
                const claw = root.getObjectByName(back ? 'back-claw' : 'great-claw')!.getObjectByName('palm')!;
                const p = position(claw);
                if (Math.abs(p.x + (b.launch?.x ?? 0) - hit.x) > hit.w / 2 || Math.abs(p.y - hit.y) > hit.h / 2)
                  problems.push(id + ' misses ' + p.toArray().map(n => n.toFixed(2)));
              }
            }
          }
          if (id === 'bellBloomVine') {
            const hit = b.hits[0]!;
            const vine = root.getObjectByName('vine-lash')!;
            assert.ok(vine?.visible, 'the vine reaches across the locked lane');
            rig.root.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(vine, true);
            assert.ok(Math.abs(box.min.x - (hit.x - hit.w / 2)) < 0.15 && Math.abs(box.max.x - (hit.x + hit.w / 2)) < 0.15);
            assert.ok(box.min.y >= hit.y - hit.h / 2 && box.max.y <= hit.y + hit.h / 2);
          }
          if (b.diveSteps) {
            const wing = root.getObjectByName('wing-right')!;
            if (e.age === b.diveSteps - 2) assert.ok(wing.rotation.z > 0.5, 'wings up through descent');
            if (e.age === b.diveSteps - 1) assert.ok(wing.rotation.z < -0.45, 'wing spread on landing');
          }
          if (e.progress === 1) count++;
        }
        assert.equal(count, score(tier, 0).length);
      }
      assert.equal(seen.size, 4);
      assert.deepEqual(problems, []);
    } finally { rig.dispose(); }
  });
}
