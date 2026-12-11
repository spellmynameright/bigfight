import type * as THREE from 'three';

export type ConceptStyle = 'vanguard' | 'wildform' | 'relic';
export type ConceptMotion = 'ready' | 'run' | 'attack' | 'jump' | 'hit' | 'victory';
export type ConceptFamily = 'fighter' | 'enemy' | 'boss' | 'companion';

export interface ConceptSubject {
  id: string;
  name: string;
  family: ConceptFamily;
  archetype: string;
  description: string;
  palette: { core: number; glow: number; accent: number };
}

export interface ConceptRig {
  root: THREE.Group;
  /** Absolute pose at time in seconds. Zero is the stable review pose. */
  animate(time: number, motion: ConceptMotion): void;
  dispose(): void;
}

/**
 * A look still in the Character Lab, awaiting the family's sign-off: a variant of
 * a subject's approved style, built by `build` in place of that style's builder
 * (same joints, same motion). Only the Lab asks for one; the game never does.
 */
export interface LabLook {
  /** Names the look in caches and on its model (`approved-<subject>.<key>`). */
  key: string;
  /** What the Lab calls it over its column (`★ NEW` when left out). */
  label?: string;
  build(subject: ConceptSubject): ConceptRig;
  /** Its ink as a multiple of the cast's (`setInkScale`); 1 when left out. */
  inkScale?: number;
  /** Reads what the look is built from (a model file), once; `build` throws until it has. Left out when there is nothing to read. */
  load?(): Promise<void>;
  /** Whether `load` has finished. */
  loaded?(): boolean;
}
