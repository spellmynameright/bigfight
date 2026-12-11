import * as THREE from 'three';
import { LAUNCH_FIELD_Y, LAUNCH_LIMIT, LAUNCH_PAD_EDGE } from '../data/stages';
import { POST_SPACING } from '../match/practice';
import { makeToonMaterial } from '../render/toon';
import { MeshBucket, hash, rgb } from './meshKit';
import { decodedPlates, loadThemePlates } from './plates';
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

export interface LaunchFieldView {
  ready: Promise<void>;
  flags(bestX10: number, lastX10: number | undefined): void;
  update(dt: number, x: number, y: number, vx: number, landed: boolean, crossed: boolean, calm: boolean): void;
  dispose(): void;
}

/** Runway markings, grandstands and the field's two distance flags. */
export function buildLaunchField(parent: THREE.Group): LaunchFieldView {
  const stands = new MeshBucket();
  const ground = new MeshBucket();
  const scenery = new MeshBucket();
  const paint = rgb(0xffc460);
  const dark = rgb(0x21464f);
  const stripe = rgb(0x488d88);
  const fence = rgb(0x385f69);
  const pale = rgb(0xc7e1d1);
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

  // The soft field extends behind the play lane, so the signs have room around them.
  for (let i = 0; i < MARKS; i += 1) {
    const x = LAUNCH_PAD_EDGE + i * POST_SPACING;
    const tall = i % 5 === 0;
    const y = LAUNCH_FIELD_Y;
    const height = tall ? 2.4 : 1.67;
    const width = tall ? 2.25 : 1.7;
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

  const grandstand = new THREE.PlaneGeometry(23, 23 * 9 / 16);
  const crowd = new THREE.MeshBasicMaterial({ alphaTest: .38, toneMapped: false, fog: false });
  const seats = stagePart(new THREE.InstancedMesh(grandstand, crowd, 8));
  const matrix = new THREE.Matrix4();
  seats.name = 'launch-grandstands';
  seats.visible = false;
  for (let index = 0; index < seats.count; index++) {
    seats.setMatrixAt(index, matrix.makeTranslation(-3 + 25 * index, LAUNCH_FIELD_Y + 23 * 9 / 32, -9.7 - (index % 3) * 1.2));
  }
  parent.add(seats);
  let disposed = false;
  let near: THREE.Texture | undefined;
  const attachStand = (images: readonly HTMLImageElement[]) => {
    if (disposed) return;
    near = new THREE.Texture(images[1]!);
    near.colorSpace = THREE.SRGBColorSpace;
    near.needsUpdate = true;
    crowd.map = near;
    crowd.needsUpdate = true;
    seats.visible = true;
  };
  const cached = decodedPlates('launch');
  if (cached) attachStand(cached);
  const ready = cached ? Promise.resolve() : loadThemePlates('launch').then(attachStand, () => {});

  const best = fieldFlag(parent, 'BEST', '#68e7cd', -3.6, 1);
  const last = fieldFlag(parent, 'LAST', '#ffcf68', -2.7, -1);
  const cloudMap = paintCloud();
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudMap, transparent: true, opacity: .49, depthWrite: false, fog: false, toneMapped: false,
  });
  const cloudGeo = new THREE.PlaneGeometry(1, 1);
  const clouds = stagePart(new THREE.InstancedMesh(cloudGeo, cloudMat, 48));
  clouds.name = 'launch-clouds';
  clouds.renderOrder = -20;
  clouds.visible = false;
  for (let index = 0; index < clouds.count; index++) {
    const row = Math.floor(index / 16);
    const width = 4 + hash(index, 18) * 13;
    matrix.makeScale(width, width * (.14 + hash(index, 23) * .19), 1);
    matrix.setPosition(-19 + 12 * (index % 16) + hash(index, 5) * 9, 9 + row * 8 + hash(index, 8) * 7, -22 - row * 9);
    clouds.setMatrixAt(index, matrix);
  }
  parent.add(clouds);

  const dustMap = paintCloud();
  const dustMat = new THREE.SpriteMaterial({ map: dustMap, color: 0xffe0a7, transparent: true, depthWrite: false, fog: false });
  const dust = stagePart(new THREE.Group());
  dust.name = 'launch-skid';
  for (let index = 0; index < 13; index++) dust.add(new THREE.Sprite(dustMat));
  dust.visible = false;
  parent.add(dust);
  let cheerAge = Infinity;
  const cheerTint = new THREE.Color(0xffd47c);
  const standColor = new THREE.Color(0xffffff);
  let dustAge = 0;
  let wasLanded = false;
  let slideStart = 0;
  let trailing = 0;
  let slideSpeed = 0;
  const skidGeo = new THREE.PlaneGeometry(1, 1);
  const skidMat = new THREE.MeshBasicMaterial({ color: 0x4c5956, transparent: true, opacity: .5, depthWrite: false });
  const skid = stagePart(new THREE.Mesh(skidGeo, skidMat));
  skid.rotation.x = -Math.PI / 2;
  skid.visible = false;
  parent.add(skid);

  return {
    ready,
    flags(bestX10, lastX10): void {
      best.set(bestX10 > 0 ? bestX10 : undefined);
      last.set(lastX10);
    },
    update(dt, x, y, vx, landed, crossed, calm): void {
      cheerAge = crossed ? 0 : cheerAge + dt;
      const cheer = calm ? 0 : Math.max(0, 1 - cheerAge / .75);
      crowd.color.copy(standColor).lerp(cheerTint, cheer * .55);
      best.cheer(cheer);
      clouds.visible = y > 3.3;
      cloudMat.opacity = Math.min(.56, Math.max(0, (y - 3.3) * .125));
      if (landed && !wasLanded) {
        dustAge = 0;
        slideStart = x;
        trailing = x;
        slideSpeed = vx;
      }
      wasLanded = landed;
      dustAge += dt;
      if (landed && y < LAUNCH_FIELD_Y + .28) trailing = x;
      const slideLength = Math.abs(trailing - slideStart);
      skid.visible = landed && slideLength > .09;
      skid.position.set((slideStart + trailing) / 2, LAUNCH_FIELD_Y + .055, 0);
      skid.scale.set(slideLength, .62, 1);
      dust.visible = landed && dustAge < .46 && !calm;
      if (!dust.visible) return;
      dustMat.opacity = .72 * (1 - dustAge / .46);
      for (let index = 0; index < dust.children.length; index++) {
        const particle = dust.children[index]!;
        const drift = hash(index, 29);
        const spread = hash(index, 31);
        const size = .55 + spread * .7 + dustAge * 1.1;
        particle.position.set(slideStart + slideSpeed * dustAge * drift * .35 - spread * 2,
          LAUNCH_FIELD_Y + .22 + spread * dustAge * 2.6, -1.2 + drift * .95);
        particle.scale.set(size * 1.65, size, 1);
      }
    },
    dispose(): void {
      disposed = true;
      solids.forEach((geometry) => geometry.dispose());
      surface.dispose();
      markers.dispose();
      labels.dispose();
      ink.dispose();
      grandstand.dispose();
      crowd.dispose();
      near?.dispose();
      seats.dispose();
      best.dispose();
      last.dispose();
      clouds.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      cloudMap.dispose();
      dustMap.dispose();
      dustMat.dispose();
      skidGeo.dispose();
      skidMat.dispose();
    },
  };
}

