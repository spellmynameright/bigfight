import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validationRunner } from './release-check.mjs';

const workflow = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
const repo = { full_name: 'spellmynameright/bigfight', visibility: 'public' };

test('only the public production repository gets the free hosted fallback', () => {
  assert.equal(validationRunner(workflow, repo, []), 'ubuntu-latest');
  assert.equal(validationRunner(workflow, { ...repo, full_name: 'elsewhere/bigfight' }, []), null);
});

test('a private or unknown repository cannot select the standard hosted runner', () => {
  for (const visibility of ['private', 'internal', undefined]) {
    const target = { ...repo, visibility };
    assert.equal(validationRunner(workflow, target, []), null);
    assert.equal(validationRunner(workflow, target, [{ name: 'GARRISON_RUNNER', value: 'ubuntu-latest' }]), null);
  }
});

test('both public and private validation take the first configured runner in workflow order', () => {
  const names = ['GARRISON_RUNNER', 'HEAVY_RUNNER', 'LHS_RUNNER'];
  for (const visibility of ['public', 'private']) {
    for (let i = 0; i < names.length; i++) {
      const vars = names.map((name, n) => ({ name, value: n < i ? '' : 'lane-' + n })).reverse();
      assert.equal(validationRunner(workflow, { ...repo, visibility }, vars), 'lane-' + i);
    }
  }
});
