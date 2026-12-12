import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { encodeInput, INPUT_BYTES, NetIntentSource } from '../net/inputCodec';
import { InputManager } from './InputManager';
import { installMenuKeys } from './menuKeys';

/** Node dispatches listeners in registration order, so install menu capture first. */
function desktop(t: TestContext) {
  class Button {
    closest(selector: string) { return selector.includes('button') ? this : null; }
  }
  class Field {}
  const ui = { children: [] as object[] };
  const document = Object.assign(new EventTarget(), {
    body: { classList: { toggle() {} } },
    visibilityState: 'visible',
    getElementById: (id: string) => id === 'ui' ? ui : null,
  });
  const window = Object.assign(new EventTarget(), { document, innerWidth: 1000, innerHeight: 600 });
  const globals = {
    window, document, Element: Button, HTMLElement: Field, HTMLInputElement: Field,
    getComputedStyle: () => ({ visibility: 'visible' }),
  };
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const name of Object.keys(globals)) Reflect.deleteProperty(globalThis, name);
  });
  installMenuKeys(window as unknown as Window);
  const input = new InputManager({ pads: () => [] });
  input.setGameplayControlsActive(true);
  input.setAimAnchor(0);
  input.update();
  function send(type: string, props = {}, target?: object) {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    if (target) Object.defineProperty(event, 'target', { value: target });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { input, send, ui, document, button: new Button(), field: new Field() };
}

for (const [button, action, clientX, aim] of [[0, 'attack', 100, -1], [2, 'weapon', 900, 1]] as const) {
  test(`a short mouse ${action} between steps reaches local and network input once with aim`, (t) => {
    const { input, send } = desktop(t);
    const peer = new NetIntentSource();
    const bytes = new Uint8Array(INPUT_BYTES);
    send('mousedown', { button, clientX });
    send('mouseup', { button, clientX });
    for (const expected of [true, false, false]) {
      input.update();
      encodeInput(input.state, bytes, 0);
      peer.applyFrame(bytes, 0);
      for (const state of [input.state, peer.state]) {
        assert.equal(state[`${action}Pressed`], expected);
        assert.equal(state[`${action}Held`], expected);
        assert.equal(action === 'attack' ? state.weaponHeld : state.attackHeld, false);
        assert.equal(state.anyPressed, expected);
        assert.equal(state.aimX, aim);
      }
    }
  });

  test(`a normal mouse ${action} lasts until release with one press`, (t) => {
    const { input, send } = desktop(t);
    send('mousedown', { button, clientX });
    input.update();
    assert.equal(input.state[`${action}Pressed`], true);
    assert.equal(input.state.aimX, aim);
    input.update();
    assert.equal(input.state[`${action}Pressed`], false);
    assert.equal(input.state[`${action}Held`], true);
    send('mouseup', { button, clientX });
    input.update();
    assert.equal(input.state[`${action}Held`], false);
    assert.equal(input.state[`${action}Pressed`], false);
  });
}

test('a quick right click during a left hold fires once without repeating the attack', (t) => {
  const { input, send } = desktop(t);
  send('mousedown', { button: 0, clientX: 100 });
  input.update();
  send('mousedown', { button: 2, clientX: 900 });
  send('mouseup', { button: 2, clientX: 900 });
  input.update();
  assert.equal(input.state.weaponPressed, true);
  assert.equal(input.state.attackPressed, false);
  assert.equal(input.state.attackHeld, true);
  assert.equal(input.state.aimX, 1);
  send('mousemove', { buttons: 0, clientX: 900 });
  input.update();
  assert.equal(input.state.attackHeld || input.state.weaponHeld, false);
  send('keydown', { code: 'KeyJ' });
  input.update();
  assert.equal(input.state.aimX, 0);
});

for (const code of ['Escape', 'KeyP']) {
  test(`a short ${code} between steps pauses once`, (t) => {
    const { input, send } = desktop(t);
    send('keydown', { code });
    send('keyup', { code });
    input.update();
    assert.equal(input.state.pausePressed, true);
    input.setGameplayControlsActive(false);
    input.update();
    assert.equal(input.state.pausePressed, false);
  });

  test(`holding ${code} through pause, repeat and release does not resume`, (t) => {
    const { input, send } = desktop(t);
    send('keydown', { code });
    input.update();
    assert.equal(input.state.pausePressed, true);
    input.setGameplayControlsActive(false);
    send('keydown', { code, repeat: true });
    input.update();
    assert.equal(input.state.pausePressed, false);
    send('keyup', { code });
    input.update();
    assert.equal(input.state.pausePressed, false);
  });
}

test('a fresh short P can resume a paused fight', (t) => {
  const { input, send } = desktop(t);
  for (const active of [true, false]) {
    input.setGameplayControlsActive(active);
    send('keydown', { code: 'KeyP' });
    send('keyup', { code: 'KeyP' });
    input.update();
    assert.equal(input.state.pausePressed, true);
  }
  input.update();
  assert.equal(input.state.pausePressed, false);
});

