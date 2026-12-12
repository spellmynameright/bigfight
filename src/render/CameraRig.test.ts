import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { CAM_FOV } from '../config';
import { bossById } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { STAGES } from '../data/stages';
import type { SaveSettings } from '../data/types';
import { thumbZones, touchLayout } from '../input/touchLayout';
import { BELOW_FLOOR_MAX, CAM_FAR, CAM_NEAR, CameraRig, FEET_DESK, FEET_LOW_DESK, FEET_LOW_TOUCH, FEET_TOUCH, floorLine, liveDistance, SHAKE_REST_DIST, viewHeight, type CameraSubject } from './CameraRig';
import { DEFAULT_FX_SETTINGS, type FxSettings } from './fx/viewSettings';

const rooftop = STAGES.find((stage) => stage.id === 'rooftop')!;
const DT = 1 / 60;

function fighter(x: number, y = 0, height = 1.8): CameraSubject & { body: { pos: { x: number; y: number } } } {
  return { alive: true, body: { pos: { x, y }, height, halfW: 0.42 } };
}

function camera(aspect = 16 / 9): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(CAM_FOV, aspect, 0.1, 500);
  cam.position.set(0, 4, 20);
  return cam;
}

function rig(cam: THREE.PerspectiveCamera, settings: Partial<SaveSettings> = {}, touch = false): CameraRig {
  const live: FxSettings = { ...DEFAULT_FX_SETTINGS, ...settings };
  const r = new CameraRig(cam, { settings: () => live, touch, seed: 7 });
  r.setStage(rooftop);
  return r;
}

/** Screen position (0..1 from the bottom left) of a world point, as the camera sees it now. */
function screen(cam: THREE.PerspectiveCamera, x: number, y: number): { x: number; y: number } {
  cam.updateMatrixWorld();
  const v = new THREE.Vector3(x, y, 0).project(cam);
  return { x: (v.x + 1) / 2, y: (v.y + 1) / 2 };
}

function run(r: CameraRig, players: CameraSubject[], frames: number, dt = DT): void {
  for (let i = 0; i < frames; i += 1) {
    r.follow(players, null, []);
    r.update(dt);
  }
}

test('two fighters close together are about 18% of the screen, feet a third of the way up, floor in view', () => {
  const cam = camera();
  const r = rig(cam);
  const players = [fighter(-0.7), fighter(0.7)];
  run(r, players, 1);
  assert.ok(cam.position.z >= CAM_NEAR - 1e-9 && cam.position.z <= CAM_FAR, `dolly ${cam.position.z}`);
  const feet = screen(cam, 0, 0).y;
  const share = screen(cam, 0, 1.8).y - feet;
  assert.ok(share >= 0.17 && share <= 0.19, `fighter is ${(share * 100).toFixed(1)}% of the screen`);
  assert.ok(Math.abs(feet - FEET_DESK) < 0.005, `feet sit ${(feet * 100).toFixed(1)}% up the screen`);
  assert.ok(FEET_DESK >= 0.28 && FEET_DESK <= 0.34);
  assert.ok(screen(cam, 0, -0.7).y >= 0, 'the front of the platform shows');
});

test('touch keeps feet above the bottom quarter, clear of the thumbs, and the fighter about a fifth of the screen', () => {
  const cam = camera(844 / 390);
  const r = rig(cam, {}, true);
  run(r, [fighter(-0.7), fighter(0.7)], 1);
  const feet = screen(cam, 0, 0).y;
  assert.ok(feet >= 0.235 && Math.abs(feet - FEET_TOUCH) < 0.005, `feet at ${feet}`);
  const share = screen(cam, 0, 1.8).y - feet;
  assert.ok(share >= 0.19 && share <= 0.21, `fighter is ${(share * 100).toFixed(1)}% of the screen`);
});

/** Each set-up the fight is seen in, by where the fighters stand on Rooftop. */
const SET_UPS: Record<string, readonly number[]> = {
  alone: [0],
  near: [-0.75, 0.75],
  far: [-7, 7],
  edge: [11],
  spawns: [-8, 8],
};

