import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fullSuites, runTests } from '../tools/check-selection.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.env.npm_execpath;
assert.ok(npm, 'Run this check through npm run check:package');
const { values } = parseArgs({
  options: {
    retain: { type: 'string' },
    suite: { type: 'string', multiple: true },
    'smoke-only': { type: 'boolean' },
  },
});
assert.ok(!(values['smoke-only'] && values.suite), 'Use --smoke-only on its own.');
const fullExamples = !values['smoke-only'] && !values.suite;
const recordingSuite = 'tests/recording.test.mjs';
const checksInspector = fullExamples || values.suite?.includes(recordingSuite);
const examplesMode = fullExamples ? 'full' : 'selective';
const retained = values.retain === undefined ? undefined : resolve(values.retain);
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
  const recordingSchema = 'dist/src/recording/invocation-record.schema.json';
  assert.ok(files.has(recordingSchema), 'Missing portable recording schema');
  for (const file of files) {
    if (file === recordingSchema) continue;
    if (file.startsWith('dist/src/')) {
      const source = file.slice('dist/'.length).replace(/\.(?:js|d\.ts)$/u, '.ts');
      assert.ok(existsSync(join(root, source)), `Packed build output has no current source: ${file}`);
    }
    assert.match(file, /^(?:README\.md|LICENSE|package\.json|dist\/src\/(?:core|recording|adapters\/r2|verification)\/.+\.(?:js|d\.ts)|tools\/(?:adapter-isolation|application-isolation|check|check-selection|declaration-isolation|npm-dependency-tree|test-isolation|policy|step-boundaries|step-dependency-report|step-scope)\.mjs)$/);
  }
  for (const target of Object.values(pkg.exports)) {
    if (typeof target === 'string') {
      assert.ok(files.has(target.slice(2)), `Missing exported file ${target}`);
      continue;
    }
    assert.ok(files.has(target.types.slice(2)), `Missing declaration ${target.types}`);
    assert.ok(files.has(target.default.slice(2)), `Missing module ${target.default}`);
  }

  assert.equal(pkg.bin['owenflow-policy'], 'tools/policy.mjs');
  assert.ok(files.has(pkg.bin['owenflow-policy']));
  assert.equal(pkg.bin['owenflow-check'], 'tools/check.mjs');
  assert.ok(files.has(pkg.bin['owenflow-check']));
  assert.equal(pkg.bin['owenflow-inspect'], undefined);
  assert.equal(pkg.exports['./adapters/filesystem'], undefined);
  for (const module of ['step-dependency-report', 'npm-dependency-tree']) {
    assert.ok(files.has(`tools/${module}.mjs`), `Missing dependency reporting module ${module}`);
  }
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
  const inspectorBin = join(app, 'node_modules/.bin/owenflow-inspect');
  assert.ok(!existsSync(inspectorBin), 'The core installation exposed the optional inspector command');
  // Run the portable probe in the core-only consumer.
  const installedProbe = join(app, 'recording-consumer.mjs');
  cpSync(join(root, '.dev/fixtures/recording-consumer.mjs'), installedProbe);
  run(installedProbe, [], scratch);

  rmSync(installedProbe);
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

  let inspectorTarball;
  if (checksInspector) {
    const [inspector] = JSON.parse(run(npm, [
      'pack', '--workspace', '@typicalday/owenflow-inspect', '--json', '--pack-destination', scratch,
    ], root));
    assert.equal(inspector.name, '@typicalday/owenflow-inspect');
    assert.equal(inspector.filename, `typicalday-owenflow-inspect-${pkg.version}.tgz`);
    inspectorTarball = join(scratch, inspector.filename);
    const inspectorDigest = sha256(readFileSync(inspectorTarball));
    const inspectorManifest = JSON.parse(execFileSync('tar', [
      '-xOzf', inspectorTarball, 'package/package.json',
    ], { encoding: 'utf8' }));
    assert.equal(inspectorManifest.name, inspector.name);
    assert.equal(inspectorManifest.version, pkg.version);
    assert.equal(inspectorManifest.license, 'Apache-2.0');
    assert.deepEqual(inspectorManifest.publishConfig, manifest.publishConfig);
    assert.deepEqual(inspectorManifest.peerDependencies, { [pkg.name]: pkg.version });
    assert.equal(inspectorManifest.dependencies, undefined);
    assert.deepEqual(inspectorManifest.bin, { 'owenflow-inspect': 'cli.mjs' });
    assert.deepEqual(inspectorManifest.exports, {
      './filesystem': { types: './filesystem/store.d.mts', default: './filesystem/store.mjs' },
    });
    assert.deepEqual(inspector.files.map(({ path }) => path).sort(), [
      'LICENSE', 'README.md', 'cli.mjs', 'filesystem/store.d.mts', 'filesystem/store.mjs',
      'package.json', 'server.mjs', 'ui/app.mjs', 'ui/dom.mjs', 'ui/graph.mjs',
      'ui/index.html', 'ui/record.mjs', 'ui/style.css',
    ]);

    const local = join(scratch, 'local-inspector');
    mkdirSync(local);
    writeFileSync(join(local, 'package.json'), JSON.stringify({ name: 'owenflow-inspector-check', private: true, type: 'module' }));
    run(npm, [
      'install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock',
      tarball, inspectorTarball,
    ], local);
    const localInstalled = JSON.parse(run(npm, ['ls', '--omit=dev', '--all', '--json'], local));
    assert.deepEqual(Object.keys(localInstalled.dependencies).sort(), [pkg.name, inspector.name]);
    assert.equal(localInstalled.dependencies[inspector.name].dependencies[pkg.name].version, pkg.version);
    const localBin = join(local, 'node_modules/.bin/owenflow-inspect');
    assert.match(run(localBin, ['--help'], local), /owenflow-inspect/);
    const localProbe = join(local, 'recording-consumer.mjs');
    cpSync(join(root, '.dev/fixtures/recording-consumer.mjs'), localProbe);
    run(localProbe, [localBin], local);
    writeFileSync(join(local, 'filesystem-consumer.mts'), `
import type { RecordingSink } from "@typicalday/owenflow/recording";
import { fileRecordingSink, listRecordings } from "@typicalday/owenflow-inspect/filesystem";
import type { RecordingSummary } from "@typicalday/owenflow-inspect/filesystem";

const sink: RecordingSink = fileRecordingSink("recordings");
const list: Promise<RecordingSummary[]> = listRecordings("recordings");
void [sink, list];
`);
    run(tsc, ['--module', 'NodeNext', '--target', 'ES2023', '--strict', '--noEmit', 'filesystem-consumer.mts'], local, 'inherit');
    assert.equal(sha256(readFileSync(inspectorTarball)), inspectorDigest, 'The inspector tarball changed during the package checks.');
    console.log(`Verified ${inspector.name}@${inspector.version} with the isolated filesystem sink and inspector CLI.`);
  } else {
    console.log('Installed inspector package deferred by repository selection.');
  }

  if (!values['smoke-only']) {
    const createOrder = join(scratch, 'order-fixture');
    const orderSource = join(root, 'examples/create-order');
    const ignored = new Set(['node_modules', 'dist', '.git']);
    cpSync(orderSource, createOrder, {
      recursive: true,
      filter: (file) => !relative(orderSource, file).split('/').some((part) => ignored.has(part)),
    });
    if (!existsSync(join(createOrder, 'package.json'))) {
      writeFileSync(join(createOrder, 'package.json'), JSON.stringify({ name: 'create-order-check', private: true, type: 'module' }));
    }
    const orderBase = fullExamples ? commitFixture(createOrder, ['.']) : undefined;
    const installOrder = (...additional) => run(npm, [
      'install', '--no-save', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', tarball, ...additional,
    ], createOrder);
    if (checksInspector) {
      installOrder();
      assert.ok(!existsSync(join(createOrder, 'node_modules/@typicalday/owenflow-inspect')));
      assert.ok(!existsSync(join(createOrder, 'node_modules/hono')));
      const { order, receipt } = await import('../examples/create-order/tests/order-cases.mjs');
      const result = run('--disable-warning=ExperimentalWarning', [
        '--experimental-strip-types', 'hosts/cli.ts', JSON.stringify(order),
      ], createOrder);
      assert.deepEqual(JSON.parse(result), receipt);
    }
    installOrder(
      `hono@${pkg.devDependencies.hono}`, `@types/node@${pkg.devDependencies['@types/node']}`,
      ...(inspectorTarball === undefined ? [] : [inspectorTarball]),
    );

    const orderInventory = JSON.parse(readFileSync(join(createOrder, '.owenflow-policy.json'), 'utf8'));
    const orderSuites = fullSuites(createOrder);
    const orderChecks = fullExamples ? orderSuites : values.suite;
    for (const suite of orderChecks) assert.ok(orderSuites.includes(suite), `Unknown installed order suite ${suite}`);
    const check = join(tools, 'node_modules', '.bin', 'owenflow-check');
    if (fullExamples) {
      run(tsc, [
        '--module', 'NodeNext', '--target', 'ES2023', '--strict', '--types', 'node',
        '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess', '--verbatimModuleSyntax', '--erasableSyntaxOnly',
        '--rewriteRelativeImportExtensions', '--outDir', 'dist',
        'hosts/http.ts', 'hosts/cli.ts',
        ...orderChecks.filter((file) => file.endsWith('.ts')),
      ], createOrder, 'inherit');
      run(check, ['--full', '--base', orderBase], createOrder, 'inherit');

      for (const { path: step } of orderInventory.steps) {
        const path = join(createOrder, step);
        const contents = readFileSync(path, 'utf8');
        writeFileSync(path, `// Candidate step edit\n${contents}`);
        run(policy, [createOrder, orderBase, step], tools, 'inherit');
        writeFileSync(path, contents);
      }

      const baseRate = 'domains/delivery/steps/calculate-base-rate/run.ts';
      const baseRatePath = join(createOrder, baseRate);
      const baseRateSource = readFileSync(baseRatePath, 'utf8');
      writeFileSync(baseRatePath, `// Candidate reusable step edit\n${baseRateSource}`);
      const selected = run(check, ['--base', orderBase, '--plan'], createOrder);
      assert.match(selected, /Verification mode: selective/u);
      assert.deepEqual([...selected.matchAll(/^Run (\S+) —/gmu)].map(([, file]) => file), [
        'domains/delivery/steps/calculate-base-rate/run.test.ts',
        'tests/cli.test.mjs',
        'tests/http.test.mjs',
        'tests/recording.test.mjs',
        'workflows/delivery-check/delivery-check.test.ts',
        'workflows/order/order.test.mjs',
      ]);
      assert.match(selected, /^Defer workflows\/order\/steps\/price-order\/run\.test\.ts$/mu);
      writeFileSync(baseRatePath, baseRateSource);
      console.log('Installed owenflow-check selected the base-rate suite and both consuming workflows.');

      const price = 'workflows/order/steps/price-order/run.ts';
      const protectedTest = join(createOrder, 'workflows/order/steps/price-order/run.test.ts');
      const protectedSource = readFileSync(protectedTest, 'utf8');
      writeFileSync(protectedTest, `// Out-of-scope test edit\n${protectedSource}`);
      const protectedRefusal = spawnSync(process.execPath, [policy, createOrder, orderBase, price], { cwd: tools, encoding: 'utf8' });
      assert.equal(protectedRefusal.status, 1);
      assert.match(protectedRefusal.stderr, /Out-of-scope paths:[\s\S]*workflows\/order\/steps\/price-order\/run\.test\.ts/u);
      assert.doesNotMatch(protectedRefusal.stdout, /Verification mode/u);
      writeFileSync(protectedTest, protectedSource);
      console.log('Trusted task scope rejected a protected pricing-test edit before execution.');
    } else {
      console.log(`Installed order suites: ${orderChecks.join(', ')}`);
      runTests(createOrder, orderChecks);
    }
  } else {
    console.log('Installed example suites deferred by repository selection.');
  }

  const testedBytes = readFileSync(tarball);
  assert.equal(sha256(testedBytes), testedDigest, 'The tarball changed during the package checks.');
  if (retained !== undefined) {
    mkdirSync(retained);
    try {
      writeFileSync(join(retained, packed.filename), testedBytes, { flag: 'wx' });
      writeFileSync(join(retained, 'SHA256SUMS'), `${testedDigest}  ${packed.filename}\n`, { flag: 'wx' });
      writeFileSync(join(retained, 'VERIFICATION.txt'), [
        `Verification mode: ${examplesMode}`,
        `Git revision: ${execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()}`,
        'Installed package consumer: passed',
        `Installed example suites: ${fullExamples ? 'all' : values.suite?.join(', ') ?? 'deferred'}`,
        '',
      ].join('\n'), { flag: 'wx' });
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
