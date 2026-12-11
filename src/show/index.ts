import { characterById } from '../data/characters';
import { characterPortrait } from '../ui/portraits';
import { ShowDirector, type ShowOptions } from './ShowDirector';
import './show.css';

export { emptyFeed, type ShowFeed } from './ShowDirector';

/** The fight's show layer (see `show/ShowDirector.ts`), with the game's photographed portraits. */
export class Show extends ShowDirector {
  constructor(opts: ShowOptions) {
    super(opts, {
      portrait: characterPortrait,
      characterName: (id) => characterById(id).name,
    });
  }
}