test('a fighter is about the same size on screen in every set-up, and never smaller than in the live game', () => {
  // The live game showed a standing fighter 158 px tall at 1920x1080 and 57 px at 844x390 (14.6%).
  for (const [aspect, touch, least] of [[16 / 9, false, 0.146], [844 / 390, true, 0.146]] as const) {
    const sizes: Record<string, number> = {};
    for (const [name, xs] of Object.entries(SET_UPS)) {
      const cam = camera(aspect);
      const r = rig(cam, {}, touch);
      run(r, xs.map((x) => fighter(x)), 240);
      sizes[name] = screen(cam, xs[0]!, 1.8).y - screen(cam, xs[0]!, 0).y;
    }
    const values = Object.values(sizes);
    const big = Math.max(...values);
    const small = Math.min(...values);
    const shown = JSON.stringify(Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, +(v * 100).toFixed(1)])));
    assert.ok(small >= big * 0.85, `${touch ? 'phone' : 'desktop'}: size changes by ${((1 - small / big) * 100).toFixed(0)}% across ${shown}`);
    assert.ok(small >= least, `${touch ? 'phone' : 'desktop'}: smaller than the live game: ${shown}`);
  }
});

/** The live game's camera at rest for these feet points (the first the local player's): its distance and the middle of its view. */
function liveView(points: readonly { x: number; y: number }[], aspect: number): { dist: number; x: number; y: number } {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const dist = liveDistance(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), CAM_FOV, aspect);
  let w = 0, cx = 0, cy = 0;
  points.forEach((p, i) => { const k = i === 0 ? 2 : 1; w += k; cx += p.x * k; cy += p.y * k; });
  return { dist, x: cx / w, y: (cy / w) * 0.6 + 2 };
}

test('beside a boss on a high platform the player is at least as big as in the live game, its feet clear of the cards', () => {
  // The Skeleton King stands on a platform 5.2 up and is 4.5 tall.
  for (const [aspect, touch] of [[16 / 9, false], [844 / 390, true]] as const) {
    const cam = camera(aspect);
    const r = rig(cam, {}, touch);
    const player = fighter(0);
    const boss: CameraSubject = { alive: true, body: { pos: { x: 2, y: 5.2 }, height: 4.5, halfW: 1.4 } };
    for (let i = 0; i < 240; i += 1) {
      r.follow([player], boss, []);
      r.update(DT);
    }
    const live = liveView([player.body.pos, boss.body.pos], aspect);
    const liveH = viewHeight(live.dist, CAM_FOV);
    const feet = screen(cam, 0, 0).y;
    const share = screen(cam, 0, 1.8).y - feet;
    const where = touch ? 'phone' : 'desktop';
    assert.ok(share >= 1.8 / liveH - 1e-9, `${where}: the player is ${(share * 100).toFixed(1)}% of the screen, ${(1.8 / liveH * 100).toFixed(1)}% in the live game`);
    assert.ok(feet >= (touch ? FEET_LOW_TOUCH : FEET_LOW_DESK) - 1e-6, `${where}: feet at ${(feet * 100).toFixed(1)}%, down among the cards`);
    const head = screen(cam, 2, 9.7).y;
    const liveHead = 0.5 + (9.7 - live.y) / liveH;
    assert.ok(head <= Math.max(0.92, liveHead) + 1e-6, `${where}: the boss's head at ${(head * 100).toFixed(1)}%, the live game's at ${(liveHead * 100).toFixed(1)}%`);
  }
});

