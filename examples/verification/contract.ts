import { ArtifactDefinition } from '../../src/core/artifact.ts';
import type { Step } from '../../src/core/step-api.ts';

type Orientation = 'portrait' | 'landscape' | 'square';
export interface Dimensions {
  readonly width: number;
  readonly height: number;
}
export interface ResizePlan extends Dimensions {
  readonly orientation: Orientation;
}

const dimension = { type: 'integer', minimum: 1 };
export const sourceImage = new ArtifactDefinition<Dimensions>('source-image', {
  type: 'object',
  properties: { width: dimension, height: dimension },
  required: ['width', 'height'],
  additionalProperties: false,
});
export const uploadId = new ArtifactDefinition<string>('upload-id', { type: 'string', minLength: 1 });
export const preview = new ArtifactDefinition<string>('preview-description', { type: 'string', minLength: 1 });
export const receipt = new ArtifactDefinition<string>('upload-receipt', { type: 'string', minLength: 1 });

export function resizeContracts(maxEdge: number) {
  if (!Number.isSafeInteger(maxEdge) || maxEdge < 2) throw new TypeError('Maximum edge must be an integer of at least 2');
  const boundedDimension = { ...dimension, maximum: maxEdge };
  const resizePlan = new ArtifactDefinition<ResizePlan>('resize-plan', {
    type: 'object',
    properties: {
      width: boundedDimension,
      height: boundedDimension,
      orientation: { enum: ['portrait', 'landscape', 'square'] },
    },
    required: ['width', 'height', 'orientation'],
    additionalProperties: false,
  });
  const resizeStep = { id: 'resize', inputs: { image: sourceImage }, outputs: { plan: resizePlan } };
  const previewStep = { id: 'describe-preview', inputs: { resize: resizePlan }, outputs: { description: preview } };
  return { resizePlan, resizeStep, previewStep };
}

export const receiptStep = { id: 'issue-receipt', inputs: { uploadId }, outputs: { receipt } };

type ResizeStep = ReturnType<typeof resizeContracts>['resizeStep'];
type PreviewStep = ReturnType<typeof resizeContracts>['previewStep'];
export type ResizeImage = Step<ResizeStep['inputs'], ResizeStep['outputs']>['run'];
export type DescribePreview = Step<PreviewStep['inputs'], PreviewStep['outputs']>['run'];
export type IssueReceipt = Step<typeof receiptStep.inputs, typeof receiptStep.outputs>['run'];
