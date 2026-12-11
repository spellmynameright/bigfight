/**
 * Volt, NEW look (Character Lab only, awaiting the family's sign-off).
 *
 * Today's Volt (the Relic sentinel) block for block: the same torso, limbs,
 * joints, proportions and motion, so every pose and move is unchanged. On top,
 * from the round 3 reference sheet: two big round glowing eyes in a dark
 * visor, a round glowing chest core in a gold ring, gold trim on the belt,
 * the gauntlet cuffs and the shoulder plate edges, broader wedge shoulder
 * plates, and the two swept fins in gold. One gold for every trim (the
 * fighter's accent), bright cyan for the eyes and core, flat colours only.
 * Its ink is drawn bolder than the cast's (`VOLT_NEW_INK`).
 *
 * The game still builds today's Volt (`src/rigs/approvedStyles.ts`); this look
 * is reached only through `VOLT_NEW_LOOK` in the Lab.
 */
import * as THREE from 'three';
import { Sculpture, type Face, type V3 } from './relic';
import type { ConceptRig, ConceptSubject, LabLook } from './types';

/** The eyes' and core's light: bright cyan, as the reference sheet has it. */
export const VOLT_NEW_EYE = 0x3ff2ff;
/** The NEW look's ink, as a multiple of the cast's: bold enough to hold the silhouette at fight size. */
export const VOLT_NEW_INK = 1.2;

/** Volt's sculpture with the NEW looks' colours: one gold for every trim, bright cyan eyes and core. */
export class VoltSculpture extends Sculpture {
  constructor(subject: ConceptSubject) {
    super(subject);
    // One gold: today's brass parts (fins, cheeks, belt, ring, knuckles, strips) take the accent's gold and finish.
    const { metal, accent, eye } = this.materials;
    metal.color.copy(accent.color);
    metal.metalness = accent.metalness;
    metal.roughness = accent.roughness;
    eye.color.set(VOLT_NEW_EYE);
    eye.emissive.set(VOLT_NEW_EYE);
  }

  /** The head: today's helmet and cheek guards, with a dark visor and two big round eyes in place of the slit. */
  override mask(parent: THREE.Object3D, p: V3, size = 1): THREE.Group {
    const head = this.joint(parent, 'head', p);
    head.scale.setScalar(size);
    this.gem(head, [0, 0.08, -0.035], [0.33, 0.4, 0.25], 'dark');
    this.plate(head, [0, 0.04, 0.11], [[-0.32, 0.3], [-0.12, 0.39], [0.12, 0.39], [0.32, 0.3], [0.25, -0.18], [0, -0.36], [-0.25, -0.18]], 0.13, 'stone');
    // The visor: a wide dark band, dipping under the brow gem and notched under the eyes.
    this.plate(head, [0, 0.06, 0.205], [
      [-0.29, 0.14], [-0.07, 0.14], [0, 0.085], [0.07, 0.14], [0.29, 0.14],
      [0.27, -0.11], [0.07, -0.13], [0, -0.18], [-0.07, -0.13], [-0.27, -0.11],
    ], 0.05, 'dark');
    for (const s of [-1, 1]) {
      // Round eyes: the game's face layer blinks and squints them (squashes their height).
      const eye = this.gem(head, [s * 0.15, 0.075, 0.245], [0.1, 0.1, 0.04], 'eye', 2);
      // No ink round an eye: at fight size a ring would swallow it; the visor is its dark edge.
      eye.userData.noOutline = true;
      this.plate(head, [s * 0.23, -0.1, 0.22], [[-0.085, 0.07], [0.075, 0.05], [0.03, -0.14], [-0.045, -0.09]], 0.06, 'metal');
    }
    this.diamond(head, [0, 0.22, 0.215], [0.035, 0.095, 0.03], 'accent');
    return head;
  }

  /** The chest core: a round light in a gold ring, with gold wings sweeping up toward the shoulders. */
  override core(parent: THREE.Object3D, p: V3, radius = 0.2): void {
    const r = radius * 1.35;
    this.ring(parent, p, r, r * 0.27, 'accent');
    const light = this.gem(parent, [p[0], p[1], p[2] + 0.01], [r * 0.8, r * 0.8, r * 0.4], 'eye', 2);
    // Lit with the eyes, but never blinked with them.
    delete light.userData.eye;
    light.userData.noOutline = true;
    for (const s of [-1, 1]) {
      const wing: Face[] = [[0, -0.045], [0.21, 0.075], [0.24, 0.165], [0.02, 0.04]];
      this.plate(parent, [p[0] + s * r * 1.05, p[1] + r * 0.15, p[2] - 0.035], wing.map(([x, y]) => [x * s, y] as const), 0.05, 'accent');
    }
  }
}

