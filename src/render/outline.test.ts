import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { INK_FLOOR, addOutline, hullSegments, isOutlinePart, outlineInk, outlinePixels, outlineSource, type OutlineHull } from './outline';

test('outline width is 2 px at 1080 rows, scales with resolution, and is thinner on a phone', () => {
  assert.equal(outlinePixels(1080), 2);
  assert.equal(outlinePixels(2160), 4);
  assert.equal(outlinePixels(1440), 2 * 1440 / 1080);
  // 844x390 at the phone tier's 1.5 pixel ratio is 585 rows.
  const phone = outlinePixels(585);
  assert.ok(phone >= 1.5 && phone < outlinePixels(1080), `phone width ${phone}`);
  assert.equal(outlinePixels(4320), 4, 'never thicker than 4 px');
});

test('ink is a dark tone of the part colour, never black', () => {
  for (const hex of [0xff3048, 0x2f7bff, 0xffd84a, 0xfff6e0, 0xffffff, 0x101010]) {
    const color = new THREE.Color(hex);
    const ink = outlineInk(color);
    // Judged as it looks on screen, in sRGB.
    const source = color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    const dark = ink.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    const name = hex.toString(16);
    assert.ok(dark.l <= Math.max(source.l * 0.3, INK_FLOOR) + 1e-4, `${name}: ink is dark (${dark.l.toFixed(3)})`);
    assert.ok(dark.l >= INK_FLOOR - 1e-4, `${name}: ink is not black`);
    if (source.s > 0.1) assert.ok(Math.abs(dark.h - source.h) < 1e-3, `${name}: ink keeps the hue`);
  }
});

/** The hull an approved rig is dressed with when it is built. */
function hullOf(root: THREE.Object3D): OutlineHull {
  const hulls: OutlineHull[] = [];
  root.traverse((node) => { if (node.userData.outlineHull) hulls.push(node as OutlineHull); });
  assert.equal(hulls.length, 1, 'exactly one hull, so one extra draw for the whole character');
  return hulls[0]!;
}

/** World position of hull vertex `i` as the GPU skins it. */
function skinnedWorld(hull: OutlineHull, i: number): THREE.Vector3 {
  hull.skeleton.update();
  return hull.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(hull.matrixWorld);
}

for (const id of ['volt', 'grim', 'ace', 'skeletonKing', 'miniDragon']) {
  test(`${id}: one hull follows every opaque part, and skips the ground shadow`, () => {
    const rig = buildApprovedRig(subjectById(id), 1.8);
    const hull = hullOf(rig.root);
    const parts: THREE.Mesh[] = [];
    rig.root.traverse((node) => { if (!node.userData.outlineHull && isOutlinePart(node)) parts.push(node); });
    const shadow = rig.root.getObjectByName('approved-ground-shadow');
    assert.ok(shadow && !isOutlinePart(shadow), 'the ground shadow gets no ink');
    let vertices = 0;
    let partTriangles = 0;
    for (const part of parts) {
      vertices += outlineSource(part).getAttribute('position').count;
      partTriangles += (part.geometry.index?.count ?? part.geometry.getAttribute('position').count) / 3;
    }
    assert.equal(hull.geometry.getAttribute('position').count, vertices, 'every vertex of every part source');
    const hullTriangles = hull.geometry.index!.count / 3;
    // Low-poly models (boxes, panels) cost little either way; round, detailed ones must come in well under.
    assert.ok(hullTriangles <= partTriangles && (partTriangles < 5000 || hullTriangles <= partTriangles * 0.6),
      `hull ${hullTriangles} triangles against ${partTriangles} in the parts`);
    assert.ok(parts.every((part) => !part.castShadow && !part.receiveShadow), 'parts hand the shadow to the hull');

    // Pose the rig, then check the hull lands on the parts (rigid and skinned alike).
    rig.setPose({ armR: { x: 0, y: 0, z: -1.2 }, legL: { x: 0.4, y: 0, z: 0.5 }, head: { x: 0, y: 0.3, z: 0 } }, 1);
    rig.setFacing(-1);
    rig.update(1);
    rig.root.updateMatrixWorld(true);
    let base = 0;
    const expected = new THREE.Vector3();
    for (const part of parts) {
      const count = outlineSource(part).getAttribute('position').count;
      for (const i of [0, Math.floor(count / 2), count - 1]) {
        if (part instanceof THREE.SkinnedMesh) part.getVertexPosition(i, expected);
        else expected.fromBufferAttribute(outlineSource(part).getAttribute('position') as THREE.BufferAttribute, i);
        expected.applyMatrix4(part.matrixWorld);
        const got = skinnedWorld(hull, base + i);
        assert.ok(got.distanceTo(expected) < 1e-4, `${part.name || 'part'} vertex ${i} off by ${got.distanceTo(expected)}`);
      }
      base += count;
    }
  });
}

