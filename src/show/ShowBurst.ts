/**
 * The last KO's burst: rays and a ring behind the fighters at the place the
 * match was won, open in the middle so the fighter it is for shows through. One quad and one shader, built with the fight so it is
 * compiled before the countdown ends. Everything it draws is a function of
 * the burst's age, size, colour and strength, set as uniforms each frame;
 * when no burst is due it is moved far below the stage, where the camera
 * culls it, so a quiet fight pays no draw for it.
 */
import * as THREE from 'three';

/** Behind the fighters and the effect layers, in front of the stage's back art. */
export const BURST_Z = -1.0;
const PARKED_Y = -1e4;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform float uAge;
uniform float uStrength;
uniform float uSpin;
uniform float uGrow;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = atan(vUv.y, vUv.x) + uSpin * uAge;
  float grow = mix(1.0, 0.35 + 0.65 * (1.0 - pow(1.0 - min(uAge * 3.2, 1.0), 3.0)), uGrow);
  float reach = r / max(grow, 0.001);
  // Hollow in the middle, where the fighter it was for is: the burst frames them, never covers them.
  float hollow = smoothstep(0.3, 0.46, reach);
  float rays = pow(abs(cos(a * 6.0)), 10.0) * smoothstep(1.0, 0.25, reach) * step(reach, 1.0) * hollow;
  // The ring wears the same dark outline as the show's words, so it reads on a bright sky.
  float d = abs(reach - 0.82);
  float ring = smoothstep(0.11, 0.08, d);
  float ringFill = smoothstep(0.07, 0.045, d);
  float core = smoothstep(0.62, 0.46, reach) * hollow * 0.45;
  float fade = 1.0 - smoothstep(0.55, 1.0, uAge);
  float alpha = clamp((rays * 0.9 + ring + core) * fade * uStrength, 0.0, 1.0);
  vec3 color = mix(uColor, vec3(1.0), clamp(core + rays * 0.35, 0.0, 1.0));
  color = mix(color, vec3(0.118, 0.165, 0.29), ring * (1.0 - ringFill));
  gl_FragColor = vec4(color, alpha);
}
`;

export interface BurstState {
  /** Seconds since the KO, or a negative number when no burst is due. */
  age: number;
  /** Length of the burst in seconds. */
  life: number;
  x: number;
  y: number;
  /** Radius in world units. */
  radius: number;
  /** 0 to 1: the flash gate's answer (1 full, a soft tint, or 0). */
  strength: number;
  /** False under reduced motion: no growth and no spin, only a fade. */
  moving: boolean;
  color: number;
}

export class ShowBurst {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly material: THREE.ShaderMaterial;
  private readonly color = new THREE.Color();
  private shownColor = -1;

  constructor(scene: THREE.Scene) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uAge: { value: 0 },
        uStrength: { value: 0 },
        uSpin: { value: 0 },
        uGrow: { value: 1 },
        uColor: { value: new THREE.Color(1, 1, 1) },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.name = 'show-burst';
    this.mesh.renderOrder = -2;
    this.mesh.userData.noOutline = true;
    this.mesh.position.set(0, PARKED_Y, BURST_Z);
    scene.add(this.mesh);
  }

  /** Draws the burst for this frame, or parks it when none is due. */
  update(state: BurstState): void {
    const live = state.age >= 0 && state.age < state.life && state.strength > 0;
    if (!live) {
      if (this.mesh.position.y !== PARKED_Y) this.mesh.position.y = PARKED_Y;
      return;
    }
    const u = this.material.uniforms;
    u.uAge!.value = state.age / state.life;
    u.uStrength!.value = state.strength * (state.moving ? 1 : 0.55);
    u.uSpin!.value = state.moving ? 0.6 : 0;
    u.uGrow!.value = state.moving ? 1 : 0;
    if (state.color !== this.shownColor) {
      this.shownColor = state.color;
      (u.uColor!.value as THREE.Color).copy(this.color.setHex(state.color, THREE.SRGBColorSpace));
    }
    this.mesh.position.set(state.x, state.y, BURST_Z);
    this.mesh.scale.setScalar(state.radius);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
