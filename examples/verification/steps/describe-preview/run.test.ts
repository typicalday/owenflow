import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describePreview } from './run.ts';

test('formats the supplied resize plan as a preview description', async () => {
  const signal = new AbortController().signal;
  const resize = { width: 300, height: 300, orientation: 'square' } as const;
  assert.deepEqual(await describePreview({ inputs: { resize }, signal }),
    { description: 'square preview (300 × 300)' });
});
