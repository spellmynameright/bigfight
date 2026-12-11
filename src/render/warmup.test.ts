import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as THREE from 'three';
import { compileSettled, type CompilingRenderer } from './warmup';

interface FakeProgram { ready: boolean; isReady(): boolean }

/** A renderer whose programs get ready, or whose materials are disposed, when the test says. */
function fakeRenderer(names: string[], parallel = true) {
  const materials = names.map((name) => ({ name }) as unknown as THREE.Material);
  const programs = new Map<THREE.Material, FakeProgram>();
  for (const material of materials) {
    const program: FakeProgram = { ready: false, isReady() { return this.ready; } };
    programs.set(material, program);
  }
  const named = (name: string): THREE.Material => materials[names.indexOf(name)]!;
  const renderer: CompilingRenderer = {
    compile: () => new Set(materials),
    // Like three's property map: a disposed material comes back with no program.
    properties: { get: (material) => ({ currentProgram: programs.get(material) }) },
    extensions: { get: () => (parallel ? {} : null) },
  };
  return {
    renderer,
    ready: (name: string) => { programs.get(named(name))!.ready = true; },
    dispose: (name: string) => { programs.delete(named(name)); },
  };
}

/** Timer stand-in: the test runs each queued check by hand. */
function queue() {
  const waiting: (() => void)[] = [];
  return { later: (check: () => void) => { waiting.push(check); }, run: () => { waiting.shift()?.(); }, size: () => waiting.length };
}

const scene = {} as THREE.Object3D;
const camera = {} as THREE.Camera;

test('the compile settles once every program is ready', async () => {
  const fake = fakeRenderer(['body', 'visor']);
  const timers = queue();
  let settled = false;
  const done = compileSettled(fake.renderer, scene, camera, timers.later).then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false, 'nothing is ready yet');
  fake.ready('body');
  timers.run();
  await Promise.resolve();
  assert.equal(settled, false, 'the visor is still compiling');
  fake.ready('visor');
  timers.run();
  await done;
  assert.equal(settled, true);
  assert.equal(timers.size(), 0, 'no check is left queued');
});

test('a material disposed while it compiles is let go, and the wait still settles', async () => {
  const fake = fakeRenderer(['body', 'visor']);
  const timers = queue();
  const done = compileSettled(fake.renderer, scene, camera, timers.later);
  fake.ready('body');
  // The fight is left: its visor material is disposed before its program is ready.
  fake.dispose('visor');
  assert.doesNotThrow(() => timers.run());
  assert.equal(await done, scene);
  assert.equal(timers.size(), 0);
});

test('without parallel compile the first check waits a turn', async () => {
  const fake = fakeRenderer(['body'], false);
  const timers = queue();
  let settled = false;
  void compileSettled(fake.renderer, scene, camera, timers.later).then(() => { settled = true; });
  assert.equal(timers.size(), 1, 'the first check is queued, not run at once');
  fake.ready('body');
  timers.run();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, true);
});
