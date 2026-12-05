import assert from 'node:assert/strict';
import { test } from 'node:test';
import { totalOrder } from './run.ts';

test('adds merchandise and delivery when both prices are known', async () => {
  const result = await totalOrder({
    inputs: { merchandise: 900, delivery: { quoted: true, cents: 200 } },
    signal: new AbortController().signal,
  });
  assert.deepEqual(result, { total: { quoted: true, cents: 1100 } });
});

test('preserves an unavailable delivery quote', async () => {
  const result = await totalOrder({
    inputs: { merchandise: 900, delivery: { quoted: false } },
    signal: new AbortController().signal,
  });
  assert.deepEqual(result, { total: { quoted: false } });
});
