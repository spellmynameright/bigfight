/**
 * How far each kind of body turns its front toward the camera, in radians.
 *
 * Side-on, a blocky body is a column and its face is an edge; turned 35 to
 * 40 degrees toward the camera, both eyes (the visor, the beak, the skull's
 * face) read. Fighters turn the most: the slimmest heads need it to show
 * their face at fight size. A swing turns back to side-on for its active frames and out again in
 * recovery, so the striking part is where the hitbox is.
 *
 * The fight draws its bodies with these (`ApprovedRig.useFightStance`);
 * menus, portraits and pages keep the angles they pose a body at. 0 draws
 * that kind of body side-on, exactly as before the turn was added. Only the
 * drawn body turns: shots, aim lines, rings, shadows and warning marks stay
 * where the fight puts them.
 */
export const STANCE_TURN = {
  fighter: 0.7,
  enemy: 0.6,
  boss: {
    lavaGolem: 0.6,
    skeletonKing: 0.6,
    giantGhost: 0.6,
    giantEagle: 0.6,
  } as Readonly<Record<string, number>>,
} as const;

/** The turn for one body, by its family and id (companions stay side-on). */
export function stanceTurn(family: string, id: string): number {
  if (family === 'fighter') return STANCE_TURN.fighter;
  if (family === 'enemy') return STANCE_TURN.enemy;
  if (family === 'boss') return STANCE_TURN.boss[id] ?? 0;
  return 0;
}
