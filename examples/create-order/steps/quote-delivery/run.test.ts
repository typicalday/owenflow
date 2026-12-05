import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrderRequest, StockAllocation } from '../../interfaces.ts';
import { quoteDelivery } from './run.ts';

const request: OrderRequest = {
  orderId: 'delivery-test', sku: 'sample-notebook', quantity: 2,
  destination: 'metro', service: 'standard', maxTotalCents: 3000,
};
const central: StockAllocation = { allocated: true, warehouse: 'central' };
const west: StockAllocation = { allocated: true, warehouse: 'west' };

test('quotes the base rate and the applicable surcharges', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await quoteDelivery({ inputs: { request, allocation: central }, signal }),
    { delivery: { quoted: true, cents: 200 } });
  assert.deepEqual(await quoteDelivery({ inputs: { request: { ...request, destination: 'regional' }, allocation: west }, signal }),
    { delivery: { quoted: true, cents: 450 } });
  assert.deepEqual(await quoteDelivery({ inputs: { request: { ...request, service: 'express' }, allocation: central }, signal }),
    { delivery: { quoted: true, cents: 500 } });
});

test('leaves delivery unquoted without allocation or for an unsupported service', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await quoteDelivery({ inputs: { request, allocation: { allocated: false } }, signal }),
    { delivery: { quoted: false } });
  const regionalExpress: OrderRequest = { ...request, destination: 'regional', service: 'express' };
  assert.deepEqual(await quoteDelivery({ inputs: { request: regionalExpress, allocation: west }, signal }),
    { delivery: { quoted: false } });
});
