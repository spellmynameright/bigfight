import { CHARACTERS } from './characters';
import { WORLD_ONE_END } from './levels';
import { SIDEKICKS } from './sidekicks';
import type { SaveData } from './types';
import { WEAPONS } from './weapons';
import { masteryLevel } from '../progress/mastery';
import { TROPHY_ROW_IDS, type TrophyRowId } from '../progress/types';

export interface TrophyTile {
  id: string;
  rowId: TrophyRowId;
  name: string;
  howTo: string;
  /** Which mode writes the fact this tile reads. */
  source: string;
  done: (save: SaveData) => boolean;
}

export const ROW_CLAIM_GOLD = 75;

export const TROPHY_ROWS: readonly { id: TrophyRowId; titleName: string }[] = [
  { id: 'story', titleName: 'Story Hero' },
  { id: 'fighters', titleName: 'Team Hero' },
  { id: 'gear', titleName: 'Gear Hero' },
  { id: 'road', titleName: 'Road Hero' },
  { id: 'score', titleName: 'Score Hero' },
  { id: 'wild', titleName: 'Wild Hero' },
  { id: 'isles', titleName: 'Star Hero' },
];

function craftedNonStarters(save: SaveData): number {
  return WEAPONS.filter((weapon) => !weapon.starter && save.craftedWeapons.includes(weapon.id)).length;
}

function knownSidekicks(save: SaveData): number {
  return SIDEKICKS.filter((sidekick) => save.ownedSidekicks.includes(sidekick.id)).length;
}

function someRecord(records: Record<string, number>, atLeast: number): boolean {
  return Object.values(records).some((value) => value >= atLeast);
}

function fightersWithRoad(save: SaveData): number {
  return Object.values(save.records.road).filter((value) => value > 0).length;
}

function fightersPlayed(save: SaveData): number {
  return CHARACTERS.filter((character) => (save.mastery[character.id] ?? 0) >= 20).length;
}

function anyMedal(save: SaveData, key: 'noKo' | 'fast'): boolean {
  return Object.values(save.medals).some((medal) => medal[key]);
}

/**
 * Six tiles to a row. Each comment names the mode that writes the fact.
 * Market purchases are not a fight mode; the comment says so.
 */
