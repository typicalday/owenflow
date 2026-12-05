import { compileWorkflow, runWorkflow, StepDefinition } from '@typicalday/owenflow';
import { offer, quoteStep, receipt, receiptStep, request, stockStep } from './contract.ts';
import { checkStock } from './steps/check-stock.ts';
import { createReceipt } from './steps/create-receipt.ts';
import { quoteOrder } from './steps/quote-order.ts';

const sampleOffer = Object.freeze({ sku: 'sample-notebook', unitPriceCents: 450, available: 8 });
const workflow = compileWorkflow({
  inputs: { request, offer },
  outputs: { receipt },
  steps: [
    new StepDefinition({ ...receiptStep, run: createReceipt }),
    new StepDefinition({ ...stockStep, run: checkStock }),
    new StepDefinition({ ...quoteStep, run: quoteOrder }),
  ],
});

export async function createOrder(request: unknown, signal?: AbortSignal) {
  return runWorkflow(workflow, {
    inputs: { request, offer: sampleOffer },
    ...(signal === undefined ? {} : { signal }),
  });
}
