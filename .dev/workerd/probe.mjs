import { order, orderCases } from './order-http-cases.mjs';

const cases = [
  {
    name: 'valid message',
    body: '{"message":"  hello   Owenflow  "}',
    status: 200,
    result: { message: 'hello Owenflow', words: 2 },
  },
  {
    name: 'schema-invalid message',
    body: '{"message":"  "}',
    status: 400,
    result: { error: 'Expected a nonblank message of at most 4096 characters.' },
  },
  {
    name: 'malformed JSON',
    body: '{oops',
    status: 400,
    result: { error: 'Expected a JSON request body.' },
  },
];

export default {
  async test(_controller, { APP }) {
    for (const { name, body, status, result } of cases) {
      const response = await APP.fetch('https://owenflow.test/normalize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });
      const actual = await response.json();
      const received = Object.entries(actual).sort();
      const expected = Object.entries(result).sort();
      if (response.status !== status || JSON.stringify(received) !== JSON.stringify(expected)) {
        throw new Error(`${name}: expected HTTP ${status} ${JSON.stringify(result)}, received HTTP ${response.status} ${JSON.stringify(actual)}`);
      }
      console.log(`POST /normalize, ${name}: HTTP ${status}`);
    }

    for (const { body, status, result, phase } of orderCases) {
      for (const recording of [false, true]) {
        const response = await APP.fetch('https://owenflow.test/orders', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(recording && { 'x-test-record-order': 'yes' }) },
          body,
        });
        const actual = await response.json();
        const id = response.headers.get('x-owenflow-invocation-id');
        const pairs = (value) => JSON.stringify(Object.entries(value).sort());
        if (response.status !== status || pairs(actual) !== pairs(result) || Boolean(id) !== recording) {
          throw new Error(`Worker order response mismatch at HTTP ${status}, recording=${recording}`);
        }
        if (!recording) continue;
        const recorded = await APP.fetch(`https://owenflow.test/test-records/${id}`);
        if (!recorded.ok) throw new Error('Worker did not store the recording');
        const serialized = await recorded.text();
        if (serialized.includes(order.orderId) || serialized.includes(order.sku)) {
          throw new Error('Recording contains private values');
        }
        const record = JSON.parse(serialized);
        const transport = record.outcome.transport;
        if (record.invocationId !== id || record.workflowRevision !== '1' ||
            transport.kind !== 'http' || transport.status !== status || Boolean(record.runId) === (phase === 'decode')) {
          throw new Error('Worker recording did not match the HTTP response');
        }
        if (phase) {
          if (record.outcome.status !== 'failed' || record.outcome.phase !== phase) {
            throw new Error('Worker recording did not match the HTTP failure phase');
          }
          if (phase === 'decode' && record.events.some(({ kind }) => kind === 'run-started')) {
            throw new Error('Worker started a workflow for a request that failed to decode');
          }
          continue;
        }
        const committed = record.events.flatMap(({ artifacts }) => artifacts ?? []);
        const artifact = committed.find(({ artifactName }) => artifactName === 'order.receipt');
        const [output, ...otherOutputs] = record.outcome.outputs;
        const receiptOnly = otherOutputs.length === 0 && output.port === 'receipt' && output.transport === 'body';
        const captured = artifact?.capture.status === 'captured' && artifact.capture.value.accepted === result.accepted &&
          artifact.capture.value.totalCents === result.totalCents &&
          JSON.stringify(artifact.capture.fields) === JSON.stringify(result.accepted ? ['accepted', 'totalCents'] : ['accepted']);
        if (record.outcome.status !== 'succeeded' || !receiptOnly || output.artifactId !== artifact?.artifactId || !captured) {
          throw new Error('Worker recording did not bind the HTTP response to the captured receipt');
        }
      }
      console.log(`POST /orders: HTTP ${status} with and without recording`);
    }
  },
};
