import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

// Weapon models paint a glow on a 2D canvas; the test runner has no DOM.
const fakeContext = { createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }),
  fillRect() {}, beginPath() {}, arc() {}, fill() {}, fillStyle: '' };
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }),
};
const { subjectById } = await import('../mockup/styles/catalog');
const { approvedAttackPhase, buildApprovedRig } = await import('./ApprovedRig');
const { CHARACTERS } = await import('../data/characters');
const { WEAPONS } = await import('../data/weapons');
const { ENEMIES, BOSSES } = await import('../data/enemies');
const { buildWeaponModel } = await import('./weaponBuilders');
const { poseAttack, poseIdle, withBody } = await import('./poses');
const { BLEND, BOSS_MOVES, FRAME, SWING_BLEND, bossStretches, enemyStretches } = await import('./motionScript');
type Rig = import('./ApprovedRig').ApprovedRig;
type Stretch = import('./motionScript').Stretch;

/** A body this many pixels tall, about its size in the fight on a phone held sideways. */
const PX = 110;
/** A windup or a strike must change at least this share of the standing outline. */
const LEAST_CHANGE = 0.25;

/** The body's outline on a small grid as the fight camera sees it (no shadow, outline shell or effect). */
function outline(rig: Rig, height: number): Uint8Array {
  rig.root.updateMatrixWorld(true);
  const W = PX * 3, H = PX * 2, cells = new Uint8Array(W * H);
  const scale = PX / height, ox = W / 2, oy = H - PX * 0.4;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  rig.root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node.name === 'approved-ground-shadow' || node.userData.outlineHull || node.userData.outlineEdge) return;
    for (let at: THREE.Object3D | null = node; at; at = at.parent) if (!at.visible) return;
    const index = node.geometry.getIndex();
    const count = (index ? index.count : node.geometry.getAttribute('position').count) / 3;
    const vertex = (i: number) => index ? index.getX(i) : i;
    for (let t = 0; t < count; t += 1) {
      node.getVertexPosition(vertex(t * 3), a).applyMatrix4(node.matrixWorld);
      node.getVertexPosition(vertex(t * 3 + 1), b).applyMatrix4(node.matrixWorld);
      node.getVertexPosition(vertex(t * 3 + 2), c).applyMatrix4(node.matrixWorld);
      const x0 = ox + a.x * scale, y0 = oy - a.y * scale, x1 = ox + b.x * scale, y1 = oy - b.y * scale, x2 = ox + c.x * scale, y2 = oy - c.y * scale;
      const d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(d) < 1e-9) continue;
      const left = Math.max(0, Math.floor(Math.min(x0, x1, x2))), right = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
      const top = Math.max(0, Math.floor(Math.min(y0, y1, y2))), bottom = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let y = top; y <= bottom; y += 1) {
        for (let x = left; x <= right; x += 1) {
          const px = x + 0.5, py = y + 0.5;
          const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / d;
          const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / d;
          if (w0 >= 0 && w1 >= 0 && 1 - w0 - w1 >= 0) cells[y * W + x] = 1;
        }
      }
    }
  });
  return cells;
}

/** The cells that differ, as a share of the standing outline's own cells. */
function change(standing: Uint8Array, other: Uint8Array): number {
  let differ = 0, filled = 0;
  for (let i = 0; i < standing.length; i += 1) {
    if (standing[i] !== other[i]) differ += 1;
    if (standing[i]) filled += 1;
  }
  return differ / filled;
}

function fightRig(id: string, height: number, palette?: unknown): Rig {
  const subject = subjectById(id);
  const rig = buildApprovedRig(palette ? { ...subject, palette } as typeof subject : subject, height);
  rig.useFightStance();
  rig.setFacing(1);
  rig.update(1);
  return rig;
}

function standing(rig: Rig, height: number): Uint8Array {
  for (let f = 0; f < 18; f += 1) {
    rig.setPose(withBody(poseIdle(f * FRAME), 0, 0), 1);
    rig.update(FRAME);
  }
  return outline(rig, height);
}

/** Plays stretches in order, calling `each` after every frame. */
function play(rig: Rig, script: readonly Stretch[], each: (stretch: number, frame: number, frames: number, pose: ReturnType<Stretch['pose']>) => void): void {
  script.forEach((stretch, s) => {
    const frames = Math.max(1, Math.round(stretch.seconds / FRAME));
    for (let f = 0; f < frames; f += 1) {
      const pose = stretch.pose(f * FRAME);
      rig.setPose(pose, stretch.blend?.(f, pose) ?? BLEND);
      rig.update(FRAME);
      each(s, f, frames, pose);
    }
  });
}

