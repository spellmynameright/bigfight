import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BLOOM_LUMINANCE, Bloom, type ChainRenderer } from './Bloom';
import { FINAL_FRAGMENT, THEME_GRADES, gradeFor, NEUTRAL_GRADE, vignetteAspect } from './grade';
import { tierFeatures } from './Renderer';
import { hasCastFinish } from './castFinish';
import { excludeFromLuminanceBloom } from './presentation';
import { BLOB_DARKEST, BLOB_GAIN, BLOB_SPREAD, blobShown, blobTightness, fitShadowCamera, receiverBounds, softenBlob } from './shadows';
import { applyToonRamp, toonRamp } from './toon';
import { drawWithEverythingShown, warmUp, type WarmupRenderer } from './warmup';
import type { StageTheme } from '../data/types';

const THEMES: readonly StageTheme[] = ['rooftop', 'cavern', 'graveyard', 'ghostship', 'peak', 'finale', 'volcano', 'ice'];

test('toon ramp is a hard-edged lookup table of three or four bands, dark to lit', () => {
  const ramp = toonRamp();
  assert.equal(ramp.minFilter, THREE.NearestFilter);
  assert.equal(ramp.magFilter, THREE.NearestFilter);
  assert.equal(ramp.generateMipmaps, false);
  assert.equal(ramp.colorSpace, THREE.NoColorSpace);
  const data = ramp.image.data as Uint8Array;
  const values: number[] = [];
  for (let i = 0; i < data.length; i += 4) values.push(data[i]!);
  const bands = [...new Set(values)];
  assert.ok(bands.length >= 3 && bands.length <= 4, `bands: ${bands.join(',')}`);
  for (let i = 1; i < values.length; i += 1) assert.ok(values[i]! >= values[i - 1]!, 'ramp must not get darker toward the light');
  assert.ok(values[0]! > 0, 'the shadow band is never black');
  assert.equal(values[values.length - 1], 255);
});

test('cast PBR surfaces take the cast finish once, keep their colour, and drop the separate bloom hold', () => {
  const material = new THREE.MeshStandardMaterial({ color: 0x3388ff });
  excludeFromLuminanceBloom(material);
  const held = material.customProgramCacheKey();
  applyToonRamp(material);
  applyToonRamp(material);
  assert.ok(hasCastFinish(material));
  const compiled = { fragmentShader: THREE.ShaderLib.physical.fragmentShader, vertexShader: '', uniforms: {} as Record<string, THREE.IUniform> };
  material.onBeforeCompile(compiled as never, null as never);
  assert.equal(compiled.fragmentShader.split('vec3 castC = diffuseColor.rgb;').length, 2, 'patched once');
  assert.ok(!compiled.fragmentShader.includes('outgoingLight = min(outgoingLight, vec3(1.0));'), 'the finish caps paint itself');
  assert.notEqual(material.customProgramCacheKey(), held);
  assert.equal(material.color.getHex(), 0x3388ff, 'family colour untouched');
});

