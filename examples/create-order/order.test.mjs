import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createOrder } from './create-order.ts';
import { app } from './http.ts';

const order = {
  orderId: 'order-private-first', sku: 'sample-notebook', quantity: 2,
  destination: 'metro', service: 'standard', maxTotalCents: 1100,
};
const receipt = { accepted: true, orderId: order.orderId, warehouse: 'central', totalCents: 1100 };
const cli = [
  '--disable-warning=ExperimentalWarning', '--experimental-strip-types',
  fileURLToPath(new URL('./cli.ts', import.meta.url)),
];

function post(request) {
  return app.request('/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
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
    const command = spawnSync(process.execPath, [...cli, JSON.stringify(input)], { encoding: 'utf8' });
    assert.equal(command.status, exitCode, command.stderr);
    assert.deepEqual(JSON.parse(command.stdout), expected);
  }
  const invalid = { ...order, service: 'overnight' };
  const response = await post(invalid);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Invalid order request.' });
  const command = spawnSync(process.execPath, [...cli, JSON.stringify(invalid)], { encoding: 'utf8' });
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
      'quote-delivery': ['allocation', 'shipping'],
      'total-order': ['delivery', 'merchandise'],
      'decide-order': ['allocation', 'purchaseLimit', 'total'],
    };
    for (const [step, ports] of Object.entries(inputsByStep)) {
      assert.deepEqual(trace[eventIndex(step, 'started')].inputs.map((input) => input.port).sort(), ports);
    }

    const dependencies = [
      ['read-order', 'price-order', 'items'],
      ['read-order', 'allocate-stock', 'items'],
      ['read-order', 'quote-delivery', 'shipping'],
      ['read-order', 'decide-order', 'purchaseLimit'],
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
    assert.equal(trace[eventIndex('decide-order', 'succeeded')].outputs[0].artifactName, 'order.receipt');
    const serialized = JSON.stringify(trace);
    for (const payload of [order.orderId, next.orderId, order.sku]) assert(!serialized.includes(payload));
  }
});
