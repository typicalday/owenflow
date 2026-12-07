import { runWorkflow } from '@typicalday/owenflow';
import type { InvocationRecorder, TraceEvent } from '@typicalday/owenflow';
import { orderWorkflow } from './workflows/order/workflow.ts';

const sampleOffer = { unitPriceCents: 450 };
const sampleStock = {
  sku: 'sample-notebook',
  warehouses: [{ name: 'central', available: 4 }, { name: 'west', available: 8 }],
};

export async function createOrder(request: unknown, options?: {
  readonly signal?: AbortSignal;
  readonly onTrace?: (event: TraceEvent) => void | PromiseLike<void>;
  readonly recording?: InvocationRecorder;
}) {
  const { outputs } = await runWorkflow(orderWorkflow, {
    ...options,
    inputs: { request, offer: sampleOffer, stock: sampleStock },
  });
  return outputs.receipt;
}
