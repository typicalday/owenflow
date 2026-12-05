import { execFileSync } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

export const inventoryPath = '.owenflow-policy.json';

function git(args, cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  return execFileSync('git', [
    '--no-replace-objects', '--literal-pathspecs', '-c', 'core.filemode=true',
    '-c', 'core.fsmonitor=false', ...args,
  ], { cwd, env, encoding: 'utf8' });
}

export function approvedCheckout(candidate, base) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(base ?? '')) {
    throw new Error('Provide the full approved base commit SHA.');
  }
  const root = git(['rev-parse', '--show-toplevel'], candidate).trimEnd();
  if (realpathSync(candidate) !== realpathSync(root) || git(['rev-parse', '--verify', `${base}^{commit}`], root).trim() !== base) {
    throw new Error('Provide the candidate checkout root and its full approved base commit SHA.');
  }
  return root;
}

export function isSourcePath(path) {
  return typeof path === 'string' && /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.ts$/u.test(path) &&
    !path.endsWith('.d.ts') && !path.endsWith('\n');
}

export function requireBaselineFile(root, base, path) {
  const entry = git(['ls-tree', '-z', base, '--', path], root);
  if (!/^100644 blob [a-f0-9]+\t/u.test(entry)) {
    throw new Error(`The approved base must contain a regular, non-executable file at ${path}.`);
  }
}

export function readBaselineFile(root, base, path) {
  requireBaselineFile(root, base, path);
  return git(['show', `${base}:${path}`], root);
}

function requireCandidateFile(root, path) {
  const parts = path.split('/');
  for (let length = 1; length < parts.length; length += 1) {
    const directory = join(root, ...parts.slice(0, length));
    if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`Retain the real directories leading to ${path}.`);
    }
  }
  const file = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (!file?.isFile() || (file.mode & 0o111) !== 0) {
    throw new Error(`Retain ${path} as a regular, non-executable file.`);
  }
}

export function checkStepScope(root, base, step, extraOutputs = []) {
  if (!isSourcePath(step)) throw new Error('Provide the exact approved TypeScript step path.');
  requireBaselineFile(root, base, step);
  requireCandidateFile(root, step);

  const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z'];
  const changed = new Set([
    ...git([...diff, base, 'HEAD', '--'], root).split('\0'),
    ...git([...diff, base, '--'], root).split('\0'),
    ...git([...diff, '--cached', base, '--'], root).split('\0'),
    ...git([
      'ls-files', '-z', '--others', '--exclude=/node_modules/', '--exclude=/dist/',
      ...extraOutputs.map((directory) => `--exclude=/${directory}/`),
    ], root).split('\0'),
  ]);
  changed.delete('');
  changed.delete(step);
  if (changed.size > 0) {
    const paths = [...changed].sort().map((path) => `- ${JSON.stringify(path)}`).join('\n');
    throw new Error(`Only ${step} may change. Out-of-scope paths:\n${paths}`);
  }
  const hiddenTrackedPaths = git(['ls-files', '-v', '-z'], root).split('\0')
    .filter((entry) => /^[a-zS] /u.test(entry)).map((entry) => JSON.stringify(entry.slice(2)));
  if (hiddenTrackedPaths.length > 0) {
    throw new Error(`Use a full checkout with visible tracked paths. Hidden paths: ${hiddenTrackedPaths.join(', ')}`);
  }
}
