import type { EventBus } from '../core/events';
import type { WeaponDef } from '../data/types';
import type { ProjectileThreat } from '../entities/Projectile';
import type { FxDirector } from '../render/fx/FxDirector';
import { blankSpec, Shape, type FxSpec } from '../render/fx/FxField';
import { fxTime } from '../render/fx/fxClock';

// Extra strokes for the close-up, drawn in the fight's existing ink layers.
export function weaponEffects(weapon: WeaponDef | 'shade', fx: FxDirector, bus: EventBus) {
  const { id, color } = weapon === 'shade' ? { id: weapon, color: 0xd363ff } : weapon;
  const ink = (shape: Shape, x: number, y: number, w: number, h: number, life: number,
    style: Partial<FxSpec>, front = false) => {
    const field = front ? fx.front : fx.back;
    field.spawn({
      ...blankSpec(), shape, x, y, w0: w, h0: h, w1: w, h1: h, color, life, white: 0, ...style,
    }, fxTime());
  };
  let lastStrike = -1;
  const hit = bus.on('hit', ({ victimPos: { x, y }, pos, dir, launched }) => {
    // A blade and its wave can land together. Draw one accent on that frame.
    if (lastStrike === fxTime()) return;
    lastStrike = fxTime();
    if (weapon === 'shade') {
      const sign = Math.sign(dir.x);
      const span = launched ? 3.8 : 2;
      for (const edge of launched ? [1, -1] : [1]) {
        ink(Shape.Trail, pos.x, pos.y, .38, .14, launched ? .19 : .09, {
          rot: sign * edge * .59, color: 0xffe6fb, color2: color, w1: span, h1: .018,
        }, true);
      }
      if (launched) {
        ink(Shape.Star, pos.x, pos.y, .58, .58, .22, {
          param: 4, color: 0xfffbcc, color2: 0xff60b3, w1: 1.6, h1: 1.6,
        }, true);
        for (let i = 0; i < 18; i++) {
          const a = i * 2.4;
          ink(Shape.Spark, pos.x, pos.y, .31, .12, .43, {
            vx: sign * 3 + Math.cos(a) * 5, vy: 2 + Math.sin(a) * 5, gravity: 11,
            color: i % 3 ? 0xff75dd : 0xffdb98, w1: .02, h1: .01,
          }, true);
        }
      }
      return;
    }
    if (id === 'thunderHammer' || id === 'lightningStaff') {
      // Forks break out from the column on the same frame the opponent takes the hit.
      ink(Shape.Beam, x, y + 1.8, 1.2, 5, .35, { color: 0xffdc46 });
      for (const side of [-1, 1]) {
        let last = pos.x;
        for (let i = 0; i < 8; i++) {
          const dx = side * (i % 2 ? -.23 : .36) + .11 * Math.sin(3.8 * i + side);
          ink(Shape.Trail, last + dx / 2, pos.y + (i + .5) * .36, Math.hypot(dx, .36) + .19, .16,
            .23, { rot: Math.atan2(.36, dx), color: 0xffef65 }, true);
          last += dx;
        }
      }
    }
    if (weapon.ability.freezeTime) {
      for (let i = -3; i <= 3; i++) {
        const h = y * (i % 2 ? 1.9 : 2.65);
        ink(Shape.Debris, x + i * .24, h * .35, .08, .05, .93, {
          rot: -i * .17, w1: .54, h1: h, color: i % 2 ? 0x44bfff : 0x83fff9, color2: 0x436acf,
        });
        ink(Shape.Spark, x + i * .24, y * .3, .39, .12, .68, {
          vx: i * .44, vy: 3.9 - Math.abs(i) * .56, gravity: 3, w1: .1, h1: .04, color: 0xcfffff,
        }, true);
      }
    }
  });
  const burst = bus.on('explosion', ({ pos: { x, y }, radius }) => {
    const span = radius * 1.7;
    ink(Shape.Jagged, x, y, .5, .5, .37, {
      color: id === 'blackHoleOrb' ? 0xd490ff : id === 'stickyBomb' ? 0xff98db : 0xffd139,
      color2: color, w1: span, h1: span, param: 17, seed: .4,
    });
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const k = i % 2 ? 5 : 8;
      ink(Shape.Spark, x, y, .95, .16, .42, {
        vx: Math.cos(a) * k, vy: Math.sin(a) * k, gravity: 7, color: i % 3 ? color : 0xfff9d4, w1: .2, h1: .04,
      }, true);
    }
  });
  return {
    flight(shots: readonly ProjectileThreat[], frame: number) {
      for (const { x, y, vx, vy } of shots) {
        if (id === 'blackHoleOrb' && frame % 6 === 0) {
          for (const sign of [-1, 1]) {
            ink(Shape.Arc, x, y, 2.8, 1.44, .36, {
              rot: frame * .13 + sign * Math.PI * .5, extra: .79, param: 4.7,
              color: 0xb68aff, color2: 0x5212ae, w1: .64, h1: .36,
            });
          }
        }
        if (id === 'fireWave' || id === 'magmaCannon' || id === 'rocketLauncher') {
          const flame = id === 'fireWave';
          const size = flame ? 1.12 : .47;
          const angle = Math.atan2(vy, vx);
          const offset = flame ? .12 : .48;
          ink(flame ? Shape.Trail : Shape.Star, x - offset * Math.cos(angle), y - offset * Math.sin(angle), size * 1.55, size, .29, {
            vx: -2, vy: 2.4 * Math.sin(frame * 1.92), w1: .45, h1: .1, param: 7, seed: frame * .34,
            color: frame % 2 ? 0xff7126 : 0xffcc31, color2: 0xdf3130,
          }, flame);
        }
      }
    },
    dispose() { hit(); burst(); },
  };
}
