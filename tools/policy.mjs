#!/usr/bin/env node
import { dirname, join, relative, sep } from 'node:path';
import { approvedCheckout, checkStepScope, inventoryPath, isSourcePath, readBaselineFile, requireBaselineFile } from './step-scope.mjs';

function assertPassed(findings) {
  if (findings.length > 0) throw new Error(findings.join('\n'));
}

function approvedContract(inventory, step) {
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
  return entry.contract;
}

async function lint([root = process.cwd(), ...extra]) {
  if (extra.length > 0) throw new Error('Usage: owenflow-policy lint [application-root]');
  const { lintApplication } = await import('./application-isolation.mjs');
  assertPassed(lintApplication(root));
  console.log('Owenflow application isolation passed.');
}

async function scope([candidate, base, step, ...extra]) {
  if (extra.length > 0 || !candidate || !base || !isSourcePath(step)) {
    throw new Error('Usage: owenflow-policy <candidate-checkout-root> <approved-base-commit-sha> <exact-step-path>');
  }
  const root = approvedCheckout(candidate, base);
  const inventory = JSON.parse(readBaselineFile(root, base, inventoryPath));
  if (Object.hasOwn(inventory, 'isolation')) {
    const { applicationInventory, lintApplication } = await import('./application-isolation.mjs');
    const { roles, steps } = applicationInventory(inventory);
    const entry = roles.get(step);
    if (entry?.role !== 'handler' && entry?.role !== 'private') {
      throw new Error(`Step ${JSON.stringify(step)} is not in the approved base inventory.`);
    }
    requireBaselineFile(root, base, steps.get(entry.owner).contract);
    checkStepScope(root, base, step);
    assertPassed(lintApplication(root, { inventory }));
  } else {
    const contract = approvedContract(inventory, step);
    requireBaselineFile(root, base, contract);
    checkStepScope(root, base, step);
    const path = relative(dirname(step), contract).split(sep).join('/');
    const specifier = path.startsWith('../') ? path : `./${path}`;
    const { inspectFile } = await import('./step-boundaries.mjs');
    assertPassed(inspectFile(join(root, step), root, {
      allowedImports: new Set([
        specifier, specifier.replace(/\.ts$/u, '.js'), '@typicalday/owenflow/step-api',
      ]),
      step: true,
    }));
  }
  console.log(`Owenflow policy passed for ${step} against ${base}.`);
}

const args = process.argv.slice(2);
const result = args[0] === 'lint' ? lint(args.slice(1)) : scope(args);
result.catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
