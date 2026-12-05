import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrderRequest, Quote, StockAllocation } from '../../interfaces.ts';
import { decideOrder } from './run.ts';

const request: OrderRequest = {
  orderId: 'decision-test', sku: 'sample-notebook', quantity: 2,
  destination: 'metro', service: 'standard', maxTotalCents: 1100,
};
const allocation: StockAllocation = { allocated: true, warehouse: 'central' };
const total: Quote = { quoted: true, cents: 1100 };

test('accepts the exact budget and rejects a one-cent overage', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await decideOrder({ inputs: { request, allocation, total }, signal }),
    { receipt: { accepted: true, orderId: request.orderId, warehouse: 'central', totalCents: 1100 } });
  assert.deepEqual(await decideOrder({ inputs: { request: { ...request, maxTotalCents: 1099 }, allocation, total }, signal }),
    { receipt: { accepted: false, reason: 'price-limit' } });
});

test('reports unavailable stock before unavailable delivery', async () => {
  const signal = new AbortController().signal;
  const unquoted: Quote = { quoted: false };
  assert.deepEqual(await decideOrder({ inputs: { request, allocation: { allocated: false }, total: unquoted }, signal }),
    { receipt: { accepted: false, reason: 'item-unavailable' } });
  assert.deepEqual(await decideOrder({ inputs: { request, allocation, total: unquoted }, signal }),
    { receipt: { accepted: false, reason: 'delivery-unavailable' } });
});
