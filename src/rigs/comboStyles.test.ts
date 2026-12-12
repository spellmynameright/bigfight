import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTERS } from '../data/characters';
import { poseAttack } from './poses';

test('every combo move has a distinct windup, contact and follow-through on the fight clock', () => {
  const all = CHARACTERS.flatMap(f => [...f.combo, ...Object.values(f.routes!)]);
  for (const phase of ['load', 'contact', 'follow'] as const) {
    const silhouettes = new Map<string, string>();
    for (const attack of all) {
      const { windup, active, recover } = attack;
      const time = phase === 'load' ? windup * 0.45 : windup + (phase === 'contact' ? 0 : active * 0.88);
      const pose = poseAttack(attack.poseId, time / (windup + active + recover), attack);
      const angles = [pose.armL, pose.armR, pose.foreArmL, pose.foreArmR, pose.legL, pose.legR, pose.torso, pose.head]
        .flatMap(j => [j?.x, j?.y, j?.z].map(v => Math.round((v ?? 0) * 10)));
      assert.ok(angles.every(Number.isFinite));
      const key = angles.join(',');
      assert.ok(!silhouettes.has(key), attack.id + ' repeats ' + silhouettes.get(key) + ' at ' + phase);
      silhouettes.set(key, attack.id);
    }
  }
});

test('directional strikes move through the windup, extension and recovery at 60 Hz', () => {
  for (const { routes } of CHARACTERS) {
    for (const move of [routes!.low, routes!.rise, routes!.sky, routes!.dive]) {
      const count = Math.round((move.windup + move.active + move.recover) * 60);
      const contact = Math.round(move.windup * 60);
      const steps: number[] = [];
      let previous: number[] | undefined;
      for (let i = 0; i <= count; i++) {
        const pose = poseAttack(move.poseId, i / count, move);
        const angles = [pose.armL, pose.armR, pose.foreArmL, pose.foreArmR, pose.legL, pose.legR,
          pose.shinL, pose.shinR, pose.torso, pose.head].flatMap(j => [j!.x!, j!.y!, j!.z!]);
        const last = previous;
        if (last) steps.push(Math.max(...angles.map((v, n) => Math.abs(v - last[n]!))));
        previous = angles;
      }
      const moving = (start: number, end: number) => steps.slice(start, end).filter(d => d > .018).length;
      assert.ok(moving(0, contact) >= 6, move.id + ' skips the approach');
      assert.ok(moving(contact, count) >= 16, move.id + ' skips the release');
      assert.ok(Math.max(...steps) < .95, move.id + ' snaps a joint by ' + Math.max(...steps));
    }
  }
});
