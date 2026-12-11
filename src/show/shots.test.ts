import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { CLOSE_BAND, CLOSE_FILL, closeShot, type CamPos, type CloseBand, type ShotSubject } from './shots';

const FOV = 40;

/** Where a world point lands in the view, as a share of its height from the top. */
function shareFromTop(cam: CamPos, aspect: number, x: number, y: number, z: number): number {
  const camera = new THREE.PerspectiveCamera(FOV, aspect, 0.1, 500);
  camera.position.set(cam.x, cam.y, cam.z);
  camera.updateMatrixWorld();
  const p = new THREE.Vector3(x, y, z).project(camera);
  return (1 - p.y) / 2;
}

const subject = (x: number, y: number, height = 1.8): ShotSubject => ({ alive: true, body: { pos: { x, y }, height, halfW: 0.4 } });

test('the close shot stands a fighter in its band, in the fight plane and in front of it', () => {
  const bands: CloseBand[] = [CLOSE_BAND, { top: 0.3, bottom: 0.9 }];
  for (const aspect of [16 / 9, 844 / 390]) {
    for (const band of bands) {
      for (const depth of [0, 0.6]) {
        const cam: CamPos = { x: 0, y: 0, z: 0 };
        const s = subject(2, -1);
        assert.ok(closeShot(cam, [s], FOV, aspect, band, undefined, depth));
        const feet = shareFromTop(cam, aspect, 2, -1, depth);
        const head = shareFromTop(cam, aspect, 2, -1 + 1.8, depth);
        const at = `aspect ${aspect.toFixed(2)}, band ${band.top.toFixed(2)}-${band.bottom.toFixed(2)}, depth ${depth}`;
        assert.ok(Math.abs(feet - band.bottom) < 0.005, `${at}: feet at ${feet.toFixed(3)}`);
        assert.ok(head >= band.top - 0.005, `${at}: head at ${head.toFixed(3)}`);
      }
    }
  }
});

test('the close shot stands a body half the view tall, and widens only for a reach over the band or a wide group', () => {
  for (const aspect of [16 / 9, 844 / 390, 667 / 375]) {
    const at = `aspect ${aspect.toFixed(2)}`;
    // A raised hand that fits under the band: the body is the fill.
    const cam: CamPos = { x: 0, y: 0, z: 0 };
    const s = subject(1, 2, 1.8);
    assert.ok(closeShot(cam, [s], FOV, aspect, CLOSE_BAND, [2 + 1.8 * 1.3]));
    const body = shareFromTop(cam, aspect, 1, 2, 0) - shareFromTop(cam, aspect, 1, 3.8, 0);
    assert.ok(Math.abs(body - CLOSE_FILL) < 0.005, `${at}: body ${body.toFixed(3)} of the view`);
    // A reach that would cross the band's top: the shot widens until it is under it.
    const tall = 2 + 1.8 * 2.2;
    assert.ok(closeShot(cam, [s], FOV, aspect, CLOSE_BAND, [tall]));
    const reach = shareFromTop(cam, aspect, 1, tall, 0);
    assert.ok(Math.abs(reach - CLOSE_BAND.top) < 0.005, `${at}: reach at ${reach.toFixed(3)}`);
    // Two side by side: each still at least 35% of the view tall.
    assert.ok(closeShot(cam, [subject(-1, 0), subject(1, 0)], FOV, aspect, CLOSE_BAND));
    const pair = shareFromTop(cam, aspect, 1, 0, 0) - shareFromTop(cam, aspect, 1, 1.8, 0);
    assert.ok(pair >= 0.35, `${at}: a pair stands ${pair.toFixed(3)} of the view`);
  }
});
