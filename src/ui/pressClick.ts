/**
 * A page that opens on a press (the title starts the moment it is touched) is
 * on screen before that press ends, so the click the press ends in would land
 * on whatever the new page drew under the finger. Call this as the page opens:
 * the click of the press now held is swallowed, and nothing else is.
 */
export function swallowPressClick(target: Window = window): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (event: Event): void => {
    event.stopImmediatePropagation();
    event.preventDefault();
    done();
  };
  const done = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    target.removeEventListener('click', stop, true);
    target.removeEventListener('pointerdown', done, true);
    target.removeEventListener('keydown', done, true);
    target.removeEventListener('pointerup', lifted, true);
    target.removeEventListener('pointercancel', lifted, true);
  };
  // The click follows the lift at once; after that a click is somebody's new choice.
  const lifted = (): void => {
    timer = setTimeout(done, 350);
  };
  target.addEventListener('click', stop, true);
  target.addEventListener('pointerdown', done, true);
  target.addEventListener('keydown', done, true);
  target.addEventListener('pointerup', lifted, true);
  target.addEventListener('pointercancel', lifted, true);
}
