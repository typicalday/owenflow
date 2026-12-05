import type { Step } from '@typicalday/owenflow/step-api';
import { purchaseLimit } from '../../../../application/artifacts.ts';
import { shipping } from '../../../../domains/delivery/artifacts.ts';
import { items, request } from '../../artifacts.ts';

export const readOrderContract = { id: 'read-order', inputs: { request }, outputs: { items, shipping, purchaseLimit } };
export type ReadOrder = Step<typeof readOrderContract.inputs, typeof readOrderContract.outputs>['run'];
