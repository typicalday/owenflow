import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintApplication } from '../tools/application-isolation.mjs';

export function checkStepBoundaries(root) {
  const parent = join(root, 'examples');
  if (!lstatSync(parent, { throwIfNoEntry: false })?.isDirectory()) return ['examples: expected a regular application directory.'];
  const findings = [];
  const entries = readdirSync(parent, { withFileTypes: true });
  if (!entries.some((entry) => entry.isDirectory())) findings.push('examples: expected at least one application.');
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      findings.push(`examples/${entry.name}: expected each example to be a regular application directory.`);
      continue;
    }
    for (const finding of lintApplication(join(parent, entry.name))) {
      findings.push(`examples/${entry.name}/${finding}`);
    }
  }
  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
  const findings = checkStepBoundaries(root);
  if (findings.length > 0) {
    console.error(findings.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Owenflow application isolation passed for all examples.');
  }
}
