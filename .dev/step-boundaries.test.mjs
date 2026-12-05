import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { checkStepBoundaries } from './check-step-boundaries.mjs';

const step = 'examples/normalize-message/steps/normalize.ts';
const workflow = 'examples/normalize-message/workflow.ts';
const contracts = 'examples/normalize-message/contracts.ts';
const validWorkflow = "import { normalize } from './steps/normalize.ts';\n";
const validStep = `
import type { NormalizeMessageHandler } from '../contracts.ts';
export const normalize: NormalizeMessageHandler = ({ inputs, signal }) => {
  const parts = Array.from(inputs.request.message.trim().split(/\\s+/u));
  let count = 0;
  for (const part of parts) { if (part.length > 0) count += 1; }
  if (signal.aborted) throw new Error('cancelled');
  return { result: { message: parts.join(' '), words: count } } as const;
};`;

function write(root, file, content) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
}

function fixture(t, stepSource) {
  const root = mkdtempSync(join(os.tmpdir(), 'owenflow-policy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, 'src/core/index.ts', '');
  write(root, 'src/core/step-api.ts', '');
  write(root, contracts, '');
  write(root, workflow, validWorkflow);
  write(root, step, stepSource);
  return root;
}

test('accepts business reason values from validated input paths and output literals', (t) => {
  const direct = 'export const normalize = ({ inputs: data }) => ({ reason: data.request.reason });';
  const destructured = 'export const normalize = (context) => { const { reason } = context.inputs.request; return { reason }; };';
  for (const source of [direct, destructured]) {
    assert.deepEqual(checkStepBoundaries(fixture(t, source)), []);
  }
});

function withStatement(statement) {
  return `export const normalize = () => { ${statement} };`;
}

const rejected = [
  ['sibling step import', "import type { other } from './other.ts';", /approved modules/],
  ['raw Node import', "import { readFileSync } from 'node:fs';", /approved modules/],
  ['runtime contract import', "import { messageInput } from '../contracts.ts';", /Use import type/],
  ['unscoped package import', "import type { Step } from 'owenflow/step-api';", /approved modules/],
  ['scoped package root in a step', "import type { Step } from '@typicalday/owenflow';", /approved modules/],
  ['scoped verification import in a step', "import type { VerificationSuite } from '@typicalday/owenflow/verification';", /approved modules/],
  ['scoped runtime step API import', "import { defineStep } from '@typicalday/owenflow/step-api';", /Use import type/],
  ['path alias', "import type { other } from '@alias';", /approved modules/],
  ['re-export escape', "export { other } from '../contracts.ts';", /re-exports/],
  ['import equals alias', "import raw = require('node:fs');", /import aliases/],
  ['dynamic import', withStatement("return import('node:fs');"), /dynamic imports/],
  ['type import expression', 'type Fs = typeof import("node:fs");', /dynamic imports/],
  ['fetch', withStatement('return fetch("http://example.test");'), /ambient name fetch/],
  ['global object', withStatement('return globalThis;'), /ambient name globalThis/],
  ['require alias', withStatement('const read = require; return read("node:fs");'), /ambient name require/],
  ['host shorthand', withStatement('return { fetch };'), /ambient name fetch/],
  ['ambient process', withStatement('return process.env;'), /ambient name process/],
  ['clock', withStatement('return Date.now();'), /ambient name Date/],
  ['timer', withStatement('setTimeout(() => {}, 0);'), /ambient name setTimeout/],
  ['abort timer', withStatement('return AbortSignal.timeout(10);'), /ambient name AbortSignal/],
  ['abort reason', 'export const normalize = ({ signal }) => signal.reason;', /Member reason/],
  ['destructured abort reason', 'export const normalize = ({ signal }) => { const { reason } = signal; return reason; };', /Member reason/],
  ['aliased abort reason', 'export const normalize = (context) => { const signal = context.signal; return signal.reason; };', /Member reason/],
  ['reassigned context path', 'export const normalize = (context) => { context = {}; return context.inputs.request.reason; };', /input binding unchanged/],
  ['evaluation', withStatement('return eval("1");'), /ambient name eval/],
  ['function constructor', withStatement('return new Function("return 1");'), /ambient name Function/],
  ['constructor escape', withStatement('return (() => {}).constructor;'), /Member constructor/],
  ['computed alias', withStatement('const key = "constructor"; return (() => {})[key];'), /Computed member/],
  ['destructured escape', withStatement('const { constructor: fn } = (() => {}); return fn;'), /Member constructor/],
  ['unsafe cast', withStatement('return 1 as unknown as string;'), /Remove the assertion/],
  ['any annotation', withStatement('const value: any = 1; return value;'), /Replace any/],
  ['non-null assertion', withStatement('const value = null; return value!;'), /Remove the assertion/],
  ['suppression directive', '// @ts-nocheck\n', /suppression directive/],
  ['reference directive', '/// <reference types="node" />\n', /triple-slash reference/],
  ['ambient declaration', 'declare const fetch: (url: string) => string;\n', /Ambient declarations/],
  ['mutable module state', "let shared = '';\n", /Only type declarations/],
  ['mutable constant outside handler', 'const shared: string[] = [];\n', /Only type declarations/],
  ['direct intrinsic write', withStatement('Array.isArray = () => false;'), /Writes to members/],
  ['aliased intrinsic write', withStatement('const array = Array; array.isArray = () => false;'), /Writes to members/],
  ['intrinsic passed to a local mutator', withStatement('try { [].push.call(Array, 1); } catch {}'), /ambient name Array/],
  ['builtin receiver rebinding', withStatement('return [].push.call({ length: 0 }, 1);'), /Member call/],
  ['destructuring write', withStatement('({ length: Array.length } = { length: 2 });'), /destructuring targets/],
  ['global delete', withStatement('delete Array.isArray;'), /Writes to members/],
];

for (const [name, source, evidence] of rejected) {
  test(`rejects ${name}`, (t) => {
    const candidate = source.startsWith('export const normalize') ? source : `${source}\n${validStep}`;
    const findings = checkStepBoundaries(fixture(t, candidate));
    assert.ok(findings.some((finding) => evidence.test(finding)), findings.join('\n'));
  });
}

test('accepts typed local work and a literal const assertion', (t) => {
  assert.deepEqual(checkStepBoundaries(fixture(t, validStep)), []);
});

test('accepts the scoped workflow entry and step API type import', (t) => {
  const root = fixture(t, `import type { Step } from '@typicalday/owenflow/step-api';\n${validStep}`);
  write(root, workflow, `import { compileWorkflow } from '@typicalday/owenflow';\n${validWorkflow}`);
  assert.deepEqual(checkStepBoundaries(root), []);
});

test('checks sources by directory and rejects workflow imports outside the step inventory', (t) => {
  const root = fixture(t, validStep);
  write(root, 'examples/normalize-message/unsafe.ts', validStep);
  write(root, workflow, "import { normalize } from './unsafe.ts';\n");
  write(root, 'examples/normalize-message/steps/helper.js', '');
  symlinkSync('../unsafe.ts', join(root, 'examples/normalize-message/steps/link.ts'));
  const findings = checkStepBoundaries(root);
  assert.ok(findings.some((finding) => /workflow\.ts.*approved modules/u.test(finding)), findings.join('\n'));
  assert.ok(findings.some((finding) => /helper\.js.*regular .ts/u.test(finding)), findings.join('\n'));
  assert.ok(findings.some((finding) => /link\.ts.*regular .ts/u.test(finding)), findings.join('\n'));
});

const scopeChecker = fileURLToPath(new URL('./check-step-scope.mjs', import.meta.url));

function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function scopeFixture(t) {
  const root = fixture(t, validStep);
  git(root, 'init', '-q');
  git(root, 'add', '.');
  git(root, '-c', 'user.name=Policy Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'Baseline');
  const base = git(root, 'rev-parse', 'HEAD').trim();
  return { root, check: () => spawnSync(process.execPath, [scopeChecker, base, step], { cwd: root, encoding: 'utf8' }) };
}

test('scope guard accepts an approved existing step edited in index and checkout', (t) => {
  const { root, check } = scopeFixture(t);
  write(root, step, validStep.replace('count += 1', 'count++'));
  git(root, 'add', step);
  write(root, step, `${validStep}\n`);
  write(root, 'node_modules/dep/index.js', '');
  write(root, '.dev/workerd/node_modules/dep/index.js', '');
  write(root, 'dist/script.js', '');
  const result = check();
  assert.equal(result.status, 0, result.stderr);
});

for (const [name, edit, message] of [
  ['unstaged contract edit', (root) => write(root, contracts, '// changed'), /contracts\.ts/],
  ['staged contract edit restored in the checkout', (root) => {
    write(root, contracts, '// staged');
    git(root, 'add', contracts);
    write(root, contracts, '');
  }, /contracts\.ts/],
  ['committed contract edit restored in the index', (root) => {
    write(root, contracts, '// committed');
    git(root, 'add', contracts);
    git(root, '-c', 'user.name=Policy Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'Candidate');
    write(root, contracts, '');
    git(root, 'add', contracts);
  }, /contracts\.ts/],
  ['tracked path hidden by Git index flags', (root) => {
    git(root, 'update-index', '--assume-unchanged', contracts);
    write(root, contracts, '// hidden');
  }, /Hidden paths/],
  ['new source ignored by Git configuration', (root) => {
    write(root, '.git/info/exclude', 'hidden.ts\n');
    write(root, 'hidden.ts', '');
  }, /hidden\.ts/],
  ['renamed step', (root) => renameSync(join(root, step), join(root, step.replace(/normalize\.ts$/u, 'other.ts'))), /Retain .*normalize\.ts/],
]) {
  test(`scope guard rejects ${name}`, (t) => {
    const { root, check } = scopeFixture(t);
    edit(root);
    const result = check();
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  });
}
