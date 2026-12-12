import assert from 'node:assert/strict';
import test from 'node:test';
import { lastDevice, lastPadIndex } from './device';
import { GamepadInput, PAD, type PadLike } from './gamepad';
import { InputManager } from './InputManager';

/** A stand-in for one standard-mapping pad that a test presses by hand. */
class FakePad implements PadLike {
  connected = true;
  readonly mapping = 'standard';
  readonly axes = [0, 0, 0, 0];
  readonly buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  constructor(readonly index: number, readonly id = `pad ${index}`) {}
  press(button: number, down = true): void {
    this.buttons[button] = { pressed: down, value: down ? 1 : 0 };
  }
  pull(button: number, value: number): void {
    this.buttons[button] = { pressed: false, value };
  }
}

function rig(): { pads: (FakePad | null)[]; input: InputManager } {
  const pads: (FakePad | null)[] = [null, null, null, null];
  const input = new InputManager({ pads: () => pads });
  input.setGameplayControlsActive(true);
  return { pads, input };
}

test('pad buttons map onto the fight input with one-step pressed flags', () => {
  const { pads, input } = rig();
  const pad = new FakePad(0);
  pads[0] = pad;
  input.update();

  const cases: [number, 'jump' | 'attack' | 'weapon'][] = [
    [PAD.A, 'jump'],
    [PAD.X, 'attack'],
    [PAD.B, 'weapon'],
    [PAD.RT, 'weapon'],
  ];
  for (const [button, action] of cases) {
    pad.press(button);
    input.update();
    assert.equal(input.state[`${action}Pressed`], true, `button ${button} presses ${action}`);
    assert.equal(input.state[`${action}Held`], true);
    input.update();
    assert.equal(input.state[`${action}Pressed`], false, `button ${button}: pressed lasts exactly one step`);
    assert.equal(input.state[`${action}Held`], true, `button ${button}: held while down`);
    pad.press(button, false);
    input.update();
    assert.equal(input.state[`${action}Held`], false);
  }
  // A pad never aims: it attacks the way the fighter faces.
  pad.press(PAD.X);
  input.update();
  assert.equal(input.state.aimX, 0);
  pad.press(PAD.X, false);

  // Y, the bumpers and the left trigger do nothing in a fight.
  for (const spare of [PAD.Y, PAD.LB, PAD.RB, PAD.LT]) {
    pad.press(spare);
    input.update();
    const s = input.state;
    assert.equal(s.jumpHeld || s.attackHeld || s.weaponHeld || s.pausePressed, false, `button ${spare} is spare`);
    pad.press(spare, false);
    input.update();
  }

  pad.press(PAD.START);
  input.update();
  assert.equal(input.state.pausePressed, true);
  input.update();
  assert.equal(input.state.pausePressed, false, 'Start pauses once, not every step it is held');
});

test('a half-pulled trigger fires the weapon, a light touch does not', () => {
  const { pads, input } = rig();
  const pad = new FakePad(0);
  pads[0] = pad;
  pad.pull(PAD.RT, 0.3);
  input.update();
  assert.equal(input.state.weaponHeld, false);
  pad.pull(PAD.RT, 0.7);
  input.update();
  assert.equal(input.state.weaponPressed, true);
});

test('stick and d-pad move, with a dead zone for worn sticks', () => {
  const { pads, input } = rig();
  const pad = new FakePad(0);
  pads[0] = pad;
  pad.press(PAD.A);
  input.update();
  pad.press(PAD.A, false);
  pad.axes[0] = 0.15;
  pad.axes[1] = -0.1;
  input.update();
  assert.equal(input.state.moveX, 0, 'drift reads nothing');
  assert.equal(input.state.moveY, 0);
  pad.axes[0] = 1;
  pad.axes[1] = 0;
  input.update();
  assert.equal(input.state.moveX, 1);
  pad.axes[0] = 0;
  pad.axes[1] = -1;
  input.update();
  assert.equal(input.state.moveY, 1, 'stick up is up');
  pad.axes[1] = 0;
  pad.press(PAD.LEFT);
  input.update();
  assert.equal(input.state.moveX, -1, 'd-pad left');
  pad.press(PAD.LEFT, false);
  pad.press(PAD.DOWN);
  input.update();
  assert.equal(input.state.moveY, -1, 'd-pad down');
});

