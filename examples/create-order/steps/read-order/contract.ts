import type { Step } from '@typicalday/owenflow/step-api';
import { items, purchaseLimit, request, shipping } from '../../artifacts.ts';

export const readOrderContract = { id: 'read-order', inputs: { request }, outputs: { items, shipping, purchaseLimit } };
export type ReadOrder = Step<typeof readOrderContract.inputs, typeof readOrderContract.outputs>['run'];
