import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrderRequest } from '../../interfaces.ts';
import { priceOrder } from './run.ts';

const request: OrderRequest = {
  orderId: 'price-test', sku: 'sample-notebook', quantity: 3,
  destination: 'metro', service: 'standard', maxTotalCents: 0,
};

test('prices the quantity in cents independently of the buyer budget', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await priceOrder({ inputs: { request, offer: { unitPriceCents: 450 } }, signal }), { merchandise: 1350 });
  assert.deepEqual(await priceOrder({ inputs: { request, offer: { unitPriceCents: 0 } }, signal }), { merchandise: 0 });
});
