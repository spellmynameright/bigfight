/** The solo stage and the lobby use the same models and pose controls as the comparison. */
import * as THREE from 'three';
import type { WeaponDef } from '../data/types';
import { ARENA_PRESENTATION, applyPresentation, releaseLuminanceExclusion } from '../render/presentation';
import { ApprovedRig } from '../rigs/ApprovedRig';
import { castLight } from '../render/castFinish';
import { poseIdle, type Pose } from '../rigs/poses';
import { stanceTurn } from '../rigs/stance';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { castLook } from './styles/cast';
import { subjectById } from './styles/catalog';

export const ALL_CHARS = ['volt', 'kaze', 'grim', 'ace', 'blaze', 'nova', 'shade', 'titan', 'comet', 'rex', 'frost'] as const;
export type CharId = (typeof ALL_CHARS)[number];
export const LAB_HEIGHT = 2.2;

export class LabRig {
  readonly root = new THREE.Group();
  private body: ApprovedRig;
  private equipment: THREE.Group | null = null;
  private disposed = false;
  private readonly paints = new Set<THREE.MeshStandardMaterial>();

  constructor(
    readonly id: CharId,
    onLoadError?: () => void,
  ) {
    const look = castLook(id);
    const pending = look.load && !look.loaded?.();
    // While Volt's mesh downloads keep his approved body moving in the same pose.
    this.body = this.build(!pending);
    this.root.add(this.body.root);
    if (pending && look.load) {
      void look.load().then(
        () => {
          if (this.disposed) return;
          const next = this.build(true);
          if (this.equipment) next.weaponSocket.add(this.equipment);
          this.body.dispose();
          this.body = next;
          this.root.add(next.root);
        },
        () => {
          if (!this.disposed) onLoadError?.();
        },
      );
    }
  }

  private build(useStudy: boolean): ApprovedRig {
    const subject = subjectById(this.id);
    const rig = new ApprovedRig(subject, LAB_HEIGHT, {
      look: useStudy ? castLook(this.id) : undefined,
      stance: stanceTurn(subject.family, this.id),
    });
    applyPresentation(rig.root, 'fighter');
    this.paints.clear();
    rig.root.traverse((node) => {
      if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial) {
        releaseLuminanceExclusion(node.material);
        this.paints.add(node.material);
        node.castShadow = !node.userData.noOutline;
        node.receiveShadow = true;
      }
    });
    rig.setFacing(1);
    rig.setPose(poseIdle(0), 1);
    rig.update(1);
    return rig;
  }

  setPose(pose: Pose, blend: number): void {
    this.body.weaponSocket.visible = !pose.dance;
    this.body.setPose(pose, blend);
  }
  update(dt: number): void {
    this.body.update(dt);
    // The rig restores its own pigments each frame, including flashes.
    if (ARENA_PRESENTATION && !castLight.castWash.value) {
      for (const paint of this.paints) paint.color.offsetHSL(0, 0.16, 0.025);
    }
  }

  equipWeapon(weapon: WeaponDef | null): void {
    if (this.equipment) {
      const model = this.equipment;
      model.removeFromParent();
      const materials = model.userData.weaponMaterials as THREE.Material[] | undefined;
      for (const material of materials ?? []) material.dispose();
      model.traverse((child) => {
        if (child instanceof THREE.Sprite && !materials?.includes(child.material)) child.material.dispose();
      });
    }
    this.equipment = weapon ? buildWeaponModel(weapon) : null;
    if (this.equipment) this.body.weaponSocket.add(this.equipment);
  }

  dispose(): void {
    this.disposed = true;
    this.equipWeapon(null);
    this.body.dispose();
    this.paints.clear();
    this.root.removeFromParent();
  }
}