test('Boss Rush keeps high bosses below the measured status strip and the other fighter above the controls', () => {
  for (const level of LEVELS) {
    if (!level.bossId) continue;
    const stage = STAGES.find(s => s.id === level.stageId)!;
    const high = stage.platforms.reduce((a, b) => a.y > b.y ? a : b);
    const boss = fighter(high.x, high.y, 1.8 * bossById(level.bossId).scale);
    const player = fighter(0);
    // Include the smaller game viewports with the review header above the game.
    for (const [width, height, touch, strip] of [
      [640, 336, true, 62], [640, 360, true, 62], [1180, 629, true, 62],
      [1180, 660, true, 62], [1440, 869, false, 68], [1280, 720, false, 66],
    ] as const) {
      const cam = camera(width / height);
      const r = new CameraRig(cam, { touch });
      r.setStage(stage);
      run(r, [player], 1);
      for (let i = 0; i < 180; i += 1) {
        r.follow([player], boss, [], strip / height);
        r.update(DT);
      }
      const top = (1 - screen(cam, high.x, high.y + boss.body.height).y) * height;
      assert.ok(top >= strip + 6, `${level.bossId} at ${width}: head at ${top.toFixed(1)}px, strip ends at ${strip}px`);
      assert.ok(screen(cam, 0, 0).y >= (touch ? FEET_LOW_TOUCH : FEET_LOW_DESK) - 1e-6);
      assert.ok(cam.position.z <= CAM_FAR);
    }
  }
});

test('a fighter dropping back in from the sky eases the view out to it: no jump, and the one standing stays clear of the cards', () => {
  for (const [aspect, touch] of [[16 / 9, false], [844 / 390, true]] as const) {
    const cam = camera(aspect);
    const r = rig(cam, {}, touch);
    const stander = fighter(3);
    const back = { ...fighter(-6, 0), alive: false };
    run(r, [stander, back], 120);
    // Back in high over the stage, falling slowly at first.
    back.alive = true;
    back.body.pos.y = 13;
    let last = cam.position.clone();
    let most = 0;
    for (let i = 0; i < 120; i += 1) {
      back.body.pos.y = Math.max(0, back.body.pos.y - 0.05 - i * 0.004);
      run(r, [stander, back], 1);
      const h = viewHeight(last.z, CAM_FOV);
      most = Math.max(most, Math.hypot(cam.position.x - last.x, cam.position.y - last.y) / h, Math.abs(cam.position.z - last.z) / last.z);
      last = cam.position.clone();
      const feet = screen(cam, stander.body.pos.x, 0).y;
      assert.ok(feet >= (touch ? FEET_LOW_TOUCH : FEET_LOW_DESK) - 1e-6, `frame ${i}: the standing fighter's feet at ${(feet * 100).toFixed(1)}%, among the cards`);
    }
    assert.ok(most <= 0.04, `${touch ? 'phone' : 'desktop'}: the view moved ${(most * 100).toFixed(1)}% of itself in one frame`);
  }
});

test('an enemy flying high never brings the floor down, and one standing far off that the live game showed stays in view', () => {
  const cam = camera();
  const r = rig(cam);
  const player = fighter(4);
  // A skeleton standing 13 away (out of the camera's own reach) and a ghost high over the player.
  const skeleton: CameraSubject = { alive: true, body: { pos: { x: -9, y: 0 }, height: 1.6, halfW: 0.5 } };
  const ghost: CameraSubject = { alive: true, body: { pos: { x: 5, y: 11 }, height: 1.4, halfW: 0.6 } };
  for (let i = 0; i < 240; i += 1) {
    r.follow([player], null, [skeleton, ghost]);
    r.update(DT);
  }
  const feet = screen(cam, 4, 0).y;
  assert.ok(feet >= FEET_DESK - 1e-6, `the floor came down to ${(feet * 100).toFixed(1)}% for an enemy in the sky`);
  const left = screen(cam, -9.5, 0).x;
  assert.ok(left >= 0, `the standing skeleton is off the left edge (${left.toFixed(3)})`);
  const live = liveView([player.body.pos, skeleton.body.pos, ghost.body.pos], 16 / 9);
  assert.ok(cam.position.z <= live.dist + 1e-6, `stood back to ${cam.position.z.toFixed(2)}, the live game to ${live.dist.toFixed(2)}`);
});

