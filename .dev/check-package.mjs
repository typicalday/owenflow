import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.env.npm_execpath;
assert.ok(npm, 'Run this check through npm run check:package');
const [option, destination, ...extra] = process.argv.slice(2);
assert.ok(option === undefined || option === '--retain' && destination?.trim() && extra.length === 0,
  'Usage: npm run check:package -- [--retain <new-directory>]');
const retained = destination === undefined ? undefined : resolve(destination);
if (retained !== undefined) {
  assert.ok(!lstatSync(retained, { throwIfNoEntry: false }), 'The retained package directory must not exist.');
}
const scratch = mkdtempSync(join(tmpdir(), 'owenflow-package-'));

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function run(script, args, cwd, stdio = ['ignore', 'pipe', 'inherit']) {
  return execFileSync(process.execPath, [script, ...args], { cwd, stdio, encoding: 'utf8' });
}

function commitFixture(directory, files) {
  const git = (...args) => execFileSync('git', args, { cwd: directory, encoding: 'utf8' });
  git('init', '--quiet', '--object-format=sha1');
  git('add', '--', ...files);
  git('-c', 'user.name=Fixture Owner', '-c', 'user.email=fixture@example.test', '-c', 'commit.gpgSign=false',
    'commit', '--quiet', '-m', 'Approve the independent consumer step');
  return git('rev-parse', 'HEAD').trim();
}

