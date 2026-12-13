import * as THREE from 'three';
import { bossById, enemyById } from '../data/enemies';
import type { BossVictory } from '../match/bossVictory';
import { buildBossRig } from '../rigs/bossBuilders';
import { buildEnemyRig, type MobRig } from '../rigs/enemyBuilders';
import type { Rig } from '../rigs/FighterRig';
import { poseIdle, poseRecover } from '../rigs/poses';
import { actingAt, bossStories, panelAt, type Shot } from './bossStories';
import { BossStoryProps, firstFlight } from './bossStoryProps';
import { clearIntroArms } from './introClearance';
import { MenuStage } from './menuStage';
import { gesturePose } from './storyMotion';

const ease = THREE.MathUtils.smoothstep;
const hop = (t: number, a: number, b: number) => {
  const p = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
  return 4 * p * (1 - p);
};

function danceStep(t: number) {
  if (t < 33 || (t > 38.5 && t < 45.7)) return 0;
  const phase = (t < 39 ? t - 33 : t - 45.7) % 1.5;
  return hop(phase, 0, 0.32) * 0.55 + hop(phase, 0.375, 0.7) * 0.55 + hop(phase, 0.79, 1.49);
}

function approach(bossId: BossVictory['bossId'], t: number) {
  // Two short steps toward the shared prop and back, planted while they work.
  let start: number;
  switch (bossId) {
    case 'giantGhost':
      start = 25;
      break;
    case 'lavaGolem':
      start = 26;
      break;
    case 'galeCrab':
      start = 31;
      break;
    case 'orbitOwl':
      start = 31.5;
      break;
    default:
      return 0;
  }
  return ease(t, start, start + 0.88) - ease(t, start + 5, start + 5.88);
}

export function actInStory(hero: Rig, { bossId, characterId }: BossVictory, time: number) {
  const { from, to, amount } = actingAt(bossId, time);
  // The near glove must stay below the face in profile, even when pointing up.
  const settle = bossId === 'lavaGolem' ? ease(time, 46.64, 47.49) : 0;
  const pose = settle ? gesturePose('wave', 'watch', settle, time) : gesturePose(from, to, amount, time);
  pose.armL.z = Math.min(pose.armL.z, 1.13);
  const speaking = bossStories[bossId].lines[panelAt(bossStories[bossId], time)]?.[1] === 'hero';
  pose.head.z += speaking ? 0.058 * Math.sin(10 * time) : 0.029 * Math.sin(3 * time);
  pose.torso.z += 0.021 * Math.sin(3.8 * time);
  if (bossId === 'giantEagle') {
    const jump = hop(time, 29.34, 30.24);
    pose.head.z += 0.37 * firstFlight(time - 22.2).lift;
    pose.armL.z -= 1.85 * jump;
    pose.legL.z += 0.58 * jump;
    pose.shinL.z -= 0.81 * jump;
    pose.shinR.z -= 0.4 * jump;
  }
  if (bossId === 'lavaGolem') {
    // Follow the popcorn up, then drop the waving hand and lean in to check on Ember.
    pose.head.z += 0.28 * hop(time, 45.94, 47.19) - 0.18 * settle;
    pose.torso.z -= 0.16 * settle;
  }
  const stride = Math.sin(approach(bossId, time) * Math.PI * 2);
  pose.legL.z += 0.28 * stride;
  pose.legR.z -= 0.28 * stride;
  pose.shinL.z -= 0.32 * Math.max(0, stride);
  pose.shinR.z -= 0.32 * Math.max(0, -stride);
  hero.setPose(pose, 1);
  // The rig restores its built-in props on each pose. Leave both hands free for acting.
  hero.root.traverse(node => {
    if (node.userData.studioWeapon) node.visible = false;
  });
  clearIntroArms(characterId, hero, characterId === 'shade' ? 0.04 : 0);
}

