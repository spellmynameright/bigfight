import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { BOSSES, ENEMIES, WORLD_ONE_BOSSES } from '../data/enemies';
import { paletteFor, skinsForCharacter } from '../data/skins';
import { WEAPONS } from '../data/weapons';
import { SUBJECTS, subjectById } from '../mockup/styles/catalog';
import type { ConceptSubject } from '../mockup/styles/types';
import { ApprovedRig, buildApprovedRig } from '../rigs/ApprovedRig';
import { buildBossRig } from '../rigs/bossBuilders';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { BLOOM_HIGH_PASS, BLOOM_LUMINANCE, Bloom, GLOW_ADD, GLOW_SOURCE, LATE_LAYER, type ChainRenderer } from './Bloom';
import { addOverlay, OVERLAY_LAYER, removeOverlay } from './overlay';
import {
  CAST_BODY, CAST_GLOW_MASK, CAST_TONES, FAMILY_WASH, GLOW_ON_PAINT, PAINT_CAP, RIM_MIN_PIXELS, RIM_WIDTH, castLight, castTones,
  castUniformsOf, displayOf, familyLit, GLOW_RATIO, hasCastFinish, lampOf, LAMP_CHROMA_KEEP, LAMP_PEAK, LAMP_TINT,
  lampChromaKeep, LAMP_BOSS_CHROMA_KEEP, setLightRole, lightnessChroma, LIGHT_ROLES, LIGHT_SHIELDED, SHIELD_MARK, washSurfaceOf,
} from './castFinish';
import { applyToonPresentation } from './presentation';
import { makeToonMaterial } from './toon';

type CastMaterial = THREE.MeshStandardMaterial | THREE.MeshToonMaterial;

// Some weapons paint a glow on a 2D canvas; the test runner has no DOM.
const fakeContext: object = new Proxy({}, { get: () => () => fakeContext, set: () => true });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }) };

/** The Character Lab cast, including every fighter look. */
function labSubjects(): { name: string; subject: ConceptSubject; height: number }[] {
  const list: { name: string; subject: ConceptSubject; height: number }[] = [];
  for (const character of CHARACTERS) {
    list.push({ name: character.id, subject: subjectById(character.id), height: 1.8 });
    for (const skin of skinsForCharacter(character.id)) {
      list.push({
        name: `${character.id}~${skin.id}`,
        subject: { ...subjectById(character.id), palette: paletteFor(character.id, skin.id) },
        height: 1.8,
      });
    }
  }
  for (const enemy of ENEMIES) list.push({ name: enemy.id, subject: subjectById(enemy.id), height: 1.8 });
  for (const boss of WORLD_ONE_BOSSES) list.push({ name: boss.id, subject: subjectById(boss.id), height: 1.8 * boss.scale });
  for (const subject of SUBJECTS.filter((s) => s.family === 'companion')) list.push({ name: subject.id, subject, height: 1.2 });
  return list;
}

/** The colour of every painted part, in build order, leaving out the ink hull and the ground disc. */
function paint(root: THREE.Object3D): { material: CastMaterial; text: string }[] {
  const parts: { material: CastMaterial; text: string }[] = [];
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || node.userData.outlineHull || node.name === 'approved-ground-shadow') return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshToonMaterial)) continue;
      parts.push({
        material,
        text: `${node.name} ${material.color.getHexString()} e${material.emissive.getHexString()}x${material.emissiveIntensity} o${material.opacity}`,
      });
    }
  });
  return parts;
}

/** The cast and equipment that existed when the pre-finish reference was photographed. */
function referenceMaterials(): { name: string; material: CastMaterial }[] {
  const all: { name: string; material: CastMaterial }[] = [];
  for (const { name, subject, height } of labSubjects()) {
    for (const part of paint(buildApprovedRig(subject, height).root)) all.push({ name, material: part.material });
  }
  for (const weapon of WEAPONS) {
    for (const part of paint(buildWeaponModel(weapon))) all.push({ name: weapon.id, material: part.material });
  }
  for (const [name, hex] of [['gem', 0x56e0ff], ['coin', 0xffd23e]] as const) {
    const material = makeToonMaterial(hex);
    applyToonPresentation(material, 'pickup');
    all.push({ name, material });
  }
  return all;
}