/** A polygon grown about its own middle, by `sx` across and `sy` up. */
function grown(points: readonly Face[], sx: number, sy: number): Face[] {
  const cx = points.reduce((sum, [x]) => sum + x, 0) / points.length;
  const cy = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
  return points.map(([x, y]) => [cx + (x - cx) * sx, cy + (y - cy) * sy] as const);
}

/** Today's sentinel (`relic.ts`), part for part, with the NEW look's trim. */
function voltNew(s: VoltSculpture): void {
  const b = s.body;
  s.torso(b, 1.91, 1.06, 0.89, 0.47);
  // Gold belt: a band round the waist over today's belt piece, with a buckle.
  s.box(b, [0, 1.43, 0.01], [0.68, 0.1, 0.45], 'accent');
  s.plate(b, [0, 1.43, 0.235], [[-0.1, 0.035], [-0.06, 0.07], [0.06, 0.07], [0.1, 0.035], [0.1, -0.035], [0.06, -0.07], [-0.06, -0.07], [-0.1, -0.035]], 0.06, 'accent');
  s.legs(b, 1.3, 1.17, 0.27, 0.32);
  const arms = s.arms(b, 2.2, 0.69, 1.05, 0.45);
  const head = s.mask(b, [0, 2.68, 0], 1.04);
  for (const sign of [-1, 1]) {
    // The fins, as today, now gold.
    s.plate(head, [sign * 0.38, 0.28, -0.015], [[-0.11, -0.25], [0.03, 0.2], [0.23 * sign, 0.47], [0.08, -0.16]], 0.12, 'metal');
    // Broader wedge shoulder plates, mirrored side to side, on a gold rim that shows along their top and bottom
    // edges (grown up and down only: grown outward, its end would cover the blue plate seen side-on).
    const wedge: Face[] = ([[-0.34, -0.13], [-0.22, 0.21], [0.25, 0.29], [0.47, -0.13]] as const).map(([x, y]) => [x * sign, y] as const);
    s.plate(b, [sign * 0.71, 2.37, 0], wedge, 0.47, 'stone', [0, 0, sign * -0.2]);
    s.plate(b, [sign * 0.71, 2.37, 0], grown(wedge, 0.98, 1.12), 0.43, 'accent', [0, 0, sign * -0.2]);
    s.box(b, [sign * 0.71, 2.4, 0.26], [0.3, 0.035, 0.035], 'light');
  }
  for (const arm of arms) {
    s.plate(arm, [0.025, -0.7, 0.28], [[-0.04, 0.26], [0.13, 0.08], [0.01, 0.08], [0.065, -0.23], [-0.14, 0.01], [-0.035, 0.01]], 0.045, 'light');
    // Gold gauntlet cuff at the wrist end of the forearm.
    s.plate(arm, [0, -0.93, 0.025], [[-0.17, 0.065], [0.17, 0.065], [0.15, -0.065], [-0.15, -0.065]], 0.46, 'accent');
  }
  const corona = s.joint(b, 'orbit', [0, 2.09, -0.36]);
  s.ring(corona, [0, 0, 0], 0.88, 0.032, 'metal', [0.18, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    s.diamond(corona, [Math.cos(a) * 0.88, Math.sin(a) * 0.88, 0], [0.08, 0.16, 0.07]);
  }
}

/** Builds the NEW look of `subject` (Volt, in any of Volt's palettes). */
export function buildVoltNew(subject: ConceptSubject): ConceptRig {
  if (subject.id !== 'volt') throw new Error(`The Volt NEW look is Volt's only, not ${subject.id}`);
  const sculpture = new VoltSculpture(subject);
  voltNew(sculpture);
  sculpture.root.name = `relic-${subject.id}`;
  return sculpture.finish();
}

/** The look as the Lab asks for it (`buildApprovedRig(subject, height, { look: VOLT_NEW_LOOK })`). */
export const VOLT_NEW_LOOK: LabLook = Object.freeze({ key: 'new', label: '★ NEW', build: buildVoltNew, inkScale: VOLT_NEW_INK });
