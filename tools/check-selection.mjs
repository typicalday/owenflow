import { execFileSync } from 'node:child_process';
import { globSync, lstatSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

const policyFilename = '.owenflow-policy.json';
const examplePolicy = /^examples\/.+\/\.owenflow-policy\.json$/u;
const pathPattern = /^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/u;
const entries = (output) => output.split('\0').filter(Boolean);
const isNpmLockfile = (path) => posix.basename(path) === 'package-lock.json';
const gitEnvironment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

export function git(root, ...args) {
  return execFileSync('git', [
    '--no-replace-objects', '--literal-pathspecs', '-c', 'core.filemode=true',
    '-c', 'core.fsmonitor=false', ...args,
  ], { cwd: root, env: gitEnvironment, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

export function checkBaseline(root, requested) {
  if (requested !== undefined) return git(root, 'rev-parse', '--verify', '--end-of-options', `${requested}^{commit}`).trim();
  for (const upstream of ['refs/remotes/origin/main', 'refs/heads/main', '@{upstream}']) {
    let bases;
    try {
      bases = git(root, 'merge-base', '--all', 'HEAD', upstream).trim().split('\n');
    } catch {
      continue;
    }
    if (bases.length === 1) return bases[0];
    throw new Error(`More than one merge base exists for ${upstream}. Supply an approved --base revision.`);
  }
  throw new Error('No verification baseline is available. Supply --base with an approved Git revision.');
}

export function gitCheckout(root) {
  return {
    treeRoot: git(root, 'rev-parse', '--show-toplevel').trimEnd(),
    prefix: git(root, 'rev-parse', '--show-prefix').replace(/\n$/u, ''),
  };
}

export function changedPaths(root, baseline, { examples = false } = {}) {
  const { treeRoot, prefix } = gitCheckout(root);
  const diff = [
    'diff', '--no-relative', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '--name-only', '-z',
  ];
  const excludes = new Set(['node_modules/', 'dist/', `${prefix}node_modules/`, `${prefix}dist/`]);
  if (examples) {
    excludes.add(`${prefix}.dev/workerd/node_modules/`);
    excludes.add(`${prefix}.owenloop/`);
  }
  const paths = [
    ...entries(git(treeRoot, ...diff, baseline, 'HEAD', '--')),
    ...entries(git(treeRoot, ...diff, '--cached', baseline, '--')),
    ...entries(git(treeRoot, ...diff, baseline, '--')),
    ...entries(git(treeRoot, 'ls-files', '--others', '-z', '--exclude=*.tgz', '--exclude=.DS_Store',
      ...[...excludes].map((path) => `--exclude=/${path}`))),
  ];
  return [...new Set(paths.map((path) => posix.relative(prefix || '.', path)))].sort();
}

function need(condition, message) {
  if (!condition) throw new Error(message);
}

function ownedPath(app, path) {
  need(typeof path === 'string' && pathPattern.test(path) &&
    !path.split('/').some((component) => component === '.' || component === '..'),
  `Invalid verification path in ${app}: ${JSON.stringify(path)}`);
  return posix.join(app, path);
}

function paths(app, value, label, { optional = false } = {}) {
  if (optional && value === undefined) return [];
  need(Array.isArray(value) && (optional || value.length > 0), `Missing ${label} in ${app}`);
  const paths = value.map((path) => ownedPath(app, path));
  need(new Set(paths).size === paths.length, `Duplicate ${label} in ${app}`);
  return paths;
}

function registeredWorkflowSuites(app, { path, acceptance, integration }) {
  return [
    ...paths(app, acceptance, `whole-workflow acceptance for ${path}`),
    ...paths(app, integration, `integration suites for ${path}`, { optional: true }),
  ];
}

function baselineInventory(root, baseline, examples) {
  const { treeRoot, prefix } = gitCheckout(root);
  const scope = examples ? `${prefix}examples` : prefix.replace(/\/$/u, '');
  const tree = new Map(entries(git(treeRoot, 'ls-tree', '-r', '-z', baseline, '--', ...(scope ? [scope] : []))).map((entry) => {
    const tab = entry.indexOf('\t');
    return [entry.slice(tab + 1 + prefix.length), entry.slice(0, tab)];
  }));
  const regular = (file) => /^100644 blob [0-9a-f]+$/u.test(tree.get(file) ?? '');
  const manifests = examples ? [...tree.keys()].filter((path) => examplePolicy.test(path)) : [policyFilename];
  need(manifests.length > 0, 'The baseline has no enrolled workflow ownership inventories');

  const sources = new Map();
  const units = new Map();
  const workflows = new Map();
  for (const manifest of manifests) {
    const app = posix.dirname(manifest);
    need(regular(manifest), `Baseline inventory is not a regular file: ${manifest}`);
    const { isolation } = JSON.parse(git(treeRoot, 'show', `${baseline}:${prefix}${manifest}`));
    need(Array.isArray(isolation?.steps) && isolation.steps.length > 0 &&
      Array.isArray(isolation.workflows) && isolation.workflows.length > 0,
    `Baseline verification enrollment is incomplete: ${manifest}`);

    for (const step of isolation.steps) {
      const handler = ownedPath(app, step.path);
      const suites = paths(app, step.unit, `unit suites for ${handler}`);
      need(!units.has(handler), `Duplicate step enrollment: ${handler}`);
      units.set(handler, suites);
      for (const file of [handler, ...(step.private ?? []).map((path) => ownedPath(app, path))]) {
        need(regular(file) && !sources.has(file), `Missing or multiply owned baseline implementation: ${file}`);
        sources.set(file, handler);
      }
    }

    for (const workflow of isolation.workflows) {
      const file = ownedPath(app, workflow.path);
      need(regular(file) && !workflows.has(file), `Missing or duplicate baseline workflow: ${file}`);
      workflows.set(file, {
        handlers: paths(app, workflow.steps, `step enrollment for ${file}`),
        suites: registeredWorkflowSuites(app, workflow),
      });
    }
  }

  const acceptance = new Map([...units.keys()].map((handler) => [handler, []]));
  const registered = new Set([...units.values()].flat());
  need(registered.size === [...units.values()].flat().length, 'A unit suite has more than one owner');
  const workflowSuites = new Set();
  for (const [file, workflow] of workflows) {
    for (const handler of workflow.handlers) {
      need(units.has(handler), `Missing unit enrollment for ${handler} in ${file}`);
      acceptance.get(handler).push(...workflow.suites);
    }
    for (const suite of workflow.suites) {
      need(!registered.has(suite), `A suite has both unit and whole-workflow claims: ${suite}`);
      workflowSuites.add(suite);
    }
  }
  for (const [handler, suites] of acceptance) {
    need(suites.length > 0, `No consuming workflow is enrolled for ${handler}`);
  }
  for (const file of [...registered, ...workflowSuites]) {
    need(regular(file), `Missing baseline verification suite: ${file}`);
  }
  return { sources, units, workflows, acceptance, suites: [...registered, ...workflowSuites].sort() };
}

function isRegularCandidate(root, file) {
  const parts = file.split('/');
  const source = parts.pop();
  let directory = root;
  for (const part of parts) {
    directory = join(directory, part);
    if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) return false;
  }
  const stat = lstatSync(join(directory, source), { throwIfNoEntry: false });
  return stat?.isFile() && (stat.mode & 0o111) === 0;
}

export function planChecks(root, { base, full = false, examples = false } = {}) {
  let baseline;
  let changed;
  const all = (reason) => ({ mode: 'full', baseline, changed, reasons: [reason], selected: [], deferred: [] });
  try {
    baseline = checkBaseline(root, base);
    changed = changedPaths(root, baseline, { examples });
  } catch (error) {
    return all(full ? 'Full verification explicitly requested' : `Cannot compare with the baseline: ${error.message}`);
  }
  if (full) return all('Full verification explicitly requested');
  const changedLockfile = changed.find(isNpmLockfile);
  if (changedLockfile) return all(`Changed path requires the full suite: ${changedLockfile}`);

  try {
    const { treeRoot } = gitCheckout(root);
    need(!entries(git(treeRoot, 'ls-files', '-v', '-z')).some((entry) => /^[a-zS] /u.test(entry)),
      'The checkout has hidden tracked paths');
    need(git(treeRoot, 'ls-files', '--unmerged', '-z') === '', 'The checkout has unresolved merge paths');
    const inventory = baselineInventory(root, baseline, examples);
    const enrolled = new Set(inventory.suites);
    const unenrolled = discoverTests(root, examples ? 'examples' : '.').filter((file) => !enrolled.has(file));
    need(unenrolled.length === 0, `Unenrolled suites require full verification: ${unenrolled.join(', ')}`);
    const selected = new Map();
    const select = (suite, reason) => {
      if (!selected.has(suite)) selected.set(suite, new Set());
      selected.get(suite).add(reason);
    };
    for (const file of changed) {
      if (/^(?:README\.md|docs\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.md)$/u.test(file) ||
        examples && /^examples\/(?:[a-zA-Z0-9_.-]+\/)+README\.md$/u.test(file)) continue;
      const handler = inventory.sources.get(file);
      const workflow = inventory.workflows.get(file);
      if (!handler && !workflow && !enrolled.has(file)) return all(`Changed path requires the full suite: ${file}`);
      if (!isRegularCandidate(root, file)) return all(`Enrolled file was removed or changed file type: ${file}`);
      if (enrolled.has(file)) select(file, `Registered test changed: ${file}`);
      if (handler) {
        for (const suite of inventory.units.get(handler)) select(suite, `Changes to step implementation ${handler}`);
        for (const suite of inventory.acceptance.get(handler)) select(suite, `Workflow schedules changed step ${handler}`);
      }
      if (workflow) {
        for (const suite of workflow.suites) select(suite, `Workflow source changed: ${file}`);
      }
    }
    for (const suite of inventory.suites) {
      need(isRegularCandidate(root, suite), `Enrolled candidate suite is missing or has changed file type: ${suite}`);
    }
    return {
      mode: 'selective', baseline, changed, reasons: [],
      selected: inventory.suites.filter((suite) => selected.has(suite))
        .map((file) => ({ file, reasons: [...selected.get(file)] })),
      deferred: inventory.suites.filter((suite) => !selected.has(suite)),
    };
  } catch (error) {
    return all(error.message);
  }
}

export function discoverTests(root, directory = '.') {
  const extensions = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'];
  return globSync(extensions.map((extension) => posix.join(directory, `**/*.test.${extension}`)), {
    cwd: root,
    exclude: ['**/node_modules', '**/.git', '**/dist'],
  }).map((path) => path.split('\\').join('/')).sort();
}

export function fullSuites(root, manifest = policyFilename) {
  const app = posix.dirname(manifest);
  const { isolation } = JSON.parse(readFileSync(join(root, manifest), 'utf8'));
  const suites = [
    ...isolation.steps.flatMap((step) => paths(app, step.unit, `unit suites for ${step.path}`)),
    ...isolation.workflows.flatMap((workflow) => registeredWorkflowSuites(app, workflow)),
  ];
  return [...new Set([...suites, ...discoverTests(root, app)])].sort();
}

export function reportPlan(plan, files) {
  console.log(`Verification mode: ${plan.mode}`);
  if (plan.baseline) console.log(`Baseline: ${plan.baseline}`);
  if (!plan.changed) console.log('Changed paths: baseline comparison unavailable');
  else if (plan.changed.length === 0) console.log('Changed paths: none detected');
  for (const path of plan.changed ?? []) console.log(`Changed ${JSON.stringify(path)}`);
  for (const reason of plan.reasons) console.log(`Full verification: ${reason}`);
  for (const { file, reasons } of plan.selected) console.log(`Run ${file} — ${reasons.join('; ')}`);
  if (plan.mode === 'full') {
    for (const file of files) console.log(`Run ${file} — full verification`);
  }
  for (const file of plan.deferred) console.log(`Defer ${file}`);
}

// This diagnostic runs before lint so rejected changes can still be explained.
// It never supplies suites to the test selector or authorizes an import.
export async function reportStepDependencies(root, plan, { examples = false } = {}) {
  if (!plan.changed?.some(isNpmLockfile)) return;
  const line = (value) => JSON.stringify(String(value)).slice(1, -1);
  console.log('Step dependency report (advisory)');
  try {
    const { buildStepDependencyReport } = await import('./step-dependency-report.mjs');
    const report = buildStepDependencyReport(root, { baseline: plan.baseline, changed: plan.changed, examples });
    for (const step of report.affectedSteps) {
      console.log(`Affected step ${line(step.path)}`);
      for (const reason of step.reasons) console.log(`  ${line(reason)}`);
      for (const chain of step.before) console.log(`  Before: ${chain.map(line).join(' -> ')}`);
      for (const chain of step.after) console.log(`  After: ${chain.map(line).join(' -> ')}`);
    }
    if (report.available && report.affectedSteps.length === 0) console.log('No confirmed step dependency changes.');
    for (const limitation of report.limitations) console.log(`Coverage: ${line(limitation)}`);
  } catch (error) {
    console.log(`Coverage: Dependency comparison unavailable: ${line(error.message)}`);
  }
  console.log('Lockfile changes require full verification.');
}

export function runTests(root, files) {
  if (files.length === 0) return;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  execFileSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types', '--test', '--', ...files,
  ], { cwd: root, env, stdio: 'inherit' });
}
