import { compileWorkflow, StepDefinition } from '@typicalday/owenflow';
import { maxEdge, preview, receipt, resizePlan, sourceImage, uploadId } from './artifacts.ts';
import { previewStep } from './steps/describe-preview/contract.ts';
import { describePreview } from './steps/describe-preview/run.ts';
import { receiptStep } from './steps/issue-receipt/contract.ts';
import { issueReceipt } from './steps/issue-receipt/run.ts';
import { resizeStep } from './steps/resize/contract.ts';
import { resizeImage } from './steps/resize/run.ts';

export const imageWorkflow = compileWorkflow({
  inputs: { sourceImage, maxEdge, uploadId },
  steps: [
    new StepDefinition({ ...resizeStep, run: resizeImage }),
    new StepDefinition({ ...previewStep, run: describePreview }),
    new StepDefinition({ ...receiptStep, run: issueReceipt }),
  ],
  outputs: { resizePlan, preview, receipt },
});