test('a hidden part collapses its slice of the hull', () => {
  const rig = buildApprovedRig(subjectById('volt'), 1.8);
  const hull = hullOf(rig.root);
  const head = rig.joints.head;
  head.visible = false;
  hull.skeleton.update();
  const matrices = hull.skeleton.boneMatrices!;
  let collapsed = 0;
  let shown = 0;
  hull.skeleton.bones.forEach((bone, i) => {
    let underHead = false;
    for (let node: THREE.Object3D | null = bone; node; node = node.parent) if (node === head) underHead = true;
    const zero = matrices.slice(i * 16, i * 16 + 12).every((value) => value === 0);
    if (underHead) {
      assert.ok(zero, `${bone.name || 'part'} under the hidden head is collapsed`);
      collapsed += 1;
    } else if (!zero) shown += 1;
  });
  assert.ok(collapsed > 0 && shown > 0, `collapsed ${collapsed}, shown ${shown}`);
});

test('a second call adds nothing, and the merged geometry is shared by the same model', () => {
  const a = buildApprovedRig(subjectById('blaze'), 1.8);
  const b = buildApprovedRig(subjectById('blaze'), 1.8);
  const hullA = hullOf(a.root);
  assert.equal(addOutline(a.root, 'again'), null);
  hullOf(a.root);
  const hullB = hullOf(b.root);
  assert.equal(hullA.geometry, hullB.geometry);
  assert.notEqual(hullA.skeleton, hullB.skeleton);
});

test('round parts are outlined from a coarser copy, but never one edited after it was built', () => {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.4, 20, 14), new THREE.MeshStandardMaterial());
  const coarse = outlineSource(ball);
  assert.ok(coarse !== ball.geometry && coarse.getAttribute('position').count < ball.geometry.getAttribute('position').count);
  const box = new THREE.Box3().setFromBufferAttribute(coarse.getAttribute('position') as THREE.BufferAttribute);
  assert.ok(Math.abs(box.max.y - 0.4) < 1e-6 && Math.abs(box.min.y + 0.4) < 1e-6, 'same size and poles');

  const squashed = new THREE.SphereGeometry(0.4, 20, 14);
  squashed.scale(1, 0.5, 1);
  const egg = new THREE.Mesh(squashed, new THREE.MeshStandardMaterial());
  assert.equal(outlineSource(egg), squashed, 'an edited sphere keeps its own shape');

  const moved = new THREE.SphereGeometry(0.4, 20, 14).translate(0, 0.3, -0.1);
  const movedSource = outlineSource(new THREE.Mesh(moved, new THREE.MeshStandardMaterial()));
  assert.notEqual(movedSource, moved, 'a sphere that was only moved still gets the coarse copy');
  const movedBox = new THREE.Box3().setFromBufferAttribute(movedSource.getAttribute('position') as THREE.BufferAttribute);
  assert.ok(Math.abs(movedBox.max.y - 0.7) < 1e-6 && Math.abs(movedBox.getCenter(new THREE.Vector3()).z + 0.1) < 1e-6, 'moved with it');

  const plain = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3), new THREE.MeshStandardMaterial());
  assert.equal(outlineSource(plain), plain.geometry);
});

test('hull detail follows a part\'s size: small parts coarse, big ones keep their curve', () => {
  for (const radius of [0.05, 0.2, 0.5, 1.2]) {
    const n = hullSegments(radius);
    const sag = radius * (1 - Math.cos(Math.PI / n));
    assert.ok(sag <= 0.008 + 1e-9, `radius ${radius}: ${n} segments sag ${sag.toFixed(4)}`);
  }
  assert.ok(hullSegments(0.05) < hullSegments(1.2));
  const small = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 14), new THREE.MeshStandardMaterial());
  const big = new THREE.Mesh(new THREE.SphereGeometry(2, 20, 14), new THREE.MeshStandardMaterial());
  assert.ok(outlineSource(small).getAttribute('position').count < 100);
  assert.equal(outlineSource(big), big.geometry, 'a big sphere already at its detail is outlined as it is');
});
