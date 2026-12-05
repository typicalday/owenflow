import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('the image walkthrough reports the isolated resize suite and whole-workflow acceptance', () => {
  const entry = fileURLToPath(new URL('../examples/verification/run.ts', import.meta.url));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const output = execFileSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types', entry, '--plan',
  ], { encoding: 'utf8', env });

  assert.match(output, /Verification mode: selective/u);
  assert.deepEqual([...output.matchAll(/^Run (\S+) —/gmu)].map(([, id]) => id),
    ['resize-orientation', 'image-acceptance']);
  assert.deepEqual([...output.matchAll(/^Defer (\S+)$/gmu)].map(([, id]) => id),
    ['preview-description', 'upload-receipt']);
});
