import { MODES } from '../data/modes';
import { LEVELS } from '../data/levels';
import { openingLevel } from './campaignMap';
import type { SaveData, StageTheme } from '../data/types';
import type { GameModeId } from '../progress/types';

/** The campaign poster follows the same stop as the map, looking ahead to its boss. */
export function campaignPoster(save: SaveData) {
  const level = LEVELS[openingLevel(save) - 1]!;
  const show = LEVELS.find((stop) => stop.id >= level.id && stop.bossId);
  return { level, show, cleared: save.levelsBeaten >= LEVELS.length };
}

export type HubArt =
  | { kind: 'campaign' }
  | { kind: 'matchup'; fighters: readonly [string, string] }
  | { kind: 'emblem'; file: string };

export interface HubMode {
  id: GameModeId;
  name: string;
  line: string;
  /** Who plays this mode. */
  players: string;
  /** Card colour, the fight's saturated candy set. */
  color: string;
  /** Stage used on the mode and results pages. */
  theme: StageTheme;
  art: HubArt;
}

const HUB_ART: readonly Omit<HubMode, 'name' | 'line'>[] = [
  {
    id: 'campaign',
    players: '1 PLAYER',
    color: '#ff4b5c',
    theme: 'finale',
    art: { kind: 'campaign' },
  },
  {
    id: 'online',
    players: '2-4 PLAYERS',
    color: '#2f7bff',
    theme: 'peak',
    art: { kind: 'matchup', fighters: ['blaze', 'grim'] },
  },
  {
    id: 'quick',
    players: '1 PLAYER',
    color: '#3fbf5e',
    theme: 'cavern',
    art: { kind: 'emblem', file: 'glove.svg' },
  },
  {
    id: 'road',
    players: '1 PLAYER',
    color: '#ff8a2b',
    theme: 'rooftop',
    art: { kind: 'emblem', file: 'flags.svg' },
  },
  {
    id: 'endless',
    players: '1 PLAYER',
    color: '#8b5cf6',
    theme: 'graveyard',
    art: { kind: 'emblem', file: 'phantom.svg' },
  },
  {
    id: 'bossRush',
    players: '1 PLAYER',
    color: '#e8473a',
    theme: 'volcano',
    art: { kind: 'emblem', file: 'crown.svg' },
  },
  {
    id: 'launch',
    players: '1 PLAYER',
    color: '#f2b51c',
    theme: 'peak',
    art: { kind: 'emblem', file: 'launch.svg' },
  },
  {
    id: 'wild',
    players: '1 PLAYER',
    color: '#16b3b8',
    theme: 'ghostship',
    art: { kind: 'emblem', file: 'wild.svg' },
  },
];

export const HUB_MODES: readonly HubMode[] = HUB_ART.map((art) => ({
  ...art,
  name: MODES[art.id].name.toUpperCase(),
  line: MODES[art.id].description,
}));
