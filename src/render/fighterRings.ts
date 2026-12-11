/**
 * A ring on the ground under every player's fighter, in the colour of their
 * HUD card: their slot's colour, or their team's in a team fight, so teammates
 * and foes part at a glance. A ring is as wide as the fighter's feet, so two
 * fighters close together have two rings; the player's own has a slightly
 * bolder line and a light fill. The fight is seen from the side, so a ring lying truly
 * flat would be a line: it leans back toward the camera instead, its front
 * edge on the ground and its back behind the legs, reading as a ring on the
 * ground seen from above, with the fighter standing in it. In the air
 * it stays on the ground below, smaller and fainter the higher they go, and it
 * goes away over a gap. Inked like the warnings. View only.
 */
import * as THREE from 'three';
import { inkScale } from './inkScale';
import { groundUnder, type LandingStage } from './warningMarks';

/** How far above the ground the ring's front edge lies, clear of the floor's own surface. */
export const RING_LIFT = 0.03;
/** How far the ring leans back from standing up (radians): its height on screen is cos of this times its width. */
export const RING_TILT = 1.2;
/** A fighter this high above the ground (units) has a ring at its smallest and faintest. */
export const RING_FADE_HEIGHT = 5;
/** The player's own ring's line, and everyone else's, as a share of the ring's radius. */
export const RING_BAND_YOU = 0.2;
export const RING_BAND_OTHER = 0.14;
/** A ring's radius on the ground, as a share of the fighter's half width: its own foot span. */
export const RING_FOOT = 1;

export interface RingFighter {
  alive: boolean;
  body: { pos: { x: number; y: number }; halfW: number };
}

export interface RingLook {
  visible: boolean;
  x: number;
  y: number;
  /** Depth of the centre: the ring lies behind the fighters' plane, its front edge at depth 0. */
  z: number;
  radius: number;
  alpha: number;
}

/** Where and how a fighter's ring lies, from where its feet are and the ground below them. */
export function ringLook(x: number, feetY: number, halfW: number, groundY: number | null, out: RingLook): RingLook {
  if (groundY === null) {
    out.visible = false;
    return out;
  }
  const up = Math.min(1, Math.max(0, (feetY - groundY) / RING_FADE_HEIGHT));
  out.visible = true;
  out.x = x;
  out.radius = halfW * RING_FOOT * (1 - 0.3 * up);
  // The centre sits where the front edge just touches the ground, under the feet: the ring lies behind
  // the plane the fighters stand in, so a body standing in it (a boss's feet, a teammate) draws over it.
  out.y = groundY + RING_LIFT + out.radius * Math.cos(RING_TILT);
  out.z = -out.radius * Math.sin(RING_TILT);
  out.alpha = 1 - 0.65 * up;
  return out;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uBand;
uniform float uFill;
uniform float uScale;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  float px = max(fwidth(r), 1e-4);
  float ink = 2.5 * uScale * px;
  float inner = 1.0 - uBand;
  float dOuter = 1.0 - r;   // inside the ring when positive
  float dInner = r - inner; // inside the band when positive
  float outerCov = clamp(dOuter / px, 0.0, 1.0);
  float band = clamp(dInner / px, 0.0, 1.0);
  if (outerCov * max(band, uFill) < 0.01) discard;
  // Ink along the band's outer and inner edges, the colour between, a light fill inside.
  float inkOuter = 1.0 - smoothstep(ink, ink + px, dOuter);
  float inkInner = (1.0 - smoothstep(ink, ink + px, abs(dInner))) * max(band, step(0.001, uFill));
  float edge = max(inkOuter, inkInner);
  vec3 col = mix(uColor, mix(vec3(0.04, 0.03, 0.08), uColor, 0.15), edge);
  float alpha = max(max(band, edge), uFill);
  gl_FragColor = vec4(col, outerCov * alpha * uAlpha);
  #include <colorspace_fragment>
}
`;

const PLANE = new THREE.PlaneGeometry(2, 2).rotateX(-RING_TILT);

export class FighterRings {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  private readonly look: RingLook = { visible: false, x: 0, y: 0, z: 0, radius: 1, alpha: 1 };

  /** One ring per fighter slot: its colour, and whether it is the player's own. */
  constructor(scene: THREE.Object3D, rings: readonly { color: string; you: boolean }[]) {
    this.group.name = 'fighter-rings';
    for (const ring of rings) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(ring.color) },
          uAlpha: { value: 1 },
          uBand: { value: ring.you ? RING_BAND_YOU : RING_BAND_OTHER },
          uFill: { value: ring.you ? 0.3 : 0 },
          uScale: { value: 1 },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(PLANE, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.raycast = () => {};
      mesh.onBeforeRender = (renderer) => {
        material.uniforms.uScale!.value = inkScale(renderer);
      };
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    scene.add(this.group);
  }

  update(fighters: readonly RingFighter[], stage: LandingStage): void {
    for (let i = 0; i < this.meshes.length; i += 1) {
      const mesh = this.meshes[i]!;
      const f = fighters[i];
      if (!f?.alive) {
        mesh.visible = false;
        continue;
      }
      const b = f.body;
      const look = ringLook(b.pos.x, b.pos.y, b.halfW, groundUnder(b.pos.x, b.pos.y, stage), this.look);
      mesh.visible = look.visible;
      if (!look.visible) continue;
      mesh.position.set(look.x, look.y, look.z);
      mesh.scale.setScalar(look.radius);
      mesh.material.uniforms.uAlpha!.value = look.alpha;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const mesh of this.meshes) mesh.material.dispose();
    this.meshes.length = 0;
  }
}
