import * as THREE from 'three';
import { hash } from './meshKit';
import type { FacePattern, TopPattern } from './themes';

/**
 * Greyscale detail for platform tops and faces. Colour comes from the vertex
 * colours, so one painted tile serves every platform of a theme. Each tile
 * covers two world units and repeats.
 */
const SIZE = 256;

type Paint = (ctx: CanvasRenderingContext2D) => void;

function tile(paint: Paint, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(0, 0, SIZE, SIZE);
  paint(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

const grey = (v: number, a = 1): string => `rgba(${v},${v},${v},${a})`;

/** Soft blotches for moss, snow and earth. */
function speckle(ctx: CanvasRenderingContext2D, seed: number, count: number, radius: number, value: number, alpha: number): void {
  for (let i = 0; i < count; i += 1) {
    const x = hash(i, seed) * SIZE;
    const y = hash(i, seed + 1) * SIZE;
    const r = radius * (0.4 + hash(i, seed + 2));
    // Draw wrapped copies so the tile repeats without a seam.
    for (const dx of [-SIZE, 0, SIZE]) {
      for (const dy of [-SIZE, 0, SIZE]) {
        ctx.fillStyle = grey(value, alpha * (0.5 + hash(i, seed + 3) * 0.5));
        ctx.beginPath();
        ctx.ellipse(x + dx, y + dy, r, r * (0.6 + hash(i, seed + 4) * 0.4), hash(i, seed + 5) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function lines(ctx: CanvasRenderingContext2D, value: number, width: number, segments: [number, number, number, number][]): void {
  ctx.strokeStyle = grey(value);
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of segments) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();
}

/** Irregular stones on a grid, gaps dark. */
function stones(ctx: CanvasRenderingContext2D, seed: number, cols: number, rows: number, gap: number, base: number, spread: number): void {
  const cw = SIZE / cols;
  const rh = SIZE / rows;
  ctx.fillStyle = grey(base - 70);
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let r = 0; r < rows; r += 1) {
    const offset = (r % 2) * cw * 0.5;
    for (let c = -1; c <= cols; c += 1) {
      const x = c * cw + offset;
      const y = r * rh;
      // Stones past either edge repeat the ones on the far side, so the tile wraps cleanly.
      const w = (c + cols) % cols;
      const v = base - hash(w + 7, r + seed) * spread;
      ctx.fillStyle = grey(Math.round(v));
      const j = (k: number): number => (hash(w * 13 + k, r * 7 + seed) - 0.5) * gap * 1.2;
      ctx.beginPath();
      ctx.moveTo(x + gap + j(1), y + gap + j(2));
      ctx.lineTo(x + cw - gap + j(3), y + gap + j(4));
      ctx.lineTo(x + cw - gap + j(5), y + rh - gap + j(6));
      ctx.lineTo(x + gap + j(7), y + rh - gap + j(8));
      ctx.closePath();
      ctx.fill();
      // A light top edge on each stone.
      ctx.fillStyle = grey(255, 0.35);
      ctx.fillRect(x + gap + 2, y + gap + 1, cw - gap * 2 - 4, 2);
    }
  }
}

const TOP_PAINT: Record<TopPattern, Paint> = {
  panels: (ctx) => {
    ctx.fillStyle = grey(236);
    ctx.fillRect(0, 0, SIZE, SIZE);
    lines(ctx, 168, 3, [[0, 0, SIZE, 0], [0, 128, SIZE, 128], [0, 0, 0, SIZE], [128, 0, 128, 128], [64, 128, 64, SIZE], [192, 128, 192, SIZE]]);
    for (let i = 0; i < 6; i += 1) lines(ctx, 196, 2, [[150, 26 + i * 12, 236, 26 + i * 12]]);
    ctx.fillStyle = grey(178);
    for (const [x, y] of [[8, 8], [120, 8], [8, 120], [120, 120], [136, 136], [248, 136], [136, 248], [248, 248]] as const) ctx.fillRect(x - 2, y - 2, 4, 4);
  },
  moss: (ctx) => {
    stones(ctx, 3, 3, 3, 5, 226, 30);
    speckle(ctx, 11, 26, 22, 250, 0.75);
    speckle(ctx, 19, 40, 8, 200, 0.35);
  },
  flagstones: (ctx) => {
    stones(ctx, 5, 3, 4, 6, 238, 36);
    speckle(ctx, 29, 30, 5, 170, 0.35);
  },
  planks: (ctx) => {
    ctx.fillStyle = grey(232);
    ctx.fillRect(0, 0, SIZE, SIZE);
    const rows = 5;
    for (let r = 0; r < rows; r += 1) {
      const y = (r * SIZE) / rows;
      ctx.fillStyle = grey(Math.round(236 - hash(r, 3) * 26));
      ctx.fillRect(0, y, SIZE, SIZE / rows);
      ctx.strokeStyle = grey(206, 0.6);
      ctx.lineWidth = 1;
      for (let g = 0; g < 4; g += 1) {
        const gy = y + 8 + g * 10 + hash(r, g) * 4;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(80, gy + 3, 170, gy - 3, SIZE, gy);
        ctx.stroke();
      }
      lines(ctx, 150, 3, [[0, y, SIZE, y]]);
      const butt = (hash(r, 9) * 0.8 + 0.1) * SIZE;
      lines(ctx, 150, 3, [[butt, y, butt, y + SIZE / rows]]);
      ctx.fillStyle = grey(140);
      ctx.fillRect(butt - 7, y + 10, 3, 3);
      ctx.fillRect(butt + 5, y + 10, 3, 3);
    }
  },
  snow: (ctx) => {
    ctx.fillStyle = grey(250);
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, 41, 22, 26, 236, 0.5);
    speckle(ctx, 47, 60, 2, 255, 1);
  },
  tiles: (ctx) => {
    ctx.fillStyle = grey(240);
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        ctx.fillStyle = grey(Math.round(242 - hash(i, j + 50) * 18));
        ctx.fillRect(i * 64 + 3, j * 64 + 3, 58, 58);
      }
    }
    lines(ctx, 176, 2, [[0, 0, SIZE, 0], [0, 64, SIZE, 64], [0, 128, SIZE, 128], [0, 192, SIZE, 192],
      [0, 0, 0, SIZE], [64, 0, 64, SIZE], [128, 0, 128, SIZE], [192, 0, 192, SIZE]]);
    ctx.strokeStyle = grey(255, 0.55);
    ctx.lineWidth = 2;
    ctx.strokeRect(96, 96, 64, 64);
  },
  basalt: (ctx) => {
    stones(ctx, 7, 4, 4, 4, 214, 34);
    for (let i = 0; i < 14; i += 1) {
      const x = hash(i, 61) * SIZE;
      const y = hash(i, 62) * SIZE;
      lines(ctx, 120, 2, [[x, y, x + (hash(i, 63) - 0.5) * 50, y + (hash(i, 64) - 0.5) * 50]]);
    }
  },
  ice: (ctx) => {
    ctx.fillStyle = grey(248);
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, 71, 16, 30, 232, 0.45);
    for (let i = 0; i < 8; i += 1) {
      const x = hash(i, 73) * SIZE;
      const y = hash(i, 74) * SIZE;
      lines(ctx, 214, 1.5, [[x, y, x + 40, y + 12], [x + 40, y + 12, x + 62, y - 6]]);
    }
  },
};

const FACE_PAINT: Record<FacePattern, Paint> = {
  plating: (ctx) => {
    ctx.fillStyle = grey(226);
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let r = 0; r < 2; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        ctx.fillStyle = grey(Math.round(236 - hash(r, c) * 16));
        ctx.fillRect(c * 128 + 4, r * 128 + 4, 120, 120);
      }
    }
    lines(ctx, 150, 4, [[0, 0, SIZE, 0], [0, 128, SIZE, 128], [0, 0, 0, SIZE], [128, 0, 128, SIZE]]);
    ctx.fillStyle = grey(160);
    for (const x of [14, 114, 142, 242]) for (const y of [14, 114, 142, 242]) ctx.fillRect(x - 3, y - 3, 6, 6);
    lines(ctx, 200, 2, [[20, 64, 108, 64], [148, 192, 236, 192]]);
  },
  strata: (ctx) => {
    for (let b = 0; b < 6; b += 1) {
      const y = (b * SIZE) / 6;
      ctx.fillStyle = grey(Math.round(232 - hash(b, 81) * 40));
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= SIZE; x += 32) ctx.lineTo(x, y + Math.sin((x / SIZE) * Math.PI * 2 + b) * 5);
      ctx.lineTo(SIZE, y + SIZE / 6 + 6);
      ctx.lineTo(0, y + SIZE / 6 + 6);
      ctx.fill();
    }
    for (let i = 0; i < 10; i += 1) {
      const x = hash(i, 83) * SIZE;
      const y = hash(i, 84) * SIZE;
      lines(ctx, 150, 2, [[x, y, x + 8, y + 26], [x + 8, y + 26, x - 2, y + 44]]);
    }
  },
  soil: (ctx) => {
    ctx.fillStyle = grey(214);
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, 91, 40, 6, 190, 0.5);
    for (let i = 0; i < 9; i += 1) {
      const x = hash(i, 93) * SIZE;
      const y = hash(i, 94) * SIZE;
      const w = 18 + hash(i, 95) * 22;
      ctx.fillStyle = grey(244);
      ctx.beginPath();
      ctx.ellipse(x, y, w, w * 0.55, hash(i, 96) - 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = grey(160);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.strokeStyle = grey(150, 0.8);
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 4; i += 1) {
      const x = hash(i, 97) * SIZE;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + 20, 60, x - 16, 120, x + 10, 190);
      ctx.stroke();
    }
  },
  hull: (ctx) => {
    const rows = 6;
    for (let r = 0; r < rows; r += 1) {
      const y = (r * SIZE) / rows;
      ctx.fillStyle = grey(Math.round(234 - hash(r, 101) * 30));
      ctx.fillRect(0, y, SIZE, SIZE / rows);
      lines(ctx, 140, 3, [[0, y, SIZE, y]]);
      ctx.strokeStyle = grey(210, 0.6);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + 20);
      ctx.bezierCurveTo(90, y + 23, 180, y + 17, SIZE, y + 20);
      ctx.stroke();
      const butt = hash(r, 103) * SIZE;
      lines(ctx, 140, 3, [[butt, y, butt, y + SIZE / rows]]);
      ctx.fillStyle = grey(130);
      ctx.fillRect(butt + 5, y + 7, 3, 3);
      ctx.fillRect(butt + 5, y + 31, 3, 3);
    }
  },
  facets: (ctx) => {
    ctx.fillStyle = grey(220);
    ctx.fillRect(0, 0, SIZE, SIZE);
    const step = 64;
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        const x = i * step;
        const y = j * step;
        const k = (n: number): number => (hash(i * 4 + j, n) - 0.5) * 16;
        ctx.fillStyle = grey(Math.round(244 - hash(i, j + 110) * 26));
        ctx.beginPath();
        ctx.moveTo(x + k(1), y + k(2));
        ctx.lineTo(x + step + k(3), y + k(4));
        ctx.lineTo(x + step * 0.5 + k(5), y + step + k(6));
        ctx.fill();
        ctx.fillStyle = grey(Math.round(222 - hash(i, j + 120) * 22));
        ctx.beginPath();
        ctx.moveTo(x + step + k(3), y + k(4));
        ctx.lineTo(x + step + k(7), y + step + k(8));
        ctx.lineTo(x + step * 0.5 + k(5), y + step + k(6));
        ctx.fill();
      }
    }
  },
  marble: (ctx) => {
    stones(ctx, 131, 2, 2, 4, 246, 18);
    ctx.strokeStyle = grey(200, 0.7);
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i += 1) {
      const y = hash(i, 133) * SIZE;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(70, y + 30 * (hash(i, 134) - 0.5), 160, y - 40 * (hash(i, 135) - 0.5), SIZE, y + 10);
      ctx.stroke();
    }
  },
  columns: (ctx) => {
    const cols = 5;
    for (let c = 0; c < cols; c += 1) {
      const x = (c * SIZE) / cols;
      ctx.fillStyle = grey(Math.round(226 - hash(c, 141) * 44));
      ctx.fillRect(x, 0, SIZE / cols, SIZE);
      lines(ctx, 120, 3, [[x, 0, x, SIZE]]);
      ctx.fillStyle = grey(255, 0.25);
      ctx.fillRect(x + 3, 0, 4, SIZE);
      const crack = hash(c, 143) * SIZE;
      lines(ctx, 130, 2, [[x, crack, x + SIZE / cols, crack + 6]]);
    }
  },
  glacier: (ctx) => {
    ctx.fillStyle = grey(232);
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 7; i += 1) {
      const x = hash(i, 151) * SIZE;
      const y = hash(i, 152) * SIZE;
      const r = 40 + hash(i, 153) * 50;
      ctx.fillStyle = grey(Math.round(250 - hash(i, 154) * 30), 0.8);
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r * 0.7, y);
      ctx.lineTo(x, y + r * 0.6);
      ctx.lineTo(x - r * 0.6, y + r * 0.1);
      ctx.fill();
    }
    for (let i = 0; i < 6; i += 1) {
      const x = hash(i, 155) * SIZE;
      lines(ctx, 255, 1.5, [[x, 0, x + 18, 70], [x + 18, 70, x + 6, 140]]);
    }
  },
};

/** One textured tile per surface kind. The caller owns and disposes them. */
export function topTexture(pattern: TopPattern): THREE.CanvasTexture {
  return tile(TOP_PAINT[pattern], 4);
}

export function faceTexture(pattern: FacePattern): THREE.CanvasTexture {
  return tile(FACE_PAINT[pattern], 2);
}
