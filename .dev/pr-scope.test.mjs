import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { decidePullRequestScope } from './check-pr-scope.mjs';

const repository = 'typicalday/owenflow';
const repoPath = `/repos/${repository}`;
const pullPath = `${repoPath}/pulls/14`;
const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const mergeBase = 'c'.repeat(40);
const step = 'examples/normalize-message/steps/normalize-message/run.ts';
const reviewer = 20;
const author = 10;
const task = { pullRequest: 14, authorId: author, path: step };
const edit = { filename: step, status: 'modified' };
const documentation = { filename: 'README.md', status: 'modified' };
const approval = {
  id: 3,
  user: { id: reviewer, type: 'User' },
  commit_id: head,
  state: 'APPROVED',
  body: `Owenflow platform scope approved for ${head}`,
};

function fixture({
  files = [edit], reviews = [], delegatedPaths = [step], platformApproverIds = [], stepTasks = [], headMode = '100644',
  latest = {}, changedFiles = files.length, truncated = false,
} = {}) {
  const requests = [];
  const routes = new Map();
  const pull = {
    number: 14,
    state: 'open',
    changed_files: changedFiles,
    user: { id: author },
    base: { repo: { full_name: repository }, ref: 'main', sha: base },
    head: { sha: head },
  };
  let reads = 0;
  routes.set(pullPath, () => (reads++ === 0 ? pull : { ...pull, ...latest }));
  for (let index = 0; index < files.length; index += 100) {
    routes.set(`${pullPath}/files?per_page=100&page=${1 + index / 100}`, () => files.slice(index, index + 100));
  }
  routes.set(`${pullPath}/reviews?per_page=100&page=1`, () => reviews);
  routes.set(`${repoPath}/compare/${base}...${head}?per_page=1`, () => ({ merge_base_commit: { sha: mergeBase } }));
  for (const [commit, mode, seed] of [[mergeBase, '100644', 100], [head, headMode, 200]]) {
    const objectId = (index) => (seed + index).toString(16).padStart(40, '0');
    routes.set(`${repoPath}/git/commits/${commit}`, () => ({ sha: commit, tree: { sha: objectId(0) } }));
    const parts = step.split('/');
    for (const [index, name] of parts.entries()) {
      const isDirectory = index < parts.length - 1;
      routes.set(`${repoPath}/git/trees/${objectId(index)}`, () => ({
        sha: objectId(index), truncated,
        tree: [{ path: name, type: isDirectory ? 'tree' : 'blob', mode: isDirectory ? '040000' : mode, sha: objectId(index + 1) }],
      }));
    }
  }
  return {
    requests,
    run: () => decidePullRequestScope({
      repository, number: 14, base, head,
      policy: { delegatedPaths, stepTasks, platformApproverIds },
      get: async (path) => {
        requests.push(path);
        assert.ok(routes.has(path), `Unexpected request ${path}`);
        return routes.get(path)();
      },
    }),
  };
}

test('owner review covers every path except the exact delegated implementations', () => {
  const policy = JSON.parse(readFileSync(new URL('./pr-scope-policy.json', import.meta.url), 'utf8'));
  const owners = readFileSync(new URL('../.github/CODEOWNERS', import.meta.url), 'utf8')
    .split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(owners, ['* @alexattd', ...policy.delegatedPaths.map((path) => `/${path}`)]);
});

test('a contract or unit suite cannot be enrolled as a delegated handler', async () => {
  for (const file of ['contract.ts', 'run.test.ts']) {
    const path = step.replace('run.ts', file);
    await assert.rejects(fixture({ delegatedPaths: [path], files: [{ filename: path, status: 'modified' }] }).run(),
      /invalid delegatedPaths/);
  }
});

test('existing delegated step-only change checks regular files on merge base and head', async () => {
  const { run, requests } = fixture();
  assert.deepEqual(await run(), { kind: 'step-only', path: step });
  assert.ok(requests.includes(`${repoPath}/git/commits/${mergeBase}`));
  assert.ok(requests.includes(`${repoPath}/git/commits/${head}`));
  assert.ok(!requests.some((path) => path.includes('/reviews') || path.includes('/blobs')));
});

test('designated task may edit precisely its assigned step by its assigned author', async () => {
  assert.deepEqual(await fixture({ stepTasks: [task] }).run(), { kind: 'step-only', path: step });
  await assert.rejects(fixture({ stepTasks: [{ ...task, authorId: reviewer }] }).run(), /PR author/);
  await assert.rejects(fixture({ stepTasks: [task], files: [documentation] }).run(), /Designated step task/);
  await assert.rejects(fixture({
    stepTasks: [task], files: [edit, documentation], platformApproverIds: [reviewer], reviews: [approval],
  }).run(), /Designated step task/);
});

test('changes to written guidance follow the platform approval rule', async () => {
  const files = [documentation, { filename: 'docs/getting-started.md', status: 'added' }];
  await assert.rejects(fixture({ files }).run(), /No platform reviewers/);
});

test('platform ownership applies to new files, controls and moves in either direction', async () => {
  for (const path of ['.github/workflows/checks.yml', '.github/CODEOWNERS', '.dev/pr-scope-policy.json',
    'examples/create-order/hosts/capture-profiles.mjs', 'tools/check-selection.mjs', 'examples/app/.owenflow-policy.json',
    'examples/app/steps/new/run.ts', 'examples/app/steps/existing/contract.ts', 'new-layer/control.ts']) {
    for (const file of [{ filename: path, status: 'added' }, { filename: path, status: 'removed' },
      { filename: 'docs/old.md', previous_filename: path, status: 'renamed' },
      { filename: path, previous_filename: 'docs/old.md', status: 'renamed' }]) {
      const files = [file];
      await assert.rejects(fixture({ files, platformApproverIds: [reviewer] }).run(), /independent trusted reviewer/);
      assert.equal((await fixture({ files, reviews: [approval], platformApproverIds: [reviewer] }).run()).kind,
        'approved-platform-change');
    }
  }
});

