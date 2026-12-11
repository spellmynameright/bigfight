/**
 * The winner's confetti: a few hundred paper pieces in the winner's colour
 * (with white and gold among them), each edged in ink, that burst up over the
 * winner, flutter down and come to rest on the floor they stand on, where they
 * stay to the end of the beat. One point cloud and one shader, built with the
 * fight so it is compiled before the countdown ends. Where every piece is
 * comes from its fixed seed and the confetti's age, so a stepped capture and a
 * rolled-back fight see the same pieces; nothing is written per piece after it
 * is built. With reduced motion the pieces lie still where they would land.
 * When no confetti is due it is moved far below the stage, where the camera
 * culls it.
 */
import * as THREE from 'three';
import { SHOWN_GLSL, SHOWN_UNIFORMS } from '../render/shownColor';

/** Pieces in one burst. */
export const CONFETTI_COUNT = 260;
/** Seconds the confetti lasts: from the winner's moment (0.8 s into the end beat) through the final frame saved for the results wipe. */
export const CONFETTI_SECONDS = 1.4 + 1 / 60;
/** In front of the stage art, level with the fighters. */
const CONFETTI_Z = 0.6;
const PARKED_Y = -1e4;

const VERTEX = /* glsl */ `
attribute vec4 seed;
uniform float uAge;
uniform float uMoving;
uniform float uSpread;
uniform float uSize;
uniform float uScale;
uniform vec3 uFloor;
varying float vShade;
varying float vSpin;
varying float vPick;
varying float vFlat;
void main() {
  // Reduced motion: every piece lies where it comes to rest.
  float t = mix(1.4, uAge, uMoving);
  float angle = mix(-1.25, 1.25, seed.x);
  float speed = (0.55 + 0.6 * seed.y) * uSpread * 2.6;
  vec2 v = vec2(sin(angle), cos(angle)) * speed;
  // Up fast, slowed by the air, then a gentle fall with a side to side flutter.
  float drag = 1.0 - exp(-3.2 * t);
  vec2 p = v * drag / 3.2;
  p.y -= uSpread * (1.5 + 0.7 * seed.z) * t * t;
  p.x += sin(t * (6.0 + 4.0 * seed.w) + seed.x * 30.0) * 0.12 * uSpread * t;
  // Over the floor (uFloor: its height and its two ends, from here), a piece comes to rest on it, lying flat.
  // Just over the floor's top, where its tiles' lip cannot hide it.
  float rest = uFloor.x + 0.12 + 0.08 * seed.y;
  vFlat = 0.0;
  if (p.y < rest && p.x > uFloor.y && p.x < uFloor.z) {
    p.y = rest;
    vFlat = 1.0;
  }
  vec4 mv = modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.7 + 0.6 * seed.w) * uScale / max(0.001, -mv.z);
  vSpin = mix(seed.z * 6.283 + t * (8.0 + 10.0 * seed.y) * uMoving, 1.5708 + (seed.z - 0.5) * 0.5, vFlat);
  vShade = 0.75 + 0.25 * seed.y;
  vPick = seed.w;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uInk;
uniform float uOpacity;
${SHOWN_GLSL}
varying float vShade;
varying float vSpin;
varying float vPick;
varying float vFlat;
void main() {
  // A paper strip turning over: its width follows the turn. Lying on the floor it is flat and still.
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float c = cos(vSpin);
  float s = sin(vSpin);
  vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  float flip = mix(0.25 + 0.75 * abs(cos(vSpin * 0.7)), 0.9, vFlat);
  float w = 0.42 * flip;
  if (abs(r.x) > w || abs(r.y) > 0.8) discard;
  vec3 colour = vPick < 0.62 ? uColor : vPick < 0.82 ? vec3(1.0) : vec3(1.0, 0.85, 0.3);
  // Its edge in ink, like everything else in the fight, so it reads on a pale sky as well as a dark one;
  // a piece seen edge on keeps its colour in the middle.
  bool edge = abs(r.x) > w * 0.7 || abs(r.y) > 0.66;
  gl_FragColor = vec4(shown(edge ? uInk : colour * vShade), uOpacity);
}
`;

