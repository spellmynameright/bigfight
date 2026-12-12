import * as THREE from 'three';
import { BOB_LENGTH, BOB_PIVOT, FERRY_WIDTH, PULL_RADIUS, type IslandEvents } from '../physics/islandEvents';
import { decodedIslandArt, loadIslandArt } from '../stages/plates';

// Bounds within each original 512px tile. Cropping out the transparent
// margins lets the roof, waterline and impact points match their colliders.
const cells = [
  [16, 129, 491, 347], [8, 60, 497, 406], [58, 15, 396, 469],
  [8, 55, 492, 409], [28, 32, 444, 420], [42, 32, 427, 435],
  [20, 56, 477, 390], [48, 27, 414, 467], [17, 24, 457, 450],
  [22, 10, 469, 465], [15, 35, 448, 407], [13, 24, 460, 437],
] as const;
const sides = [-1, 1] as const;
const tau = Math.PI * 2;
type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

function tile(index: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry();
  const uv = geo.getAttribute('uv');
  const [x, y, w, h] = cells[index]!;
  const left = index % 3 * 320 + 8;
  const top = Math.floor(index / 3) * 320 + 8;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (left + (x + w * uv.getX(i)) * 304 / 512) / 960,
      1 - (top + (y + h * (1 - uv.getY(i))) * 304 / 512) / 1280);
  }
  return geo;
}

// Even on a failed decode the playable surface and active dangers must show.
function safetyArt(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 1280;
  const c = canvas.getContext('2d')!;
  const symbols = ['↔', '☁', '◆', '✿', '✿', '♥', '≈', 'ϟ', '↑', '↓', '★', '✹'];
  cells.forEach(([x, y, w, h], i) => {
    c.save();
    c.translate(i % 3 * 320 + 8 + x * 304 / 512, Math.floor(i / 3) * 320 + 8 + y * 304 / 512);
    c.scale(w * 304 / 51200, h * 304 / 51200);
    c.fillStyle = '#1e1a58';
    c.strokeStyle = '#ffea8a';
    c.lineWidth = 4;
    c.beginPath();
    if (i === 0) c.roundRect(2, 2, 96, 55, 7);
    else c.arc(50, 50, 46, 0, tau);
    c.fill();
    c.stroke();
    c.fillStyle = '#fff';
    c.font = 'bold 56px sans-serif';
    c.textAlign = 'center';
    c.fillText(symbols[i]!, 50, i === 0 ? 46 : 69);
    c.restore();
  });
  return canvas;
}

/** The sim owns positions, warnings and releases, including across rollback. */
export class IslandEventView {
  private readonly parts: Part[] = [];
  private readonly texture: THREE.Texture;
  private disposed = false;
  private used = 0;

  constructor(private scene: THREE.Scene, private event: IslandEvents) {
    const image = decodedIslandArt();
    this.texture = new THREE.Texture(image ?? safetyArt());
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.needsUpdate = true;
    if (!image) void loadIslandArt().then(art => {
      if (!this.disposed && art) {
        this.texture.image = art;
        this.texture.needsUpdate = true;
      }
    });
    this.draw(false, false);
  }

  // Each visit has a fixed drawing list. Inactive pieces keep their slot.
  private place(index: number, x: number, y: number, width: number, height: number,
    opacity = 1, angle = 0, tint = 0xffffff): void {
    let part = this.parts[this.used];
    if (!part) {
      const geometry = index >= 0 ? tile(index) : index === -1
        ? new THREE.RingGeometry(0.433, 0.5, 48) : new THREE.PlaneGeometry();
      const mat = new THREE.MeshBasicMaterial({
        map: index >= 0 ? this.texture : null, depthWrite: false, transparent: true, fog: false, toneMapped: false,
      });
      part = new THREE.Mesh(geometry, mat);
      part.renderOrder = -5 + this.used * 0.01;
      part.userData.stagePart = true;
      this.parts.push(part);
      this.scene.add(part);
    }
    this.used++;
    part.visible = opacity > 0 && height > 0;
    if (!part.visible) return;
    part.position.set(x, y, -0.14);
    part.rotation.z = angle;
    part.scale.set(width, height, 1);
    part.material.opacity = opacity;
    part.material.color.setHex(tint);
  }

  private target(x: number, warning: number, power: number, size: number): void {
    const opacity = warning > 0 ? 0.65 + warning * 0.35 : power;
    this.place(-1, x, 0.12, size, 0.35, opacity, 0, 0x382047);
    this.place(-1, x, 0.15, size - 0.08, 0.29, opacity, 0, 0xffda43);
    this.place(-1, x, 0.17, size * (1 - warning * 0.9), 0.24, opacity);
    for (const side of sides) {
      this.place(-2, x + side * 0.17, 0.66 + (1 - warning) * 0.58, 0.17, 0.53,
        warning > 0 ? opacity : 0, -side * 0.78, 0xffb52a);
    }
  }

