// Read the runner selection before pushing. Never dispatch a workflow or change settings.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repo = 'spellmynameright/bigfight';

function api(path, ...options) {
  return JSON.parse(execFileSync('gh', ['api', `repos/${repo}${path}`, ...options], {
    encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'inherit'],
  }));
}

export function runnerPlan(workflow, repository, variables) {
  // Only interpret the single validate job's ordered list of runner variables.
  const match = workflow.match(/^  validate:\s*\n    runs-on: \$\{\{ (.+) \}\}$/m);
  if (!match || repository.full_name !== repo || repository.default_branch !== 'main') {
    throw new Error('Release target or workflow changed. Check the validation job before pushing.');
  }
  const choices = match[1].split(/\s*\|\|\s*/);
  const fallback = choices.pop();
  if (fallback !== "'ubuntu-latest'" || !choices.every(v => /^vars\.[A-Z_]+$/.test(v))) {
    throw new Error('Unknown runner selection. Check the validation job before pushing.');
  }
  let plan = { label: 'ubuntu-latest', source: 'workflow fallback' };
  for (const choice of choices) {
    const name = choice.slice(5);
    const label = variables.find(v => v.name.toUpperCase() === name)?.value;
    if (label) {
      plan = { label, source: name };
      break;
    }
  }
  if (plan.label === 'ubuntu-latest' && repository.visibility !== 'public') {
    throw new Error('The repository is not confirmed public. GitHub-hosted validation may incur charges.');
  }
  return plan;
}

function check() {
  const workflow = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
  const repository = api('');
  if (api('/actions/workflows/validate.yml').state !== 'active') {
    throw new Error('Validate main is disabled. Production waits for a successful validate job.');
  }
  const variables = api('/actions/variables?per_page=100', '--paginate', '--slurp')
    .flatMap(page => page.variables);
  const { label, source } = runnerPlan(workflow, repository, variables);
  console.log(`${repo} (${repository.visibility}), validate on main: ${label} via ${source}.`);
  if (label === 'ubuntu-latest') {
    console.log('Standard GitHub-hosted runner for a public repository.');
  } else {
    console.log('Confirm the runner is approved and available before pushing.');
  }
  if (!repository.permissions?.push) throw new Error('The current account cannot push to this repository.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
