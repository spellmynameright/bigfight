import * as THREE from 'three';
import { bossById, enemyById } from '../data/enemies';
import type { BossVictory } from '../match/bossVictory';
import { buildBossRig } from '../rigs/bossBuilders';
import { buildEnemyRig, type MobRig } from '../rigs/enemyBuilders';
import type { Rig } from '../rigs/FighterRig';
import { poseIdle } from '../rigs/poses';
import { showVictory } from '../show/poses';
import { actingAt, bossStories, panelAt } from './bossStories';
import { BossStoryProps, firstFlight } from './bossStoryProps';
import { clearIntroArms } from './introClearance';
import { MenuStage } from './menuStage';
import { gesturePose } from './storyMotion';

const ease = THREE.MathUtils.smoothstep;
const hop = (t: number, a: number, b: number) => {
  const p = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
  return 4 * p * (1 - p);
};

export function actInStory(hero: Rig, { bossId, characterId }: BossVictory, time: number) {
  const { from, to, amount } = actingAt(bossId, time);
  // The near glove must stay below the face in profile, even when pointing up.
  const pose = gesturePose(from, to, amount, time);
  pose.armL.z = Math.min(pose.armL.z, 1.13);
  const speaking = bossStories[bossId].lines[panelAt(time)]?.[0] === 'hero';
  pose.head.z += speaking ? 0.058 * Math.sin(10 * time) : 0.029 * Math.sin(3 * time);
  pose.torso.z += 0.021 * Math.sin(3.8 * time);
  if (bossId === 'giantEagle') {
    const jump = hop(time, 7.14, 8.04);
    pose.head.z += 0.37 * firstFlight(time).lift;
    pose.armL.z -= 1.85 * jump;
    pose.legL.z += 0.58 * jump;
    pose.shinL.z -= 0.81 * jump;
    pose.shinR.z -= 0.4 * jump;
  }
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
  const nerves = hop(t, 3.3, 5.9);
  const tryFlapping = hop(t, 4.27, 5.32);
  const landing = hop(t, 12.46, 12.94);
  const dip = hop(t, 8.12, 8.75) + landing;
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
      0.28 * Math.sin(5 * t) * nerves,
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

export class BossStoryStage {
  private readonly stage: MenuStage;
  private readonly hero: Rig;
  private readonly boss: MobRig;
  private readonly guest?: MobRig;
  private readonly props: BossStoryProps;
  private readonly ground: number;
  private readonly guestGround: number = 0;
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
    host: HTMLElement,
    private cast: BossVictory,
    private calm: boolean,
  ) {
    const { characterId, bossId, skin } = cast;
    const { guest, payoff } = bossStories[bossId];
    this.stage = new MenuStage(host, { calm, aimedOutside: true });
    this.hero = this.stage.fighter(characterId, { skin, already: true, ring: false, pose: 'idle' });
    this.boss = buildBossRig(bossId, bossById(bossId));
    this.ground = fit(this.boss, 2.19, 2.49, -2.25);
    this.stage.scene.add(this.boss.root);
    if (guest) {
      this.guest = buildEnemyRig(enemyById(guest.id));
      this.guestGround = fit(this.guest, guest.id === 'skeleton' ? 1.12 : 0.72, 1.05, -1.85);
      this.stage.scene.add(this.guest.root);
    }
    this.props = new BossStoryProps(bossId, payoff, this.guest?.root);
    this.stage.scene.add(this.props.root);
    for (const radius of [0.68, 1, ...(guest ? [0.4] : [])]) {
      const shadow = new THREE.Mesh(this.disc, this.shadow);
      shadow.scale.set(radius, radius * 0.17, 1);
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
    const teach = eagle ? hop(t, 7.14, 8.04) : 0;
    const turn = eagle ? 0 : ease(t, 13, 15);
    const hero = this.hero;
    hero.update(dt);
    hero.root.rotation.y = -0.46 - 0.71 * turn + 0.05 * beat;
    hero.root.position.set(-1.83, 0.61 * teach, 0);
    actInStory(hero, this.cast, t);
    this.shadows[0]!.position.set(-1.83, 0, -0.1);

    const boss = this.boss;
    const happy = ease(age, 0.25, 1);
    const fly = bossId === 'giantGhost' || bossId === 'orbitOwl';
    boss.update(dt);
    if (eagle) {
      // Stay planted as Pico flies, then hold the wings open for Pico to copy.
      boss.setPose(poseIdle(t), 1);
      boss.root.position.set(1.92, this.ground, -0.21);
      const { lift } = firstFlight(t);
      const cheer = ease(t, 12.5, 13.4);
      boss.root.rotation.y = -1.96 - 0.22 * lift;
      boss.joints?.head?.rotation.set(
        0.21 - 0.59 * lift + 0.09 * beat * (speaker === 'boss' ? 1 : 0.2),
        -0.26,
        0.06 * beat,
      );
      for (const side of [-1, 1]) {
        const wing = side < 0 ? boss.joints?.armL : boss.joints?.armR;
        wing?.rotation.set(0, side * 0.21, side * (-0.59 + 0.88 * cheer + 0.044 * beat));
      }
    } else {
      boss.setPose(age < 0.25 ? poseIdle(t) : showVictory(age - 0.25), dt ? 0.16 : 1);
      boss.root.rotation.y = -2.25 + 0.31 * turn;
      boss.root.rotation.z = (1 - happy) * 0.035 + (speaker === 'boss' ? 0.025 : 0.009) * beat;
      boss.root.position.set(
        bossId === 'orbitOwl' ? 2.12 : 1.92,
        this.ground + (fly ? 0.16 + 0.07 * beat : 0.17 * hop(age, 0.47, 1.19)),
        -0.21,
      );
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
        x = 0.13 + 1.13 * ease(t, 8.6, 11.25);
        y = 0.22 + 0.08 * beat + 0.28 * ease(t, 8.7, 10.8);
        z = 0.74;
      } else if (bossId === 'giantEagle') {
        const flight = flyPico(guest, t);
        ({ x, y, z, shadowX } = flight);
        const radius = 0.4 - 0.16 * flight.lift;
        this.shadows[2]!.scale.set(radius, 0.17 * radius, 1);
      } else {
        x = 0.66;
        y = 0.19 * hop(t, 7.3, 8.06) + 0.31 * hop(t, 9.67, 10.27) + 0.19 * hop(t, 10.27, 10.76);
      }
      guest.root.rotation.y = -1.89 + 0.32 * happy + (eagle ? 0.35 * ease(t, 12.9, 13.7) : 0);
      guest.root.position.set(x, y + this.guestGround, z);
      this.shadows[2]!.position.set(shadowX ?? x, 0, z - 0.05);
    }
    this.props.draw(t);
  }

  render() {
    const { stage, time } = this;
    stage.measure();
    const camera = stage.camera;
    const focus = this.calm ? 0 : ease(time, 0, 3) - ease(time, 6, 8);
    // Cut in for the reply. Keep the speaker and the object of their attention together.
    const reply = !this.calm && panelAt(time) === 1;
    this.boss.root.visible = this.shadows[1]!.visible = !reply;
    const guest = this.guest && this.cast.bossId !== 'lavaGolem';
    const zoom = reply ? (guest ? 0.72 : 0.78) : 1;
    const height = Math.max(3.65, 7.37 / camera.aspect) * (1 - 0.055 * focus) * zoom;
    const distance = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const x = reply ? (guest ? -0.9 : -0.64) : 0.13 * focus;
    const y = 0.36 * height + (reply ? 0.09 : 0);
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
