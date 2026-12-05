import type { Step } from '@typicalday/owenflow/step-api';
import { preview, resizePlan } from '../../artifacts.ts';

export const previewStep = { id: 'describe-preview', inputs: { resize: resizePlan }, outputs: { description: preview } };
export type DescribePreview = Step<typeof previewStep.inputs, typeof previewStep.outputs>['run'];
