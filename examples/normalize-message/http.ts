import { Hono } from 'hono';
import { WorkflowRunError } from '@typicalday/owenflow';
import { normalizeMessage } from './normalize-message.ts';

export const app = new Hono();

app.post('/normalize', async (context) => {
  let request: unknown;
  try {
    request = await context.req.json();
  } catch {
    return context.json({ error: 'Expected a JSON request body.' }, 400);
  }

  try {
    const result = await normalizeMessage(request, context.req.raw.signal);
    return context.json(result);
  } catch (error) {
    if (error instanceof WorkflowRunError && error.phase === 'input') {
      return context.json({ error: 'Expected a nonblank message of at most 4096 characters.' }, 400);
    }
    throw error;
  }
});

export default app;