export interface ConfettiState {
  /** Seconds since the burst, or a negative number when none is due. */
  age: number;
  x: number;
  y: number;
  /** How far the pieces fly, in world units. */
  spread: number;
  /** The floor the winners stand on: its height and its two ends (world units). */
  floorY: number;
  floorLeft: number;
  floorRight: number;
  color: number;
  moving: boolean;
}

/** A fixed, even scatter of seeds (no random numbers: the same pieces every time). */
function seeds(count: number): Float32Array {
  const out = new Float32Array(count * 4);
  const fract = (v: number): number => v - Math.floor(v);
  for (let i = 0; i < count; i += 1) {
    out[i * 4] = fract(i * 0.6180339887);
    out[i * 4 + 1] = fract(i * 0.7548776662 + 0.31);
    out[i * 4 + 2] = fract(i * 0.5698402910 + 0.17);
    out[i * 4 + 3] = fract(i * 0.4142135624 + 0.53);
  }
  return out;
}

/** How much of the confetti shows at `age`: quick in, then held to the end of the beat. */
export function confettiOpacity(age: number): number {
  if (age < 0 || age >= CONFETTI_SECONDS) return 0;
  // Shown from its first frame, full within five.
  return Math.min(1, (age + 1 / 60) / 0.08);
}

export class Confetti {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly material: THREE.ShaderMaterial;
  private readonly color = new THREE.Color();
  private shownColor = -1;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CONFETTI_COUNT * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds(CONFETTI_COUNT), 4));
    // Pieces move in the shader: the cull box is the whole flight.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 12);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uAge: { value: 0 },
        uMoving: { value: 1 },
        uSpread: { value: 1 },
        uSize: { value: 0.12 },
        uScale: { value: 1 },
        uOpacity: { value: 0 },
        uColor: { value: new THREE.Color(1, 1, 1) },
        uInk: { value: new THREE.Color().setHex(0x0b1224, THREE.SRGBColorSpace) },
        uFloor: { value: new THREE.Vector3(-1e4, 0, 0) },
        ...SHOWN_UNIFORMS,
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.name = 'show-confetti';
    this.points.renderOrder = 5;
    this.points.userData.noOutline = true;
    this.points.position.set(0, PARKED_Y, CONFETTI_Z);
    // Piece size in drawn pixels per world unit at distance 1, from the frame being drawn.
    const buffer = new THREE.Vector2();
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(buffer);
      this.material.uniforms.uScale!.value = (buffer.y * camera.projectionMatrix.elements[5]!) / 2;
    };
    scene.add(this.points);
  }

  /** Draws the confetti for this frame, or parks it when none is due. */
  update(state: ConfettiState): void {
    const opacity = confettiOpacity(state.age);
    if (opacity <= 0) {
      if (this.points.position.y !== PARKED_Y) this.points.position.y = PARKED_Y;
      return;
    }
    const u = this.material.uniforms;
    u.uAge!.value = state.age;
    u.uMoving!.value = state.moving ? 1 : 0;
    u.uSpread!.value = state.spread;
    u.uOpacity!.value = opacity;
    (u.uFloor!.value as THREE.Vector3).set(state.floorY - state.y, state.floorLeft - state.x, state.floorRight - state.x);
    if (state.color !== this.shownColor) {
      this.shownColor = state.color;
      (u.uColor!.value as THREE.Color).copy(this.color.setHex(state.color, THREE.SRGBColorSpace));
    }
    this.points.position.set(state.x, state.y, CONFETTI_Z);
  }

  /** True while the confetti is in view (for tests). */
  get live(): boolean {
    return this.points.position.y !== PARKED_Y;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
