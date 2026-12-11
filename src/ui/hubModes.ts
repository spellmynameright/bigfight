import { MODES } from '../data/modes';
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
  /** One model standing on the card, or ('scene') a whole moment of the fight, named by the mode's id. */
  kind: 'fighter' | 'boss' | 'enemy' | 'scene';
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

const HUB_ART: readonly Omit<HubMode, 'name' | 'line'>[] = [
  {
    id: 'campaign',
    players: '1 PLAYER',
    color: '#ff4b5c',
    theme: 'finale',
    art: [{ kind: 'scene', id: 'campaign' }],
  },
  {
    id: 'online',
    players: '2-4 PLAYERS',
    color: '#2f7bff',
    theme: 'peak',
    art: [{ kind: 'scene', id: 'online' }],
  },
  {
    id: 'quick',
    players: '1 PLAYER',
    color: '#3fbf5e',
    theme: 'cavern',
    art: [{ kind: 'fighter', id: 'grim' }],
  },
  {
    id: 'road',
    players: '1 PLAYER',
    color: '#ff8a2b',
    theme: 'rooftop',
    art: [{ kind: 'scene', id: 'road' }],
  },
  {
    id: 'endless',
    players: '1 PLAYER',
    color: '#8b5cf6',
    theme: 'graveyard',
    art: [{ kind: 'scene', id: 'endless' }],
  },
  {
    id: 'bossRush',
    players: '1 PLAYER',
    color: '#e8473a',
    theme: 'volcano',
    art: [{ kind: 'scene', id: 'bossRush' }],
  },
  {
    id: 'launch',
    players: '1 PLAYER',
    color: '#f2b51c',
    theme: 'peak',
    art: [{ kind: 'scene', id: 'launch' }],
  },
  {
    id: 'wild',
    players: '1 PLAYER',
    color: '#16b3b8',
    theme: 'ghostship',
    art: [{ kind: 'scene', id: 'wild' }],
  },
];

export const HUB_MODES: readonly HubMode[] = HUB_ART.map((art) => ({
  ...art,
  name: MODES[art.id].name.toUpperCase(),
  line: MODES[art.id].description,
}));