test('menu Escape resumes once without pausing the newly active fight', (t) => {
  const { input, send, ui } = desktop(t);
  input.setGameplayControlsActive(false);
  let clicks = 0;
  const back = {
    offsetWidth: 100, offsetHeight: 40, dataset: { back: '' },
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 100, bottom: 40 }),
    click() {
      clicks++;
      ui.children.length = 0;
      input.setGameplayControlsActive(true);
    },
  };
  ui.children.push({ classList: { contains: () => false }, hasAttribute: () => false, querySelectorAll: () => [back] });
  send('keydown', { code: 'Escape' });
  send('keydown', { code: 'Escape', repeat: true });
  send('keyup', { code: 'Escape' });
  assert.equal(clicks, 1);
  input.update();
  assert.equal(input.state.pausePressed, false);
  input.update();
  assert.equal(input.state.pausePressed, false);
});

test('UI clicks, fields, shortcuts, disarmed clicks and touch ghosts stay out of combat', (t) => {
  const { input, send, button, field } = desktop(t);
  assert.equal(send('mousedown', { button: 0, clientX: 100 }, button), false);
  assert.equal(send('keydown', { code: 'Escape' }, field), false);
  assert.equal(send('keydown', { code: 'KeyP', metaKey: true }), false);
  input.setGameplayControlsActive(false);
  assert.equal(send('mousedown', { button: 2, clientX: 900 }), false);
  input.setGameplayControlsActive(true);
  send('touchstart');
  assert.equal(send('mousedown', { button: 0, clientX: 100 }), false);
  input.update();
  assert.equal(input.state.anyPressed, false);
});

for (const interruption of ['blur', 'hidden', 'disarm']) {
  test(`${interruption} cancels unread desktop taps`, (t) => {
    const { input, send, document } = desktop(t);
    for (const button of [0, 2]) {
      send('mousedown', { button, clientX: 100 });
      send('mouseup', { button, clientX: 100 });
    }
    send('keydown', { code: 'Escape' });
    send('keyup', { code: 'Escape' });
    if (interruption === 'blur') send('blur');
    if (interruption === 'hidden') {
      document.visibilityState = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    }
    if (interruption === 'disarm') {
      input.setGameplayControlsActive(false);
      input.setGameplayControlsActive(true);
    }
    input.update();
    assert.equal(input.state.attackPressed || input.state.weaponPressed || input.state.pausePressed, false);
  });
}

test('W + attack aims up without jumping, including taps released between steps', t => {
  const { input, send } = desktop(t);
  send('keydown', { code: 'KeyW' });
  send('mousedown', { button: 0, clientX: 900 });
  send('mouseup', { button: 0, clientX: 900 });
  send('keyup', { code: 'KeyW' });
  input.update();
  assert.equal(input.state.moveY, 1);
  assert.equal(input.state.attackPressed, true);
  assert.equal(input.state.jumpHeld, false);
  input.update();
  assert.equal(input.state.moveY, 0);
  send('keydown', { code: 'ArrowUp' });
  send('keydown', { code: 'KeyJ' });
  input.update();
  assert.equal(input.state.jumpPressed, false);
  input.update();
  assert.equal(input.state.jumpHeld, false);
  send('keydown', { code: 'Space' });
  input.update();
  assert.equal(input.state.jumpPressed, true);
  send('keyup', { code: 'ArrowUp' });
  send('keyup', { code: 'Space' });
  send('keyup', { code: 'KeyJ' });
  input.update();
  send('keydown', { code: 'KeyW' });
  input.update();
  input.update();
  input.update();
  assert.equal(input.state.jumpPressed, true);
  input.update();
  assert.equal(input.state.jumpPressed, false);
});

for (const lead of [1, 2]) {
  test('up can lead the click by ' + lead + ' simulation ticks without spending a jump', t => {
    const { input, send } = desktop(t);
    send('keydown', { code: 'KeyW' });
    for (let i = 0; i < lead; i++) {
      input.update();
      assert.equal(input.state.jumpPressed, false);
    }
    send('mousedown', { button: 0, clientX: 900 });
    if (lead === 1) send('keyup', { code: 'KeyW' });
    input.update();
    assert.equal(input.state.attackPressed, true);
    assert.equal(input.state.moveY, 1);
    for (let i = 0; i < 4; i++) {
      input.update();
      assert.equal(input.state.jumpHeld, false);
    }
  });
}

test('a short W jump survives release, but focus loss cancels it and Space is immediate', t => {
  const { input, send } = desktop(t);
  send('keydown', { code: 'KeyW' });
  input.update();
  send('keyup', { code: 'KeyW' });
  input.update();
  assert.equal(input.state.jumpPressed, true);
  input.update();
  send('keydown', { code: 'KeyW' });
  input.update();
  send('blur');
  for (let i = 0; i < 4; i++) {
    input.update();
    assert.equal(input.state.jumpHeld, false);
  }
  send('keydown', { code: 'Space' });
  input.update();
  assert.equal(input.state.jumpPressed, true);
});
