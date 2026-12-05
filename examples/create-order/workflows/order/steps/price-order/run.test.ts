import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrderItems } from '../../interfaces.ts';
import { priceOrder } from './run.ts';

const items: OrderItems = { sku: 'sample-notebook', quantity: 3 };

test('multiplies the quantity by the unit price, including free items', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await priceOrder({ inputs: { items, offer: { unitPriceCents: 450 } }, signal }), { merchandise: 1350 });
  assert.deepEqual(await priceOrder({ inputs: { items, offer: { unitPriceCents: 0 } }, signal }), { merchandise: 0 });
});