export const TROPHIES: readonly TrophyTile[] = [
  // Campaign sets levelsBeaten.
  {
    id: 'story_1',
    rowId: 'story',
    name: 'First Win',
    howTo: 'Beat level 1.',
    source: 'campaign sets levelsBeaten',
    done: (save) => save.levelsBeaten >= 1,
  },
  // Campaign sets levelsBeaten.
  {
    id: 'story_3',
    rowId: 'story',
    name: 'Warmed Up',
    howTo: 'Beat level 3.',
    source: 'campaign sets levelsBeaten',
    done: (save) => save.levelsBeaten >= 3,
  },
  // Campaign sets levelsBeaten.
  {
    id: 'story_8',
    rowId: 'story',
    name: 'Boss Buster',
    howTo: 'Beat level 8.',
    source: 'campaign sets levelsBeaten',
    done: (save) => save.levelsBeaten >= 8,
  },
  // Campaign sets levelsBeaten.
  {
    id: 'story_end',
    rowId: 'story',
    name: 'Champion',
    howTo: 'Beat World 1.',
    source: 'campaign sets levelsBeaten',
    done: (save) => save.levelsBeaten >= WORLD_ONE_END,
  },
  // Campaign sets medals.noKo.
  {
    id: 'story_nofall',
    rowId: 'story',
    name: 'Not a Scratch',
    howTo: 'Clear a level without losing a life.',
    source: 'campaign sets medals.noKo',
    done: (save) => anyMedal(save, 'noKo'),
  },
  // Campaign sets medals.fast.
  {
    id: 'story_ontime',
    rowId: 'story',
    name: 'Speedy',
    howTo: 'Clear a level before the clock ends.',
    source: 'campaign sets medals.fast',
    done: (save) => anyMedal(save, 'fast'),
  },
  // Any mode sets mastery through applyFight.
  {
    id: 'fight_3',
    rowId: 'fighters',
    name: 'Try Them Out',
    howTo: 'Play 3 fighters.',
    source: 'any mode sets mastery',
    done: (save) => fightersPlayed(save) >= 3,
  },
  // Any mode sets mastery. Level 3 is 150 experience.
  {
    id: 'fight_colour',
    rowId: 'fighters',
    name: 'Fresh Paint',
    howTo: 'Get a fighter to level 3.',
    source: 'any mode sets mastery',
    done: (save) => CHARACTERS.some((character) => masteryLevel(save.mastery[character.id] ?? 0) >= 3),
  },
  // Any mode sets mastery. Level 5 is 450 experience.
  {
    id: 'fight_title',
    rowId: 'fighters',
    name: 'Big Name',
    howTo: 'Get a fighter to level 5.',
    source: 'any mode sets mastery',
    done: (save) => CHARACTERS.some((character) => masteryLevel(save.mastery[character.id] ?? 0) >= 5),
  },
  // Any mode sets mastery. Level 10 is 1900 experience.
  {
    id: 'fight_top',
    rowId: 'fighters',
    name: 'Master',
    howTo: 'Get a fighter to level 10.',
    source: 'any mode sets mastery',
    done: (save) => CHARACTERS.some((character) => masteryLevel(save.mastery[character.id] ?? 0) >= 10),
  },
  // Any mode sets mastery, once per fighter.
  {
    id: 'fight_all',
    rowId: 'fighters',
    name: 'All Aboard',
    howTo: 'Play every fighter.',
    source: 'any mode sets mastery',
    done: (save) => fightersPlayed(save) >= CHARACTERS.length,
  },
  // Market sets purchasedCharacters. Not a fight mode.
  {
    id: 'fight_shop',
    rowId: 'fighters',
    name: 'Shop Stars',
    howTo: 'Buy Shade and Titan.',
    source: 'market sets purchasedCharacters',
    done: (save) => save.purchasedCharacters.includes('shade') && save.purchasedCharacters.includes('titan'),
  },
  // Market sets craftedWeapons. Not a fight mode.
  {
    id: 'gear_1',
    rowId: 'gear',
    name: 'Maker',
    howTo: 'Make a new weapon.',
    source: 'market sets craftedWeapons',
    done: (save) => craftedNonStarters(save) >= 1,
  },
  // Market sets craftedWeapons. Not a fight mode.
  {
    id: 'gear_5',
    rowId: 'gear',
    name: 'Tool Box',
    howTo: 'Make 5 weapons.',
    source: 'market sets craftedWeapons',
    done: (save) => craftedNonStarters(save) >= 5,
  },
  // Market sets craftedWeapons. Not a fight mode.
  {
    id: 'gear_all',
    rowId: 'gear',
    name: 'Got Them All',
    howTo: 'Make every weapon.',
    source: 'market sets craftedWeapons',
    done: (save) =>
      WEAPONS.filter((weapon) => !weapon.starter).every((weapon) => save.craftedWeapons.includes(weapon.id)),
  },
  // Market sets ownedSidekicks. Not a fight mode.
  {
    id: 'gear_buddy',
    rowId: 'gear',
    name: 'New Buddy',
    howTo: 'Get a buddy.',
    source: 'market sets ownedSidekicks',
    done: (save) => knownSidekicks(save) >= 1,
  },
  // Market sets ownedSidekicks. Not a fight mode.
  {
    id: 'gear_buddies',
    rowId: 'gear',
    name: 'Buddy Club',
    howTo: 'Get every buddy.',
    source: 'market sets ownedSidekicks',
    done: (save) => knownSidekicks(save) >= SIDEKICKS.length,
  },
  // Any mode adds stats.goldEarned through applyFight. Spending gold does not undo it.
  {
    id: 'gear_gold',
    rowId: 'gear',
    name: 'Piggy Bank',
    howTo: 'Earn 500 gold.',
    source: 'any mode sets stats.goldEarned',
    done: (save) => save.stats.goldEarned >= 500,
  },
  // Road mode sets records.road.
  {
    id: 'road_clear',
    rowId: 'road',
    name: 'Road Trip',
    howTo: 'Finish a Rumble Road.',
    source: 'road sets records.road',
    done: (save) => someRecord(save.records.road, 1),
  },
  // Road mode sets records.road. Skill 5.0 is stored as 50.
  {
    id: 'road_5',
    rowId: 'road',
    name: 'Road Star',
    howTo: 'Finish the road with a score of 5.0.',
    source: 'road sets records.road',
    done: (save) => someRecord(save.records.road, 50),
  },
  // Road mode sets records.road. Skill 7.0 is stored as 70.
  {
    id: 'road_7',
    rowId: 'road',
    name: 'Road Ace',
    howTo: 'Finish the road with a score of 7.0.',
    source: 'road sets records.road',
    done: (save) => someRecord(save.records.road, 70),
  },
  // Road mode sets records.road, once per fighter.
  {
    id: 'road_3',
    rowId: 'road',
    name: 'Road Crew',
    howTo: 'Finish a road with 3 fighters.',
    source: 'road sets records.road',
    done: (save) => fightersWithRoad(save) >= 3,
  },
  // Any mode sets stats.wins through applyFight.
  {
    id: 'road_wins',
    rowId: 'road',
    name: 'On a Roll',
    howTo: 'Win 10 fights.',
    source: 'any mode sets stats.wins',
    done: (save) => save.stats.wins >= 10,
  },
  // Any mode sets stats.kos through applyFight.
  {
    id: 'road_kos',
    rowId: 'road',
    name: 'Knockout Star',
    howTo: 'Knock 20 fighters off the stage.',
    source: 'any mode sets stats.kos',
    done: (save) => save.stats.kos >= 20,
  },
  // Endless mode sets records.endless.
  {
    id: 'score_wave5',
    rowId: 'score',
    name: 'Wave Rider',
    howTo: 'Reach wave 5.',
    source: 'endless sets records.endless',
    done: (save) => someRecord(save.records.endless, 5),
  },
  // Endless mode sets records.endless.
  {
    id: 'score_wave15',
    rowId: 'score',
    name: 'Wave Master',
    howTo: 'Reach wave 15.',
    source: 'endless sets records.endless',
    done: (save) => someRecord(save.records.endless, 15),
  },
  // Boss Rush sets records.bossRushBest.
  {
    id: 'score_boss',
    rowId: 'score',
    name: 'Boss Bopper',
    howTo: 'Beat a boss in Boss Rush.',
    source: 'bossRush sets records.bossRushBest',
    done: (save) => save.records.bossRushBest >= 1,
  },
  // Boss Rush sets records.bossRushFrames when a full run is finished.
  {
    id: 'score_rush',
    rowId: 'score',
    name: 'Rush Hour',
    howTo: 'Finish Boss Rush.',
    source: 'bossRush sets records.bossRushFrames',
    done: (save) => save.records.bossRushFrames > 0,
  },
  // Launch mode sets records.launch in tenths: distance 25 is stored as 250.
  // Every fighter's measured best is past 60 with any kind of weapon, and the
  // far line is at 130, so the first tile is a clean hit and the second a real launch.
  {
    id: 'score_launch_1',
    rowId: 'score',
    name: 'Long Shot',
    howTo: 'Launch the bag past 25 m.',
    source: 'launch sets records.launch',
    done: (save) => someRecord(save.records.launch, 250),
  },
  {
    id: 'score_launch_2',
    rowId: 'score',
    name: 'Out of the Park',
    howTo: 'Launch the bag past 60 m.',
    source: 'launch sets records.launch',
    done: (save) => someRecord(save.records.launch, 600),
  },
  // Wild mode appends save.wild on a first win.
  {
    id: 'wild_1',
    rowId: 'wild',
    name: 'Wild Child',
    howTo: 'Win a wild fight.',
    source: 'wild sets save.wild',
    done: (save) => save.wild.length >= 1,
  },
  // Wild mode appends save.wild.
  {
    id: 'wild_3',
    rowId: 'wild',
    name: 'Getting Wild',
    howTo: 'Win 3 wild fights.',
    source: 'wild sets save.wild',
    done: (save) => save.wild.length >= 3,
  },
  // Wild mode appends save.wild.
  {
    id: 'wild_6',
    rowId: 'wild',
    name: 'Wild Streak',
    howTo: 'Win 6 wild fights.',
    source: 'wild sets save.wild',
    done: (save) => save.wild.length >= 6,
  },
  // Wild mode appends save.wild.
  {
    id: 'wild_9',
    rowId: 'wild',
    name: 'Wild Thing',
    howTo: 'Win 9 wild fights.',
    source: 'wild sets save.wild',
    done: (save) => save.wild.length >= 9,
  },
  // Wild mode appends save.wild.
  {
    id: 'wild_all',
    rowId: 'wild',
    name: 'Wildest of All',
    howTo: 'Win every wild fight.',
    source: 'wild sets save.wild',
    done: (save) => save.wild.length >= 12,
  },
  // Wild mode appends save.wild. The last pair opens after level 15.
  {
    id: 'wild_last',
    rowId: 'wild',
    name: 'Deep End',
    howTo: 'Win one of the last wild fights.',
    source: 'wild sets save.wild',
    done: (save) => save.wild.includes('freezeTag') || save.wild.includes('eagleStorm'),
  },
  // Starfall pairs each stage prize with the boss that guards that island.
  ...([
    [17, 'Kite Pilot', 'Beat level 17.'],
    [19, 'Shell Breaker', 'Beat Gale Crab.'],
    [20, 'Time Keeper', 'Beat level 20.'],
    [22, 'Bell Ringer', 'Beat Bell Bloom.'],
    [23, 'Moon Walker', 'Beat level 23.'],
    [25, 'Star Maker', 'Beat Orbit Owl.'],
  ] as const).map(([level, name, howTo]): TrophyTile => ({
    id: `isles_${level}`,
    rowId: 'isles',
    name,
    howTo,
    source: 'campaign sets levelsBeaten',
    done: (save) => save.levelsBeaten >= level,
  })),
];

export function rowClaimId(rowId: TrophyRowId): string {
  return `row:${rowId}`;
}

export function isTrophyRowId(id: string): id is TrophyRowId {
  return (TROPHY_ROW_IDS as readonly string[]).includes(id);
}
