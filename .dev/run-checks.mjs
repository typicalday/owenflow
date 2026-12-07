import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { discoverTests, fullSuites, planChecks, reportPlan, reportStepDependencies, runTests } from '../tools/check-selection.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const [command, ...args] = process.argv.slice(2);
const { values } = parseArgs({
  args,
  options: {
    base: { type: 'string' },
    full: { type: 'boolean' },
    plan: { type: 'boolean' },
    'retain-package': { type: 'string' },
    'defer-workerd': { type: 'boolean' },
  },
});
const npm = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: root, stdio: 'inherit' });
const installedExample = 'examples/create-order/';
const orderAcceptance = `${installedExample}workflows/order/order.test.mjs`;
const orderHostTests = new Set(['.dev/order-cli.test.mjs', '.dev/order-http.test.mjs', '.dev/inspect-order.test.mjs']);
const workerdSuite = 'examples/normalize-message/normalize-message.test.ts';
// These platform suites exercise the framework without importing application code.
const independentPlatformTests = new Set([
  'test/typed-declarations.test.ts', 'test/workflow.test.ts', 'test/verification.test.ts',
  '.dev/check-selection.test.mjs', '.dev/pr-scope.test.mjs', '.dev/step-boundaries.test.mjs',
  '.dev/npm-dependency-tree.test.mjs', '.dev/step-dependency-report.test.mjs',
  'test/recording.test.ts', 'test/r2-recording.test.ts', '.dev/runtime-boundaries.test.mjs', '.dev/inspector.test.mjs',
]);

try {
  const plan = planChecks(root, { base: values.base, full: values.full, examples: true });
  await reportStepDependencies(root, plan, { examples: true });
  npm('run', 'lint:isolation');
  const repositoryTests = [...discoverTests(root, 'test'), ...discoverTests(root, '.dev')];
  const tests = plan.mode === 'full'
    ? [...new Set([
      ...repositoryTests,
      ...discoverTests(root, 'examples'),
      ...globSync('examples/**/.owenflow-policy.json', { cwd: root, exclude: ['**/node_modules', '**/dist'] })
        .flatMap((manifest) => fullSuites(root, manifest)),
    ])].sort()
    : plan.selected.map(({ file }) => file);
  const verifiesOrder = tests.includes(orderAcceptance);
  if (plan.mode === 'selective') {
    for (const file of repositoryTests) {
      const cliFixtureUnchanged = file === '.dev/step-dependency-cli.test.mjs' &&
        !plan.changed.some((path) => path.startsWith('examples/normalize-message/'));
      const orderHostTest = orderHostTests.has(file);
      if (independentPlatformTests.has(file) || cliFixtureUnchanged || (orderHostTest && !verifiesOrder)) {
        plan.deferred.push(file);
      } else {
        tests.push(file);
        const reason = orderHostTest ? 'Create-order workflow acceptance is selected'
          : 'Repository integration has no narrower verified scope';
        plan.selected.push({ file, reasons: [reason] });
      }
    }
  }
  reportPlan(plan, tests);
  if (!values.plan) {
    if (command === 'check') npm('run', 'typecheck');
    npm('run', 'build');
    runTests(root, tests);

    if (command === 'check') {
      const orderSuites = tests.filter((file) => file.startsWith(installedExample))
        .map((file) => file.slice(installedExample.length));
      const packageSelection = plan.mode === 'full' ? []
        : orderSuites.length ? orderSuites.flatMap((file) => ['--suite', file]) : ['--smoke-only'];
      if (plan.mode === 'selective' && verifiesOrder) packageSelection.push('--order-host');
      const retain = values['retain-package'] ? ['--retain', values['retain-package']] : [];
      npm('run', 'check:package', '--', ...retain, ...packageSelection);

      const runWorkerd = plan.mode === 'full' || verifiesOrder || tests.includes(workerdSuite);
      if (values['defer-workerd'] && process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `mode=${plan.mode}\nworkerd=${runWorkerd}\n`);
      }
      if (runWorkerd && !values['defer-workerd']) {
        if (!existsSync(new URL('./workerd/node_modules/.bin/workerd', import.meta.url))) {
          npm('--prefix', '.dev/workerd', 'ci', '--ignore-scripts');
        }
        npm('--prefix', '.dev/workerd', 'test');
      }
    }
  }
} catch (error) {
  if (error.status === undefined) console.error(error.message);
  process.exitCode = error.status || 1;
}
