import { BOSSES } from '../data/enemies';
import type { LevelDef } from '../data/types';
import type { BossArrival } from './bossArrival';
import { islandForLevel, mapFor } from './campaignMap';
import { bossPortrait } from './portraits';

const ink = '#20143c', gold = '#ffcf42', light = '#fffbe0', mint = '#5fffd5';
const turn = Math.PI * 2;
const clamp = (n: number) => Math.min(1, Math.max(0, n));
function ease(time: number, start: number, length: number) {
  const t = clamp((time - start) / length);
  return t * t * (3 - 2 * t);
}
function pop(t: number) {
  const u = clamp(t) - 1;
  return 1 + u * u * (2.65 * u + 1.65);
}

function picture(src: string) {
  const image = new Image();
  image.decoding = 'sync';
  image.src = src;
  return image;
}

function island(level: LevelDef) {
  const { picture: art } = islandForLevel(level, mapFor(level.id, false));
  return picture(import.meta.env.BASE_URL + 'menus/map/island-' + art + '.webp');
}

/** Draw in a 1000 by 560 frame with its origin at the middle of the journey. */
export class VictoryRoad {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly portrait: HTMLImageElement;
  private readonly start: HTMLImageElement;
  private readonly end?: HTMLImageElement;

  constructor(private canvas: HTMLCanvasElement, private arrival: BossArrival) {
    this.ctx = canvas.getContext('2d')!;
    canvas.setAttribute('aria-hidden', 'true');
    this.portrait = picture(bossPortrait(arrival.bossId));
    this.start = island(arrival.from);
    if (arrival.next) this.end = island(arrival.next);
  }

  draw(t: number) {
    const c = this.ctx;
    const { canvas, arrival } = this;
    const ratio = Math.min(2, devicePixelRatio);
    const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const unit = Math.min(w / 1000, h / 560);
    c.resetTransform();
    c.clearRect(0, 0, w, h);
    c.translate(w / 2, h * 0.47);
    c.scale(unit, unit);
    c.lineCap = c.lineJoin = 'round';

    const travel = this.end ? ease(t, 1.26, 0.87) : 0;
    const opened = ease(t, 2.68, 0.21);
    const focus = 205 * opened * travel;
    c.save();
    c.translate(focus, -18);
    c.rotate(0.11 * t);
    const glow = c.createRadialGradient(0, 0, 4, 0, 0, 500);
    glow.addColorStop(0, '#fffadcdf');
    glow.addColorStop(0.32, '#ffed9970');
    glow.addColorStop(1, '#ffeaa000');
    c.fillStyle = glow;
    c.fillRect(-500, -500, 1000, 1000);
    for (let i = 0; i < 18; i++) {
      c.rotate(turn / 18);
      c.fill(new Path2D('M0 0 L490 -32 L490 38 Z'));
    }
    c.restore();

    if (this.end && travel > 0) {
      this.land(this.start, -205, travel, 1);
      this.land(this.end, 205, travel, 0.57 + 0.43 * opened);
      this.bridge(t, travel);
      this.destination(t, travel, opened);
    }
    const final = arrival.reward === 'complete' ? ease(t, 1.65, 0.68) : 0;
    const size = pop(t / 0.46) * (1 - travel * 0.54 - 0.24 * final);
    this.medal(-205 * travel, -18 - 24 * travel + 21 * final, size, t);
    if (final) {
      for (let i = 0; i < BOSSES.length; i++) {
        const a = (i / (BOSSES.length - 1) - 0.5) * 2.72;
        const p = pop((t - 1.86 - i * 0.14) / 0.39);
        this.star(254 * Math.sin(a), 73 - 206 * Math.cos(a), 28 * p, gold);
      }
    }
    this.burst(t - 0.31, 0, -18, 143);
    if (this.end || final) this.burst(t - 2.75, focus, -30, this.end ? 70 : 115);
  }

  private shape(path: Path2D, color: string, line = 0) {
    const c = this.ctx;
    c.fillStyle = color;
    c.fill(path);
    if (line) {
      c.strokeStyle = ink;
      c.lineWidth = line;
      c.stroke(path);
    }
  }

  private disc(x: number, y: number, r: number, color: string, line = 0) {
    const path = new Path2D();
    path.arc(x, y, r, 0, turn);
    this.shape(path, color, line);
  }

  private star(x: number, y: number, size: number, color: string) {
    if (size <= 0) return;
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    c.scale(size / 28, size / 28);
    this.shape(new Path2D('M0 -28 L9 -10 L28 -7 L14 7 L17 26 L0 17 L-17 26 L-14 7 L-28 -7 L-9 -10Z'), color, 3.8);
    this.disc(-4, -6, 3, light);
    c.restore();
  }

