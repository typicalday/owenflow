import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const resolveOwenflow = createRequire(new URL('../../package.json', import.meta.url)).resolve;
const { default: workerd, version } = require('workerd');
const directory = mkdtempSync(join(tmpdir(), 'owenflow-workerd-smoke-'));

try {
  const { metafile } = await build({
    entryPoints: [fileURLToPath(new URL('./recording-worker.mjs', import.meta.url))],
    outfile: join(directory, 'worker.mjs'),
    bundle: true,
    conditions: ['workerd', 'worker', 'browser'],
    format: 'esm',
    metafile: true,
    platform: 'browser',
    target: 'es2022',
    // Exercise built exports. The fixture is in a separate package scope.
    tsconfigRaw: { compilerOptions: {} },
    alias: Object.fromEntries(['recording', 'adapters/r2'].map((subpath) => {
      const name = `@typicalday/owenflow/${subpath}`;
      return [name, resolveOwenflow(name)];
    })),
  });
  const modules = Object.keys(metafile.inputs);
  assert.ok(modules.some((path) => path.endsWith('/recording/recorder.js')));
  assert.ok(modules.some((path) => path.endsWith('/adapters/r2/index.js')));
  assert.ok(modules.every((path) => !/(?:^|\/)(?:packages\/inspect|node_modules\/@typicalday\/owenflow-inspect)\//u.test(path)));
  copyFileSync(new URL('../../examples/create-order/tests/order-cases.mjs', import.meta.url), join(directory, 'order-cases.mjs'));
  for (const fixture of ['probe.mjs', 'smoke.wd-test']) {
    copyFileSync(new URL(fixture, import.meta.url), join(directory, fixture));
  }
  console.log(`Verifying HTTP examples and portable recording with workerd ${version}.`);
  execFileSync(workerd, ['test', 'smoke.wd-test', 'integration'], {
    cwd: directory,
    env: {},
    stdio: 'inherit',
    timeout: 30_000,
  });
} finally {
  rmSync(directory, { recursive: true, force: true });
}
