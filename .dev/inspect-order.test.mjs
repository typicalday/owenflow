import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fileRecordingSink, listRecordings, loadRecording } from '@typicalday/owenflow/adapters/filesystem';
import { capturePolicy } from '../hosts/create-order/capture.mjs';
import { createOrderApp, invocationHeader } from '../hosts/create-order/http.mjs';

const entrypoint = fileURLToPath(new URL('../hosts/create-order/main.mjs', import.meta.url));
const flags = ['--disable-warning=ExperimentalWarning', '--experimental-strip-types', entrypoint];
const order = {
  orderId: 'private-order-0001', sku: 'sample-notebook', quantity: 2,
  destination: 'metro', service: 'standard', maxTotalCents: 1100,
};
const receipt = { accepted: true, orderId: order.orderId, warehouse: 'central', totalCents: 1100 };

async function commandEnv(t, mode) {
  const directory = await mkdtemp(join(tmpdir(), 'owenflow-test-order-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return {
    ...process.env, OWENFLOW_RECORD_DIR: directory, OWENFLOW_CAPTURE: mode, OWENFLOW_ORDER_PORT: '0',
  };
}

function assertReceiptBinding(recording, transport) {
  const artifacts = recording.events.flatMap(({ artifacts }) => artifacts ?? []);
  const receiptArtifact = artifacts.find(({ artifactName }) => artifactName === 'order.receipt');
  assert.deepEqual(recording.outcome.outputs, [{ port: 'receipt', transport, artifactId: receiptArtifact.artifactId }]);
  assert(artifacts.some(({ artifactName }) => artifactName === 'order.delivery-budget'));
  return artifacts;
}

function assertPrivateValuesAbsent(recording, ...values) {
  const serialized = JSON.stringify(recording);
  for (const value of [order.orderId, order.sku, ...values]) assert(!serialized.includes(value));
}

async function postToDemo(t, env) {
  if (process.env.OWENFLOW_TEST_HTTP_SOCKET !== '1') {
    const sink = fileRecordingSink(env.OWENFLOW_RECORD_DIR);
    const app = createOrderApp({ policy: capturePolicy(env.OWENFLOW_CAPTURE), save: (record) => sink.write(record) });
    return (options) => app.request('/orders', options);
  }
  const server = spawn(process.execPath, [...flags, 'serve'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode !== null) return;
    server.kill();
    await once(server, 'exit');
  });
  const lines = createInterface({ input: server.stdout });
  const first = await Promise.race([
    once(lines, 'line').then(([line]) => line),
    once(server, 'exit').then(([code]) => assert.fail(`HTTP demo stopped before listening (${code})`)),
  ]);
  lines.close();
  assert.match(first, /^POST http:\/\/127\.0\.0\.1:\d+\/orders$/);
  const url = first.slice('POST '.length);
  return (options) => fetch(url, options);
}

test('Hono HTTP ingress records decode, validation, refusal, and receipt lineage', { timeout: 8000 }, async (t) => {
  const env = await commandEnv(t, 'selected');
  const post = await postToDemo(t, env);
  const cases = [
    [JSON.stringify(order), 201, receipt],
    [JSON.stringify({ ...order, service: 'express' }), 409, { accepted: false, reason: 'price-limit' }],
    [JSON.stringify({ ...order, service: 'private-invalid-service' }), 400, { error: 'Invalid order request.' }],
    ['{"orderId":"private-malformed-order"', 400, { error: 'Expected a JSON order request.' }],
    [' '.repeat(16 * 1024 + 1), 413, { error: 'Order request exceeds 16 KiB.' }],
  ];
  const records = await Promise.all(cases.map(async ([body, status, expected]) => {
    const response = await post({ method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), expected);
    const id = response.headers.get(invocationHeader);
    assert(id);
    const recording = await loadRecording(env.OWENFLOW_RECORD_DIR, id);
    assert.equal(recording.invocationId, id);
    assert.deepEqual(recording.outcome.transport, { kind: 'http', status });
    assertPrivateValuesAbsent(recording, 'private-invalid-service', 'private-malformed-order');
    return recording;
  }));
  const [accepted, refused, invalid, malformed, oversized] = records;
  assert.equal(new Set(records.map(({ invocationId }) => invocationId)).size, cases.length);
  assert.equal(new Set(records.slice(0, 3).map(({ runId }) => runId)).size, 3);
  assert.equal(accepted.workflowName, 'createOrder');
  assert.equal(accepted.outcome.status, 'succeeded');
  assert.equal(refused.outcome.status, 'succeeded');
  assertReceiptBinding(refused, 'body');
  const artifacts = assertReceiptBinding(accepted, 'body');
  const byName = new Map(artifacts.map((artifact) => [artifact.artifactName, artifact]));
  assert.deepEqual(byName.get('order.request').capture, {
    status: 'captured', value: { quantity: 2, destination: 'metro', service: 'standard' },
    fields: ['quantity', 'destination', 'service'],
  });
  assert.deepEqual(byName.get('order.receipt').capture, {
    status: 'captured', value: { accepted: true, totalCents: 1100 }, fields: ['accepted', 'totalCents'],
  });
  assert.equal(byName.get('order.items').capture.status, 'omitted');

  const steps = accepted.events.flatMap(({ trace }) => trace ? [trace] : []);
  const starting = (id) => steps.find(({ stepId, status }) => stepId === id && status === 'started');
  const receiptStep = steps.find(({ stepId, status }) => stepId === 'decide-order' && status === 'succeeded');
  assert.equal(receiptStep.outputs[0].artifactId, byName.get('order.receipt').artifactId);
  for (const [name, consumers] of [
    ['order.request', ['read-order']],
    ['order.items', ['price-order', 'allocate-stock']],
    ['order.allocation', ['quote-delivery', 'decide-order']],
    ['delivery.base-rate', ['quote-delivery', 'review-delivery-budget']],
    ['order.total', ['decide-order']],
  ]) {
    const artifact = byName.get(name);
    for (const consumer of consumers) {
      const input = starting(consumer).inputs.find(({ artifactName }) => artifactName === name);
      assert.equal(input.artifactId, artifact.artifactId);
      assert.equal(input.available, true);
    }
  }

  assert.deepEqual(invalid.outcome, { status: 'failed', phase: 'input', transport: { kind: 'http', status: 400 } });
  assert(invalid.runId);
  const invalidSteps = invalid.events.flatMap(({ trace }) => trace ? [trace] : []);
  assert.equal(invalidSteps.length, accepted.graph.steps.length);
  assert(invalidSteps.every(({ status }) => status === 'skipped'));
  assert(!invalid.events.some(({ kind }) => kind === 'artifacts-committed'));
  assert.equal(malformed.runId, null);
  assert.deepEqual(malformed.events.map(({ kind }) => kind), ['invocation-started', 'invocation-finished']);
  assert.deepEqual(malformed.outcome, { status: 'failed', phase: 'decode', transport: { kind: 'http', status: 400 } });
  assert.equal(oversized.runId, null);
  assert.deepEqual(oversized.outcome, { status: 'failed', phase: 'decode', transport: { kind: 'http', status: 413 } });
});

