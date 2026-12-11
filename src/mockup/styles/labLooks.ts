/**
 * Looks awaiting the family's sign-off, by subject: the Character Lab's Motion
 * Review shows each beside the look the game uses (★ NEW LOOK). The game never
 * reads this list; a look that is signed off moves into its style's builder.
 */
import type { LabLook } from './types';
import { VOLT_NEW_LOOK } from './voltLook';

export const LAB_LOOKS: Readonly<Partial<Record<string, LabLook>>> = Object.freeze({ volt: VOLT_NEW_LOOK });

export function labLookFor(id: string): LabLook | undefined {
  return Object.prototype.hasOwnProperty.call(LAB_LOOKS, id) ? LAB_LOOKS[id] : undefined;
}
