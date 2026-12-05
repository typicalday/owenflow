import type { Step } from '@typicalday/owenflow/step-api';
import { allocation, delivery, shipping } from '../../artifacts.ts';

export const quoteDeliveryContract = { id: 'quote-delivery', inputs: { allocation, shipping }, outputs: { delivery } };
export type QuoteDelivery = Step<typeof quoteDeliveryContract.inputs, typeof quoteDeliveryContract.outputs>['run'];
