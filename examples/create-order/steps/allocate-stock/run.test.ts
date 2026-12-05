import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrderRequest, WarehouseStock } from '../../interfaces.ts';
import { allocateStock } from './run.ts';

const request: OrderRequest = {
  orderId: 'allocation-test', sku: 'sample-notebook', quantity: 4,
  destination: 'metro', service: 'standard', maxTotalCents: 3000,
};
const stock: WarehouseStock = {
  sku: 'sample-notebook',
  warehouses: [{ name: 'central', available: 4 }, { name: 'west', available: 8 }],
};

test('allocates the first warehouse with the full quantity', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await allocateStock({ inputs: { request, stock }, signal }),
    { allocation: { allocated: true, warehouse: 'central' } });
  assert.deepEqual(await allocateStock({ inputs: { request: { ...request, quantity: 5 }, stock }, signal }),
    { allocation: { allocated: true, warehouse: 'west' } });
});

test('does not pool warehouses or allocate a different SKU', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await allocateStock({ inputs: { request: { ...request, quantity: 9 }, stock }, signal }),
    { allocation: { allocated: false } });
  assert.deepEqual(await allocateStock({ inputs: { request: { ...request, sku: 'other' }, stock }, signal }),
    { allocation: { allocated: false } });
});
