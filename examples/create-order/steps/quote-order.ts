import type { QuoteOrder } from '../contract.ts';

export const quoteOrder: QuoteOrder = ({ inputs }) => ({
  quote: inputs.request.quantity * inputs.offer.unitPriceCents,
});
