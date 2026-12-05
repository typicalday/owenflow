import type { Step } from '@typicalday/owenflow/step-api';
import { allocation, delivery } from '../../artifacts.ts';
import { baseRate, shipping } from '../../../domains/delivery/artifacts.ts';

export const quoteDeliveryContract = { id: 'quote-delivery', inputs: { allocation, baseRate, shipping }, outputs: { delivery } };
export type QuoteDelivery = Step<typeof quoteDeliveryContract.inputs, typeof quoteDeliveryContract.outputs>['run'];