test('on a phone the camera moves the player out from under the buttons, keeping everyone in view', () => {
  const zones = thumbZones(touchLayout({ width: 844, height: 390, safe: { left: 47, top: 0, right: 47, bottom: 21 }, scale: 1, statusBottom: 0 }), 844, 390);
  // The buttons cover the right corner from about two thirds across, up to about three fifths of the height.
  assert.ok(zones.right.left > 0.6 && zones.right.left < 0.75 && zones.right.top > 0.5 && zones.right.top < 0.7, JSON.stringify(zones));
  assert.ok(zones.left.right > 0.2 && zones.left.right < 0.35 && zones.left.top > 0.4 && zones.left.top < 0.6, JSON.stringify(zones));
  const frame = (withThumbs: boolean, steady = false) => {
    const cam = camera(844 / 390);
    const live: FxSettings = { ...DEFAULT_FX_SETTINGS, camera: steady ? 'steady' : DEFAULT_FX_SETTINGS.camera };
    const r = new CameraRig(cam, { settings: () => live, touch: true, seed: 7, ...(withThumbs ? { thumbs: () => zones, localIndex: 1 } : {}) });
    r.setStage(rooftop);
    const players = [fighter(-3), fighter(5)];
    run(r, players, 240);
    return { right: screen(cam, 5.42, 0).x, feet: screen(cam, 5, 0).y, other: screen(cam, -3.42, 0).x, x: cam.position.x };
  };
  const plain = frame(false);
  assert.ok(plain.right > zones.right.left && plain.feet < zones.right.top, `without it the player stands under the buttons: ${JSON.stringify(plain)}`);
  const moved = frame(true);
  assert.ok(moved.right <= zones.right.left - 0.015, `the player is clear of the buttons: ${JSON.stringify(moved)}`);
  assert.ok(moved.other >= 0, 'the other fighter is still in view');
  assert.equal(frame(true, true).x, frame(false, true).x, 'the steady camera never moves for the thumbs');
});

test('on a phone, when sliding alone would push someone out of view, the camera stands back a little to clear the player', () => {
  const zones = thumbZones(touchLayout({ width: 844, height: 390, safe: { left: 47, top: 0, right: 47, bottom: 21 }, scale: 1, statusBottom: 0 }), 844, 390);
  const frame = (withThumbs: boolean, gap: number) => {
    const cam = camera(844 / 390);
    const r = new CameraRig(cam, { settings: () => DEFAULT_FX_SETTINGS, touch: true, seed: 7, ...(withThumbs ? { thumbs: () => zones, localIndex: 0 } : {}) });
    r.setStage(rooftop);
    const players = [fighter(-gap / 2), fighter(gap / 2)];
    run(r, players, 300);
    return { left: screen(cam, -gap / 2 - 0.42, 0).x, other: screen(cam, gap / 2 + 0.42, 0).x, z: cam.position.z };
  };
  // The widest spread where the player starts under the stick and the plain camera still has room.
  let found = false;
  for (let gap = 8; gap <= 22 && !found; gap += 0.5) {
    const plain = frame(false, gap);
    if (plain.left >= zones.left.right) continue;
    const moved = frame(true, gap);
    if (moved.z <= plain.z + 1e-6) continue;
    found = true;
    assert.ok(moved.left >= zones.left.right, `the player is clear of the stick (gap ${gap}): ${JSON.stringify({ plain, moved })}`);
    assert.ok(moved.other <= 1, 'the other fighter is still in view');
    assert.ok(moved.z <= Math.min(CAM_FAR, plain.z * 1.3) + 1e-6, 'standing back by at most a third more');
  }
  assert.ok(found, 'some spread needs the camera to stand back');
});

