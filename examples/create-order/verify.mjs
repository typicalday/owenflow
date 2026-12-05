import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { stepIds, suites } from './verification-suites.mjs';

const { values } = parseArgs({
  options: {
    app: { type: 'string' },
    step: { type: 'string' },
    base: { type: 'string' },
    policy: { type: 'string' },
  },
});
const app = resolve(values.app ?? process.cwd());
let selected = suites.map(({ id }) => ({ id, reasons: ['Run all registered application checks'] }));
let deferred = [];
let mode = 'full';

if (values.step !== undefined || values.base !== undefined || values.policy !== undefined) {
  const { step, base, policy } = values;
  if (!stepIds.includes(step) || !base || !policy || !isAbsolute(policy)) {
    throw new Error('Use --step <known-step-id> --base <approved-commit-sha> --policy <absolute-path-to-trusted-owenflow-policy>.');
  }
  const stepFile = `steps/${step}/run.ts`;
  execFileSync(process.execPath, [policy, app, base, stepFile], { cwd: app, stdio: 'inherit' });

  // The trusted scope check established that the graph and suite files have not changed.
  const requireFromApp = createRequire(join(app, 'package.json'));
  const planner = requireFromApp.resolve('@typicalday/owenflow/verification');
  const { planVerification } = await import(pathToFileURL(planner).href);
  const { orderWorkflow } = await import(pathToFileURL(join(app, 'workflow.ts')).href);
  ({ mode, selected, deferred } = planVerification(orderWorkflow, suites, {
    baseline: { workflow: orderWorkflow, suites },
    complete: true,
    changes: [{ kind: 'implementation', step }],
  }));
}

console.log(`Verification mode: ${mode}`);
const files = selected.map(({ id, reasons }) => {
  const suite = suites.find((entry) => entry.id === id);
  if (!suite) throw new Error(`Unknown selected suite ${id}`);
  console.log(`Run ${id} — ${reasons.join('; ')}`);
  return suite.file;
});
if (files.length === 0) throw new Error('No verification suites selected.');
for (const id of deferred) console.log(`Defer ${id}`);
execFileSync(process.execPath, [
  '--disable-warning=ExperimentalWarning', '--experimental-strip-types', '--test', ...files,
], { cwd: app, stdio: 'inherit' });