for (const [name, files] of [
  ['edit a reusable domain step', [{ filename: 'examples/orders/domain/shipping/steps/base-rate/run.ts', status: 'modified' }]],
  ['edit plus README', [edit, documentation]],
  ['edit plus candidate policy rewrite', [edit, { filename: '.dev/pr-scope-policy.json', status: 'modified' }]],
  ['rename outside the step directory', [{ filename: 'outside.ts', previous_filename: step, status: 'renamed' }]],
  ['remove and add under a different name', [{ ...edit, status: 'removed' }, { filename: 'outside.ts', status: 'added' }]],
  ['edit more than one step', [edit, { ...edit, filename: 'examples/normalize-message/steps/second.ts' }]],
]) {
  test(`existing step scope denies ${name} with no configured independent reviewer`, async () => {
    await assert.rejects(fixture({ files }).run(), /No platform reviewers/);
  });
}

test('a symlink or executable cannot pass as a step-only change', async () => {
  for (const headMode of ['120000', '100755']) {
    await assert.rejects(fixture({ headMode }).run(), /No platform reviewers/);
  }
});

test('trusted explicit review permits independent platform changes for this exact head', async () => {
  assert.deepEqual(await fixture({ files: [edit, documentation], reviews: [approval], platformApproverIds: [reviewer] }).run(), {
    kind: 'approved-platform-change', reviewerId: reviewer, reviewId: approval.id,
  });
});

for (const [name, reviews, platformApproverIds] of [
  ['old head', [{ ...approval, commit_id: mergeBase }], [reviewer]],
  ['generic approval', [{ ...approval, body: 'LGTM' }], [reviewer]],
  ['untrusted reviewer', [approval], [reviewer + 1]],
  ['self approval', [{ ...approval, user: { id: author, type: 'User' } }], [author]],
  ['bot approval', [{ ...approval, user: { id: reviewer, type: 'Bot' } }], [reviewer]],
  ['dismissal', [{ ...approval, state: 'DISMISSED' }], [reviewer]],
  ['later change request', [approval, { ...approval, id: 4, state: 'CHANGES_REQUESTED' }], [reviewer]],
]) {
  test(`denies a widened existing step change with ${name}`, async () => {
    await assert.rejects(fixture({ files: [edit, documentation], reviews, platformApproverIds }).run(),
      /independent trusted reviewer/);
  });
}

test('fails closed on stale, incomplete, or structurally ambiguous metadata', async () => {
  await assert.rejects(fixture({ latest: { head: { sha: mergeBase } } }).run(), /base, or head changed/);
  await assert.rejects(fixture({ changedFiles: 2 }).run(), /complete PR metadata/);
  await assert.rejects(fixture({ truncated: true }).run(), /complete Git tree/);
  await assert.rejects(fixture({ files: [edit, edit] }).run(), /duplicate/);
  await assert.rejects(fixture({ files: [{ status: 'renamed', filename: 'new.ts' }] }).run(), /original path/);
});

test('looks beyond the first page for an existing step touched by a large PR', async () => {
  const files = Array.from({ length: 100 }, (_, id) => ({ filename: `docs/${id}.md`, status: 'added' }));
  await assert.rejects(fixture({ files: [...files, edit] }).run(), /No platform reviewers/);
});

test('classifies actual Git tree modes for an ordinary edit and a symlink replacement', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'owenflow-pr-scope-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trimEnd();
  const commit = (message) => {
    git('add', '--', step);
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', '-c', 'commit.gpgSign=false', 'commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  const source = join(root, step);
  mkdirSync(dirname(source), { recursive: true });
  writeFileSync(source, 'export const normalize = () => "baseline";\n');
  const approved = commit('Baseline');
  writeFileSync(source, 'export const normalize = () => "candidate";\n');
  const safe = commit('Edit step');
  rmSync(source);
  symlinkSync('missing.ts', source);
  const symlink = commit('Replace step');

  async function decide(candidate) {
    const gitBase = git('merge-base', approved, candidate);
    const [status, filename] = git('diff', '--name-status', '--no-renames', `${approved}...${candidate}`).split('\t');
    const files = [{ filename, status: { M: 'modified', T: 'changed' }[status] }];
    return decidePullRequestScope({
      repository, number: 14, base: approved, head: candidate,
      policy: { delegatedPaths: [step], stepTasks: [], platformApproverIds: [] },
      async get(path) {
        if (path === pullPath) return {
          number: 14, state: 'open', changed_files: 1, user: { id: author },
          base: { repo: { full_name: repository }, ref: 'main', sha: approved }, head: { sha: candidate },
        };
        if (path.startsWith(`${pullPath}/files?`)) return files;
        if (path.startsWith(`${repoPath}/compare/`)) return { merge_base_commit: { sha: gitBase } };
        const sha = path.split('/').at(-1);
        if (path.startsWith(`${repoPath}/git/commits/`)) return { sha, tree: { sha: git('rev-parse', `${sha}^{tree}`) } };
        assert.ok(path.startsWith(`${repoPath}/git/trees/`));
        const tree = git('ls-tree', sha).split('\n').map((entry) => {
          const [, mode, type, child, name] = /^(\d+) (\w+) ([a-f0-9]+)\t(.+)$/u.exec(entry);
          return { path: name, mode, type, sha: child };
        });
        return { sha, tree, truncated: false };
      },
    });
  }

  assert.deepEqual(await decide(safe), { kind: 'step-only', path: step });
  await assert.rejects(decide(symlink), /No platform reviewers/);
});
