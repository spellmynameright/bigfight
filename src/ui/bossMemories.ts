import type { BossId } from '../data/types';
import type { Shot } from './bossStories';
import { el } from './dom';

const ink = '#231c44',
  plum = '#4a3264',
  rose = '#f15c70';
const paper = '#fff3c6',
  gold = '#ffbd44',
  mint = '#51dbc3',
  blue = '#278eb7';
const sin = Math.sin,
  cos = Math.cos;
const ramp = (t: number) => Math.max(0, Math.min(1, t));
const skies: Record<BossId, [string, string]> = {
  skeletonKing: ['#34235f', '#ed87ad'],
  giantGhost: ['#143453', '#56dac5'],
  giantEagle: ['#5153ac', '#ffd1a7'],
  lavaGolem: ['#813559', '#ffcf74'],
  galeCrab: ['#435db2', '#ffc8ad'],
  bellBloom: ['#74396f', '#ffc7a5'],
  orbitOwl: ['#151641', '#9775ee'],
};

/** A cut back to the same place after the boss acts. All coordinates are in
 * the picture's plane. Keep the action inside the central 860 by 315. */
export class MemoryStage {
  private readonly canvas: HTMLCanvasElement;
  private readonly c: CanvasRenderingContext2D;
  private t = 0;
  private saved = false;
  private painted?: Shot;

  constructor(
    root: HTMLElement,
    private id: BossId,
  ) {
    this.canvas = el('canvas', 'bf-encore-memory', root);
    this.canvas.setAttribute('aria-hidden', 'true');
    this.c = this.canvas.getContext('2d')!;
  }

