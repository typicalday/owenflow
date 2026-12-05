import type { Step } from '@typicalday/owenflow/step-api';
import { allocation, request, stock } from '../../artifacts.ts';

export const allocateStockContract = { id: 'allocate-stock', inputs: { request, stock }, outputs: { allocation } };
export type AllocateStock = Step<typeof allocateStockContract.inputs, typeof allocateStockContract.outputs>['run'];