test('the pad that was last used drives, any of four', () => {
  const { pads, input } = rig();
  const all = [0, 1, 2, 3].map((i) => new FakePad(i));
  all.forEach((p, i) => (pads[i] = p));
  input.update();
  all[3]!.press(PAD.A);
  input.update();
  assert.equal(input.state.jumpPressed, true);
  assert.equal(lastDevice(), 'pad');
  assert.equal(lastPadIndex(), 3);
  all[3]!.press(PAD.A, false);
  all[1]!.press(PAD.X);
  input.update();
  assert.equal(input.state.attackPressed, true);
  assert.equal(lastPadIndex(), 1);
  // A stick resting off-centre on a pad nobody is driving with does not leak in
  // (a full push would count as picking that pad up).
  all[2]!.axes[0] = 0.45;
  all[1]!.press(PAD.X, false);
  input.update();
  input.update();
  assert.equal(input.state.moveX, 0);
  assert.equal(lastPadIndex(), 1);
  all[2]!.axes[0] = 1;
  input.update();
  assert.equal(input.state.moveX, 1, 'pushing the stick all the way picks that pad up');
  assert.equal(lastPadIndex(), 2);
});

test('pulling out the driving pad pauses the fight for exactly one step', () => {
  const { pads, input } = rig();
  const pad = new FakePad(0);
  pads[0] = pad;
  pad.press(PAD.A);
  input.update();
  pad.press(PAD.A, false);
  input.update();
  pads[0] = null;
  assert.doesNotThrow(() => input.update());
  assert.equal(input.state.pausePressed, true, 'pad gone: pause');
  input.update();
  assert.equal(input.state.pausePressed, false, 'only once');
  assert.equal(input.state.jumpHeld, false);

  // Plugged back in: no error, no pause, and it drives again once used.
  pads[0] = new FakePad(0);
  assert.doesNotThrow(() => input.update());
  assert.equal(input.state.pausePressed, false);
  pads[0]!.press(PAD.X);
  input.update();
  assert.equal(input.state.attackPressed, true);
});

test('a pad pulled out while a menu is up does not pause anything', () => {
  const { pads, input } = rig();
  input.setGameplayControlsActive(false);
  const pad = new FakePad(0);
  pads[0] = pad;
  pad.press(PAD.X);
  input.update();
  pad.press(PAD.X, false);
  input.update();
  pads[0] = null;
  input.update();
  assert.equal(input.state.pausePressed, false);
});

test('a pad nobody touched can come and go quietly', () => {
  const { pads, input } = rig();
  pads[2] = new FakePad(2);
  input.update();
  pads[2] = null;
  input.update();
  assert.equal(input.state.pausePressed, false, 'it never drove, so nothing pauses');
});

test('a broken or missing pad list never throws', () => {
  const sources = [() => null, () => { throw new Error('no pads'); }, () => [null, { index: 1 } as unknown as PadLike]];
  for (const source of sources) {
    const pad = new GamepadInput(source);
    assert.doesNotThrow(() => pad.poll());
    assert.equal(pad.connectedCount, 0);
  }
});

test('menus: a held direction steps once, then repeats after a pause', () => {
  const pads: (FakePad | null)[] = [new FakePad(0), null, null, null];
  const pad = new GamepadInput(() => pads);
  pads[0]!.press(PAD.DOWN);
  const steps: number[] = [];
  for (let step = 0; step < 40; step += 1) {
    pad.poll();
    if (pad.menuDir === 'down') steps.push(step);
  }
  assert.deepEqual(steps, [0, 22, 29, 36]);
  pads[0]!.press(PAD.A);
  pad.poll();
  assert.equal(pad.confirmPressed, true);
  pad.poll();
  assert.equal(pad.confirmPressed, false, 'A presses a menu button once');
});

test('the top face button dances once per press without a combat action', () => {
  const pad = new FakePad(0);
  const gamepad = new GamepadInput(() => [pad]);
  for (const [held, pressed] of [[true, true], [true, false], [false, false], [true, true]] as const) {
    pad.press(PAD.Y, held);
    gamepad.poll();
    assert.equal(gamepad.dancePressed, pressed);
    assert.equal(gamepad.attackHeld || gamepad.jumpHeld || gamepad.weaponHeld || gamepad.pauseHeld, false);
  }
});
