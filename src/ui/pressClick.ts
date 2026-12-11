/**
 * A page that opens on a press (the title starts the moment it is touched) is
 * on screen before that press ends, so the click the press ends in would land
 * on whatever the new page drew under the finger. Call this as the page opens:
 * the click of the press now held is swallowed, and nothing else is.
 */
export function swallowPressClick(target: Window = window): void {
  // Use the options object on both calls. Node 22's EventTarget ignores
  // a boolean capture flag on removal, leaving a guard on later presses.
  const capture = { capture: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (event: Event): void => {
    event.stopImmediatePropagation();
    event.preventDefault();
    done();
  };
  const done = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    target.removeEventListener('click', stop, capture);
    target.removeEventListener('pointerdown', done, capture);
    target.removeEventListener('keydown', done, capture);
    target.removeEventListener('pointerup', lifted, capture);
    target.removeEventListener('pointercancel', lifted, capture);
  };
  // The click follows the lift at once; after that a click is somebody's new choice.
  const lifted = (): void => {
    timer = setTimeout(done, 350);
  };
  target.addEventListener('click', stop, capture);
  target.addEventListener('pointerdown', done, capture);
  target.addEventListener('keydown', done, capture);
  target.addEventListener('pointerup', lifted, capture);
  target.addEventListener('pointercancel', lifted, capture);
}
