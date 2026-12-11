import { characterById } from '../data/characters';
import { characterPortrait } from './portraits';
import { HudView, type HudOptions } from './hud/HudView';
import './hud/caps.css';
import './matchHud.css';

export type { HudFighter, HudOptions, ModeReadoutItem } from './hud/HudView';

/** The fight HUD (see `ui/hud/HudView.ts`), with the game's photographed portraits. */
export class Hud extends HudView {
  constructor(opts: HudOptions) {
    super(opts, {
      portrait: (id, skin) => characterPortrait(id, skin),
      characterName: (id) => characterById(id).name,
    });
  }
}