/** Whether a pose has reached the first frame its strike is drawn on. */
const striking = (pose: ReturnType<Stretch['pose']>): boolean =>
  pose.motion?.kind !== 'attack' || approvedAttackPhase(pose.motion.phase ?? 1) >= 0.3;

interface Row { who: string; move: string; windup: number; strike: number }

function fighterRows(): Row[] {
  const rows: Row[] = [];
  for (const def of CHARACTERS) {
    const height = def.proportions.height;
    const moves = [...def.combo.map(attack => ({ attack, weapon: null })), ...WEAPONS.map(weapon => ({ attack: weapon.ability, weapon }))];
    moves.forEach(({ attack, weapon }, n) => {
      // A shot is the shot's to show; the body only throws it.
      if (attack.projectile || attack.hitbox.w <= 0) return;
      const rig = fightRig(def.id, height, def.palette);
      if (weapon) rig.weaponSocket.add(buildWeaponModel(weapon));
      const base = standing(rig, height);
      const total = attack.windup + attack.active + attack.recover;
      const firstActive = Math.ceil(attack.windup * 60 - 1e-9);
      let windup: Uint8Array | null = null;
      for (let f = 1; f <= firstActive; f += 1) {
        rig.setPose(withBody(poseAttack(attack.poseId, Math.min(1, f / 60 / total), attack), 0, 0), SWING_BLEND);
        rig.update(FRAME);
        if (f === Math.max(1, firstActive - 1)) windup = outline(rig, height);
      }
      rows.push({ who: def.id, move: weapon?.id ?? `${attack.poseId} ${n + 1}`, windup: change(base, windup!), strike: change(base, outline(rig, height)) });
      rig.dispose();
    });
  }
  return rows;
}

function enemyRows(): Row[] {
  const rows: Row[] = [];
  for (const def of ENEMIES) {
    const attack = def.attack;
    if (attack.hitbox.w <= 0 && !attack.projectile) continue;
    const height = def.proportions.height;
    const rig = fightRig(def.id, height);
    const base = standing(rig, height);
    const firstActive = Math.ceil(attack.windup * 60 - 1e-9);
    let windup: Uint8Array | null = null, strike: Uint8Array | null = null;
    const script = enemyStretches(def, 'attack').slice(1, 3);
    play(rig, script, (s, f, frames) => {
      if (script[s]!.name === 'telegraph' && f === frames - 1) windup = outline(rig, height);
      if (script[s]!.name !== 'telegraph' && f === firstActive) strike = outline(rig, height);
    });
    rows.push({ who: def.id, move: attack.poseId, windup: change(base, windup!), strike: change(base, strike!) });
    rig.dispose();
  }
  return rows;
}

function bossRows(): Row[] {
  const rows: Row[] = [];
  for (const def of BOSSES) {
    const height = 1.8 * def.scale;
    for (const move of BOSS_MOVES[def.id] ?? []) {
      const script = bossStretches(def.id, move.id);
      // Each warning (windup, warning, screech, charge) and the stretch it leads into.
      const warnings = script.flatMap((stretch, i) => /windup|warning|screech|charge/.test(stretch.name) && script[i + 1] ? [i] : []);
      for (const warning of warnings) {
        const rig = fightRig(def.id, height);
        let base: Uint8Array | null = null, windup: Uint8Array | null = null, strike: Uint8Array | null = null;
        play(rig, script.slice(0, warning + 2), (s, f, frames, pose) => {
          if (s === 0 && f === frames - 1) base = outline(rig, height);
          if (s === warning && f === frames - 1) windup = outline(rig, height);
          if (s === warning + 1 && !strike && (striking(pose) || f === frames - 1)) strike = outline(rig, height);
        });
        rows.push({ who: def.id, move: `${move.id}: ${script[warning + 1]!.name}`, windup: change(base!, windup!), strike: change(base!, strike!) });
        rig.dispose();
      }
    }
  }
  return rows;
}

test('every windup and every strike reads at fight size: a quarter of the standing outline or more changes', () => {
  const rows = [...fighterRows(), ...enemyRows(), ...bossRows()];
  assert.ok(rows.length >= 90, `only ${rows.length} attacks checked`);
  const weak = rows
    .filter(row => Math.min(row.windup, row.strike) < LEAST_CHANGE)
    .map(row => `${row.who} ${row.move}: windup ${(100 * row.windup).toFixed(0)}%, strike ${(100 * row.strike).toFixed(0)}%`);
  assert.deepEqual(weak, [], `these change too little from standing:\n${weak.join('\n')}`);
});
