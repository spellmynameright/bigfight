import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { characterById } from '../data/characters';
import { STAGES } from '../data/stages';
import type { WorldCtx } from '../entities/Entity';
import { Player } from '../entities/Player';
import { subjectById } from '../mockup/styles/catalog';
import { buildColliders } from '../physics/collision';
import { arenaFor } from '../physics/starfall';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { castLight } from './castFinish';
import { FighterXrays, type CoverSubject } from './fighterXray';
import { DEFAULT_FX_SETTINGS, setFxSettingsSource } from './fx/viewSettings';
import { setShownTier, SHOWN_UNIFORMS } from './shownColor';
import {
  OutlineHull, OutlineShell, OutlineXray, SAFE_FADE, SAFE_GROW, XRAY_LIFT, XRAY_ORDER, addOutline, addXray, safeColorOf, setSafeLook,
} from './outline';

const hullOf = (root: THREE.Object3D) => root.children.find((child): child is OutlineHull => child instanceof OutlineHull)!;
const shellOf = (root: THREE.Object3D) => root.children.find((child): child is OutlineShell => child instanceof OutlineShell);
const xrayOf = (root: THREE.Object3D) => root.children.find((child): child is OutlineXray => child instanceof OutlineXray);
const NO_STAGE = { stage: { colliders: { solids: [], oneWays: [] } } } as unknown as WorldCtx;
const bodyMaterials = (root: THREE.Object3D) => {
  const list: THREE.Material[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh && !node.userData.outlineHull && !node.userData.outlineEdge && node.name !== 'approved-ground-shadow') {
      list.push(...(Array.isArray(node.material) ? node.material : [node.material]));
    }
  });
  return list;
};

test('while a fighter cannot be hit it stays solid and wears a bright shell, which goes when it can be hit again', () => {
  const player = new Player(characterById('volt'), null as never);
  const visuals = (player as unknown as { updateVisuals(ctx: WorldCtx, dt: number): void });
  const root = player.rig.root;
  const solid = new Map(bodyMaterials(root).map((material) => [material, [material.opacity, material.transparent] as const]));
  player.invulnTimer = 1.5;
  visuals.updateVisuals(NO_STAGE, 1 / 60);
  for (const [material, [opacity, transparent]] of solid) {
    assert.equal(material.opacity, opacity, `${material.name || material.type} keeps its full strength`);
    assert.equal(material.transparent, transparent, `${material.name || material.type} is not made see-through`);
  }
  const shell = shellOf(root)!;
  assert.ok(shell?.visible, 'the shell is on');
  assert.equal(shell.safe, 1);
  assert.ok(shell.grow > 0.5, `and reaches past the plain ink: ${shell.grow}`);
  assert.equal(shell.geometry, hullOf(root).geometry, 'the same edge, no new geometry');
  player.invulnTimer = 0;
  visuals.updateVisuals(NO_STAGE, 1 / 60);
  assert.equal(shell.visible, false, 'gone when it can be hit again');
  assert.equal(shell.grow, 0);
});

test('the shell pulses, steady under reduced motion, and fades out over its last moments', () => {
  const rig = buildApprovedRig(subjectById('volt'), 1.8);
  const growAt = (seconds: number) => { setSafeLook(rig.root, seconds); return shellOf(rig.root)!.grow; };
  const low = growAt(1.0);
  const high = growAt(1.2);
  assert.ok(high - low > SAFE_GROW * 0.3, `it pulses: ${low.toFixed(2)} to ${high.toFixed(2)}`);
  setSafeLook(rig.root, SAFE_FADE / 2);
  const shell = shellOf(rig.root)!;
  assert.ok(Math.abs(shell.safe - 0.5) < 1e-9, `half gone half way through the fade: ${shell.safe}`);
  // Drawn behind the fighter, in a material of its own, so it never covers the fighter's own lines.
  const material = shell.material as THREE.ShaderMaterial;
  assert.equal(material.side, THREE.BackSide);
  assert.match(material.vertexShader, /mvPosition - vec4\( 0\.0, 0\.0, 0\.600, 0\.0 \)/);
  assert.notEqual(material, hullOf(rig.root).material, 'the ink keeps its own colour');
  setFxSettingsSource(() => ({ ...DEFAULT_FX_SETTINGS, reducedMotion: true }));
  try {
    assert.equal(growAt(1.0), growAt(1.2), 'no pulse with reduced motion');
    assert.equal(growAt(1.0), SAFE_GROW, 'held at its widest');
  } finally {
    setFxSettingsSource(() => DEFAULT_FX_SETTINGS);
  }
  setSafeLook(new THREE.Group(), 1);
  const plain = buildApprovedRig(subjectById('kaze'), 1.8);
  setSafeLook(plain.root, 0);
  assert.equal(shellOf(plain.root), undefined, 'nothing is added to a fighter that was never safe');
});

