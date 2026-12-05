import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
