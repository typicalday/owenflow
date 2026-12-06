import { createInvocationRecorder } from '@typicalday/owenflow/recording';
import { r2RecordingSink } from '@typicalday/owenflow/adapters/r2';
import normalize from '../../examples/normalize-message/http.ts';
import { createOrder } from '../../examples/create-order/create-order.ts';
import { orderWorkflow } from '../../examples/create-order/workflows/order/workflow.ts';

// workerd CI supplies a test double. Local Miniflare can supply a real R2 binding.
const memory = new Map();
const fakeBucket = {
  async put(key, value, { onlyIf }) {
    if (onlyIf.get('If-None-Match') !== '*') throw new Error('Expected a conditional put');
    if (memory.has(key)) return null;
    memory.set(key, value);
    return {};
  },
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/record-order' && request.method === 'POST') {
      const recording = createInvocationRecorder({
        entrypoint: 'POST /record-order',
        workflowName: 'createOrder',
        workflowRevision: 'workerd-smoke',
        workflow: orderWorkflow,
        policy: { mode: 'selected', artifacts: [{ name: 'order.receipt', fields: ['accepted', 'totalCents'] }], maxBytes: 128 },
      });
      const receipt = await createOrder(await request.json(), { recording });
      const status = receipt.accepted ? 201 : 409;
      const response = Response.json(receipt, { status, headers: { 'x-owenflow-invocation-id': recording.invocationId } });
      const sink = r2RecordingSink(env.RECORDS ?? fakeBucket);
      const record = recording.finish({
        status: 'succeeded', transport: { kind: 'http', status }, outputs: [{ port: 'receipt', transport: 'body' }],
      });
      await sink.write(record);
      try {
        await sink.write({ ...record, workflowRevision: 'duplicate' });
        throw new Error('Duplicate write did not reject');
      } catch (error) {
        if (!error.message.startsWith('A recording already exists')) throw error;
      }
      return response;
    }
    const id = /^\/test-records\/([\da-f-]+)$/u.exec(pathname)?.[1];
    if (id && !env.RECORDS) {
      const record = memory.get(`runs/${id}.json`);
      return record ? new Response(record, { headers: { 'content-type': 'application/json' } }) : new Response(null, { status: 404 });
    }
    return normalize.fetch(request);
  },
};
