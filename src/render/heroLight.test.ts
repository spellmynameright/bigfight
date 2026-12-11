import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { FIGHT_LIGHT, castLight } from './castFinish';
import { CONTACT_OPACITY, HERO_CAST, addHeroLight } from './heroLight';

const draw = (scene: THREE.Scene): void => {
  // As WebGLRenderer.render does: world matrices first, then the scene's hook, then the draw, then the after hook.
  scene.updateMatrixWorld();
  scene.onBeforeRender(null as never, scene, null as never, null as never, null as never, null as never);
};
const finish = (scene: THREE.Scene): void => {
  scene.onAfterRender(null as never, scene, null as never, null as never, null as never, null as never);
};
const contacts = (scene: THREE.Scene): THREE.Mesh[] => {
  const found: THREE.Mesh[] = [];
  scene.traverse((node) => { if (node.name === 'hero-contact-shadow') found.push(node as THREE.Mesh); });
  return found;
};

test('one call lights a showcase: warm key, cool fill, rim from behind, and the cast\'s hero values only while it draws', () => {
  const scene = new THREE.Scene();
  const hero = addHeroLight(scene);
  const lights = hero.lights.children.filter((child): child is THREE.DirectionalLight => child instanceof THREE.DirectionalLight);
  assert.equal(lights.length, 3);
  const [key, fill, rim] = lights;
  assert.ok(key!.color.r > key!.color.b, 'key is warm');
  assert.ok(fill!.color.b > fill!.color.r, 'fill is cool');
  assert.ok(rim!.position.z < 0, 'rim is behind');
  assert.ok(key!.intensity > fill!.intensity && rim!.intensity > fill!.intensity);

  assert.equal(castLight.castRimGain.value, FIGHT_LIGHT.rimGain);
  draw(scene);
  assert.equal(castLight.castRimGain.value, HERO_CAST.rimGain);
  assert.equal(castLight.castShineGain.value, HERO_CAST.shineGain);
  assert.ok(castLight.castRimColor.value.equals(HERO_CAST.rimColor));
  finish(scene);
  assert.equal(castLight.castRimGain.value, FIGHT_LIGHT.rimGain, 'a fight drawn next sees its own values');
  assert.equal(castLight.castShineGain.value, FIGHT_LIGHT.shineGain);
  assert.ok(castLight.castRimColor.value.equals(FIGHT_LIGHT.rimColor));
  assert.ok(castLight.castKeyDir.value.equals(FIGHT_LIGHT.keyDir));
  hero.dispose();
});

test('every cast model gets one soft contact shadow, flat under its feet on the first frame, and dispose takes it all out', () => {
  const scene = new THREE.Scene();
  const before = () => {};
  scene.onBeforeRender = before;
  const hero = addHeroLight(scene);
  const volt = buildApprovedRig(subjectById('volt'), 1.8);
  volt.root.position.set(2, 0.5, -1);
  volt.root.rotation.y = -Math.PI / 2 + 0.45;
  scene.add(volt.root);
  draw(scene);
  let shadows = contacts(scene);
  assert.equal(shadows.length, 1);
  const shadow = shadows[0]!;
  // A photograph is a single frame: the shadow must already lie flat on the ground under the model.
  // Read the matrix as drawn (getWorldPosition would recompute it).
  const at = new THREE.Vector3().setFromMatrixPosition(shadow.matrixWorld);
  assert.ok(Math.abs(at.x - 2) < 1e-6 && Math.abs(at.z + 1) < 1e-6 && Math.abs(at.y - 0.506) < 1e-6, `at ${at.toArray()}`);
  const up = new THREE.Vector3(0, 0, 1).transformDirection(shadow.matrixWorld);
  assert.ok(up.y > 0.999, `faces up: ${up.toArray()}`);
  const size = new THREE.Vector3().setFromMatrixScale(shadow.matrixWorld);
  assert.ok(size.x > 0.2 && size.x < 0.8, `sized to the feet, not the reach: ${size.x}`);
  const material = shadow.material as THREE.MeshBasicMaterial;
  assert.equal(material.opacity, CONTACT_OPACITY);
  assert.ok(material.color.getHSL({ h: 0, s: 0, l: 0 }).l < 0.15, 'a dark tone, not a grey wash');
  assert.equal(material.depthWrite, false);
  draw(scene);
  assert.equal(contacts(scene).length, 1, 'once, however many frames');

  const kaze = buildApprovedRig(subjectById('kaze'), 1.8);
  scene.add(kaze.root);
  draw(scene);
  shadows = contacts(scene);
  assert.equal(shadows.length, 2, 'a model added later gets one too');

  hero.dispose();
  assert.equal(contacts(scene).length, 0);
  assert.equal(scene.getObjectByName('hero-lighting'), undefined);
  assert.equal(scene.onBeforeRender, before, 'the scene\'s own hook is back');
  const again = addHeroLight(scene);
  draw(scene);
  assert.equal(contacts(scene).length, 2, 'a second hero light grounds the same models again');
  again.dispose();
});
