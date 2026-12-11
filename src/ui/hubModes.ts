import type { StageTheme } from '../data/types';
import type { GameModeId } from '../progress/types';

/**
 * The hub's cards, one per way to play, in the order they are drawn
 * (Campaign first and biggest). Keyed by the game's mode ids. The name and
 * one line repeat the mode table's words in capitals for the card; what the
 * hub adds is the art, photographed from the live models, the colour and
 * the painted stage behind it.
 */
export interface HubArt {
  kind: 'fighter' | 'boss' | 'enemy';
  id: string;
}

export interface HubMode {
  id: GameModeId;
  name: string;
  line: string;
  /** Who plays: shown as a chip on the card. */
  players: string;
  /** Card colour, the fight's saturated candy set. */
  color: string;
  /** Painted stage the card's picture stands in. */
  theme: StageTheme;
  art: readonly HubArt[];
}

export const HUB_MODES: readonly HubMode[] = [
  {
    id: 'campaign',
    name: 'CAMPAIGN',
    line: 'Fight your way to the final boss.',
    players: '1 PLAYER',
    color: '#ff4b5c',
    theme: 'finale',
    art: [{ kind: 'fighter', id: 'volt' }],
  },
  {
    id: 'online',
    name: 'ONLINE',
    line: 'Join a fight with friends.',
    players: '2-4 PLAYERS',
    color: '#2f7bff',
    theme: 'peak',
    art: [{ kind: 'fighter', id: 'kaze' }, { kind: 'fighter', id: 'grim' }],
  },
  {
    id: 'quick',
    name: 'QUICK BATTLE',
    line: 'Pick a stage and fight the computer.',
    players: '1 PLAYER',
    color: '#3fbf5e',
    theme: 'cavern',
    art: [{ kind: 'fighter', id: 'grim' }],
  },
  {
    id: 'road',
    name: 'RUMBLE ROAD',
    line: 'Take your fighter through six battles.',
    players: '1 PLAYER',
    color: '#ff8a2b',
    theme: 'rooftop',
    art: [{ kind: 'fighter', id: 'kaze' }],
  },
  {
    id: 'endless',
    name: 'ENDLESS WAVES',
    line: 'See how many waves you can beat.',
    players: '1 PLAYER',
    color: '#8b5cf6',
    theme: 'graveyard',
    art: [{ kind: 'enemy', id: 'skeleton' }, { kind: 'enemy', id: 'slime' }],
  },
  {
    id: 'bossRush',
    name: 'BOSS RUSH',
    line: 'Fight the bosses you beat and race the clock.',
    players: '1 PLAYER',
    color: '#e8473a',
    theme: 'volcano',
    art: [{ kind: 'boss', id: 'skeletonKing' }],
  },
  {
    id: 'launch',
    name: 'BIG LAUNCH',
    line: 'Wind up one giant hit and see how far it flies.',
    players: '1 PLAYER',
    color: '#f2b51c',
    theme: 'peak',
    art: [{ kind: 'fighter', id: 'volt' }],
  },
  {
    id: 'wild',
    name: 'WILD FIGHTS',
    line: 'Try a fight with a silly rule.',
    players: '1 PLAYER',
    color: '#16b3b8',
    theme: 'ghostship',
    art: [{ kind: 'enemy', id: 'ghost' }],
  },
];
