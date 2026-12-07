import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { changedPaths, planChecks } from '../tools/check-selection.mjs';

const app = 'examples/orders';
const step = (id) => `steps/step-${id}/run.ts`;
const unit = (id) => `steps/step-${id}/run.test.ts`;
const owner = (id) => ({ path: step(id), unit: [unit(id)] });
const workflows = [
  { path: 'primary.ts', steps: [1, 2, 3, 4, 5].map(step), acceptance: ['primary.test.ts'] },
  { path: 'secondary.ts', steps: [2, 3, 6].map(step), acceptance: ['secondary.test.ts'] },
];

function checkout(t) {
  const root = mkdtempSync(join(tmpdir(), 'owenflow-check-selection-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Example Owner', '-c', 'user.email=owner@example.test', '-c', 'commit.gpgSign=false', ...args,
  ], { cwd: root, encoding: 'utf8' }).trim();
  const write = (file, source = '// candidate change\n') => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), source);
  };
  const edit = (file, source) => write(`${app}/${file}`, source);
  const enroll = (registeredWorkflows = workflows) => edit('.owenflow-policy.json', JSON.stringify({
    isolation: { steps: [1, 2, 3, 4, 5, 6].map(owner), workflows: registeredWorkflows },
  }));
  git('init', '--quiet', '--initial-branch=main');
  for (const id of [1, 2, 3, 4, 5, 6]) {
    edit(step(id), '// approved source\n');
    edit(unit(id), '// approved unit suite\n');
  }
  for (const { path, acceptance: [suite] } of workflows) {
    edit(path, '// approved workflow\n');
    edit(suite, '// approved acceptance suite\n');
  }
  enroll();
  git('add', '.');
  git('commit', '--quiet', '-m', 'Approve ownership and suites');
  const base = git('rev-parse', 'HEAD');
  git('switch', '--quiet', '-c', 'change');
  const plan = (options) => planChecks(root, { examples: true, ...options });
  return { root, base, git, write, edit, enroll, plan };
}

const suiteFiles = (result) => result.selected.map(({ file }) => file.slice(app.length + 1));

test('steps 3 and 5 select their units and both consuming workflows, including an independent branch', (t) => {
  const fixture = checkout(t);
  fixture.edit(step(3));
  fixture.git('add', '.');
  fixture.git('commit', '--quiet', '-m', 'Change reusable step three');
  fixture.edit(step(5));
  const result = fixture.plan();
  assert.equal(result.mode, 'selective');
  assert.equal(result.baseline, fixture.base);
  assert.deepEqual(suiteFiles(result), ['primary.test.ts', 'secondary.test.ts', unit(3), unit(5)]);
  assert.deepEqual(result.deferred, [1, 2, 4, 6].map((id) => `${app}/${unit(id)}`));
  assert.deepEqual(result.selected[0].reasons, [
    `Workflow schedules changed step ${app}/${step(3)}`,
    `Workflow schedules changed step ${app}/${step(5)}`,
  ]);
  assert.deepEqual(suiteFiles(fixture.plan({ base: 'HEAD' })), ['primary.test.ts', unit(5)]);
});

test('a workflow edit selects its acceptance alone, and mixed changes add relevant step suites', (t) => {
  const fixture = checkout(t);
  fixture.edit('secondary.ts');
  assert.deepEqual(suiteFiles(fixture.plan()), ['secondary.test.ts']);
  fixture.edit(step(5));
  assert.deepEqual(suiteFiles(fixture.plan()), ['primary.test.ts', 'secondary.test.ts', unit(5)]);
});

test('enrolled test edits select that suite, and informational documentation defers all suites', (t) => {
  const fixture = checkout(t);
  fixture.write('docs/runbook.md');
  fixture.edit('README.md');
  const docs = fixture.plan();
  assert.equal(docs.mode, 'selective');
  assert.equal(docs.selected.length, 0);
  assert.equal(docs.deferred.length, 8);
  fixture.edit(unit(3));
  assert.deepEqual(suiteFiles(fixture.plan()), [unit(3)]);
});

test('renames, deletions, untracked files, and platform changes are never classified as isolated edits', (t) => {
  const { root, base, edit, write, plan } = checkout(t);
  renameSync(join(root, app, step(3)), join(root, app, 'steps/renamed.ts'));
  rmSync(join(root, app, step(5)));
  edit('another-test.ts');
  write('src/runtime.ts');
  assert.deepEqual(changedPaths(root, base), [
    `${app}/another-test.ts`, `${app}/steps/renamed.ts`, `${app}/${step(3)}`, `${app}/${step(5)}`, 'src/runtime.ts',
  ]);
  assert.equal(plan().mode, 'full');
});

test('changed inventory and unenrolled suites broaden verification', (t) => {
  const fixture = checkout(t);
  fixture.enroll(workflows.slice(0, 1));
  assert.equal(fixture.plan().mode, 'full');
  fixture.git('restore', '.');
  fixture.edit('unknown.test.ts');
  const result = fixture.plan();
  assert.equal(result.mode, 'full');
  assert.match(result.reasons[0], /Unenrolled suites/u);
});

test('missing baselines and explicit full verification never defer suites', (t) => {
  const fixture = checkout(t);
  assert.equal(fixture.plan({ base: 'missing-revision' }).mode, 'full');
  assert.equal(fixture.plan({ full: true }).mode, 'full');
  assert.deepEqual(fixture.plan({ full: true }).deferred, []);
});

