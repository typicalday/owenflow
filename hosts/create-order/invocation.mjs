import { WorkflowRunError } from '@typicalday/owenflow';
import { createInvocationRecorder } from '@typicalday/owenflow/recording';
import { createOrder } from '../../examples/create-order/create-order.ts';
import { orderWorkflow } from '../../examples/create-order/workflows/order/workflow.ts';

export { createOrder };

export function startInvocation(entrypoint, policy) {
  return createInvocationRecorder({
    entrypoint,
    workflowName: 'createOrder',
    workflowRevision: '1',
    workflow: orderWorkflow,
    policy,
  });
}

export function workflowFailure(error) {
  if (error instanceof WorkflowRunError) {
    if (error.phase === 'input') {
      return { status: 'failed', phase: 'input', message: 'Invalid order request.', http: 400, cli: 2 };
    }
    if (error.phase === 'aborted') {
      return { status: 'cancelled', phase: 'aborted', message: 'Order request cancelled.', http: 499, cli: 1 };
    }
    return { status: 'failed', phase: error.phase, message: 'Order workflow failed.', http: 500, cli: 1 };
  }
  return { status: 'failed', phase: 'runtime', message: 'Order workflow failed.', http: 500, cli: 1 };
}