/** The three independent Starfall rigs get the same shader, lighting and colour checks. */
function castMaterials() {
  const all = referenceMaterials();
  for (const def of BOSSES) {
    if (WORLD_ONE_BOSSES.includes(def)) continue;
    const rig = buildBossRig(def.id, def);
    for (const part of paint(rig.root)) all.push({ name: def.id, material: part.material });
  }
  return all;
}

function compile(material: CastMaterial): { fragmentShader: string; uniforms: Record<string, THREE.IUniform> } {
  const lib = (material instanceof THREE.MeshToonMaterial ? THREE.ShaderLib.toon : THREE.ShaderLib.physical)!;
  const shader = { fragmentShader: lib.fragmentShader, vertexShader: lib.vertexShader, uniforms: {} as Record<string, THREE.IUniform> };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
}

test('every Lab character and fighter look keeps its builder colours under the finish', () => {
  const subjects = labSubjects();
  const looks = subjects.filter((entry) => CHARACTERS.some((character) => entry.name.split('~')[0] === character.id));
  assert.equal(looks.length, CHARACTERS.length * 5, 'every fighter in all five looks');
  for (const { name, subject, height } of subjects) {
    const builder = paint(new ApprovedRig(subject, height).root);
    const dressed = paint(buildApprovedRig(subject, height).root);
    assert.deepEqual(dressed.map((part) => part.text), builder.map((part) => part.text), `${name}: colours as the builder made them`);
    for (const part of dressed) {
      if (part.material instanceof THREE.MeshStandardMaterial) assert.ok(hasCastFinish(part.material), `${name}: ${part.text} has the finish`);
    }
  }
});

/** The lit band the family knows, per part, as the game drew it before the finish (see the file's `about`). */
const REFERENCE = (JSON.parse(readFileSync(new URL('./castFinish.reference.json', import.meta.url), 'utf8')) as {
  parts: { part: string; face: boolean; seen: string; lit: [number, number, number] }[];
}).parts;

/** A cast material as the reference names it: colour, and metalness and roughness for a PBR part. */
function partKey(material: CastMaterial): string {
  const hex = `#${material.color.getHexString()}`;
  return material instanceof THREE.MeshStandardMaterial ? `${hex} m${material.metalness.toFixed(2)} r${material.roughness.toFixed(2)}` : hex;
}

const linear8 = (v: number): number => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const encode8 = (v: number): number => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const hueGap = (a: number, b: number): number => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
/** OKLab lightness, chroma and hue of a screen colour, read back at 8 bits as the probe reads it. */
const onScreen = (linear: readonly number[]): { lightness: number; chroma: number; hue: number } =>
  lightnessChroma(linear.map((v) => linear8(encode8(Math.min(1, Math.max(0, v))))));

/** Emission over colour, as the shader reads it to tell a light from paint. */
function glowRatio(material: CastMaterial): number {
  const e = material.emissive.clone().multiplyScalar(material.emissiveIntensity);
  return Math.max(e.r, e.g, e.b) / Math.max(material.color.r, material.color.g, material.color.b, 0.05);
}

test('the lit band is the colour the family knows: every part within the bounds of the game before the finish', () => {
  const byPart = new Map(REFERENCE.map((row) => [row.part, row]));
  const seen = new Set<string>();
  const faults: string[] = [];
  // The pick-ups' gem and coin are not part of anyone's look; every rig and weapon is.
  for (const { name, material } of referenceMaterials().filter((entry) => entry.name !== 'gem' && entry.name !== 'coin')) {
    const key = partKey(material);
    const reference = byPart.get(key);
    // A part bright enough in its own light to glow draws as a lamp, not paint: it has no lit band to keep.
    if (!reference && glowRatio(material) >= GLOW_RATIO[0]) continue;
    assert.ok(reference, `${name}: ${key} has a reference`);
    if (seen.has(key)) continue;
    seen.add(key);
    const want = lightnessChroma(reference.lit.map(linear8));
    const got = onScreen(displayOf(familyLit([material.color.r, material.color.g, material.color.b], washSurfaceOf(material))));
    const dL = got.lightness - want.lightness;
    const label = `${reference.seen} ${key}${reference.face ? ' (face)' : ''}: L ${want.lightness.toFixed(3)} -> ${got.lightness.toFixed(3)}, C ${want.chroma.toFixed(3)} -> ${got.chroma.toFixed(3)}`;
    if (reference.face ? Math.abs(dL) > 0.03 : dL < -0.05 || dL > 0.02) faults.push(`${label}: lightness`);
    if (want.chroma < 0.03) {
      if (got.chroma >= 0.03) faults.push(`${label}: a white took colour`);
    } else {
      // At least the reference (half a percent for the 8-bit reading), at most 1.3 times it, on the same hue.
      if (got.chroma < want.chroma * 0.995 || got.chroma > want.chroma * 1.3) faults.push(`${label}: chroma x${(got.chroma / want.chroma).toFixed(3)}`);
      if (hueGap(got.hue, want.hue) > (reference.face ? 4 : 6)) faults.push(`${label}: hue turned ${hueGap(got.hue, want.hue).toFixed(1)} deg`);
    }
  }
  assert.deepEqual(faults, []);
  assert.ok(seen.size >= 125, `only ${seen.size} parts checked`);
});

