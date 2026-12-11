import assert from 'node:assert/strict';
import { test } from 'node:test';
import { swallowPressClick } from './pressClick';

/** Sends a click and says whether anything below the guard heard it. */
function clickHeard(target: EventTarget): boolean {
  let heard = false;
  const listen = (): void => { heard = true; };
  target.addEventListener('click', listen);
  target.dispatchEvent(new Event('click', { cancelable: true }));
  target.removeEventListener('click', listen);
  return heard;
}

test('the click of the press that opened a page is swallowed, and only that one', () => {
  const page = new EventTarget();
  swallowPressClick(page as unknown as Window);
  page.dispatchEvent(new Event('pointerup'));
  assert.equal(clickHeard(page), false, 'the press that opened the page clicked through');
  assert.equal(clickHeard(page), true, 'the next click was swallowed too');
});

test('a new press is a new choice: its click goes through', () => {
  const page = new EventTarget();
  swallowPressClick(page as unknown as Window);
  page.dispatchEvent(new Event('pointercancel'));
  page.dispatchEvent(new Event('pointerdown'));
  assert.equal(clickHeard(page), true);
});

test('a key press after the page opened is never swallowed', () => {
  const page = new EventTarget();
  swallowPressClick(page as unknown as Window);
  page.dispatchEvent(new Event('keydown'));
  assert.equal(clickHeard(page), true);
});

test('a press lifted with no click stops guarding soon after', async () => {
  const page = new EventTarget();
  swallowPressClick(page as unknown as Window);
  page.dispatchEvent(new Event('pointerup'));
  await new Promise((resolve) => setTimeout(resolve, 420));
  assert.equal(clickHeard(page), true);
});
