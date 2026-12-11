import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

// Weapon models paint a glow on a 2D canvas; the test runner has no DOM.
const fakeContext = { createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }),
  fillRect() {}, beginPath() {}, arc() {}, fill() {}, fillStyle: '' };
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }),
};
const { SUBJECTS } = await import('../mockup/styles/catalog');
const { buildApprovedRig } = await import('../rigs/ApprovedRig');
const { addOutline } = await import('./outline');
const { DangerRim } = await import('./dangerRim');
const { DANGER } = await import('./warningMarks');
type Shape = import('./warningMarks').WarningShape;

const { Boss, TELEGRAPH_TINT } = await import('../entities/Boss');

const BOSSES = ['lavaGolem', 'skeletonKing', 'giantGhost', 'giantEagle'];
/** The most a wind-up may move any painted part, as a share of the screen's colour range (sRGB). */
const ON_SCREEN_MOST = 0.18;

function bossRig(id: string) {
  const rig = buildApprovedRig(SUBJECTS.find((s) => s.id === id)!, 4.2);
  if (!rig.root.children.some((c) => c.userData.outlineHull)) addOutline(rig.root);
  rig.root.updateMatrixWorld(true);
  return rig;
}

function mark(x: number, y: number, kind: Shape['kind'] = 'zone'): Shape {
  return { kind, x, y, w: 1, h: 1, angle: 0, dir: 0, progress: 0.5 };
}

test('a boss winding up keeps its own colours: the wind-up tint is a light wash, never a flat cut-out', () => {
  for (const id of BOSSES) {
    const rig = bossRig(id);
    const entries: { material: THREE.MeshStandardMaterial; base: THREE.Color }[] = [];
    rig.root.traverse((node) => {
      const material = (node as THREE.Mesh).material;
      for (const m of Array.isArray(material) ? material : material ? [material] : []) {
        if (m instanceof THREE.MeshStandardMaterial && !entries.some((e) => e.material === m)) entries.push({ material: m, base: m.color.clone() });
      }
    });
    assert.ok(entries.length > 0, `${id}: has painted parts`);
    const flash = new THREE.Color().setHex(0xff3048, THREE.SRGBColorSpace);
    rig.flashColor(0xff3048, 0.4, TELEGRAPH_TINT);
    for (const { material, base } of entries) {
      // At its strongest (the first frame), each part is at most TELEGRAPH_TINT of the way to the tint.
      const want = base.clone().lerp(flash, TELEGRAPH_TINT);
      const full = base.clone().lerp(flash, 1);
      const got = material.color;
      const off = Math.hypot(got.r - want.r, got.g - want.g, got.b - want.b);
      assert.ok(off < 1e-4, `${id}: a part is washed ${TELEGRAPH_TINT}, not filled (off by ${off.toFixed(5)})`);
      if (base.getHex() !== full.getHex()) assert.notEqual(got.getHex(), full.getHex(), `${id}: never the flat tint`);
    }
    rig.dispose();
  }
});

/** Every colour a boss's wind-up washes it with, read from the boss files themselves. */
function windUpColours(): number[] {
  const dir = new URL('../entities/bosses/', import.meta.url);
  const found = new Set<number>();
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    for (const m of readFileSync(new URL(file, dir), 'utf8').matchAll(/telegraphFlash\((0x[0-9a-fA-F]{6})/g)) found.add(Number(m[1]));
  }
  return [...found];
}

