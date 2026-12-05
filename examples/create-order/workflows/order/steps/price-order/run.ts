import type { PriceOrder } from './contract.ts';

export const priceOrder: PriceOrder = ({ inputs }) => ({
  merchandise: inputs.items.quantity * inputs.offer.unitPriceCents,
});
