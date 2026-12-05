import type { Step } from '@typicalday/owenflow/step-api';
import { allocation } from '../../../../application/artifacts.ts';
import { items, stock } from '../../artifacts.ts';

export const allocateStockContract = { id: 'allocate-stock', inputs: { items, stock }, outputs: { allocation } };
export type AllocateStock = Step<typeof allocateStockContract.inputs, typeof allocateStockContract.outputs>['run'];
