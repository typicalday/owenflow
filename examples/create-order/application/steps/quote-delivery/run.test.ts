import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StockAllocation } from '../../interfaces.ts';
import type { OrderShipping } from '../../../domains/delivery/interfaces.ts';
import { quoteDelivery } from './run.ts';

const shipping: OrderShipping = { destination: 'metro', service: 'standard' };
const central: StockAllocation = { allocated: true, warehouse: 'central' };
const west: StockAllocation = { allocated: true, warehouse: 'west' };

test('adds the applicable surcharges to the supplied base rate', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await quoteDelivery({ inputs: { shipping, allocation: central, baseRate: 125 }, signal }),
    { delivery: { quoted: true, cents: 125 } });
  assert.deepEqual(await quoteDelivery({ inputs: { shipping, allocation: west, baseRate: 125 }, signal }),
    { delivery: { quoted: true, cents: 225 } });
  assert.deepEqual(await quoteDelivery({
    inputs: { shipping: { ...shipping, service: 'express' }, allocation: central, baseRate: 125 }, signal,
  }), { delivery: { quoted: true, cents: 425 } });
});

test('leaves delivery unquoted without allocation or for an unsupported service', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await quoteDelivery({ inputs: { shipping, allocation: { allocated: false }, baseRate: 125 }, signal }),
    { delivery: { quoted: false } });
  const regionalExpress: OrderShipping = { destination: 'regional', service: 'express' };
  assert.deepEqual(await quoteDelivery({ inputs: { shipping: regionalExpress, allocation: west, baseRate: 125 }, signal }),
    { delivery: { quoted: false } });
});
