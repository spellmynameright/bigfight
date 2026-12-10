import * as THREE from 'three';
import type { BlastZone } from '../data/types';
import { hash } from './meshKit';
import type { MoteKit } from './themes';

/** Motes live behind the fighters, between the platforms and the painted plate. */
const NEAR_Z = -2.4;
const FAR_Z = -9;
/** Reduced motion draws this share of the motes, this much slower. */
export const REDUCED_SHARE = 0.5;
export const REDUCED_SPEED = 0.5;

const VERTEX = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform vec2 uVelocity;
  uniform float uSway;
  uniform float uSize;
  uniform float uScale;
  uniform float uTwinkle;
  uniform float uOpacity;
  uniform vec4 uBox;
  varying float vAlpha;

  void main() {
    float t = uTime * aSeed.y;
    vec3 p = position;
    p.xy += uVelocity * t;
    p.x += sin(t * 0.7 + aSeed.w) * uSway;
    p.y += cos(t * 0.53 + aSeed.w * 1.7) * uSway * 0.5;
    p.xy = uBox.xy + mod(p.xy - uBox.xy, uBox.zw);
    vec2 edge = min(p.xy - uBox.xy, uBox.xy + uBox.zw - p.xy);
    float fade = smoothstep(0.0, 2.0, min(edge.x, edge.y));
    float blink = 1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * (0.9 + aSeed.x) + aSeed.x * 6.2832));
    vAlpha = uOpacity * fade * blink;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * aSeed.z * uScale / max(0.5, -mv.z);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.12, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * One layer of ambient motes (embers, snow, spores, spirit lights), drawn as
 * a single point cloud. Movement is a function of time in the shader, so the
 * CPU only advances one clock per frame.
 */
export class Motes {
  readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private readonly count: number;
  private time = 0;
  private reduced = false;

  constructor(kit: MoteKit, blast: BlastZone) {
    this.count = kit.count;
    const positions = new Float32Array(kit.count * 3);
    const seeds = new Float32Array(kit.count * 4);
    // Wider than the blast zone: deeper layers see more of the world.
    const minX = blast.left - 12;
    const minY = blast.bottom - 2;
    const width = blast.right - blast.left + 24;
    const height = blast.top - blast.bottom + 6;
    for (let i = 0; i < kit.count; i += 1) {
      positions[i * 3] = minX + hash(i, 1) * width;
      positions[i * 3 + 1] = minY + hash(i, 2) * height;
      positions[i * 3 + 2] = FAR_Z + hash(i, 3) * (NEAR_Z - FAR_Z);
      seeds[i * 4] = hash(i, 4);
      seeds[i * 4 + 1] = 0.7 + hash(i, 5) * 0.6;
      seeds[i * 4 + 2] = 0.7 + hash(i, 6) * 0.6;
      seeds[i * 4 + 3] = hash(i, 7) * Math.PI * 2;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uVelocity: { value: new THREE.Vector2(kit.velocity[0], kit.velocity[1]) },
        uSway: { value: kit.sway },
        uSize: { value: kit.size },
        uScale: { value: 500 },
        uTwinkle: { value: kit.twinkle },
        uOpacity: { value: kit.opacity },
        uBox: { value: new THREE.Vector4(minX, minY, width, height) },
        uColor: { value: new THREE.Color(kit.color) },
      },
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.name = 'stage-motes';
    this.points.frustumCulled = false;
    this.points.renderOrder = -50;
    this.points.userData.stagePart = true;
    const buffer = new THREE.Vector2();
    // Point sizes are in pixels: scale by the drawing buffer so motes keep their world size.
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      if (!(camera instanceof THREE.PerspectiveCamera)) return;
      renderer.getDrawingBufferSize(buffer);
      this.material.uniforms.uScale!.value = buffer.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    };
    this.setReduced(false);
  }

  /** How many motes are drawn right now. */
  get drawn(): number {
    return this.points.geometry.drawRange.count;
  }

  get clock(): number {
    return this.time;
  }

  update(dt: number, reducedMotion: boolean): void {
    if (reducedMotion !== this.reduced) this.setReduced(reducedMotion);
    this.time += dt * (reducedMotion ? REDUCED_SPEED : 1);
    this.material.uniforms.uTime!.value = this.time;
  }

  private setReduced(reduced: boolean): void {
    this.reduced = reduced;
    this.points.geometry.setDrawRange(0, reduced ? Math.ceil(this.count * REDUCED_SHARE) : this.count);
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