function chainRecorder() {
  const calls: string[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer: ChainRenderer = {
    toneMappingExposure: 1.08,
    autoClear: true,
    getDrawingBufferSize: (out: THREE.Vector2) => out.set(1920, 1080),
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => { target = next; },
    render: (object: THREE.Object3D) => {
      calls.push(`${object instanceof THREE.Scene ? 'scene' : 'final'}->${target ? 'hdr' : 'canvas'}`);
    },
  } as ChainRenderer;
  return { calls, renderer };
}

test('high tier: scene to HDR, bloom on scene-linear light above 1.0, then one tone-mapping pass', () => {
  const { calls, renderer } = chainRecorder();
  const scene = new THREE.Scene();
  const bloom = new Bloom(renderer, scene, new THREE.PerspectiveCamera());
  bloom.bloomPass.render = (_r, _w, read: THREE.WebGLRenderTarget) => {
    calls.push(read === bloom.sceneTarget ? 'bloom(hdr)' : 'bloom(other)');
  };
  bloom.render();
  // Between the scene and the final pass: the glow's source, its two blurs, the wide halo's copy and two blurs, and
  // the add (see castFinish.test.ts).
  assert.deepEqual(calls, ['scene->hdr', 'final->hdr', 'bloom(hdr)', 'final->hdr', 'final->hdr', 'final->hdr', 'final->hdr', 'final->hdr', 'final->hdr', 'final->canvas']);
  assert.equal(BLOOM_LUMINANCE, 1);
  assert.equal(bloom.bloomPass.threshold, 1);
  assert.equal(bloom.sceneTarget.texture.type, THREE.HalfFloatType);
  assert.equal(bloom.finalMaterial.uniforms.tDiffuse!.value, bloom.sceneTarget.texture);
  assert.equal(bloom.finalMaterial.uniforms.toneMappingExposure!.value, 1.08);
  // In the final pass: read the bloomed image, vignette in linear light, tone map once, encode, then grade.
  const order = ['texture2D( tDiffuse', 'gradeVignette * smoothstep', 'ACESFilmicToneMapping( color )', 'sRGBTransferOETF', 'gradeSaturation )', 'gradeContrast + 0.5'];
  const at = order.map((needle) => FINAL_FRAGMENT.indexOf(needle));
  assert.ok(at.every((index) => index > 0), `missing step: ${order[at.indexOf(-1)]}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'final pass steps out of order');
  assert.equal(FINAL_FRAGMENT.split('ToneMapping(').length, 2, 'tone mapped exactly once');
  bloom.dispose();
});

test('every stage theme has a gentle grade and the vignette reaches 1.0 at the corner', () => {
  for (const theme of THEMES) {
    const grade = gradeFor(theme);
    assert.equal(grade, THEME_GRADES[theme]);
    for (const channel of grade.tint) assert.ok(Math.abs(channel - 1) <= 0.05, `${theme} tint`);
    assert.ok(grade.saturation >= 0.9 && grade.saturation <= 1.1, `${theme} saturation`);
    assert.ok(grade.contrast >= 1 && grade.contrast <= 1.08, `${theme} contrast`);
    assert.ok(grade.vignette > 0 && grade.vignette <= 0.3, `${theme} vignette`);
  }
  assert.equal(gradeFor(null), NEUTRAL_GRADE);
  for (const [w, h] of [[1920, 1080], [1688, 780], [1080, 1920]] as const) {
    const corner = new THREE.Vector2(0.5, 0.5).multiply(vignetteAspect(w, h));
    assert.ok(Math.abs(corner.length() - 1) < 1e-9, `${w}x${h}`);
  }
});

test('tiers: high draws the post chain and shadow map, mobile neither', () => {
  assert.deepEqual(tierFeatures('high'), { postChain: true, shadowMap: true });
  assert.deepEqual(tierFeatures('mobile'), { postChain: false, shadowMap: false });
});

test('shadow camera covers the receivers and the air above them without turning the light', () => {
  const scene = new THREE.Scene();
  const top = new THREE.Mesh(new THREE.BoxGeometry(30, 0.6, 4));
  top.position.set(2, -3, 0);
  top.receiveShadow = true;
  const side = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 3));
  side.position.set(-14, 2, 0);
  side.receiveShadow = true;
  const backdrop = new THREE.Mesh(new THREE.BoxGeometry(200, 200, 1));
  backdrop.position.z = -40;
  scene.add(top, side, backdrop);
  const light = new THREE.DirectionalLight();
  light.position.set(-7, 13, 12);
  scene.add(light.target);
  const direction = light.position.clone().sub(light.target.position).normalize();

  const bounds = receiverBounds(scene);
  assert.ok(bounds.max.x - bounds.min.x < 40, 'non-receivers stay out of the fit');
  assert.ok(fitShadowCamera(light, bounds));
  assert.ok(light.position.clone().sub(light.target.position).normalize().distanceTo(direction) < 1e-9);

  const camera = light.shadow.camera;
  camera.updateMatrixWorld();
  const toClip = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const check = (x: number, y: number, z: number) => {
    const p = new THREE.Vector3(x, y, z).applyMatrix4(toClip);
    assert.ok(Math.abs(p.x) <= 1 + 1e-6 && Math.abs(p.y) <= 1 + 1e-6 && Math.abs(p.z) <= 1 + 1e-6, `(${x}, ${y}, ${z}) outside the shadow map`);
  };
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const z of [bounds.min.z, bounds.max.z]) {
      check(x, bounds.min.y, z);
      check(x, bounds.max.y + 8, z);
    }
  }
  assert.equal(fitShadowCamera(light, new THREE.Box3()), false);
});

test('ground blob is tight on the ground and fades with height', () => {
  assert.equal(blobTightness(0), 1);
  assert.equal(blobTightness(2.5), 0);
  assert.equal(blobTightness(9), 0);
  assert.ok(blobTightness(0.5) > blobTightness(1.5));
});

test('ground blob reads on pale stages, and keeps a contact core under the feet while the shadow map draws', () => {
  const blob = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: 0x172338, transparent: true, opacity: 0.28 }));
  softenBlob(blob, 0.025);
  const shader = { fragmentShader: THREE.ShaderLib.basic.fragmentShader, vertexShader: THREE.ShaderLib.basic.vertexShader, uniforms: {} as Record<string, THREE.IUniform> };
  (blob.material as THREE.MeshBasicMaterial).onBeforeCompile(shader as never, null as never);
  assert.ok(BLOB_GAIN >= 1.5, 'darker than the old 0.28 wash, which vanished on pale stages');
  // Its own solid shape from the material's opacity, not the old texture's fade to nothing at the rim.
  assert.ok(shader.fragmentShader.includes(`opacity * ${BLOB_GAIN.toFixed(2)}`));
  // The core: tight near the ground only (blobTight squared), across most of the disc under the feet.
  assert.match(shader.fragmentShader, /float blobContact = blobTight \* blobTight \* \( 1\.0 - smoothstep\( 0\.55, 0\.95, blobR \) \);/);
  assert.ok(BLOB_SPREAD > 1 && shader.vertexShader.includes(`transformed.xy *= ${BLOB_SPREAD.toFixed(2)};`), 'wider than the stance');
  assert.match(shader.fragmentShader, /mix\( blobContact, 1\.0, blobShown \)/);
  assert.ok(BLOB_DARKEST < 1 && shader.fragmentShader.includes(`diffuseColor.a = min( ${BLOB_DARKEST.toFixed(2)},`), 'never a solid black disc');
  assert.equal(shader.uniforms.blobShown, blobShown);
});

test('warm-up compiles the opaque and ghost variants for the tier target, draws once with everything shown, and restores every flag', async () => {
  const scene = new THREE.Scene();
  const skin = new THREE.MeshStandardMaterial();
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(), skin);
  hidden.visible = false;
  const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 });
  const unculled = new THREE.Mesh(new THREE.BoxGeometry(), glass);
  unculled.frustumCulled = false;
  const nested = new THREE.Group();
  nested.visible = false;
  const child = new THREE.Mesh();
  nested.add(child);
  const stageTop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
  stageTop.userData.stagePart = true;
  scene.add(hidden, unculled, nested, stageTop);
  const probe = new THREE.Sprite();

  const hdr = new THREE.WebGLRenderTarget(4, 4);
  const log: string[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer: WarmupRenderer = {
    getRenderTarget: () => target,
    setRenderTarget: (next) => { target = next; },
    compileAsync: async (object) => {
      log.push(`compile:${target === hdr ? 'hdr' : 'canvas'}:skin ${skin.transparent ? 'ghost' : 'opaque'}:glass ${glass.transparent}:stage ${stageTop.material.transparent}:probe ${probe.parent === object}`);
      await Promise.resolve();
      return object;
    },
  };
  const draws: string[] = [];
  await warmUp(renderer, scene, new THREE.PerspectiveCamera(), hdr, () => {
    let all = true;
    scene.traverse((object) => { if (!object.visible || object.frustumCulled) all = false; });
    draws.push(`${all ? 'everything' : 'normal'}:probe ${probe.parent === scene}`);
  }, [probe]);
  assert.deepEqual(log, [
    'compile:hdr:skin ghost:glass true:stage false:probe true',
    'compile:hdr:skin opaque:glass true:stage false:probe true',
  ]);
  assert.equal(target, null, 'render target restored');
  assert.deepEqual(draws, ['everything:probe true', 'normal:probe false'], 'one draw with everything shown, then the real frame');
  assert.equal(skin.transparent, false);
  assert.equal(glass.transparent, true);
  assert.equal(probe.parent, null, 'probe taken out again');
  assert.equal(hidden.visible, false);
  assert.equal(nested.visible, false);
  assert.equal(hidden.frustumCulled, true);
  assert.equal(unculled.frustumCulled, false);

  assert.throws(() => drawWithEverythingShown(scene, () => { throw new Error('lost'); }), /lost/);
  assert.equal(hidden.visible, false, 'flags restored even when the draw throws');
  hdr.dispose();
});
