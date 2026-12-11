import * as THREE from 'three';
import type { WaveTier } from '../match/waves';

const COLORS = ['#7ef2d9', '#ffcf61', '#ff8ec5'];
const TILE_SIZE = 96;
const CHEVRON = [[-9, 2], [0, -8], [9, 2], [9, 8], [0, -2], [-9, 8]] as const;
let marks: THREE.Texture[] | undefined;

/** Build one atlas shared by every enemy and every tier. */
function waveMarks(): THREE.Texture[] {
  if (marks) return marks;
  const atlas = document.createElement('canvas');
  atlas.width = TILE_SIZE * COLORS.length;
  atlas.height = TILE_SIZE;
  const ctx = atlas.getContext('2d')!;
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
  const source = new THREE.CanvasTexture(atlas);
  source.colorSpace = THREE.SRGBColorSpace;
  source.generateMipmaps = false;
  source.minFilter = THREE.LinearFilter;
  marks = COLORS.map((_, index) => {
    const texture = index === 0 ? source : source.clone();
    texture.repeat.x = 1 / COLORS.length;
    texture.offset.x = index / COLORS.length;
    return texture;
  });
  return marks;
}

/** A camera-facing mark whose count and color both identify the tier. */
export class WaveTierMark {
  private readonly material = new THREE.SpriteMaterial({
    map: waveMarks()[0], depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  });
  private readonly sprite = new THREE.Sprite(this.material);

  constructor(root: THREE.Group, height: number) {
    this.sprite.renderOrder = 1000;
    this.sprite.position.y = height + 0.43;
    this.sprite.scale.setScalar(1.27);
    root.add(this.sprite);
  }

  show(tier: WaveTier): void {
    this.material.map = waveMarks()[tier - 1]!;
  }

  dispose(): void {
    this.sprite.removeFromParent();
    this.material.dispose();
  }
}