test('an installed command can classify files in a nested checkout and detects changes outside the app', (t) => {
  const fixture = checkout(t);
  fixture.edit(step(5));
  const root = join(fixture.root, app);
  const result = planChecks(root);
  assert.equal(result.mode, 'selective');
  assert.deepEqual(result.selected.map(({ file }) => file), ['primary.test.ts', unit(5)]);
  fixture.write('package-lock.json', '{}');
  assert.equal(planChecks(root).mode, 'full');
});

test('the repository selects order host integration for order workflow and HTTP suite changes', (t) => {
  const fixture = checkout(t);
  const order = 'examples/create-order';
  const orderStep = 'steps/order/run.ts';
  const acceptance = 'workflows/order/order.test.mjs';
  const orderUnit = 'steps/order/run.test.ts';
  const orderWorkflow = 'workflows/order/workflow.ts';
  const hostSuites = ['tests/cli.test.mjs', 'tests/http.test.mjs', 'tests/recording.test.mjs'];
  const deliveryWorkflow = 'workflows/delivery/workflow.ts';
  const deliverySuite = 'workflows/delivery/delivery.test.mjs';
  for (const file of [orderStep, orderUnit, orderWorkflow, acceptance, deliveryWorkflow, deliverySuite, ...hostSuites]) {
    fixture.write(`${order}/${file}`);
  }
  fixture.write(`${order}/.owenflow-policy.json`, JSON.stringify({
    isolation: {
      steps: [{ path: orderStep, unit: [orderUnit] }],
      workflows: [
        { path: orderWorkflow, steps: [orderStep], acceptance: [acceptance], integration: hostSuites },
        { path: deliveryWorkflow, steps: [orderStep], acceptance: [deliverySuite], integration: [] },
      ],
    },
  }));
  const inspectorSuite = 'packages/inspect/test/inspector.test.mjs';
  fixture.write(inspectorSuite);
  for (const file of ['.dev/run-checks.mjs', 'tools/check-selection.mjs']) {
    fixture.write(file, readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
  }
  // Observe the repository runner's package invocation without building or installing the synthetic project.
  fixture.write('npm-fixture.mjs', 'console.log(JSON.stringify(process.argv.slice(2)));');
  fixture.git('add', '.');
  fixture.git('commit', '--quiet', '-m', 'Approve repository test fixtures');
  const baseline = fixture.git('rev-parse', 'HEAD');

  function check(...args) {
    const summary = join(fixture.root, 'check-output.txt');
    const stdout = execFileSync(process.execPath, [
      '.dev/run-checks.mjs', 'check', '--base', baseline, '--defer-workerd', ...args,
    ], {
      cwd: fixture.root, encoding: 'utf8',
      env: { ...process.env, npm_execpath: join(fixture.root, 'npm-fixture.mjs'), GITHUB_OUTPUT: summary },
    });
    const workerd = readFileSync(summary, 'utf8');
    rmSync(summary);
    return { stdout, workerd };
  }
  function assertSelection(result, { mode, worker, host, packageArgs }) {
    assert.ok(result.stdout.includes(`Verification mode: ${mode}`));
    assert.equal(result.workerd, `mode=${mode}
workerd=${worker}
`);
    for (const file of hostSuites) {
      const selected = host === true || host === file;
      assert.ok(result.stdout.includes(selected ? `Run ${order}/${file} —` : `Defer ${order}/${file}`));
    }
    assert.ok(result.stdout.includes(mode === 'full' ? `Run ${inspectorSuite} —` : `Defer ${inspectorSuite}`));
    assert.ok(result.stdout.includes(JSON.stringify(['run', 'check:package', '--', ...packageArgs])));
  }

  fixture.edit(step(3));
  assertSelection(check(), { mode: 'selective', worker: false, host: false, packageArgs: ['--smoke-only'] });
  fixture.git('restore', '.');
  fixture.write(`${order}/${deliveryWorkflow}`, '// changed delivery workflow\n');
  assertSelection(check(), { mode: 'selective', worker: false, host: false, packageArgs: ['--suite', deliverySuite] });
  fixture.git('restore', '.');
  fixture.write(`${order}/${orderWorkflow}`, '// changed order workflow\n');
  assertSelection(check(), {
    mode: 'selective', worker: true, host: true,
    packageArgs: [...hostSuites, acceptance].flatMap((file) => ['--suite', file]),
  });
  fixture.git('restore', '.');
  const httpSuite = 'tests/http.test.mjs';
  fixture.write(`${order}/${httpSuite}`, '// changed HTTP suite\n');
  assertSelection(check(), { mode: 'selective', worker: true, host: httpSuite, packageArgs: ['--suite', httpSuite] });
  fixture.git('restore', '.');
  fixture.write(`${order}/${orderUnit}`, '// changed unit suite\n');
  assertSelection(check(), { mode: 'selective', worker: false, host: false, packageArgs: ['--suite', orderUnit] });
  assertSelection(check('--full'), { mode: 'full', worker: true, host: true, packageArgs: [] });
  for (const file of ['package-lock.json', 'unknown.mjs']) {
    fixture.write(file, '{}');
    assertSelection(check(), { mode: 'full', worker: true, host: true, packageArgs: [] });
    rmSync(join(fixture.root, file));
  }
});
