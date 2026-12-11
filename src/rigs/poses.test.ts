import assert from 'node:assert/strict';
import test from 'node:test';
import { WEAPONS } from '../data/weapons';
import { poseAttack } from './poses';

const pistol = WEAPONS.find((w) => w.id === 'rustyPistol')!.ability!;
const total = pistol.windup + pistol.active + pistol.recover;
const raise = (frame: number) => poseAttack('shoot', frame / 60 / total, pistol).armR?.z ?? 0;

test('a pistol is drawn from the hip and is already rising on the second frame', () => {
  const hip = raise(0);
  const aim = raise(Math.round(pistol.windup * 60));
  assert.ok(hip < 0, `the draw starts with the hand at the hip (arm ${hip})`);
  assert.ok(aim > 1.4, `the arm is up on the shot frame (arm ${aim})`);
  const share = (frame: number) => (raise(frame) - hip) / (aim - hip);
  assert.ok(share(1) >= 0.3, `a third of the way up on the second frame (${share(1).toFixed(2)})`);
  for (let f = 1; f <= Math.round(pistol.windup * 60); f += 1) {
    assert.ok(share(f) > share(f - 1), `the arm rises on every frame of the draw (frame ${f})`);
  }
});
