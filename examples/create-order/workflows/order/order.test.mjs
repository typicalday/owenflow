import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runWorkflow } from '@typicalday/owenflow';
import { createOrder } from '../../create-order.ts';
import { app } from '../../http.ts';
import { orderWorkflow } from './workflow.ts';

const order = {
  orderId: 'order-private-first', sku: 'sample-notebook', quantity: 2,
  destination: 'metro', service: 'standard', maxTotalCents: 1100,
};
const receipt = { accepted: true, orderId: order.orderId, warehouse: 'central', totalCents: 1100 };
function post(request) {
  return app.request('/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
}

function invokeCli(input) {
  return spawnSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types',
    fileURLToPath(new URL('../../cli.ts', import.meta.url)),
    JSON.stringify(input),
  ], { encoding: 'utf8' });
}

test('Hono and CLI agree on accepted orders and typed business refusals', async () => {
  const cases = [
    [order, receipt, 201, 0],
    [{ ...order, service: 'express' }, { accepted: false, reason: 'price-limit' }, 409, 3],
    [{ ...order, quantity: 9 }, { accepted: false, reason: 'item-unavailable' }, 409, 3],
    [{ ...order, quantity: 6, destination: 'regional', service: 'express', maxTotalCents: 5000 },
      { accepted: false, reason: 'delivery-unavailable' }, 409, 3],
  ];
  for (const [input, expected, httpStatus, exitCode] of cases) {
    const response = await post(input);
    assert.equal(response.status, httpStatus);
    assert.deepEqual(await response.json(), expected);
    const command = invokeCli(input);
    assert.equal(command.status, exitCode, command.stderr);
    assert.deepEqual(JSON.parse(command.stdout), expected);
  }
  const invalid = { ...order, service: 'overnight' };
  const response = await post(invalid);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Invalid order request.' });
  const command = invokeCli(invalid);
  assert.equal(command.status, 2);
  assert.match(command.stderr, /Invalid order request/);
});

test('two requests show the fork and joins using separate metadata-only traces', async () => {
  const next = { ...order, orderId: 'order-private-second', quantity: 6, maxTotalCents: 3000 };
  const traces = [[], []];
  const [first, second] = await Promise.all([order, next].map((input, index) => createOrder(input, {
    onTrace(event) { traces[index].push(event); },
  })));
  assert.deepEqual(first, receipt);
  assert.deepEqual(second, { accepted: true, orderId: next.orderId, warehouse: 'west', totalCents: 3000 });

  assert.notEqual(traces[0][0].runId, traces[1][0].runId);
  for (const trace of traces) {
    const eventIndex = (step, status) => {
      const index = trace.findIndex((event) => event.stepId === step && event.status === status);
      assert(index >= 0, `${step}:${status} missing`);
      return index;
    };
    const started = [eventIndex('price-order', 'started'), eventIndex('allocate-stock', 'started')];
    const completed = [eventIndex('price-order', 'succeeded'), eventIndex('allocate-stock', 'succeeded')];
    assert(Math.max(...started) < Math.min(...completed));

    const inputsByStep = {
      'read-order': ['request'],
      'price-order': ['items', 'offer'],
      'allocate-stock': ['items', 'stock'],
      'calculate-base-rate': ['shipping'],
      'quote-delivery': ['allocation', 'baseRate', 'shipping'],
      'review-delivery-budget': ['baseRate', 'purchaseLimit'],
      'total-order': ['delivery', 'merchandise'],
      'decide-order': ['allocation', 'purchaseLimit', 'total'],
    };
    for (const [step, ports] of Object.entries(inputsByStep)) {
      assert.deepEqual(trace[eventIndex(step, 'started')].inputs.map((input) => input.port).sort(), ports);
    }

    const dependencies = [
      ['read-order', 'price-order', 'items'],
      ['read-order', 'allocate-stock', 'items'],
      ['read-order', 'calculate-base-rate', 'shipping'],
      ['read-order', 'quote-delivery', 'shipping'],
      ['read-order', 'decide-order', 'purchaseLimit'],
      ['read-order', 'review-delivery-budget', 'purchaseLimit'],
      ['calculate-base-rate', 'quote-delivery', 'baseRate'],
      ['calculate-base-rate', 'review-delivery-budget', 'baseRate'],
      ['allocate-stock', 'quote-delivery', 'allocation'],
      ['price-order', 'total-order', 'merchandise'],
      ['quote-delivery', 'total-order', 'delivery'],
      ['allocate-stock', 'decide-order', 'allocation'],
      ['total-order', 'decide-order', 'total'],
    ];
    for (const [producer, consumer, port] of dependencies) {
      const published = eventIndex(producer, 'succeeded');
      const consumed = eventIndex(consumer, 'started');
      assert(published < consumed);
      const output = trace[published].outputs.find((entry) => entry.port === port);
      const input = trace[consumed].inputs.find((entry) => entry.port === port);
      assert.equal(input.artifactId, output.artifactId);
      assert.equal(input.available, true);
      assert.deepEqual(input.source, { kind: 'step', stepId: producer });
      assert(output.artifactId.startsWith(`${trace[0].runId}/`));
    }
    assert.equal(trace.flatMap(({ outputs }) => outputs).filter(({ artifactName }) =>
      artifactName === 'delivery.base-rate').length, 1);
    assert.equal(trace[eventIndex('decide-order', 'succeeded')].outputs[0].artifactName, 'order.receipt');
    const serialized = JSON.stringify(trace);
    for (const payload of [order.orderId, next.orderId, order.sku]) assert(!serialized.includes(payload));
  }
});

test('the order workflow publishes the delivery budget assessment alongside the receipt', async () => {
  for (const [maxTotalCents, baseRateWithinLimit] of [[199, false], [200, true]]) {
    const { outputs } = await runWorkflow(orderWorkflow, {
      inputs: {
        request: { ...order, maxTotalCents },
        offer: { unitPriceCents: 450 },
        stock: { sku: order.sku, warehouses: [{ name: 'central', available: 4 }] },
      },
    });
    assert.deepEqual(outputs, {
      receipt: { accepted: false, reason: 'price-limit' },
      deliveryBudget: { baseRateWithinLimit },
    });
  }
});
