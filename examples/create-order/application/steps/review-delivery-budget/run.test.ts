import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewDeliveryBudget } from './run.ts';

test('checks whether the base delivery rate alone exceeds the purchase limit', async () => {
  const signal = new AbortController().signal;
  const purchaseLimit = { orderId: 'order-test', maxTotalCents: 125 };
  assert.deepEqual(await reviewDeliveryBudget({ inputs: { baseRate: 125, purchaseLimit }, signal }),
    { deliveryBudget: { baseRateWithinLimit: true } });
  assert.deepEqual(await reviewDeliveryBudget({ inputs: { baseRate: 126, purchaseLimit }, signal }),
    { deliveryBudget: { baseRateWithinLimit: false } });
});
