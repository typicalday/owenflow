import { execFileSync } from 'node:child_process';
import { approvedCheckout, checkStepScope, isSourcePath, readBaselineFile } from '../tools/step-scope.mjs';

const [base, path, ...extra] = process.argv.slice(2);
try {
  if (extra.length || !isSourcePath(path)) {
    throw new Error('Usage: node .dev/check-step-scope.mjs <approved-base-sha> <assigned-step-path>');
  }
  const checkout = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trimEnd();
  const root = approvedCheckout(checkout, base);
  const policy = JSON.parse(readBaselineFile(root, base, '.dev/pr-scope-policy.json'));
  if (!Array.isArray(policy.delegatedPaths) || !policy.delegatedPaths.includes(path)) {
    throw new Error(`The approved base does not delegate ${path}.`);
  }
  checkStepScope(root, base, path, ['.dev/workerd/node_modules']);
  console.log(`Step change scope passed for ${path}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
