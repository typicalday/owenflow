import assert from 'node:assert/strict';
import { runWorkflow } from '../../src/core/index.ts';
import { planVerification } from '../../src/verification/index.ts';
import type { VerificationSuite } from '../../src/verification/index.ts';
import type { ResizeImage } from './contract.ts';
import { resizeTo } from './steps/resize-image.ts';
import { buildImageWorkflow } from './workflow.ts';

type ImageWorkflow = ReturnType<typeof buildImageWorkflow>;

interface RegisteredCheck extends VerificationSuite {
  readonly run: (workflow: ImageWorkflow) => Promise<void>;
}

export const portraitUpload = { sourceImage: { width: 600, height: 1200 }, uploadId: 'upload-42' };

async function verifyResizeOrientation(workflow: ImageWorkflow): Promise<void> {
  const { outputs } = await runWorkflow(workflow, { inputs: portraitUpload });
  assert.deepEqual(outputs.resizePlan, { width: 160, height: 320, orientation: 'portrait' },
    'Resize must preserve portrait orientation and aspect ratio');
  const almostSquare = await runWorkflow(workflow, {
    inputs: { ...portraitUpload, sourceImage: { width: 1001, height: 1000 } },
  });
  assert.deepEqual(almostSquare.outputs.resizePlan, { width: 320, height: 319, orientation: 'landscape' },
    'Rounding must preserve the orientation of a nearly square source');
}

export const checks: readonly RegisteredCheck[] = [
  {
    id: 'resize-orientation',
    subjects: [{ kind: 'step', step: 'resize' }],
    run: verifyResizeOrientation,
  },
  {
    id: 'preview-binding',
    subjects: [{ kind: 'binding', step: 'describe-preview', artifact: 'resize-plan' }],
    async run(workflow) {
      const { outputs, trace } = await runWorkflow(workflow, { inputs: portraitUpload });
      assert.equal(outputs.preview, 'portrait preview (160 × 320)');
      const resize = trace.find(({ stepId, status }) => stepId === 'resize' && status === 'succeeded');
      const preview = trace.find(({ stepId, status }) => stepId === 'describe-preview' && status === 'started');
      assert.ok(resize?.outputs[0]);
      assert.equal(preview?.inputs[0]?.artifactId, resize.outputs[0].artifactId);
    },
  },
  {
    id: 'upload-receipt',
    subjects: [{ kind: 'step', step: 'issue-receipt' }],
    async run(workflow) {
      const { outputs } = await runWorkflow(workflow, { inputs: portraitUpload });
      assert.equal(outputs.receipt, 'accepted:upload-42');
    },
  },
];

function rotatedByMistake(maxEdge: number): ResizeImage {
  const fit = resizeTo(maxEdge);
  return async (context) => {
    const { plan } = await fit(context);
    const orientation = plan.orientation === 'square' ? 'square'
      : plan.orientation === 'portrait' ? 'landscape' : 'portrait';
    return { plan: { width: plan.height, height: plan.width, orientation } };
  };
}

export function verificationWalkthrough() {
  const previous = buildImageWorkflow(640);
  const current = buildImageWorkflow(320);
  const rotated = buildImageWorkflow(320, rotatedByMistake(320));
  const contractChange = planVerification(current, checks, {
    baseline: { workflow: previous, suites: checks },
    complete: true,
    changes: [],
  });
  const implementationChange = planVerification(rotated, checks, {
    baseline: { workflow: current, suites: checks },
    complete: true,
    changes: [{ kind: 'implementation', step: 'resize' }],
  });
  return { previous, current, rotated, contractChange, implementationChange };
}
