import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { WEAPONS } from '../data/weapons';
import { SUBJECTS, subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import {
  INK_FLOOR, INK_MAX_LUMINANCE, OUTLINE_BOLDEST, OUTLINE_WORLD, OutlineMask, addOutline, hullSegments, inkPixels, isOutlinePart,
  keepOutlineWhenFaded, outlineInk, outlinePixels, outlineSource, relativeLuminance,
  type OutlineHull,
} from './outline';

test('the ink is 3.5 px at 1080 rows, scaling with resolution', () => {
  assert.equal(outlinePixels(1080), 3.5);
  assert.equal(outlinePixels(1440), 3.5 * 1440 / 1080);
  assert.equal(outlinePixels(2160), 7);
  assert.equal(outlinePixels(4320), 7, 'never thicker than 7 px');
  // 844x390 at the phone tier's 1.5 pixel ratio is 585 rows: a 2.25 px ink, never under 2.
  assert.equal(outlinePixels(585), 2.25);
});

test('ink is bold at hero size and never under 2 px at fight size, on both tiers', () => {
  // Pixels per world unit for a 1.8-unit fighter drawn this tall, the heights measured in the finish shots.
  const perUnit = (pixelsTall: number) => pixelsTall / 1.8;
  const tiers = [
    // Desktop: 1920x1080. Phone: 667x375 at a pixel ratio of 2.
    { name: 'desktop', rows: 1080, hero: 506, middle: 213, fight: 110 },
    { name: 'phone', rows: 750, hero: 352, middle: 149, fight: 76 },
  ];
  for (const tier of tiers) {
    const hero = inkPixels(tier.rows, perUnit(tier.hero));
    const middle = inkPixels(tier.rows, perUnit(tier.middle));
    const fight = inkPixels(tier.rows, perUnit(tier.fight));
    assert.ok(fight >= (tier.name === 'desktop' ? 3 : 2), `${tier.name} fight size: ${fight} px`);
    assert.ok(middle >= fight && hero >= middle, `${tier.name}: bolder as the fighter grows`);
    assert.ok(hero >= 1.25 * fight, `${tier.name} hero size is bold: ${hero} px against ${fight}`);
    assert.ok(hero <= outlinePixels(tier.rows) * OUTLINE_BOLDEST, `${tier.name}: capped so thin parts never swell`);
  }
  assert.equal(inkPixels(1080, perUnit(110)), 3.5, 'desktop fight size keeps the 3.5 px line');
  assert.equal(inkPixels(1080, 10_000), 3.5 * OUTLINE_BOLDEST, 'a close-up is capped');
  // The hull shader draws the same width: world width in pixels, between the thinnest and boldest ink.
  const hull = new THREE.Group();
  hull.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  addOutline(hull);
  let vertex = '';
  hull.traverse((node) => { if (node.userData.outlineHull) vertex = ((node as THREE.Mesh).material as THREE.ShaderMaterial).vertexShader; });
  assert.ok(vertex.includes(`clamp( ${OUTLINE_WORLD} * pixelsPerUnit, outlinePx, outlinePx * ${OUTLINE_BOLDEST} )`), 'shader width matches inkPixels');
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

/** WCAG contrast between two relative luminances. */
function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The darkest background a line at INK_MAX_LUMINANCE still meets 3:1 against. */
const LINE_BAR = 3;
const LIGHTEST_INK_FLOOR = LINE_BAR * (INK_MAX_LUMINANCE + 0.05) - 0.05;

test('ink is dark enough on every colour, white parts too, for a 3:1 line on any mid-tone or lighter background', () => {
  for (const hex of [0xff3048, 0x2f7bff, 0xffd84a, 0xfff6e0, 0xffffff, 0x101010, 0x7adfff, 0x39ff88, 0x8a2be2]) {
    const ink = relativeLuminance(outlineInk(new THREE.Color(hex)));
    const name = hex.toString(16);
    assert.ok(ink <= INK_MAX_LUMINANCE + 1e-6, `${name}: ink luminance ${ink}`);
    assert.ok(contrast(ink, LIGHTEST_INK_FLOOR) >= LINE_BAR - 1e-6, `${name}: ${contrast(ink, LIGHTEST_INK_FLOOR).toFixed(2)}:1`);
  }
  assert.ok(LIGHTEST_INK_FLOOR < 0.15, `a 3:1 line from a background luminance of ${LIGHTEST_INK_FLOOR.toFixed(3)} up`);
});

test(`every fighter, enemy, boss, sidekick and weapon has one ink edge, at ${LINE_BAR}:1 on any mid-tone or lighter background`, () => {
  // Some weapons paint a glow on a 2D canvas; the test runner has no DOM.
  const fakeContext: object = new Proxy({}, { get: () => () => fakeContext, set: () => true });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }) };
  const models: [string, THREE.Object3D][] = [
    ...SUBJECTS.map((subject): [string, THREE.Object3D] => [subject.id, buildApprovedRig(subject, 1.8).root]),
    ...WEAPONS.map((weapon): [string, THREE.Object3D] => [`weapon ${weapon.id}`, buildWeaponModel(weapon)]),
  ];
  let inks = 0;
  for (const [name, root] of models) {
    const hulls: OutlineHull[] = [];
    const skins: THREE.SkinnedMesh[] = [];
    root.traverse((node) => {
      if (node.userData.outlineHull) hulls.push(node as OutlineHull);
      else if (node.name.startsWith('outline-')) skins.push(node as THREE.SkinnedMesh);
    });
    assert.equal(hulls.length, 1, `${name}: one hull`);
    assert.equal(skins.length, 0, `${name}: no second edge mesh, so one extra draw for the whole model`);
    const colors = hulls[0]!.geometry.getAttribute('outlineColor');
    const seen = new Set<string>();
    for (let i = 0; i < colors.count; i += 1) {
      const ink = new THREE.Color(colors.getX(i), colors.getY(i), colors.getZ(i));
      if (seen.has(ink.getHexString())) continue;
      seen.add(ink.getHexString());
      const ratio = contrast(relativeLuminance(ink), LIGHTEST_INK_FLOOR);
      assert.ok(ratio >= LINE_BAR - 1e-6, `${name}: ink ${ink.getHexString()} reads at only ${ratio.toFixed(2)}:1`);
      inks += 1;
    }
  }
  assert.ok(models.length > 30 && inks > 100, `${models.length} models, ${inks} ink colours`);
});

test('a see-through boss keeps its edge, behind a depth copy of its body, and the call is safe twice', () => {
  const rig = buildApprovedRig(subjectById('giantGhost'), 1.8);
  const hull = hullOf(rig.root);
  assert.equal(hull.fade.keepWhenFaded, false, 'a rig fades its edge by default');
  assert.equal(keepOutlineWhenFaded(rig.root), true);
  assert.equal(keepOutlineWhenFaded(rig.root), true);
  const masks: OutlineMask[] = [];
  rig.root.traverse((node) => { if (node instanceof OutlineMask) masks.push(node); });
  assert.equal(masks.length, 1, 'one depth copy');
  const mask = masks[0]!;
  assert.equal(hull.fade.keepWhenFaded, true);
  assert.equal(mask.geometry, hull.geometry);
  assert.ok(mask.material instanceof THREE.ShaderMaterial && mask.material.colorWrite === false, 'the copy draws depth only');
  assert.ok(mask.renderOrder < hull.renderOrder, 'the copy draws before the edge');
  assert.equal(keepOutlineWhenFaded(new THREE.Group()), false, 'nothing to keep on a model with no edge');
});
