#!/usr/bin/env node
import { dirname, join, relative, sep } from 'node:path';
import { approvedCheckout, checkStepScope, isSourcePath, readBaselineFile, requireBaselineFile } from './step-scope.mjs';

const [candidate, base, step, ...extra] = process.argv.slice(2);
const inventoryPath = '.owenflow-policy.json';

function getContract(root) {
  const inventory = JSON.parse(readBaselineFile(root, base, inventoryPath));
  if (!Array.isArray(inventory?.steps) || inventory.steps.length === 0 ||
      inventory.steps.some((entry) => !isSourcePath(entry?.path) || !isSourcePath(entry?.contract))) {
    throw new Error(`${inventoryPath} in the approved base must list steps with relative .ts paths and contracts.`);
  }
  const paths = new Set(inventory.steps.map(({ path }) => path));
  if (paths.size !== inventory.steps.length || inventory.steps.some(({ contract }) => paths.has(contract))) {
    throw new Error(`${inventoryPath} cannot repeat a step or delegate an approved contract as a step.`);
  }
  const entry = inventory.steps.find(({ path }) => path === step);
  if (!entry) throw new Error(`Step ${JSON.stringify(step)} is not in the approved base inventory.`);
  requireBaselineFile(root, base, entry.contract);
  return entry.contract;
}

async function main() {
  if (extra.length > 0 || !candidate || !base || !isSourcePath(step)) {
    throw new Error('Usage: owenflow-policy <candidate-checkout-root> <approved-base-commit-sha> <exact-step-path>');
  }
  const root = approvedCheckout(candidate, base);
  const contract = getContract(root);
  checkStepScope(root, base, step);
  const path = relative(dirname(step), contract).split(sep).join('/');
  const specifier = path.startsWith('../') ? path : `./${path}`;
  const { inspectFile } = await import('./step-boundaries.mjs');
  const findings = inspectFile(join(root, step), root, {
    allowedImports: new Set([
      specifier, specifier.replace(/\.ts$/u, '.js'), '@typicalday/owenflow/step-api',
    ]),
    step: true,
  });
  if (findings.length > 0) throw new Error(findings.join('\n'));
  console.log(`Owenflow policy passed for ${step} against ${base}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