test('on screen, a wind-up moves no part of any boss more than a slight lift, whatever its colour', () => {
  const colours = windUpColours();
  assert.ok(colours.length >= 6 && colours.includes(0xffffff), `the boss files' wind-up colours (${colours.length})`);
  let worst = 0;
  for (const id of BOSSES) {
    const rig = bossRig(id);
    const parts = new Set<THREE.MeshStandardMaterial>();
    rig.root.traverse((node) => {
      const material = (node as THREE.Mesh).material;
      for (const m of Array.isArray(material) ? material : material ? [material] : []) if (m instanceof THREE.MeshStandardMaterial) parts.add(m);
    });
    const bases = new Map([...parts].map((m) => [m, m.color.clone()]));
    for (const hex of colours) {
      rig.flashColor(hex, 0.4, TELEGRAPH_TINT);
      for (const [m, base] of bases) {
        const a = { r: 0, g: 0, b: 0 };
        const b = { r: 0, g: 0, b: 0 };
        base.getRGB(a, THREE.SRGBColorSpace);
        m.color.getRGB(b, THREE.SRGBColorSpace);
        worst = Math.max(worst, Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
      }
      rig.update(1);
    }
    rig.dispose();
  }
  assert.ok(worst > 0.02, `the wash is still there (${worst.toFixed(3)})`);
  assert.ok(worst <= ON_SCREEN_MOST, `a part moves ${worst.toFixed(3)} of the screen's range (most ${ON_SCREEN_MOST})`);
});

test('every boss wind-up hands its rig the light wash, never the whole colour', () => {
  const calls: unknown[][] = [];
  const self = { bossRig: { flashColor: (...args: unknown[]) => calls.push(args) } };
  (Boss.prototype as unknown as { telegraphFlash(c: number, s: number): void }).telegraphFlash.call(self, 0xff3048, 0.4);
  assert.deepEqual(calls, [[0xff3048, 0.4, TELEGRAPH_TINT]]);
  assert.ok(TELEGRAPH_TINT > 0 && TELEGRAPH_TINT <= 0.1, `a wash, not a fill (${TELEGRAPH_TINT})`);
});

test('the danger rim: on the boss\'s own ink hull, up only while a danger mark is drawn, swelling at the part nearest the mark', () => {
  for (const id of BOSSES) {
    const rig = bossRig(id);
    const hull = rig.root.getObjectByName('outline-hull') as THREE.SkinnedMesh;
    assert.ok(hull, `${id}: has an ink hull`);
    const rim = new DangerRim();
    // Nothing drawn: no rim.
    rim.update(rig.root, [], 0, true, 1 / 60);
    assert.equal(rim.shown, false, `${id}: no rim with no marks`);
    // A safe spot alone is not a danger.
    rim.update(rig.root, [mark(0, 0, 'safe')], 1, true, 1 / 60);
    assert.equal(rim.shown, false, `${id}: no rim for a safe spot`);
    // A danger mark far to the right of the boss.
    rim.update(rig.root, [mark(30, 1)], 1, true, 1 / 60);
    assert.equal(rim.shown, true, `${id}: the rim is up with a danger mark`);
    const mesh = rig.root.getObjectByName('danger-rim') as THREE.SkinnedMesh;
    assert.ok(mesh, `${id}: drawn on the boss`);
    assert.equal(mesh.geometry, hull.geometry, `${id}: the hull's own geometry`);
    assert.equal(mesh.skeleton, hull.skeleton, `${id}: and its own bones`);
    const material = mesh.material as THREE.ShaderMaterial;
    assert.equal(material.side, THREE.BackSide, `${id}: drawn from the back, outside the body`);
    assert.equal((material.uniforms.uColor!.value as THREE.Color).getHex(THREE.SRGBColorSpace), DANGER.fill, `${id}: in the danger colour`);
    // The swell sits on the bone nearest the mark: no bone is nearer.
    const strike = rim.strikeAt.clone();
    const at = new THREE.Vector3();
    for (const bone of mesh.skeleton.bones) {
      bone.getWorldPosition(at);
      assert.ok(Math.hypot(at.x - 30, at.y - 1) >= Math.hypot(strike.x - 30, strike.y - 1) - 1e-6, `${id}: the nearest part strikes`);
    }
    // Marks gone: the rim goes on that frame.
    rim.update(rig.root, [mark(30, 1)], 0, true, 1 / 60);
    assert.equal(rim.shown, false, `${id}: gone with the marks`);
    rim.dispose();
    rig.dispose();
  }
});

test('with reduced motion the danger rim\'s swell holds still', () => {
  const rig = bossRig('lavaGolem');
  const rim = new DangerRim();
  const pulses = new Set<number>();
  for (let i = 0; i < 30; i += 1) {
    rim.update(rig.root, [mark(5, 1)], 1, false, 1 / 60);
    const mesh = rig.root.getObjectByName('danger-rim') as THREE.SkinnedMesh;
    pulses.add((mesh.material as THREE.ShaderMaterial).uniforms.pulse!.value as number);
  }
  assert.deepEqual([...pulses], [0.5]);
  const moving = new Set<number>();
  for (let i = 0; i < 30; i += 1) {
    rim.update(rig.root, [mark(5, 1)], 1, true, 1 / 60);
    const mesh = rig.root.getObjectByName('danger-rim') as THREE.SkinnedMesh;
    moving.add((mesh.material as THREE.ShaderMaterial).uniforms.pulse!.value as number);
  }
  assert.ok(moving.size > 10, 'it pulses otherwise');
  rim.dispose();
  rig.dispose();
});
