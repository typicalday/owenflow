import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateBaseRate } from './run.ts';

test('sets the base rate from the destination, independently of the service', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await calculateBaseRate({ inputs: { shipping: { destination: 'metro', service: 'express' } }, signal }),
    { baseRate: 200 });
  assert.deepEqual(await calculateBaseRate({ inputs: { shipping: { destination: 'regional', service: 'standard' } }, signal }),
    { baseRate: 350 });
});
