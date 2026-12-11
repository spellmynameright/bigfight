import { characterById } from '../data/characters';
import { plateUrl } from '../stages/plates';
import { characterCssColor } from './cardColors';
import { el } from './dom';
import { icon } from './icons';
import { characterPortrait, hubScene, lookShot, warmPhoto } from './portraits';
import type { UnlockPicture } from './resultBeats';

/**
 * What a results beat opened, shown as the thing itself: a new fighter as
 * their portrait, a new stage as its painting, a new way to play as the
 * picture on its hub card, a new look worn by the fighter who fought. Kept
 * in one small file so a shared prize ceremony can take its place whole.
 */

/** Photographs an unlock's picture ahead of its beat, so it is there the frame the beat lands. */
export function warmUnlock(picture: UnlockPicture, fighterId: string): void {
  const make = maker(picture, fighterId);
  if (make) warmPhoto(make);
}

function maker(picture: UnlockPicture, fighterId: string): (() => string) | null {
  switch (picture.kind) {
    case 'fighter': return () => characterPortrait(picture.id);
    case 'look': return () => lookShot(fighterId, picture.skinId);
    case 'mode': return () => hubScene(picture.id);
    case 'stage':
    case 'icon': return null;
  }
}

/** The large picture of an unlock, inside a beat's card. */
export function unlockPicture(parent: HTMLElement, picture: UnlockPicture, fighterId: string): HTMLElement {
  const frame = el('div', `bf-show-pic bf-show-pic-${picture.kind}`, parent);
  if (picture.kind === 'stage') {
    const plate = el('img', 'bf-show-pic-img', frame);
    plate.alt = '';
    plate.decoding = 'sync';
    plate.src = plateUrl(picture.theme, 'far');
    return frame;
  }
  if (picture.kind === 'icon') {
    icon(picture.name, 'bf-show-pic-icon', frame);
    return frame;
  }
  if (picture.kind === 'fighter') frame.style.setProperty('--card', characterCssColor(characterById(picture.id)));
  const image = el('img', 'bf-show-pic-img', frame);
  image.alt = '';
  image.decoding = 'sync';
  image.src = maker(picture, fighterId)!();
  return frame;
}

/** The small picture an unlock leaves in its chip. */
export function unlockThumb(parent: HTMLElement, picture: UnlockPicture, fighterId: string): void {
  if (picture.kind === 'icon') {
    icon(picture.name, 'bf-show-chip-icon', parent);
    return;
  }
  const image = el('img', 'bf-show-chip-thumb', parent);
  image.alt = '';
  image.decoding = 'sync';
  image.src = picture.kind === 'stage' ? plateUrl(picture.theme, 'far') : maker(picture, fighterId)!();
}