try {
  const [packed] = JSON.parse(run(npm, ['pack', '--json', '--pack-destination', scratch], root));
  const tarball = join(scratch, packed.filename);
  const testedDigest = sha256(readFileSync(tarball));
  const app = join(scratch, 'customer');
  const tools = join(scratch, 'trusted-tools');
  mkdirSync(join(app, 'steps'), { recursive: true });
  mkdirSync(tools);
  const files = new Set(packed.files.map(({ path }) => path));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(packed.name, '@typicalday/owenflow');
  assert.equal(packed.filename, `typicalday-owenflow-${pkg.version}.tgz`);
  const manifest = JSON.parse(execFileSync('tar', ['-xOzf', tarball, 'package/package.json'], { encoding: 'utf8' }));
  assert.equal(manifest.name, packed.name);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.version, packed.version);
  assert.equal(manifest.license, 'Apache-2.0');
  assert.ok(manifest.private === undefined || manifest.private === false, 'The packed private field must be absent or false');
  assert.equal(manifest.publishConfig?.access, 'public');
  if (/^\d+\.\d+\.\d+-/u.test(manifest.version)) {
    assert.equal(manifest.publishConfig?.tag, 'next', 'Prereleases must use the next distribution tag');
  }
  assert.deepEqual(manifest.exports, pkg.exports);
  assert.deepEqual(manifest.bin, pkg.bin);
  assert.deepEqual(manifest.dependencies, pkg.dependencies);
  assert.ok(files.has('README.md'), 'Missing README.md');
  assert.ok(files.has('LICENSE'), 'Missing LICENSE');
  for (const file of files) {
    assert.match(file, /^(?:README\.md|LICENSE|package\.json|dist\/src\/(?:core|verification)\/.+\.(?:js|d\.ts)|tools\/(?:policy|step-boundaries|step-scope)\.mjs)$/);
  }
  for (const target of Object.values(pkg.exports)) {
    assert.ok(files.has(target.types.slice(2)), `Missing declaration ${target.types}`);
    assert.ok(files.has(target.default.slice(2)), `Missing module ${target.default}`);
  }

  assert.equal(pkg.bin['owenflow-policy'], 'tools/policy.mjs');
  assert.ok(files.has(pkg.bin['owenflow-policy']));
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'owenflow-package-check', private: true, type: 'module' }));
  writeFileSync(join(tools, 'package.json'), JSON.stringify({ name: 'trusted-owenflow-policy-check', private: true }));
  run(npm, [
    'install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock',
    tarball,
  ], app);
  const installed = JSON.parse(run(npm, ['ls', '--omit=dev', '--all', '--json'], app));
  assert.deepEqual(Object.keys(installed.dependencies), [pkg.name]);
  assert.deepEqual(Object.keys(installed.dependencies[pkg.name].dependencies), ['@cfworker/json-schema']);
  for (const dependency of ['hono', 'typescript']) {
    assert.ok(!existsSync(join(app, 'node_modules', dependency)));
  }
  run(npm, [
    'install', '--save-dev', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock',
    tarball, 'typescript@5.9.3',
  ], tools);

  writeFileSync(join(app, 'contract.ts'), `
import { ArtifactDefinition } from "@typicalday/owenflow/artifact";
import type { Step } from "@typicalday/owenflow/step-api";

const quoteSchema = {
  type: "object", properties: { text: { type: "string" } }, required: ["text"],
} as const;
class OriginalQuote extends ArtifactDefinition<{ text: string }> {
  constructor() { super("quote.original", quoteSchema); }
}
class RevisedQuote extends ArtifactDefinition<{ text: string }> {
  constructor() { super("quote.revised", quoteSchema); }
}
export const original = new OriginalQuote();
export const revised = new RevisedQuote();
export type ReviseHandler = Step<{ original: typeof original }, { revised: typeof revised }>["run"];
`);
  const stepPath = 'steps/revise.ts';
  const initial = `import type { ReviseHandler } from "../contract.js";
export const revise: ReviseHandler = ({ inputs }) => ({ revised: { text: inputs.original.text } });
`;
  writeFileSync(join(app, stepPath), initial);
  writeFileSync(join(app, '.owenflow-policy.json'), JSON.stringify({ steps: [{ path: stepPath, contract: 'contract.ts' }] }));
  writeFileSync(join(app, 'consumer.mts'), `
import { compileWorkflow, describeWorkflow, runWorkflow } from "@typicalday/owenflow";
import type { TraceEvent } from "@typicalday/owenflow";
import { StepDefinition } from "@typicalday/owenflow/step-api";
import { planVerification } from "@typicalday/owenflow/verification";
import type { VerificationSuite } from "@typicalday/owenflow/verification";
import { original, revised } from "./contract.js";
import { revise } from "./steps/revise.js";

const step = new StepDefinition({
  id: "revise",
  inputs: { original },
  outputs: { revised },
  run: revise,
});
const workflow = compileWorkflow({ inputs: { original }, outputs: { revised }, steps: [step] });
const events: TraceEvent[] = [];
const result = await runWorkflow(workflow, {
  inputs: { original: { text: "  Owenflow  " } },
  onTrace(event) { events.push(event); },
});
const text: string = result.outputs.revised.text;
const suites: readonly VerificationSuite[] = [{ id: "revise-step", subjects: [{ kind: "step", step: "revise" }] }];
const plan = planVerification(workflow, suites, {
  baseline: { workflow, suites }, complete: true, changes: [{ kind: "implementation", step: "revise" }],
});
if (text !== "Owenflow" || describeWorkflow(workflow).steps.length !== 1 ||
    events.length !== 2 || events[0] !== result.trace[0] || events[1] !== result.trace[1] ||
    result.trace[0]?.inputs[0]?.artifactName !== "quote.original" ||
    result.trace[1]?.outputs[0]?.artifactName !== "quote.revised" ||
    result.trace[1]?.outputs[0]?.source.kind !== "step" || plan.mode !== "selective" ||
    plan.selected[0]?.id !== "revise-step") {
  throw new Error("Unexpected output from isolated Owenflow consumer");
}
console.log(JSON.stringify({ text, status: result.trace[1]?.status, selected: plan.selected[0]?.id }));
`);
  const base = commitFixture(app, ['package.json', 'consumer.mts', 'contract.ts', '.owenflow-policy.json', stepPath]);
  const valid = initial.replace('inputs.original.text', 'inputs.original.text.trim()');
  writeFileSync(join(app, stepPath), valid);
  const policy = join(tools, 'node_modules', '.bin', 'owenflow-policy');
  const policyArgs = [app, base, stepPath];
  run(policy, policyArgs, tools, 'inherit');
  const withoutTypeScript = spawnSync(process.execPath, [
    join(app, 'node_modules', '.bin', 'owenflow-policy'), ...policyArgs,
  ], { cwd: app, encoding: 'utf8' });
  assert.equal(withoutTypeScript.status, 1);
  assert.match(withoutTypeScript.stderr, /Install TypeScript in the trusted policy tool installation/u);
  const deny = (reason) => {
    const checked = spawnSync(process.execPath, [policy, ...policyArgs], { cwd: tools, encoding: 'utf8' });
    assert.equal(checked.status, 1, checked.stderr);
    assert.match(checked.stderr, reason);
  };
  writeFileSync(join(app, stepPath), valid.replace('({ revised:', '(fetch("https://example.test/"), { revised:'));
  deny(/ambient name fetch/u);
  writeFileSync(join(app, stepPath), valid);
  const graph = join(app, 'consumer.mts');
  const graphSource = readFileSync(graph, 'utf8');
  writeFileSync(graph, `${graphSource}// Changed the graph outside the delegated task.\n`);
  deny(/Out-of-scope paths:[\s\S]*consumer\.mts/u);
  writeFileSync(graph, graphSource);
  const inventory = join(app, '.owenflow-policy.json');
  const inventorySource = readFileSync(inventory, 'utf8');
  writeFileSync(inventory, JSON.stringify({ steps: [] }));
  deny(/Out-of-scope paths:[\s\S]*\.owenflow-policy\.json/u);
  writeFileSync(inventory, inventorySource);
  console.log('Consumer policy rejected an ambient effect and changes to the graph or inventory.');

  const tsc = join(tools, 'node_modules/typescript/bin/tsc');
  run(tsc, ['--module', 'NodeNext', '--target', 'ES2023', '--strict', '--outDir', 'dist', 'consumer.mts'], app, 'inherit');
  run(join(app, 'dist/consumer.mjs'), [], app, 'inherit');

  const createOrder = join(scratch, 'create-order');
  cpSync(join(root, 'examples/create-order'), createOrder, { recursive: true });
  writeFileSync(join(createOrder, 'package.json'), JSON.stringify({ name: 'create-order-check', private: true, type: 'module' }));
  run(npm, [
    'install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock',
    tarball, `hono@${pkg.devDependencies.hono}`, `@types/node@${pkg.devDependencies['@types/node']}`,
  ], createOrder);
  const orderSteps = ['read-order', 'price-order', 'allocate-stock', 'quote-delivery', 'total-order', 'decide-order'].map((step) => ({
    path: `steps/${step}/run.ts`, contract: `steps/${step}/contract.ts`, test: `steps/${step}/run.test.ts`,
  }));
  const orderInventory = JSON.parse(readFileSync(join(createOrder, '.owenflow-policy.json'), 'utf8'));
  assert.deepEqual(orderInventory.steps, orderSteps.map(({ path, contract }) => ({ path, contract })));
  const verifierFiles = ['verify.mjs', 'verification-suites.mjs', '.owenflow-policy.json'];
  for (const file of verifierFiles) cpSync(join(createOrder, file), join(tools, file));
  const orderBase = commitFixture(createOrder, [
    ...verifierFiles, 'package.json', 'README.md', 'order.test.mjs', 'cli.ts', 'http.ts',
    'interfaces.ts', 'schemas.ts', 'artifacts.ts', 'create-order.ts', 'workflow.ts',
    ...orderSteps.flatMap(({ path, contract, test }) => [path, contract, test]),
  ]);
  for (const { path: step } of orderSteps) {
    const path = join(createOrder, step);
    const contents = readFileSync(path, 'utf8');
    writeFileSync(path, `// Candidate step edit\n${contents}`);
    run(policy, [createOrder, orderBase, step], tools, 'inherit');
    writeFileSync(path, contents);
  }
  run(tsc, [
    '--module', 'NodeNext', '--target', 'ES2023', '--strict', '--types', 'node',
    '--rewriteRelativeImportExtensions', '--outDir', 'dist', 'cli.ts', 'http.ts', ...orderSteps.map(({ test }) => test),
  ], createOrder, 'inherit');
  const stripTypes = ['--experimental-strip-types'];
  run('--disable-warning=ExperimentalWarning', [...stripTypes, 'verify.mjs'], createOrder, 'inherit');

  const orderVerifier = [...stripTypes, 'verify.mjs', '--app', createOrder,
    '--step', 'price-order', '--base', orderBase, '--policy', policy];
  const pricePath = join(createOrder, 'steps/price-order/run.ts');
  const priceSource = readFileSync(pricePath, 'utf8');
  writeFileSync(pricePath, `// Delegated implementation candidate\n${priceSource}`);
  const selected = run('--disable-warning=ExperimentalWarning', orderVerifier, tools);
  assert.match(selected, /Verification mode: selective/u);
  assert.deepEqual([...selected.matchAll(/^Run (\S+) —/gmu)].map(([, id]) => id), ['price-order-unit', 'order-acceptance']);
  assert.match(selected, /Defer quote-delivery-unit/u);
  writeFileSync(pricePath, priceSource);
  const protectedTest = join(createOrder, 'steps/price-order/run.test.ts');
  writeFileSync(protectedTest, `// Out-of-scope test edit\n${readFileSync(protectedTest, 'utf8')}`);
  const protectedRefusal = spawnSync(process.execPath, orderVerifier, { cwd: tools, encoding: 'utf8' });
  assert.equal(protectedRefusal.status, 1);
  assert.match(protectedRefusal.stderr, /Out-of-scope paths:[\s\S]*steps\/price-order\/run\.test\.ts/u);
  assert.doesNotMatch(protectedRefusal.stdout, /Verification mode/u);
  console.log('Trusted order verification selected the pricing and integration suites and refused a test edit.');

  const testedBytes = readFileSync(tarball);
  assert.equal(sha256(testedBytes), testedDigest, 'The tarball changed during the package checks.');
  if (retained !== undefined) {
    mkdirSync(retained);
    try {
      writeFileSync(join(retained, packed.filename), testedBytes, { flag: 'wx' });
      writeFileSync(join(retained, 'SHA256SUMS'), `${testedDigest}  ${packed.filename}\n`, { flag: 'wx' });
    } catch (error) {
      rmSync(retained, { recursive: true, force: true });
      throw error;
    }
    console.log(`Retained the tested package in ${retained}.`);
  }
  console.log(`Verified ${packed.name}@${packed.version} in an isolated project (${packed.entryCount} files, ${packed.size} packed bytes).`);
  console.log(`SHA-256 ${testedDigest}  ${packed.filename}`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
