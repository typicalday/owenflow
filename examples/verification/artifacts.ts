import { ArtifactDefinition } from '@typicalday/owenflow/artifact';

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
export const maxEdge = new ArtifactDefinition<number>('max-edge', { type: 'integer', minimum: 2, maximum: 4096 });
export const uploadId = new ArtifactDefinition<string>('upload-id', { type: 'string', minLength: 1 });
export const preview = new ArtifactDefinition<string>('preview-description', { type: 'string', minLength: 1 });
export const receipt = new ArtifactDefinition<string>('upload-receipt', { type: 'string', minLength: 1 });

const boundedDimension = { ...dimension, maximum: 4096 };
export const resizePlan = new ArtifactDefinition<ResizePlan>('resize-plan', {
  type: 'object',
  properties: {
    width: boundedDimension,
    height: boundedDimension,
    orientation: { enum: ['portrait', 'landscape', 'square'] },
  },
  required: ['width', 'height', 'orientation'],
  additionalProperties: false,
});