test('the lit band is one exact function of the builder colour in the shader, the same for every fighter', () => {
  // The wash's numbers are written into the one shared shader, never per fighter.
  for (const value of [...FAMILY_WASH.diffuse, ...FAMILY_WASH.reflect, FAMILY_WASH.smooth, FAMILY_WASH.chromaLift - 1, FAMILY_WASH.metalLift]) {
    assert.ok(CAST_BODY.includes(String(Number(value.toFixed(6)))) || CAST_BODY.includes(value.toFixed(1)), `${value} in the shader`);
  }
  assert.match(CAST_BODY, /vec3 castLit = mix\( castC, mix\( castFamily, castLifted, [^;]+ \), castWash \);/);
  // Every later term lifts with max() inside its own band (sheen, highlight, rim), or adds a light that is not
  // the key (spots, emission); none scales or tints the lit colour.
  const after = CAST_BODY.slice(CAST_BODY.indexOf('castLitBand );'));
  for (const line of after.split('\n').filter((row) => /castTone3 =/.test(row))) {
    assert.match(line, /castTone3 = mix\( castTone3, max\( castTone3, \w+ \), [^;]+\);/, line.trim());
  }
  // castWash 0 is the builder's number itself (the Lab's bolder colours), with the same shading.
  for (const { name, material } of castMaterials().slice(0, 60)) {
    assert.deepEqual(castTones(material.color, washSurfaceOf(material), 0).lit, [material.color.r, material.color.g, material.color.b], `${name}: bolder lit band`);
  }
  assert.equal(castLight.castWash.value, 1, 'the game draws the family colours');
});

