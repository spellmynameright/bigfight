import { duels } from './originDuels';
import type { EventBus } from '../core/events';
import type { WeaponDef } from '../data/types';
import type { ProjectileThreat } from '../entities/Projectile';
import type { FxDirector } from '../render/fx/FxDirector';
import { blankSpec, Shape, type FxSpec } from '../render/fx/FxField';
import { fxTime } from '../render/fx/fxClock';

// Extra strokes for the close-up, drawn in the fight's existing ink layers.
export function weaponEffects(weapon: WeaponDef | string, fx: FxDirector, bus: EventBus) {
  const { id, color } = typeof weapon === 'string' ? { id: weapon, color: duels[weapon]!.color } : weapon;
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
          param: 4, color: 0xfffbcc, color2: 0xff60b3, w1: 1.19, h1: 1.19,
        });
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
    if (id === 'thunderHammer' || id === 'lightningStaff' || (id === 'volt' && launched)) {
      // Forks break out from the column on the same frame the opponent takes the hit.
      if (id === 'volt') ink(Shape.Beam, pos.x, pos.y + .95, .74, 3.1, .23, { color: 0xffdc46 });
      else ink(Shape.Beam, x, y + 1.8, 1.2, 5, .35, { color: 0xffdc46 });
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
    if (typeof weapon === 'string') {
      const side = Math.sign(dir.x);
      if (id === 'rex') {
        for (let i = -1; i <= 1; i++) ink(Shape.Trail, pos.x, pos.y + i * .19, .36, .09, .16,
          { rot: -.68 * side, w1: launched ? 2.9 : 1.6, h1: .015, color2: 0xfffc9a }, true);
      }
      if (!launched) return;
      if (id === 'grim' || id === 'titan') {
        ink(Shape.Ring, x, .08, .8, .25, .38, { w1: 6, h1: .7, color2: 0xffedac });
        for (let j = -4; j <= 4; j++) {
          ink(Shape.Debris, x + j * .22, .04, .24, .19, .63, {
            vx: j * .74, vy: 6 - Math.abs(j) + Math.sin(j * 3.6), gravity: 19, extra: j * 4,
            color: id === 'grim' ? 0xcf85ff : 0x8bdfff, w1: .04, h1: .02,
          });
        }
      }
      if (id === 'ace' || id === 'nova') {
        const nova = id === 'nova';
        ink(Shape.Star, pos.x, pos.y, .33, .33, .27,
          { param: nova ? 4 : 5, color: 0xfff5b6, color2: color, w1: 2.05, h1: 2.05 });
        for (const sign of [1, -1]) ink(Shape.Arc, pos.x, pos.y, 1, .6, .4,
          { w1: 4, h1: nova ? 1.03 : 2.8, rot: sign * .57, extra: .9, param: 4.5 });
      }
      if (id === 'blaze') {
        for (let j = 0; j < 13; j++) {
          ink(Shape.Spark, pos.x, pos.y, .74, .19, .48, {
            vx: side * (2 + j % 4), vy: 2 + 4 * Math.sin(j * 2.4), gravity: -2,
            color: j % 3 ? 0xff5e26 : 0xffdc58, w1: .03, h1: .01,
          }, j % 3 === 0);
        }
      }
    }
    if (typeof weapon === 'string' ? id === 'frost' : weapon.ability.freezeTime) {
      // Frost has 41 simulation ticks from impact to the bridge shot.
      // Dissolve the outer crystals first, then clear the center for the chick.
      const rescue = typeof weapon === 'string';
      for (let i = -3; i <= 3; i++) {
        const h = y * (i % 2 ? 1.9 : 2.65);
        const life = rescue ? .58 - .045 * Math.abs(i) : .93;
        ink(Shape.Debris, x + i * .24, h * .35, .08, .05, life, {
          rot: -i * .17, w1: .54, h1: h, color: i % 2 ? 0x44bfff : 0x83fff9, color2: 0x436acf,
        });
        ink(Shape.Spark, x + i * .24, y * .3, .39, .12, rescue ? .52 : .68, {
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
