import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { app } from './dist/http.js';
import { createOrder } from './dist/workflow.js';

const firstOrder = { orderId: 'order-private-first', sku: 'sample-notebook', quantity: 2, maxTotalCents: 900 };
const receipt = { accepted: true, orderId: firstOrder.orderId, totalCents: 900 };
const priceRefusal = { ...firstOrder, maxTotalCents: 899 };
const stockRefusal = { ...firstOrder, quantity: 9, maxTotalCents: 5000 };
const cli = fileURLToPath(new URL('./dist/cli.js', import.meta.url));

function post(order) {
  return app.request('/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(order),
  });
}

test('Hono and CLI expose the same accepted result and business refusals', async () => {
  for (const [input, expected, httpStatus, exitCode] of [
    [firstOrder, receipt, 201, 0],
    [priceRefusal, { accepted: false, reason: 'price-limit' }, 409, 3],
    [stockRefusal, { accepted: false, reason: 'item-unavailable' }, 409, 3],
  ]) {
    const response = await post(input);
    assert.equal(response.status, httpStatus);
    assert.deepEqual(await response.json(), expected);
    const command = spawnSync(process.execPath, [cli, JSON.stringify(input)], { encoding: 'utf8' });
    assert.equal(command.status, exitCode, command.stderr);
    assert.deepEqual(JSON.parse(command.stdout), expected);
  }

  const invalid = { ...firstOrder, quantity: 0 };
  assert.equal((await post(invalid)).status, 400);
  assert.equal(spawnSync(process.execPath, [cli, JSON.stringify(invalid)]).status, 2);
});

test('independent producers join by artifact identity and concurrent runs keep separate lineage', async () => {
  const secondOrder = { ...firstOrder, orderId: 'order-private-second', quantity: 3, maxTotalCents: 1400 };
  const [first, second] = await Promise.all([createOrder(firstOrder), createOrder(secondOrder)]);
  assert.deepEqual(first.outputs.receipt, receipt);
  assert.deepEqual(second.outputs.receipt, { accepted: true, orderId: secondOrder.orderId, totalCents: 1350 });
  assert.notEqual(first.runId, second.runId);

  for (const { trace, runId } of [first, second]) {
    const find = (step, status) => trace.findIndex((event) => event.stepId === step && event.status === status);
    const started = [find('quote-order', 'started'), find('check-stock', 'started')];
    const succeeded = [find('quote-order', 'succeeded'), find('check-stock', 'succeeded')];
    const joined = find('create-receipt', 'started');
    assert(started.every((index) => index >= 0));
    assert(Math.max(...started) < Math.min(...succeeded));
    assert(Math.max(...succeeded) < joined);

    for (const [index, stepId, port] of [
      [succeeded[0], 'quote-order', 'quote'],
      [succeeded[1], 'check-stock', 'stock'],
    ]) {
      const [produced] = trace[index].outputs;
      const consumed = trace[joined].inputs.find((input) => input.port === port);
      assert.equal(consumed.artifactId, produced.artifactId);
      assert.equal(consumed.available, true);
      assert.deepEqual(consumed.source, { kind: 'step', stepId });
      assert(produced.artifactId.startsWith(`${runId}/`));
    }
    const serialized = JSON.stringify(trace);
    for (const value of [firstOrder.orderId, secondOrder.orderId, firstOrder.sku]) {
      assert.equal(serialized.includes(value), false);
    }
  }
});
