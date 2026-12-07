import { WorkflowRunError } from '@typicalday/owenflow';
import type { InvocationOutcome } from '@typicalday/owenflow/recording';
import { Hono } from 'hono';
import { createOrder } from '../create-order.ts';
import { startInvocation } from './recording.ts';
import type { RecordingOptions } from './recording.ts';

interface OrderHttpOptions {
  readonly execute?: typeof createOrder;
  readonly recording?: RecordingOptions;
}

export const invocationHeader = 'x-owenflow-invocation-id';
const maxBodyBytes = 16 * 1024;
const bodyTooLarge = Symbol('bodyTooLarge');

async function decodeRequest(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError('Missing JSON body.');
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) throw bodyTooLarge;
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(body + decoder.decode());
}

export function createOrderApp({ execute = createOrder, recording }: OrderHttpOptions = {}) {
  const app = new Hono();

  app.post('/orders', async (context) => {
    const recorder = recording && startInvocation('POST /orders', recording.policy);

    async function finish(response: Response, outcome: InvocationOutcome): Promise<Response> {
      if (recording && recorder) {
        response.headers.set(invocationHeader, recorder.invocationId);
        await recording.save(recorder.finish({ ...outcome, transport: { kind: 'http', status: response.status } }));
      }
      return response;
    }

    const { signal } = context.req.raw;
    let request: unknown;
    try {
      request = await decodeRequest(context.req.raw);
    } catch (error) {
      if (error === bodyTooLarge) {
        return finish(context.json({ error: 'Order request exceeds 16 KiB.' }, 413), {
          status: 'failed', phase: 'decode',
        });
      }
      if (signal.aborted) {
        return finish(Response.json({ error: 'Order request cancelled.' }, { status: 499 }), {
          status: 'cancelled', phase: 'aborted',
        });
      }
      return finish(context.json({ error: 'Expected a JSON order request.' }, 400), {
        status: 'failed', phase: 'decode',
      });
    }

    let receipt;
    try {
      receipt = await execute(request, { signal, ...(recorder && { recording: recorder }) });
    } catch (error) {
      const phase = error instanceof WorkflowRunError ? error.phase : 'runtime';
      if (phase === 'input') {
        return finish(context.json({ error: 'Invalid order request.' }, 400), { status: 'failed', phase });
      }
      if (phase === 'aborted') {
        return finish(Response.json({ error: 'Order request cancelled.' }, { status: 499 }), { status: 'cancelled', phase });
      }
      return finish(context.json({ error: 'Order workflow failed.' }, 500), { status: 'failed', phase });
    }

    let response;
    try {
      response = context.json(receipt, receipt.accepted ? 201 : 409);
    } catch {
      return finish(context.json({ error: 'Could not encode order receipt.' }, 500), {
        status: 'failed', phase: 'encode',
      });
    }
    return finish(response, { status: 'succeeded', outputs: [{ port: 'receipt', transport: 'body' }] });
  });

  return app;
}

export const app = createOrderApp();
