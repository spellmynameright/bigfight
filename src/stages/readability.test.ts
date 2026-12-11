import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { STAGES } from '../data/stages';
import {
  bossesOn, FLOOR_BAR, FLOOR_DIFFERENCE_BAR, KNOWN_UNDER_FLOOR_BAR, MEDIAN_BAR, READ_CAMERAS, READ_ENEMIES, READ_FIGHTERS, READ_SIZES, SHARE_BAR,
  stageFingerprint, type StageReadings,
} from './readability';

const READINGS: Record<string, StageReadings> = JSON.parse(readFileSync(new URL('./readability.json', import.meta.url), 'utf8'));
const AGAIN = 'measure it again: npx tsx scripts/check-backgrounds.mjs readability <dev server url> --write';

test('every stage was measured as it is drawn now', () => {
  for (const def of STAGES) {
    const stage = READINGS[def.id];
    assert.ok(stage, `${def.id} was never measured: ${AGAIN}`);
    assert.equal(stage.theme, def.theme);
    assert.equal(stage.fingerprint, stageFingerprint(def.theme), `${def.id} has changed since it was measured: ${AGAIN}`);
  }
});

test('the lightest and the darkest fighter stand off every stage at the steady and the far camera', () => {
  for (const def of STAGES) {
    const readings = READINGS[def.id]?.readings ?? [];
    for (const size of READ_SIZES) {
      for (const camera of READ_CAMERAS) {
        for (const fighter of READ_FIGHTERS) {
          const where = `${def.id} ${size} ${fighter} at the ${camera} camera`;
          const reading = readings.find((r) => r.size === size && r.camera === camera && r.fighter === fighter);
          assert.ok(reading, `${where} was not measured`);
          assert.ok(reading.median >= MEDIAN_BAR, `${where}: median edge contrast ${reading.median}:1 at (${reading.medianAt}), under ${MEDIAN_BAR}:1`);
          assert.ok(reading.share >= SHARE_BAR, `${where}: ${reading.share}% of the edge at 3:1 at (${reading.shareAt}), under ${SHARE_BAR}%`);
        }
      }
    }
  }
});

test('every enemy and boss stands off the floor of every stage it can fight on', () => {
  for (const def of STAGES) {
    const bodies = READINGS[def.id]?.bodies ?? [];
    const known = KNOWN_UNDER_FLOOR_BAR[def.id] ?? {};
    for (const subject of [...READ_ENEMIES, ...bossesOn(def.id)]) {
      const under: string[] = [];
      for (const size of READ_SIZES) {
        const reading = bodies.find((r) => r.size === size && r.subject === subject);
        assert.ok(reading, `${def.id} ${size} ${subject} was not measured: ${AGAIN}`);
        if (reading.floor < FLOOR_BAR && reading.floorDifference < FLOOR_DIFFERENCE_BAR) {
          under.push(`${size}: ${reading.floor}:1, Lab difference ${reading.floorDifference}`);
        }
      }
      if (known[subject]) {
        assert.ok(under.length > 0, `${def.id} ${subject} now clears the floor bar: take it off KNOWN_UNDER_FLOOR_BAR`);
      } else {
        assert.deepEqual(under, [], `${def.id} ${subject} against the floor, under ${FLOOR_BAR}:1 and a Lab difference of ${FLOOR_DIFFERENCE_BAR}`);
      }
    }
  }
});

test('every listed body under the floor bar can fight on its stage', () => {
  for (const [stageId, subjects] of Object.entries(KNOWN_UNDER_FLOOR_BAR)) {
    assert.ok(STAGES.some((def) => def.id === stageId), `${stageId} is not a stage`);
    for (const subject of Object.keys(subjects)) {
      assert.ok([...READ_ENEMIES, ...bossesOn(stageId)].includes(subject), `${subject} cannot fight on ${stageId}`);
    }
  }
});
