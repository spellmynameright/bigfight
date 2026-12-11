import * as THREE from 'three';
import { MODE_TUNING } from '../data/modes';
import { fxSettings, motionReduced } from './fx/viewSettings';

interface Entry {
  root: THREE.Group;
  anchor: THREE.Vector3;
  phase: () => number | null;
}

const marks = new WeakMap<THREE.Object3D, WearyMarks>();
const CAPACITY = MODE_TUNING.endless.activeLimit;

/** One pair of drops per weary enemy, submitted together as a point sprite batch. */
export function addWearyMark(root: THREE.Group, height: number, phase: Entry['phase']): () => void {
  const scene = root.parent;
  if (!scene) return () => {};
  let batch = marks.get(scene);
  if (!batch) {
    batch = new WearyMarks(scene);
    marks.set(scene, batch);
  }
  const entry = { root, anchor: new THREE.Vector3(height * 0.26 + 0.15, height * 0.9, 0), phase };
  batch.add(entry);
  return () => {
    batch.remove(entry);
    if (batch.empty) {
      batch.dispose();
      marks.delete(scene);
    }
  };
}

/**
 * Where a tired enemy's drops are drawn now, into `out`: `keep` first while it
 * is still tired and in view, else the first one. Returns that enemy's root,
 * or null when no enemy in `scene` is tired. View only.
 */
export function findWearyMark(scene: THREE.Object3D, out: THREE.Vector3, keep: THREE.Object3D | null = null): THREE.Object3D | null {
  const batch = marks.get(scene);
  return batch ? batch.find(out, keep) : null;
}

class WearyMarks {
  private readonly entries: Entry[] = [];
  private readonly locations = new THREE.BufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly scales = new THREE.BufferAttribute(new Float32Array(CAPACITY), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly geometry = new THREE.BufferGeometry();
  private readonly texture = dropTexture();
  private readonly scratch = new THREE.Vector3();
  private readonly buffer = new THREE.Vector2();
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { drops: { value: this.texture }, drawHeight: { value: 1 } },
    vertexShader: `
      uniform float drawHeight;
      attribute float pulseScale;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = max(2.0, 0.32 * pulseScale * projectionMatrix[1][1] * drawHeight / -view.z);
      }
    `,
    fragmentShader: `
      uniform sampler2D drops;
      void main() {
        gl_FragColor = texture2D(drops, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y));
        if (gl_FragColor.a < 0.03) discard;
        #include <colorspace_fragment>
      }
    `,
    transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
  });
  private readonly points = new THREE.Points(this.geometry, this.material);

  constructor(private readonly scene: THREE.Object3D) {
    this.geometry.setAttribute('position', this.locations);
    this.geometry.setAttribute('pulseScale', this.scales);
    this.geometry.setDrawRange(0, 0);
    this.points.name = 'endless-weary-drops';
    this.points.frustumCulled = false;
    this.points.renderOrder = 1001;
    const updateWorld = this.points.updateMatrixWorld.bind(this.points);
    this.points.updateMatrixWorld = (force) => {
      this.drawMarks();
      updateWorld(force);
    };
    this.points.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      this.material.uniforms.drawHeight!.value = target?.height ?? renderer.getDrawingBufferSize(this.buffer).y;
    };
    scene.add(this.points);
  }

  get empty(): boolean {
    return this.entries.length === 0;
  }

  add(entry: Entry): void {
    this.entries.push(entry);
  }

  remove(entry: Entry): void {
    const index = this.entries.indexOf(entry);
    if (index >= 0) this.entries.splice(index, 1);
  }

  dispose(): void {
    this.scene.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }

  find(out: THREE.Vector3, keep: THREE.Object3D | null): THREE.Object3D | null {
    let found: Entry | null = null;
    for (const entry of this.entries) {
      if (!entry.root.visible || entry.phase() === null) continue;
      if (entry.root === keep) {
        found = entry;
        break;
      }
      found ??= entry;
    }
    if (!found) return null;
    out.copy(found.anchor).multiplyScalar(found.root.scale.x).add(found.root.position);
    return found.root;
  }

  private drawMarks(): void {
    const still = motionReduced(fxSettings());
    let count = 0;
    for (const entry of this.entries) {
      const phase = entry.phase();
      if (!entry.root.visible || phase === null) continue;
      this.scratch.copy(entry.anchor);
      this.scratch.multiplyScalar(entry.root.scale.x).add(entry.root.position);
      this.locations.setXYZ(count, this.scratch.x, this.scratch.y, this.scratch.z);
      this.scales.setX(count, still ? 1 : 1 + Math.sin(phase * 6) * 0.16);
      count++;
    }
    this.geometry.setDrawRange(0, count);
    if (count) {
      this.locations.needsUpdate = true;
      this.scales.needsUpdate = true;
    }
  }
}

function dropTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  for (const [x, y, size, angle] of [[19, 33, 1, -0.4], [46, 28, 0.75, 0.37]]) {
    ctx.save();
    ctx.translate(x!, y!);
    ctx.rotate(angle!);
    ctx.scale(size!, size!);
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.bezierCurveTo(3, -10, 12, -3, 12, 6);
    ctx.bezierCurveTo(12, 21, -12, 21, -12, 6);
    ctx.bezierCurveTo(-12, -3, -3, -10, 0, -18);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#21446b';
    ctx.stroke();
    ctx.fillStyle = '#91f2ff';
    ctx.fill();
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}