/** Fold the primaries at rest, tuck the feet on takeoff and flare before touchdown. */
function flyPico(bird: MobRig, t: number) {
  const { x, y, z, roll, lift } = firstFlight(t);
  const nerves = hop(t, -15.2, -11.6) + hop(t, -4, -0.1);
  const tryFlapping = hop(t, -3.75, -2.2) + hop(t, 4.27, 5.32);
  const landing = hop(t, 12.46, 13.17);
  const dip = hop(t, 8.12, 8.75) + landing;
  bird.root.scale.y = bird.root.scale.x * (1 - 0.21 * dip + 0.06 * hop(t, 13.17, 13.52));
  const flare = hop(t, 11.88, 12.7);
  const proud = ease(t, 12.9, 13.65);
  const answer = hop(t, 13.55, 14.15) + 0.8 * hop(t, 14.15, 14.8);
  const spread = ease(t, 8.26, 8.75) - ease(t, 12.65, 13.45);
  const flap = Math.sin(19 * (t - 8.47));
  const joints = bird.joints;
  if (joints) {
    const fan =
      -0.58 +
      0.66 * spread +
      0.64 * spread * flap * (1 - flare) +
      0.73 * flare +
      0.94 * proud +
      0.37 * answer +
      0.61 * hop(t, 13.83, 15.18) * Math.sin(18 * t) +
      tryFlapping * (0.58 + 0.32 * Math.sin(18 * t));
    for (const side of [-1, 1]) {
      const wing = side === -1 ? joints.armL : joints.armR;
      wing?.rotation.set(0.11 * lift, side * (0.26 - 0.28 * spread), side * fan);
      const leg = side === -1 ? joints.legL : joints.legR;
      const foot = side === -1 ? joints.shinL : joints.shinR;
      if (leg) leg.rotation.x = 0.95 * lift + 0.55 * dip;
      if (foot) foot.rotation.x = 0.75 * lift - 0.72 * dip;
    }
    joints.head?.rotation.set(
      (0.18 + 0.13 * Math.sin(13 * t)) * nerves - 0.23 * lift - 0.3 * proud + 0.25 * answer,
      -0.3 + 0.27 * Math.sin(t * 3.4) * nerves + 0.54 * ease(t, 12.7, 13.8),
      0.28 * Math.sin(5 * t) * nerves + 0.22 * hop(t, 23.25, 25.8),
    );
    if (joints.torso) joints.torso.rotation.x = 0.32 * dip + 0.2 * lift - 0.21 * flare - 0.1 * proud;
  }
  // Roll about the bird's chest in screen space. Its local origin is at its feet.
  const pivot = 0.33;
  bird.root.rotation.order = 'ZXY';
  bird.root.rotation.z = roll;
  return { x: x + pivot * Math.sin(roll), y: y + pivot * (1 - Math.cos(roll)) - 0.027 * dip, z, shadowX: x, lift };
}

/** The models have different origins, wing spans and sizes. Fit the visible cast once at rest. */
function fit(rig: MobRig, height: number, width: number, yaw: number) {
  rig.setShadow(null, 0);
  rig.setPose(poseIdle(0), 1);
  rig.root.rotation.y = yaw;
  rig.root.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  rig.root.traverseVisible(mesh => {
    // The outline hull is skinned. Its bind-pose vertices extend below the feet.
    if (!(mesh instanceof THREE.Mesh) || mesh.userData.outline || mesh.name === 'outline-hull') return;
    const positions = mesh.geometry.attributes.position!;
    for (let i = 0; i < positions.count; i++) {
      box.expandByPoint(point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld));
    }
  });
  const size = box.getSize(new THREE.Vector3());
  const scale = Math.min(height / size.y, width / size.x);
  rig.root.scale.multiplyScalar(scale);
  return -box.min.y * scale;
}

// Bias the frame toward the speaker without cutting away the listener.
const angles = {
  wide: { x: 0, height: 3.78, lift: 0 },
  hero: { x: -0.32, height: 3.29, lift: 0.09 },
  boss: { x: 0.48, height: 3.24, lift: 0.16 },
  action: { x: 0.12, height: 3.42, lift: 0.04 },
};

function angle(shot: Shot) {
  return shot === 'then' || shot === 'now' ? undefined : angles[shot];
}

// Fit both endpoints before moving so the camera doesn't reverse direction
// halfway through a pan on narrow screens.
function fitHeight(view: typeof angles.wide, aspect: number) {
  return Math.max(view.height, (6.85 + 2 * Math.abs(view.x)) / aspect);
}

