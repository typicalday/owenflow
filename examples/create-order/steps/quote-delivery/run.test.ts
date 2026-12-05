import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrderShipping, StockAllocation } from '../../interfaces.ts';
import { quoteDelivery } from './run.ts';

const shipping: OrderShipping = { destination: 'metro', service: 'standard' };
const central: StockAllocation = { allocated: true, warehouse: 'central' };
const west: StockAllocation = { allocated: true, warehouse: 'west' };

test('quotes the base rate and the applicable surcharges', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await quoteDelivery({ inputs: { shipping, allocation: central }, signal }),
    { delivery: { quoted: true, cents: 200 } });
  assert.deepEqual(await quoteDelivery({ inputs: { shipping: { ...shipping, destination: 'regional' }, allocation: west }, signal }),
    { delivery: { quoted: true, cents: 450 } });
  assert.deepEqual(await quoteDelivery({ inputs: { shipping: { ...shipping, service: 'express' }, allocation: central }, signal }),
    { delivery: { quoted: true, cents: 500 } });
});

test('leaves delivery unquoted without allocation or for an unsupported service', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await quoteDelivery({ inputs: { shipping, allocation: { allocated: false } }, signal }),
    { delivery: { quoted: false } });
  const regionalExpress: OrderShipping = { destination: 'regional', service: 'express' };
  assert.deepEqual(await quoteDelivery({ inputs: { shipping: regionalExpress, allocation: west }, signal }),
    { delivery: { quoted: false } });
});
