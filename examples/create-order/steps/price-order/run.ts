import type { PriceOrder } from './contract.ts';

export const priceOrder: PriceOrder = ({ inputs }) => ({
  merchandise: inputs.request.quantity * inputs.offer.unitPriceCents,
});
