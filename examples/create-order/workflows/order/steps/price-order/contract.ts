import type { Step } from '@typicalday/owenflow/step-api';
import { merchandise, offer, items } from '../../artifacts.ts';

export const priceOrderContract = { id: 'price-order', inputs: { items, offer }, outputs: { merchandise } };
export type PriceOrder = Step<typeof priceOrderContract.inputs, typeof priceOrderContract.outputs>['run'];