test('on a phone, a player spawned by the blast line comes out from under the stick, the view past the line no wider than the stick', () => {
  const cavern = STAGES.find((stage) => stage.id === 'cavern')!;
  // Phones with a notch and home bar, with their landscape insets. (On a 667 by 375 phone the four
  // spread across the stage already need the far limit, so there the stick fades instead.)
  for (const [width, height, side, bottom] of [[844, 390, 47, 21], [932, 430, 59, 21]] as const) {
    const zones = thumbZones(touchLayout({ width, height, safe: { left: side, top: 0, right: side, bottom }, scale: 1, statusBottom: 0 }), width, height);
    const frame = (withThumbs: boolean) => {
      const cam = camera(width / height);
      const r = new CameraRig(cam, { settings: () => DEFAULT_FX_SETTINGS, touch: true, seed: 7, ...(withThumbs ? { thumbs: () => zones, localIndex: 0 } : {}) });
      r.setStage(cavern);
      // The four-way spawns, the player's first.
      const players = cavern.versusSpawns!.map((s) => fighter(s.x, 0));
      run(r, players, 300);
      const ends = players.map((p) => [screen(cam, p.body.pos.x - 0.42, 0).x, screen(cam, p.body.pos.x + 0.42, 0).x]);
      return { left: ends[0]![0]!, ends, blast: screen(cam, cavern.blast.left, 0).x };
    };
    const plain = frame(false);
    assert.ok(plain.left < zones.left.right, `${width}x${height}: without it the player starts under the stick: ${JSON.stringify(plain)}`);
    const moved = frame(true);
    assert.ok(moved.left >= zones.left.right, `${width}x${height}: the player is clear of the stick: ${JSON.stringify({ zones: zones.left, moved })}`);
    for (const [l, r] of moved.ends) assert.ok(l! >= 0 && r! <= 1, `${width}x${height}: everyone in view: ${JSON.stringify(moved.ends)}`);
    assert.ok(moved.blast <= zones.left.right + 1e-6, `${width}x${height}: past the blast line by ${moved.blast}, the stick covers ${zones.left.right}`);
    // A player standing by the line itself: the view hangs past the line, under the stick, to clear them.
    {
      const cam = camera(width / height);
      const r = new CameraRig(cam, { settings: () => DEFAULT_FX_SETTINGS, touch: true, seed: 7, thumbs: () => zones, localIndex: 0 });
      r.setStage(cavern);
      const pair = [fighter(cavern.blast.left + 1.5, 0), fighter(cavern.blast.left + 8, 0)];
      run(r, pair, 300);
      const left = screen(cam, pair[0]!.body.pos.x - 0.42, 0).x;
      const line = screen(cam, cavern.blast.left, 0).x;
      assert.ok(left >= zones.left.right, `${width}x${height}: by the line, the player is clear of the stick: ${left} against ${zones.left.right}`);
      assert.ok(line > 0 && line <= zones.left.right + 1e-6, `${width}x${height}: the line in view at ${line}, no further in than the stick's ${zones.left.right}`);
    }
  }
});

test('spread-out fighters are all kept in frame, and the dolly never passes the far limit', () => {
  for (const aspect of [16 / 9, 844 / 390]) {
    const cam = camera(aspect);
    const r = rig(cam);
    const players = [fighter(-11), fighter(11, 6)];
    run(r, players, 120);
    assert.ok(cam.position.z <= CAM_FAR + 1e-9, `dolly ${cam.position.z}`);
    for (const p of players) {
      const lo = screen(cam, p.body.pos.x - 0.42, p.body.pos.y);
      const hi = screen(cam, p.body.pos.x + 0.42, p.body.pos.y + 1.8);
      assert.ok(lo.x >= 0 && hi.x <= 1 && lo.y >= 0 && hi.y <= 1, `fighter at ${p.body.pos.x} is cut off (aspect ${aspect})`);
      // Never smaller than a standard fighter at the far limit (9.8% of the screen).
      assert.ok(hi.y - lo.y >= 1.8 / viewHeight(CAM_FAR, CAM_FOV) - 1e-6, `fighter is ${((hi.y - lo.y) * 100).toFixed(1)}% tall`);
    }
  }
});

test('a fighter that suddenly flies wide is never cut off while the camera catches up', () => {
  const cam = camera();
  const r = rig(cam);
  const a = fighter(-0.7);
  const b = fighter(0.7);
  run(r, [a, b], 60);
  for (let i = 0; i < 24; i += 1) {
    b.body.pos.x += 0.9; // 54 units a second, a ring-out launch
    b.body.pos.y += 0.2;
    run(r, [a, b], 1);
    const hi = screen(cam, b.body.pos.x + 0.42, b.body.pos.y + 1.8);
    assert.ok(hi.x <= 1 && hi.y <= 1, `frame ${i}: fighter at ${b.body.pos.x.toFixed(1)} left the screen`);
  }
});

