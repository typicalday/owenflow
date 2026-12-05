import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runWorkflow, WorkflowRunError } from '@typicalday/owenflow';
import { deliveryCheckWorkflow } from './workflow.ts';

const inputs = {
  allocation: { allocated: true, warehouse: 'west' },
  purchaseLimit: { orderId: 'future-order', maxTotalCents: 300 },
  shipping: { destination: 'regional', service: 'standard' },
};

test('a delivery check quotes the shipment and separately checks the base rate against the limit', async () => {
  const { outputs, trace } = await runWorkflow(deliveryCheckWorkflow, { inputs });
  assert.deepEqual(outputs, {
    delivery: { quoted: true, cents: 450 },
    deliveryBudget: { baseRateWithinLimit: false },
  });

  const ratePublications = trace.flatMap((event) => event.outputs)
    .filter(({ artifactName }) => artifactName === 'delivery.base-rate');
  assert.equal(ratePublications.length, 1);
  for (const stepId of ['quote-delivery', 'review-delivery-budget']) {
    const consumer = trace.find((event) => event.stepId === stepId && event.status === 'started');
    const binding = consumer?.inputs.find(({ port }) => port === 'baseRate');
    assert.equal(binding?.artifactId, ratePublications[0]?.artifactId);
    assert.deepEqual(binding?.source, { kind: 'step', stepId: 'calculate-base-rate' });
  }
});

test('a valid rate estimate can accompany an unsupported shipment', async () => {
  const { outputs } = await runWorkflow(deliveryCheckWorkflow, {
    inputs: {
      ...inputs,
      shipping: { ...inputs.shipping, service: 'express' },
      purchaseLimit: { ...inputs.purchaseLimit, maxTotalCents: 350 },
    },
  });
  assert.deepEqual(outputs, {
    delivery: { quoted: false },
    deliveryBudget: { baseRateWithinLimit: true },
  });
});

test('a delivery check rejects an invalid service before scheduling a handler', async () => {
  await assert.rejects(runWorkflow(deliveryCheckWorkflow, {
    inputs: { ...inputs, shipping: { ...inputs.shipping, service: 'overnight' } },
  }), (error) => error instanceof WorkflowRunError && error.phase === 'input' &&
    error.trace.every(({ status }) => status === 'skipped'));
});
