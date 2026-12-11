/**
 * Which kind of controls the player last touched: keyboard and mouse, the
 * touch screen, or a gamepad. Key hints in the fight and the controls page
 * follow it, and haptics pick the phone or the pad by it.
 */

export type InputDevice = 'keys' | 'touch' | 'pad';

type Listener = (device: InputDevice) => void;

let current: InputDevice = 'keys';
let padIndex: number | null = null;
const listeners = new Set<Listener>();

export function lastDevice(): InputDevice {
  return current;
}

/** `navigator.getGamepads()` index of the pad that last did something, or null. */
export function lastPadIndex(): number | null {
  return padIndex;
}

/** Records the device that was just used; listeners hear about real changes only. */
export function noteDevice(device: InputDevice, pad: number | null = null): void {
  if (device === 'pad') padIndex = pad;
  if (device === current) return;
  current = device;
  for (const fn of listeners) fn(device);
}

/** Calls `fn` on every change; returns the unsubscribe. */
export function onDeviceChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