test('the shell is the fighter\'s own light colour made bright, on block parts or one smooth mesh alike', () => {
  for (const id of ['volt', 'blaze', 'ace', 'kaze']) {
    const color = safeColorOf(buildApprovedRig(subjectById(id), 1.8).root);
    const hsl = color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    assert.ok(hsl.l >= 0.6 && hsl.l <= 0.75, `${id}: lightness ${hsl.l.toFixed(2)}`);
    assert.ok(hsl.s >= 0.8, `${id}: saturation ${hsl.s.toFixed(2)}`);
  }
  // A one-piece mesh with a glowing material: its glow's hue.
  const one = new THREE.Group();
  one.add(new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshStandardMaterial({ color: 0x334455, emissive: 0x00ff66 })));
  const hue = safeColorOf(one).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).h * 360;
  assert.ok(Math.abs(hue - new THREE.Color(0x00ff66).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).h * 360) < 1, `glow hue kept: ${hue}`);
  // No glow: its own colour; a grey has none, so a warm gold.
  const grey = new THREE.Group();
  grey.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial({ color: 0x888888 })));
  const gold = safeColorOf(grey).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  assert.ok(gold.h * 360 > 35 && gold.h * 360 < 60 && gold.s > 0.8, `grey gets gold: ${(gold.h * 360).toFixed(0)}°`);
});

test('the silhouette is one draw, only while covered, drawn after what is in front and before the fighter', () => {
  const rig = buildApprovedRig(subjectById('volt'), 1.8);
  const hull = hullOf(rig.root);
  const xray = addXray(rig.root, 0x3aa0ff)!;
  assert.ok(xray, 'a model with a hull gets one');
  assert.equal(addXray(rig.root, 0xff0000), xray, 'a second call adds nothing');
  assert.equal(xray.visible, false, 'off until the fight says it is covered');
  assert.equal(xray.castShadow, false);
  assert.equal(xray.skeleton, hull.skeleton, 'follows the same bones');
  // One buffer: the inked copy then the fill.
  const count = hull.geometry.getAttribute('position').count;
  assert.equal(xray.geometry.getAttribute('position').count, count * 2);
  const fill = xray.geometry.getAttribute('xrayFill');
  assert.equal(fill.getX(0), 0);
  assert.equal(fill.getX(count * 2 - 1), 1);
  if (hull.geometry.index) assert.equal(xray.geometry.index!.count, hull.geometry.index.count * 2);

  const tier = SHOWN_UNIFORMS.uShownHigh.value;
  const exposure = SHOWN_UNIFORMS.uShownExposure.value;
  try {
    // The high tier, as the fight sees it when it calls setCover: outside the chain's scene draw (marks off).
    setShownTier(true, exposure);
    assert.equal(castLight.castHdr.value, 0);
    xray.setCover(true, false);
    assert.equal(xray.visible, true);
    let material = xray.material as THREE.ShaderMaterial;
    assert.equal(material.depthFunc, THREE.GreaterDepth, 'only where something is nearer');
    assert.equal(material.depthWrite, false, 'never hides anything itself');
    assert.equal(material.blending, THREE.CustomBlending, 'on the high tier it weighs what is under it');
    assert.equal(material.blendSrc, THREE.OneMinusDstAlphaFactor, 'full over a body (its mark near 0)');
    assert.equal(material.blendDst, THREE.DstAlphaFactor, 'and none over the stage (its mark 1)');
    assert.equal(material.blendDstAlpha, THREE.OneFactor, 'the marks under it are kept');
    assert.equal(xray.renderOrder, XRAY_ORDER);
    rig.root.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || node === xray) return;
      const transparent = (node.material as THREE.Material).transparent;
      if (transparent) assert.ok(node.renderOrder < XRAY_ORDER, `${node.name}: see-through parts keep their place`);
      else assert.ok(node.renderOrder > XRAY_ORDER, `${node.name || node.type} draws after the silhouette`);
    });
    const lifted = hull.renderOrder;
    xray.setCover(true, false);
    assert.equal(hull.renderOrder, lifted, `lifted once: ${lifted} (${XRAY_LIFT} over its own)`);
    // Through platforms too, and always on the phone tier, which has no marks: plain drawing.
    xray.setCover(true, true);
    material = xray.material as THREE.ShaderMaterial;
    assert.equal(material.blending, THREE.NormalBlending);
    assert.equal(material.depthFunc, THREE.GreaterDepth);
    setShownTier(false, exposure);
    xray.setCover(true, false);
    assert.equal((xray.material as THREE.ShaderMaterial).blending, THREE.NormalBlending);
    xray.setCover(false, false);
    assert.equal(xray.visible, false, 'not covered, not drawn at all');
  } finally {
    setShownTier(tier > 0.5, exposure);
  }
  assert.equal(addXray(new THREE.Group(), 0xffffff), null, 'nothing on a model with no edge');
});

