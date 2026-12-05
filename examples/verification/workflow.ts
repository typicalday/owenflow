import { compileWorkflow, StepDefinition } from '../../src/core/index.ts';
import { preview, receipt, receiptStep, resizeContracts, sourceImage, uploadId } from './contract.ts';
import type { ResizeImage } from './contract.ts';
import { describePreview } from './steps/describe-preview.ts';
import { issueReceipt } from './steps/issue-receipt.ts';
import { resizeTo } from './steps/resize-image.ts';

export function buildImageWorkflow(maxEdge: number, resize: ResizeImage = resizeTo(maxEdge)) {
  const { resizePlan, resizeStep, previewStep } = resizeContracts(maxEdge);
  return compileWorkflow({
    inputs: { sourceImage, uploadId },
    steps: [
      new StepDefinition({ ...resizeStep, run: resize }),
      new StepDefinition({ ...previewStep, run: describePreview }),
      new StepDefinition({ ...receiptStep, run: issueReceipt }),
    ],
    outputs: { resizePlan, preview, receipt },
  });
}
