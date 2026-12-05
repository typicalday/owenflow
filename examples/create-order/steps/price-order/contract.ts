import type { Step } from '@typicalday/owenflow/step-api';
import { merchandise, offer, request } from '../../artifacts.ts';

export const priceOrderContract = { id: 'price-order', inputs: { request, offer }, outputs: { merchandise } };
export type PriceOrder = Step<typeof priceOrderContract.inputs, typeof priceOrderContract.outputs>['run'];