test('the fill is drawn at the body\'s own size and the ink copy wider, both flat colours', () => {
  const rig = buildApprovedRig(subjectById('volt'), 1.8);
  const xray = addXray(rig.root, 0x3aa0ff)!;
  const material = xray.material as THREE.ShaderMaterial;
  assert.match(material.vertexShader, /inkPx \*= 1\.0 - xrayFill;/, 'the fill copy is not widened');
  assert.match(material.fragmentShader, /vFill > 0\.5 \? outlineXrayColor : outlineXrayInk/);
  assert.match(material.fragmentShader, /shown\(/, 'in the colours each tier shows');
});

test('Starfall ledges show the hidden part of a crossing fighter and leave a standing fighter alone', () => {
  const group = buildApprovedRig(subjectById('kaze'), 1.8).root;
  const pos = { x: 0, y: 0 };
  const fighter = { alive: true, group, body: { pos, halfW: 0.42, height: 1.8 } };
  const xrays = new FighterXrays([{ fighter, color: 0x3aa0ff }], true);
  for (const stage of STAGES.filter(s => arenaFor(s.id))) {
    const colliders = buildColliders(stage);
    for (const ledge of colliders.oneWays) {
      pos.x = (ledge.minX + ledge.maxX) / 2;
      pos.y = ledge.y - 1;
      xrays.update(null, [], colliders);
      assert.equal(xrayOf(group)!.visible, true, stage.name);
      pos.y = ledge.y;
      xrays.update(null, [], colliders);
      assert.equal(xrayOf(group)!.visible, false, stage.name);
    }
  }
  xrays.dispose();
});

test('a human player\'s silhouette switches on behind a boss or big enemy, and never in the open', () => {
  const subject = (id: string, x: number, halfW: number, height: number) => {
    const root = buildApprovedRig(subjectById(id), height).root;
    if (!root.children.some((child) => child instanceof OutlineHull)) addOutline(root);
    const made: CoverSubject & { alive: boolean; body: { pos: { x: number; y: number }; halfW: number; height: number } } =
      { alive: true, group: root, body: { pos: { x, y: 0 }, halfW, height } };
    return made;
  };
  const volt = subject('volt', 0, 0.4, 1.8);
  const xrays = new FighterXrays([{ fighter: volt, color: 0x3aa0ff }]);
  const stage = { solids: [{ minX: -10, maxX: 10, minY: -2, maxY: 0 }], oneWays: [{ minX: 3, maxX: 6, y: 2 }] };
  const golem = subject('lavaGolem', 0.5, 1.2, 4.2);
  xrays.update(golem, [], stage);
  const xray = xrayOf(volt.group)!;
  assert.equal(xray.visible, true, 'behind the golem');
  golem.body.pos.x = 8;
  xrays.update(golem, [], stage);
  assert.equal(xray.visible, false, 'in the open, standing on the floor');
  const slime = subject('magmaSlime', 0.2, 0.5, 1.2);
  xrays.update(null, [slime], stage);
  assert.equal(xray.visible, false, 'a small enemy is never in the way');
  golem.body.pos.x = 0.5;
  xrays.update(golem, [], stage, true);
  assert.equal(xray.visible, false, 'none once the fight is over');
  volt.alive = false;
  xrays.update(golem, [], stage);
  assert.equal(xray.visible, false, 'none for a fighter that is down');
  xrays.dispose();
  assert.equal(xrayOf(volt.group), undefined);
});
