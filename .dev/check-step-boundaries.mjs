import { lstatSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectFile } from '../tools/step-boundaries.mjs';

const workflowImports = new Set([
  '@typicalday/owenflow', '../../src/core/index.ts', './contracts.ts',
]);

function collectSteps(directory, root, findings) {
  const files = [];
  if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    findings.push(`${relative(root, directory)}: expected a regular step directory`);
    return files;
  }
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...collectSteps(file, root, findings));
    else if (entry.isFile() && file.endsWith('.ts') && !file.endsWith('.d.ts')) files.push(file);
    else findings.push(`${relative(root, file)}: step sources must be regular .ts files`);
  }
  return files;
}

function modulePath(from, to) {
  const specifier = relative(dirname(from), to).split(sep).join('/');
  return specifier.startsWith('../') ? specifier : `./${specifier}`;
}

export function checkStepBoundaries(root) {
  const findings = [];
  const examples = join(root, 'examples');
  const example = join(examples, 'normalize-message');
  const workflow = join(example, 'workflow.ts');
  const contracts = join(example, 'contracts.ts');
  const stepApi = join(root, 'src/core/step-api.ts');
  for (const directory of [examples, example, join(root, 'src'), join(root, 'src/core')]) {
    if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
      findings.push(`${relative(root, directory)}: expected a regular directory`);
    }
  }
  if (findings.length > 0) return findings;
  for (const file of [workflow, contracts, stepApi, join(root, 'src/core/index.ts')]) {
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
      findings.push(`${relative(root, file)}: expected a regular file`);
    }
  }
  if (findings.length > 0) return findings;
  const stepDirectory = join(example, 'steps');
  const steps = collectSteps(stepDirectory, root, findings);
  if (steps.length === 0) findings.push(`${relative(root, stepDirectory)}: expected at least one step source`);
  for (const step of steps) {
    findings.push(...inspectFile(step, root, {
      allowedImports: new Set(['@typicalday/owenflow/step-api', modulePath(step, contracts), modulePath(step, stepApi)]),
      step: true,
    }));
  }
  const allowedImports = new Set(workflowImports);
  for (const step of steps) allowedImports.add(modulePath(workflow, step));
  findings.push(...inspectFile(workflow, root, { allowedImports, step: false }));
  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
  const findings = checkStepBoundaries(root);
  if (findings.length > 0) {
    console.error(findings.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Pilot step boundaries passed.');
  }
}