  draw(shot: Shot, age: number, calm: boolean, reveal = 1) {
    const canvas = this.canvas;
    const hidden = shot !== 'then' && shot !== 'now';
    if (canvas.hidden !== hidden) canvas.hidden = hidden;
    if (hidden) return;
    // Match the map iris, using an ellipse so the art fills wide phones too.
    const radius = 112 * reveal;
    canvas.style.maskImage = reveal >= 1 ? 'none'
      : `radial-gradient(ellipse farthest-corner, black ${radius - 12}%, transparent ${radius}%)`;
    this.saved = shot === 'now';
    this.t = calm ? 2.4 : age;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * ratio),
      h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (calm && this.painted === shot && canvas.width === w && canvas.height === h) return;
    this.painted = shot;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const c = this.c;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const sky = c.createLinearGradient(0, 0, 0, h * 0.78);
    const [top, bottom] = skies[this.id];
    sky.addColorStop(0, this.saved ? top : '#141337');
    sky.addColorStop(0.65, this.saved ? bottom : '#594780');
    sky.addColorStop(1, this.saved ? gold : '#a67295');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    c.save();
    const scale = Math.min(w / 970, h / 560) * (1 + 0.042 * ramp(this.t / 4));
    c.translate(w / 2, h * (w < h ? 0.51 : 0.435));
    c.scale(scale, scale);
    c.lineCap = c.lineJoin = 'round';
    this.skyline();
    this[this.id]();
    c.restore();
    const edge = c.createLinearGradient(0, 0, 0, h);
    edge.addColorStop(0, '#100c30a1');
    edge.addColorStop(0.25, '#100c3000');
    edge.addColorStop(0.61, '#100c3000');
    edge.addColorStop(0.96, '#100c30ec');
    c.fillStyle = edge;
    c.fillRect(0, 0, w, h);
  }

  private local(x: number, y: number, angle: number, size: number, draw: () => void) {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(size, size);
    draw();
    c.restore();
  }

  private paint(path: Path2D, color: string, border: number) {
    const c = this.c;
    c.fillStyle = color;
    c.fill(path);
    if (border) {
      c.strokeStyle = ink;
      c.lineWidth = border;
      c.stroke(path);
    }
  }

  private shape(d: string, color: string, border = 4) {
    this.paint(new Path2D(d), color, border);
  }

  private oval(x: number, y: number, rx: number, ry: number, color: string, border = 0) {
    const path = new Path2D();
    path.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    this.paint(path, color, border);
  }

  private line(d: string, color: string, width: number) {
    this.c.strokeStyle = color;
    this.c.lineWidth = width;
    this.c.stroke(new Path2D(d));
  }

  private gleam(x: number, y: number, r: number) {
    const g = this.c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, '#fff6a2cc');
    g.addColorStop(1, '#ffcd5800');
    this.c.fillStyle = g;
    this.c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  private star(x: number, y: number, size: number, color = paper) {
    this.local(x, y, 0, size, () =>
      this.shape('M0 -1 Q.14 -.15 .8 0 Q.12 .14 0 1 Q-.14 .14 -.8 0 Q-.13 -.13 0 -1', color, 0),
    );
  }

  private skyline() {
    const { saved, t } = this;
    if (this.id !== 'orbitOwl' || saved) {
      for (let i = 0; i < 55; i++) {
        this.star(580 * sin(i * 4.73), -225 + ((i * 79) % 244), 2.7 + 2.3 * sin(t * 3 + i));
      }
    }
    const x = this.id === 'giantGhost' ? -260 : 268;
    this.gleam(x, -87, 156);
    this.oval(x, -87, 63, 63, saved ? '#fff4bd' : '#c896c2');
    if (!saved) this.oval(x - 19, -99, 58, 58, '#423362');
    for (let i = 0; i < 8; i++) {
      this.local(i * 187 - 710 + 9 * t, -95 + 36 * sin(i * 4), 0, 0.58 + 0.45 * (i % 2), () => {
        this.shape(
          'M-150 12 Q-130 5 -94 4 Q-84 -14 -54 -9 Q-8 -70 29 -14 Q67 -25 76 2 L166 12Z',
          saved ? '#fff8df5c' : '#29215399',
          0,
        );
      });
    }
    for (let j = 0; j < 2; j++) {
      for (let i = -6; i <= 6; i++) {
        const px = i * 134 + j * 57 - (j + 1) * t * 2.2;
        const y = 45 - 59 * cos(i * 8 + j) + j * 45;
        this.local(px, y, 0, 1, () => {
          this.shape('M-168 203 L-38 19 L-21 26 L0 0 L46 73 L66 70 L173 232Z', j ? '#45305e' : '#614476', 0);
          this.shape('M-38 19 L-21 26 L0 0 L22 35 L1 28 L-18 44Z', '#fff4fc4d', 0);
        });
      }
    }
    for (let i = -13; i <= 13; i++) {
      this.local(i * 58, 116 + 21 * sin(i * 23), 0, 0.82 + 0.19 * cos(4 * i), () => {
        this.shape('M-35 65 V-12 L0 -39 L35 -12 V65Z', plum);
        this.shape('M-44 -6 L0 -50 L44 -6 L0 -32Z', ink);
        const lit = saved && t * 10 + 3 > Math.abs(i);
        if (lit) this.gleam(0, 7, 38);
        for (const dx of [-13, 13]) this.oval(dx, 7, 6, 9, lit ? paper : ink);
      });
    }
    this.shape('M-1300 182 Q-290 121 0 161 T1300 157 V1600 H-1300Z', ink, 0);
  }

  private skeletonKing() {
    const { t, saved } = this;
    for (let i = -2; i <= 2; i++) {
      const a = t * 4.19 + i * (saved ? 0.38 : 1.3);
      const dancing = saved || i === 0;
      const jump = dancing ? 40 * Math.max(0, sin(a)) : 6 * sin(11 * t + i);
      this.local(i * 149, 48 - jump, dancing ? 0.29 * sin(a) : -0.12 * i, i ? 0.8 : 1, () => {
        this.line('M0 12 V70 M-20 93 L0 63 L25 94 M-37 52 L0 24 L36 52', ink, 19);
        this.line('M0 12 V70 M-20 93 L0 63 L25 94 M-37 52 L0 24 L36 52', paper, 9);
        for (let j = 0; j < 3; j++) this.oval(0, 32 + j * 11, 17 - j * 2, 4, paper);
        this.shape('M-29 5 C-90 -7 -50 -86 4 -74 C68 -77 71 -3 30 6 L24 23 H-24Z', paper, 6);
        for (const x of [-20, 20]) {
          if (dancing) this.oval(x, -27, 13, 17, ink);
          else this.line(`M${x - 11} -22 q11 -16 22 0`, ink, 8);
        }
        if (!dancing) this.oval(0, -3, 11, 7 + 4 * sin(11 * t + i), ink);
        this.line('M-12 22V12 M0 22V12 M12 22V12', ink, 4);
        if (!i && !saved) this.shape('M-39 -70 L-49 -109 L-19 -88 L0 -121 L18 -88 L47 -109 L38 -70Z', gold);
        if (saved && i % 2) {
          this.shape('M-39 37 H39 L30 88 H-30Z', rose);
          this.oval(0, 36, 40, 9, gold, 4);
        }
      });
    }
    for (let i = -2; i <= 2; i++) {
      const p = t * (saved ? 4.19 : 10) + (saved ? 0.4 : 1.7) * i;
      this.local(i * 158 + 29, -92 + 23 * sin(p), 0.26 * cos(p), 0.94, () => {
        for (const s of [-1, 1])
          this.local(s * 9, 0, s * 0.61 * sin(p), 1, () => {
            this.c.scale(s, 1);
            this.shape('M0 0 Q12 -31 54 -21 Q37 -11 43 8 Q23 2 17 17Z', plum);
          });
        this.shape('M-14 -2 L-15 -27 L-4 -16 L5 -16 L15 -27 L14 5 Q0 30 -14 5Z', ink);
        this.oval(-6, -6, 3, 4, gold);
        this.oval(6, -6, 3, 4, gold);
        this.line('M-4 2 Q0 8 5 2', paper, 3);
      });
    }
  }

  private giantGhost() {
    const { t, saved } = this;
    const x = saved ? -240 + 351 * ramp(t / 2.1) : 132 * sin(t * 2);
    this.shape('M-1200 112 Q0 84 1200 112 V1000 H-1200Z', blue);
    this.local(285, 93, 0, 1, () => {
      this.shape('M-89 18 L-30 -6 L61 -21 L119 25Z', ink);
      this.shape('M-44 0 L-24 -156 H24 L44 0Z', paper, 6);
      this.shape('M-37 -49 L-31 -96 L26 -121 L31 -75Z', rose);
      this.shape('M-35 -159 V-205 H35 V-159Z', saved ? paper : plum);
      this.shape('M-51 -204 L0 -241 L51 -204Z', rose);
      if (saved) {
        this.gleam(0, -179, 106);
        this.shape('M-10 -182 L-910 -120 L-910 188Z', '#fff9c54d', 0);
      }
    });
    this.local(x, 89 + 7 * sin(4 * t), 0.06 * sin(t * 4), 1, () => {
      this.shape('M-145 -47 Q-65 -24 154 -61 L112 1 Q15 32 -112 3Z', rose, 7);
      this.line('M-135 -30 Q-10 -8 143 -45', gold, 8);
      for (let i = -2; i <= 2; i++) this.oval(i * 43, -9, 8, 8, saved ? gold : blue, 4);
      this.line('M-58 -41 V-184', ink, 8);
      this.shape('M-53 -178 Q9 -159 41 -180 L26 -158 L48 -137 Q1 -116 -53 -137Z', mint);
      for (let i = 0; i < 3; i++) {
        const land = saved ? ramp((t - 1.56 - (2 - i) * 0.42) * 1.46) : 0;
        const start = -36 + i * 54;
        this.local(
          start + (149 + i * 53 - start) * land,
          -70 + 49 * land - 260 * land * (1 - land) + 6 * sin(4 * t + i),
          0,
          0.65,
          () => this.ghost(saved),
        );
      }
      this.oval(-102, -79, 16, 26, saved ? paper : plum, 5);
      if (saved) this.gleam(-102, -80, 70);
    });
    for (let i = 0; i < 19; i++) this.oval(480 * sin(i * 47) + 12 * t, 129 + i * 5, 20 + 20 * cos(i), 3, mint);
    if (!saved)
      for (let i = 0; i < 19; i++) this.oval(450 * cos(i * 74 + 0.28 * t), i * 19 - 145, 188, 33, '#b3cdec54');
  }

  private giantEagle() {
    const { saved, t } = this;
    const eagleX = -527 + 315 * t;
    const eagleY = -99 + 8 * sin(t * 4);
    for (let i = 0; i < 92; i++) {
      const x = ((i * 211 + 56 * t) % 1220) - 610,
        y = ((i * 137 + 72 * t) % 450) - 230;
      if (Math.hypot(x - 268, y + 87) > 79) this.oval(x, y, 1 + (i % 4), 1 + (i % 4), paper);
    }
    const quilts: (() => void)[] = [];
    let carried = 0;
    for (let i = -2; i <= 2; i++) {
      const x = i * 159,
        size = i % 2 ? 0.84 : 1;
      const arrival = (x + 527) / 315;
      const progress = ramp((t - arrival + 0.27) / 0.54);
      const home = saved ? progress : 1 - progress;
      const y = 67 + (home === 1 ? 0 : 3 * sin(37 * t + i));
      this.local(x, y, 0, size, () => {
        this.shape('M-36 -9 L-58 58 Q0 95 58 58 L32 -9Z', blue);
        this.oval(0, -23, 51, 49, i % 2 ? gold : paper, 6);
        for (const dx of [-17, 17]) this.oval(dx, -20, 5, 9, ink);
        this.line(home === 1 ? 'M-10 -3 Q0 10 10 -3' : 'M-8 1 L-4 -3 L0 1 L5 -3 L9 1', ink, 4);
      });
      const stack = carried * 6;
      carried += 1 - home;
      const qx = x * home + (eagleX - 4 + stack * 0.3) * (1 - home) + (saved ? -1 : 1) * 298 * home * (1 - home);
      const qy = y * home + (eagleY + 23 + stack) * (1 - home);
      quilts.push(() =>
        this.local(qx, qy, 0.18 * sin(5 * t + i) * home * (1 - home), 0.42 + (size - 0.42) * home, () => {
          this.shape('M-62 7 Q0 31 62 7 L69 67 Q0 93 -69 67Z', i % 2 ? mint : rose);
          for (let j = -2; j <= 2; j++) this.star(j * 25, 45, 12);
          this.line('M-61 14 Q0 37 61 14', paper, 7);
        }),
      );
    }
    for (const draw of quilts.reverse()) draw();
    this.local(eagleX, eagleY, -0.06, 0.88, () => {
      for (const side of [-1, 1]) {
        this.local(side * 32, 0, side * 0.39 * sin(t * 8), 1, () => {
          this.c.scale(side, 1);
          this.shape('M0 -15 L117 -68 Q114 -36 90 -29 L102 -28 Q91 -6 62 -2 Q51 18 0 20Z', '#637b9c');
          this.line('M13 -4 L86 -36 M17 5 L74 -17', '#e8effc', 5);
        });
        this.oval(16 * side, 40, 9, 10, gold, 3);
      }
      this.shape(
        'M-36 -5 L-37 -44 L-18 -31 L-10 -54 L4 -36 L31 -51 L26 -25 Q52 10 17 30 L0 40 L-18 31 Q-36 22 -36 -5Z',
        '#f4f7ff',
        5,
      );
      this.shape('M-16 6 L15 6 L0 30Z', gold);
      for (const dx of [-13, 13]) this.oval(dx, -6, 5, 7, ink);
      if (!saved) this.line('M-22 -20 L-7 -14 M7 -14 L22 -20', ink, 5);
      else {
        this.local(-3, -45, -0.28 + 0.12 * sin(8 * t), 1, () => {
          this.shape('M-9 -32 H11 V-2 Q11 9 0 9 H-20 A9 9 0 0 1 -20 -9 H-9Z', rose, 4);
          this.shape('M-13 -38 H15 V-27 H-13Z', paper, 3);
          this.oval(-22, 0, 5, 7, paper);
        });
      }
    });
  }

  private lavaGolem() {
    const { saved, t } = this;
    this.shape('M-900 168 Q-230 35 50 78 Q260 58 900 135 V700 H-900Z', saved ? '#256456' : '#642e4b');
    for (let i = -6; i <= 6; i++) {
      const x = i * 80;
      const p = ramp(t * 1.15 - (i + 6) * 0.13);
      const height = 167 + 29 * sin(4 * i);
      this.local(x, 127 + 14 * cos(3 * i), 0.06 * sin(t * 3 + i), saved ? 0.09 + 0.91 * p : 1 - 0.77 * p, () => {
        this.line('M0 0 V-' + height, ink, 15);
        this.line('M0 0 V-' + height, mint, 8);
        this.shape('M0 -22 Q-42 -30 -50 -81 Q-7 -67 0 -22 M0 -49 Q21 -108 56 -96 Q45 -63 0 -49', mint);
        this.oval(0, -height, 19, 42, gold, 4);
        for (let j = -1; j <= 1; j++) for (let k = -2; k <= 2; k++) this.oval(j * 9, -height + k * 12, 3, 4, paper);
      });
      if (!saved && p > 0)
        this.local(x, 127 - height - 332 * p * (1 - p) + height * p, 4 * p, 1, () => {
          for (let j = 0; j < 5; j++) this.oval(20 * cos(j * 1.25), 20 * sin(j * 1.25), 23, 22, paper, 2);
          this.oval(0, 0, 23, 23, paper);
        });
    }
    if (saved)
      this.local(330 - 116 * t, -100, 0.13 + 0.055 * sin(3 * t), 1, () => {
        this.shape('M1600 -45 H105 L55 -28 L58 22 L1600 55Z', plum, 7);
        this.line('M134 -28 L177 7 L210 -21 L259 4', rose, 10);
        for (let j = 0; j < 3; j++) this.oval(98, -23 + 21 * j, 33, 14, plum, 4);
        this.shape('M-47 -24 H47 V41 H-47 L-48 15 L-119 2 L-116 -25 L-47 -8Z', blue, 6);
        this.line('M48 -13 Q122 5 48 30', ink, 9);
        this.star(0, 7, 22);
        for (let i = 0; i < 22; i++) {
          const p = (t + i / 9) % 1;
          this.oval(-119 - 36 * p - 24 * sin(i) * p, -4 + 155 * p * p, 4, 7, mint);
        }
      });
  }

  private galeCrab() {
    const { saved, t } = this;
    for (let i = -3; i <= 3; i++) {
      const p = ramp((t - 0.12 * (i + 3)) * 0.8);
      const x = i * 136 + 18 * sin(2 * t + i);
      const y = saved ? 80 - (137 + 64 * cos(i * 4)) * p : -123 + 254 * p * p;
      const wind = 0.18 * sin(4 * t + i);
      if (saved) this.line(`M${x} ${y} q-47 127 34 319`, paper, 3);
      this.local(x, y, wind + (saved ? 0 : p * 5), i ? 0.77 : 1.24, () => {
        this.shape('M0 -71 L61 -4 L0 80 L-61 -4Z', i % 2 ? mint : rose, 6);
        this.shape('M-61 -4 L0 -71 V-4 H61 L0 80 V-4Z', gold, 2);
        this.line('M0 -68 V77 M-59 -4 H59', ink, 3);
        this.line('M0 80 Q21 99 4 117', ink, 4);
        this.shape('M5 117 l-17 -10 v20 l34 -20 v20Z', rose, 3);
        if (!i) {
          this.oval(0, 0, 27, 20, rose, 3);
          for (const side of [-1, 1]) {
            this.oval(side * 11, -12, 8, 10, paper, 2);
            this.oval(side * 10, -13, 4, 5, ink);
          }
          this.line('M-9 6 Q0 14 11 4', ink, 3);
        }
      });
    }
  }

  private bellBloom() {
    const { t, saved } = this;
    for (let i = -4; i <= 4; i++) {
      const x = i * 111,
        y = 12 + 36 * cos(i * 5);
      const p = saved ? ramp((t - 0.16 * Math.abs(i)) * 1.2) : 0;
      this.local(x, y, (saved ? 0.1 : 0.035) * sin(6 * t + i), i % 2 ? 0.74 : 1, () => {
        this.line('M0 0 V200', ink, 17);
        this.line('M0 0 V200', mint, 8);
        this.shape('M0 135 Q-64 122 -60 78 Q-4 86 0 135 M0 104 Q15 58 52 61 Q48 101 0 104', mint);
        for (let j = 0; j < 8; j++) {
          this.local(0, 0, (j * Math.PI) / 4, 1, () => this.oval(0, -31 - 19 * p, 20, 26, i % 2 ? paper : rose, 4));
        }
        this.oval(0, 0, 41, 41, gold, 5);
        for (const dx of [-16, 16]) {
          if (p > 0.45) this.oval(dx, -5, 5, 9, ink);
          else this.line(`M${dx - 7} -7 q7 7 14 0`, ink, 5);
        }
        this.line(p > 0.45 ? 'M-12 10 Q0 27 12 10' : 'M-9 20 Q0 9 9 20', ink, 4);
        if (saved)
          this.local(14 * sin(t * 5 + i), -60 - 63 * p, 0.16, p, () => {
            this.oval(0, 0, 13, 9, ink);
            this.line('M10 0 V-38 L27 -28', ink, 7);
          });
      });
    }
    if (!saved)
      for (let i = 0; i < 3; i++) {
        const p = (t + i / 3) % 1;
        this.line(`M${-180 - 630 * p} -200 Q0 ${-50 + 225 * p} ${180 + 630 * p} -200`, '#ffb896bb', 7 * (1 - p));
      }
  }

  private ghost(happy: boolean) {
    this.shape('M-40 18 Q-52 -58 0 -58 Q59 -58 47 14 L43 40 L21 30 L0 46 L-16 33 L-37 44Z', paper, 6);
    this.shape('M-40 18 Q8 29 47 6 L43 40 L21 30 L0 46 L-16 33 L-37 44Z', '#91dae8', 0);
    for (const x of [-16, 16]) this.oval(x, -15, 6, 10, ink);
    if (happy) this.line('M-11 -1 Q0 16 11 -1', ink, 5);
    else this.oval(0, 3, 6, 8, ink);
  }

  private orbitOwl() {
    const { saved, t } = this;
    this.shape('M-1300 48 L-220 86 L34 41 L1300 39 V900 H-1300Z', '#829dd4');
    this.shape(
      'M-1300 48 L-232 118 L-37 88 L140 100 L42 68 L1300 39 L1300 73 L207 127 L312 162 L-1300 193Z',
      '#c4eaff',
      0,
    );
    if (saved) {
      this.gleam(-64, -90, 146);
      this.star(-64, -90, 49 + 5 * sin(t * 5), gold);
      this.star(-64, -90, 31);
      for (let j = 0; j < 6; j++) {
        const x = (j < 3 ? -1 : 1) * (107 + (j % 3) * 92) - 64,
          y = 25 * cos(8 * j) - 91;
        this.star(x, y, 14 + 4 * sin(j + t * 4));
        this.line(`M-64 -90 L${x} ${y}`, '#fff9d455', 2);
      }
    }
    const group = saved ? 246 - 130 * t : 78 + 27 * sin(t * 3);
    for (let i = -1; i <= 1; i++) {
      this.local(i * 122 + group, 60 + 9 * sin(t * 4 + i), 0.12 * cos(t * 4 + i), i ? 0.75 : 1, () => {
        this.oval(0, 61, 48, 7, '#493d8c66');
        this.ghost(saved);
        this.shape('M-43 8 Q-1 22 48 5 L49 23 L116 17 L116 37 L36 27 Q0 38 -43 24Z', rose, 4);
      });
    }
  }
}
