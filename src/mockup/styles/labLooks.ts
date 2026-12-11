/**
 * Looks awaiting the family's sign-off, by subject: the Character Lab's Motion
 * Review shows them beside the look the game uses (★ NEW LOOK). The game never
 * reads this list; a look that is signed off moves into its style's builder.
 */
import type { LabLook } from './types';
import { VOLT_MODELLED_LOOK } from './voltModelled';
import { VOLT_NEW_LOOK } from './voltLook';

export const LAB_LOOKS: Readonly<Partial<Record<string, readonly LabLook[]>>> = Object.freeze({
  volt: Object.freeze([VOLT_NEW_LOOK, VOLT_MODELLED_LOOK]),
});

/** The looks awaiting sign-off for `id`, in the order the review shows them (none for most). */
export function labLooksFor(id: string): readonly LabLook[] {
  return Object.prototype.hasOwnProperty.call(LAB_LOOKS, id) ? LAB_LOOKS[id] ?? [] : [];
}