test('the darker bands are deeper, more saturated tones of the lit colour: never grey, never near black', () => {
  const seen = new Set<string>();
  const faults: string[] = [];
  let warmCount = 0, whiteCount = 0;
  for (const { name, material } of castMaterials()) {
    const surface = washSurfaceOf(material);
    const key = `${partKey(material)} ${surface.metalness}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const tones = castTones(material.color, surface);
    // Judged as the screen shows them, at 8 bits, as the probe reads them.
    const lit = onScreen(displayOf(tones.lit));
    const mid = onScreen(displayOf(tones.mid));
    const dark = onScreen(displayOf(tones.shadow));
    const label = `${name} ${key}: lit ${lit.lightness.toFixed(3)} ${lit.chroma.toFixed(3)} ${lit.hue.toFixed(0)}, mid ${mid.lightness.toFixed(3)}, shadow ${dark.lightness.toFixed(3)} ${dark.chroma.toFixed(3)} ${dark.hue.toFixed(0)}`;
    if (!(dark.lightness <= mid.lightness + 0.005 && mid.lightness <= lit.lightness + 0.005)) faults.push(`${label}: bands out of order`);
    if (dark.chroma < 0.03 * Math.min(1, lit.lightness / 0.3)) faults.push(`${label}: grey`);
    if (dark.lightness < Math.min(lit.lightness * 0.75, 0.3) - 0.01) faults.push(`${label}: near black`);
    const white = lit.chroma < 0.03 && lit.lightness > 0.7;
    // Warm as the shader fades it in: fully warm between the inner pair, partly in the fades on either side.
    const [warmIn, warmFull, warmEnd, warmOut] = CAST_TONES.warm;
    const warm = lit.chroma >= 0.05 && lit.hue >= warmFull && lit.hue <= warmEnd;
    const partWarm = lit.chroma >= 0.025 && lit.hue > warmIn && lit.hue < warmOut && !warm;
    // No other coloured part turns further than 10 degrees (and a degree for the 8-bit reading): a pale cyan or mint
    // stays itself in shadow.
    if (!white && !warm && !partWarm && lit.chroma >= 0.03 && hueGap(lit.hue, dark.hue) > 11) {
      faults.push(`${label}: turned ${hueGap(lit.hue, dark.hue).toFixed(1)} deg`);
    }

    if (warm) {
      warmCount += 1;
      // A deeper warm tone: turned toward orange by 12 degrees at most (one more for the 8-bit reading), never to
      // red, never brown, and as vivid for its depth as the lit colour.
      const turn = lit.hue - dark.hue;
      if (turn > 13 || turn < -3) faults.push(`${label}: warm turned ${turn.toFixed(1)} deg`);
      if (dark.hue < 40) faults.push(`${label}: warm went red`);
      if (lit.lightness >= 0.6 && dark.lightness < 0.45) faults.push(`${label}: warm went brown`);
      if (dark.chroma / dark.lightness < (lit.chroma / lit.lightness) * 0.98) faults.push(`${label}: warm lost saturation`);
    } else if (white) {
      whiteCount += 1;
      // A pale cool lavender or blue, never pink.
      const hue = (dark.hue + 360) % 360;
      if (dark.lightness < 0.72) faults.push(`${label}: white shaded too dark`);
      if (hue < 230 || hue > 300) faults.push(`${label}: white shaded to hue ${hue.toFixed(0)}, not cool`);
    } else if (partWarm) {
      // Between warm and not: it turns no further than a warm colour does, either way.
      if (hueGap(lit.hue, dark.hue) > 13) faults.push(`${label}: turned ${hueGap(lit.hue, dark.hue).toFixed(1)} deg`);
    } else if (lit.chroma > 0.02) {
      // Everything else turns a little toward blue-violet (one degree for the 8-bit reading).
      const [a, b] = CAST_TONES.coolDirection;
      const cool = (Math.atan2(b, a) * 180) / Math.PI;
      if (hueGap(dark.hue, cool) > hueGap(lit.hue, cool) + 1) faults.push(`${label}: not cooler`);
    }
  }
  assert.deepEqual(faults, []);
  assert.ok(seen.size > 120 && warmCount > 15 && whiteCount > 10, `checked ${seen.size}, warm ${warmCount}, white ${whiteCount}`);
});

test('every cast material compiles to the one shared program, with bands, highlight, rim and the paint cap', () => {
  const programs = new Map<string, string>();
  for (const { name, material } of castMaterials()) {
    assert.ok(hasCastFinish(material), `${name}: has the finish`);
    const before = material.customProgramCacheKey();
    const shader = compile(material);
    assert.equal(material.customProgramCacheKey(), before, 'compiling does not move the cache key');
    assert.match(before, /:cast-finish-v\d+$/);
    for (const needle of [
      'castTone3 = mix( castTone3, max( castTone3, castHigh ), castSpec );',
      'castTone3 = mix( castTone3, max( castTone3, castRimTone ), castRimBand );',
      `castPaint *= ${PAINT_CAP.toFixed(1)} / max( ${PAINT_CAP.toFixed(1)}, luminance( castPaint ) );`,
      'outgoingLight = mix( castPaint, castLamp, castGlow );',
    ]) {
      assert.ok(shader.fragmentShader.includes(needle), `${name}: ${needle}`);
    }
    const own = castUniformsOf(material)!;
    assert.ok(own.castRim.value > 0, `${name}: rim strength`);
    assert.ok(own.castShine.value > 0, `${name}: highlight strength`);
    for (const uniform of Object.keys(castLight)) assert.equal(shader.uniforms[uniform], castLight[uniform as keyof typeof castLight], uniform);
    const kind = material.type;
    const source = shader.fragmentShader;
    if (!programs.has(kind)) programs.set(kind, source);
    // Per-part values are uniforms, never defines, so no fighter or look adds a program.
    assert.equal(source, programs.get(kind), `${name}: same program as every other ${kind}`);
  }
  assert.ok(programs.size <= 2, 'one program for PBR parts and one for toon parts');
});

test('glow lights, it does not erase: lights mark themselves, take none of the glow, and paint takes a little', () => {
  assert.ok(PAINT_CAP <= BLOOM_LUMINANCE, 'paint never reaches the bloom threshold');
  // On the high tier an opaque cast surface writes the share of glow it takes: a light none, paint GLOW_ON_PAINT.
  // A light marks itself by how strong its role makes it: a boss's fully, an enemy's faintly (LIGHT_ROLES).
  assert.ok(CAST_GLOW_MASK.includes(`if ( castHdr > 0.5 ) gl_FragColor.a = ${GLOW_ON_PAINT} * ( 1.0 - castGlowMask * castLampGain )`));
  // Lights keep out of the bloom's white bright pass: only what is marked paint or world passes it.
  assert.ok(BLOOM_HIGH_PASS.includes(`* step( ${(GLOW_ON_PAINT * 0.9).toFixed(4)}, texel.a )`));
  assert.ok(GLOW_ON_PAINT > 0 && GLOW_ON_PAINT <= 0.1, 'the cast\'s own paint takes only a trace of a glow');
  // The source is only what marks itself as a light (an alpha under GLOW_ON_PAINT).
  assert.ok(GLOW_SOURCE.includes(`clamp( 1.0 - texel.a / ${GLOW_ON_PAINT.toFixed(4)}, 0.0, 1.0 )`));
  // The wide halo is for the world round a light: where the mark says cast it is left out, so it never lies on a face.
  assert.ok(GLOW_SOURCE.includes('* glowGain, texel.a );'), 'the source carries the mark on');
  // Players' paint carries SHIELD_MARK more, which keeps the halo off and takes the tight glow back to GLOW_ON_PAINT.
  assert.ok(CAST_GLOW_MASK.includes(`+ ${SHIELD_MARK} * castShield * ( 1.0 - castGlowMask );`));
  assert.ok(GLOW_ADD.includes(`float shield = smoothstep( ${(GLOW_ON_PAINT + SHIELD_MARK * 0.4).toFixed(4)}, ${(GLOW_ON_PAINT + SHIELD_MARK * 0.8).toFixed(4)}, tight.a )`));
  assert.ok(GLOW_ADD.includes(`mix( 1.0, ${(GLOW_ON_PAINT / (GLOW_ON_PAINT + SHIELD_MARK)).toFixed(4)}, shield )`));
  assert.ok(GLOW_ADD.includes('texture2D( tHalo, vUv ).rgb * haloGain * ( 1.0 - shield )'));
  assert.ok(GLOW_ON_PAINT + SHIELD_MARK < 0.2 && GLOW_ON_PAINT + SHIELD_MARK * 0.4 > GLOW_ON_PAINT * 1.1, 'the shield sits clear of paint and of the world');

  const calls: string[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  let loseContext = false;
  const hdrSeen: number[] = [];
  const renderer = {
    toneMappingExposure: 1.08,
    autoClear: true,
    getDrawingBufferSize: (out: THREE.Vector2) => out.set(1920, 1080),
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => { target = next; },
    render(object: THREE.Object3D) {
      if (object instanceof THREE.Scene) {
        hdrSeen.push(castLight.castHdr.value);
        if (loseContext) throw new Error('lost context');
      }
      const material = (object as THREE.Mesh).material as THREE.Material | undefined;
      const name = object instanceof THREE.Scene ? 'scene' : material?.name || 'final';
      calls.push(`${name}->${target === bloom.sceneTarget ? 'hdr' : target ? 'half' : 'canvas'}${name === 'CastGlowAdd' ? (renderer.autoClear ? ' cleared' : ' kept') : ''}`);
    },
  } as unknown as ChainRenderer;
  const bloom = new Bloom(renderer, new THREE.Scene(), new THREE.PerspectiveCamera());
  bloom.bloomPass.render = () => { calls.push('bloom'); };
  bloom.render();
  assert.deepEqual(calls, [
    'scene->hdr', 'CastGlowSource->half', 'bloom', 'CastGlowBlur->half', 'CastGlowBlur->half',
    'CastGlowCopy->half', 'CastGlowBlur->half', 'CastGlowBlur->half', 'CastGlowAdd->hdr kept', 'FinalGrade->canvas',
  ]);
  assert.deepEqual(hdrSeen, [1], 'the scene draws with the marks on');
  assert.equal(castLight.castHdr.value, 0, 'and the phone tier, which draws without the chain, never sees them');
  assert.equal(renderer.autoClear, true, 'put back after the glow is added');
  // Added in proportion to the mark already in the scene, leaving the mark as it is; the bloom's blend too.
  const add = (bloom as unknown as { glowAdd: THREE.ShaderMaterial }).glowAdd;
  assert.deepEqual([add.blending, add.blendSrc, add.blendDst, add.blendSrcAlpha, add.blendDstAlpha],
    [THREE.CustomBlending, THREE.DstAlphaFactor, THREE.OneFactor, THREE.ZeroFactor, THREE.OneFactor]);
  const blend = bloom.bloomPass.blendMaterial;
  assert.deepEqual([blend.blendSrcAlpha, blend.blendDstAlpha], [THREE.ZeroFactor, THREE.OneFactor], 'bloom keeps the marks');
  loseContext = true;
  assert.throws(() => bloom.render());
  assert.equal(castLight.castHdr.value, 0, 'put back even when a pass throws');
  bloom.dispose();
});

test('the fight presentation\'s see-through marks draw after the glow, so no light\'s glow lights them', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const mark = (name: string, material: THREE.Material, parent: THREE.Object3D = scene): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  };
  const see = (uniforms: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial => new THREE.ShaderMaterial({ uniforms, transparent: true });
  // A burst painting a shown colour, a warning's fill and ink, a fighter's ring: after the glow.
  const burst = mark('burst', see({ uShownHigh: { value: 1 } }));
  burst.renderOrder = 30;
  const warnings = new THREE.Group();
  scene.add(warnings);
  addOverlay(warnings, 10);
  const fill = mark('fill', see(), warnings);
  fill.renderOrder = 20;
  const ink = mark('ink', see(), warnings);
  ink.layers.set(OVERLAY_LAYER);
  const rings = new THREE.Group();
  rings.name = 'fighter-rings';
  scene.add(rings);
  const ring = mark('ring', see(), rings);
  // The stage's own see-through art, a lit glass part and a hidden mark: in the scene as before.
  const water = mark('water', see());
  const glass = mark('glass', new THREE.MeshStandardMaterial({ transparent: true }));
  const hidden = mark('hidden', see({ uShownHigh: { value: 1 } }));
  hidden.visible = false;
  // A root drawn in another scene is left alone.
  const elsewhere = new THREE.Group();
  addOverlay(elsewhere, 5);
  mark('menu', see(), elsewhere);

  const calls: string[] = [];
  const inScene: Record<string, number> = {};
  const renderer = {
    toneMappingExposure: 1.08,
    autoClear: true,
    getDrawingBufferSize: (out: THREE.Vector2) => out.set(1920, 1080),
    setRenderTarget: () => {},
    render(object: THREE.Object3D, viewer: THREE.Camera) {
      if (object === scene) {
        for (const node of [burst, fill, ink, ring, water, glass, hidden]) inScene[node.name] = node.layers.test(viewer.layers) ? 1 : 0;
        calls.push('scene');
      } else if (object instanceof THREE.Mesh && object.parent) {
        assert.equal(viewer.layers.mask, 1 << LATE_LAYER, 'drawn on the late layer only');
        assert.equal(renderer.autoClear, false, 'over the scene as it is');
        calls.push(`late ${object.name}`);
      } else calls.push(((object as THREE.Mesh).material as THREE.Material | undefined)?.name || 'final');
    },
  } as unknown as ChainRenderer;
  const bloom = new Bloom(renderer, scene, camera);
  bloom.bloomPass.render = () => { calls.push('bloom'); };
  const before = camera.layers.mask;
  bloom.render();
  // (A hidden mark is not drawn at all, so it is left as it is.)
  assert.deepEqual(inScene, { burst: 0, fill: 0, ink: 0, ring: 0, water: 1, glass: 1, hidden: 1 });
  assert.deepEqual(calls.slice(calls.indexOf('CastGlowAdd')), ['CastGlowAdd', 'late ring', 'late fill', 'late burst', 'FinalGrade'], 'in their order, after the add');
  for (const node of [burst, fill, ring, water, glass, hidden]) assert.equal(node.layers.mask, 1, `${node.name} keeps its layers after the frame`);
  assert.equal(ink.layers.mask, 1 << OVERLAY_LAYER, 'the ink stays in the overlay pass');
  assert.equal(camera.layers.mask, before);
  assert.equal(renderer.autoClear, true);
  removeOverlay(warnings);
  removeOverlay(elsewhere);
  bloom.dispose();
});

test('the rim reaches a set thickness in from the silhouette, never under RIM_MIN_PIXELS, so a small fighter keeps its shadow', () => {
  assert.ok(RIM_MIN_PIXELS >= 1.5, 'at least 1.5 px where the surface turns');
  // A fighter is 1.8 units tall: at hero size (about 500 px) the rim is several pixels, at fight size (about 100) a
  // couple, never the whole side.
  assert.ok(RIM_WIDTH / (1.8 / 500) >= 8 && RIM_WIDTH / (1.8 / 100) <= 3, 'scales with the fighter');
  assert.ok(CAST_BODY.includes('float castToEdge = castFacing / max( fwidth( castFacing ), 1e-4 );'));
  assert.match(CAST_BODY, /\* max\( 1\.0 - smoothstep\( castRimPixels - 0\.5, castRimPixels \+ 0\.5, castToEdge \), castStep\( castEdgeOn, castFresnel \) \)/);
  // A small fighter's flat faces take the rim from RIM_EDGE, a large one's only once nearly edge on.
  assert.match(CAST_BODY, /float castEdgeOn = mix\( [\d.]+, [\d.]+, smoothstep\( 1\.0, 3\.0, castRimWorld \) \);/);
});

test('a light is a lighter tint of its own colour: hue kept, chroma kept, up to LAMP_PEAK times the paint cap', () => {
  const luminance = (rgb: readonly number[]): number => 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
  const turn = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);
  let lights = 0;
  for (const { name, material } of castMaterials()) {
    const own = [material.color.r, material.color.g, material.color.b];
    const emissive = [material.emissive.r, material.emissive.g, material.emissive.b].map((c) => c * material.emissiveIntensity);
    const ratio = Math.max(...emissive) / Math.max(Math.max(...own), 0.05);
    if (ratio < GLOW_RATIO[1]) continue;
    lights += 1;
    const sum = own.map((c, i) => c + emissive[i]!);
    const top = Math.max(1, ...sum);
    const before = lightnessChroma(displayOf(sum.map((c) => c / top)));
    for (const gain of Object.values(LIGHT_ROLES)) {
      const lamp = lampOf(own, emissive, gain);
      const after = lightnessChroma(displayOf(lamp));
      const label = `${name} ${material.color.getHexString()} e${material.emissive.getHexString()} at ${gain}`;
      assert.ok(luminance(lamp) <= LAMP_PEAK * PAINT_CAP + 1e-6, `${label}: no brighter than LAMP_PEAK`);
      assert.ok(after.lightness >= before.lightness - 1e-6, `${label}: never darker than its own colour`);
      if (before.chroma < 0.03) continue; // a white or grey light has no hue to keep
      assert.ok(turn(after.hue, before.hue) <= 3, `${label}: hue turns ${turn(after.hue, before.hue).toFixed(2)} degrees`);
      assert.ok(after.chroma >= before.chroma * lampChromaKeep(gain) * 0.97, `${label}: chroma ${after.chroma.toFixed(3)} of ${before.chroma.toFixed(3)}`);
    }
  }
  assert.ok(lights >= 20, `the cast's lights were found (${lights})`);
  // The shader makes the same lamp: tint by role, chroma kept, peak capped.
  const material = makeToonMaterial(0xff6020);
  applyToonPresentation(material, 'pickup');
  const shader = compile(material).fragmentShader;
  assert.ok(shader.includes(CAST_BODY), 'the lamp below is the one the cast draws');
  assert.ok(CAST_BODY.includes(`float castLampTop = mix( castLampLab.x, 1.0, ${LAMP_TINT} * castLampGain );`));
  assert.ok(CAST_BODY.includes(`vec2 castLampAb = castLampLab.yz * mix( ${LAMP_CHROMA_KEEP}, ${LAMP_BOSS_CHROMA_KEEP}, smoothstep( ${LIGHT_ROLES.fighter}, ${LIGHT_ROLES.boss.toFixed(1)}, castLampGain ) );`));
  // Fighters and everything quieter keep LAMP_CHROMA_KEEP; only a boss's light gives a little more for lightness.
  for (const role of ['enemy', 'weapon', 'companion', 'fighter'] as const) assert.equal(lampChromaKeep(LIGHT_ROLES[role]), LAMP_CHROMA_KEEP);
  assert.equal(lampChromaKeep(LIGHT_ROLES.boss), LAMP_BOSS_CHROMA_KEEP);
  assert.ok(LAMP_BOSS_CHROMA_KEEP >= 0.75, 'a boss light stays a saturated colour');
  assert.ok(CAST_BODY.includes('if ( castLampFits( vec3( castTry, castLampAb ) ) ) castLampL = castTry; else castLampOver = castTry;'));
  assert.ok(CAST_BODY.includes(`castLamp *= min( 1.0, ${(LAMP_PEAK * PAINT_CAP).toString().includes('.') ? LAMP_PEAK * PAINT_CAP : `${LAMP_PEAK * PAINT_CAP}.0`} / max( luminance( castLamp ), 1e-4 ) );`));
  assert.ok(shader.includes(`&& luminance( scene ) <= ${LAMP_PEAK * PAINT_CAP};`), 'the tint stops under the peak');
});

test('a light is as strong as its owner: the boss strongest, then fighters, then weapons, and a small enemy quiet', () => {
  assert.ok(LIGHT_ROLES.boss > LIGHT_ROLES.fighter && LIGHT_ROLES.fighter > LIGHT_ROLES.weapon && LIGHT_ROLES.weapon > LIGHT_ROLES.enemy);
  const gains = (root: THREE.Object3D): Set<number> => new Set(paint(root).map(({ material }) => castUniformsOf(material)!.castLampGain.value));
  const shields = (root: THREE.Object3D): Set<number> => new Set(paint(root).map(({ material }) => castUniformsOf(material)!.castShield.value));
  // Only the players' side keeps other lights' halos off its paint.
  assert.deepEqual(Object.entries(LIGHT_SHIELDED).filter(([, on]) => on).map(([role]) => role).sort(), ['companion', 'fighter']);
  // A role sets both on every finished part (each rig is given its family's role as it is built).
  const golem = buildApprovedRig(subjectById('lavaGolem'), 3).root;
  for (const role of Object.keys(LIGHT_ROLES) as (keyof typeof LIGHT_ROLES)[]) {
    setLightRole(golem, role);
    assert.deepEqual([...gains(golem)], [LIGHT_ROLES[role]], role);
    assert.deepEqual([...shields(golem)], [LIGHT_SHIELDED[role] ? 1 : 0], role);
  }
  assert.deepEqual([...gains(buildWeaponModel(WEAPONS.find((weapon) => weapon.id === 'magmaCannon')!))], [LIGHT_ROLES.weapon]);
  // A stronger role draws the same light lighter, and never paler: every cast light, every role in turn.
  const roles = (['enemy', 'weapon', 'fighter', 'boss'] as const).map((role) => LIGHT_ROLES[role]);
  const lightnessAt = (own: number[], glow: number[], gain: number): number => lightnessChroma(displayOf(lampOf(own, glow, gain))).lightness;
  const ember = lightnessAt([0.3, 0.06, 0.01], [0.3, 0.08, 0.01], 0);
  const order = roles.map((gain) => lightnessAt([0.3, 0.06, 0.01], [0.3, 0.08, 0.01], gain));
  assert.ok(order[0]! > ember + 0.01, `even a quiet light is a tint lighter than its own colour (${ember.toFixed(3)} to ${order[0]!.toFixed(3)})`);
  for (let i = 1; i < order.length; i += 1) assert.ok(order[i]! > order[i - 1]! + 0.002, `a dim ember is lighter for a stronger role: ${order.join(', ')}`);
  for (const { name, material } of castMaterials()) {
    const own = [material.color.r, material.color.g, material.color.b];
    const emissive = [material.emissive.r, material.emissive.g, material.emissive.b].map((c) => c * material.emissiveIntensity);
    if (Math.max(...emissive) / Math.max(Math.max(...own), 0.05) < GLOW_RATIO[1]) continue;
    const each = roles.map((gain) => lightnessAt(own, emissive, gain));
    // Where the screen stops a tint, every stronger role reaches the same edge (within the halving's last step).
    for (let i = 1; i < each.length; i += 1) assert.ok(each[i]! >= each[i - 1]! - 0.005, `${name} ${material.color.getHexString()}: ${each.join(', ')}`);
  }
});
