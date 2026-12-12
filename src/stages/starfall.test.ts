import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { recover, stageFloor } from '../ai/botStage';
import { AIR_CONTROL, TIMESTEP } from '../config';
import { CHARACTERS } from '../data/characters';
import { LEVELS } from '../data/levels';
import { stageById } from '../data/stages';
import type { PlatformDef, Vec2 } from '../data/types';
import { Body } from '../physics/Body';
import { buildColliders } from '../physics/collision';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { PAINT_KITS } from './paintKits';
import { PLATE_LAYERS, plateUrl } from './plates';

const islands = ['kiteport', 'clockgarden', 'moonspire'] as const;
const routes = [
  ...islands.map(id => stageById(id)),
  ...LEVELS.filter(level => islands.some(id => id === level.stageId)).map(level => stageById(level.stageId, level.id)),
];

test('Starfall starts and returns land on real surfaces with room for all four fighters', () => {
  for (const stage of routes) {
    const id = stage.id;
    assert.equal(stage.theme, id);
    assert.equal(stage.unlockedAtStart, false);
    const colliders = buildColliders(stage);
    const world = new PhysicsWorld();
    const slots = stage.versusSpawns!;
    assert.equal(slots.length, 4);
    const [ground] = colliders.solids;
    assert.equal(ground!.minX - stage.blast.left, 12);
    assert.equal(stage.blast.right - ground!.maxX, 12);
    assert.ok(stage.blast.top - stage.respawnPoint.y >= 9 && stage.blast.bottom <= -10);
    const land = (pos: Vec2) => {
      const body = new Body(0.55, 2);
      body.pos = { ...pos };
      for (let n = 0; n < 60 && !body.grounded; n++) world.step([body], colliders, TIMESTEP);
      assert.ok(body.grounded && stage.platforms.some((p) => p.y === body.pos.y
        && Math.abs(p.x - body.pos.x) + body.halfW <= p.w / 2), id);
      return body.pos;
    };
    land(stage.respawnPoint);
    const players = slots.map(land);
    const starts = [...players, land(stage.playerSpawn)];
    for (const enemy of stage.enemySpawns.map(land)) {
      for (const player of starts) {
        assert.ok(Math.hypot(player.x - enemy.x, player.y - enemy.y) >= 3,
          `${id} enemy at (${enemy.x}, ${enemy.y}) overlaps the start at (${player.x}, ${player.y})`);
      }
    }
    players.forEach((pos, i) => {
      assert.equal(pos.x, -players[i ^ 1]!.x);
      for (const other of players.slice(i + 1)) assert.ok(Math.hypot(pos.x - other.x, pos.y - other.y) >= 3);
    });
  }
});

test('the bot can recover from below either Starfall ledge with its last air jump', () => {
  for (const stage of routes) {
    const id = stage.id;
    const floor = stageFloor(stage);
    const world = new PhysicsWorld();
    const colliders = buildColliders(stage);
    for (const def of CHARACTERS) for (const side of [-1, 1]) {
      const body = new Body(0.42 * def.proportions.bulk, def.proportions.height);
      body.pos = { x: (side < 0 ? floor.min : floor.max) + side * 1.4, y: -0.5 };
      body.vel.y = -3;
      const action = recover(body, floor, stage, false, true, def.jumpVel, 0.85);
      assert.ok(action?.jump && action.moveX === -side);
      body.vel.y = def.jumpVel * 0.9;
      for (let n = 0; n < 60 && !body.grounded; n++) {
        body.vel.x = action.moveX * Math.min(def.speed, (n + 1) * AIR_CONTROL * TIMESTEP);
        world.step([body], colliders, TIMESTEP);
      }
      assert.ok(body.grounded && body.pos.y === floor.y, `${id} ${def.id} side ${side}`);
    }
  }
});

test('every fighter can reach every Starfall deck by jumping, without stage assists', () => {
  for (const stage of routes) {
    const id = stage.id;
    const world = new PhysicsWorld();
    const colliders = buildColliders(stage);
    for (const fighter of CHARACTERS) {
      // Jump from inside the source edge toward the target. Spend a second jump at the apex if needed.
      function crosses(from: PlatformDef, to: PlatformDef): boolean {
        const limit = from.w / 2 - 0.65;
        const x = from.x + Math.max(-limit, Math.min(limit, to.x - from.x));
        const direction = Math.sign(to.x - x);
        for (const double of [false, true]) {
          const body = new Body(0.42 * fighter.proportions.bulk, fighter.proportions.height);
          body.pos = { x, y: from.y };
          body.vel.y = fighter.jumpVel;
          body.vel.x = direction * Math.min(fighter.speed, Math.abs(to.x - x));
          let spare = double && fighter.jumps > 1;
          for (let n = 0; n < 100; n++) {
            world.step([body], colliders, TIMESTEP);
            if (spare && body.vel.y <= 0) {
              body.vel.y = fighter.jumpVel * 0.9;
              spare = false;
            }
            if (body.grounded) {
              if (body.pos.y === to.y && Math.abs(body.pos.x - to.x) < to.w / 2 - body.halfW) return true;
              break;
            }
          }
        }
        return false;
      }
      const reached: PlatformDef[] = [];
      for (const p of [...stage.platforms].sort((a, b) => a.y - b.y)) {
        assert.ok(!p.oneWay || reached.some((from) => crosses(from, p)), `${id} ${fighter.id} to (${p.x}, ${p.y})`);
        reached.push(p);
      }
    }
  }
});

test('Starfall scenery and both platform sets ship at their declared sizes', () => {
  for (const id of islands) {
    const kit = PAINT_KITS[id]!;
    const check = (name: string, width: number, height: number) => {
      const file = readFileSync(new URL(`../../public/backgrounds/${id}/${name}.webp`, import.meta.url));
      assert.equal(file.toString('ascii', 8, 12), 'WEBP');
      const chunk = file.toString('ascii', 12, 16);
      assert.ok(chunk === 'VP8X' || chunk === 'VP8 ', `${name} uses unexpected WebP encoding ${chunk}`);
      const size = chunk === 'VP8X'
        ? [1 + file.readUIntLE(24, 3), 1 + file.readUIntLE(27, 3)]
        : [file.readUInt16LE(26), file.readUInt16LE(28)];
      assert.deepEqual(size, [width, height], `${id} ${name}`);
    };
    for (const name of PLATE_LAYERS[id]) check(name, 1536, 864);
    for (const level of LEVELS.filter((entry) => entry.stageId === id)) {
      const file = (layer: string) => plateUrl(id, layer, level.id).split('/').pop()!.replace('.webp', '');
      check(file('far'), 1536, 864);
      check(file('card'), 384, 216);
    }
    check('top', 512, 512);
    for (const set of [kit.desktop, kit.phone]) check(set.file, set.width, set.height);
  }
});
