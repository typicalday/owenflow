import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, createOrderApp, invocationHeader } from '../hosts/create-order/http.ts';
import { createOrder } from '../hosts/create-order/invocation.ts';
import { order, orderCases } from './workerd/order-http-cases.mjs';

test('unrecorded order HTTP requests preserve status and response bodies', async () => {
  for (const { body, status, result } of orderCases) {
    const response = await app.request('/orders', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body,
    });
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), result);
    assert.equal(response.headers.get(invocationHeader), null);
  }
});

test('order HTTP runtime, encoding, and cancellation errors match with recording on and off', async () => {
  const cases = [
    {
      execute() { throw new Error('private runtime exception'); },
      status: 500,
      result: { error: 'Order workflow failed.' },
      outcome: { status: 'failed', phase: 'runtime' },
      ran: false,
    },
    {
      async execute(input, options) {
        const receipt = await createOrder(input, options);
        return { ...receipt, toJSON() { throw new Error('private encoding exception'); } };
      },
      status: 500,
      result: { error: 'Could not encode order receipt.' },
      outcome: { status: 'failed', phase: 'encode' },
      ran: true,
    },
    {
      signal: AbortSignal.abort(),
      status: 499,
      result: { error: 'Order request cancelled.' },
      outcome: { status: 'cancelled', phase: 'aborted' },
      ran: true,
    },
    {
      signal: AbortSignal.abort(),
      body: '{',
      status: 499,
      result: { error: 'Order request cancelled.' },
      outcome: { status: 'cancelled', phase: 'aborted' },
      ran: false,
    },
  ];
  for (const { execute, signal, body = JSON.stringify(order), status, result, outcome, ran } of cases) {
    for (const enabled of [false, true]) {
      const records = [];
      const recording = enabled ? {
        policy: { mode: 'metadata' },
        async save(record) { records.push(record); },
      } : undefined;
      const orderApp = createOrderApp({ execute, recording });
      const response = await orderApp.request('/orders', { method: 'POST', signal, body });
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), result);
      assert.equal(records.length, enabled ? 1 : 0);
      assert.equal(response.headers.get(invocationHeader), records[0]?.invocationId ?? null);
      if (enabled) {
        assert.deepEqual(records[0].outcome, { ...outcome, transport: { kind: 'http', status } });
        assert.equal(Boolean(records[0].runId), ran);
        assert.equal(JSON.stringify(records[0]).includes('private'), false);
      }
    }
  }
});