function fieldFlag(parent: THREE.Group, label: string, color: string, z: number, side: -1 | 1) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 352;
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  if (side < 0) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.fillStyle = '#122b3d';
  ctx.fillRect(17, 22, 15, 330);
  ctx.fillStyle = '#fff0cd';
  ctx.fillRect(20, 22, 6, 330);
  ctx.beginPath();
  ctx.moveTo(25, 20);
  ctx.lineTo(234, 20);
  ctx.lineTo(204, 73);
  ctx.lineTo(234, 126);
  ctx.lineTo(25, 126);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#122b3d';
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#122b3d';
  ctx.font = '950 56px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, side > 0 ? 119 : canvas.width - 119, 73);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const width = 2.35;
  const height = width * canvas.height / canvas.width;
  const geo = new THREE.PlaneGeometry(width, height);
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: .4, toneMapped: false });
  const mesh = stagePart(new THREE.Mesh(geo, mat));
  mesh.name = `launch-${label.toLowerCase()}-flag`;
  const base = new THREE.Color(0xffffff);
  const accent = new THREE.Color(0x99ffb3);
  mesh.visible = false;
  parent.add(mesh);
  return {
    set(distanceX10: number | undefined): void {
      mesh.visible = distanceX10 !== undefined;
      if (distanceX10 === undefined) return;
      mesh.position.set(LAUNCH_PAD_EDGE + distanceX10 / 10 + side * width * (.5 - 24 / 256),
        LAUNCH_FIELD_Y + height / 2, z);
    },
    cheer(amount: number): void { mat.color.copy(base).lerp(accent, amount * .65); },
    dispose(): void { geo.dispose(); mat.dispose(); map.dispose(); },
  };
}

function paintCloud(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  const colors = ctx.createLinearGradient(0, 9, 0, 68);
  colors.addColorStop(0, '#fff8e4');
  colors.addColorStop(.66, '#eff5eb');
  colors.addColorStop(1, '#b9dce5');
  ctx.fillStyle = colors;
  ctx.beginPath();
  ctx.moveTo(2, 59);
  ctx.bezierCurveTo(18, 48, 40, 53, 57, 46);
  ctx.bezierCurveTo(68, 28, 94, 18, 115, 32);
  ctx.bezierCurveTo(126, 1, 182, 1, 193, 35);
  ctx.bezierCurveTo(210, 27, 229, 41, 232, 49);
  ctx.quadraticCurveTo(248, 51, 254, 61);
  ctx.quadraticCurveTo(156, 76, 2, 59);
  ctx.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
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
  ctx.font = '950 59px system-ui, sans-serif';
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

/** Fallback sky for a launch whose painted backdrop cannot load. */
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

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
