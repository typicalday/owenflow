import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { planResizeChange, suites } from './checks.ts';

const { values } = parseArgs({ options: { plan: { type: 'boolean' } } });
const { mode, selected, deferred } = planResizeChange();

console.log(`Verification mode: ${mode}`);
const files = selected.map(({ id, reasons }) => {
  const suite = suites.find((entry) => entry.id === id);
  if (!suite) throw new Error(`Unknown image suite ${id}`);
  console.log(`Run ${id} — ${reasons.join('; ')}`);
  return fileURLToPath(new URL(suite.file, import.meta.url));
});
for (const id of deferred) console.log(`Defer ${id}`);

if (!values.plan) {
  execFileSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types', '--test', ...files,
  ], { stdio: 'inherit' });
}
