import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runnerPlan } from './release-check.mjs';

const workflow = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
const repo = { full_name: 'spellmynameright/bigfight', default_branch: 'main', visibility: 'public' };

test('the validation fallback is specific to the public production repository', () => {
  assert.deepEqual(runnerPlan(workflow, repo, []), { label: 'ubuntu-latest', source: 'workflow fallback' });
  for (const visibility of ['private', 'internal', undefined]) {
    assert.throws(() => runnerPlan(workflow, { ...repo, visibility }, []), /public/);
  }
  assert.throws(() => runnerPlan(workflow, { ...repo, full_name: 'elsewhere/bigfight' }, []), /target/);
});

test('validation takes the first nonempty runner in workflow order, regardless of API order', () => {
  const names = ['GARRISON_RUNNER', 'HEAVY_RUNNER', 'LHS_RUNNER'];
  for (const [i, source] of names.entries()) {
    const vars = names.map((name, n) => ({ name, value: n < i ? '' : 'lane-' + n })).reverse();
    assert.deepEqual(runnerPlan(workflow, repo, vars), { label: 'lane-' + i, source });
  }
});

test('an unfamiliar runner expression requires review', () => {
  assert.throws(() => runnerPlan(workflow.replace('ubuntu-latest', 'large'), repo, []), /runner/);
});
