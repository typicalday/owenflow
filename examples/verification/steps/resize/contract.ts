import type { Step } from '@typicalday/owenflow/step-api';
import { maxEdge, resizePlan, sourceImage } from '../../artifacts.ts';

export const resizeStep = { id: 'resize', inputs: { image: sourceImage, maxEdge }, outputs: { plan: resizePlan } };
export type ResizeImage = Step<typeof resizeStep.inputs, typeof resizeStep.outputs>['run'];
