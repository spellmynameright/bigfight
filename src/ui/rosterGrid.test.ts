import assert from 'node:assert/strict';
import test from 'node:test';
import { howToGet } from './rosterGrid';

test('a locked tile says how to get it in a few words', () => {
  assert.equal(howToGet('Beat level 4'), 'WIN LEVEL 4');
  assert.equal(howToGet('Beat level 12 to unlock'), 'WIN LEVEL 12');
  assert.equal(howToGet('Unlock it in the Market'), 'MARKET');
  assert.equal(howToGet('Craft it in the Market'), 'MARKET');
  assert.equal(howToGet(undefined), 'LOCKED');
});

