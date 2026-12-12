import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTERS } from '../data/characters';
import { poseAttack } from './poses';

test('every combo move has a distinct windup, contact and follow-through on the fight clock', () => {
  const all = CHARACTERS.flatMap(f => [...f.combo, f.routes!.low, f.routes!.air]);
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