test('framing is the same at any frame rate, and the camera comes back in as fast as it went out', () => {
  const at = (dt: number, seconds: number, far: boolean): number => {
    const cam = camera();
    const r = rig(cam);
    run(r, [fighter(-0.7), fighter(0.7)], 1);
    const spread = far ? [fighter(-12), fighter(12)] : [fighter(-0.7), fighter(0.7)];
    if (!far) run(r, [fighter(-12), fighter(12)], Math.round(2 / dt), dt);
    run(r, spread, Math.round(seconds / dt), dt);
    return cam.position.z;
  };
  for (const far of [true, false]) {
    const a = at(1 / 60, 0.5, far);
    const b = at(1 / 144, 0.5, far);
    assert.ok(Math.abs(a - b) < 0.15, `${far ? 'out' : 'in'}: ${a} at 60 Hz, ${b} at 144 Hz`);
  }
  const outStart = at(1 / 60, 0, true);
  const outHalf = at(1 / 60, 0.5, true);
  const outEnd = at(1 / 60, 4, true);
  const inStart = at(1 / 60, 0, false);
  const inHalf = at(1 / 60, 0.5, false);
  const outDone = (outHalf - outStart) / (outEnd - outStart);
  const inDone = (inStart - inHalf) / (inStart - CAM_NEAR);
  assert.ok(outDone > 0.9, `zoom out covers ${(outDone * 100).toFixed(0)}% in half a second`);
  assert.ok(Math.abs(inDone - outDone) < 0.03, `zoom in covers ${(inDone * 100).toFixed(0)}% in half a second, out ${(outDone * 100).toFixed(0)}%`);
});

test('reset snaps to the new framing on the next frame', () => {
  const cam = camera();
  const r = rig(cam);
  run(r, [fighter(-12), fighter(12)], 120);
  r.reset();
  run(r, [fighter(-0.7), fighter(0.7)], 1);
  assert.ok(cam.position.z < CAM_NEAR + 0.6, `still at ${cam.position.z} after a reset`);
});

test('the steady camera never moves or shakes', () => {
  const cam = camera();
  const r = rig(cam, { camera: 'steady' });
  run(r, [fighter(-0.7), fighter(0.7)], 1);
  const pos = cam.position.clone();
  const rot = cam.rotation.clone();
  r.shake(1.35);
  run(r, [fighter(-9), fighter(9, 5)], 30);
  assert.ok(cam.position.distanceTo(pos) < 1e-9, 'the steady camera moved');
  assert.deepEqual([cam.rotation.x, cam.rotation.y, cam.rotation.z], [rot.x, rot.y, rot.z]);
});

/** The camera's move from its framed spot for 20 frames after a jolt of `amount`. */
function jolted(settings: Partial<SaveSettings>, seed: number, amount: number): number[] {
  const cam = camera();
  const live: FxSettings = { ...DEFAULT_FX_SETTINGS, ...settings };
  const r = new CameraRig(cam, { settings: () => live, seed });
  r.setStage(rooftop);
  const players = [fighter(-0.7), fighter(0.7)];
  run(r, players, 30);
  const still = cam.position.clone();
  r.shake(amount);
  const out: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    run(r, players, 1);
    assert.deepEqual([cam.rotation.x, cam.rotation.y, cam.rotation.z], [0, 0, 0], 'the shake turned the camera');
    out.push(Math.hypot(cam.position.x - still.x, cam.position.y - still.y), cam.position.x - still.x);
  }
  return out;
}

test('a jolt moves the screen as far as the live game\'s did, dying away at 6 per second', () => {
  // The live game moved its camera by the jolt's size at its resting distance; nearer, the same move on screen is smaller.
  const moves = jolted({}, 3, 0.4).filter((_, i) => i % 2 === 0);
  const z = CAM_NEAR;
  for (let i = 0; i < moves.length; i += 1) {
    const expected = 0.4 * Math.exp(-6 * DT * (i + 1)) * Math.min(1, z / SHAKE_REST_DIST);
    assert.ok(Math.abs(moves[i]! - expected) < 1e-9, `frame ${i}: moved ${moves[i]}, expected ${expected}`);
  }
  // A weaker jolt never cuts a stronger one short.
  const cam = camera();
  const r = rig(cam);
  run(r, [fighter(0)], 1);
  r.shake(1.35);
  r.shake(0.2);
  assert.equal(r.shaking, 1.35);
});

