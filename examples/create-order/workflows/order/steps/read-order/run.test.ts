import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOrder } from './run.ts';

test('projects the request into separate items, shipping, and purchase limit values', async () => {
  const request = {
    orderId: 'order-test', sku: 'sample-notebook', quantity: 3,
    destination: 'regional', service: 'express', maxTotalCents: 2200,
  } as const;
  const result = await readOrder({
    inputs: { request },
    signal: new AbortController().signal,
  });
  assert.deepEqual(result, {
    items: { sku: 'sample-notebook', quantity: 3 },
    shipping: { destination: 'regional', service: 'express' },
    purchaseLimit: { orderId: 'order-test', maxTotalCents: 2200 },
  });
});
