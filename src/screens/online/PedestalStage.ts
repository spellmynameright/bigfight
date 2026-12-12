import type { DanceId } from '../../../shared/dances';
import * as THREE from 'three';
import { characterById } from '../../data/characters';
import { weaponById } from '../../data/weapons';
import { buildCharacterRig } from '../../rigs/characterBuilders';
import { danceFor, type Dance } from '../../rigs/dances';
import type { Rig } from '../../rigs/FighterRig';
import { poseAttack, poseFightStance } from '../../rigs/poses';
import { buildWeaponModel } from '../../rigs/weaponBuilders';

const DANCE_DURATION = 4.2;

/** One view-only lobby pedestal and the live fighter/weapon displayed on it. */
class Pedestal {
  readonly group = new THREE.Group();
  private rig: Rig | null = null;
  private weaponModel: THREE.Group | null = null;
  private characterId: string | null = null;
  private weaponId: string | null = null;
  private ready = false;
  private greetingTime = -1;
  private dance: Dance | null = null;
  private danceTime = 0;
  private time: number;

  constructor(private readonly scene: THREE.Scene, slot: number, private readonly calm: boolean) {
    this.time = slot * 1.3;
    scene.add(this.group);
  }

  setFighter(characterId: string | null): void {
    if (characterId === this.characterId) return;
    this.characterId = characterId;
    this.dance = null;
    this.danceTime = 0;
    this.greetingTime = -1;
    this.clearRig();
    if (!characterId) return;

    const def = characterById(characterId);
    const rig = buildCharacterRig(def);
    rig.setShadow(null, 0);
    rig.root.scale.setScalar(1 / def.proportions.height);
    rig.root.rotation.y = -Math.PI / 2;
    this.group.add(rig.root);
    this.rig = rig;
    this.attachWeapon();
    this.greetingTime = this.calm ? -1 : 0;
  }

  setWeapon(weaponId: string | null): void {
    if (weaponId === this.weaponId) return;
    this.weaponId = weaponId;
    this.clearWeapon();
    this.attachWeapon();
  }

  setReady(ready: boolean): void {
    this.ready = ready;
  }

  playDance(id?: DanceId): void {
    if (!this.characterId) return;
    this.dance = danceFor(this.characterId, id);
    this.danceTime = 0.0001;
    this.greetingTime = -1;
  }

  update(dt: number): void {
    if (!this.calm) this.time += dt;
    if (!this.rig) return;
    const blend = 1 - Math.exp((this.dance ? -28 : -14) * dt);
    const time = this.calm ? 0 : this.danceTime;
    if (this.dance && this.danceTime > 0) {
      this.danceTime += dt;
      if (this.danceTime >= (this.dance.seconds ?? DANCE_DURATION)) {
        this.dance = null;
        this.danceTime = 0;
      } else {
        this.rig.setPose(this.dance.pose(time), blend);
      }
    } else if (this.greetingTime >= 0) {
      this.greetingTime += dt * 2.4;
      if (this.greetingTime >= 1) this.greetingTime = -1;
      else this.rig.setPose(poseAttack('finisher', this.greetingTime), blend);
    } else {
      this.rig.setPose(poseFightStance(this.time * (this.ready ? 1.2 : 0.75)), blend);
    }

    this.rig.update(dt);
    const dancing = this.dance !== null && this.danceTime > 0;
    this.rig.weaponSocket.visible = !dancing;
    this.rig.root.position.set(
      dancing ? (this.dance!.sway?.(time) ?? 0) * 0.45 : 0,
      dancing ? (this.dance!.bob?.(time) ?? 0) * 0.4 : 0,
      0,
    );
    this.rig.root.rotation.y = -Math.PI / 2 + (this.group.position.x < 0 ? -0.16 : 0.16) + (dancing ? this.dance!.spin?.(time) ?? 0 : 0);
  }

  dispose(): void {
    this.clearRig();
    this.scene.remove(this.group);
  }

  private attachWeapon(): void {
    if (!this.rig || !this.weaponId) return;
    const model = buildWeaponModel(weaponById(this.weaponId));
    this.rig.weaponSocket.add(model);
    this.weaponModel = model;
  }

  private clearWeapon(): void {
    if (!this.weaponModel) return;
    this.weaponModel.removeFromParent();
    disposeWeaponModel(this.weaponModel);
    this.weaponModel = null;
  }

  private clearRig(): void {
    this.clearWeapon();
    if (!this.rig) return;
    this.rig.root.removeFromParent();
    this.rig.dispose();
    this.rig = null;
  }
}

/** Cinematic four-pedestal stage shared by the production online lobby. */
export class PedestalStage {
  private readonly pedestals: Pedestal[] = [];
  private visible = true;
  private flyTime = 1;
  private readonly lanes = Array.from({ length: 4 }, () => ({ center: 0, width: 0 }));

  constructor(scene: THREE.Scene, calm = false) {
    for (let slot = 0; slot < 4; slot += 1) this.pedestals.push(new Pedestal(scene, slot, calm));
  }

  /** Use the same fractions as the podiums and captions, including non-contiguous slots. */
  layout(weights: number[]): void {
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let left = -0.5;
    for (const [index, lane] of this.lanes.entries()) {
      lane.width = weights[index]! / total;
      lane.center = left + lane.width / 2;
      left += lane.width;
    }
  }

  setFighter(slot: number, characterId: string | null): void {
    this.pedestals[slot]?.setFighter(characterId);
  }

  setWeapon(slot: number, weaponId: string | null): void {
    this.pedestals[slot]?.setWeapon(weaponId);
  }

  setReady(slot: number, ready: boolean): void {
    this.pedestals[slot]?.setReady(ready);
  }

  playDance(slot: number, id?: DanceId): void {
    this.pedestals[slot]?.playDance(id);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const pedestal of this.pedestals) pedestal.group.visible = visible;
  }

  startFlyIn(): void {
    this.flyTime = 0;
  }

  update(camera: THREE.PerspectiveCamera, dt: number): void {
    if (!this.visible) return;
    // The long lens keeps the outer fighters face-on. The canvas is one
    // world unit high at the feet, with the platform surface at 84%.
    camera.position.set(0, 0, 0.5 / Math.tan(camera.fov * Math.PI / 360));
    this.flyTime = Math.min(1, this.flyTime + dt * 2.5);
    const appear = 1 - 0.28 * (1 - this.flyTime) ** 3;
    for (const [index, pedestal] of this.pedestals.entries()) {
      const lane = this.lanes[index]!;
      pedestal.group.position.set(lane.center * camera.aspect, -0.34, 0);
      pedestal.group.scale.setScalar(Math.min(0.74, lane.width * camera.aspect * 0.92) * appear);
      pedestal.update(dt);
    }
  }

  dispose(): void {
    for (const pedestal of this.pedestals) pedestal.dispose();
    this.pedestals.length = 0;
  }
}

function disposeWeaponModel(model: THREE.Group): void {
  const materials = model.userData.weaponMaterials as THREE.Material[] | undefined;
  for (const material of materials ?? []) material.dispose();
  model.traverse((child) => {
    if (!(child instanceof THREE.Sprite)) return;
    if (!materials?.includes(child.material)) child.material.dispose();
  });
}