test('CLI keeps receipt JSON on stdout and records the same workflow and transport outcome', async (t) => {
  const env = await commandEnv(t, 'metadata');
  const cases = [
    [JSON.stringify(order), 0, receipt],
    [JSON.stringify({ ...order, service: 'express' }), 3, { accepted: false, reason: 'price-limit' }],
    [JSON.stringify({ ...order, quantity: 0 }), 2, undefined, 'input'],
    ['{"orderId":"private-malformed-order"', 2, undefined, 'decode'],
  ];
  for (const [input, exitCode, expected, phase] of cases) {
    const command = spawnSync(process.execPath, [...flags, 'cli', input], { env, encoding: 'utf8' });
    assert.equal(command.status, exitCode, command.stderr);
    const [, id] = /^Invocation ([a-f0-9-]+)$/m.exec(command.stderr);
    const recording = await loadRecording(env.OWENFLOW_RECORD_DIR, id);
    assert.equal(recording.invocationId, id);
    assert.equal(recording.workflowName, 'createOrder');
    assert.deepEqual(recording.outcome.transport, { kind: 'cli', exitCode });
    assertPrivateValuesAbsent(recording, 'private-malformed-order');
    if (phase) {
      assert.equal(command.stdout, '');
      assert.equal(recording.outcome.phase, phase);
    } else {
      assert.deepEqual(JSON.parse(command.stdout), expected);
      assert.equal(recording.outcome.status, 'succeeded');
      assert(assertReceiptBinding(recording, 'stdout').every(({ capture }) => capture.status === 'omitted'));
    }
  }
});

test('seed writes viewable runs with an explicit bounded local-debug profile', async (t) => {
  const env = await commandEnv(t, 'local-debug');
  const command = spawnSync(process.execPath, [...flags, 'seed'], { env, encoding: 'utf8' });
  assert.equal(command.status, 0, command.stderr);
  const runs = await listRecordings(env.OWENFLOW_RECORD_DIR);
  assert.equal(runs.length, 5);
  const accepted = await loadRecording(env.OWENFLOW_RECORD_DIR, runs.find(({ entrypoint }) => entrypoint === 'createOrder CLI').invocationId);
  assert.deepEqual(accepted.policy, { mode: 'local-debug', maxBytes: 4096 });
  const artifacts = assertReceiptBinding(accepted, 'stdout');
  assert.deepEqual(artifacts.find(({ artifactName }) => artifactName === 'delivery.base-rate').capture, {
    status: 'captured', value: 200,
  });
  assertPrivateValuesAbsent(accepted, 'sample-order');

  const recordings = await Promise.all(runs.map(({ invocationId }) => loadRecording(env.OWENFLOW_RECORD_DIR, invocationId)));
  const refused = recordings.find(({ outcome }) => outcome.transport.kind === 'http' && outcome.transport.status === 409);
  assert.equal(refused.outcome.status, 'succeeded');
  const refusalArtifacts = assertReceiptBinding(refused, 'body');
  assert.deepEqual(refusalArtifacts.find(({ artifactName }) => artifactName === 'order.total').capture, {
    status: 'captured', value: { quoted: true, cents: 1400 }, fields: ['quoted', 'cents'],
  });
  assert.deepEqual(refusalArtifacts.find(({ artifactName }) => artifactName === 'order.purchase-limit').capture, {
    status: 'captured', value: { maxTotalCents: 1100 }, fields: ['maxTotalCents'],
  });
});
