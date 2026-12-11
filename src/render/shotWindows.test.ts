import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { makeFxMaterial } from './fx/FxField';
import { clearShotWindows, setShotWindows, SHOT_RING_AT, SHOT_WINDOW_COUNT, SHOT_WINDOWS } from './shotWindows';
import { CAM_FOV } from '../config';
import { CAM_FAR, CAM_NEAR } from './CameraRig';
import { inkScaleForRows } from './inkScale';
import { HALO_MIN_PX, HALO_PX, INK_PX, markLook, RIM_PX, RING_QUAD, SHOT_INK, WarningLayer, WarningList } from './warningMarks';

function materials(root: THREE.Object3D): THREE.ShaderMaterial[] {
  const out: THREE.ShaderMaterial[] = [];
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (m instanceof THREE.ShaderMaterial) out.push(m);
  });
  return out;
}

/** The text of the trail's branch in the effects shader, up to the next shape. */
function trailBranch(source: string): string {
  const from = source.indexOf('if (shape == 10) {\n    // A shot');
  assert.ok(from >= 0, 'the trail has its own branch after the colour');
  return source.slice(from, source.indexOf('\n  }', from));
}

test('a shot\'s ring leaves a window in a warning box and in a shot\'s trail alike', () => {
  const list = new WarningList();
  list.add('zone', 0, 0, 4, 1);
  list.add('ring', 2, 1.5, 1.2, 1.2);
  list.add('ring', -3, 0.5, 0.6, 0.6);
  setShotWindows(list);
  assert.equal(SHOT_WINDOW_COUNT.value, 2, 'one window for each ring, none for the box');
  assert.deepEqual(SHOT_WINDOWS.value[0]!.toArray(), [2, 1.5, 0.6 * SHOT_RING_AT]);
  assert.deepEqual(SHOT_WINDOWS.value[1]!.toArray(), [-3, 0.5, 0.3 * SHOT_RING_AT]);

  // The trail and the box read the same windows, so one call windows both.
  const fx = makeFxMaterial();
  assert.equal(fx.uniforms.uWindows, SHOT_WINDOWS);
  assert.equal(fx.uniforms.uWindowCount, SHOT_WINDOW_COUNT);
  const layer = new WarningLayer('test');
  layer.draw(list, 1 / 60, true);
  const field = layer.group.getObjectByName('danger-field') as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  assert.ok(field?.visible, 'the box is drawn by the danger field');
  assert.equal(field.material.uniforms.uWindows, SHOT_WINDOWS);
  assert.equal(field.material.uniforms.uWindowCount, SHOT_WINDOW_COUNT);
  assert.ok(materials(layer.group).length > 1, 'the rings have their own meshes');

  // The trail drops every pixel inside a window and inks the window's edge.
  const trail = trailBranch(fx.fragmentShader);
  assert.match(trail, /float pane = shotPane\(vWorld, worldPx, uScale\);/);
  assert.match(trail, /if \(pane < 0\.0\) discard;/);
  assert.match(trail, /outline = max\(outline, step\(pane, w \* worldPx\) \* ink\);/);
  // The window is where the ring is on the fight's plane, not where the trail's layer is pulled to.
  assert.match(fx.vertexShader, /vWorld = world;\n  \/\/ A layer sits off the fight plane/);

  clearShotWindows();
  assert.equal(SHOT_WINDOW_COUNT.value, 0);
  layer.group.removeFromParent();
});

test('a shot\'s ring has room in its quad for its outer ink and the light line outside it, at every size', () => {
  // The smallest ring the threat marks draw (a shot of radius 0.3 or less), and the largest.
  for (const w of [0.9, 2.8]) {
    const list = new WarningList();
    const look = markLook(list.add('ring', 0, 0, w, w), true);
    assert.equal(look.shapeW, w, 'the ring keeps its size');
    assert.equal(look.w, w * RING_QUAD, 'its quad is wider');
    // From a phone's 750 rows to a 4K screen, the camera from nearest to farthest.
    for (const rows of [750, 780, 1080, 1440, 2160]) {
      for (const z of [CAM_NEAR, CAM_FAR]) {
        const perPx = (2 * z * Math.tan((CAM_FOV * Math.PI) / 360)) / rows;
        const scale = inkScaleForRows(rows);
        const ink = INK_PX * scale * perPx;
        const band = RIM_PX * scale * perPx * 0.9;
        const halo = Math.max(HALO_PX * scale, HALO_MIN_PX) * perPx;
        // As the shader draws it: the ring's middle, then the band, its ink and the light line.
        const outer = (w / 2) * SHOT_RING_AT - ink * 0.2 + band + ink * SHOT_INK + halo;
        assert.ok(outer < look.w / 2, `w ${w}, ${rows} rows, z ${z}: reaches ${outer.toFixed(3)} past a quad of ${(look.w / 2).toFixed(3)}`);
      }
    }
  }
});
