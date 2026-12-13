// Read the runner selection before pushing. Never dispatch a workflow or change settings.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { data, Evaluator, Lexer, Parser } from '@actions/expressions';
import { parse } from 'yaml';

const repo = 'spellmynameright/bigfight';

function api(path, ...options) {
  return JSON.parse(execFileSync('gh', ['api', `repos/${repo}${path}`, ...options], {
    encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'inherit'],
  }));
}

// Evaluate the job's real condition and runner expression with the push event's fields.
export function validationRunner(workflow, repository, variables) {
  const job = parse(workflow).jobs.validate;
  const github = { repository: repository.full_name, event: { repository } };
  const vars = Object.fromEntries(variables.map(({ name, value }) => [name, value]));
  const context = JSON.parse(JSON.stringify({ github, vars }), data.reviver);
  function evaluate(expression) {
    const source = expression.trim().replace(/^\$\{\{|\}\}$/g, '').trim();
    const { tokens } = new Lexer(source).lex();
    const ast = new Parser(tokens, ['github', 'vars'], []).parse();
    return new Evaluator(ast, context).evaluate().coerceString();
  }
  if (job.if === false || (typeof job.if === 'string' && evaluate(job.if) !== 'true')) return null;
  return evaluate(job['runs-on']);
}

function check() {
  const workflow = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
  const repository = api('');
  if (repository.full_name !== repo || repository.default_branch !== 'main') {
    throw new Error('The production repository or branch changed. Check the release target.');
  }
  if (api('/actions/workflows/validate.yml').state !== 'active') {
    throw new Error('Validate main is disabled. Production waits for a successful validate job.');
  }
  const variables = api('/actions/variables?per_page=100', '--paginate', '--slurp')
    .flatMap(page => page.variables).filter(v => v.name.endsWith('_RUNNER'));
  const label = validationRunner(workflow, repository, variables);
  if (!label) throw new Error('Validation would skip. Configure an isolated self-hosted runner before releasing.');
  console.log(`${repo} (${repository.visibility}), validate on main: ${label}.`);
  if (label === 'ubuntu-latest' && repository.visibility === 'public') {
    console.log('Approved for free standard GitHub-hosted validation while this repository is public.');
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
