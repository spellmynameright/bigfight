/**
 * The burst behind the winner for their moment: rays in the winner's colour,
 * long and short in turn, each edged in ink, a pale disc behind the winner
 * and inked stars past the short rays. It grows in behind them, turns
 * slowly and stays to the end of the beat; with reduced motion (or flashes
 * off) it is there whole and still from the start, fading in. It stands
 * behind the fighters and the stage's floor, so it frames the winner and
 * never covers them, and it covers only the middle of the view, never the
 * whole screen. One quad and one shader, built with the fight; parked far
 * below the stage when no winner's moment is on.
 */
import * as THREE from 'three';
import { SHOWN_GLSL, SHOWN_UNIFORMS } from '../render/shownColor';

/** Behind the fighters and the last KO's burst. */
export const WINNER_BURST_Z = -1.3;
/** Its radius as a multiple of the winner's height: wider than tall, so it fills the sides and stays under the words. */
export const WINNER_BURST_REACH = 0.95;
export const WINNER_BURST_WIDE = 1.25;
export const WINNER_BURST_TALL = 0.8;
/** Seconds it takes to grow in. */
export const WINNER_BURST_GROW = 0.32;
const PARKED_Y = -1e4;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform float uGrow;
uniform float uSpin;
uniform float uOpacity;
uniform float uTwinkle;
uniform vec3 uColor;
uniform vec3 uInk;
uniform vec3 uStar;
${SHOWN_GLSL}
varying vec2 vUv;

const float RAYS = 14.0;
const float DUTY = 0.48;
const float CORE = 0.34;
const float TAU = 6.2831853;

// Signed distance to a five-pointed star of radius r (negative inside).
float star(vec2 p, float r) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = 0.45 * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

void main() {
  // Uv units per screen pixel, so the ink keeps its width in pixels.
  float px = max(length(vec2(dFdx(vUv.x), dFdy(vUv.x))), length(vec2(dFdx(vUv.y), dFdy(vUv.y))));
  float grow = max(uGrow, 0.001);
  vec2 p = vUv / grow;
  float ink = 2.6 * px / grow;
  float r = length(p);
  if (r > 1.02) discard;
  float a = atan(p.y, p.x) + uSpin;
  float sector = a / TAU * RAYS;
  float k = floor(sector);
  float f = sector - k;
  bool isLong = mod(k, 2.0) < 0.5;
  float reach = isLong ? 1.0 : 0.8;

  vec3 color = vec3(0.0);
  float alpha = 0.0;

  // A ray: a wedge between CORE and its reach, its sides and end in ink.
  if (f < DUTY && r > CORE - ink && r < reach) {
    float side = min(f, DUTY - f) * TAU / RAYS * r;
    float d = min(side, reach - r);
    // Lighter than the winner's own colour, so the winner stands out of it; deeper toward the tips.
    float shade = 0.22 * smoothstep(CORE, reach, r);
    color = d < ink ? uInk : mix(uColor, vec3(1.0), 0.5 - shade);
    alpha = 1.0;
  }

  // The disc behind the winner: pale, edged in ink.
  float dc = CORE - r;
  if (dc > -ink) {
    color = dc < 0.0 ? uInk : mix(uColor, vec3(1.0), 0.78);
    alpha = 1.0;
  }

  // A star past each short ray.
  for (int i = 0; i < 7; i += 1) {
    float ks = 2.0 * float(i) + 1.0;
    float ang = (ks + DUTY * 0.5) / RAYS * TAU - uSpin;
    vec2 c = vec2(cos(ang), sin(ang)) * 0.9;
    float size = 0.085 * (1.0 + 0.18 * sin(uTwinkle + ks * 1.7));
    float ds = star(p - c, size);
    if (ds < 0.0) {
      color = ds > -ink ? uInk : uStar;
      alpha = 1.0;
    }
  }

  if (alpha <= 0.0) discard;
  gl_FragColor = vec4(shown(color), alpha * uOpacity);
}
`;

export interface WinnerBurstState {
  /** Seconds since the winner's moment began, or a negative number when none is on. */
  age: number;
  /** Where it centres (the winners' middle) and its radius, in world units. */
  x: number;
  y: number;
  radius: number;
  color: number;
  /** False under reduced motion or with flashes off: whole and still, fading in. */
  moving: boolean;
}

/** How grown the burst is at `age`: out from small with a little overshoot, or whole at once when still. */
export function winnerBurstGrow(age: number, moving: boolean): number {
  if (age < 0) return 0;
  if (!moving) return 1;
  const t = Math.min(1, age / WINNER_BURST_GROW);
  const s = 1.7;
  const u = t - 1;
  return 0.25 + 0.75 * (1 + (s + 1) * u * u * u + s * u * u);
}

/** Its strength at `age`: quick in (a fade when still), then held. */
export function winnerBurstOpacity(age: number, moving: boolean): number {
  if (age < 0) return 0;
  return Math.min(1, (age + 1 / 60) / (moving ? 0.1 : 0.25));
}

export class WinnerBurst {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly material: THREE.ShaderMaterial;
  private readonly color = new THREE.Color();
  private shownColor = -1;

  constructor(scene: THREE.Scene) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uGrow: { value: 1 },
        uSpin: { value: 0 },
        uOpacity: { value: 0 },
        uTwinkle: { value: 0 },
        uColor: { value: new THREE.Color(1, 1, 1) },
        uInk: { value: new THREE.Color().setHex(0x0b1224, THREE.SRGBColorSpace) },
        uStar: { value: new THREE.Color().setHex(0xffe07a, THREE.SRGBColorSpace) },
        ...SHOWN_UNIFORMS,
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.name = 'show-winner-burst';
    this.mesh.renderOrder = -3;
    this.mesh.userData.noOutline = true;
    this.mesh.position.set(0, PARKED_Y, WINNER_BURST_Z);
    scene.add(this.mesh);
  }

  /** Draws the burst for this frame, or parks it when no winner's moment is on. */
  update(state: WinnerBurstState): void {
    if (state.age < 0) {
      if (this.mesh.position.y !== PARKED_Y) this.mesh.position.y = PARKED_Y;
      return;
    }
    const u = this.material.uniforms;
    u.uGrow!.value = winnerBurstGrow(state.age, state.moving);
    u.uOpacity!.value = winnerBurstOpacity(state.age, state.moving);
    u.uSpin!.value = state.moving ? 0.22 * state.age : 0;
    u.uTwinkle!.value = state.moving ? 7 * state.age : 0;
    if (state.color !== this.shownColor) {
      this.shownColor = state.color;
      (u.uColor!.value as THREE.Color).copy(this.color.setHex(state.color, THREE.SRGBColorSpace));
    }
    this.mesh.position.set(state.x, state.y, WINNER_BURST_Z);
    this.mesh.scale.set(state.radius * WINNER_BURST_WIDE, state.radius * WINNER_BURST_TALL, 1);
  }

  /** True while it is in view (for tests). */
  get live(): boolean {
    return this.mesh.position.y !== PARKED_Y;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