  private medal(x: number, y: number, scale: number, t: number) {
    if (!scale) return;
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side * pop((t - 0.14) / 0.42), 1);
      for (let i = 2; i >= 0; i--) {
        c.save();
        c.translate(85, i * 36 - 40);
        c.scale(1 - i * 0.16, 1);
        this.shape(new Path2D('M0 0 Q120 10 203 -46 Q179 39 63 53 L0 50 Z'), i === 0 ? light : gold, 8);
        c.restore();
      }
      c.restore();
    }
    this.disc(0, 7, 126, '#c16b32', 9);
    this.disc(0, 0, 126, gold, 7);
    this.disc(0, 0, 116, light);
    this.disc(0, 0, 106, '#5441ae', 6);
    c.save();
    c.beginPath();
    c.arc(0, 0, 104, 0, turn);
    c.clip();
    // The larger rigs are photographed from the waist up. Frame their faces in the medal.
    const id = this.arrival.bossId;
    const zoom = id === 'lavaGolem' || id === 'giantGhost' ? 1.55 : id === 'skeletonKing' ? 1.22 : 1;
    c.scale(zoom, zoom);
    if (this.portrait.naturalWidth) c.drawImage(this.portrait, -108, -105, 216, 216);
    else this.star(0, 0, 48, gold);
    c.restore();
    const stamp = pop((t - 0.38) / 0.33);
    if (stamp) {
      c.translate(86, 80);
      c.scale(stamp, stamp);
      this.disc(0, 0, 45, '#3cdd91', 8);
      this.shape(new Path2D('M-30 -2 L-17 -14 L-6 -3 L19 -28 L32 -15 L-6 24Z'), light, 5);
    }
    c.restore();
  }

  private land(art: HTMLImageElement, x: number, p: number, brightness: number) {
    if (!art.naturalWidth) return;
    const c = this.ctx;
    c.save();
    c.globalAlpha = p * brightness;
    c.drawImage(art, x - 168, -117 + (1 - p) * 65, 336, 336);
    c.restore();
  }

  private bridge(t: number, alpha: number) {
    const c = this.ctx;
    const progress = ease(t, 1.93, 0.82);
    c.save();
    c.globalAlpha = alpha;
    for (let j = 0; j <= 30; j++) {
      const u = j / 30;
      const active = u <= progress;
      this.disc(410 * u - 205, -42 - 246 * u * (1 - u), active ? 6 : 4, active ? gold : light, 2);
    }
    if (progress > 0 && progress < 1) {
      this.star(410 * progress - 205, -42 - 246 * progress * (1 - progress), 24, gold);
    }
    c.restore();
  }

  private destination(t: number, travel: number, opened: number) {
    const c = this.ctx;
    c.save();
    c.translate(205, -42);
    const s = travel * (1 + 0.25 * Math.sin(opened * Math.PI));
    c.scale(s, s);
    this.disc(0, 5, 58, ink, 5);
    this.disc(0, 0, 58, opened ? gold : '#56497d', 6);
    this.disc(0, 0, 49, opened ? '#fff7b7' : '#2d2357');
    if (opened) {
      c.fillStyle = ink;
      c.font = 'italic 900 72px "Barlow Condensed", sans-serif';
      c.textAlign = 'center';
      c.fillText(String(this.arrival.destination), 0, 24);
    }
    if (opened < 1) {
      c.globalAlpha = 1 - opened;
      c.translate(36 * opened, -84 * opened);
      c.rotate(opened * 0.85 + Math.sin(48 * t) * 0.09 * ease(t, 2.4, 0.29));
      c.lineWidth = 10;
      c.strokeStyle = light;
      c.stroke(new Path2D('M-16 -6 V-18 A16 16 0 0 1 16 -18 V-6'));
      this.shape(new Path2D('M-27 -8 H27 V31 H-27Z'), gold, 5);
      this.disc(0, 8, 7, ink);
      c.fillStyle = ink;
      c.fillRect(-4, 10, 8, 12);
    }
    c.restore();
  }

  private burst(age: number, x: number, y: number, radius: number) {
    if (age < 0 || age > 1.72) return;
    const c = this.ctx;
    c.save();
    for (let i = 0; i < 52; i++) {
      const p = clamp(age / (1.05 + (i % 7) * 0.11));
      const a = i * 2.4;
      const d = radius + (1 - (1 - p) ** 3) * (118 + (i * 47) % 263);
      const dx = x + Math.cos(a) * d, dy = y + Math.sin(a) * d * 0.72 + p * p * 175;
      c.globalAlpha = 1 - ease(p, 0.56, 0.44);
      if (i % 5 === 0) this.star(dx, dy, 11, gold);
      else {
        c.save();
        c.translate(dx, dy);
        c.rotate(a + age * 7);
        c.fillStyle = [mint, light, gold, '#ff7ca5'][i % 4]!;
        c.fillRect(-4, -7, 8, 13 * Math.cos(i + p * 9));
        c.restore();
      }
    }
    c.restore();
  }
}
