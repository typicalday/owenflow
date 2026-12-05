import { execFileSync } from 'node:child_process';
import { approvedCheckout, checkStepScope } from '../tools/step-scope.mjs';

const [base, step, ...extra] = process.argv.slice(2);
const stepPath = /^examples\/normalize-message\/steps\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.ts$/u;


try {
  if (extra.length > 0 || !stepPath.test(step ?? '')) {
    throw new Error('Usage: node check-step-scope.mjs <approved-base-commit-sha> <exact-existing-pilot-step-path>');
  }
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trimEnd();
  checkStepScope(approvedCheckout(root, base), base, step, ['.dev/workerd/node_modules']);
  console.log(`Step change scope passed for ${step}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