export class BossStoryStage {
  private readonly stage: MenuStage;
  private readonly hero: Rig;
  private readonly boss: MobRig;
  private readonly guest?: MobRig;
  private readonly props: BossStoryProps;
  private readonly ground: number;
  private readonly guestGround: number = 0;
  private readonly guestScale: number = 1;
  private readonly shadow = new THREE.MeshBasicMaterial({
    color: 0x170f37,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  private readonly disc = new THREE.CircleGeometry(1, 40);
  private readonly shadows: THREE.Mesh[] = [];
  private time = 0;

  constructor(
    private host: HTMLElement,
    private cast: BossVictory,
    private calm: boolean,
  ) {
    const { characterId, bossId, skin } = cast;
    const { guest } = bossStories[bossId];
    this.stage = new MenuStage(host, { calm, aimedOutside: true });
    this.hero = this.stage.fighter(characterId, { skin, already: true, ring: false, pose: 'idle' });
    this.boss = buildBossRig(bossId, bossById(bossId));
    this.ground = fit(this.boss, 2.19, 2.49, -2.25);
    this.stage.scene.add(this.boss.root);
    if (guest) {
      this.guest = buildEnemyRig(enemyById(guest.id));
      this.guestGround = fit(this.guest, guest.id === 'skeleton' ? 1.12 : 0.72, 1.05, -1.85);
      this.guestScale = this.guest.root.scale.x;
      this.stage.scene.add(this.guest.root);
    }
    this.props = new BossStoryProps(bossId, this.hero, this.boss.root, this.guest?.root);
    this.stage.scene.add(this.props.root);
    this.props.floor(bossStories[bossId].accent);
    for (const radius of [0.68, 1, ...(guest ? [0.4] : [])]) {
      const shadow = new THREE.Mesh(this.disc, this.shadow);
      shadow.rotation.x = -Math.PI / 2;
      shadow.scale.set(radius, radius * 0.67, 1);
      this.stage.scene.add(shadow);
      this.shadows.push(shadow);
    }
  }

  pose(t: number, dt: number, speaker: string) {
    const { bossId } = this.cast;
    const { payoff } = bossStories[bossId];
    const age = t - payoff;
    this.time = t;
    const beat = this.calm ? 0 : Math.sin(t * 4);
    const eagle = bossId === 'giantEagle';
    const teach = eagle ? hop(t, 29.34, 30.24) : 0;
    const step = hop(t, payoff - 6, payoff + 4);
    const travel = approach(bossId, t);
    const footfall = Math.abs(Math.sin(travel * 2 * Math.PI));
    const low = 1 - ease(t, 0, 2.1);
    const respond = speaker === 'boss' ? beat : Math.sin(2 * t);
    const speaking = speaker === 'boss' ? 1 : 0.3;
    const hero = this.hero;
    hero.update(dt);
    hero.root.rotation.y = -0.46 + 0.22 * step + 0.05 * beat;
    const skip = bossId === 'skeletonKing' ? danceStep(t) : 0;
    hero.root.position.set(-1.83 + 0.42 * travel, 0.61 * teach + 0.15 * skip + 0.045 * footfall, 0);
    actInStory(hero, this.cast, t);
    this.shadows[0]!.position.set(hero.root.position.x, 0, -0.1);

    const boss = this.boss;
    const happy = ease(age, 0.25, 1);
    const fly = bossId === 'giantGhost' || bossId === 'orbitOwl';
    boss.update(dt);
    if (eagle) {
      // Stay planted as Pico flies, then hold the wings open for Pico to copy.
      boss.setPose(poseIdle(t), 1);
      boss.root.position.set(1.92, this.ground, -0.21);
      const { lift } = firstFlight(t - 22.2);
      const cheer = ease(t, 30, 31.2);
      const confess = hop(t, 10.6, 14.5) + hop(t, 18.6, 22.2);
      const offer = hop(t, 25.4, 28.6);
      const search = hop(t, 43, 45.7);
      const settle = ease(t, 36.6, 39.2);
      const beatWings = Math.sin(8.7 * (t - 30.23)) * hop(t, 30.1, 34.9);
      boss.root.rotation.y = -1.96 - 0.22 * lift;
      boss.joints?.head?.rotation.set(
        0.21 +
          0.25 * low +
          0.32 * confess -
          0.16 * offer -
          0.59 * lift -
          0.41 * hop(t, 45.6, 48) +
          0.09 * beat * (speaker === 'boss' ? 1 : 0.2),
        -0.26 + 0.45 * Math.sin(4 * t) * search,
        0.06 * beat + 0.17 * confess - 0.21 * offer + 0.19 * hop(t, 45.6, 47.8),
      );
      for (const side of [-1, 1]) {
        const wing = side < 0 ? boss.joints?.armL : boss.joints?.armR;
        wing?.rotation.set(
          0,
          side * 0.21,
          side *
            (-0.59 +
              0.88 * cheer +
              0.052 * beat +
              0.53 * beatWings +
              0.47 * offer -
              0.39 * settle +
              0.29 * Math.sin(6 * t) * hop(t, 35, 37.7) +
              0.21 * search),
        );
      }
    } else {
      boss.setPose(low > 0 ? poseRecover(0.7 * (1 - low)) : poseIdle(t), 1);
      const nod = 0.06 * respond * speaking;
      const head = boss.joints?.head;
      if (head) head.rotation.x = 0.19 * (1 - happy) + nod;
      boss.root.rotation.y = -2.25 + 0.13 * happy + 0.05 * respond;
      boss.root.rotation.z = (1 - happy) * 0.03 + nod * 0.36;
      const drift = fly ? 0.16 + 0.07 * beat : 0;
      boss.root.position.set(bossId === 'orbitOwl' ? 2.12 : 1.92, this.ground + drift, -0.21);
      if (bossId === 'skeletonKing') {
        const oops = danceStep(t);
        boss.root.position.y += 0.2 * oops;
        boss.root.rotation.z += 0.22 * oops;
        if (boss.joints?.legL) boss.joints.legL.rotation.x += 0.58 * oops;
        if (boss.joints?.armL) boss.joints.armL.rotation.z -= 0.97 * oops + 0.68 * hop(t, 31, 34);
      } else if (bossId === 'giantGhost') {
        const inhale = hop(t, 31, 34.7);
        boss.root.position.y += 0.29 * inhale;
        boss.root.rotation.y -= 0.39 * inhale;
        if (head) head.rotation.x -= 0.43 * inhale;
      } else if (bossId === 'lavaGolem') {
        const plant = ease(t, 27.5, 31.7) - ease(t, 33.6, 35.5);
        const reach = hop(t, 20.8, 23.4) + plant;
        boss.root.rotation.z += 0.14 * reach;
        boss.root.position.x -= 0.18 * plant;
        if (boss.joints?.torso) boss.joints.torso.rotation.z += 0.3 * plant;
        if (boss.joints?.armL) boss.joints.armL.rotation.z -= 0.86 * reach;
        if (boss.joints?.foreArmL) boss.joints.foreArmL.rotation.z += 0.76 * plant;
        const surprise = hop(t, 45.92, 46.66);
        const peer = ease(t, 46.6, 47.46);
        if (head) head.rotation.x += 0.28 * reach - 0.39 * surprise + 0.45 * peer;
        if (boss.joints?.torso) boss.joints.torso.rotation.z += 0.19 * peer - 0.21 * surprise;
        if (boss.joints?.armL) boss.joints.armL.rotation.z += 0.24 * surprise;
        if (boss.joints?.armR) boss.joints.armR.rotation.z -= 0.62 * surprise;
      } else if (bossId === 'galeCrab') {
        const tie = hop(t, 30, 34.25);
        const wind = hop(t, 34.4, 37.25) + 0.58 * hop(t, 37.25, 39.8);
        boss.root.rotation.y += 0.31 * tie - 0.26 * wind;
        this.turn('back-claw', -0.56 * tie - 0.47 * wind);
        this.turn('great-claw', 0.74 * wind);
        this.turn('fish-kite', -0.43 * wind);
      } else if (bossId === 'bellBloom') {
        this.turn('echo-vine', -0.65 * hop(t, 27.75, 29.1));
        this.turn('lead-vine', 0.64 * hop(t, 29, 30.3));
        this.turn('flower', 0.32 * hop(t, 21, 25) + 0.35 * hop(t, 30, 34.7));
      } else {
        const open = ease(t, 39.4, 41.6);
        const rest = ease(t, 54.5, 56.55);
        const wings = -0.58 * (1 - open) + 0.58 * open + 0.1 * beat - 0.94 * rest;
        if (head) head.rotation.x += 0.42 * rest;
        for (const name of ['eye-left', 'eye-right']) {
          const eye = boss.root.getObjectByName(name);
          if (eye) eye.scale.y *= 1 - 0.94 * rest;
        }
        boss.root.position.y -= drift * rest;
        this.turn('wing-left', -wings);
        this.turn('wing-right', wings);
        this.turn('outer-orbit', -Math.PI * 4 * ease(t, 39, 44));
        boss.root.position.y += 0.23 * hop(t, 39, 45);
      }
    }
    this.shadows[1]!.position.set(boss.root.position.x, 0.025, -0.22);

    if (this.guest) {
      const guest = this.guest;
      guest.update(dt);
      guest.setPose(poseIdle(t), 1);
      let x = 0,
        y = 0,
        z = 0,
        shadowX: number | undefined;
      if (bossId === 'skeletonKing') {
        x = 0.035 * Math.sin((age < 0 ? 21 : 10.65) * t);
        y = 0.08 * Math.abs(Math.sin(5.325 * age)) * happy;
      } else if (bossId === 'giantGhost') {
        const bump = hop(t, 22.13, 23.27) + hop(t, 24.13, 25.27);
        // Boo floats down between the listeners, clear of the fighter and the lamp.
        const arrive = ease(t, 17.85, 19.85);
        const guide = ease(t, 33.6, 36.6);
        guest.root.scale.setScalar(this.guestScale * ease(arrive, 0, 0.33));
        x = 0.13 + 0.13 * guide - 0.41 * bump + 0.36 * Math.sin(arrive * Math.PI);
        guest.root.rotation.z = 0.32 * bump - 0.18 * Math.sin(arrive * Math.PI * 2);
        y = 0.22 + 0.08 * beat + 0.14 * guide + 3.25 * (1 - arrive);
        this.shadows[2]!.scale.set(0.4 * arrive, 0.268 * arrive, 1);
        z = 0.45;
      } else if (bossId === 'giantEagle') {
        const flight = flyPico(guest, t - 22.2);
        ({ x, y, z, shadowX } = flight);
        const radius = 0.4 - 0.09 * flight.lift;
        this.shadows[2]!.scale.set(radius, 0.67 * radius, 1);
      } else if (bossId === 'orbitOwl') {
        x = -0.34 - 0.61 * ease(t, 32, 36) + 0.52 * ease(t, 44, 49);
        y = 0.12 + 0.06 * beat + 0.2 * hop(t, 44, 49);
        z = 0.5;
      } else {
        x = 0.66;
        y = 0.19 * hop(t, 18, 19) + 0.31 * hop(t, 33.6, 34.2) + 0.19 * hop(t, 34.2, 34.75);
      }
      guest.root.rotation.y = -1.89 + 0.32 * happy + (eagle ? 0.35 * ease(t, 35.1, 35.9) : 0);
      guest.root.position.set(x, y + this.guestGround, z);
      this.shadows[2]!.position.set(shadowX ?? x, 0, z - 0.05);
    }
    this.props.draw(t);
  }

  private turn(name: string, delta: number) {
    const joint = this.boss.root.getObjectByName(name);
    if (joint) joint.rotation.z += delta;
  }

  render() {
    const { stage, time } = this;
    const script = bossStories[this.cast.bossId];
    let first = panelAt(script, time);
    const shot = script.lines[first]![3];
    // The camera move belongs to the shot, even when the speaker changes.
    while (first > 0 && script.lines[first - 1]![3] === shot) first--;
    const target = angle(shot);
    if (!target) return;
    stage.measure();
    const camera = stage.camera;
    const prior = script.lines[first - 1];
    const from = (prior && angle(prior[3])) ?? target;
    const age = time - script.lines[first]![0];
    const blend = this.calm ? 1 : ease(age, 0, 0.72 + Math.abs(target.x - from.x) * 0.4);
    const x = THREE.MathUtils.lerp(from.x, target.x, blend);
    const height = THREE.MathUtils.lerp(fitHeight(from, camera.aspect), fitHeight(target, camera.aspect), blend);
    const distance = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const y = 0.36 * height + THREE.MathUtils.lerp(from.lift, target.lift, blend);
    const zoom = angles.wide.height / THREE.MathUtils.lerp(from.height, target.height, blend);
    this.host.parentElement!.style.setProperty('--backdrop', `translateX(${-9 * x}%) scale(${zoom})`);
    camera.position.set(x, y + 0.46, distance);
    camera.lookAt(x, y, 0);
    stage.render();
  }

  dispose() {
    this.boss.dispose();
    this.guest?.dispose();
    this.props.dispose();
    this.shadow.dispose();
    this.disc.dispose();
    this.stage.dispose();
  }
}
