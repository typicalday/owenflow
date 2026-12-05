import { planVerification } from '@typicalday/owenflow/verification';
import type { VerificationSuite } from '@typicalday/owenflow/verification';
import { imageWorkflow } from './workflow.ts';

interface ImageSuite extends VerificationSuite {
  readonly file: string;
}

export const suites: readonly ImageSuite[] = [
  { id: 'resize-orientation', file: 'steps/resize/run.test.ts', subjects: [{ kind: 'step', step: 'resize' }] },
  { id: 'preview-description', file: 'steps/describe-preview/run.test.ts', subjects: [{ kind: 'step', step: 'describe-preview' }] },
  { id: 'upload-receipt', file: 'steps/issue-receipt/run.test.ts', subjects: [{ kind: 'step', step: 'issue-receipt' }] },
  { id: 'image-acceptance', file: 'image.test.ts', subjects: [{ kind: 'workflow' }] },
];

export function planResizeChange() {
  return planVerification(imageWorkflow, suites, {
    baseline: { workflow: imageWorkflow, suites },
    complete: true,
    changes: [{ kind: 'implementation', step: 'resize' }],
  });
}
