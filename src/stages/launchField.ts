import * as THREE from 'three';
import { LAUNCH_FIELD_Y, LAUNCH_LIMIT, LAUNCH_PAD_EDGE } from '../data/stages';
import { POST_SPACING } from '../match/practice';
import { makeToonMaterial } from '../render/toon';
import { MeshBucket, hash, rgb } from './meshKit';
import { THEME_KITS, type ThemeKit } from './themes';

export const launchKit: ThemeKit = {
  ...THEME_KITS.rooftop,
  sky: [0x67b9d8, 0xa7dce5, 0xf5e9be],
  topColor: 0x33797c, topLight: 0x6aaba2, lip: 0xffdf92,
  face: 0x41656b, faceDark: 0x254554, under: 0x253d5c,
  glow: 0xffbf63,
  motes: { ...THEME_KITS.peak.motes, color: 0xffe5a0, count: 22, twinkle: 0 },
};

const MARKS = Math.floor((LAUNCH_LIMIT - LAUNCH_PAD_EDGE) / POST_SPACING) + 1;
const MARK_COLUMNS = 8;
const MARK_ROWS = Math.ceil(MARKS / MARK_COLUMNS);

/** Pad rails and field distance posts, merged so the whole field draws in a few calls. */
export function buildLaunchField(parent: THREE.Group): () => void {
  const stands = new MeshBucket();
  const ground = new MeshBucket();
  const scenery = new MeshBucket();
  const paint = rgb(0xffc460);
  const dark = rgb(0x21464f);
  const stripe = rgb(0x488d88);
  const fence = rgb(0x385f69);
  const pale = rgb(0xc7e1d1);
  const cream = rgb(0xffe3a3);
  const markPositions: number[] = [];
  const markUvs: number[] = [];
  const triangleCorners = [0, 1, 2, 0, 2, 3];

  const quad = (bucket: MeshBucket, x0: number, x1: number, y: number, z0: number, z1: number, color: ReturnType<typeof rgb>) =>
    bucket.facing([[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], [0, 1, 0],
      [[0, 0], [0, 1], [1, 1], [1, 0]], [color, color, color, color]);

  quad(ground, -LAUNCH_PAD_EDGE + 0.2, LAUNCH_PAD_EDGE - 0.2, 0.023, -0.95, 0.95, dark);
  for (const z of [-0.95, 0.95]) {
    quad(ground, -LAUNCH_PAD_EDGE + 0.2, LAUNCH_PAD_EDGE - 0.2, 0.032, z - 0.043, z + 0.043, paint);
  }

  const fieldLeft = -18;
  const fieldRight = LAUNCH_LIMIT + 30;
  quad(scenery, fieldLeft, fieldRight, LAUNCH_FIELD_Y - 0.04, -19, -1.5, rgb(0x669897));
  quad(scenery, fieldLeft, fieldRight, LAUNCH_FIELD_Y - 0.035, -11, -8.6, rgb(0x769f91));
  quad(scenery, fieldLeft, fieldRight, LAUNCH_FIELD_Y - 0.033, -11.08, -11, pale);
  quad(scenery, fieldLeft, fieldRight, LAUNCH_FIELD_Y - 0.033, -8.6, -8.52, pale);
  const rail = [[fieldLeft, -0.12], [fieldRight, -0.12], [fieldRight, 0.02], [fieldLeft, 0.02]] as const;
  scenery.polygonXY(rail, -5.8, () => fence);
  scenery.polygonWalls(rail, -6.0, -5.8, () => fence);
  for (let x = fieldLeft; x <= fieldRight; x += 5) {
    const support = [[x - 0.085, LAUNCH_FIELD_Y], [x + 0.085, LAUNCH_FIELD_Y], [x + 0.085, 0.2], [x - 0.085, 0.2]] as const;
    scenery.polygonXY(support, -5.8, () => fence);
  }
  for (let index = 0; index < 3; index++) {
    const x = 2.64 + index * 0.8;
    const corners = [[x, 0.043, -0.4], [x + 0.44, 0.043, 0], [x, 0.043, 0.4], [x + 0.18, 0.043, 0]] as const;
    ground.facing(corners, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [paint, paint, paint, paint]);
  }

  for (let x = -8; x < fieldRight; x += 20) {
    const z = -8.55;
    const pole = [[x - 0.08, LAUNCH_FIELD_Y], [x + 0.08, LAUNCH_FIELD_Y], [x + 0.08, 3.45], [x - 0.08, 3.45]] as const;
    scenery.polygonXY(pole, z, () => fence);
    scenery.polygonWalls(pole, z - 0.13, z, () => fence);
    const coloured = x === -8 ? paint : pale;
    const pennant = [[x, 3.42], [x + 2.25, 3.14], [x + 1.92, 2.97], [x + 2.23, 2.72], [x, 2.95]] as const;
    scenery.polygonXY(pennant, z + 0.11, () => coloured);
    scenery.polygonXY([[x + .17, 3.12], [x + 1.6, 3.02], [x + .17, 3.21]], z + 0.12, () => cream);
  }

  // The soft field extends behind the play lane, so the signs have room around them.
  for (let i = 0; i < MARKS; i += 1) {
    const x = LAUNCH_PAD_EDGE + i * POST_SPACING;
    const tall = i % 5 === 0;
    const y = LAUNCH_FIELD_Y;
    const height = tall ? 2.4 : 1.67;
    const width = tall ? 1.14 : 0.88;
    const z = -1.54;
    const half = tall ? 0.093 : 0.069;
    const post = [[x - half, y], [x + half, y], [x + half, y + height], [x - half, y + height]] as const;
    stands.polygonXY(post, z, () => tall ? paint : stripe);
    stands.polygonWalls(post, z - 0.16, z, () => tall ? paint : stripe);
    quad(ground, x - 0.035, x + 0.035, y + 0.035, -1.4, 1.4, tall ? paint : stripe);

    const x0 = x - width / 2;
    const x1 = x + width / 2;
    const y0 = y + height - width * 0.32;
    const y1 = y + height + width * 0.32;
    const points = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const;
    const u0 = (i % MARK_COLUMNS) / MARK_COLUMNS;
    const u1 = u0 + 1 / MARK_COLUMNS;
    const v1 = 1 - Math.floor(i / MARK_COLUMNS) / MARK_ROWS;
    const v0 = v1 - 1 / MARK_ROWS;
    const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as const;
    for (const corner of triangleCorners) {
      markPositions.push(...points[corner]!, z + 0.07);
      markUvs.push(...uv[corner]!);
    }
  }

  const solids = [stands.toGeometry(), ground.toGeometry(), scenery.toGeometry()];
  const surface = makeToonMaterial(0xffffff);
  surface.vertexColors = true;
  for (const [index, geometry] of solids.entries()) {
    const mesh = stagePart(new THREE.Mesh(geometry, surface));
    mesh.receiveShadow = index === 1;
    parent.add(mesh);
  }

  const markers = new THREE.BufferGeometry();
  markers.setAttribute('position', new THREE.Float32BufferAttribute(markPositions, 3));
  markers.setAttribute('uv', new THREE.Float32BufferAttribute(markUvs, 2));
  const labels = markerTexture();
  const ink = new THREE.MeshBasicMaterial({ map: labels, alphaTest: 0.45, toneMapped: false });
  parent.add(stagePart(new THREE.Mesh(markers, ink)));

  return () => {
    solids.forEach((geometry) => geometry.dispose());
    surface.dispose();
    markers.dispose();
    labels.dispose();
    ink.dispose();
  };
}

function stagePart<T extends THREE.Object3D>(object: T): T {
  object.userData.stagePart = true;
  return object;
}

function markerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128 * MARK_COLUMNS;
  canvas.height = 82 * MARK_ROWS;
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '950 50px system-ui, sans-serif';
  for (let i = 0; i < MARKS; i += 1) {
    const x = (i % MARK_COLUMNS) * 128;
    const y = Math.floor(i / MARK_COLUMNS) * 82;
    const tall = i % 5 === 0;
    ctx.fillStyle = '#23434f';
    ctx.beginPath();
    ctx.roundRect(x + 3, y + 3, 122, 76, 15);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = tall ? '#ffc759' : '#c9e6cf';
    ctx.stroke();
    ctx.fillStyle = tall ? '#ffe095' : '#fff8db';
    ctx.fillText(String(i * POST_SPACING), x + 64, y + 43);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Sea cliffs and pennants behind the runway, painted at build time. */
export function paintLaunchSky(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 576;
  const ctx = canvas.getContext('2d')!;
  const sky = ctx.createLinearGradient(0, 0, 0, 576);
  sky.addColorStop(0, '#479dbf');
  sky.addColorStop(0.53, '#a8dfe3');
  sky.addColorStop(1, '#ffedc1');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 576);

  const sun = ctx.createRadialGradient(785, 168, 30, 785, 168, 164);
  sun.addColorStop(0, '#fff4c7');
  sun.addColorStop(0.33, '#ffe6a099');
  sun.addColorStop(1, '#ffe6a000');
  ctx.fillStyle = sun;
  ctx.fillRect(620, 3, 330, 330);

  for (let i = 0; i < 19; i += 1) {
    const x = hash(i, 13) * 1120 - 52;
    const y = 75 + hash(i, 19) * 185;
    const w = 35 + hash(i, 5) * 111;
    ctx.fillStyle = i % 3 ? '#fff8d94d' : '#e5f4eb8c';
    ctx.beginPath();
    ctx.ellipse(x, y, w, 4 + hash(i, 4) * 12, -0.05, 0, Math.PI * 2);
    ctx.fill();
  }

  const hills = (y: number, height: number, color: string, phase: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 576);
    for (let x = 0; x <= 1024; x += 8) {
      const ridge = Math.sin(x * 0.0105 + phase) * 0.45 + Math.sin(x * 0.023 + phase * 0.7) * 0.18;
      ctx.lineTo(x, y - ridge * height);
    }
    ctx.lineTo(1024, 576);
    ctx.fill();
  };
  hills(388, 136, '#87b3b7', 2);
  hills(434, 93, '#608d9a', 4);
  hills(503, 45, '#588f87', 0);

  // Layered grandstands sit low against the hills, with rows of pennants and seats.
  for (let stand = 0; stand < 3; stand++) {
    const x = 64 + stand * 342;
    const y = 473 + (stand % 2) * 12;
    const thickness = stand === 1 ? 38 : 47;
    ctx.fillStyle = '#4f8190';
    ctx.beginPath();
    ctx.moveTo(x - 24, y + 7);
    ctx.lineTo(x, y - thickness);
    ctx.lineTo(x + 160, y - thickness);
    ctx.lineTo(x + 199, y + 7);
    ctx.fill();
    for (let row = 0; row < 3; row++) {
      const offset = Math.round(row * 13);
      ctx.fillStyle = row % 2 ? '#558995' : '#6397a0';
      ctx.fillRect(x - offset * 0.5, y - thickness + 11 + offset, 164 + offset, 8);
      for (let seat = 0; seat < 18; seat++) {
        const fill = hash(seat + 31 * row, stand);
        if (fill < 0.28) continue;
        ctx.fillStyle = fill < 0.47 ? '#dfc989' : fill < 0.66 ? '#b2d3c8' : '#7aa8aa';
        ctx.beginPath();
        ctx.arc(x + 4 + seat * 9, y - thickness + 11 + offset, 2 + fill * 1.1, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
