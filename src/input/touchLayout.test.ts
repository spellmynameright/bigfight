import assert from 'node:assert/strict';
import test from 'node:test';
import { BUTTON_SIZES } from './controlSettings';
import { MIN_TARGET, touchFightState, touchLayout } from './touchLayout';

// Landscape phones and tablets, with a notch on both sides and a home bar.
const SCREENS = [
  { width: 667, height: 375, safe: { left: 0, top: 0, right: 0, bottom: 0 } },
  { width: 667, height: 375, safe: { left: 44, top: 0, right: 44, bottom: 21 } },
  { width: 844, height: 390, safe: { left: 47, top: 0, right: 47, bottom: 21 } },
  { width: 932, height: 430, safe: { left: 59, top: 0, right: 59, bottom: 21 } },
  { width: 1180, height: 820, safe: { left: 0, top: 24, right: 0, bottom: 20 } },
];
/** Bottom of the HUD's status strip on a phone (cards across the top). */
const STATUS_BOTTOM = 72;

const cases = SCREENS.flatMap((screen) =>
  Object.entries(BUTTON_SIZES).map(([name, scale]) => ({ name, layout: touchLayout({ ...screen, scale, statusBottom: STATUS_BOTTOM }), screen })),
);

test('every button keeps inside the notch and home-bar insets', () => {
  for (const { name, layout, screen } of cases) {
    for (const b of layout.buttons) {
      const where = `${screen.width}x${screen.height} ${name} ${b.id}`;
      assert.ok(b.x - b.size / 2 >= screen.safe.left, `${where}: left`);
      assert.ok(b.x + b.size / 2 <= screen.width - screen.safe.right, `${where}: right`);
      assert.ok(b.y - b.size / 2 >= screen.safe.top, `${where}: top`);
      assert.ok(b.y + b.size / 2 <= screen.height - screen.safe.bottom, `${where}: bottom`);
    }
  }
});

test('every button is a big enough target, and attack is the biggest', () => {
  for (const { name, layout } of cases) {
    const size = Object.fromEntries(layout.buttons.map((b) => [b.id, b.size]));
    for (const b of layout.buttons) assert.ok(b.r * 2 >= MIN_TARGET, `${name} ${b.id} target ${b.r * 2}`);
    assert.ok(size.attack! > size.jump! && size.attack! > size.weapon!, `${name}: attack biggest`);
  }
});

test('buttons never overlap, and only pause sits up by the fight status', () => {
  for (const { name, layout, screen } of cases) {
    const where = `${screen.width}x${screen.height} ${name}`;
    const bs = layout.buttons;
    for (let i = 0; i < bs.length; i += 1) {
      for (let j = i + 1; j < bs.length; j += 1) {
        const a = bs[i]!;
        const b = bs[j]!;
        const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.size / 2 - b.size / 2;
        assert.ok(gap >= 8, `${where}: ${a.id} and ${b.id} ${gap.toFixed(1)}px apart`);
      }
      const b = bs[i]!;
      if (b.id !== 'pause') assert.ok(b.y - b.size / 2 > STATUS_BOTTOM, `${where}: ${b.id} below the status`);
    }
  }
});

test('the stick rests in the bottom-left, clear of the buttons and the status', () => {
  for (const { name, layout, screen } of cases) {
    const where = `${screen.width}x${screen.height} ${name}`;
    const s = layout.stick;
    const half = s.baseSize / 2;
    assert.ok(s.homeX - half >= screen.safe.left, `${where}: inside the left inset`);
    assert.ok(s.homeY + half <= screen.height - screen.safe.bottom, `${where}: above the home bar`);
    assert.ok(s.homeY - half > STATUS_BOTTOM, `${where}: below the status`);
    assert.ok(s.homeX < s.split, `${where}: on the stick side`);
    assert.ok(s.zone.top >= STATUS_BOTTOM + half, `${where}: a floating base stays below the status`);
    for (const b of layout.buttons) {
      const gap = Math.hypot(b.x - s.homeX, b.y - s.homeY) - half - b.size / 2;
      assert.ok(gap > 0, `${where}: stick and ${b.id} overlap`);
    }
  }
});

test('the three sizes really differ', () => {
  const screen = { ...SCREENS[2]!, statusBottom: STATUS_BOTTOM };
  const attack = (scale: number) => touchLayout({ ...screen, scale }).buttons.find((b) => b.id === 'attack')!.size;
  assert.ok(attack(BUTTON_SIZES.small) < attack(BUTTON_SIZES.normal));
  assert.ok(attack(BUTTON_SIZES.normal) < attack(BUTTON_SIZES.big));
});

test('the touch controls go when the player is out (pause stays, to leave) and once the fight is over', () => {
  assert.equal(touchFightState(false, false), 'fighting');
  assert.equal(touchFightState(true, false), 'out');
  assert.equal(touchFightState(false, true), 'over');
  assert.equal(touchFightState(true, true), 'over');
});
