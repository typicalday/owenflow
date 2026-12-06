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

    const order = {
      orderId: 'worker-private-id', sku: 'sample-notebook', quantity: 2,
      destination: 'metro', service: 'standard', maxTotalCents: 1100,
    };
    const response = await APP.fetch('https://owenflow.test/record-order', { method: 'POST', body: JSON.stringify(order) });
    const receipt = await response.json();
    const id = response.headers.get('x-owenflow-invocation-id');
    if (response.status !== 201 || receipt.orderId !== order.orderId || receipt.totalCents !== 1100 || !id) {
      throw new Error('Invalid Worker order response');
    }
    const recorded = await APP.fetch(`https://owenflow.test/test-records/${id}`);
    if (!recorded.ok) throw new Error('Worker did not store the recording');
    const serialized = await recorded.text();
    if (serialized.includes(order.orderId) || serialized.includes(order.sku)) throw new Error('Recording contains private values');
    const record = JSON.parse(serialized);
    const committed = record.events.flatMap(({ artifacts }) => artifacts ?? []);
    const artifact = committed.find(({ artifactName }) => artifactName === 'order.receipt');
    const [output, ...otherOutputs] = record.outcome.outputs;
    const correlated = record.invocationId === id && record.runId && record.workflowRevision === 'workerd-smoke';
    const transport = record.outcome.transport;
    const successful = record.outcome.status === 'succeeded' && transport.kind === 'http' && transport.status === response.status;
    const receiptOnly = otherOutputs.length === 0 && output.port === 'receipt' && output.transport === 'body';
    const captured = artifact?.capture.status === 'captured' && artifact.capture.value.accepted === true &&
      artifact.capture.value.totalCents === receipt.totalCents &&
      JSON.stringify(artifact.capture.fields) === '["accepted","totalCents"]';
    if (!correlated || !successful || !receiptOnly || output.artifactId !== artifact?.artifactId || !captured) {
      throw new Error('Worker recording did not bind the HTTP response to the captured receipt');
    }
    console.log('POST /record-order: HTTP 201 with a correlated receipt stored through the R2 test binding');
  },
};
