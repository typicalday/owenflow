import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileWorkflow, describeWorkflow, runWorkflow, StepDefinition, WorkflowRunError } from '@typicalday/owenflow';
import { maxEdge, preview, receipt, resizePlan, sourceImage, uploadId } from './artifacts.ts';
import { previewStep } from './steps/describe-preview/contract.ts';
import { receiptStep } from './steps/issue-receipt/contract.ts';
import { resizeStep } from './steps/resize/contract.ts';
import { imageWorkflow } from './workflow.ts';

const portraitUpload = { sourceImage: { width: 600, height: 1200 }, maxEdge: 320, uploadId: 'upload-42' };

async function verifyPortraitUpload(workflow: typeof imageWorkflow) {
  const { outputs, trace } = await runWorkflow(workflow, { inputs: portraitUpload });
  assert.deepEqual(outputs.resizePlan, { width: 160, height: 320, orientation: 'portrait' },
    'Resize must preserve portrait orientation and aspect ratio');
  assert.equal(outputs.preview, 'portrait preview (160 × 320)');
  assert.equal(outputs.receipt, 'accepted:upload-42');
  const resize = trace.find(({ stepId, status }) => stepId === 'resize' && status === 'succeeded');
  const preview = trace.find(({ stepId, status }) => stepId === 'describe-preview' && status === 'started');
  assert.ok(resize?.outputs[0]);
  assert.equal(preview?.inputs[0]?.artifactId, resize.outputs[0].artifactId);
}

test('the image workflow delivers a proportional preview and a receipt', () => verifyPortraitUpload(imageWorkflow));

test('a maximum edge smaller than two fails input validation', async () => {
  await assert.rejects(runWorkflow(imageWorkflow, { inputs: { ...portraitUpload, maxEdge: 1 } }),
    (error) => error instanceof WorkflowRunError && error.phase === 'input' &&
      error.trace.every(({ status }) => status === 'skipped'));
});

test('whole-workflow acceptance catches rotation even when the outputs pass schema validation', async () => {
  const rotated = compileWorkflow({
    inputs: { sourceImage, maxEdge, uploadId },
    steps: [
      new StepDefinition({ ...resizeStep, run: () => ({ plan: { width: 320, height: 160, orientation: 'landscape' } }) }),
      new StepDefinition({ ...previewStep, run: () => ({ description: 'landscape preview (320 × 160)' }) }),
      new StepDefinition({ ...receiptStep, run: () => ({ receipt: 'accepted:upload-42' }) }),
    ],
    outputs: { resizePlan, preview, receipt },
  });

  assert.deepEqual(describeWorkflow(rotated), describeWorkflow(imageWorkflow));
  const { outputs } = await runWorkflow(rotated, { inputs: portraitUpload });
  assert.deepEqual(outputs.resizePlan, { width: 320, height: 160, orientation: 'landscape' });
  await assert.rejects(verifyPortraitUpload(rotated), /preserve portrait orientation and aspect ratio/);
});
