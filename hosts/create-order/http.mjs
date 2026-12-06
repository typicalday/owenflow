import { Hono } from 'hono';
import { createOrder, startInvocation, workflowFailure } from './invocation.mjs';

export const invocationHeader = 'x-owenflow-invocation-id';
const maxBodyBytes = 16 * 1024;
const bodyTooLarge = Symbol('bodyTooLarge');

async function decodeRequest(request) {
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

export function createOrderApp({ policy, save }) {
  const app = new Hono();

  app.post('/orders', async (context) => {
    const recorder = startInvocation('POST /orders', policy);
    context.header(invocationHeader, recorder.invocationId);

    async function finish(response, outcome) {
      await save(recorder.finish({ ...outcome, transport: { kind: 'http', status: response.status } }));
      return response;
    }

    const { signal } = context.req.raw;
    let request;
    try {
      request = await decodeRequest(context.req.raw);
    } catch (error) {
      if (error === bodyTooLarge) {
        return finish(context.json({ error: 'Order request exceeds 16 KiB.' }, 413), {
          status: 'failed', phase: 'decode',
        });
      }
      if (signal.aborted) {
        return finish(context.json({ error: 'Order request cancelled.' }, 499), {
          status: 'cancelled', phase: 'aborted',
        });
      }
      return finish(context.json({ error: 'Expected a JSON order request.' }, 400), {
        status: 'failed', phase: 'decode',
      });
    }

    let receipt;
    try {
      receipt = await createOrder(request, { signal, recording: recorder });
    } catch (error) {
      const { message, http, status, phase } = workflowFailure(error);
      return finish(context.json({ error: message }, http), { status, phase });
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
