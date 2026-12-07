import { createInvocationRecorder } from '@typicalday/owenflow/recording';
import type { RecordingPolicy, RecordingSink } from '@typicalday/owenflow/recording';
import { createOrder } from '../../examples/create-order/create-order.ts';
import { orderWorkflow } from '../../examples/create-order/workflows/order/workflow.ts';

export { createOrder };

export interface RecordingOptions {
  readonly policy: RecordingPolicy;
  readonly save: RecordingSink['write'];
}

export function startInvocation(entrypoint: string, policy: RecordingPolicy) {
  return createInvocationRecorder({
    entrypoint,
    workflowName: 'createOrder',
    workflowRevision: '1',
    workflow: orderWorkflow,
    policy,
  });
}