test('shake is zero when the shake setting is 0, shake is off or motion is reduced, and the same seed shakes the same way', () => {
  for (const off of [{ shakeAmount: 0 }, { shake: false }, { reducedMotion: true }]) {
    const t = jolted(off, 3, 1);
    assert.ok(t.every((v) => Math.abs(v) < 1e-9), `camera moved with ${JSON.stringify(off)}`);
  }
  const a = jolted({}, 3, 1);
  assert.deepEqual(a, jolted({}, 3, 1));
  assert.notDeepEqual(a, jolted({}, 4, 1));
  const half = jolted({ shakeAmount: 0.5 }, 3, 1);
  for (let i = 0; i < a.length; i += 2) assert.ok(Math.abs(half[i]! - a[i]! / 2) < 1e-9, 'half shake is not half the move');
});

test('reduced motion switched on part way through stops the shake at once', () => {
  const cam = camera();
  const live: FxSettings = { ...DEFAULT_FX_SETTINGS };
  const r = new CameraRig(cam, { settings: () => live });
  r.setStage(rooftop);
  const players = [fighter(-0.7), fighter(0.7)];
  run(r, players, 30);
  const still = cam.position.clone();
  r.shake(1);
  run(r, players, 2);
  assert.ok(cam.position.distanceTo(still) > 0.5, 'the jolt did not move the view');
  live.reducedMotion = true;
  run(r, players, 1);
  assert.ok(cam.position.distanceTo(still) < 1e-9, 'the shake carried on under reduced motion');
});

test('shake asked for on the steady camera does not carry over when the player switches back', () => {
  const cam = camera();
  const live: FxSettings = { ...DEFAULT_FX_SETTINGS, camera: 'steady' };
  const r = new CameraRig(cam, { settings: () => live });
  r.setStage(rooftop);
  const players = [fighter(-0.7), fighter(0.7)];
  run(r, players, 1);
  r.shake(1);
  run(r, players, 1);
  live.camera = 'dynamic';
  run(r, players, 1);
  assert.equal(r.shaking, 0, 'a jolt asked for on the steady camera was kept');
  assert.deepEqual([cam.rotation.x, cam.rotation.y, cam.rotation.z], [0, 0, 0]);
});

/** The most of the view's height the fight camera may show under the stage's floor line (the lead's bound for this round). */
const MOST_UNDER_FLOOR = 0.34;

test('a fighter falling to a knock-out under the stage never pulls the view more than a little under the floor line, on every stage', () => {
  assert.ok(BELOW_FLOOR_MAX <= MOST_UNDER_FLOOR, `the camera's own bound (${BELOW_FLOOR_MAX}) is inside the set amount`);
  let checked = 0;
  for (const stage of STAGES) {
    const floor = floorLine(stage)!;
    for (const [aspect, touch] of [[16 / 9, false], [844 / 390, true], [667 / 375, true]] as const) {
      // The one left standing across the stage, and at the edge they were knocked from (the camera close in).
      for (const near of [false, true]) {
        const cam = camera(aspect);
        const live: FxSettings = { ...DEFAULT_FX_SETTINGS, shake: false };
        const r = new CameraRig(cam, { settings: () => live, touch, seed: 7 });
        r.setStage(stage);
        const main = stage.platforms.reduce((a, b) => (b.w > a.w ? b : a));
        const stander = fighter(near ? main.x + main.w / 2 - 0.8 : main.x - main.w * 0.25, main.y);
        const at = `${stage.id} at ${aspect.toFixed(2)}${near ? ', the other at the edge' : ''}`;
        const faller = fighter(main.x + main.w / 2 + 1, main.y);
        run(r, [stander, faller], 60);
        const standerTall = screen(cam, stander.body.pos.x, stander.body.pos.y + 1.8).y - screen(cam, stander.body.pos.x, stander.body.pos.y).y;
        // The faller drops at the fall speed from the floor to the blast line.
        for (let y = main.y; y > stage.blast.bottom; y -= 22 / 60) {
          faller.body.pos.y = y;
          run(r, [stander, faller], 1);
          const h = viewHeight(cam.position.z, CAM_FOV);
          const bottom = cam.position.y - h / 2;
          assert.ok(bottom >= floor - MOST_UNDER_FLOOR * h - 1e-6,
            `${at}: the view shows ${((floor - bottom) / h * 100).toFixed(1)}% of its height under the floor line, with the faller at ${y.toFixed(1)}`);
          checked += 1;
        }
        for (let i = 0; i < 30; i += 1) run(r, [stander, faller], 1);
        const tall = screen(cam, stander.body.pos.x, stander.body.pos.y + 1.8).y - screen(cam, stander.body.pos.x, stander.body.pos.y).y;
        assert.ok(tall >= standerTall * 0.8, `${at}: the fighter left standing keeps its size (${(standerTall * 100).toFixed(1)}% then ${(tall * 100).toFixed(1)}%)`);
      }
    }
  }
  assert.ok(checked > 1000, `${checked} frames checked`);
});

