import * as THREE from 'three';
import { MODE_TUNING } from '../data/modes';
import type { WaveTier } from '../match/waves';

const COLORS = ['#7ef2d9', '#ffcf61', '#ff8ec5'];
const TILE_SIZE = 96;
const CHEVRON = [[-9, 2], [0, -8], [9, 2], [9, 8], [0, -2], [-9, 8]] as const;
const batches = new WeakMap<THREE.Object3D, TierMarkBatch>();
const MARK_SIZE = 1.27;
const CAPACITY = MODE_TUNING.endless.activeLimit;

function atlas(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE * COLORS.length;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext('2d')!;
  for (const [tier, color] of COLORS.entries()) {
    const center = TILE_SIZE * (tier + 0.5);
    for (let i = 0; i <= tier; i++) {
      const x = center + (i - tier * 0.5) * 23;
      ctx.beginPath();
      for (const [dx, dy] of CHEVRON) ctx.lineTo(x + dx, TILE_SIZE * 0.5 + dy);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#14243a';
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

type Entry = { root: THREE.Group; height: number; tier: WaveTier };

/** A camera-facing mark whose count and color both identify the tier. */
export class WaveTierMark {
  private readonly entry: Entry;
  private readonly scene: THREE.Object3D | null;
  private readonly batch: TierMarkBatch | undefined;

  constructor(root: THREE.Group, height: number) {
    this.entry = { root, height, tier: 1 };
    this.scene = root.parent;
    if (!this.scene) return;
    this.batch = batches.get(this.scene) ?? new TierMarkBatch(this.scene);
    batches.set(this.scene, this.batch);
    this.batch.entries.push(this.entry);
  }

  show(tier: WaveTier): void {
    this.entry.tier = tier;
  }

  dispose(): void {
    if (!this.batch || !this.scene) return;
    const entries = this.batch.entries;
    const index = entries.indexOf(this.entry);
    if (index >= 0) entries.splice(index, 1);
    if (entries.length === 0) {
      this.batch.dispose();
      batches.delete(this.scene);
    }
  }
}

class TierMarkBatch {
  readonly entries: Entry[] = [];
  private readonly anchors = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly tiles = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly texture = atlas();
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { atlas: { value: this.texture } },
    vertexShader: `
      attribute vec3 anchor;
      attribute vec2 tile;
      varying vec2 atlasUv;
      void main() {
        vec4 view = modelViewMatrix * vec4(anchor, 1.0);
        view.xy += position.xy * tile.x;
        gl_Position = projectionMatrix * view;
        atlasUv = vec2((uv.x + tile.y) / 3.0, uv.y);
      }
    `,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec2 atlasUv;
      void main() {
        gl_FragColor = texture2D(atlas, atlasUv);
        #include <colorspace_fragment>
      }
    `,
    transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  });
  private readonly mesh = new THREE.Mesh(this.geometry, this.material);

  constructor(private readonly scene: THREE.Object3D) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.setIndex(quad.index);
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setAttribute('uv', quad.getAttribute('uv'));
    quad.dispose();
    this.geometry.setAttribute('anchor', this.anchors);
    this.geometry.setAttribute('tile', this.tiles);
    this.geometry.instanceCount = 0;
    this.mesh.name = 'endless-tier-marks';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1000;
    const updateWorld = this.mesh.updateMatrixWorld.bind(this.mesh);
    this.mesh.updateMatrixWorld = (force) => {
      this.updateMarks();
      updateWorld(force);
    };
    scene.add(this.mesh);
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }

  private updateMarks(): void {
    let count = 0;
    for (const { root, height, tier } of this.entries) {
      if (!root.visible) continue;
      const size = root.scale.x;
      this.anchors.setXYZ(count, root.position.x, root.position.y + (height + 0.43) * size, root.position.z);
      this.tiles.setXY(count, size * MARK_SIZE, tier - 1);
      count++;
    }
    this.geometry.instanceCount = count;
    if (count) {
      this.anchors.needsUpdate = true;
      this.tiles.needsUpdate = true;
    }
  }
}
