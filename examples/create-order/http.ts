import { WorkflowRunError } from '@typicalday/owenflow';
import { Hono } from 'hono';
import { createOrder } from './workflow.ts';

export const app = new Hono();

app.post('/orders', async (context) => {
  let request: unknown;
  try {
    request = await context.req.json();
  } catch {
    return context.json({ error: 'Expected a JSON order request.' }, 400);
  }

  try {
    const { outputs } = await createOrder(request, context.req.raw.signal);
    return context.json(outputs.receipt, outputs.receipt.accepted ? 201 : 409);
  } catch (error) {
    if (error instanceof WorkflowRunError && error.phase === 'input') {
      return context.json({ error: 'Invalid order request.' }, 400);
    }
    throw error;
  }
});