test('a knock-out burst is drawn inside the screen, clear of the fighter cards, the bars and a phone\'s thumbs, and a point already clear stays put', () => {
  const sizes = [
    { w: 1920, h: 1080, touch: false, safe: { left: 0, top: 0, right: 0, bottom: 0 } },
    { w: 844, h: 390, touch: true, safe: { left: 47, top: 0, right: 47, bottom: 21 } },
    { w: 667, h: 375, touch: true, safe: { left: 0, top: 0, right: 0, bottom: 0 } },
  ];
  let moved = 0;
  for (const size of sizes) {
    const zones = size.touch ? thumbZones(touchLayout({ width: size.w, height: size.h, safe: size.safe, scale: 1, statusBottom: 0 }), size.w, size.h) : null;
    const cam = camera(size.w / size.h);
    const r = new CameraRig(cam, { settings: () => DEFAULT_FX_SETTINGS, touch: size.touch, seed: 7, ...(zones ? { thumbs: () => zones, localIndex: 0 } : {}) });
    r.setStage(rooftop);
    run(r, [fighter(-2), fighter(2)], 120);
    const v = r.viewRect();
    const w = v.right - v.left;
    const h = v.top - v.bottom;
    const out = { x: 0, y: 0 };
    for (let i = -4; i <= 24; i += 1) {
      for (let j = -4; j <= 24; j += 1) {
        const x = v.left + (i / 20) * w;
        const y = v.bottom + (j / 20) * h;
        r.safePoint(x, y, out);
        const sx = (out.x - v.left) / w;
        const sy = (out.y - v.bottom) / h;
        const where = `${size.w}x${size.h}: (${(i / 20).toFixed(2)}, ${(j / 20).toFixed(2)}) drawn at (${sx.toFixed(3)}, ${sy.toFixed(3)})`;
        assert.ok(sx >= 0.04 - 1e-9 && sx <= 0.96 + 1e-9, `${where} is inside the sides`);
        assert.ok(sy >= (size.touch ? 0.24 : 0.19) - 1e-9 && sy <= 0.84 + 1e-9, `${where} is clear of the cards and the bars`);
        if (zones) {
          assert.ok(!(sx > zones.right.left && sy < zones.right.top), `${where} is clear of the buttons`);
          assert.ok(!(sx < zones.left.right && sy < zones.left.top), `${where} is clear of the stick`);
        }
        const clear = i / 20 >= 0.1 && i / 20 <= 0.6 && j / 20 >= 0.7 && j / 20 <= 0.8;
        if (clear) assert.ok(Math.abs(out.x - x) < 1e-9 && Math.abs(out.y - y) < 1e-9, `${where} was already clear and stays put`);
        if (Math.abs(out.x - x) > 1e-9 || Math.abs(out.y - y) > 1e-9) moved += 1;
      }
    }
  }
  assert.ok(moved > 500, `${moved} points moved`);
});
