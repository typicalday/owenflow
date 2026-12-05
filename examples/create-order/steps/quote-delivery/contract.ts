import type { Step } from '@typicalday/owenflow/step-api';
import { allocation, delivery, request } from '../../artifacts.ts';

export const quoteDeliveryContract = { id: 'quote-delivery', inputs: { allocation, request }, outputs: { delivery } };
export type QuoteDelivery = Step<typeof quoteDeliveryContract.inputs, typeof quoteDeliveryContract.outputs>['run'];
