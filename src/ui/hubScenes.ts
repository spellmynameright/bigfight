/**
 * The hub cards whose picture is a whole moment of the fight they start
 * (photographed by `hubScene` in portraits.ts), named by the mode's id.
 */
export const HUB_SCENES = ['campaign', 'online', 'endless', 'bossRush', 'launch', 'road', 'wild'] as const;

export type HubSceneId = (typeof HUB_SCENES)[number];
