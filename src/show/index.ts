import { characterById } from '../data/characters';
import type { BossId } from '../data/types';
import { bossShot, fighterShot, SHOW_SIZE } from '../ui/portraits';
import { ShowDirector, type ShowOptions } from './ShowDirector';
import './show.css';

export { emptyFeed, type ShowFeed } from './ShowDirector';

/** The fight's show layer (see `show/ShowDirector.ts`), with pictures photographed from the live models. */
export class Show extends ShowDirector {
  constructor(opts: ShowOptions) {
    super(opts, {
      fighterShot: (id, skin) => fighterShot(id, skin, SHOW_SIZE),
      bossShot: (id) => bossShot(id as BossId, SHOW_SIZE),
      characterName: (id) => characterById(id).name,
    });
  }
}