  draw(motion: boolean, ending: boolean): void {
    if (ending && this.event.kind !== 'ferry') {
      for (const part of this.parts) part.visible = false;
      return;
    }
    this.used = 0;
    const { kind, frame, x, y, direction: d, angle, age, power, warning, target } = this.event;
    const t = motion ? frame : 0;
    const bob = Math.sin(t / 13);
    switch (kind) {
      case 'ferry': {
        const h = FERRY_WIDTH * 347 / 491;
        for (let i = 0; i < 3; i++) {
          const life = (t / 43 + i / 3) % 1;
          this.place(-1, x - d * (1.34 + 1.4 * life), y - 1.3 + 0.18 * Math.sin(6 * life), 0.68 * life,
            0.33 * life, motion ? (1 - life) * 0.85 * Math.abs(Math.sin(frame * Math.PI / 158)) : 0);
        }
        this.place(0, x, y - h / 2, d * FERRY_WIDTH, h);
        break;
      }
      case 'breaker': {
        const wave = power ? x : -d * (14.6 - warning * 1.6);
        const h = power ? 2.48 + bob * 0.08 : 1.7 * warning;
        for (const side of sides) {
          this.place(-2, d * (-11.34 + warning), 1.05 + side * 0.23, 0.68, 0.2, warning, -d * side * 0.79, 0x126caf);
        }
        this.place(6, wave, h / 2, d * 3.15, h, power || warning);
        break;
      }
      case 'thunder': {
        const opacity = power || (age < 108 ? Math.min(1, warning * 5) : Math.max(0, 1 - (age - 127) / 18));
        this.target(x, warning, power, 2.5);
        this.place(7, x, y / 2, 2.86, y, power * Math.min(1, (127 - age) / 10));
        this.place(1, x, y + 0.09 * bob, 2.82, 2.29, opacity);
        break;
      }
      case 'pendulum':
        for (const width of [0.23, 0.115, 0.04]) {
          this.place(-2, x / 2, (y + BOB_PIVOT) / 2, width, BOB_LENGTH, 1, angle,
            width > 0.2 ? 0x491c3a : width > 0.1 ? 0xe5902b : 0xffef92);
        }
        for (let i = 1; i <= 4; i++) {
          const a = -0.89 * Math.cos(Math.PI * (frame - 3 * i) / 146);
          this.place(-1, BOB_LENGTH * Math.sin(a), BOB_PIVOT - BOB_LENGTH * Math.cos(a),
            1.55 - i * 0.21, 1.55 - i * 0.21, motion ? (5 - i) * 0.105 : 0, 0, 0xffee97);
        }
        this.place(2, x - 0.16 * Math.sin(angle), y + 0.16 * Math.cos(angle), 1.96, 2.32, 1, angle);
        break;
      case 'fountain':
        this.place(-1, x, 0.12, 2.2, 0.38, warning || power, 0, 0x4cf3ff);
        this.place(8, x, 2.4 * power, 2.78, 4.8 * power, power);
        this.place(3, x, 0.21, 1.78, 1.47, power || (age < 77 ? Math.min(1, warning * 5) : Math.max(0, 1 - (age - 137) / 20)));
        break;
      case 'honey':
        this.place(4, x, y, -d * 2.32, 2.19, Math.min(1, (240 - age) / 35, age / 20), bob * 0.055);
        for (let i = 0; i < 3; i++) {
          const a = t / 45 + i * tau / 3;
          this.place(-2, target + Math.sin(a) * 0.81, this.event.heartY + Math.cos(a) * 0.73,
            0.11, 0.11, this.event.hasHeart ? 0.96 : 0, 0.785, 0xffec84);
        }
        this.place(5, target, this.event.heartY, 1.12, 1.14, this.event.hasHeart ? 1 : 0, bob * 0.09);
        break;
      case 'gates':
        for (const side of sides) {
          this.place(9, side * x, y, 2.55, 2.53, 1, side * t / 145);
          for (const wing of sides) {
            this.place(-2, side * x + wing * 0.19, y + bob * 0.12, 0.21, 0.67, 1, -wing * 0.79, 0xffdf63);
          }
        }
        break;
      case 'comets':
        this.target(target, warning, power, 1.85);
        this.place(10, x - 0.59 * d, y + 0.56, 2.98 * d, 2.71, power);
        break;
      case 'eclipse': {
        const size = power ? 2 + power * 1.15 : 1.65 + warning * 0.35;
        for (let i = 0; i < 3; i++) {
          const r = 1 - ((t / 100 + i / 3) % 1);
          this.place(-1, x, y, PULL_RADIUS * r * 2, PULL_RADIUS * r * 2,
            power * 0.19 * Math.sin(r * Math.PI), 0, 0xd7caff);
        }
        this.place(11, x, y, size, size, power || warning, t / 49);
        break;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const part of this.parts) {
      part.removeFromParent();
      part.geometry.dispose();
      part.material.dispose();
    }
    this.texture.dispose();
  }
}
